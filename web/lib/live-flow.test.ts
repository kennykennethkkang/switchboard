import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CrowdLive, MirofishState, TestLiveRun, TestProfile } from './hub-types'
import { brief, crowdRunSteps, crowdSettings, crowdSteps, labProfile, light, localSteps, mirofishRunSteps, mirofishSettings, mirofishSteps, runSteps, sourceSteps, type Step } from './live-flow'

const crowd = (over: Partial<CrowdLive> = {}): CrowdLive => ({ run: 'r', startedAt: 0, lastAt: 50_000, items: 2000, done: 1340, ended: false, votes: [{ label: 'List', n: 402 }, { label: 'Map', n: 188 }], noPreference: 80, feed: [], ...over })
const sim = (over: Partial<MirofishState> = {}): MirofishState => ({ simId: 's', step: 'rounds', round: 7, rounds: 10, percent: 70, etaMs: 460_000, reportReady: false, ...over })
const run = (over: Partial<TestLiveRun> = {}): TestLiveRun => ({ id: 'x', tool: 'mirofish', project: '*', goal: 'g', labels: ['A'], at: 0, state: 'running', tail: [], ...over })
const states = (s: Step[]) => s.map(x => x.state).join(' ')
const lit = (s: Step[]) => s.find(x => x.state === 'now' || x.state === 'bad')

test('light keeps skips and marks the rest around the lit step', () => {
  const s = light([{ id: 'a', title: 'A' }, { id: 'b', title: 'B', state: 'skip' }, { id: 'c', title: 'C' }, { id: 'd', title: 'D' }], 2, 'bad', 'why')
  assert.equal(states(s), 'done skip bad next')
  assert.equal(s[2].note, 'why')
  assert.equal(states(light(s, 4)), 'done skip done done')
})

test('brief keeps detail only on the lit step', () => {
  const s = brief(crowdSteps(crowd()))
  assert.deepEqual(s.filter(x => x.detail).map(x => x.id), ['rate'])
})

test('crowd: pilot, ratings, stopped and finished', () => {
  assert.equal(lit(crowdSteps(crowd({ done: 12 })))?.id, 'pilot')
  const live = crowdSteps(crowd())
  assert.equal(states(live), 'done done now next next')
  assert.equal(live[2].detail, '1,340 of 2,000 ratings')
  assert.equal(live[3].detail, 'List 68%, Map 32% of 590 who picked')
  assert.match(live[0].detail ?? '', /^1,000 synthetic users/)
  const stopped = lit(crowdSteps(crowd({ stopped: true })))
  assert.equal(stopped?.state, 'bad')
  assert.equal(stopped?.note, 'No new rating for 5 minutes')
  const over = crowdSteps(crowd({ ended: true, done: 2000 }))
  assert.equal(states(over), 'done done done done done')
  assert.equal(over[4].detail, 'List won')
})

test('crowd: a haiku panel counts one pick per persona and has no pilot', () => {
  const p = crowdSteps(crowd({ panel: true, items: 30, done: 6 }))
  assert.match(p[0].detail ?? '', /^30 synthetic users/)
  assert.equal(states(p), 'done skip now next next')
  assert.equal(p[2].detail, '6 of 30 panel picks')
})

test('mirofish: rounds, stall, grace, report, give up, saved', () => {
  const r = mirofishSteps(sim())
  assert.equal(lit(r)?.id, 'rounds')
  assert.equal(r[3].detail, 'Round 7 of 10, about 8 min left')
  const stalled = lit(mirofishSteps(sim({ stalled: true })))
  assert.deepEqual([stalled?.state, stalled?.detail], ['bad', 'Round 7 of 10'])
  assert.equal(lit(mirofishSteps(sim({ step: 'report', round: 10 })))?.id, 'grace')
  const rep = mirofishSteps(sim({ step: 'report', round: 10, reportId: 'r1', reportPercent: 40, reportSections: 2 }))
  assert.equal(lit(rep)?.id, 'report')
  assert.equal(rep[5].detail, '40% written, 2 sections')
  const gave = lit(mirofishSteps(sim({ step: 'report', reportId: 'r1', reportGaveUp: true, reportError: 'Report stalled at 40%' })))
  assert.deepEqual([gave?.id, gave?.state, gave?.note], ['report', 'bad', 'Report stalled at 40%'])
  assert.equal(states(mirofishSteps(sim({ step: 'done', saved: true }))), 'done done done done done done done')
  assert.equal(lit(mirofishSteps(sim({ step: 'done' })))?.id, 'saved')
})

test('a MiroFish run from Setup is lit from the sb-pilot lines', () => {
  const tail = ['tier auto: local (qwen3-mirofish)', '1/6 upload seeds', '2/6 build graph', '3/6 make 20 agents', '4/6 prepare config', '5/6 run 10 rounds', 'round 7/10: 23 posts']
  const s = mirofishRunSteps(run({ tail }))
  assert.equal(states(s), 'done done done now skip next next')
  assert.equal(s[3].detail, 'round 7/10: 23 posts')
  assert.equal(s[0].detail, 'tier auto: local (qwen3-mirofish)')
  assert.equal(lit(mirofishRunSteps(run({ tail: ['6/6 report'] })))?.id, 'report')
  assert.equal(lit(mirofishRunSteps(run({ tail: [] })))?.id, 'tier')
  const failed = lit(mirofishRunSteps(run({ tail: ['3/6 create simulation'], state: 'failed', code: 1 })))
  assert.deepEqual([failed?.id, failed?.state, failed?.note], ['agents', 'bad', 'Exit 1'])
  assert.equal(states(mirofishRunSteps(run({ state: 'done' }))), 'done done done done skip done done')
})

