/** Finished research read from hook payloads: no webview needed. */
import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { minutesIn, stripResearchInstructions } from '../src/hub/research-question'
import { HalfReports, RESEARCH_DONE, ResearchCapture, captureSaved, looksLikeAnswer, transcriptReply, wholeReport } from '../src/hub/research-capture'
import { addResearchAsk, bindResearchAsk, listResearch, saveResearch } from '../src/hub/research-library'
import { moveResearch } from '../src/hub/research-folders'

const dirs: string[] = []
const dir = (name: string) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`)); dirs.push(d); return d }
afterEach(() => { dirs.splice(0).forEach(d => fs.rmSync(d, { recursive: true, force: true })) })

const REPORT = '# Electrolytes\n\n**Answer:** Sulfides lead on conductivity.\n\n## Findings\n- Sulfides react with moisture.\n\n## Sources\n- https://example.com/a\n'

describe('ResearchCapture', () => {
  it('strips both research prefixes and reads the time budget', () => {
    assert.equal(stripResearchInstructions('Time budget: 15 min (finish by 14:32). What changed?'), 'What changed?')
    assert.equal(stripResearchInstructions('Deep level: What changed?'), 'What changed?')
    assert.equal(minutesIn('Time budget: 15 min (finish by 14:32). What changed?'), 15)
  })
  it('reads a real-shaped Stop for a deep-research skill run', () => {
    const c = new ResearchCapture()
    const sid = 'sess-1'
    c.hook({ session_id: sid, hook_event_name: 'UserPromptSubmit', prompt: 'Which solid electrolyte wins?', cwd: '/p/cell-lab' })
    c.hook({ session_id: sid, hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: 'deep-research', args: 'Which solid electrolyte wins?' }, cwd: '/p/cell-lab' })
    const done = c.hook({ session_id: sid, hook_event_name: 'Stop', cwd: '/p/cell-lab', last_assistant_message: REPORT, stop_hook_active: false })
    assert.deepEqual(done, { sessionId: sid, question: 'Which solid electrolyte wins?', answer: REPORT, cwd: '/p/cell-lab' })
  })

  it('the closing question ends the run, so the report saves before Kenneth answers', () => {
    const c = new ResearchCapture()
    c.hook({ session_id: 'ask', hook_event_name: 'UserPromptSubmit', prompt: '/deep-research Which solid electrolyte wins?' })
    const reply = () => REPORT
    const ask = { questions: [{ question: RESEARCH_DONE, options: [{ label: 'Approve' }, { label: 'Send back' }] }] }
    assert.equal(c.hook({ session_id: 'ask', hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion', tool_input: { questions: [{ question: 'Which region?' }] } }, reply), undefined)
    const done = c.hook({ session_id: 'ask', hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion', tool_input: ask }, reply)
    assert.equal(done?.answer, REPORT)
    // Send back: the follow-up report is captured at the next closing question.
    const more = REPORT.replace('Sulfides lead', 'Oxides lead')
    assert.equal(c.hook({ session_id: 'ask', hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion', tool_input: ask }, () => more)?.answer, more)
    // Only an ask counts: a shell command or a REPL comment quoting the question does not.
    c.hook({ session_id: 'cm', hook_event_name: 'UserPromptSubmit', prompt: '/deep-research Comment?' })
    assert.equal(c.hook({ session_id: 'cm', hook_event_name: 'PreToolUse', tool_name: 'REPL', tool_input: { code: `// ${RESEARCH_DONE}` } }, reply), undefined)
    c.hook({ session_id: 'sh', hook_event_name: 'UserPromptSubmit', prompt: '/deep-research Shell?' })
    assert.equal(c.hook({ session_id: 'sh', hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: `echo "${RESEARCH_DONE}"` } }, reply), undefined)
    // Code Mode asks from a REPL script.
    c.hook({ session_id: 'repl', hook_event_name: 'UserPromptSubmit', prompt: '/deep-research Another?' })
    assert.equal(c.hook({ session_id: 'repl', hook_event_name: 'PreToolUse', tool_name: 'REPL', tool_input: { code: `tools.AskUserQuestion({ questions: [{ question: "${RESEARCH_DONE}" }] })` } }, reply)?.answer, REPORT)
  })

  it('takes the live draft when the reply holds no report (Code Mode writes it only there)', () => {
    const c = new ResearchCapture()
    c.hook({ session_id: 'cmode', hook_event_name: 'UserPromptSubmit', prompt: '/deep-research Which solid electrolyte wins?' })
    const ask = { code: `write(d, rep); tools.AskUserQuestion({ questions: [{ question: "${RESEARCH_DONE}" }] })` }
    const done = c.hook({ session_id: 'cmode', hook_event_name: 'PreToolUse', tool_name: 'REPL', tool_input: ask }, () => 'Need one more page.', id => id === 'cmode' ? REPORT : '')
    assert.equal(done?.answer, REPORT)
    // No report anywhere: nothing saved.
    c.hook({ session_id: 'none', hook_event_name: 'UserPromptSubmit', prompt: '/deep-research Nothing?' })
    assert.equal(c.hook({ session_id: 'none', hook_event_name: 'Stop', last_assistant_message: 'Still looking.' }, () => '', () => '## Outline only'), undefined)
  })

  it('a half written draft is no report, and the run waits for the real one', () => {
    const c = new ResearchCapture(), stop = (reply: string, draft: string) => c.hook({ session_id: 'half', hook_event_name: 'Stop', last_assistant_message: reply }, () => '', () => draft)
    c.hook({ session_id: 'half', hook_event_name: 'UserPromptSubmit', prompt: '/deep-research Which solid electrolyte wins?' })
    for (const draft of ['**Answer:**\n\n## Findings\n\n## Sources\n', '## Findings\n- Sulfides react with moisture.\n\n## Sources\n', '**Answer:** Sulfides lead.\n\n## Findings\n- One.\n\n## Sources\n', '## Sources\n- [1] [Paper](https://example.com/a)\n'])
      assert.equal(stop('Two researchers are still out.', draft), undefined, draft)
    assert.equal(stop('Done.', REPORT)?.answer, REPORT)
  })

  it('a later, fuller report of the same run is captured too, a thinner one is not', () => {
    const c = new ResearchCapture(), stop = (reply: string, draft = '') => c.hook({ session_id: 'late', hook_event_name: 'Stop', last_assistant_message: reply }, () => '', () => draft)
    c.hook({ session_id: 'late', hook_event_name: 'UserPromptSubmit', prompt: '/deep-research Which solid electrolyte wins?' })
    assert.equal(stop('## Findings\nSulfides so far, two researchers are out.')?.question, 'Which solid electrolyte wins?')
    assert.equal(stop('## Findings\nSulfides.'), undefined)
    assert.deepEqual([stop(REPORT)?.question, stop('## Findings\nThe PDF of the report is built and it is on the Research page now.')], ['Which solid electrolyte wins?', undefined])
    // A short reply over a whole draft: the draft is the report.
    const fuller = REPORT.replace('Sulfides react', 'Sulfides and halides react')
    assert.equal(stop('**Answer:** Sulfides. The full report is in the draft.', fuller)?.answer, fuller)
    c.hook({ session_id: 'late', hook_event_name: 'UserPromptSubmit', prompt: 'thanks, now fix the login bug' })
    assert.equal(stop(REPORT), undefined)
  })

  it('a finished report is replaced only by a finished one that holds at least as much', () => {
    const full = (n: number, sources = 2, answer = 'Sulfides lead.') => `**Answer:** ${answer}\n\n## Findings\n${'- Sulfides react [1].\n'.repeat(n)}\n## Sources\n${Array.from({ length: sources }, (_, i) => `- [${i + 1}] Lab https://example.com/${i}\n`).join('')}`
    const then = (first: string, second: string) => {
      const c = new ResearchCapture(), stop = (reply: string) => c.hook({ session_id: 'r', hook_event_name: 'Stop', last_assistant_message: reply }, () => '', () => '')
      c.hook({ session_id: 'r', hook_event_name: 'UserPromptSubmit', prompt: '/deep-research Which electrolyte?' })
      assert.equal(stop(first)?.answer, first)
      return stop(second)?.answer
    }
    for (const [less, why] of [[full(1), 'findings'], [full(6, 1), 'sources'], ['**Answer:** Done.\n\n## Sources\n- [1] https://example.com/0\n- [2] https://example.com/1\n', 'a wrap-up']]) assert.equal(then(full(6), less), undefined, why)
    for (const more of [full(6), full(9), full(6, 3), full(6, 2, 'Oxides lead.')]) assert.equal(then(full(6), more), more)
    // Fewer, longer findings are fine in a report at least half again as long with as many sources.
    const long = (sources: number) => full(2, sources).replace('- Sulfides react [1].', `${'Sulfides react with moisture. '.repeat(12)}[1]\n`)
    assert.deepEqual([then(full(6), long(3)), then(full(6), long(1))], [long(3), undefined])
    const prose = `**Answer:** Sulfides lead.\n\n${'They react with moisture. '.repeat(40)}\n\n## Sources\n- [1] https://example.com/0\n`
    assert.equal(then(prose, '**Answer:** See above.\n\n## Sources\n- [1] https://example.com/0\n'), undefined)
  })

  it('a report is finished with its answer on the next line or under its own heading', () => {
    const rest = '\n\n## Findings\n- Sulfides react [1].\n\n## SOURCES:\n1. Lab https://example.com/a\n'
    for (const answer of ['**Answer:** Sulfides.', '**Answer:**\nSulfides.', '**Answer**:\n\nSulfides.', '## Answer\nSulfides.', '# Cells\n\n### Answer:\n\nSulfides.']) assert.equal(wholeReport(answer + rest), true, answer)
    for (const answer of ['**Answer:** to come', '**Answer:** TBD', '**Answer:** *pending*', '**Answer:** ...', '**Answer:** \u2026', '**Answer:**\nIn progress.', '## Answer\n_To be written_', '**Answer:** to come (two researchers are out)']) assert.equal(wholeReport(answer + rest), false, answer)
    for (const answer of ['**Answer:** Pending cases fell by half.', '**Answer:** \uB124, \uB9DE\uC2B5\uB2C8\uB2E4.', '**Answer:** To come out ahead, pick sulfides.']) assert.equal(wholeReport(answer + rest), true, answer)
    for (const answer of ['**Answer:**', '**Answer:**\n\n**Confidence:** high', '## Answer', '# Cells']) assert.equal(wholeReport(answer + rest), false, answer)
    assert.equal(wholeReport('## Answer\nSulfides.\n\n## Sources\n- to come\n'), false)
  })

  it('Ask more: a later report of the same run replaces the part that run added', () => {
    const root = dir('more'), rep = (n: number, url: string) => `**Answer:** Part ${n}.\n\n## Findings\n${'- It costs more [1].\n'.repeat(n)}\n## Sources\n- [1] Lab ${url}\n`
    const first = saveResearch(root, { question: 'Which cell?', answer: rep(2, 'https://example.com/a'), chat: 'c', sessionId: 'one', date: '2026-12-31', at: 1 }).item!
    const c = new ResearchCapture(), prompt = (q: string) => c.hook({ session_id: 'two', hook_event_name: 'UserPromptSubmit', prompt: `/deep-research ${q}\n\n[adds to research: ${first.id}]` })
    const stop = (reply: string) => { const r = c.hook({ session_id: 'two', hook_event_name: 'Stop', last_assistant_message: reply }, () => '', () => ''); return r && captureSaved(r, { root, projects: [], chat: 'c' }) }
    prompt('And the cost?')
    assert.equal(stop('**Answer:**\n\n## Findings\n- half bit\n\n## Sources\n- to follow\n')?.created, true)
    assert.deepEqual([stop(rep(3, 'https://example.com/b'))?.updated, stop(rep(4, 'https://example.com/b'))?.created], [true, false])
    const text = () => fs.readFileSync(path.join(root, first.id), 'utf8'), count = (re: RegExp) => (text().match(re) ?? []).length
    assert.deepEqual([count(/^## Added/gm), count(/half bit/g), count(/Part 3/g), count(/Part 4/g), count(/Part 2/g), count(/^## Sources$/gm), count(/^- to follow$/gm)], [1, 0, 0, 1, 1, 1, 1], text())
    assert.match(text(), /It costs more \[2\]\.[\s\S]*- \[2\] Lab https:\/\/example\.com\/b/)
    assert.equal(listResearch(root)[0].added?.n, 1)
    // The same question asked again is a new run, so it adds its own part.
    prompt('And the cost?')
    stop(rep(5, 'https://example.com/c'))
    assert.deepEqual([count(/^## Added/gm), count(/Part 4/g), count(/Part 5/g), listResearch(root)[0].added?.n], [2, 1, 1, 2])
  })

  it('a half report waits with its notice until the finished one, or until the chat ends, and runs once', () => {
    const c = (answer: string, sessionId = 's', question = 'Q') => ({ sessionId, question, answer })
    const half = '**Answer:** (to come)\n\n## Sources\n- [1] T https://example.com/a', done = half.replace('(to come)', 'Use SQLite.')
    const h = new HalfReports()
    assert.equal(h.ready(c(half), true), false)
    assert.equal(h.ready(c(half + ' more'), false), false)
    assert.equal(h.ready(c(done), false), true)
    assert.equal(h.ready(c(done + ' more'), false), false)
    assert.deepEqual(h.ended('s'), [])
    // The whole report first, or a save another window made.
    assert.equal(h.ready(c(done, 'x'), true), true)
    assert.equal(h.ready(c(half, 'y'), false), false)
    assert.deepEqual([h.ended('x'), h.ended('y')], [[], []])
    // The chat ends on the half one.
    h.ready(c(half, 'z'), true); h.ready(c(half, 'z', 'Other'), true); h.ready(c(half, 'w'), true)
    assert.deepEqual(h.ended('z'), [c(half, 'z'), c(half, 'z', 'Other')])
    assert.deepEqual([h.ended('z'), h.ended('w').length], [[], 1])
  })

  it('the later report replaces the earlier one in the library', () => {
    const root = dir('lib'), c = new ResearchCapture()
    c.hook({ session_id: 'swap', hook_event_name: 'UserPromptSubmit', prompt: '/deep-research Which electrolyte?' })
    for (const last_assistant_message of ['## Findings\nSulfides so far.', REPORT]) captureSaved(c.hook({ session_id: 'swap', hook_event_name: 'Stop', last_assistant_message })!, { root, projects: [], chat: 'c' })
    assert.equal(listResearch(root).length, 1)
    assert.match(fs.readFileSync(path.join(root, listResearch(root)[0].id), 'utf8'), /Sulfides lead on conductivity/)
  })

  it('drops the Depth chip prefix from the saved question', () => {
    const c = new ResearchCapture()
    c.hook({ session_id: 'lvl', hook_event_name: 'UserPromptSubmit', prompt: '/deep-research Standard level: Which solid electrolyte wins?' })
    assert.equal(c.hook({ session_id: 'lvl', hook_event_name: 'Stop', last_assistant_message: REPORT })?.question, 'Which solid electrolyte wins?')
  })

  it('keeps the Ask more id while capturing only its question', () => {
    const c = new ResearchCapture(), id = 'cell-lab/2026-11-24-q.md'
    c.hook({ session_id: 'more', hook_event_name: 'UserPromptSubmit', prompt: `/deep-research New angle\n[adds to research: ${id}]\nRead saved report first.` })
    const done = c.hook({ session_id: 'more', hook_event_name: 'Stop', last_assistant_message: REPORT })
    assert.equal(done?.question, 'New angle')
    assert.equal(done?.addsTo, id)
  })

  it('keeps later research turns attached to the Ask more report until SessionEnd', () => {
    const c = new ResearchCapture(), id = 'cell-lab/2026-11-24-q.md'
    c.hook({ session_id: 'more-session', hook_event_name: 'UserPromptSubmit', prompt: `/deep-research New angle\n[adds to research: ${id}]` })
    const first = c.hook({ session_id: 'more-session', hook_event_name: 'Stop', last_assistant_message: REPORT })
    assert.equal(first?.addsTo, id)
    c.hook({ session_id: 'more-session', hook_event_name: 'UserPromptSubmit', prompt: 'Now check one more source' })
    c.hook({ session_id: 'more-session', hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: 'deep-research', args: 'Now check one more source' } })
    const second = c.hook({ session_id: 'more-session', hook_event_name: 'Stop', last_assistant_message: REPORT })
    assert.equal(second?.addsTo, id)
    c.hook({ session_id: 'more-session', hook_event_name: 'SessionEnd' })
    c.hook({ session_id: 'more-session', hook_event_name: 'UserPromptSubmit', prompt: 'A new research question' })
    c.hook({ session_id: 'more-session', hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: 'deep-research', args: 'A new research question' } })
    assert.equal(c.hook({ session_id: 'more-session', hook_event_name: 'Stop', last_assistant_message: REPORT })?.addsTo, undefined)
  })

  it('reads the report from the transcript when the payload has no last message', () => {
    const file = path.join(dir('tx'), 'session.jsonl')
    fs.writeFileSync(file, [
      JSON.stringify({ type: 'user', message: { role: 'user', content: 'x' } }),
      JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: REPORT }] } }),
    ].join('\n'))
    const c = new ResearchCapture()
    c.hook({ session_id: 's', hook_event_name: 'UserPromptSubmit', prompt: '/deep-research Which electrolyte?', cwd: '/p' })
    const done = c.hook({ session_id: 's', hook_event_name: 'Stop', cwd: '/p', transcript_path: file })
    assert.equal(done?.answer, REPORT.trim())
    assert.equal(done?.question, 'Which electrolyte?')
  })

  it('waits for a Stop that carries a report, and reads a researcher subagent as real', () => {
    const c = new ResearchCapture()
    c.hook({ session_id: 's', hook_event_name: 'UserPromptSubmit', prompt: 'Compare sulfides', cwd: '/p' })
    c.hook({ session_id: 's', hook_event_name: 'SubagentStart', agent_type: 'researcher', agent_id: 'a1', cwd: '/p' })
    assert.equal(c.hook({ session_id: 's', hook_event_name: 'Stop', cwd: '/p', last_assistant_message: 'Still working.' }), undefined)
    const done = c.hook({ session_id: 's', hook_event_name: 'Stop', cwd: '/p', last_assistant_message: REPORT })
    assert.equal(done?.question, 'Compare sulfides')
  })

  it('saves nothing for a coding chat with a web fetch and a Findings reply', () => {
    const c = new ResearchCapture()
    c.hook({ session_id: 'code', hook_event_name: 'UserPromptSubmit', prompt: 'fix the login bug', cwd: '/p' })
    c.hook({ session_id: 'code', hook_event_name: 'PreToolUse', tool_name: 'WebFetch', tool_input: { url: 'https://example.com' }, cwd: '/p' })
    assert.equal(c.hook({ session_id: 'code', hook_event_name: 'Stop', cwd: '/p', last_assistant_message: '## Findings\nThe fix is in auth.ts.' }), undefined)
  })

  it('forgets a session that ends before its report', () => {
    const c = new ResearchCapture()
    c.hook({ session_id: 's', hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: 'deep-research', args: 'q' }, cwd: '/p' })
    c.hook({ session_id: 's', hook_event_name: 'SessionEnd', cwd: '/p' })
    assert.equal(c.hook({ session_id: 's', hook_event_name: 'Stop', cwd: '/p', last_assistant_message: REPORT }), undefined)
  })
})

