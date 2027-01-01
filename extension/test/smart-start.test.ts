import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dueWords, startAsked, startPlan, startPlans } from '../src/hub/smart-start'
import type { ItemCard, TodoItem, TodoList } from '../src/hub/types'

const NOW = new Date(2026, 11, 30, 19).getTime(), DAY = 864e5
const card = (c: Partial<ItemCard> = {}): ItemCard => ({ title: 'Fix a thing', kind: 'fix', size: 'm', worth: 2, ...c })
const item = (id: string, c?: Partial<ItemCard> | null, more: Partial<TodoItem> = {}): TodoItem => ({ id, text: `text of ${id}`, at: 1, ...(c === null ? {} : { card: card({ title: id, ...c }) }), ...more })
const plan = (todo: TodoItem[], ctx: Partial<Parameters<typeof startPlan>[1]> = {}, list: Partial<TodoList> = {}) => startPlan({ todo, ...list }, { now: NOW, live: c => c === 'on', free: 3, ...ctx })
const ids = (xs: { id: string }[]) => xs.map(x => x.id).join()

test('starts the first of the list and queues the rest in its order, parked or not', () => {
  const p = plan([item('a', {}, { when: { parked: true } }), item('b'), item('c', null)])
  assert.equal(ids(p.now), 'a')
  assert.equal(ids(p.next), 'b,c')
  assert.equal(p.out.length, 0)
  assert.ok([...p.now, ...p.next].every(x => x.why))
})

test('what a chat cannot do now stays out, each with its reason', () => {
  const p = plan([
    item('sign', { who: 'you', step: 'Sign in to the bank' }), item('win', { who: 'elsewhere' }), item('ok', {}, { needsOk: true }),
    item('wall', {}, { why: 'blocked' }), item('hand', null, { why: 'you' }), item('later', {}, { notBefore: NOW + 15 * DAY }),
    item('dead', {}, { stopped: true }), item('lost', {}, { chat: 'gone' }), item('go'),
  ])
  assert.equal(ids(p.now), 'go')
  assert.deepEqual(p.out.map(o => [o.id, o.k]), [['sign', 'you'], ['win', 'elsewhere'], ['ok', 'ok'], ['wall', 'blocked'], ['hand', 'you'], ['later', 'date'], ['dead', 'stopped'], ['lost', 'stopped']])
  assert.equal(p.out[0].why, 'Sign in to the bank')
  assert.equal(p.out[5].why, 'Starts Jan 14')
})

test('a near due date goes first, a release last', () => {
  const p = plan([item('ship', { kind: 'release' }), item('a'), item('soon', { due: NOW + 3 * DAY }), item('today', { due: NOW + 3600e3 }), item('far', { due: NOW + 30 * DAY })])
  assert.equal([ids(p.now), ids(p.next)].join('|'), 'today|soon,a,far,ship')
  assert.equal(p.now[0].why, 'Due today')
  assert.equal(p.next.at(-1)!.why, 'Ships the others, so it comes last')
  assert.equal(ids(plan([item('r', { kind: 'release' })]).now), 'r')
})

test('fills the free places of the project, never above the total', () => {
  const four = ['a', 'b', 'c', 'd'].map(id => item(id))
  assert.equal(ids(plan(four, {}, { pilot: { max: 3, at: 1 } }).now), 'a,b,c')
  assert.equal(ids(plan(four, { free: 2 }, { pilot: { max: 3, at: 1 } }).now), 'a,b')
  assert.equal(ids(plan([item('r', {}, { chat: 'on' }), ...four], {}, { pilot: { max: 3, at: 1 } }).now), 'a,b')
  const running = plan([item('r', {}, { chat: 'on' }), item('a')])
  assert.equal([ids(running.now), ids(running.next), ids(running.out)].join('|'), '|a|')
  const none = plan(four, { limited: true }, { pilot: { max: 3, at: 1 } })
  assert.equal([ids(none.now), ids(none.next)].join('|'), '|a,b,c,d')
  assert.equal(ids(plan(four, { free: 0 }).now), '')
})

test('two items on the same part never run side by side', () => {
  const p = plan([item('a', { area: ['Bank links', 'money.ts'] }), item('b', { area: ['MONEY.ts'] }), item('c', { area: ['other.ts'] })], {}, { pilot: { max: 2, at: 1 } })
  assert.equal([ids(p.now), ids(p.next)].join('|'), 'a,c|b')
  assert.equal(p.next[0].why, 'Works on the same part as a')
  const q = plan([item('r', { area: ['x'] }, { chat: 'on' }), item('a', { area: ['x'] }), item('b')], {}, { pilot: { max: 2, at: 1 } })
  assert.equal([ids(q.now), ids(q.next)].join('|'), 'b|a')
})

