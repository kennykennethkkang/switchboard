import { test } from 'node:test'
import assert from 'node:assert/strict'
import { brainStats, logRows, newestFeedback, perDay, tickerItems, vaultSummary, when } from './memory-brain'
import type { GraphNode, MemoryGraph } from './memory-graph'

const now = new Date(2026, 10, 29, 12, 0).getTime()
const local = (d: number, h = 0) => new Date(2026, 10, 29 - d, h).toISOString()
const nodes: GraphNode[] = [
  { id: 'p1', kind: 'project', label: 'Alpha' },
  { id: 'p2', kind: 'project', label: 'Beta' },
  { id: 'm1', kind: 'memory', type: 'feedback', label: 'no-em-dashes', modified: local(0, 10), origin: 'c1' },
  { id: 'm2', kind: 'memory', type: 'feedback', label: 'test-first', modified: '2026-11-26', unproven: true },
  { id: 'm3', kind: 'memory', type: 'project', label: 'old-plan', modified: local(40) },
  { id: 'm4', kind: 'memory', type: 'feedback', label: 'replaced-rule', modified: local(1, 9), superseded: true },
  { id: 'w1', kind: 'wiki', label: 'hub-design', modified: local(2, 8) },
  { id: 'r1', kind: 'raw', label: 'clip' },
  { id: 'rule1', kind: 'rule', label: '~/.claude/CLAUDE.md' },
  { id: 'c1', kind: 'chat', label: 'design chat' },
]
const g: MemoryGraph = {
  nodes,
  edges: [
    { source: 'm1', target: 'p1', kind: 'in' }, { source: 'm2', target: 'p1', kind: 'in' }, { source: 'm3', target: 'p2', kind: 'in' }, { source: 'm4', target: 'p1', kind: 'in' },
    { source: 'w1', target: 'm1', kind: 'link' }, { source: 'm1', target: 'm2', kind: 'related' }, { source: 'm1', target: 'c1', kind: 'from' },
    { source: 'rule1', target: 'p1', kind: 'in' }, { source: 'rule1', target: 'p2', kind: 'in' },
  ],
  health: { dangling: [], orphans: [], duplicates: [], contradictions: [], superseded: ['m4'], invalid: [], stale: [], loops: [], unproven: [] },
}
const home = (n: GraphNode) => ({ m1: 'Alpha', m2: 'Alpha', m4: 'Alpha', m3: 'Beta', w1: 'Vault wiki', r1: 'Vault wiki' } as Record<string, string>)[n.id] ?? 'Shared'

test('when reads a bare day as local midnight and skips junk', () => {
  assert.equal(when({ id: 'x', kind: 'memory', label: 'x', modified: '2026-11-26' }), new Date(2026, 10, 26).getTime())
  assert.equal(when({ id: 'x', kind: 'memory', label: 'x', modified: 'soon' }), undefined)
  assert.equal(when({ id: 'x', kind: 'memory', label: 'x' }), undefined)
})

test('brainStats counts notes, links, places, sourced share and unproven', () => {
  assert.deepEqual(brainStats(g, home), { notes: 7, links: 2, places: 4, sourced: 0.25, unproven: 1 })
})

test('perDay buckets the last 30 local days by group, oldest first', () => {
  const days = perDay(g, now)
  assert.equal(days.length, 30)
  assert.equal(days.at(-1)!.day, '2026-11-29')
  assert.equal(days[0]!.day, '2026-10-31')
  const at = (d: string) => days.find(x => x.day === d)!
  assert.deepEqual(at('2026-11-29').by, { feedback: 1 })
  assert.deepEqual(at('2026-11-28').by, { feedback: 1 })
  assert.deepEqual(at('2026-11-27').by, { wiki: 1 })
  assert.deepEqual(at('2026-11-26').by, { feedback: 1 })
  assert.equal(days.reduce((s, d) => s + d.total, 0), 4)
})

test('newestFeedback lists live feedback notes newest first with their source chat', () => {
  const list = newestFeedback(g)
  assert.deepEqual(list.map(f => f.node.id), ['m1', 'm2'])
  assert.equal(list[0]!.chat, 'design chat')
  assert.equal(list[1]!.chat, undefined)
})

test('tickerItems gives the newest changes with kind, name and age', () => {
  assert.deepEqual(tickerItems(g, now, 3), [
    { id: 'm1', group: 'feedback', kind: 'Feedback', name: 'no-em-dashes', age: '2h ago' },
    { id: 'm4', group: 'feedback', kind: 'Feedback', name: 'replaced-rule', age: '1d ago' },
    { id: 'w1', group: 'wiki', kind: 'Wiki', name: 'hub-design', age: '2d ago' },
  ])
})

test('vaultSummary counts wiki and sources, dated pages first', () => {
  const v = vaultSummary(g)
  assert.equal(v.wiki, 1)
  assert.equal(v.raw, 1)
  assert.deepEqual(v.newest.map(n => n.id), ['w1', 'r1'])
})

test('logRows: dated vault log lines, the first [[page]] it names opens', () => {
  const lg = { ...g, log: ['2026-11-30: [[hub-design]] AAR for chat x', '2026-11-28 updated [[hub-design]] (new panels)', '2026-11-27 added [[gone-page]] and [[hub-design]]', 'no date here'] }
  assert.deepEqual(logRows(lg, 5), [
    { day: '2026-11-30', text: 'hub-design AAR for chat x', id: 'w1' },
    { day: '2026-11-28', text: 'updated hub-design (new panels)', id: 'w1' },
    { day: '2026-11-27', text: 'added gone-page and hub-design', id: 'w1' },
    { day: '', text: 'no date here', id: undefined },
  ])
  assert.deepEqual(logRows(g, 5), [])
  assert.equal(logRows(lg, 1).length, 1)
})