describe('turns and titles', () => {
  it('strips every wrapped prompt block before saving a title', () => {
    const c = new ResearchCapture()
    c.hook({ session_id: 'wrapped', hook_event_name: 'UserPromptSubmit', prompt: 'Compare options <cross-session-message from="uds:/tmp/cc-socks/x">private message</cross-session-message> now' })
    c.hook({ session_id: 'wrapped', hook_event_name: 'SubagentStart', agent_type: 'researcher' })
    assert.equal(c.hook({ session_id: 'wrapped', hook_event_name: 'Stop', last_assistant_message: REPORT })?.question, 'Compare options now')
  })
  it('saves nothing for a coding turn that follows a research turn', () => {
    const d = new ResearchCapture()
    d.hook({ session_id: 'D', hook_event_name: 'UserPromptSubmit', prompt: '/deep-research best sqlite orm' })
    assert.equal(d.hook({ session_id: 'D', hook_event_name: 'Stop', last_assistant_message: 'Which runtime, node or bun?' }), undefined)
    d.hook({ session_id: 'D', hook_event_name: 'UserPromptSubmit', prompt: 'never mind, fix the failing test in auth.ts' })
    d.hook({ session_id: 'D', hook_event_name: 'PreToolUse', tool_name: 'WebFetch', tool_input: { url: 'https://x' } })
    assert.equal(d.hook({ session_id: 'D', hook_event_name: 'Stop', last_assistant_message: '## Findings\nThe test mocked the clock wrong.' }), undefined)
  })

  it('titles a later research turn with its own prompt, not the first one', () => {
    const k = new ResearchCapture()
    k.hook({ session_id: 'C', hook_event_name: 'UserPromptSubmit', prompt: 'fix the login button colour' })
    k.hook({ session_id: 'C', hook_event_name: 'Stop', last_assistant_message: 'done' })
    k.hook({ session_id: 'C', hook_event_name: 'UserPromptSubmit', prompt: 'now research what OAuth PKCE libraries exist' })
    k.hook({ session_id: 'C', hook_event_name: 'SubagentStart', agent_type: 'researcher' })
    assert.equal(k.hook({ session_id: 'C', hook_event_name: 'Stop', last_assistant_message: REPORT })?.question, 'now research what OAuth PKCE libraries exist')
  })

  it('reads no transcript that is not a regular file', () => {
    assert.equal(transcriptReply(os.tmpdir()), '')
  })
})

