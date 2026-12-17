import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { ChatProfile, Installed } from '../src/hub/types'
import { applyPicks, designSet, indexPick, noCodeMode, pickTools, readSmart, smartEvent, watchTools, withGoal } from '../src/hub/smart-tools'
import { defaultProfile as makeDefaultProfile } from '../src/hub/tools'

const inv: Installed[] = [
  { kind: 'plugin', name: 'superpowers@superpowers-dev', enabled: true },
  { kind: 'plugin', name: 'impeccable@impeccable', enabled: true },
  { kind: 'plugin', name: 'stitch-design@google-labs-code-stitch-skills', enabled: true },
  { kind: 'plugin', name: 'pixelfx@pixelfx', enabled: true },
  { kind: 'plugin', name: 'aws-core@claude-plugins-official', enabled: true },
  { kind: 'plugin', name: 'bland@bland', enabled: true, held: true },
  { kind: 'plugin', name: 'security-guidance@claude-code-plugins', enabled: false },
  { kind: 'skill', name: 'animate', enabled: true },
  { kind: 'skill', name: 'accessible-motion', enabled: true },
  { kind: 'skill', name: 'animation-styles', enabled: true },
  { kind: 'skill', name: 'dataviz', enabled: true },
  { kind: 'skill', name: 'phone', enabled: true },
  { kind: 'asset', name: 'linear.app', enabled: true, source: 'library', path: '/lib/linear.app/DESIGN.md' },
  { kind: 'asset', name: 'vercel', enabled: true, source: 'library', path: '/lib/vercel/DESIGN.md' },
]
const names = (ps: { name: string }[]) => ps.map(p => p.name).sort()
const off = (): ChatProfile => ({
  plugins: Object.fromEntries(inv.filter(i => i.kind === 'plugin').map(i => [i.name, i.name.startsWith('superpowers')])),
  skills: Object.fromEntries(inv.filter(i => i.kind === 'skill').map(i => [i.name, false])),
  assets: { '/lib/linear.app/DESIGN.md': false, '/lib/vercel/DESIGN.md': false },
})

test('designSet: every installed design skill and stitch plugin, pixelfx only for pixel art', () => {
  assert.deepEqual(names(designSet(inv, false)), ['accessible-motion', 'animate', 'animation-styles', 'dataviz', 'impeccable@impeccable', 'stitch-design@google-labs-code-stitch-skills'])
  assert.ok(names(designSet(inv, true)).includes('pixelfx@pixelfx'))
})

test('pickTools: design keywords and the designer role fire the design set with their rule', () => {
  const byWord = pickTools('Polish the settings page layout and hover states', undefined, inv)
  assert.ok(names(byWord).includes('animate'))
  assert.match(byWord.find(p => p.name === 'animate')!.rule, /design words/)
  const byRole = pickTools('', 'designer', inv)
  assert.ok(names(byRole).includes('impeccable@impeccable'))
  assert.match(byRole[0].rule, /designer role/)
})

test('pickTools: other rules by keyword, nothing for a plain task, never a flagged plugin', () => {
  assert.deepEqual(names(pickTools('Deploy the lambda with the AWS CDK', undefined, inv)), ['aws-core@claude-plugins-official'])
  const founder: Installed[] = [{ kind: 'plugin', name: 'founder@emotix', enabled: true }]
  assert.deepEqual(names(pickTools('Work out a pricing strategy for the app', undefined, founder)), ['founder@emotix'])
  assert.deepEqual(names(pickTools('Draft the pitch deck before we fundraise', undefined, founder)), ['founder@emotix'])
  assert.deepEqual(pickTools('Fix the off by one in the parser', undefined, inv), [])
  assert.deepEqual(pickTools('~/.claude/switchboard/aws-prefs.json browsers maps the folder; aws-prefs maps clearcard to Default', undefined, inv), [])
  assert.ok(!names(pickTools('security review of the UI', 'designer', inv)).includes('security-guidance@claude-code-plugins'))
})

test('pickTools: browser and scraping words turn on their matching tools', () => {
  const inv: Installed[] = [...jinv, { kind: 'plugin', name: 'playwright@claude-plugins-official', enabled: true }, { kind: 'mcp', name: 'mcp:scrapling', enabled: true }]
  assert.ok(names(pickTools('Run the end-to-end suite', undefined, inv)).includes('playwright@claude-plugins-official'))
  for (const word of ['scrapling', 'scrape', 'scraping', 'crawl', 'crawler', 'anti-bot']) assert.ok(names(pickTools(`Use ${word} on this site`, undefined, inv)).includes('mcp:scrapling'), word)
})

