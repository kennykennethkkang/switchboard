import { after, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as crypto from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { cardTick, changeTodo, dropped, editTodo, emptyDoc, mergeDocs, parseDoc, restoreTicked, finishItem, runItem, runKey, canAnswer, runMessage, setAnswer, startTodo } from '../src/hub/todo'
import { cardKey, saveCards } from '../src/hub/item-card'
import { asksOf } from '../src/hub/item-asks'
import { commandProblem } from '../src/hub/routes'
import { hub } from '../src/hub/hub-service'
import type { ItemCard, TodoDoc, TodoItem } from '../src/hub/types'

const HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-home-')))
process.env.HOME = HOME
process.env.USERPROFILE = HOME
after(() => fs.rmSync(HOME, { recursive: true, force: true }))

const color = { q: 'Which color?', options: ['Blue', 'Green'], best: 'Blue' }, who = { q: 'Who sees it?', options: ['All', 'Only me'], best: 'Only me' }
const card: ItemCard = { title: 'Add a button', kind: 'feature', size: 's', worth: 2, asks: [color, who] }
const t: TodoItem = { id: 'a', text: 'add a button', at: 1 }, of = cardKey(t)
const doc = (x: TodoItem = t): TodoDoc => ({ ...emptyDoc(), todo: [x] })

describe('answers on an item', () => {
  it('an answer from before an edit is not sent on while the new text has no card', () => {
    const was = setAnswer(doc(), 'a', color.q, 'Green').todo[0]
    assert.match(runMessage([was]), /Decided: Which color\? Green/)
    const now = { ...was, text: 'remove the button' }
    assert.doesNotMatch(runMessage([now]), /Green/)
    // A card from before the questions asks nothing, so it says nothing about the old answer either.
    assert.doesNotMatch(runMessage([{ ...now, card: { ...card, asks: undefined } }]), /Green/)
    assert.match(runMessage([{ ...now, card }]), /Decided: Which color\? Green/)
  })

  it('takes an answer only while the question is open on a row no chat has', () => {
    saveCards({ [of]: card }, 1)
    assert.equal(canAnswer(doc(), 'a', color.q), true)
    assert.equal(canAnswer(doc({ ...t, text: 'remove the button' }), 'a', color.q), false)
    assert.equal(canAnswer(doc({ ...t, chat: 'c' }), 'a', color.q), false)
    assert.equal(canAnswer(emptyDoc(), 'a', color.q), false)
  })

  it('keeps one answer per question, cleaned and cut, and takes one back', () => {
    const one = setAnswer(doc(), 'a', color.q, 'Green', 5)
    assert.deepEqual(one.todo[0], { ...t, answers: [{ q: color.q, a: 'Green', of }], answersAt: 5 })
    // at stays: a claim made elsewhere keeps the row. A clock that runs behind still wins.
    const two = setAnswer(one, 'a', color.q, ' my\n1. own \x1b[2J\x9b words ' + 'x'.repeat(300), 3)
    assert.equal(two.todo[0].answers!.length, 1)
    assert.match(two.todo[0].answers![0].a, /^my 1\. own \[2J words x+$/)
    assert.equal(two.todo[0].answers![0].a.length, 200)
    assert.deepEqual([two.todo[0].at, two.todo[0].answersAt], [1, 6])
    for (const none of [null, ' \n ']) assert.deepEqual(setAnswer(two, 'a', color.q, none, 9).todo[0], { ...t, answersAt: 9 })
    assert.deepEqual(setAnswer(one, 'gone', color.q, 'Blue', 9), one)
  })

  it('reads only well formed answers from the list', () => {
    const read = (answers: unknown, answersAt: unknown = 4) => parseDoc(JSON.stringify(doc({ ...t, answers, answersAt } as TodoItem))).todo[0]
    const good = { q: color.q, a: 'Blue', of }
    assert.deepEqual(read([good]), { ...t, answers: [good], answersAt: 4 })
    assert.deepEqual(read([{ ...good, a: 'x\ny', more: 1 }, 1, null, { q: 1, a: 'x', of }, { ...good, q: '' }, { ...good, a: ' ' }, { ...good, of: '../x' }]), { ...t, answers: [{ q: color.q, a: 'x y', of }], answersAt: 4 })
    assert.equal(read(Array.from({ length: 9 }, (_, i) => ({ ...good, q: 'q' + i })))!.answers!.length, 4)
    for (const bad of ['x', {}, [], undefined]) assert.equal('answers' in read(bad, 'x'), false)
  })

  it('the newest answers win a merge, whatever moved the row, and an older version cannot drop them', () => {
    const mine = setAnswer(doc(), 'a', color.q, 'Green', 5), started = startTodo(doc(), 'a', 'c1', 9), later = setAnswer(mine, 'a', color.q, null, 7)
    for (const d of [mergeDocs(mine, started, 10), mergeDocs(started, mine, 10)]) assert.deepEqual([d.todo[0].answers?.[0].a, d.todo[0].answersAt, d.todo[0].chat], ['Green', 5, 'c1'])
    for (const d of [mergeDocs(mine, later, 10), mergeDocs(later, mine, 10)]) assert.deepEqual(d.todo[0], { ...t, answersAt: 7 })
    assert.deepEqual([dropped(mine, started), dropped(started, mine), dropped(later, mine), dropped(mine, later)], [true, false, true, false])
  })

  it('stay through an edit, a start and Put back', () => {
    const d = setAnswer(doc(), 'a', color.q, 'Green', 5)
    for (const x of [editTodo(d, 'a', 'add a round button', 6), startTodo(d, 'a', 'c1', 6), restoreTicked(finishItem(d, 'a', undefined, 6), 'a', 7, 'b')]) assert.equal(x.todo[0].answers?.[0].a, 'Green')
  })
})

describe('the first message', () => {
  const msg = (x: Partial<TodoItem>) => runMessage([{ ...t, ...x }, { id: 'b', text: 'Next', at: 1 }])
  it('says what is decided and what the chat decides, under the item', () => {
    assert.match(msg({ card, answers: [{ q: color.q, a: 'Green', of }] }), /^1\. add a button \(id a\)\nDecided: Which color\? Green\nYou decide: Who sees it\? \(suggested: Only me\)\n2\. Next/m)
    assert.match(msg({ card, answers: [{ q: color.q, a: 'Green', of }] }), /do not ask/i)
    assert.equal(msg({}), msg({ card: { ...card, asks: undefined } }))
    assert.doesNotMatch(msg({}), /decide/i)
    assert.equal(runItem(msg({ card })), t.text)
  })
  it('an answer from another computer stands in for the same question in other words', () => {
    const x = { ...t, card, answers: [{ q: 'What color should it be?', a: 'Red', of }] }
    assert.deepEqual(asksOf(x), [{ q: 'What color should it be?', options: ['Red'], a: 'Red' }])
    assert.doesNotMatch(msg(x), /^You decide/m)
  })
})

it('the command takes an id, a question and an answer of a fair length', () => {
  const ok = { type: 'hub-todo-answer', path: '/p', id: 'a', q: color.q, a: 'x'.repeat(200) }
  for (const good of [ok, { ...ok, a: null }]) assert.equal(commandProblem(good), undefined)
  for (const bad of [{ id: 'a b' }, { id: 'x'.repeat(65) }, { q: 'x'.repeat(121) }, { q: 1 }, { a: 'x'.repeat(201) }, { a: undefined }, { path: 1 }]) assert.ok(commandProblem({ ...ok, ...bad }), JSON.stringify(bad))
})

it('answers written by someone else on a shared list need the OK again', () => {
  const plain = runKey(t)
  assert.notEqual(runKey({ ...t, answers: [{ q: color.q, a: 'Green', of }] }), plain)
  // What this computer remembers from before the answers still counts.
  assert.equal(plain, crypto.createHash('sha256').update(JSON.stringify([t.id, t.text, undefined, undefined, undefined, undefined, undefined, false])).digest('hex'))
})

it('old cards are made again in the next batch, new items first, and every window shows the new one', async () => {
  const folder = path.join(HOME, 'p'), file = path.join(HOME, '.claude', 'switchboard', 'todo-cards.json')
  fs.mkdirSync(folder)
  const { asks: _a, ...old } = card
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ cards: { [of]: { card: old, at: 1 } }, asked: {} }))
  await changeTodo(folder, d => ({ ...d, todo: [t, { id: 'n', text: 'brand new', at: 2 }] }))
  const row = () => hub.get().todos![folder].todo[0], seen: string[] = [], free = () => ({ limited: false }), now = Date.now()
  const ask = async (p: string) => { seen.push(p); return JSON.stringify({ n: 2, ...card }) }
  await cardTick(free, now, ask)
  assert.equal(row().card?.title, 'Add a button')
  await cardTick(free, now + 11_000, ask)
  assert.match(seen[0], /1\. \(written [\d-]+\) brand new\n2\. \(written [\d-]+\) add a button/)
  assert.deepEqual(row().card?.asks, [color, who])
  saveCards({ [of]: { ...card, asks: [who] } }, now, file)
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(',"v":2', ''))
  await cardTick(() => ({ limited: true }), now + 12_000, ask)
  assert.deepEqual(row().card?.asks, [who])
})