describe('background researchers', () => {
  const note = '<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>\n<result>rows</result>\n</task-notification>'
  it('keeps the run when a finished researcher starts the turn that reports', () => {
    const c = new ResearchCapture()
    c.hook({ session_id: 'B', hook_event_name: 'UserPromptSubmit', prompt: 'can a mod shop make money' })
    c.hook({ session_id: 'B', hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: 'deep-research', args: 'Mod shop money' } })
    c.hook({ session_id: 'B', hook_event_name: 'SubagentStart', agent_type: 'researcher', agent_id: 'a1' })
    assert.equal(c.hook({ session_id: 'B', hook_event_name: 'Stop', last_assistant_message: 'Four researchers are out.' }), undefined)
    c.hook({ session_id: 'B', hook_event_name: 'UserPromptSubmit', prompt: note })
    assert.equal(c.hook({ session_id: 'B', hook_event_name: 'Stop', last_assistant_message: 'Two are still out.' }), undefined)
    c.hook({ session_id: 'B', hook_event_name: 'UserPromptSubmit', prompt: `<system-reminder>\nx\n</system-reminder>\n${note}` })
    assert.equal(c.hook({ session_id: 'B', hook_event_name: 'Stop', last_assistant_message: REPORT })?.question, 'Mod shop money')
  })

  it('keeps the run over a usage limit resume, but a to-do run starts clean', () => {
    const c = new ResearchCapture()
    const start = () => c.hook({ session_id: 'L', hook_event_name: 'UserPromptSubmit', prompt: '/deep-research best sqlite orm' })
    start()
    c.hook({ session_id: 'L', hook_event_name: 'UserPromptSubmit', prompt: 'Usage limit reset. Continue where you stopped.' })
    assert.equal(c.hook({ session_id: 'L', hook_event_name: 'Stop', last_assistant_message: REPORT })?.question, 'best sqlite orm')
    start()
    c.hook({ session_id: 'L', hook_event_name: 'UserPromptSubmit', prompt: 'Switchboard to-do, in this order:\n1. Fix the login' })
    assert.equal(c.hook({ session_id: 'L', hook_event_name: 'Stop', last_assistant_message: '## Findings\nFixed.' }), undefined)
  })

  it('never makes a run out of a notification in a coding chat', () => {
    const c = new ResearchCapture()
    c.hook({ session_id: 'N', hook_event_name: 'UserPromptSubmit', prompt: 'fix the login bug' })
    c.hook({ session_id: 'N', hook_event_name: 'UserPromptSubmit', prompt: note })
    assert.equal(c.hook({ session_id: 'N', hook_event_name: 'Stop', last_assistant_message: REPORT }), undefined)
  })
})