test('indexPick: a named brand first, else the index lines sharing the most words', () => {
  const index = '- `linear.app`: near-black, one lavender accent, hairline panels. A dense dark app that should feel crafted and calm.\n- `vercel`: black and white duet. Developer platform pages, deploy or status UI.'
  assert.deepEqual(indexPick('make it look like vercel', index, inv), ['/lib/vercel/DESIGN.md'])
  assert.deepEqual(indexPick('a dense dark app, crafted panels', index, inv), ['/lib/linear.app/DESIGN.md'])
  assert.deepEqual(indexPick('fix it', index, inv), [])
})

test('applyPicks: turns picks on, records the rule, turns off only what it turned on', () => {
  const picks = pickTools('Redesign the dashboard UI', undefined, inv)
  const first = applyPicks(off(), inv, picks, undefined, 1)
  assert.equal(first.profile.skills.animate, true)
  assert.ok(first.record.on.animate)
  assert.ok(first.changed && first.record.pending)
  // The next task fires other rules, so what it switched on goes back off.
  const second = applyPicks(first.profile, inv, pickTools('Deploy to AWS', undefined, inv), first.record, 2)
  assert.equal(second.profile.skills.animate, false)
  assert.equal(second.profile.plugins['aws-core@claude-plugins-official'], true)
  assert.ok(!second.record.on.animate)
})

test('applyPicks: a prompt with no picks keeps the last set', () => {
  const first = applyPicks(off(), inv, pickTools('Redesign the UI', undefined, inv), undefined, 1)
  const again = applyPicks(first.profile, inv, [], first.record, 2)
  assert.equal(again.profile.skills.animate, true)
  assert.equal(again.changed, false)
})

test('applyPicks: a held tool is refused, left off and listed', () => {
  const r = applyPicks(off(), inv, pickTools('Make a Bland voice agent phone call', undefined, inv), undefined, 1)
  assert.equal(r.profile.plugins['bland@bland'], false)
  assert.deepEqual(r.record.refused, ['bland@bland'])
})

test('smartEvent: prompt replaces, SubagentStart adds the role, SessionStart clears pending', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-'))
  const id = '0a9fa6a8-a134-4239-9fd6-258745d9ebe5'
  try {
    const p = smartEvent({ hook_event_name: 'UserPromptSubmit', session_id: id, prompt: 'Restyle the landing page' }, off(), inv, dir, '', 1)
    assert.equal(p?.skills.animate, true)
    assert.equal(readSmart([id], dir)[id].pending, true)
    smartEvent({ hook_event_name: 'SubagentStart', session_id: id, agent_type: 'designer', agent_id: 'a1' }, p!, inv, dir, '', 2)
    assert.match(readSmart([id], dir)[id].why['impeccable@impeccable'], /design/)
    smartEvent({ hook_event_name: 'SessionStart', session_id: id, source: 'resume' }, p!, inv, dir, '', 3)
    assert.equal(readSmart([id], dir)[id].pending, false)
    // A subagent's prompt is not Kenneth's task.
    assert.equal(smartEvent({ hook_event_name: 'UserPromptSubmit', session_id: id, agent_id: 'a1', prompt: 'aws' }, p!, inv, dir, '', 4), undefined)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('watchTools: many changes in a burst push one refresh; a missing path is skipped', async () => {
  const listeners: Array<() => void> = []
  let closed = 0
  const fake = {
    watch: (p: string, fn: () => void) => {
      if (p === '/missing') throw new Error('ENOENT')
      listeners.push(fn)
      return { close: () => { closed++ } }
    },
  }
  let refreshes = 0
  const stop = watchTools(['/a', '/missing', '/b'], () => { refreshes++ }, 20, fake)
  listeners[0](); listeners[1](); listeners[0]()
  await new Promise(r => setTimeout(r, 50))
  assert.equal(refreshes, 1)
  listeners[1]()
  await new Promise(r => setTimeout(r, 50))
  assert.equal(refreshes, 2)
  stop()
  assert.equal(closed, 2)
})

test('watchTools: a rename right before stop never reopens a watch', async () => {
  const listeners: Array<(event?: string) => void> = []
  let opened = 0, closed = 0
  const fake = { watch: (_p: string, fn: (event?: string) => void) => { opened++; listeners.push(fn); return { close: () => { closed++ } } } }
  const stop = watchTools(['/a'], () => {}, 5, fake)
  listeners[0]('rename')
  stop()
  await new Promise(r => setTimeout(r, 80))
  assert.equal(opened, 1)
  assert.equal(closed, 1)
})

test('withGoal: a first message naming AWS starts the chat with aws-core on; a held one stays off', () => {
  const d = defaultProfile(inv)
  assert.equal(d.plugins['aws-core@claude-plugins-official'], false)
  assert.equal(withGoal(d, 'deploy the lambda behind API Gateway', inv).plugins['aws-core@claude-plugins-official'], true)
  assert.equal(withGoal(d, 'set up a voice agent pathway in bland', inv).plugins['bland@bland'], false)
  assert.deepEqual(withGoal(d, 'fix the flaky unit test', inv), d)
  for (const t of ['fix growth of the array', 'dedupe competitors in the engine', 'trace the code pathways', 'amplify the log signal']) assert.deepEqual(withGoal(d, t, inv), d, t)
})

// actions.ts needs vscode, so its text is read from the source.
const INDEFINITE_TEXT = /INDEFINITE_TEXT = '([^']+)'/.exec(fs.readFileSync(path.join(__dirname, '../src/hub/actions.ts'), 'utf8'))![1]

