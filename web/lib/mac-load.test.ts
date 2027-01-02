import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatHour, chatLayers, chatLoads, cores, headline, hotLine, lanesOf, leftOver, noLoadLine, progressOf, resultOf, runningJobs, stretches, tookOf, workLayers, SERIES } from './mac-load'
import type { LoadJob, LoadPart, LoadPoint, MacLoad, PastJob } from './hub-types'

const MIN = 60e3, T = 1_800_000_000_000
const job = (o: Partial<LoadJob> = {}): LoadJob => ({ id: '1:1', pid: 1, kind: 'test', name: 'pnpm test', sessionId: 'a', chat: 'Alpha', startedAt: T - 2 * MIN, cores: 3, peak: 4, cpuSec: 300, rss: 1, procs: 5, ...o })
const past = (o: Partial<PastJob> = {}): PastJob => ({ id: '2:2', kind: 'test', name: 'pnpm test', sessionId: 'a', startedAt: T - 20 * MIN, endedAt: T - 15 * MIN, cpuSec: 100, ...o })
const point = (at: number, busy: number, by: LoadPoint['by'] = {}, chats: Record<string, number> = {}): LoadPoint => ({ at, busy, by, chats, n: 2 })
const load = (o: Partial<MacLoad> = {}): MacLoad => ({ at: T, cores: 8, ram: 16e9, busy: 7.6, load: 30, by: { test: 3.7, ai: 0.5, system: 1 }, chats: { a: 3.9, b: 0.4 }, names: { a: 'Alpha', b: 'Beta' }, jobs: [], past: [], hour: [], ...o })

test('every part of the load belongs to one series', () => {
  const parts: LoadPart[] = ['test', 'browser', 'check', 'build', 'server', 'emulator', 'model', 'other', 'ai', 'quick', 'editor', 'system', 'apps', 'rest']
  assert.deepEqual(SERIES.flatMap(s => s.parts).sort(), parts.sort())
})

test('headline says how hard, what and who', () => {
  assert.deepEqual(headline(load()), { word: 'Very busy', tone: 'hot', line: 'Tests use 3.7 of 8 cores. The chat Alpha uses the most, 3.9.' })
  assert.deepEqual(headline(load({ busy: 1.2 })), { word: 'Calm', tone: 'ok', line: '1.2 of 8 cores in use. Nothing big runs.' })
  // Several chats share it: nobody is named.
  assert.equal(headline(load({ busy: 5, chats: { a: 1, b: 1 }, by: { editor: 2 } })).line, 'VS Code uses 2 of 8 cores.')
  assert.equal(cores(7.96), '8')
})

test('headline: a system whose processes cannot be listed says so and blames nobody', () => {
  assert.equal(headline(load({ blind: true, by: { rest: 7.6 } })).line, "7.6 of 8 cores in use. Switchboard can't see what runs on this system yet.")
})

test('chatLoads: the hardest chat first, a chat with only short commands too, runs of no chat last', () => {
  const l = load({ chats: { a: 0.2, b: 2, c: 0.01 }, jobs: [job(), job({ id: 'x', sessionId: undefined, chat: undefined, cores: 5 }), job({ id: 'y', sessionId: 'z', chat: 'Zed' })] })
  assert.deepEqual(chatLoads(l).map(c => [c.name, c.jobs.length]), [['Beta', 0], ['Alpha', 1], ['Zed', 1], ['No chat', 1]])
})

test('progressOf: against the usual time, over it, and with none known', () => {
  assert.deepEqual(progressOf(job(), T), { ran: '2m 00s' })
  assert.deepEqual(progressOf(job({ usualMs: 5 * MIN }), T), { ran: '2m 00s', pct: 40, note: 'about 3 min left' })
  assert.deepEqual(progressOf(job({ usualMs: 2 * MIN + 20e3 }), T), { ran: '2m 00s', pct: 86, note: 'under a minute left' })
  assert.equal(progressOf(job({ usualMs: 2 * MIN }), T).note, 'almost done')
  assert.deepEqual(progressOf(job({ usualMs: MIN }), T), { ran: '2m 00s', pct: 100, note: 'longer than usual (1m 00s)' })
})

test('leftOver: an idle test from hours ago, never an idle server; neither counts as running', () => {
  const old = { startedAt: T - 60 * MIN, cores: 0 }
  assert.equal(leftOver(job(old), T), true)
  assert.equal(leftOver(job({ ...old, kind: 'server' }), T), false)
  assert.equal(leftOver(job({ cores: 0 }), T), false)
  assert.equal(runningJobs(load({ jobs: [job(), job(old), job({ kind: 'server' })] })), 1)
  assert.equal(runningJobs(undefined), 0)
  assert.equal(progressOf(job(old), T).note, 'idle, looks left over')
})

