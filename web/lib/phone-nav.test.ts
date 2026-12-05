import assert from 'node:assert/strict'
import test from 'node:test'
import { phoneNav } from './phone-nav'

const pages = ['now', 'chats', 'research', 'workbench', 'plan', 'live', 'ship', 'map-board', 'usage', 'settings']
const items = pages.map(page => ({ page, label: page, count: page === 'research' ? 2 : 0 }))

test('phone nav pins daily pages and leaves the rest in nav order', () => {
  const { primary, hidden } = phoneNav(items, 'research', false)
  assert.deepEqual(primary.map(item => item.page), ['now', 'chats', 'plan', 'ship'])
  assert.deepEqual(hidden.map(item => item.page), ['research', 'workbench', 'live', 'map-board', 'usage', 'settings'])
})

test('phone nav fills the fourth slot with the next page in Simple view', () => {
  const { primary, hidden, hasHiddenBadge, activeHidden } = phoneNav(items.filter(item => item.page !== 'ship' && item.page !== 'live' && item.page !== 'map-board'), 'research', true)
  assert.deepEqual(primary.map(item => item.page), ['now', 'chats', 'plan', 'research'])
  assert.deepEqual(hidden.map(item => item.page), ['workbench', 'usage', 'settings'])
  assert.equal(hasHiddenBadge, false)
  assert.equal(activeHidden, false)
})

test('More reflects a current hidden page, and a dot only for a needs-you count', () => {
  const plain = phoneNav(items, 'research', false)
  assert.equal(plain.hasHiddenBadge, false)
  assert.equal(plain.activeHidden, true)
  const hot = phoneNav(items.map(item => item.page === 'research' ? { ...item, hot: true } : item), 'now', false)
  assert.equal(hot.hasHiddenBadge, true)
  assert.equal(hot.activeHidden, false)
})
