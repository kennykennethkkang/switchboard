import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkState, checkedAt, goOf, goWords, offerRows, offerWords, sortable, sortedIn, sortedMoves, sortedWords, startRows } from './plan-smart'
import type { ItemCard, TodoItem, TodoList } from './hub-types'

const NOW = new Date(2026, 11, 30, 19).getTime(), DAY = 864e5
const card = (more: Partial<ItemCard> = {}): ItemCard => ({ title: 'T', kind: 'fix', size: 's', worth: 2, ...more })
const item = (id: string, more: Partial<TodoItem> = {}): TodoItem => ({ id, text: 'do ' + id, at: 1, ...more })
const lists = (o: Record<string, TodoItem[]>): Record<string, TodoList> => Object.fromEntries(Object.entries(o).map(([f, todo]) => [f, { todo }]))
const dead = () => false
const ids = (rows: Array<{ t: TodoItem }>) => rows.map(r => r.t.id)

test('never more than three chats over all projects, the running ones counted', () => {
  const l = lists({ '/a': [item('a1'), item('a2')], '/b': [item('b1')], '/c': [item('c1', { card: card({ due: NOW + DAY }) })], '/d': [item('d1')] }), all = Object.keys(l)
  const r = startRows(l, all, dead, NOW)
  assert.equal(r.now.length, 3)
  assert.equal(r.now[0].t.id, 'c1')
  assert.equal(r.now.length + r.next.length, 5)
  const live = (c?: string) => c === 'x'
  assert.equal(startRows({ ...l, '/e': { todo: [item('e1', { chat: 'x' })] } }, all, live, NOW).now.length, 2)
  assert.deepEqual(startRows(l, all, dead, NOW, true).now, [])
  assert.ok(!ids(startRows(l, all, dead, NOW, false, new Set(['c1'])).now).includes('c1'))
})

test('leaves out what Smart remove is sure about, and what waits for it', () => {
  const l = lists({ '/a': [item('a1'), item('a2', { when: { after: 'a1' } }), item('a3'), item('a4')] })
  l['/a'].offers = { at: NOW, rows: [{ id: 'a1', in: 'todo', k: 'done', why: 'w', sure: true }, { id: 'a3', in: 'todo', k: 'old', why: 'w' }] }
  const r = startRows(l, ['/a'], dead, NOW)
  assert.deepEqual([ids(r.now), ids(r.next), ids(r.out)], [['a3'], ['a4'], ['a1', 'a2']])
  assert.match(r.out[0].why, /Smart remove/)
})

test('a press sends one part per project, without what was taken out and what waits for it', () => {
  const parked = { when: { parked: true } } as const, l = lists({ '/a': [item('a1', parked), item('a2', { when: { after: 'a1' } }), item('a3', parked)], '/b': [item('b1')] })
  const r = startRows(l, ['/a', '/b'], dead, NOW)
  assert.deepEqual(goOf(r, new Set(), true), [{ folder: '/a', now: ['a1'], next: ['a2', 'a3'], adds: 2 }, { folder: '/b', now: ['b1'], next: [], adds: 0 }])
  assert.deepEqual(goOf(r, new Set(['a1']), true), [{ folder: '/a', now: [], next: ['a3'], adds: 1 }, { folder: '/b', now: ['b1'], next: [], adds: 0 }].reverse())
  assert.equal(goWords(goOf(r, new Set(), true)), 'Start 2 chats, queue 2')
  assert.equal(goWords(goOf(r, new Set(['b1']), false)), 'Start 1 chat')
  assert.equal(goWords(goOf(r, new Set(['a1', 'b1']), true)), 'Queue 1')
  assert.equal(goWords([]), 'Nothing picked')
})

test('what is in the queue already is not offered again, and keeps its place in the order', () => {
  const l = lists({ '/a': [item('a1'), item('a2'), item('a3', { when: { parked: true } }), item('a4', { when: { after: 'a3' } }), item('a5', { when: { after: 'a2' } })] })
  const r = startRows(l, ['/a'], dead, NOW)
  assert.deepEqual([ids(r.now), ids(r.next), ids(r.next.filter(x => x.queued))], [['a1'], ['a2', 'a5', 'a3', 'a4'], ['a2', 'a5']])
  assert.deepEqual(goOf(r, new Set(), true), [{ folder: '/a', now: ['a1'], next: ['a2', 'a5', 'a3', 'a4'], adds: 2 }])
  assert.equal(goWords(goOf(r, new Set(), true)), 'Start 1 chat, queue 2')
  const all = startRows(lists({ '/a': [item('a1'), item('a2')] }), ['/a'], dead, NOW)
  assert.deepEqual(goOf(all, new Set(), true), [{ folder: '/a', now: ['a1'], next: [], adds: 0 }])
  assert.deepEqual(goOf(all, new Set(['a1']), true), [])
})

