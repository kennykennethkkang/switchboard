import { test } from 'node:test'
import assert from 'node:assert/strict'
import { byDay, cacheHitRate, costChange, worthText, tokens, usd, groupBy, priceText, priorTotals, inRange, totals, usageChange, type UsageReport, type UsageRow } from './usage'

const row = (day: string, project = 'repo', costUsd = 1): UsageRow => ({ day, ai: 'claude', model: 'm', project, role: 'lead', input: 10, output: 5, cacheRead: 20, cacheWrite: 5, thinking: 2, calls: 1, searches: 0, costUsd, split: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, search: 0 }, savedUsd: 0 })
const report: UsageReport = { at: new Date(2026, 10, 23, 12).getTime(), from: '2026-10-24', rows: [row('2026-11-23'), row('2026-11-22', 'Repo', 2)], chats: [] }

test('usage ranges, totals, previous window, and zero-filled days', () => {
  assert.equal(inRange(report, 'today').length, 1)
  assert.equal(totals(inRange(report, '7d')).tokens, 80)
  assert.equal(priorTotals(report, '30d'), undefined)
  assert.equal(priorTotals(report, '7d')?.calls, 0)
  assert.equal(byDay(report, '7d').length, 7)
  assert.equal(byDay(report, '7d')[0].day, '2026-11-17')
})

test('usage group shares and display formatters', () => {
  assert.deepEqual(groupBy(report.rows, 'project').map(x => x.name), ['Repo', 'repo'])
  assert.equal(usd(0.001), '<$0.01')
  assert.equal(usd(1), '$1.00')
  assert.equal(usd(125.2), '$125')
  assert.equal(tokens(950), '950')
  assert.equal(tokens(412_000), '412K')
  assert.equal(tokens(999_999), '1M')
  assert.equal(tokens(12_600_000), '12.6M')
  assert.equal(tokens(999_950_000), '1B')
  assert.equal(tokens(1_240_000_000), '1.24B')
  assert.equal(cacheHitRate(row('2026-11-23')), 20 / 35)
  assert.equal(totals([row('2026-11-23')]).tokens, 40)
})

test('a model with no list price shows no cost of its own, and a mixed total keeps its figure', () => {
  const unlisted: UsageRow = { ...row('2026-11-23', 'repo', 0), model: 'new', unpriced: true }
  const [listed, bare] = groupBy([row('2026-11-23'), unlisted], 'model')
  assert.deepEqual([priceText(listed), priceText(bare)], ['$1.00', ''])
  const mixed = totals([row('2026-11-23'), unlisted])
  assert.deepEqual([mixed.unpriced, priceText(mixed), priceText(mixed, 0.5)], [true, '$1.00', '$0.50'])
  assert.equal(priceText(totals([unlisted]), 0), '')
  assert.equal(priceText(totals([])), '$0.00')
  // Neither side of a comparison may leave usage out.
  assert.equal(costChange(totals([unlisted]), totals([row('2026-11-13', 'repo', 50)]), 'the 7 days before'), undefined)
  assert.equal(costChange(totals([row('2026-11-23', 'repo', 50)]), totals([unlisted]), 'the 7 days before'), undefined)
  assert.equal(costChange(totals([row('2026-11-23', 'repo', 2)]), totals([row('2026-11-13')]), 'the 7 days before'), 'up 100% on the 7 days before')
  assert.equal(costChange(totals([row('2026-11-23')]), undefined, 'the 7 days before'), undefined)
  assert.deepEqual([worthText(mixed, totals([unlisted]), 'this week'), worthText(totals([unlisted]), mixed, 'this week')], ["Claude's work is worth $1.00 this week. Codex's has no list price.", "Codex's work is worth $1.00 this week. Claude's has no list price."])
  assert.equal(worthText(mixed, totals([row('2026-11-23', 'repo', 2)]), 'this week'), "Claude's work is worth $1.00 this week, Codex's $2.00.")
  assert.equal(worthText(totals([]), totals([unlisted]), 'this week'), undefined)
})

test('usageChange avoids misleading percentages for tiny baselines and large jumps', () => {
  assert.equal(usageChange(5, 0.5, 'the 7 days before'), 'new this week')
  assert.equal(usageChange(11, 1, 'the 7 days before'), 'more than 10x the 7 days before')
  assert.equal(usageChange(2, 1, 'the 7 days before'), 'up 100% on the 7 days before')
})