describe('research-space turns', () => {
  const space = path.join(os.homedir(), 'Documents', 'Research', 'ai-agents')
  it('saves a Research-space turn that searches the web and ends with an Answer', () => {
    const c = new ResearchCapture()
    c.hook({ session_id: 'R', hook_event_name: 'UserPromptSubmit', prompt: 'how do tides work', cwd: space })
    c.hook({ session_id: 'R', hook_event_name: 'PreToolUse', tool_name: 'WebSearch', tool_input: { query: 'tides' }, cwd: space })
    assert.equal(c.hook({ session_id: 'R', hook_event_name: 'Stop', cwd: space, last_assistant_message: REPORT })?.question, 'how do tides work')
  })

  it('saves a follow-up "go on" turn in the Research space', () => {
    const c = new ResearchCapture()
    c.hook({ session_id: 'G', hook_event_name: 'UserPromptSubmit', prompt: 'how do tides work', cwd: space })
    c.hook({ session_id: 'G', hook_event_name: 'Stop', cwd: space, last_assistant_message: 'Want the lunar part too?' })
    c.hook({ session_id: 'G', hook_event_name: 'UserPromptSubmit', prompt: 'go on', cwd: space })
    c.hook({ session_id: 'G', hook_event_name: 'PreToolUse', tool_name: 'WebFetch', tool_input: { url: 'https://x' }, cwd: space })
    assert.ok(c.hook({ session_id: 'G', hook_event_name: 'Stop', cwd: space, last_assistant_message: REPORT }))
  })

  it('saves nothing for a project-folder turn with the same web search and Answer', () => {
    const c = new ResearchCapture()
    c.hook({ session_id: 'P', hook_event_name: 'UserPromptSubmit', prompt: 'how do tides work', cwd: '/p/app' })
    c.hook({ session_id: 'P', hook_event_name: 'PreToolUse', tool_name: 'WebSearch', tool_input: { query: 'tides' }, cwd: '/p/app' })
    assert.equal(c.hook({ session_id: 'P', hook_event_name: 'Stop', cwd: '/p/app', last_assistant_message: REPORT }), undefined)
  })
})