test('offers with the safe ones first, and the check is over once every project answered', () => {
  const l: Record<string, TodoList> = {
    '/a': { todo: [item('a1')], suggested: [item('s1')], offers: { at: NOW, rows: [{ id: 'a1', in: 'todo', k: 'old', why: 'w' }, { id: 's1', in: 'suggested', k: 'done', why: 'w', sure: true }, { id: 'gone', in: 'todo', k: 'done', why: 'w' }] } },
    '/b': { todo: [item('b1')], offers: { at: 0, rows: [], busy: true } },
  }
  assert.deepEqual(ids(offerRows(l, ['/a', '/b'])), ['s1', 'a1'])
  assert.deepEqual(checkState(l, { '/a': 0, '/b': 0 }), { left: 1, notes: [] })
  assert.deepEqual(checkedAt(l, ['/a', '/b', '/c']), { '/a': NOW, '/b': 0, '/c': 0 })
  l['/b'].offers = { at: NOW, rows: [], note: 'Claude did not answer' }
  assert.deepEqual(checkState(l, { '/a': 0, '/b': 0 }), { left: 0, notes: ['Claude did not answer'] })
  assert.deepEqual(checkState(l, { '/a': NOW, '/b': 0 }), { left: 1, notes: ['Claude did not answer'] })
  l['/b'].offers = { at: NOW, rows: [], note: 'Nothing to take off' }
  assert.deepEqual(checkState(l, { '/a': 0, '/b': 0 }), { left: 0, notes: [] })
})

test('the last sort in one line, with one Undo for every project', () => {
  const l: Record<string, TodoList> = { '/a': { todo: [item('a'), item('b')], sort: { at: NOW - 1000, why: {}, from: ['b', 'a'] } }, '/b': { todo: [item('c'), item('d')], sort: { at: NOW - 900, why: {}, from: ['c', 'd'] } } }
  assert.deepEqual(sortedWords(l, ['/a', '/b'], NOW), { text: 'Sorted just now', back: [{ folder: '/a', ids: ['b', 'a'] }] })
  l['/b'].sort!.busy = true
  assert.deepEqual(sortedWords(l, ['/a', '/b'], NOW), { text: 'Sorting...', busy: true, back: [] })
  l['/b'].sort = { at: 0, why: {}, from: [], note: 'Claude did not answer' }
  assert.equal(sortedWords(l, ['/a', '/b'], NOW)!.text, 'Claude did not answer')
  assert.equal(sortedWords({ '/a': { todo: [] } }, ['/a'], NOW), undefined)
  assert.deepEqual(sortable({ ...l, '/c': { todo: [item('x'), item('y', { stopped: true })] } }, ['/a', '/c'], dead), ['/a'])
})

test('says how many can go with proof, and how many to read first', () => {
  const say = (...sure: Array<true | undefined>) => offerWords(sure.map(s => ({ sure: s })))
  assert.equal(say(true, true, true, undefined), '3 items can go, with proof below. 1 more may be able to go: read it before you tick it.')
  assert.equal(say(true), '1 item can go, with proof below.')
  assert.equal(say(undefined, undefined), '2 items may be able to go: read them before you tick them.')
})

test('what waits for one that can go stays out, and so does all that waits for that', () => {
  const l = { '/a': { todo: [item('a'), item('b', { when: { after: 'a' } }), item('c', { when: { after: 'b' } }), item('p', { before: 'q', when: { after: 'a' } }), item('q'), item('z')], offers: { at: 1, rows: [{ id: 'a', in: 'todo' as const, k: 'done' as const, why: 'x', sure: true as const }] } } }
  const r = startRows(l, ['/a'], dead, NOW)
  assert.deepEqual([ids(r.now), ids(r.next), ids(r.out).sort()], [['z'], [], ['a', 'b', 'c', 'p', 'q']])
})

test('the sort line and its Undo cover the projects of one press', () => {
  const s = (at: number) => ({ at, why: {}, from: ['b', 'a'] }), l: Record<string, TodoList> = { '/a': { todo: [item('a'), item('b')], sort: s(NOW - 60_000) }, '/b': { todo: [item('a'), item('b')], sort: s(NOW - 1000) }, '/c': { todo: [] } }
  assert.deepEqual(sortedIn(l, ['/a', '/b', '/c'], ['/b']), ['/b'])
  assert.deepEqual(sortedIn(l, ['/a', '/b', '/c'], ['/a', '/b']), ['/a', '/b'])
  assert.deepEqual(sortedIn(l, ['/a', '/b', '/c'], undefined), ['/b'])
  l['/a'].sort!.busy = true
  assert.deepEqual(sortedIn(l, ['/a', '/b', '/c'], undefined), ['/a', '/b'])
})

test('Smart sort lists only moves among surviving rows with their saved reasons', () => {
  const l = lists({ '/a': [item('new'), item('c'), item('b'), item('a')], '/b': [item('y'), item('x')] })
  l['/a'].sort = { at: NOW, why: { c: 'Blocks release', b: 'Small task' }, from: ['a', 'gone', 'b', 'c'] }
  l['/b'].sort = { at: NOW, why: { x: 'Needs y', y: 'First step' }, from: ['x', 'y'] }
  const sorted = sortedWords(l, ['/a', '/b'], NOW)!
  assert.deepEqual(sortedMoves(l, sorted.back).map(m => [m.t.id, m.from, m.to, m.why]), [
    ['c', 3, 1, 'Blocks release'], ['a', 1, 3, undefined], ['y', 2, 1, 'First step'], ['x', 1, 2, 'Needs y'],
  ])
  assert.deepEqual(sortedMoves(l, []), [])
})

test('an item deleted after the sort does not count as a move of the others', () => {
  const l = lists({ '/a': [item('b'), item('d'), item('c')] })
  l['/a'].sort = { at: NOW, why: {}, from: ['a', 'b', 'c', 'd'] }
  assert.deepEqual(sortedMoves(l, [{ folder: '/a', ids: ['a', 'b', 'c', 'd'] }]).map(m => [m.t.id, m.from, m.to]), [['d', 3, 2], ['c', 2, 3]])
})
