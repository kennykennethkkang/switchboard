import './temp-home'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import realFs, * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { pickRun, roleBounds } from '../src/hub/pick-run'
import { questionAsk } from '../src/hub/progress'
import { runMessage } from '../src/hub/todo'
import { codeTask } from '../src/hub/smart-pick'
import { buildSmart, computeStats, logDrafts, logLoop, logSmart, questionBucket, smartRun, readSmartRows, smartPick, taskLabel, verdictOf, type SmartRow, type Stats } from '../src/hub/smart-select'
import { applySmartSet } from '../src/hub/smart-tune'
import { classify as hookClassify } from '../kit/mods/smart-select/hooks/smart'
import { readSettings, writeSettings } from '../src/hub/smart-select'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sb-smart-'))
type PickRow = Extract<SmartRow, { t: 'pick' }>
const pick = (o: Partial<PickRow> = {}): PickRow => ({ t: 'pick', at: 1, session: 's1', cwd: '/x/p', kind: 'model', task: 'fix', pick: 'sonnet', why: 'routine', key: 'model:1', ...o } as PickRow)
const fin = (final: string, o: Partial<SmartRow> = {}): SmartRow => ({ t: 'final', at: 2, session: 's1', kind: 'model', key: 'model:1', final, ...o } as SmartRow)
const done = { approvedAt: 5 }

describe('verdictOf', () => {
  it('useful when kept, approved, nothing against it', () => assert.equal(verdictOf(pick(), undefined, done), 'useful'))
  it('pending until the chat is approved', () => assert.equal(verdictOf(pick(), undefined, {}), 'pending'))
  it('pending with no outcome row', () => assert.equal(verdictOf(pick(), undefined, undefined), 'pending'))
  it('switched is not useful at once', () => assert.equal(verdictOf(pick(), 'opus', undefined), 'not'))
  it('a final equal to the pick still waits for approval', () => assert.equal(verdictOf(pick(), 'sonnet', {}), 'pending'))
  it('sent back is not useful', () => assert.equal(verdictOf(pick(), undefined, { approvedAt: 5, sentBack: 1 }), 'not'))
  it('done-check missing is not useful', () => assert.equal(verdictOf(pick(), undefined, { ...done, doneMissing: true }), 'not'))
  it('an escalation hurts model and role picks only', () => {
    assert.equal(verdictOf(pick(), undefined, { ...done, escalated: true }), 'not')
    assert.equal(verdictOf(pick({ kind: 'effort' }), undefined, { ...done, escalated: true }), 'useful')
  })
})

describe('computeStats', () => {
  it('counts verdicts per kind, task and pick; pending is skipped', () => {
    const rows = [pick(), pick({ session: 's2', key: 'model:2', at: 3 }), fin('opus', { session: 's2', key: 'model:2' }), pick({ session: 's3', key: 'model:3' })]
    const out = new Map([['s1', done], ['s2', done]])
    const { stats, verdicts } = computeStats(rows, s => out.get(s))
    assert.deepEqual(stats.model.fix.sonnet, { n: 2, useful: 1 })
    assert.equal(verdicts.get('s2|model:2'), 'not')
    assert.equal(verdicts.get('s3|model:3'), 'pending')
    assert.equal(stats.model.fix.opus, undefined)
  })
})