test('a crowd run from Setup: pilot, over cap, panel, spent', () => {
  const c = (tail: string[], over: Partial<TestLiveRun> = {}) => crowdRunSteps(run({ tool: 'crowd', tail, ...over }))
  assert.equal(lit(c(['Estimate before pilot: 2000 calls']))?.id, 'pilot')
  assert.equal(lit(c(['Pilot: 10 personas cost $0.00050']))?.id, 'rate')
  const cap = lit(c(['Pilot: 10 personas cost $2', 'Over cap $1; stopping.'], { state: 'failed', code: 2 }))
  assert.deepEqual([cap?.id, cap?.state], ['rate', 'bad'])
  assert.equal(lit(c(['Over cap $1; stopping.']))?.state, 'bad')
  const panel = c(['Jev unavailable: haiku panel of 30 via claude -p'])
  assert.equal(states(panel), 'done skip now next next')
  assert.equal(states(c(['Spent $0.0500, 0 errors.'], { state: 'done', code: 0 })), 'done done done done done')
})

test('source check: running, then done with or without a report', () => {
  const src = { url: 'https://a.org', band: 'Reliable' as const, score: 90, reasons: [] }
  const base = { id: 's', question: 'Q?', at: 0, sources: [] as typeof src[] }
  assert.equal(lit(sourceSteps({ ...base, done: false }))?.id, 'sources')
  const scoring = sourceSteps({ ...base, done: false, sources: [src] })
  assert.equal(lit(scoring)?.id, 'score')
  assert.equal(scoring[2].detail, '1 scored so far')
  const done = sourceSteps({ ...base, done: true, sources: [src] })
  assert.equal(states(done), 'done done done done skip')
  assert.equal(done[3].detail, '1 source: 1 reliable')
  assert.equal(states(sourceSteps({ ...base, done: true, sources: [src], report: '/r.html' })), 'done done done done done')
})

test('local model: warm with minutes left, then unloading', () => {
  const m = { name: 'qwen', bytes: 6.3e9, until: new Date(130_000).toISOString() }
  const warm = localSteps(m, 0)
  assert.equal(lit(warm)?.id, 'warm')
  assert.equal(warm[1].detail, 'Unloads in 3 min unless it is called again')
  assert.equal(warm[0].detail, 'qwen, 6.3 GB of RAM')
  assert.equal(lit(localSteps(m, 200_000))?.id, 'unload')
  assert.ok(localSteps().every(s => !s.state))
})

test('runs from Setup: running, failed at exit, stopped at the program', () => {
  assert.equal(lit(runSteps(run()))?.id, 'run')
  const failed = lit(runSteps(run({ state: 'failed', code: 2 })))
  assert.deepEqual([failed?.id, failed?.note], ['exit', 'Exit 2'])
  assert.deepEqual([lit(runSteps(run({ state: 'stopped' })))?.id, lit(runSteps(run({ state: 'lost' })))?.state], ['run', 'bad'])
  assert.equal(states(runSteps(run({ state: 'done', code: 0 }))), 'done done done done')
})

test('settings read the profile in words', () => {
  const p: TestProfile = { project: '*', app: 'desktop', audience: '', updatedAt: 0, crowd: { on: true, personas: 10000, orders: 'both', panel: true, panelSize: 60, device: { phone: 10, desktop: 80, tablet: 10 }, cap: 5, verdict: 'all-agree' }, mirofish: { on: false, agents: 30, rounds: 12, tier: 'local', people: 'Maya\nTheo\n' }, react: { noWinner: 'report', regression: 'flag', reasonRepeat: 5, showTop2: true } }
  const c = Object.fromEntries(crowdSettings(p)), m = Object.fromEntries(mirofishSettings(p))
  assert.equal(c.Personas, '10,000 per run')
  assert.equal(c['Device mix'], '10% phone, 80% desktop, 10% tablet')
  assert.equal(c['Cost cap'], '$5 per run')
  assert.equal(m.MiroFish, 'Off for chats')
  assert.equal(m.People, '2 named people')
  assert.match(m['Model tier'], /^Local/)
  assert.match(crowdSteps(undefined, p.crowd)[0].detail ?? '', /10% phone/)
})

test('Local models only shows the local MiroFish tier on every profile', () => {
  const p: TestProfile = { project: '*', app: 'desktop', audience: '', updatedAt: 0, crowd: { on: true, personas: 10000, orders: 'both', panel: true, panelSize: 60, device: { phone: 10, desktop: 80, tablet: 10 }, cap: 5, verdict: 'all-agree' }, mirofish: { on: false, agents: 30, rounds: 12, tier: 'local', people: 'Maya\nTheo\n' }, react: { noWinner: 'report', regression: 'flag', reasonRepeat: 5, showTop2: true } }
  const lab = { profiles: [p, { ...p, project: 'App', mirofish: { ...p.mirofish, tier: 'free' as const } }], plans: [], agreement: [], lessons: [], runs: [] }
  assert.equal(labProfile({ ...lab, localOnly: false }, 'App')?.mirofish.tier, 'free')
  assert.equal(labProfile(lab, 'App')?.mirofish.tier, 'local')
  assert.equal(labProfile({ ...lab, localOnly: true }, 'Other')?.project, '*')
  assert.equal(labProfile(undefined, 'App'), undefined)
})