test('pickTools: a skill the message names stays on', () => {
  const inv: Installed[] = [{ kind: 'skill', name: 'adjust', enabled: true }, { kind: 'skill', name: 'risk-assess', enabled: true }]
  assert.deepEqual(names(pickTools('Use the adjust skill to handle this saved research report.', undefined, inv)), ['adjust'])
  assert.deepEqual(names(pickTools('then /risk-assess the change', undefined, inv)), ['risk-assess'])
  assert.deepEqual(pickTools('adjust the padding on the risk page', undefined, inv), [])
  assert.deepEqual(pickTools('which adjust SKILL.md item 3 now names', undefined, inv), [])
  const named: Installed[] = [{ kind: 'skill', name: 'crowd-ab', enabled: true }, { kind: 'skill', name: 'self-improve', enabled: true }]
  assert.deepEqual(names(pickTools('each round runs crowd-ab on every option', undefined, named)), ['crowd-ab'])
  assert.deepEqual(pickTools('the crowd-ab winner from chat 1447c5f1', undefined, named), [])
  assert.deepEqual(pickTools('Undo: cp ~/.claude/self-improve/runs/x/previous.md kit/rules.md', undefined, named), [])
})

test('pickTools: a design word inside a path or file name picks nothing', () => {
  for (const t of ['check GET /hub/chat/screen gives 200', 'it adds 51 DESIGN.md brand entries to extension/kit/design-md', 'add the sentence to qa.md and designer.md', 'after the ai-component-audit worktree is committed'])
    assert.deepEqual(pickTools(t, undefined, inv), [], t)
  assert.ok(names(pickTools('improve the UI/UX of the settings', undefined, inv)).includes('animate'))
  assert.deepEqual(pickTools('fix the rows, then confirm on screen', undefined, inv), [])
  assert.ok(names(pickTools('the settings screen flickers', undefined, inv)).includes('animate'))
})

test('pickTools: research selects deep-research only in the user prompt', () => {
  const inv: Installed[] = [{ kind: 'skill', name: 'deep-research', enabled: true }]
  assert.deepEqual(names(pickTools('research', undefined, inv)), ['deep-research'])
  assert.deepEqual(pickTools('fix the parser (filed by research)', undefined, inv), [])
  assert.deepEqual(pickTools('look at https://example.com/research and web/components/research-library.tsx', undefined, inv), [])
  assert.deepEqual(names(pickTools('the research tab is broken, do some research.', undefined, inv)), ['deep-research'])
  assert.deepEqual(pickTools("check the Research window's 3 waiting chats come back", undefined, inv), [])
  assert.deepEqual(pickTools('researcher reports have no length cap', undefined, inv), [])
})

