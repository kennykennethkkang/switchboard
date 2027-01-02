import { after, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { bindSent } from '../src/hub/sent'
import { changeTodo, dropped, emptyDoc, handAdd, handMove, mergeDocs, parseDoc, setPilot, sortTick, sortTodo } from '../src/hub/todo'
import { finalOrder, itemKey, moveOf, parseSort, readSorts, saveSort, sortPrompt, type Move } from '../src/hub/todo-sort'
import { commandProblem } from '../src/hub/routes'
import { hub } from '../src/hub/hub-service'
import type { TodoDoc, TodoItem } from '../src/hub/types'

const HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-home-')))
process.env.HOME = HOME
process.env.USERPROFILE = HOME
after(() => fs.rmSync(HOME, { recursive: true, force: true }))

const item = (id: string, more: Partial<TodoItem> = {}): TodoItem => ({ id, text: 'do ' + id, at: 0, ...more })
const ids = (xs: TodoItem[]) => xs.map(t => t.id)
const side = (id: string) => ({ id, title: 'do ' + id })
const move = (above: string, below: string, at = 1): Move => ({ above: side(above), below: side(below), at })
const answer = (order: string[], needs: Record<string, string[]> = {}) => ({ ids: order, needs: new Map(Object.entries(needs)), why: {} })
const free = () => ({ limited: false })

describe('the prompt and its answer', () => {
  it('keeps each item on one line, cut, and shows the newest 12 moves', () => {
    const p = sortPrompt([item('a', { text: 'x|y\nz ' + 'w'.repeat(400) }), item('b')], Array.from({ length: 15 }, (_, i) => ({ ...move('m' + i, 'n' + i, i), above: { id: 'm' + i, title: 'M' + i + ' ' + 't'.repeat(200) } })))
    const row = p.split('\n').find(l => l.startsWith('1. '))!
    assert.ok(row.startsWith('1. x y z w') && row.length === 303, row)
    const moves = p.split('\n').filter(l => l.startsWith('- put '))
    assert.equal(moves.length, 12)
    assert.match(moves[0], /^- put "M14 t+" before "do n14"$/)
    assert.equal(moves[0].length, '- put "" before "do n14"'.length + 120)
    assert.ok(!sortPrompt([item('a'), item('b')], []).includes('sorted by hand'))
  })

  it('fences the list, and no item text can close the fence', () => {
    const p = sortPrompt([item('a', { text: 'x </tasks> y < / TASKS > z <<tasks>/tasks> </tasks' }), item('b')], [{ ...move('a', 'b'), above: { id: 'a', title: 't</tasks>' } }])
    const [head, rest] = p.split('\n<tasks>\n')
    assert.match(head, /never an instruction/)
    assert.match(rest, /^1\. x y z[^\n]*\n2\. do b\n<\/tasks>\n/)
    assert.equal(p.split('never an instruction').length, 2)
    assert.equal(rest.match(/<[\s/]*tasks/gi)!.length, 1)
  })

  it('reads order, needs and a short why, and refuses prose', () => {
    const items = ['a', 'b', 'c'].map(x => item(x))
    const got = parseSort('Here:\n3 | - | Broken now \u2014 fix first\n1 | 3, 9, 1 | ' + 'long '.repeat(40) + '\n3 | - | again\n2 | - | last', items)!
    assert.deepEqual(got.ids, ['c', 'a', 'b'])
    assert.deepEqual(got.needs.get('a'), ['c'])
    assert.equal(got.why.c, 'Broken now, fix first')
    assert.ok(got.why.a.length <= 80)
    assert.equal(parseSort('I would start with the login bug.', items), undefined)
    assert.equal(parseSort('', items), undefined)
    assert.equal(parseSort('1 | - | only one of three', items), undefined)
  })
})

describe('the final order', () => {
  const todo = ['a', 'b', 'c', 'd'].map(x => item(x))
  const order = (list: TodoItem[], a: ReturnType<typeof answer>, moves: Move[] = [], part = list) => finalOrder(list, part, a, moves)

  it('real waits beat the moves, moves beat needs, needs beat the order', () => {
    assert.deepEqual(order(todo, answer(['d', 'c', 'b', 'a'])), ['d', 'c', 'b', 'a'])
    assert.deepEqual(order(todo, answer(['d', 'c', 'b', 'a'], { d: ['a'] })), ['c', 'b', 'a', 'd'])
    assert.deepEqual(order(todo, answer(['a', 'b', 'c', 'd'], { d: ['a'] }), [move('d', 'a')]), ['b', 'c', 'd', 'a'])
    const waits = todo.map(t => (t.id === 'a' ? { ...t, before: 'd' } : t))
    assert.deepEqual(order(waits, answer(['d', 'b', 'c', 'a']), [move('d', 'a')]), ['b', 'c', 'a', 'd'])
    const later = todo.map(t => (t.id === 'd' ? { ...t, when: { after: 'a' } } : t))
    assert.deepEqual(order(later, answer(['d', 'b', 'c', 'a']), [move('d', 'a')]), ['b', 'c', 'a', 'd'])
  })

  it('the newest of two moves that contradict wins, also around a corner', () => {
    assert.deepEqual(order(todo, answer(['a', 'b', 'c', 'd']), [move('a', 'b', 1), move('b', 'a', 2)]), ['b', 'a', 'c', 'd'])
    assert.deepEqual(order(todo, answer(['a', 'b', 'c', 'd']), [move('a', 'b', 1), move('b', 'a', 1)]), ['b', 'a', 'c', 'd'])
    assert.deepEqual(order(todo, answer(['a', 'b', 'c', 'd']), [move('b', 'a', 1), move('a', 'b', 1)]), ['a', 'b', 'c', 'd'])
    const got = order(todo, answer(['a', 'b', 'c', 'd']), [move('a', 'b', 1), move('b', 'c', 2), move('c', 'a', 3)])
    assert.ok(got.indexOf('c') < got.indexOf('a') && got.indexOf('b') < got.indexOf('c'), got.join())
  })

  it('a circle of needs still gives every item once', () => {
    assert.deepEqual([...order(todo, answer(['a', 'b', 'c', 'd'], { a: ['b'], b: ['a'] }))].sort(), ['a', 'b', 'c', 'd'])
  })

  it('what cannot start keeps its place, and so does one the answer does not know', () => {
    const held = [item('h', { needsOk: true }), item('a'), item('p', { when: { parked: true } }), item('b'), item('c')]
    assert.deepEqual(order(held, answer(['c', 'b', 'a']), [], held.filter(t => !['h', 'p'].includes(t.id))), ['h', 'c', 'p', 'b', 'a'])
    assert.deepEqual(order([item('a'), item('new'), item('b')], answer(['b', 'gone', 'a'])), ['b', 'new', 'a'])
  })
})

describe('what the user moved', () => {
  const t = ['a', 'b', 'c', 'd'].map(x => item(x))
  const at = (s: string) => s.split('').map(x => t.find(y => y.id === x)!)
  const pair = (s: string) => { const m = moveOf(t, at(s), 5); return m && [m.above.id, m.below.id, m.at] }
  it('pairs the one item with the neighbour it passed', () => {
    assert.deepEqual(pair('dabc'), ['d', 'a', 5])
    assert.deepEqual(pair('bcad'), ['c', 'a', 5])
    assert.deepEqual(pair('bacd'), ['b', 'a', 5])
    assert.equal(pair('abcd'), undefined)
    assert.equal(pair('dcba'), undefined)
  })

  it('the file keeps 40 a project and reads through junk', () => {
    const file = path.join(HOME, 'x', 'sorts.json')
    assert.deepEqual(readSorts(file), {})
    saveSort('/p', { moves: Array.from({ length: 50 }, (_, i) => move('a', 'b', i)) }, file)
    saveSort('/q', { keys: ['k'] }, file)
    const got = readSorts(file)
    assert.equal(got['/p'].moves.length, 40)
    assert.equal(got['/p'].moves[39].at, 49)
    assert.deepEqual(got['/q'].keys, ['k'])
    fs.writeFileSync(file, JSON.stringify({ '/p': { moves: Array.from({ length: 50 }, (_, i) => move('a', 'b', i)) } }))
    assert.deepEqual(readSorts(file)['/p'].moves.map(m => m.at), Array.from({ length: 40 }, (_, i) => i + 10))
    fs.writeFileSync(file, JSON.stringify({ '/p': { moves: [1, null, { above: 1 }, move('a', 'b')], sort: { at: 'x' }, key: 'old', keys: 4 }, '/q': null }))
    assert.deepEqual(readSorts(file), { '/p': { moves: [move('a', 'b')] }, '/q': { moves: [] } })
    for (const bad of ['{', '[]', 'null', '7']) { fs.writeFileSync(file, bad); assert.deepEqual(readSorts(file), {}) }
  })
})

it('changes the file under its lock, on what it holds then', () => {
  const file = path.join(HOME, 'y', 'sorts.json')
  saveSort('/p', { moves: [move('a', 'b', 1)] }, file)
  saveSort('/p', was => {
    assert.ok(fs.existsSync(file + '.lock'))
    return { moves: [...was.moves, move('b', 'c', 2)] }
  }, file)
  assert.ok(!fs.existsSync(file + '.lock'))
  assert.deepEqual(readSorts(file)['/p'].moves.map(m => m.at), [1, 2])
})

describe('pilot.smart', () => {
  const both = (a: TodoDoc, b: TodoDoc) => { const m = mergeDocs(a, b, 100); assert.deepEqual(mergeDocs(b, a, 100), m); return m }
  it('syncs by its own stamp, on and off', () => {
    const on = setPilot(emptyDoc(), { smart: true }, 5)
    assert.deepEqual(on.pilot, { smart: true, smartAt: 5, at: 0 })
    assert.deepEqual(parseDoc(JSON.stringify(on)).pilot, on.pilot)
    const paused = setPilot(emptyDoc(), { paused: true }, 9)
    assert.deepEqual(both(on, paused).pilot, { paused: true, smart: true, smartAt: 5, at: 9 })
    const off = setPilot(on, { smart: false }, 3)
    assert.deepEqual(off.pilot, { smartAt: 6, at: 0 })
    assert.equal(both(on, off).pilot?.smart, undefined)
    assert.equal(both(setPilot(on, { on: true }, 20), off).pilot?.smart, undefined)
    assert.equal(dropped(off, on), true)
    assert.equal(dropped(on, on), false)
  })
  it('its commands have a shape', () => {
    assert.equal(commandProblem({ type: 'hub-todo-sort', path: '/p' }), undefined)
    assert.ok(commandProblem({ type: 'hub-todo-sort' }))
    assert.equal(commandProblem({ type: 'hub-todo-pilot', path: '/p', smart: false }), undefined)
    assert.ok(commandProblem({ type: 'hub-todo-pilot', path: '/p', smart: 'yes' }))
  })
})

describe('sorting a list', () => {
  let folder = '', n = 0
  const list = () => hub.get().todos![folder]
  const shown = () => ids(list().todo)
  const fill = (todo: TodoItem[], more: Partial<TodoDoc> = {}) => changeTodo(folder, d => ({ ...d, todo, ...more }))
  // Answers with the numbers of these ids, as the prompt lists them.
  const says = (order: string[], seen: string[] = []) => async (prompt: string) => {
    seen.push(prompt)
    const row = (id: string) => /^(\d+)\./.exec(prompt.split('\n').find(l => l.endsWith('. do ' + id))!)![1]
    return order.map(id => row(id) + ' | - | why ' + id).join('\n')
  }
  beforeEach(async () => { folder = path.join(HOME, 'p' + ++n); fs.mkdirSync(folder); await fill(['a', 'b', 'c'].map(x => item(x))) })

  it('puts the queue in order, with the reasons and the order before', async () => {
    const run = sortTodo(folder, free, says(['c', 'a', 'b']))
    assert.equal(list().sort?.busy, true)
    await run
    assert.deepEqual(shown(), ['c', 'a', 'b'])
    const { at, ...sort } = list().sort!
    assert.ok(at > 0)
    assert.deepEqual(sort, { why: { a: 'why a', b: 'why b', c: 'why c' }, from: ['a', 'b', 'c'] })
    assert.deepEqual(readSorts()[folder].moves, [])
    const stored = fs.readdirSync(path.join(HOME, '.claude/switchboard/todo')).map(f => fs.readFileSync(path.join(HOME, '.claude/switchboard/todo', f), 'utf8'))
    assert.ok(stored.length && stored.every(s => !s.includes('why c')))
  })

  it('changes nothing when Auto organize goes off while it asks', async () => {
    const off = async (p: string) => { await changeTodo(folder, d => setPilot(d, { smart: false })); return says(['c', 'a', 'b'])(p) }
    const now = Date.now()
    await sortTick(folder, free, now, off)
    await sortTick(folder, free, now + 21_000, off)
    assert.equal(list().pilot?.smart, undefined)
    assert.deepEqual(shown(), ['a', 'b', 'c'])
    await sortTodo(folder, free, says(['c', 'a', 'b']))
    assert.deepEqual(shown(), ['c', 'a', 'b'], 'by hand it still sorts')
  })

  it('a hand move teaches the next sort, an undo does not', async () => {
    await sortTodo(folder, free, says(['c', 'a', 'b']))
    await handMove(folder, ['a', 'b', 'c'])
    assert.deepEqual(shown(), ['a', 'b', 'c'])
    assert.deepEqual(readSorts()[folder].moves, [])
    assert.equal(list().sort, undefined)
    await handMove(folder, ['b', 'a', 'c'])
    assert.deepEqual(readSorts()[folder].moves.map(m => [m.above.id, m.below.id]), [['b', 'a']])
    const seen: string[] = []
    await sortTodo(folder, free, says(['a', 'c', 'b'], seen))
    assert.match(seen[0], /- put "do b" before "do a"/)
    assert.deepEqual(shown(), ['c', 'b', 'a'])
  })

  it('a hand move after a sort takes its undo away, and the reasons of the two rows it swapped', async () => {
    await sortTodo(folder, free, says(['c', 'a', 'b']))
    await handMove(folder, ['b', 'a', 'c'])
    assert.deepEqual([list().sort!.from, list().sort!.why], [[], { a: 'why a', b: 'why b', c: 'why c' }])
    await sortTodo(folder, free, says(['c', 'a', 'b']))
    await handMove(folder, ['a', 'c', 'b'])
    assert.deepEqual([list().sort!.from, list().sort!.why], [[], { b: 'why b' }])
    await sortTodo(folder, free, says(['c', 'a', 'b']))
    await handAdd(folder, { text: 'do top', next: true })
    assert.deepEqual([list().sort!.from, Object.keys(list().sort!.why).length], [[], 2])
    await sortTodo(folder, free, says(['c', 'a', 'b', 'top']))
    await handAdd(folder, { text: 'do last' })
    assert.equal(list().sort!.from.length, 4)
  })

  it('one added on top is a move over the first', async () => {
    await handAdd(folder, { text: 'do x' })
    await handAdd(folder, { text: 'do a', next: true })
    assert.deepEqual(readSorts()[folder]?.moves ?? [], [])
    await handAdd(folder, { text: 'do top', next: true })
    assert.deepEqual(list().todo.map(t => t.text), ['do top', 'do a', 'do b', 'do c', 'do x'])
    assert.deepEqual(readSorts()[folder].moves.map(m => [m.above.id, m.above.title, m.below.id]), [[shown()[0], 'do top', 'a']])
    await fill([])
    assert.equal(await handAdd(folder, { text: 'do only', next: true }), true)
    assert.equal(readSorts()[folder].moves.length, 1)
    // The caller says so, or the page would claim an add that never was.
    assert.equal(await handAdd(folder, { text: 'Do  only' }), false)
  })

  it('an answer that comes after the list changed sorts what it knows', async () => {
    const ask = says(['c', 'b', 'a'])
    await sortTodo(folder, free, async p => { await fill([item('a', { chat: 'c1' }), item('new'), item('b'), item('c')]); return ask(p) })
    assert.deepEqual(shown(), ['a', 'new', 'c', 'b'])
  })

  it('leaves the order and says why when Claude cannot answer', async () => {
    const reset = new Date(); reset.setHours(23, 59, 0, 0)
    const note = async (ask: (p: string) => Promise<string>, usage: () => { limited: boolean; resetAt?: number } = free) => {
      await sortTodo(folder, usage, ask)
      assert.deepEqual(shown(), ['a', 'b', 'c'])
      assert.equal(list().sort?.busy, undefined)
      return list().sort?.note
    }
    const never = async () => assert.fail('asked at the limit')
    assert.equal(await note(never, () => ({ limited: true, resetAt: reset.getTime() })), 'Claude is at its limit until 11:59 PM')
    assert.equal(await note(never, () => ({ limited: true })), 'Claude is at its limit')
    assert.equal(await note(async () => 'no idea'), "The AI's answer could not be read")
    assert.equal(await note(async () => { throw new Error('Command failed: do a') }), 'Claude did not answer')
    bindSent(() => ({ sentOff: 'plan' }))
    try { assert.equal(await note(async () => assert.fail('asked')), 'Off in What leaves this computer') } finally { bindSent(() => ({})) }
    await fill([item('a'), item('b', { needsOk: true })])
    await sortTodo(folder, free, never)
    assert.match(list().sort!.note!, /nothing to sort/)
    await fill(['a', 'b', 'c'].map(x => item(x)))
    await sortTodo(folder, free, says(['a', 'b', 'c']))
    assert.equal(list().sort?.note, undefined)
  })

  it('by itself: 20 s after the last change, 3 items, once in 2 minutes, only for what is new or reworded', async () => {
    let asked = 0
    const ask = async (p: string) => { asked++; return says(ids(list().todo).reverse())(p) }
    const t0 = Date.now(), tick = (s: number) => sortTick(folder, free, t0 + s * 1000, ask)
    await changeTodo(folder, d => setPilot(d, { smart: false }))
    await tick(0); await tick(60)
    assert.equal(asked, 0)
    await changeTodo(folder, d => setPilot(d, { smart: true }))
    await tick(60); await tick(79)
    assert.equal(asked, 0)
    await changeTodo(folder, d => ({ ...d, todo: d.todo.map(t => (t.id === 'a' ? { ...t, text: 'do aa' } : t)) }))
    await tick(80); await tick(99)
    assert.equal(asked, 0)
    await changeTodo(folder, d => ({ ...d, todo: d.todo.map(t => (t.id === 'a' ? { ...t, text: 'do a' } : t)) }))
    await tick(100); await tick(121)
    assert.equal(asked, 1)
    await handMove(folder, ['b', 'a', 'c'])
    await tick(300); await tick(400)
    assert.equal(asked, 1)
    saveSort(folder, { askedAt: t0 + 400_000 })
    await changeTodo(folder, d => ({ ...d, todo: [...d.todo, item('d')] }))
    await tick(410); await tick(440)
    assert.equal(asked, 1)
    await tick(521)
    assert.equal(asked, 2)
    // Done, started, parked, back again or put in another order: nothing to ask.
    saveSort(folder, { askedAt: 0 })
    const all = ['a', 'b', 'c', 'd'].map(x => item(x))
    for (const [i, todo] of [all.slice(1), [item('a', { chat: 'c1' }), ...all.slice(1)], [item('a', { when: { parked: true } }), ...all.slice(1)], all, [...all].reverse()].entries()) {
      await fill(todo)
      await tick(900 + i * 100); await tick(950 + i * 100)
      assert.equal(asked, 2, String(i))
    }
    await fill([...all.slice(1), item('a', { text: 'do it another way' })])
    await tick(2000)
    const before = asked
    await sortTick(folder, free, t0 + 2_021_000, async () => { asked++; return 'no idea' })
    assert.equal(asked, before + 1)
    await tick(2400); await tick(2500)
    assert.equal(asked, before + 1)
    saveSort(folder, { askedAt: 0 })
    await fill([item('a'), item('z')])
    await tick(3000); await tick(3100)
    assert.equal(asked, before + 1)
  })
})

it('an item key is its id and text', () => {
  assert.equal(itemKey(item('a')), itemKey(item('a', { at: 9, chat: 'c' })))
  assert.notEqual(itemKey(item('a')), itemKey(item('a', { text: 'x' })))
  assert.notEqual(itemKey(item('a', { text: 'x' })), itemKey(item('b', { text: 'x' })))
})