describe('smartPick', () => {
  const stats = (n: number, useful: number, rn = 0, ru = 0): Stats => ({ model: { fix: { opus: { n, useful }, ...(rn ? { sonnet: { n: rn, useful: ru } } : {}) } } })
  it('keeps the rule pick with nothing learned', () => assert.deepEqual(smartPick('model', 'fix', 'sonnet', ['sonnet', 'opus'], {}), { pick: 'sonnet' }))
  it('requires the minimum sample count for the rule pick too', () => {
    const choose = (rows: Stats) => smartPick('model', 'fix', 'sonnet', ['sonnet', 'opus'], rows, { minN: 5, margin: 0.15 }).pick
    assert.equal(choose(stats(5, 5)), 'sonnet')
    assert.equal(choose(stats(40, 39, 4, 2)), 'sonnet')
    assert.equal(choose(stats(40, 39, 5, 3)), 'opus')
  })
  it('switches to a clearly better learned option', () => {
    const r = smartPick('model', 'fix', 'sonnet', ['sonnet', 'opus'], stats(8, 8, 8, 3))
    assert.equal(r.pick, 'opus')
    assert.match(r.why ?? '', /^learned: opus kept 100% of 8$/)
  })
  it('needs n >= 5', () => assert.equal(smartPick('model', 'fix', 'sonnet', ['sonnet', 'opus'], stats(4, 4, 8, 3)).pick, 'sonnet'))
  it('needs a 0.15 lead', () => assert.equal(smartPick('model', 'fix', 'sonnet', ['sonnet', 'opus'], stats(10, 8, 10, 7)).pick, 'sonnet'))
  it('uses per-call thresholds', () => assert.equal(smartPick('model', 'fix', 'sonnet', ['sonnet', 'opus'], stats(4, 4, 8, 3), { minN: 4, margin: 0.1 }).pick, 'opus'))
  it('ignores options not on offer', () => assert.equal(smartPick('model', 'fix', 'sonnet', ['sonnet'], stats(8, 8)).pick, 'sonnet'))
})

