import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as k from './src/kernels.ts'

test('text', () => {
  assert.deepEqual(k.mirrors('aba', [[0, 3], [1, 2]]), [3, 1])
  assert.deepEqual(k.match('ab', 'aba', [[1, 3], [0, 2]]), [1, 2])
})

test('readings', () => {
  const r = new k.Runs([4, -3, 2])
  assert.equal(r.best(0, 3, 2), 6)
  r.set(1, 1)
  assert.equal(r.best(0, 3, 1), 7)
  assert.deepEqual(k.streaks([1, 3, 2], [[0, 3]]), [5])
})

test('pricing', () => {
  assert.equal(k.freight([1, 4, 6], 2), 2)
  assert.deepEqual(k.bundles([0, 2, 3, 1]), [1, 0, 0, 6])
  assert.deepEqual(k.offers([2, 1, 0]), [2, 1, 4])
})

test('routes', () => {
  assert.deepEqual(k.network(2, [[0, 1, 4]], [[0, 3]]), [3])
  assert.deepEqual(k.links(2, [[0, 1, 4]], [[0, 0, 1]]), [4])
  assert.deepEqual(k.outages(3, [[0, 1], [1, 2], [2, 0]]), [2, 2])
  const c = new k.Codes(2, [[0, 1, 3]], 3)
  assert.equal(c.toggle(0), 0)
  assert.equal(c.toggle(1), 2)
  const s = new k.Span([1, 2], [[0, 1, 5]])
  assert.equal(s.change(0, 8), 8)
})
