import { test } from 'node:test'
import assert from 'node:assert/strict'
import { indefiniteHint, indefiniteOn, loopRunning, restingLine } from './indefinite'

const p = (indefinite?: number) => ({ plugins: {}, skills: {}, ...(indefinite ? { indefinite } : {}) })

test('on only with a saved flag time', () => {
  assert.equal(indefiniteOn(undefined), false)
  assert.equal(indefiniteOn(p()), false)
  assert.equal(indefiniteOn(p(5)), true)
})

test('the hint says how long it has been on', () => {
  const now = 10_000_000
  assert.match(indefiniteHint(p(), now), /asks its questions once/)
  assert.match(indefiniteHint(p(now - 5_000), now), /just now/)
  assert.match(indefiniteHint(p(now - 12 * 60_000), now), /12 min ago/)
  assert.match(indefiniteHint(p(now - 3 * 3_600_000), now), /3 h ago/)
})

test('the hint says No limit set while it is on with no hours, cost or gate', () => {
  const now = 10_000_000, on = p(now - 5_000)
  assert.match(indefiniteHint(on, now), /No limit set/)
  assert.match(indefiniteHint(on, now, {}), /No limit set/)
  assert.doesNotMatch(indefiniteHint(on, now, { maxHours: 2 }), /No limit set/)
  assert.doesNotMatch(indefiniteHint(on, now, { gate: 'pnpm test' }), /No limit set/)
  assert.doesNotMatch(indefiniteHint(p(), now), /No limit set/)
})

test('an idle chat with a loop on says it rests, then that it went quiet', () => {
  const run = { kind: 'autopilot', name: 'Autopilot', detail: '2 h left' } as const
  assert.equal(restingLine(run, 60_000), 'Between rounds. Autopilot goes on by itself')
  assert.equal(restingLine(run, 30 * 60_000), 'Autopilot is on, but nothing has happened for 30 min. Send it a message to go on')
  assert.equal(restingLine({ kind: 'timer', name: 'Timer', detail: 'every 30 min' }, 60_000), 'Waits for its timer, every 30 min')
})

const HOUR = 3_600_000, NOW = 100 * HOUR

test('loopRunning: no loop for a chat with no profile, a bare profile or limits alone', () => {
  assert.equal(loopRunning({}, undefined, NOW), undefined)
  assert.equal(loopRunning({}, p(), NOW), undefined)
  assert.equal(loopRunning({ budget: { maxHours: 4 } }, p(), NOW), undefined)
})

test('loopRunning: a goal loop says how long it has been on', () => {
  assert.deepEqual(loopRunning({}, p(NOW - 3 * HOUR), NOW), { kind: 'goal', name: 'Goal loop', detail: 'on for 3 h' })
  assert.equal(loopRunning({}, p(NOW - 5_000), NOW)?.detail, 'just started')
})

test('loopRunning: autopilot says the time left, or that it has no end', () => {
  assert.deepEqual(loopRunning({}, { ...p(NOW - 0.6 * HOUR), budget: { autopilot: true, maxHours: 3 } }, NOW), { kind: 'autopilot', name: 'Autopilot', detail: '2.4 h left' })
  assert.equal(loopRunning({}, { ...p(NOW - HOUR), budget: { autopilot: true } }, NOW)?.detail, 'runs until you stop it')
})

test('loopRunning: autopilot reads the profile budget while the chat row has none', () => {
  assert.equal(loopRunning({}, { ...p(NOW), budget: { autopilot: true, maxHours: 8 } }, NOW)?.detail, '8 h left')
})

test('loopRunning: a stopping autopilot says so and carries the flag', () => {
  assert.deepEqual(loopRunning({}, { ...p(NOW - HOUR), budget: { autopilot: true, maxHours: 3, stopAt: NOW } }, NOW), { kind: 'autopilot', name: 'Autopilot', detail: 'finishing its item, then it stops', stopping: true })
})

test('loopRunning: a timer needs no profile and says its interval', () => {
  assert.deepEqual(loopRunning({ checkBack: { everyMin: 30, count: 3 } }, undefined, NOW), { kind: 'timer', name: 'Timer', detail: 'every 30 min' })
  assert.equal(loopRunning({}, { ...p(), checkBack: { everyMin: 1440, count: 0 } }, NOW)?.detail, 'daily')
})

test('loopRunning: a goal wins over a timer set on the same chat', () => {
  assert.equal(loopRunning({}, { ...p(NOW - HOUR), checkBack: { everyMin: 30, count: 3 } }, NOW)?.kind, 'goal')
})

test('loopRunning: the profile wins over the chat row, a copy up to 15 s old', () => {
  const old = { checkBack: { everyMin: 30 as const, count: 3 }, budget: { autopilot: true as const, maxHours: 3 } }
  assert.equal(loopRunning(old, p(), NOW), undefined)
  assert.equal(loopRunning(old, p(NOW - HOUR), NOW)?.kind, 'goal')
})

test('loopRunning: a chat that quit runs nothing, whatever its saved profile says', () => {
  assert.equal(loopRunning({ live: true }, p(NOW - HOUR), NOW)?.kind, 'goal')
  assert.equal(loopRunning({ live: false }, p(NOW - HOUR), NOW), undefined)
})

test('loopRunning: a Timer that has sent all 12 messages no longer runs', () => {
  const timer = (count: number) => ({ ...p(), checkBack: { everyMin: 30 as const, count, text: 'x' } })
  assert.equal(loopRunning({}, timer(11), NOW)?.kind, 'timer')
  assert.equal(loopRunning({}, timer(12), NOW), undefined)
})