test('resultOf and tookOf', () => {
  assert.deepEqual([{ ok: true, total: 2938 }, { ok: true }, { ok: false, failed: 2, total: 1938 }, { ok: false, failed: 1 }, { ok: false }, {}].map(o => resultOf(past(o)).text), ['2,938 passed', 'Passed', '2 of 1,938 failed', '1 failed', 'Failed', 'Ended'])
  assert.equal(tookOf(past()), '5m 00s')
  assert.equal(tookOf(past({ endedAt: T - 20 * MIN })), 'a few seconds')
})

test('stretches: a sleep leaves a hole', () => {
  assert.deepEqual(stretches([point(0, 1), point(30e3, 1), point(20 * MIN, 1)]).map(s => s.length), [2, 1])
  assert.deepEqual(stretches([]), [])
})

test('layers: by work in fixed slots, by chat with a color that does not follow the rank', () => {
  const hour = [point(T - MIN, 6, { editor: 1, test: 2 }, { b: 3, a: 1 }), point(T, 6, { editor: 1 }, { b: 1, a: 1 })]
  assert.deepEqual(workLayers(hour).map(l => [l.id, l.slot, l.of(hour[0])]), [['test', 1, 2], ['editor', 7, 1]])
  const l = load({ hour }), by = chatLayers(l)
  assert.deepEqual(by.map(x => [x.id, x.label, x.slot, x.of(hour[0])]), [['b', 'Beta', 2, 3], ['a', 'Alpha', 1, 1], ['', 'Everything else', 0, 2]])
  assert.deepEqual(chatHour(l).map(c => [c.id, Math.round(c.share * 100)]), [['b', 33], ['a', 17]])
})

test('lanesOf: one lane per chat, runs at the same time on their own rows, old ends cut at the hour', () => {
  const l = load({
    hour: [point(T, 4, {}, { b: 2, a: 1 })], jobs: [job(), job({ id: 'srv', kind: 'server', startedAt: T - 300 * MIN }), job({ id: 'old', startedAt: T - 60 * MIN, cores: 0 })],
    past: [past(), past({ id: 'b1', sessionId: 'b' }), past({ id: 'gone', startedAt: T - 90 * MIN, endedAt: T - 61 * MIN }), past({ id: 'free', sessionId: undefined })],
  })
  const lanes = lanesOf(l)
  assert.deepEqual(lanes.map(x => [x.name, x.rows.map(r => r.map(b => b.id))]), [['Beta', [['b1']]], ['Alpha', [['srv'], ['2:2', '1:1']]], ['No chat', [['free']]]])
  assert.equal(lanes[1].rows[0][0].from, T - 60 * MIN)
  // Two short runs a minute apart share a row for a mouse, not for a finger.
  const near = load({ past: [past({ id: 'x', startedAt: T - 20 * MIN, endedAt: T - 19.5 * MIN }), past({ id: 'y', startedAt: T - 19 * MIN, endedAt: T - 18.5 * MIN })] })
  assert.deepEqual([lanesOf(near), lanesOf(near, 5 * MIN)].map(x => x[0].rows.length), [1, 2])
})

test('hotLine: Home speaks only when it stays full or macOS says hot, and the look is fresh', () => {
  const hour = (busy: number[]) => busy.map((b, i) => point(T - (busy.length - i) * 30e3, b))
  assert.equal(hotLine(load({ hour: hour([1, 7.5, 7.3, 8, 7.6]) }), T), 'This computer is very busy. Tests use 3.7 of 8 cores. The chat Alpha uses the most, 3.9.')
  assert.equal(hotLine(load({ hour: hour([8, 8, 8]) }), T), undefined)
  assert.equal(hotLine(load({ hour: hour([8, 8, 2, 8]) }), T), undefined)
  // Three points from before a sleep say nothing about now.
  assert.equal(hotLine(load({ hour: [...hour([8, 8, 8]).map(p => ({ ...p, at: p.at - 40 * MIN })), point(T, 8)] }), T), undefined)
  assert.match(hotLine(load({ heat: 2 }), T)!, /^This computer is hot\. /)
  assert.equal(hotLine(load({ heat: 3 }), T + 5 * MIN), undefined)
  assert.equal(hotLine(undefined, T), undefined)
})

test('noLoadLine: a window too old to look at the load is named', () => {
  assert.match(noLoadLine('0.21.99'), /Switchboard 0\.21\.99, .*Reload that window/)
  for (const v of ['0.21.319', '0.22.0', undefined]) assert.match(noLoadLine(v), /^Looking at/)
})
