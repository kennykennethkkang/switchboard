import { test } from 'node:test'
import assert from 'node:assert/strict'
import { beforeWords, openAsks, reviewAsks, rowAsks } from './plan-asks'
import { startRows } from './plan-smart'
import { demoApply, demoHub } from './hub-demo'
import type { ItemCard, TodoItem } from './hub-types'
import type { Row } from './todo-layout'

const ask = (q: string) => ({ q, options: ['Yes', 'No'], best: 'Yes' })
const card = (...qs: string[]): ItemCard => ({ title: 'T', kind: 'feature', size: 's', worth: 2, asks: qs.map(ask) })
const item = (id: string, more: Partial<TodoItem> = {}): TodoItem => ({ id, text: 'do ' + id, at: 1, ...more })
const dead = () => false, NOW = Date.now()
const said = (q: string) => ({ q, a: 'No', of: '0'.repeat(12) })

test('the line on top counts what is open and agrees with it', () => {
  assert.equal(beforeWords(2, 2), '2 questions before they start. Skip them and the chats decide.')
  assert.equal(beforeWords(1, 1), '1 question before it starts. Skip it and the chat decides.')
  assert.equal(beforeWords(1, 2), '1 question before they start. Skip it and the chat decides.')
  assert.equal(beforeWords(2, 1), '2 questions before it starts. Skip them and the chat decides.')
  assert.equal(beforeWords(0, 2), 'All questions answered.')
})

test('the review asks for what starts now, its first steps too, and keeps the queue apart', () => {
  const todos = { '/a': { todo: [item('pre', { before: 'a', card: card('P?') }), item('a', { card: card('A?', 'B?'), answers: [said('A?')] }), item('q', { card: card('Q?') }), item('none')] } }
  const r = reviewAsks(startRows(todos, ['/a'], dead, NOW), todos, new Set())
  assert.deepEqual([...r.now].map(([id, ts]) => [id, ts.map(t => t.id)]), [['a', ['pre', 'a']]])
  assert.deepEqual([r.open, r.starts], [2, 1])
  assert.deepEqual([r.next.map(x => x.t.id), r.later], [['q'], 1])
  const off = reviewAsks(startRows(todos, ['/a'], dead, NOW), todos, new Set(['a']))
  assert.deepEqual([off.now.size, off.open], [0, 0])
})

test('a row asks only while a chat of its own is still to come', () => {
  const row = (status: Row['status'], t: TodoItem): Row => ({ t, status }) as Row, t = item('a', { card: card('A?', 'B?'), answers: [said('B?')] })
  assert.deepEqual(rowAsks(row('ready', t)).map(x => [x.q, x.a]), [['A?', undefined], ['B?', 'No']])
  for (const s of ['running', 'inbox'] as const) assert.deepEqual(rowAsks(row(s, t)), [])
  assert.deepEqual(rowAsks(row('waiting', { ...t, why: 'you' })), [])
  assert.equal(openAsks(t).length, 1)
})

test('the demo has three items with questions, one answered, and keeps a pick', () => {
  const h = demoHub(), all = Object.entries(h.todos!).flatMap(([path, l]) => l.todo.filter(t => t.card?.asks).map(t => ({ path, t })))
  assert.deepEqual(all.map(x => !!x.t.answers).sort(), [false, false, true])
  const { path, t } = all.find(x => !x.t.answers)!, q = t.card!.asks![0], at = (x: typeof h) => x.todos![path].todo.find(y => y.id === t.id)!
  const on = demoApply(h, { type: 'hub-todo-answer', path, id: t.id, q: q.q, a: ' my own ' })
  assert.equal(at(on).answers![0].a, 'my own')
  assert.equal(at(demoApply(on, { type: 'hub-todo-answer', path, id: t.id, q: q.q, a: null })).answers, undefined)
})
