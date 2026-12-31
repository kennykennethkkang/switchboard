import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { TodoItem, TodoList } from './hub-types'
import { rowsOf } from './todo-layout'
import { asShown, dropAt, dropWords, lineOf, moveIds, sortLine, keptLine, keptNote, canUndo, stepIds, together, type Line, type Spot, type Stop } from './plan-line'

const NOW = new Date(2026, 11, 29, 15).getTime(), H = 3_600_000
const it = (id: string, more: Partial<TodoItem> = {}): TodoItem => ({ id, text: `Item ${id}`, at: 1, ...more })
const live = (c?: string) => c === 'live' || c === 'live2'
const line = (todo: TodoItem[], runs?: string[][], max?: number) => {
  const list: TodoList = { todo, ...(runs ? { plan: { runs: runs.map((ids, i) => ({ n: i + 1, ids })), held: [] } } : {}), ...(max ? { pilot: { max, at: 1 } } : {}) }
  return lineOf(list, rowsOf(list, live, NOW, () => false).open, NOW)
}
const say = (s: Stop): string => [...s.pre.map(r => r.t.id), s.r.t.id].join('+') + (s.then.length ? `(${s.then.map(say).join(' ')})` : '')
const shape = (l: Line) => Object.fromEntries(Object.entries(l).filter(([, v]) => v.length).map(([k, v]) => [k, v.map(say).join(' ')]))

test('each item stands in one place, in the order it starts', () => {
  const todo = [it('a'), it('b'), it('run', { chat: 'live' }), it('late', { notBefore: NOW + 5 * H }), it('soon', { notBefore: NOW + H }), it('out', { when: { parked: true } }), it('joins', { when: { parked: true }, notBefore: NOW + 2 * H }), it('dead', { stopped: true }), it('ok', { needsOk: true })]
  assert.deepEqual(shape(line(todo, [['b'], ['a']])), { now: 'run', next: 'b a', later: 'soon joins late', held: 'dead', tray: 'out' })
})
test('no plan from the extension: the queue keeps the list order', () => {
  assert.deepEqual(shape(line([it('a'), it('b')])), { next: 'a b' })
  assert.deepEqual(shape(line([])), {})
})
test('one that follows another sits under it, however deep', () => {
  const todo = [it('c', { when: { after: 'b' } }), it('a'), it('b', { when: { after: 'a' } }), it('d', { when: { after: 'run' } }), it('run', { chat: 'live' })]
  assert.deepEqual(shape(line(todo, [['a']])), { now: 'run(d)', next: 'a(b(c))' })
})
test('prerequisites share the stop of the item they come before, and keep what follows them', () => {
  const todo = [it('a'), it('p', { before: 'a' }), it('q', { when: { after: 'p' } })]
  assert.deepEqual(shape(line(todo, [['p', 'a']])), { next: 'p+a(q)' })
})
test('one that waits for an item off the line is still shown', () => {
  assert.deepEqual(shape(line([it('gate', { needsOk: true }), it('a', { when: { after: 'gate' } })])), { later: 'a' })
})
test('a new item the plan has not seen goes last', () => {
  assert.deepEqual(shape(line([it('new'), it('a'), it('b')], [['b'], ['a']])), { next: 'b a new' })
})

test('together: the ones a free slot takes at once', () => {
  const three = [it('a'), it('b'), it('c')], runs = [['a'], ['b'], ['c']]
  assert.equal(together(line(three, runs), 1), 0)
  assert.equal(together(line(three, runs), 2), 2)
  assert.equal(together(line(three, runs), 4), 3)
  assert.equal(together(line([it('r', { chat: 'live' }), ...three], runs), 2), 0)
  assert.equal(together(line([it('r', { chat: 'live' }), it('r2', { chat: 'live' }), ...three], runs), 3), 2)
})

// Rows of 40 px from y 100: a, b (c under it), d; then the timed one and the tray.
const todo = [it('a'), it('b'), it('c', { when: { after: 'b' } }), it('d'), it('t', { notBefore: NOW + 18 * H }), it('s', { stopped: true }), it('p', { when: { parked: true } })]
const L = line(todo, [['a'], ['b'], ['d']])
const spots: Spot[] = [['a', 100], ['b', 140], ['c', 180], ['d', 220], ['t', 300], ['s', 340], ['p', 420]].map(([id, top]) => ({ id: id as string, top: top as number, bottom: (top as number) + 40 }))
const bands = { next: { top: 80, bottom: 270 }, tray: { top: 400, bottom: 480 } }
const at = (id: string, y: number, set = false) => dropAt(L, todo, id, spots, bands, y, set)