describe('taskLabel', () => {
  const INDEFINITE_TEXT = 'Run indefinitely is on for this chat. Ask every question you need now, in one AskUserQuestion round; after that you will not be able to ask. Then keep building and checking on your own: audit for bugs, errors, user problems and hard-to-use parts, fix them, add components that would help, run the checks and the risk-assess skill, repeat. Never commit. When nothing is left you can improve, end with the line `Run indefinitely: done`.'
  const prompts = [
    ['Is new version deployed?', 'research'],
    ['Make sure site is deployed on to armasu.app. If login is needed I can provide right now.', 'other'],
    ['Give me commit message', 'other'],
    ['fix the layout', 'fix'],
    ['Redesign the home page so it looks modern and sleek', 'ui'],
    ['Add ask more to a specific research topic so I can add more information on to the same saved file. Also allow users to organize it into folders.', 'feature'],
    ['Switchboard could not merge this worktree (/x/.claude/worktrees/couple-of-things-0539) into main in /x: it clashes with main (both changed the same lines in README.md, src/components/EntryLabel.tsx). Fix it so the next merge goes through.', 'fix'],
    ['Fix a typo in the footer', 'tiny'],
    ['Review the diff on this branch', 'review'],
    ['Audit the whole repo for unused code', 'audit'],
    ['Research online which alert services are free and compare them', 'research'],
    ['The research tab is broken, results do not show up after a run', 'fix'],
    ['Proposed fix from the Learn review of 1853c56d: standups never reach Switchboard when the final message leaves them out.', 'fix'],
    ['Log finishReason in the ai-component-audit chat probe and rerun it', 'other'],
    ['Update wishlist items to look like closet items', 'ui'],
    ['Improve the internet at this new place, just pull up the pages and keep testing', 'feature'],
    [`Add a tip field to payments\n\n${INDEFINITE_TEXT}`, 'feature'],
    ["Switchboard to-do, in this order:\n1. Fix the login redirect after sign out (id 3f2a-9c)\n\nDo prerequisites first. When you find something that must be done before an item, add it to the to-do with the switchboard todo_add tool (before_id: that item's id) as a prerequisite, do it, then continue. Mark each item done with todo_done (its id) when it is finished.", 'fix'],
    ['Smart select: prove every pick is right and fix each wrong class at the root. The Run indefinitely text makes every Goal chat "audit".', 'fix'],
    ["Also was ab testing and mirofish ran on the current site. (Ask 2 of 3, split from one message. Other chats take: 1) Can you make sure changes are deployed?; 3) consolidate the items. Do only this ask.)", "research"],
    ["Record payment should be able to scan a statement and compare its items", "feature"],
    ["Update security audit by cloudflare, I believe the old version is in here. Please update any other plugins that need updates.", "feature"],
    ["Live contradiction probe check (from chat to-do-186-contradiction-probe): once OpenRouter has credits (jev.py status), run probeMemory once on the real notes (Learn's improve run, or a tsx script calling probeMemory(hub state) from extension/src/hub/probe.ts), then read the hits in node ~/.claude/skills/aar/scripts/memory-health.mjs under probed and judge whether they are real conflicts; tune PRESET wording in probe.ts and bump PROBE_V if too many are false.", "feature"],
    ["memory map still looks unfinished, make it look nicer, it looks very tacky right now", "ui"],
    ["Still having issues with the approve button, it goes away after a while; make it easier to use", "fix"],
    ["Switchboard to-do, in this order:\n1. Is the layout broken? (id 3f2a-9c)\n\nDo prerequisites first. When you find something that must be done before an item, add it to the to-do with the switchboard todo_add tool (before_id: that item's id) as a prerequisite, do it, then continue. Mark each item done with todo_done (its id) when it is finished.", "research"],
    ["Research channel3 and make a full document on its buy button, costs and integration", "research"],
    ["Research tab seems to be a bit broken, items do not show up in the right area", "fix"],
    ["I want to check for Channel3 if I add the buy and checkout button that option is only for beta users right? Does the buy directly go through armasu app or will it bring me to a new page? What happens to the details of users shipping and other information is that all filled within armasu?", "research"],
    ["Can you add a dark mode toggle? And can you make it remember the choice?", "feature"],
    ["Saving a deposit rewrites the bundle and the pay drops out. Cause looks like settleOps writing the wrong amount. Fix so a deposit save keeps the pay.", "fix"],
    ["Card offers do not seem to be labeled correctly please relabel and make sure that they are labeled as card offers.", "fix"],
    ["Please do a full systems check to see how everything connects together and if those connections make sense", "audit"],
    ["Update wishlist items to look like closet items make sure try on is easy to notice too.", "ui"],
    ["Lets do an in depth research on creating mods for gta 6 and roblox games. I want to see if I can make a workshop doing mods and games for these two to make money please search what is needed and what can be done to make money off of them.", "research"],
    ["Container chats show as ended on the board while running, and hub-send refuses them", "fix"],
    ["Research component is a bit weird make sure there is a tracker directly on switchboard making it easier to run use and also understand what is going on", "feature"],
    ["Issue with the HYSCash not matching up what the app shows. Pull up the login page, do a full check and then tell me where the problem is and fix it.", "fix"],
    ["I need a more in depth revamp of clearcard. Pages still seem extremely messy. Controls seem hard to use. Overall product is just not easy to use.", "ui"],
    ["Just want to check was channel3 account information migrated over to the armasu account from the yo account?", "research"],
    ["Make sure terminal view on switchboard has all functions of terminal directly on actual device. Please make sure to run tests and see if it properly works on windows also.", "feature"],
    ["Check these reels and see if these things should be added in!", "research"],
    ["Is there anything else to do? or is this finished", "other"],
    ["If this is finished create approve or is it waiting on something else?", "other"],
    ["Anything else to do here and any risks to fix?", "other"],
    ["Are we waiting on something in this chat", "other"],
    ["Is there anything else elft if so finish", "other"],
    ["thanks", "other"],
    ["Ok.", "other"],
    ["Looks good but was a chat supposed to be started in qr test because it opened it but did not start please check", "other"],
    ["Image quality is also a bit bad see if it can be improved", "other"],
    ["Is everything functioning and finished can risks be fixed?", "other"],
    ["Looks good, now redesign the settings page so it looks modern", "ui"],
    ["Clearcard: check if Home 'Left after' and account balances should subtract card payments that are sent but still clearing, so Left after may count that money twice. Found by UI qa in the overhaul.", "research"],
    ["After the worktree ui-overhaul-a-b-testing-5ddb merges into main (read Ship's merge.text in /hub/state, never poll main): release Switchboard (bump, package, install). This worktree already holds the 6f3d UI round, the Folio house look and the Lab page, so this release also covers to-do 25cbd50f; check the installed version first.", "other"],
    ["Label 2 misses a real gap: fixture missing-bottom got no issue from v1 or v2 (paid compare 2026-11-19). Tighten the prompt so a missing bottom is flagged, re-run the compare.", "other"],
    ["compare these two libraries", "research"],
    ["Research library (chat \"Review research tab implementation\"): ~/.claude/switchboard/research/.claims/ gets one file per saved run and is never cleaned up. Prune claim files older than about 30 days in extension/src/hub/research-library.ts, keeping claims for runs still in the library or in .trash, and add a test.", "feature"],
    ["Approve before applying: kit agent rule from AAR (Ion chat 2026-12-04 and research flow chat b3e3c685 2026-12-09, both had a Codex job end on an impeccable CSS triage instead of its Report). In claude-mods/kit/agents/engineer-codex.md and kit/agents/qa-codex.md, add to the text passed to codex exec: \"Ignore design-hook triage prompts (impeccable); your last message is the Report for this brief only.\" Test: run one engineer-codex job while another agent edits a .css file in the same repo and check the Report stays on the brief.", "feature"],
    ["Compact Switchboard memory MEMORY.md from 160 lines to under 140: merge related notes, one line each, memory-gold --save/--base around the merge. From chat \"Https www instagram com reel\" 2026-11-28.", "other"],
    ["Clearcard: renaming a 'Work pays me back' charge in Activity keeps the old name on its work item (Splits work list and Work day sheet still show the old title). Check whether this predates 2026-12-09, then sync the claim note on save in src/components/EntrySheet.tsx. (from the asks audit chat 'To-do 55' df74c428, 2026-12-09; notes in .switchboard/stages/2026-12-08-asks-audit-df74c428-acfc-4db3-a2dc-6f5dbb71c160/)", "feature"],
    ["add one line to the README about setup", "tiny"],
    ["Clearcard: track each card's minimum payment due (from statement scan or typed bill) and warn on Home and the card page when a payment is less than the minimum. From chat 'Check if program is deployed' (full system check, 2026-12-09); missed-bill alert is calc.ts missedDue, Today.tsx needs list.", "feature"],
    ["the save button isn't working and it's broken on the 'Money' page", "fix"],
    ["Proposed kit rule edit (aar 2026-11-22, Switchboard clean up chat 77451c72): subagent briefs keep missing a tool-call budget, so agents hit maxTurns with no report (5 chats since 2026-11-07, see memory subagent-turn-caps-and-budget). In claude-mods/kit/rules.md, after the line starting \"- Role subagents stop at their maxTurns\", add: \"- End every brief with a budget and 'send the Report before it runs out': about 35 tool calls for engineer, 25 for qa and designer, 15 for researcher. A repo-wide unused or dead code audit starts from one `npx tsc --noEmit --noUnusedLocals --noUnusedParameters -p .` run, not a researcher reading files.\" Then setup --rules-only and check the diff of CLAUDE.md.", "feature"],
    ["check the diff", "review"],
    ["After the worktree x-6f3d merges into main: release the UI round (bump, package, install).", "other"],
    ["Add an age sweep for running containers with no claude process.", "feature"],
  ]
  it('labels the task in each prompt', () => {
    for (const [text, label] of prompts) assert.equal(taskLabel(text), label, text)
  })
  it('the hook copies label every prompt the same as taskLabel', () => {
    for (const [text, label] of prompts) assert.equal(hookClassify(text), label, text)
    // usage-meter's smart.ts pulls in its whole hook state, so compare its copy as text
    const block = (mod: string) => {
      const s = fs.readFileSync(path.join(__dirname, '..', 'kit', 'mods', mod, 'hooks', 'smart.ts'), 'utf8')
      const at = s.indexOf('// copied from Switchboard')
      return s.slice(at, s.indexOf('\n}\n', s.indexOf('export function classify', at))).replace('): string {', '): Task {')
    }
    assert.equal(block('usage-meter'), block('smart-select'))
  })
  it('keeps the label with Run indefinitely or a To-do wrapper', () => {
    for (const [text, label] of prompts.slice(0, 5)) {
      assert.equal(taskLabel(`${text}\n\n${INDEFINITE_TEXT}`), label, text)
      assert.equal(taskLabel(runMessage([{ id: '3f2a-9c', text, at: 1 }])), label, text)
    }
  })
  it('maps words to the contract labels', () => {
    assert.equal(taskLabel('fix the crash in login'), 'fix')
    assert.equal(taskLabel('add a button to the settings screen'), 'feature')
    assert.equal(taskLabel('review the diff'), 'review')
    assert.equal(taskLabel('audit the auth flow'), 'audit')
    assert.equal(taskLabel('research how X works'), 'research')
    assert.equal(taskLabel('rename a typo'), 'tiny')
    assert.equal(taskLabel('hello'), 'other')
  })
  it('codeTask: fix, ui, tiny and feature are code work', () => {
    for (const t of ['fix the crash in login', 'add a button to the settings screen', 'rename a typo', 'build a parser']) assert.equal(codeTask(t), true, t)
    for (const t of ['review the diff', 'audit the auth flow', 'research how X works', 'hello']) assert.equal(codeTask(t), false, t)
  })
})

