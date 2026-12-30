import { test } from 'node:test'
import assert from 'node:assert/strict'
import { endCounts, endFacts, endTitle } from './loop-end'

test('the title says why the loop ended', () => {
  assert.equal(endTitle({ kind: 'autopilot', reason: 'time is up' }), 'Autopilot finished, its time is up')
  assert.equal(endTitle({ kind: 'autopilot', reason: 'stopped by you, the last item may not be finished' }), 'Autopilot stopped before its last item was finished')
  assert.equal(endTitle({ kind: 'autopilot', reason: 'stopped by you' }), 'Autopilot stopped, as you asked')
  assert.equal(endTitle({ kind: 'goal' }), 'Goal loop finished')
  assert.equal(endTitle({ kind: 'goal', reason: 'gate passed: pnpm test' }), 'Goal loop finished, its check passed')
  assert.equal(endTitle({ kind: 'goal', reason: 'budget reached (not a success)' }), 'Goal loop stopped at its limit')
})

test('facts leave out what is not known', () => {
  assert.deepEqual(endFacts({ rounds: 6, startedAt: 0, endedAt: 3 * 3_600_000, usage: 'used $4.10 over 3h' }), ['6 rounds', '3 h', '$4.10'])
  assert.deepEqual(endFacts({ startedAt: 0, endedAt: 3_600_000, limitPct: 34.6 }), ['1 h', 'about 35% of a 5 hour limit'])
  assert.deepEqual(endFacts({ startedAt: 0, endedAt: 8 * 3_600_000, limitPct: 140 }), ['8 h', 'about 140% of a 5 hour limit'])
  assert.deepEqual(endFacts({ startedAt: 0, endedAt: 60_000, limitPct: 0.4 }), ['1 min', 'under 1% of a 5 hour limit'])
  assert.deepEqual(endFacts({ rounds: 1, startedAt: 0, endedAt: 20 * 60_000 }), ['1 round', '20 min'])
  assert.deepEqual(endFacts({ startedAt: 0, endedAt: 0, usage: 'used over 0h' }), ['1 min'])
})

test('the counts keep your steps apart', () => {
  const item = (kept: boolean) => ({ text: 'x', kept })
  assert.deepEqual(endCounts({ items: [item(true), item(true), item(false)], you: ['a'] }), { done: '2 kept, 1 taken back', you: '1 waits for you' })
  assert.deepEqual(endCounts({ items: [item(true)], you: [] }), { done: '1 kept', you: '' })
  assert.deepEqual(endCounts({ items: [], you: [] }), { done: '', you: '' })
})