test('a drop between queued rows is an order, counted without the row itself', () => {
  assert.deepEqual(at('d', 90), { k: 'order', at: 0 })
  assert.deepEqual(at('d', 125), { k: 'order', at: 1 })
  assert.deepEqual(at('a', 230), { k: 'order', at: 1 })
  assert.deepEqual(at('a', 265), { k: 'order', at: 2 })
  assert.deepEqual(at('t', 125), { k: 'order', at: 1 })
  assert.deepEqual(at('p', 85), { k: 'order', at: 0 })
})
test('a drop that changes nothing is no drop', () => {
  assert.equal(at('a', 105), undefined)
  assert.equal(at('a', 125), undefined)
  assert.equal(at('b', 125), undefined)
  assert.equal(at('p', 440), undefined)
  assert.equal(at('a', 320), undefined, 'a time is picked, not dropped on')
  assert.equal(at('c', 200, true), undefined, 'it follows b already')
})
test('set in under a row means after it', () => {
  assert.deepEqual(at('a', 175, true), { k: 'after', id: 'b' })
  assert.deepEqual(at('a', 145, true), undefined, 'the upper half is the row above, itself here')
  assert.deepEqual(at('d', 145, true), { k: 'after', id: 'a' })
  assert.deepEqual(at('a', 335, true), { k: 'after', id: 't' })
  assert.equal(at('b', 215, true), undefined, 'c waits for b')
})
test('the tray parks, whatever the sideways move', () => {
  assert.deepEqual(at('a', 410), { k: 'park' })
  assert.deepEqual(at('a', 470, true), { k: 'park' })
})
test('a stopped item needs Start again, so the queue does not take it', () => {
  assert.equal(at('s', 125), undefined)
})

test('moveIds: the whole list, its prerequisites along, before the one now at that place', () => {
  const ids = (l: Line, t: TodoItem[], id: string, to: number) => moveIds(l, t, id, to).join('')
  assert.equal(ids(L, todo, 'd', 0), 'dabctsp')
  assert.equal(ids(L, todo, 'a', 2), 'bcdatsp')
  assert.equal(ids(L, todo, 'p', 1), 'apbcdts')
  const pre = [it('a'), it('p', { before: 'a' }), it('b')]
  assert.equal(ids(line(pre, [['p', 'a'], ['b']]), pre, 'b', 0), 'bap')
  assert.equal(ids(line([it('t', { notBefore: NOW + H })]), [it('t')], 't', 0), 't')
})
test('stepIds: one place up or down, none at an end', () => {
  assert.equal(stepIds(L, todo, 'b', -1)?.join(''), 'bacdtsp')
  assert.equal(stepIds(L, todo, 'a', -1), undefined)
  assert.equal(stepIds(L, todo, 'd', 1), undefined)
  assert.equal(stepIds(L, todo, 't', 1), undefined)
})

test('asShown: start times that passed come first, the earliest first, as auto-run takes them', () => {
  const todo = [it('a'), it('late', { notBefore: NOW - H }), it('early', { notBefore: NOW - 2 * H }), it('soon', { notBefore: NOW + H }), it('joined', { notBefore: NOW - H, when: { parked: true } }), it('dead', { notBefore: NOW - H, stopped: true }), it('waits', { notBefore: NOW - H, when: { after: 'a' } })]
  const s = asShown(todo, NOW)
  assert.deepEqual(s.due, ['early', 'late'])
  assert.deepEqual(s.todo.map(t => t.id), ['early', 'late', 'a', 'soon', 'joined', 'dead', 'waits'])
})
test('a prerequisite does not go below the item that needs it', () => {
  const todo = [it('p', { before: 'x' }), it('x', { before: 'y' }), it('y'), it('z')], l = line(todo, [['p'], ['x'], ['y'], ['z']])
  const rows: Spot[] = ['p', 'x', 'y', 'z'].map((id, i) => ({ id, top: i * 40, bottom: i * 40 + 40 })), at = (id: string, y: number, set = false) => dropAt(l, todo, id, rows, { next: { top: 0, bottom: 200 } }, y, set)
  assert.deepEqual(at('p', 70), { k: 'first', id: 'x' })
  assert.deepEqual(at('p', 190), { k: 'first', id: 'x' })
  assert.deepEqual(at('p', 70, true), { k: 'first', id: 'x' })
  assert.deepEqual(at('z', 10), { k: 'order', at: 0 })
  assert.equal(stepIds(l, todo, 'p', 1), undefined)
  assert.equal(stepIds(l, todo, 'z', -1)?.join(''), 'pxzy')
  assert.equal(dropWords(l, todo, 'p', { k: 'first', id: 'x' }, NOW), 'Runs first, Item x needs it')
})
test('a stopped item goes nowhere by hand, whatever else it waits for', () => {
  const todo = [it('a'), it('s', { stopped: true, when: { parked: true } })], l = line(todo, [['a']])
  assert.equal(dropAt(l, todo, 's', [{ id: 'a', top: 0, bottom: 40 }], { next: { top: 0, bottom: 50 } }, 35, true), undefined)
})