describe('ledger io', () => {
  it('reads the last rows and skips torn lines', async () => {
    const dir = tmp(), file = path.join(dir, 'smart-picks.jsonl')
    try {
      logSmart(pick(), file); logSmart(fin('opus'), file)
      fs.appendFileSync(file, '{"t":"pick","at":')
      assert.equal((await readSmartRows(file)).length, 2)
      assert.equal((await readSmartRows(file, 1)).length, 1)
      assert.deepEqual(await readSmartRows(path.join(dir, 'none')), [])
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })
  it('buildSmart joins archive and done-check, writes smart-learned.json, titles the picks', async () => {
    const dir = tmp()
    try {
      const f = (n: string) => path.join(dir, n)
      logSmart(pick({ at: 10, key: 'model:10' }), f('p.jsonl'))
      fs.writeFileSync(f('a.json'), JSON.stringify([{ sessionId: 's1', name: 'Fix login', cwd: '/x/p', project: 'p', approvedAt: 20, archivedAt: 21 }]))
      const s = await buildSmart({ picks: f('p.jsonl'), archive: f('a.json'), doneCheck: f('dc'), learn: f('none.json'), learned: f('l.json') }, () => undefined)
      assert.equal(s.picks[0].verdict, 'useful')
      assert.equal(s.picks[0].title, 'Fix login')
      assert.deepEqual(s.rates, [{ kind: 'model', task: 'fix', pick: 'sonnet', n: 1, useful: 1 }])
      const learned = JSON.parse(fs.readFileSync(f('l.json'), 'utf8'))
      assert.deepEqual(learned.stats.model.fix.sonnet, { n: 1, useful: 1 })
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })
})

describe('smartRun', () => {
  const input = { text: 'fix the crash', role: 'lead', ai: 'claude' as const, usage5h: 0 }
  it('keeps the rule when nothing is learned and writes drafts with the rule reason', () => {
    const rule = pickRun(input)
    const { run, drafts } = smartRun(input, rule, 'fix the crash', {})
    assert.equal(run.model, rule.model)
    assert.equal(run.effort, rule.effort)
    assert.deepEqual(drafts.map(d => [d.kind, d.pick, d.why, d.final]), [['model', rule.model, rule.reason, undefined], ['effort', rule.effort, rule.reason, undefined]])
  })
  it('lets a learned model win and says so', () => {
    const rule = pickRun(input), other = rule.model === 'sonnet' ? 'opus' : 'sonnet'
    const { run, drafts } = smartRun(input, rule, 'fix the crash', { model: { fix: { [other]: { n: 9, useful: 9 }, [rule.model]: { n: 9, useful: 2 } } } })
    assert.equal(run.model, other)
    assert.match(drafts[0].why, /^learned: /)
  })
  it('an explicit model is the run and the final; the draft keeps what the rule would pick', () => {
    const rule = pickRun(input)
    const { run, drafts } = smartRun({ ...input, explicit: { model: 'haiku' } }, pickRun({ ...input, explicit: { model: 'haiku' } }), 'fix the crash', {})
    assert.equal(run.model, 'haiku')
    assert.equal(drafts[0].pick, rule.model)
    assert.equal(drafts[0].final, 'haiku')
  })
  it('off leaves the model at pickRun and does not draft it', () => {
    const rule = pickRun(input), other = rule.model === 'sonnet' ? 'opus' : 'sonnet'
    const { run, drafts } = smartRun(input, rule, 'fix the crash', { model: { fix: { [other]: { n: 20, useful: 20 } } } }, { kinds: { model: { mode: 'off' } } })
    assert.equal(run.model, rule.model)
    assert.equal(drafts.some(d => d.kind === 'model'), false)
  })
  it('fixed uses the task rule clamped to the role floor and logs the rule reason', () => {
    const rule = pickRun(input)
    const { run, drafts } = smartRun(input, rule, 'fix the crash', {}, { kinds: { model: { mode: 'fixed', rules: { fix: 'haiku' } } } })
    assert.equal(run.model, roleBounds('lead').model[0])
    assert.equal(drafts[0].pick, roleBounds('lead').model[0])
    assert.equal(drafts[0].why, 'your rule for fix')
  })
  it('learn mode uses global thresholds', () => {
    const rule = pickRun(input), other = rule.model === 'sonnet' ? 'opus' : 'sonnet'
    const { run } = smartRun(input, rule, 'fix the crash', { model: { fix: { [other]: { n: 4, useful: 4 }, [rule.model]: { n: 4, useful: 2 } } } }, { minN: 4, margin: 0 })
    assert.equal(run.model, other)
  })
  it('writes settings atomically and reads the cleaned value', () => {
    writeSettings(applySmartSet({}, { kind: 'model', task: 'fix', value: 'opus', mode: 'fixed', minN: 8 }, 10))
    assert.deepEqual(readSettings(), { kinds: { model: { mode: 'fixed', rules: { fix: 'opus' } } }, minN: 8, updatedAt: 10 })
  })
  it('logDrafts writes a pick, and a final when switched', async () => {
    const dir = tmp(), file = path.join(dir, 'l.jsonl')
    try {
      logDrafts([{ kind: 'model', task: 'fix', pick: 'opus', why: 'w', options: ['opus'], final: 'haiku' }], 's9', '/x', 7, file)
      assert.deepEqual((await readSmartRows(file)).map(r => r.t), ['pick', 'final'])
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })
  it('logLoop: one row for Auto; a hand pick also marks Auto switched and gets its own row', async () => {
    const dir = tmp(), file = path.join(dir, 'l.jsonl')
    try {
      logLoop('a1', '/x', { task: 'fix', pick: 'goal', why: 'w' }, 10, file)
      logLoop('a2', '/x', { task: 'fix', pick: 'turn', why: 'w', final: 'goal' }, 20, file)
      logLoop('a3', '/x', { task: 'fix', pick: 'turn', why: 'w', final: 'turn' }, 30, file)
      const rows = await readSmartRows(file)
      assert.deepEqual(rows.map(r => [r.session, r.t, r.t === 'pick' ? r.pick : r.final]), [['a1', 'pick', 'goal'], ['a2', 'pick', 'turn'], ['a2', 'final', 'goal'], ['a2', 'pick', 'goal'], ['a3', 'pick', 'turn']])
      const { stats } = computeStats(rows, () => ({ approvedAt: 99 }))
      assert.deepEqual(stats.loop.fix, { goal: { n: 2, useful: 2 }, turn: { n: 2, useful: 1 } })
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })
})

describe('question smart option', () => {
  const input = { questions: [{ header: 'Scope', question: 'Which?', options: [{ label: 'A (Recommended)' }, { label: 'B' }] }] }
  it('marks the recommended option, with its rate when learned', () => {
    assert.deepEqual(questionAsk('i', input, {})?.questions?.[0].smart, { option: 0 })
    assert.deepEqual(questionAsk('i', input, { question: { scope: { A: { n: 4, useful: 3 }, Z: { n: 4, useful: 1 } } } })?.questions?.[0].smart, { option: 0, rate: 0.5, n: 8 })
  })
  it('off leaves the question unmarked', () => {
    assert.equal(questionAsk('i', input, {}, { kinds: { question: { mode: 'off' } } })?.questions?.[0].smart, undefined)
  })
  it('fixed marks only the rule option', () => {
    const s = questionAsk('i', input, { question: { scope: { A: { n: 20, useful: 0 }, B: { n: 20, useful: 20 } } } }, { kinds: { question: { mode: 'fixed' } } })?.questions?.[0].smart
    assert.deepEqual(s, { option: 0, rate: 0, n: 20 })
  })
  it('moves to a learned better option', () => {
    const s = questionAsk('i', input, { question: { scope: { A: { n: 8, useful: 2 }, B: { n: 8, useful: 8 } } } })?.questions?.[0].smart
    assert.deepEqual(s, { option: 1, rate: 1, n: 8 })
  })
  it('marks nothing without a recommendation', () => {
    assert.equal(questionAsk('i', { questions: [{ question: 'Q', options: [{ label: 'A' }] }] }, {})?.questions?.[0].smart, undefined)
  })
})

describe('questionBucket', () => {
  it('maps real headers to the fixed set', () => {
    const want: Record<string, string> = { scope: 'scope', design: 'design', 'phone https': 'setup', rename: 'naming', 'wait picker': 'design', 'aws root': 'setup', 'auto effort': 'approach', 'next step': 'priority', 'sign off': 'finish', 'on finish': 'finish', direction: 'approach', 'spend cap': 'setup', 'board look': 'design' }
    for (const [h, b] of Object.entries(want)) assert.equal(questionBucket(h), b, h)
  })
  it('falls back to the question text, then other', () => {
    assert.equal(questionBucket('zzz', 'Which layout do you want?'), 'design')
    assert.equal(questionBucket('zzz', 'hmm'), 'other')
    assert.equal(questionBucket(undefined), 'other')
  })
  it('keeps other under 20% on a sample of real headers', () => {
    const headers = 'scope direction design backups placement to-do engineer deploy hero mirofish layout fix qa sync export refunds plugins memory map panel vault location phone https depth logo install rename $10 ceiling build codex desk aws root cloudflare header stamp designer stage ui wait picker auto pick accounts ui pick ntfy gate read spike disclosure channel3 meaning who category rows categorizer regen model structure outfits dresses split execute filters jev allow note names chat names branches auto effort aws profile tailscale send pick tools runs where phone view away access dress words just me add admins sign-in mode tie new admins measurements pair token style history policy pages activity style codes legal copy delete acct age archive colors title bar phone hero errors 404 page install path personal bits cloudtrail cf analytics subagent ask defaults ses key admin access review grant design prep depth aws timing provider rollout downgrade commitments rds cap nginx typo sources copy approach public repos enforce resend old rc'
    const known = ['to-do', 'phone https', 'aws root', 'wait picker', 'auto pick', 'ui pick', 'ntfy gate', 'read spike', 'codex desk', 'stage ui', 'memory map', 'regen model', 'jev allow', 'note names', 'chat names', 'auto effort', 'aws profile', 'pick tools', 'runs where', 'phone view', 'away access', 'dress words', 'just me', 'add admins', 'mode tie', 'new admins', 'pair token', 'style history', 'policy pages', 'style codes', 'legal copy', 'delete acct', 'title bar', 'phone hero', '404 page', 'install path', 'personal bits', 'cf analytics', 'subagent ask', 'ses key', 'admin access', 'grant design', 'prep depth', 'aws timing', 'rds cap', 'nginx typo', 'public repos', 'old rc', 'phone view', 'sign-in', '$10 ceiling', 'ntfy gate']
    let rest = headers
    const list: string[] = []
    for (const k of known) if (rest.includes(k)) { list.push(k); rest = rest.replace(k, ' ') }
    list.push(...rest.split(/\s+/).filter(Boolean))
    const other = list.filter(h => questionBucket(h) === 'other').length
    assert.ok(other / list.length < 0.2, `${other} of ${list.length} fell to other`)
  })
})

describe('mod rows', () => {
  it('a question row with a header task and a marked label joins the bucket and the bare label', async () => {
    const dir = tmp(), file = path.join(dir, 'l.jsonl')
    try {
      logSmart({ t: 'pick', at: 1, session: 's', kind: 'question', task: 'phone hero', pick: 'A (Recommended)', why: 'w', key: 'question:1' }, file)
      logSmart({ t: 'final', at: 2, session: 's', kind: 'question', key: 'question:1', final: 'A (Recommended)' }, file)
      const rows = await readSmartRows(file)
      assert.deepEqual(rows.map(r => r.t === 'pick' ? [r.task, r.pick] : r.final), [['design', 'A'], 'A'])
      assert.equal(questionBucket('naming'), 'naming')
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })
})

describe('floor and mod files', () => {
  const input = { text: 'fix the crash', role: 'lead', ai: 'claude' as const, usage5h: 0 }
  it('a strong learned haiku and low cannot pull a lead run below its floor', () => {
    const rule = pickRun(input)
    const strong = { haiku: { n: 20, useful: 20 }, low: { n: 20, useful: 20 }, [rule.model]: { n: 20, useful: 0 }, [rule.effort]: { n: 20, useful: 0 } }
    const { run, drafts } = smartRun(input, rule, 'fix the crash', { model: { fix: strong }, effort: { fix: strong } })
    assert.notEqual(run.model, 'haiku')
    assert.notEqual(run.effort, 'low')
    assert.ok(!drafts[0].options.includes('haiku') && !drafts[1].options.includes('low'))
    assert.equal(roleBounds('lead').model[0], 'sonnet')
  })
  it('reads the ledger plus every mod file in smart-picks.d, by time, skipping torn lines', async t => {
    const dir = tmp(), file = path.join(dir, 'smart-picks.jsonl')
    try {
      logSmart(pick({ at: 5 }), file)
      fs.mkdirSync(path.join(dir, 'smart-picks.d'))
      const mod = (n: string, ...r: SmartRow[]) => fs.writeFileSync(path.join(dir, 'smart-picks.d', n), r.map(x => JSON.stringify(x)).join('\n') + '\n{"t":"pick","at":')
      mod('s1-ponytail.jsonl', pick({ at: 3, kind: 'ponytail', key: 'ponytail:3' }))
      mod('s1-role.jsonl', pick({ at: 9, kind: 'role', key: 'role:9' }))
      fs.writeFileSync(path.join(dir, 'smart-picks.d', 'notes.txt'), 'x')
      assert.deepEqual((await readSmartRows(file)).map(r => r.at), [3, 5, 9])
      assert.deepEqual((await readSmartRows(file, 2)).map(r => r.at), [5, 9])
      // Kept between two reads until a file changes, and only the files that can hold one of the newest rows are opened.
      const opened: string[] = [], open = fs.openSync
      t.mock.method(realFs, 'openSync', ((f: string, ...a: [string]) => { opened.push(path.basename(f)); return open(f, ...a) }) as typeof open)
      await readSmartRows(file)
      assert.equal(opened.length, 0)
      const day = (f: string, n: number) => fs.utimesSync(path.join(dir, 'smart-picks.d', f), new Date(n * 86_400_000), new Date(n * 86_400_000))
      mod('s2-role.jsonl', pick({ at: 20 * 86_400_000, kind: 'role', key: 'role:20' })); day('s2-role.jsonl', 20)
      mod('s3-role.jsonl', pick({ at: 10 * 86_400_000, kind: 'role', key: 'role:10' })); day('s3-role.jsonl', 10)
      assert.equal((await readSmartRows(file, 1, 21 * 86_400_000)).length, 1)
      assert.ok(!opened.includes('s3-role.jsonl'), opened.join(' '))
      for (const f of ['s2-role.jsonl', 's3-role.jsonl']) fs.rmSync(path.join(dir, 'smart-picks.d', f))
      const old = new Date(Date.now() - 61 * 86_400_000)
      fs.utimesSync(path.join(dir, 'smart-picks.d', 's1-role.jsonl'), old, old)
      assert.deepEqual((await readSmartRows(file)).map(r => r.at), [3, 5])
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })
})