describe('looksLikeAnswer', () => {
  it('matches the web rule: Answer, Sources or Findings headings', () => {
    assert.equal(looksLikeAnswer(REPORT), true)
    assert.equal(looksLikeAnswer('plain reply'), false)
  })
})

describe('captureSaved', () => {
  it('writes the library file for a project chat outside the window folder, and no memory note', () => {
    const project = path.join(dir('zellizard-tracker'), 'Zellizard-Tracker')
    fs.mkdirSync(project, { recursive: true })
    const root = dir('lib'), home = dir('home')
    const c = new ResearchCapture()
    c.hook({ session_id: 'proj', hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: 'deep-research', args: 'Which electrolyte?' }, cwd: project })
    const done = c.hook({ session_id: 'proj', hook_event_name: 'Stop', cwd: project, last_assistant_message: REPORT })
    assert.ok(done)
    const { item, created } = captureSaved(done, { root, projects: [project], chat: 'Zellizard chat', now: Date.parse('2026-11-23T10:00:00Z') })
    assert.equal(created, true)
    assert.equal(item?.project, project)
    assert.equal(listResearch(root).length, 1)
    assert.ok(fs.readFileSync(path.join(root, item!.id), 'utf8').includes('Sulfides lead'))
    assert.equal(fs.existsSync(path.join(home, '.claude')), false)
  })

  it('dates the report by the local day, not the UTC one', () => {
    const c = new ResearchCapture()
    c.hook({ session_id: 'late', hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: 'deep-research', args: 'Late question?' }, cwd: '/tmp' })
    const done = c.hook({ session_id: 'late', hook_event_name: 'Stop', cwd: '/tmp', last_assistant_message: REPORT })
    assert.ok(done)
    const now = new Date(2026, 10, 22, 23, 40).getTime()
    const root = dir('late')
    const { item } = captureSaved(done, { root, projects: [], chat: 'c', now })
    assert.match(item!.id, /^Unfiled\/late-question\.md$/)
    assert.match(fs.readFileSync(path.join(root, item!.id), 'utf8'), /\ndate: 2026-11-22\n/)
  })

  it('reports created once when two windows capture the same run', () => {
    const root = dir('lib')
    const done = { sessionId: 's', question: 'Q?', answer: REPORT, cwd: '/general' }
    const first = captureSaved(done, { root, projects: [], chat: 'c', now: Date.now() })
    const second = captureSaved(done, { root, projects: [], chat: 'c', now: Date.now() })
    assert.equal(first.created, true)
    assert.equal(second.created, false)
    assert.equal(listResearch(root).length, 1)
  })

  it('saves an Ask more result as a new report when its target is gone', () => {
    const root = dir('lib')
    const done = { sessionId: 'lost', question: 'New angle', answer: REPORT, addsTo: 'general/missing.md' }
    const { item, created } = captureSaved(done, { root, projects: [], chat: 'c', now: Date.now() })
    assert.equal(created, true)
    assert.equal(item?.question, 'New angle')
    assert.equal(listResearch(root).length, 1)
  })
})

describe('follow-up to a moved report', () => {
  it('adds to the report at its new folder through the bound ask', () => {
    const root = dir('moved'), a = saveResearch(root, { question: 'First?', answer: REPORT, chat: 'c', sessionId: 'a', date: '2026-11-24', at: 1 }).item!
    addResearchAsk(root, a.id, 'More')
    bindResearchAsk(root, 'follow', a.id, 'More')
    moveResearch(root, [a.id], 'Energy')
    const c = { sessionId: 'follow', question: 'More', answer: REPORT, addsTo: a.id }
    const { item } = captureSaved(c, { root, projects: [], chat: 'c' })
    assert.equal(item?.id, 'Energy/first.md')
    assert.equal(c.addsTo, 'Energy/first.md')
    assert.equal(listResearch(root).length, 1)
  })
})