test('pickTools: Switchboard\'s Run indefinitely text picks nothing, the user\'s own words still do', async () => {
  const { INDEFINITE_ROUND, goalRound } = await import('../src/hub/indefinite')
  assert.match(INDEFINITE_TEXT, /add components/)
  const inv: Installed[] = [{ kind: 'skill', name: 'apple-design', enabled: true }, { kind: 'plugin', name: 'aws-core@x', enabled: true }]
  assert.deepEqual(pickTools(`Make sure the setup is right.\n\n${INDEFINITE_TEXT}`, undefined, inv), [])
  assert.deepEqual(pickTools(INDEFINITE_ROUND, undefined, inv), [])
  assert.deepEqual(pickTools(goalRound('/p/.switchboard/goals/x.md'), undefined, inv), [])
  assert.deepEqual(pickTools(`${INDEFINITE_TEXT}\n\nRedesign the layout`, undefined, inv).map(p => p.name), ['apple-design'])
})

test('withGoal: mobile-agent-testers starts off and mobile app test words turn it on', () => {
  const mob = [...inv, { kind: 'plugin', name: 'mobile-agent-testers@mobile-agent-testers', enabled: true } as Installed]
  const d = defaultProfile(mob)
  assert.equal(d.plugins['mobile-agent-testers@mobile-agent-testers'], false)
  assert.equal(withGoal(d, 'test my iOS app on 20 iOS simulators', mob).plugins['mobile-agent-testers@mobile-agent-testers'], true)
  assert.equal(withGoal(d, 'fix the phone layout of the web app', mob).plugins['mobile-agent-testers@mobile-agent-testers'], false)
})

test('withGoal: claude-seo starts off and SEO words turn it on', () => {
  const seo = [...inv, { kind: 'plugin', name: 'claude-seo@agricidaniel-claude-seo', enabled: true } as Installed]
  const d = defaultProfile(seo)
  assert.equal(d.plugins['claude-seo@agricidaniel-claude-seo'], false)
  assert.equal(withGoal(d, 'On bing seo has no website logo when searched', seo).plugins['claude-seo@agricidaniel-claude-seo'], true)
  assert.equal(withGoal(d, 'fix the sitemap and schema markup', seo).plugins['claude-seo@agricidaniel-claude-seo'], true)
  assert.equal(withGoal(d, 'fix the flaky unit test', seo).plugins['claude-seo@agricidaniel-claude-seo'], false)
})

import { jevStart, memoAsk, readPrecedence, setPrecedence } from '../src/hub/smart-tools'
import { toolsNote } from '../src/hub/tools'

const jinv: Installed[] = [
  { kind: 'plugin', name: 'superpowers@x', enabled: true },
  { kind: 'plugin', name: 'chart-kit@x', enabled: true, description: 'charts' },
  { kind: 'plugin', name: 'sound@x', enabled: true, description: 'audio tools' },
  { kind: 'plugin', name: 'mystery@x', enabled: true },
  { kind: 'plugin', name: 'keepme@x', enabled: true },
  { kind: 'plugin', name: 'nope@x', enabled: true },
  { kind: 'skill', name: 'phone', enabled: true, description: 'call me' },
]
const scores = (m: Record<string, number>) => async () => m
const defaultProfile = (inv: Installed[]) => makeDefaultProfile(inv, path.join(os.tmpdir(), `smart-home-${process.pid}`))

test('jevStart: asks only about the user prompt and skips an empty prompt', async () => {
  const tasks: string[] = []
  for (const text of [`fix the parser\n\n${INDEFINITE_TEXT}`, INDEFINITE_TEXT]) {
    await jevStart(defaultProfile(jinv), text, jinv, {}, async task => { tasks.push(task); return {} })
  }
  assert.deepEqual(tasks, ['fix the parser'])
})

test('jevStart: crowd-ab and memory-fix stay on at a zero score', async () => {
  const inv: Installed[] = [...jinv, { kind: 'skill', name: 'crowd-ab', enabled: true }, { kind: 'skill', name: 'memory-fix', enabled: true }]
  const { profile } = await jevStart(defaultProfile(inv), 'fix the parser', inv, {}, scores({ 'crowd-ab': 0, 'memory-fix': 0, phone: 0 }))
  assert.equal(profile.skills['crowd-ab'], true)
  assert.equal(profile.skills['memory-fix'], true)
  assert.equal(profile.skills.phone, false)
})

