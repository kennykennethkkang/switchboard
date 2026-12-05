import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rebalance } from './lab'

const sum = (d: { phone: number; desktop: number; tablet: number }) => d.phone + d.desktop + d.tablet

test('moving one share keeps the mix at 100 and the others in proportion', () => {
  const d = rebalance({ phone: 55, desktop: 35, tablet: 10 }, 'phone', 20)
  assert.equal(d.phone, 20)
  assert.equal(sum(d), 100)
  assert.ok(d.desktop > d.tablet)
})

test('the other two split evenly when both were zero, and values clamp to 0..100', () => {
  assert.deepEqual(rebalance({ phone: 100, desktop: 0, tablet: 0 }, 'phone', 40), { phone: 40, desktop: 30, tablet: 30 })
  assert.equal(rebalance({ phone: 10, desktop: 80, tablet: 10 }, 'desktop', 140).desktop, 100)
  assert.equal(sum(rebalance({ phone: 33, desktop: 33, tablet: 34 }, 'tablet', -5)), 100)
})