test('a release never starts beside something else', () => {
  const p = plan([item('a'), item('ship', { kind: 'release' })], {}, { pilot: { max: 4, at: 1 } })
  assert.equal([ids(p.now), ids(p.next)].join('|'), 'a|ship')
  assert.equal(ids(plan([item('r', {}, { chat: 'on' }), item('ship', { kind: 'release' })], {}, { pilot: { max: 4, at: 1 } }).now), '')
})

test('one that waits for another comes right behind it, or stays out with it', () => {
  const p = plan([item('b', {}, { when: { after: 'a' } }), item('x'), item('a'), item('y')])
  assert.equal([ids(p.now), ids(p.next)].join('|'), 'x|a,b,y')
  assert.equal(p.next[1].why, 'After a')
  const q = plan([item('a', { who: 'you' }), item('b', {}, { when: { after: 'a' } }), item('c', {}, { when: { after: 'b' } })])
  assert.deepEqual(q.out.map(o => [o.id, o.k, o.why]), [['a', 'you', 'Only you can do this'], ['b', 'after', 'After a'], ['c', 'after', 'After b']])
  // Two that wait for each other never start by themselves.
  assert.equal(ids(plan([item('a', {}, { when: { after: 'b' } }), item('b', {}, { when: { after: 'a' } })]).out), 'a,b')
  // One whose wait is off the list is free.
  assert.equal(ids(plan([item('a', {}, { when: { after: 'gone' } })]).now), 'a')
})

test('a prerequisite goes along with the item it is for', () => {
  const p = plan([item('main'), item('pre', {}, { before: 'main' }), item('z')])
  assert.equal([ids(p.now), ids(p.next)].join('|'), 'main|z')
  const q = plan([item('z'), item('main'), item('pre', {}, { before: 'main' })])
  assert.equal(ids(q.next), 'pre,main')
  const r = plan([item('main'), item('pre', { who: 'you', step: 'Pay the bill' }, { before: 'main' })])
  assert.deepEqual(r.out.map(o => [o.id, o.k]), [['main', 'after'], ['pre', 'you']])
})

test('over all projects never more than the free places, the most pressing first', () => {
  const lists: Record<string, TodoList> = {
    '/g/one': { todo: [item('a1'), item('a2')], pilot: { max: 2, at: 1 } },
    '/g/two': { todo: [item('b1', { due: NOW + DAY })] },
    '/g/three': { todo: [item('c1', { worth: 3 })] },
  }
  const all = startPlans(lists, { now: NOW, live: () => false, free: 2 })
  assert.deepEqual(Object.values(all).map(p => ids(p.now)), ['', 'b1', 'c1'])
  assert.equal(ids(all['/g/one'].next), 'a1,a2')
  assert.equal(all['/g/one'].next[0].why, 'Starts when another chat is done')
  assert.deepEqual(Object.values(startPlans(lists, { now: NOW, live: () => false, free: 9 })).map(p => ids(p.now)), ['a1,a2', 'b1', 'c1'])
})

test('says a due date the way a person does', () => {
  const end = (d: number) => new Date(2026, 11, d, 23, 59, 59).getTime()
  assert.equal(dueWords(end(30), NOW), 'Due today')
  assert.equal(dueWords(end(31), NOW), 'Due tomorrow')
  assert.equal(dueWords(end(34), NOW), 'Due Sunday')
  assert.equal(dueWords(new Date(2027, 0, 14, 23).getTime(), NOW), 'Due Jan 14')
  assert.equal(dueWords(end(29), NOW), '1 day late')
  assert.equal(dueWords(end(27), NOW), '3 days late')
})

test('a press from an old page starts nothing that has to wait, and never a fourth chat', () => {
  const live = (c?: string) => c === 'on', lists: Record<string, TodoList> = {
    '/g/one': { todo: [item('a1'), item('a2'), item('ok', {}, { needsOk: true }), item('you', { who: 'you' }), item('off', {}, { stopped: true }), item('run', {}, { chat: 'on' })] },
    '/g/two': { todo: [item('b1', {}, { chat: 'on' }), item('b2')] },
  }
  assert.deepEqual(startAsked(lists, '/g/one', { now: ['ok', 'a1', 'gone', 'you', 'run', 'a2'], next: ['off', 'a2'] }, NOW, live), { now: ['a1', 'a2'], next: [] })
  lists['/g/two'].todo.push(item('b3', {}, { chat: 'other' }))
  assert.deepEqual(startAsked(lists, '/g/one', { now: ['a1', 'a2'], next: [] }, NOW, c => !!c), { now: ['a1'], next: ['a2'] })
})