test('jevStart: confident no goes off, yes and unsure stay on, ALWAYS and precedence win', async () => {
  const r = await jevStart(defaultProfile(jinv), 'fix the parser', jinv, { 'keepme@x': 'always', 'nope@x': 'never' }, scores({ 'chart-kit@x': 0.9, 'sound@x': 0.05, 'phone': 0.1, 'keepme@x': 0.01 }))
  assert.equal(r.profile.plugins['superpowers@x'], true)
  assert.equal(r.profile.plugins['chart-kit@x'], true)
  assert.equal(r.profile.plugins['sound@x'], false)
  assert.equal(r.profile.plugins['mystery@x'], true)
  assert.equal(r.profile.plugins['keepme@x'], true)
  assert.equal(r.profile.plugins['nope@x'], false)
  assert.equal(r.profile.skills.phone, false)
  assert.equal(r.why['sound@x'], 'Jev: not needed (0.05)')
  assert.equal(r.why['chart-kit@x'], 'Jev: needed (0.90)')
  assert.equal(r.why['keepme@x'], undefined)
})

test('jevStart: regex picks stay on over a Jev no; empty message and Jev failure keep today\'s profile', async () => {
  const withAws: Installed[] = [...inv, { kind: 'plugin', name: 'x@y', enabled: true }]
  const r = await jevStart(defaultProfile(withAws), 'Deploy the lambda with the AWS CDK', withAws, {}, scores({ 'aws-core@claude-plugins-official': 0.01, 'x@y': 0.01 }))
  assert.equal(r.profile.plugins['aws-core@claude-plugins-official'], true)
  assert.equal(r.profile.plugins['x@y'], false)
  const empty = await jevStart(defaultProfile(jinv), '  ', jinv, { 'nope@x': 'never' }, async () => { throw new Error('no call') })
  assert.equal(empty.profile.plugins['sound@x'], true)
  assert.equal(empty.profile.plugins['nope@x'], false)
  const down = await jevStart(defaultProfile(jinv), 'fix the parser', jinv, {}, async () => undefined)
  assert.deepEqual(down.profile, defaultProfile(jinv))
  const boom = await jevStart(defaultProfile(jinv), 'fix the parser', jinv, {}, async () => { throw new Error('x') })
  assert.deepEqual(boom.profile, defaultProfile(jinv))
})

test('jevStart: the same prompt keeps its tools while Jev\'s scores jitter; a failed answer is asked again', async () => {
  let calls = 0
  const jitter = memoAsk(async () => ({ 'sound@x': calls++ % 2 ? 0.31 : 0.29 }))
  const sound = async (ask: typeof jitter, text = 'fix the parser') => (await jevStart(defaultProfile(jinv), text, jinv, {}, ask)).profile.plugins['sound@x']
  const [a, b] = await Promise.all([sound(jitter), sound(jitter)])
  assert.equal(b, a)
  assert.equal(await sound(jitter), a)
  assert.equal(calls, 1)
  await sound(jitter, 'fix the lexer')
  assert.equal(calls, 2)
  let up = false
  const flaky = memoAsk(async () => up ? { 'sound@x': 0.1 } : undefined)
  assert.equal(await sound(flaky), true)
  up = true
  assert.equal(await sound(flaky), false)
})

test('jevStart: Jev never turns Workflow on, the user\'s workflow words do', async () => {
  const inv: Installed[] = [{ kind: 'builtin', name: 'Workflow', enabled: true }]
  const base = defaultProfile(inv)
  assert.equal(base.extras?.Workflow, false)
  assert.equal((await jevStart(base, 'Run ab tests along with mirofish', inv, {}, scores({ Workflow: 0.95 }))).profile.extras?.Workflow, false)
  assert.equal((await jevStart(base, 'use a workflow to fan out the review', inv, {}, scores({ Workflow: 0.01 }))).profile.extras?.Workflow, true)
})

