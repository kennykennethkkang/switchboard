import { test } from 'node:test'
import assert from 'node:assert/strict'
import { backCard, cardAfter, deckCards, deckSum, keyAnswer, nextCard, startHeld } from './plan-deck'
import type { StartRow } from './plan-smart'
import type { TodoItem } from './hub-types'

const card = (key: string, a?: string) => ({ key, a })
const item = (id: string, qs: string[]): TodoItem => ({ id, text: 'do ' + id, short: 'Title ' + id, at: 1, card: { title: 'Title ' + id, kind: 'feature', size: 's', worth: 2, asks: qs.map(q => ({ q, options: ['Yes', 'No'], best: 'No' })) } })

test('Start holds back a held key, and Enter right after the focus got there', () => {
  assert.equal(startHeld(true, 5000), true)
  assert.equal(startHeld(false, 120), true)
  assert.equal(startHeld(false, 399), true)
  assert.equal(startHeld(false, 400), false)
})

test('a changed earlier answer goes back to where you were, once all before it are settled', () => {
  const cards = [card('1', 'a'), card('2', 'b'), card('3', 'c'), card('4'), card('5')], none = new Set<string>()
  assert.equal(cardAfter(cards, '1', new Set(['1']), '3'), '3')
  assert.equal(cardAfter(cards, '1', new Set(['1']), '4'), '4')
  assert.equal(cardAfter(cards, '1', new Set(['1']), '5'), '4')
  assert.equal(cardAfter(cards, '2', new Set(['2', '4', '5']), null), null)
  assert.equal(cardAfter(cards, '2', new Set(['2']), null), '4')
  assert.equal(cardAfter(cards, '3', new Set(['3']), undefined), '4')
  assert.equal(cardAfter(cards, '1', none, 'gone'), '4')
})

test('one card per question of what starts now, in row order, first steps named', () => {
  const a = item('a', ['A1?', 'A2?']), pre = item('pre', ['P?'])
  const rows = [{ folder: '/x', t: item('none', []) }, { folder: '/y', t: a }] as StartRow[]
  assert.deepEqual(deckCards(rows, new Map([['a', [pre, a]]])).map(c => [c.folder, c.id, c.q, c.title]), [['/y', 'pre', 'P?', 'First: Title pre'], ['/y', 'a', 'A1?', 'Title a'], ['/y', 'a', 'A2?', 'Title a']])
})

test('a pick moves to the next open card, wraps, and ends when none is open', () => {
  const cards = [card('1'), card('2', 'Yes'), card('3'), card('4')], none = new Set<string>()
  assert.equal(nextCard(cards, undefined, none), '1')
  assert.equal(nextCard(cards, '1', none), '3')
  assert.equal(nextCard(cards, '4', none), '1')
  assert.equal(nextCard(cards, '4', new Set(['1', '3'])), null)
  assert.equal(nextCard([card('1')], '1', none), null)
})

test('Back goes one card up, from the end to the last one, never past the first', () => {
  const cards = [card('1'), card('2')]
  assert.equal(backCard(cards, null), '2')
  assert.equal(backCard(cards, '2'), '1')
  assert.equal(backCard(cards, '1'), undefined)
})

test('the last line sums up who answers what', () => {
  const some = [card('1', 'a'), card('2', 'b'), card('3', 'c'), card('4'), card('5')]
  assert.equal(deckSum(some, 2), '3 answered, the chats decide 2')
  assert.equal(deckSum(some, 1), '3 answered, the chat decides 2')
  assert.equal(deckSum([card('1', 'a'), card('2', 'b')], 2), 'All 2 answered')
  assert.equal(deckSum([card('1', 'a')], 1), '1 answered')
  assert.equal(deckSum([card('1'), card('2')], 2), 'The chats decide all 2')
  assert.equal(deckSum([card('1')], 1), 'The chat decides it')
})

test('number keys pick an option, Enter picks the suggested one only on the card itself', () => {
  const x = { options: ['a', 'b'], best: 'b' }
  assert.equal(keyAnswer('1', x, false), 'a')
  assert.equal(keyAnswer('2', x, true), 'b')
  assert.equal(keyAnswer('3', x, true), undefined)
  assert.equal(keyAnswer('0', x, true), undefined)
  assert.equal(keyAnswer('Enter', x, true), 'b')
  assert.equal(keyAnswer('Enter', x, false), undefined)
})