test('a long chain linked both ways is planned at once, with every item in it', () => {
  const n = 60, todo = Array.from({ length: n }, (_, i) => item('i' + i, {}, { ...(i < n - 1 ? { before: 'i' + (i + 1) } : {}), ...(i ? { when: { after: 'i' + (i - 1) } } : {}) }))
  const from = process.cpuUsage(), p = plan(todo), out = plan([{ ...todo[0], needsOk: true }, ...todo.slice(1)])
  assert.ok(process.cpuUsage(from).user < 500_000)
  assert.equal(p.now.length + p.next.length, n)
  assert.equal(new Set([...p.now, ...p.next].map(x => x.id)).size, n)
  assert.equal(out.out.length, n)
})

test('nothing starts before what it waits for, on random lists', () => {
  let seed = 7
  const r = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (let i = 0; i < 12000; i++) {
    const n = 2 + r(5), todo = Array.from({ length: n }, (_, k) => item('t' + k, {}, { ...(r(3) ? {} : { before: 't' + r(n) }), ...(r(3) ? {} : { when: { after: 't' + r(n) } }), ...(r(9) ? {} : { needsOk: true }) }))
      .map(t => { const own = { ...t }; if (own.before === t.id) delete own.before; if (own.when?.after === t.id) delete own.when; return own })
    const p = plan(todo, {}, { pilot: { max: 3, at: 1 } }), say = JSON.stringify([todo.map(t => [t.id, t.before, t.when?.after, t.needsOk]), p])
    const run = (id: string): string[] => [...todo.filter(x => x.before === id && todo.find(t => t.id === id)!.when?.after !== x.id).flatMap(x => run(x.id)), id]
    const asked = startAsked({ p: { todo } }, 'p', { now: todo.map(t => t.id), next: [] }, NOW, () => false).now
    for (const id of [...p.now.map(x => x.id), ...asked]) {
      const mine = run(id)
      assert.ok(mine.every((x, k) => { const a = todo.find(t => t.id === x)!.when?.after; return !a || mine.slice(0, k).includes(a) }), say)
    }
    const all = [...p.now.flatMap(x => run(x.id)), ...p.next.map(x => x.id), ...p.out.map(x => x.id)]
    assert.equal(all.length, n, say)
    assert.equal(new Set(all).size, n, say)
    assert.equal(new Set([...p.next, ...p.out].map(x => x.id)).size, p.next.length + p.out.length, say)
    p.next.forEach((x, k) => { const a = todo.find(t => t.id === x.id)!.when?.after; assert.ok(!a || !p.next.slice(k).some(y => y.id === a), say) })
  }
})

test('one needed for an item that also waits for it starts first, on its own', () => {
  const p = plan([item('main', {}, { when: { after: 'pre' } }), item('pre', {}, { before: 'main' })])
  assert.equal([ids(p.now), ids(p.next)].join('|'), 'pre|main')
  const q = plan([item('main'), item('pre', {}, { before: 'main', when: { after: 'q' } }), item('q')])
  assert.equal([ids(q.now), ids(q.next)].join('|'), 'q|pre,main')
})

test('one that has to wait takes along what runs before it', () => {
  const todo = [item('main'), item('pre', {}, { before: 'main', when: { parked: true } })], on = (c?: string) => !!c
  const full = { '/g/one': { todo }, '/g/two': { todo: ['x', 'y', 'z'].map(id => item(id, {}, { chat: id })) } }
  assert.deepEqual(startAsked(full, '/g/one', { now: ['main'], next: [] }, NOW, on), { now: [], next: ['pre', 'main'] })
  const p = startPlans({ '/g/one': { todo: [item('a')] }, '/g/two': { todo } }, { now: NOW, live: () => false, free: 1 })
  assert.equal(ids(p['/g/two'].next), 'pre,main')
})

test('a list of 500 items is planned in no time', () => {
  const from = process.cpuUsage()
  plan(Array.from({ length: 500 }, (_, i) => item('i' + i)))
  assert.ok(process.cpuUsage(from).user < 500_000)
})