test('jevStart: scrapling needs a sure Jev score and stays off when Jev is down or unsure', async () => {
  const inv: Installed[] = [{ kind: 'mcp', name: 'mcp:scrapling', enabled: true }]
  const base = defaultProfile(inv)
  assert.equal(base.extras?.['mcp:scrapling'], false)
  assert.equal((await jevStart(base, 'Research a page', inv, {}, scores({ 'mcp:scrapling': 0.69 }))).profile.extras?.['mcp:scrapling'], false)
  assert.equal((await jevStart(base, 'Research a page', inv, {}, scores({ 'mcp:scrapling': 0.7 }))).profile.extras?.['mcp:scrapling'], true)
  assert.equal((await jevStart(base, 'Research a page', inv, {}, async () => undefined)).profile.extras?.['mcp:scrapling'], false)
})

test('jevStart: Claude Docs needs a sure score and document words still select it', async () => {
  const inv: Installed[] = [{ kind: 'mcp', name: 'mcp:claude.ai Claude Docs', enabled: true }]
  const base = defaultProfile(inv)
  assert.equal(base.extras?.['mcp:claude.ai Claude Docs'], false)
  assert.equal((await jevStart(base, 'Read a page', inv, {}, scores({ 'mcp:claude.ai Claude Docs': 0.69 }))).profile.extras?.['mcp:claude.ai Claude Docs'], false)
  assert.equal((await jevStart(base, 'Read a page', inv, {}, scores({ 'mcp:claude.ai Claude Docs': 0.7 }))).profile.extras?.['mcp:claude.ai Claude Docs'], true)
  assert.equal((await jevStart(base, 'Find a document', inv, {}, scores({ 'mcp:claude.ai Claude Docs': 0.01 }))).profile.extras?.['mcp:claude.ai Claude Docs'], true)
})

test('jevStart: close-out tools (aar, humanizer) stay on over a Jev no and are not asked', async () => {
  const inv: Installed[] = [{ kind: 'skill', name: 'aar', enabled: true }, { kind: 'plugin', name: 'humanizer@humanizer', enabled: true }]
  let asked: string[] = []
  const r = await jevStart(defaultProfile(inv), 'fix the parser', inv, {}, async (_task, items) => { asked = items.map(i => i.name); return { aar: 0.06, 'humanizer@humanizer': 0.1 } })
  assert.deepEqual(asked, [])
  assert.equal(r.profile.skills.aar, true)
  assert.equal(r.profile.plugins['humanizer@humanizer'], true)
  const prev = { why: {}, on: { aar: 'x', 'humanizer@humanizer': 'x' }, refused: [], library: [], pending: false, at: 0 }
  const later = applyPicks(r.profile, inv, [{ name: 'other', kind: 'skill', rule: 'r' }], prev)
  assert.equal(later.profile.skills.aar, true)
  assert.equal(later.profile.plugins['humanizer@humanizer'], true)
})

test('jevStart: the gated playwright plugin is not a Jev candidate', async () => {
  const inv: Installed[] = [{ kind: 'plugin', name: 'playwright@claude-plugins-official', enabled: true }]
  let asked: string[] = []
  await jevStart(defaultProfile(inv), 'Fix a parser', inv, {}, async (_task, items) => { asked = items.map(i => i.name); return {} })
  assert.deepEqual(asked, [])
})

test('precedence store: only always and never kept, auto deletes', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'prec-')), 'p.json')
  assert.deepEqual(readPrecedence(f), {})
  setPrecedence('a', 'always', f); setPrecedence('b', 'never', f); setPrecedence('c', 'auto', f)
  assert.deepEqual(readPrecedence(f), { a: 'always', b: 'never' })
  setPrecedence('a', 'auto', f)
  assert.deepEqual(readPrecedence(f), { b: 'never' })
})

test('toolsNote: lists every off plugin and skill with what it is for, capped', () => {
  const p = { plugins: { 'sound@x': false, 'chart-kit@x': true }, skills: { phone: false } }
  const n = toolsNote(p, undefined, { 'sound@x': 'audio tools', phone: 'call me' })
  assert.match(n, /sound \(audio tools\)/)
  assert.match(n, /phone \(call me\)/)
  assert.doesNotMatch(n, /chart-kit/)
  const many = { plugins: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`p${i}@x`, false])), skills: {} }
  assert.match(toolsNote(many), /and 25 more/)
})

const xinv: Installed[] = [
  ...jinv,
  { kind: 'builtin', name: 'Artifact', enabled: true },
  { kind: 'builtin', name: 'Workflow', enabled: true },
  { kind: 'mcp', name: 'mcp:posthog', enabled: true },
  { kind: 'mcp', name: 'mcp:claude.ai Claude Docs', enabled: true },
]
const DOCS = 'mcp:claude.ai Claude Docs'