test('sortLine: what the smart sort did last, and the way back', () => {
  const todo = [it('b'), it('a'), it('new')], say = (sort: TodoList['sort']) => sortLine(sort, todo, NOW)
  assert.equal(say(undefined), undefined)
  assert.equal(say({ at: 0, why: {}, from: [] }), undefined)
  assert.deepEqual(say({ at: 0, why: {}, from: [], busy: true }), { text: 'Sorting the queue...' })
  assert.deepEqual(say({ at: NOW - H, why: {}, from: ['a', 'b'], note: 'Claude did not answer' }), { text: 'Claude did not answer' })
  assert.deepEqual(say({ at: NOW - 3 * 60_000, why: {}, from: ['a', 'gone', 'b'] }), { text: 'Sorted 3 min ago', back: ['a', 'b', 'new'] })
  assert.deepEqual(say({ at: NOW - 1000, why: {}, from: ['b', 'a', 'new'] }), { text: 'Sorted just now' })
})

test('keptLine counts what Auto organize did', () => {
  const e = (id: string, k: 'off' | 'aside' | 'add', at = NOW - 2 * H) => ({ id, k, title: id, why: 'w', at })
  assert.equal(keptLine(undefined, NOW), undefined)
  assert.equal(keptLine({ at: 0, entries: [] }, NOW), undefined)
  assert.equal(keptLine({ at: 0, entries: [], busy: true }, NOW), 'Organizing the queue...')
  assert.equal(keptLine({ at: NOW - H, entries: [], note: 'Claude did not answer' }, NOW), 'Claude did not answer')
  assert.equal(keptLine({ at: NOW - 2 * H, entries: [e('a', 'off'), e('b', 'add'), e('c', 'off'), e('d', 'aside'), e('older', 'add', NOW - 9 * H)] }, NOW), 'Organized 2 h ago: 2 taken off, 1 set aside, 1 added')
  assert.equal(keptLine({ at: NOW - 1000, entries: [] }, NOW), 'Organized just now: nothing to change')
  // A run that found nothing does not wipe what the fold under it still lists.
  assert.equal(keptLine({ at: NOW - 2 * H, entries: [e('a', 'off'), e('b', 'add'), e('older', 'add', NOW - 9 * H)], note: 'Nothing to change' }, NOW), 'Nothing to change. Organized 2 h ago: 1 taken off, 1 added')
})

test('canUndo only while the change still stands', () => {
  const list: TodoList = { todo: [it('p', { when: { parked: true } }), it('q'), it('n'), it('c', { chat: 'live' })], ticked: [it('t')] }
  const can = (k: 'off' | 'aside' | 'add', id: string) => canUndo({ id, k, title: id, why: 'w', at: 1 }, list)
  assert.deepEqual([can('off', 't'), can('off', 'gone'), can('off', 'q')], [true, true, false])
  assert.deepEqual([can('aside', 'p'), can('aside', 'q'), can('aside', 'gone')], [true, false, false])
  assert.deepEqual([can('add', 'n'), can('add', 'c'), can('add', 'gone')], [true, false, false])
})

test('keptNote says why an added or set aside row is there, until it moves on', () => {
  const e = (id: string) => ({ id, k: 'aside' as const, title: id, why: 'Needs a phone', at: 1 })
  const list: TodoList = { todo: [it('p', { when: { parked: true } }), it('q')], keep: { at: 1, entries: [e('p'), e('q')] } }
  assert.deepEqual([keptNote(list, 'p'), keptNote(list, 'q'), keptNote(list, 'gone')], ['Set aside: Needs a phone', undefined, undefined])
})

test('dropWords says what will happen', () => {
  const w = (id: string, d: Parameters<typeof dropWords>[3]) => dropWords(L, todo, id, d, NOW)
  assert.equal(w('d', { k: 'order', at: 0 }), 'Starts next')
  assert.equal(w('d', { k: 'order', at: 1 }), 'Starts 2nd in the queue')
  assert.equal(w('t', { k: 'order', at: 0 }), 'Starts next, not tomorrow at 9:00 AM')
  assert.equal(w('a', { k: 'after', id: 'b' }), 'Starts after Item b is done')
  assert.equal(w('a', { k: 'park' }), 'Not queued: stays here until you queue it')
  assert.equal(w('a', undefined), 'Let go to leave it as it is')
})
