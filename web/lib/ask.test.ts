import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askChoice, longPlan, planShown } from './ask'
import type { Ask, ChatProgress } from './hub-types'

test('the plan shows with its own question, never under a subagent prompt', () => {
  const p = (ask?: Partial<Ask>, state: ChatProgress['state'] = 'needs-you') => ({ sessionId: 's', cwd: '/r', state, roles: [], tasks: [], startedAt: 0, at: 0, planText: '# Plan', ...(ask ? { ask: { id: 'a', tool: 'x', options: [], ...ask } as Ask } : {}) })
  assert.equal(planShown(p()), '# Plan')
  assert.equal(planShown(p({ kind: 'select' })), '# Plan')
  assert.equal(planShown(p({ kind: 'permission', sub: true })), undefined)
  assert.equal(planShown(p({ kind: 'question' })), undefined)
  assert.equal(planShown(p(undefined, 'working')), undefined)
  assert.equal(planShown(undefined), undefined)
})

test('a short plan opens, a long one folds', () => {
  assert.equal(longPlan('# Bell\n\n1. Draw it\n2. Wire it'), false)
  assert.equal(longPlan('- step\n'.repeat(40)), true)
  assert.equal(longPlan('word '.repeat(300)), true)
})

const single = { question: 'Day?', options: ['Mon', 'Tue'] }
const multi = { question: 'Meals?', options: ['Eggs', 'Rice', 'Soup'], multiSelect: true }

test('picks go out as they are, and the answer waits on every question', () => {
  assert.deepEqual(askChoice([single, multi], [1, [0, 2]], {}), [1, [0, 2]])
  assert.equal(askChoice([single, multi], [1, []], {}), undefined)
  assert.equal(askChoice([single, multi], [1], {}), undefined)
})

test('open Other text replaces a single pick and joins multiSelect ticks', () => {
  assert.deepEqual(askChoice([single, multi], [undefined, [1]], { 0: 'Wed 5pm', 1: 'zed' }), [{ other: 'Wed 5pm' }, { picks: [1], other: 'zed' }])
  assert.deepEqual(askChoice([multi], [[]], { 0: ' zed ' }), [{ other: 'zed' }])
})

test('an open Other with no text holds the answer back', () => {
  assert.equal(askChoice([single], [0], { 0: '   ' }), undefined)
})