test('jevStart: a built-in goes on only at 0.7, an MCP server off only under 0.3, precedence wins', async () => {
  const at = async (m: Record<string, number>, prec: Record<string, 'always' | 'never'> = {}) => jevStart(defaultProfile(xinv), 'fix the parser', xinv, prec, scores(m))
  const r = await at({ Artifact: 0.69, Workflow: 0.71, 'mcp:posthog': 0.29, [DOCS]: 0.31 })
  assert.deepEqual(r.profile.extras, { Artifact: false, Workflow: false, 'mcp:posthog': false, [DOCS]: false })
  assert.equal((await at({ Artifact: 0.7 })).profile.extras?.Artifact, true)
  assert.match(r.why.Artifact, /^Jev: 69% likely to be needed, goes on at 70%$/)
  assert.equal(r.why['mcp:posthog'], 'Jev: not needed (0.29)')
  assert.deepEqual((await at({ Artifact: 0.1, 'mcp:posthog': 0.1 }, { Artifact: 'always', 'mcp:posthog': 'always', [DOCS]: 'never' })).profile.extras, { Artifact: true, Workflow: false, 'mcp:posthog': true, [DOCS]: false })
})

test('jevStart: Jev down keeps built-ins and on-demand servers off, keywords still count', async () => {
  const r = await jevStart(defaultProfile(xinv), 'run a workflow over the chats', xinv, {}, async () => undefined)
  assert.deepEqual(r.profile.extras, { Artifact: false, Workflow: true, 'mcp:posthog': false, [DOCS]: false })
})

test('pickTools: built-ins and servers by their words, a server by its name, never by a word inside another', () => {
  assert.deepEqual(names(pickTools('Read https://claude.ai/artifact/Htpnb2JA first', undefined, xinv)), ['Artifact'])
  assert.deepEqual(names(pickTools('Publish it as an artifact', undefined, xinv)), ['Artifact'])
  assert.deepEqual(names(pickTools('Give me a doc with everything in it', undefined, xinv)), [DOCS])
  assert.deepEqual(names(pickTools('Check PostHog for the funnel', undefined, xinv)), ['mcp:posthog'])
  for (const t of ['clean the build artifacts', 'fix the posthogger class', 'rename the github workflow file']) assert.deepEqual(pickTools(t, undefined, xinv), [], t)
})

test('applyPicks: a built-in goes on in extras, and the rest of the profile rides along', () => {
  const p: ChatProfile = { ...defaultProfile(xinv), indefinite: 5 }
  const r = applyPicks(p, xinv, pickTools('ultracode this', undefined, xinv), undefined, 1)
  assert.equal(r.profile.extras!.Workflow, true)
  assert.equal(r.profile.extras!['mcp:posthog'], false)
  assert.equal(r.profile.indefinite, 5)
  const back = applyPicks(r.profile, xinv, pickTools('publish it as an artifact', undefined, xinv), r.record, 2)
  assert.deepEqual([back.profile.extras!.Workflow, back.profile.extras!.Artifact], [false, true])
})

test('noCodeMode: Chrome, computer use and social feed words start a chat without Code Mode; the message can choose', () => {
  for (const t of [
    "Scroll Kenneth's Instagram (Chrome profile kennethkang0715) for coding reels",
    'Instagram scroll in a chat with Code Mode off',
    'use claude-in-chrome to check the dashboard',
    'needs computer use to click through System Settings',
    'read my gmail inbox in the signed-in Chrome',
    'check my screen and tell me what the error says',
    "look at Kenneth's screen while the build runs",
    "can you see what's on my display",
    'take a screenshot of my desktop',
  ]) assert.equal(noCodeMode(t), true, t)
  for (const t of [
    'fix the layout of the chat list',
    'make Switchboard know when to use code mode',
    'scroll my Instagram but keep code mode on',
    'open the page in Chrome for Kenneth',
    'redesign the settings screen',
    'take a screenshot of the page with agent-browser',
    'make the layout fit on my screen',
    'check my desktop app build',
    'save the file to my desktop',
    'check my screen with code mode on',
  ]) assert.equal(noCodeMode(t), false, t)
})
