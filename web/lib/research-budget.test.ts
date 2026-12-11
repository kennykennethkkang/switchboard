import test from 'node:test'
import assert from 'node:assert/strict'
import { budgetOf, minutesLeft } from './research-budget'
import type { HubState } from './hub-types'

const hub = (asked: string[]) => ({ progress: [{ sessionId: 's', asked }] }) as unknown as Pick<HubState, 'progress'>

test('reads the budget and the finish time', () => {
  const now = new Date(2026, 11, 10, 14, 0).getTime()
  const b = budgetOf(hub(['Time budget: 15 min (finish by 14:15). Why?']), 's', now)
  assert.equal(b?.minutes, 15)
  assert.equal(minutesLeft(b!, now), 15)
  assert.equal(minutesLeft(b!, now + 20 * 60e3), 0)
})

test('no budget, no row', () => {
  assert.equal(budgetOf(hub(['Why?']), 's'), undefined)
  assert.equal(budgetOf(hub(['Time budget: 5 min (finish by 14:05). Why?']), 'other'), undefined)
})
