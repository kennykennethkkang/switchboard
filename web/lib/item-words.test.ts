import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ItemCard, TodoItem } from './hub-types'
import { aboutOf, dueOf, fromWords, kindWord, noteOf, sizeWord } from './item-words'

const NOW = new Date(2026, 11, 30, 19).getTime(), H = 3600e3
const card = (c: Partial<ItemCard> = {}): ItemCard => ({ title: 'Fix the total on a receipt', kind: 'fix', size: 's', worth: 2, ...c })
const item = (more: Partial<TodoItem> = {}): TodoItem => ({ id: 'a', text: 'receipt.ts totalOf drops the tip line', at: NOW - 2 * H, ...more })

test('says kind, size and due date in plain words', () => {
  assert.equal(kindWord(card()), 'Fix')
  assert.equal(kindWord(card({ kind: 'feature' })), 'Feature')
  assert.match(sizeWord(card()).tip, /under an hour/)
  assert.equal(dueOf(item(), NOW), undefined)
  assert.deepEqual(dueOf(item({ card: card({ due: NOW + 20 * H }) }), NOW), { text: 'Due tomorrow', tone: 'soon' })
  assert.deepEqual(dueOf(item({ card: card({ due: NOW - 24 * H }) }), NOW), { text: '1 day late', tone: 'late' })
  assert.deepEqual(dueOf(item({ card: card({ due: NOW + 20 * 24 * H }) }), NOW), { text: 'Due Jan 19' })
})

test('says where it came from, never with half a word or an id', () => {
  assert.equal(fromWords(item(), NOW), 'You added it 2 h ago')
  assert.equal(fromWords(item({ at: NOW }), NOW), 'You added it just now')
  assert.equal(fromWords(item({ from: 'c1', name: 'Receipt page', why: 'later' }), NOW), 'Left by the chat "Receipt page" 2 h ago')
  assert.equal(fromWords(item({ from: 'c1' }), NOW), 'Added by a chat 2 h ago')
  assert.equal(fromWords(item({ from: 'organize', name: 'Backlog row 82' }), NOW), 'Found in the backlog 2 h ago')
  assert.equal(fromWords(item({ from: 'organize', name: 'Change note, Receipt totals' }), NOW), 'Found in the notes of a finished chat 2 h ago')
  assert.equal(fromWords(item({ from: 'c1', name: 'To-do 13: Let the receipt page show each tip and each tax as adj' }), NOW), 'Added by the chat "To-do 13: Let the receipt page show each tip and each tax" 2 h ago')
})

test('keeps the written text for a fold only when it says more', () => {
  assert.equal(noteOf(item({ short: 'Fix the total on a receipt' })), 'receipt.ts totalOf drops the tip line')
  assert.equal(noteOf(item({ text: 'Move the tip line.' })), undefined)
  assert.equal(noteOf(item({ text: 'one two', body: 'one\ntwo' , short: 'One two' })), undefined)
})

test('says what it is, also with no card yet, and never the title twice', () => {
  assert.equal(aboutOf(item({ card: card({ about: 'A tip is missing.' }) })), 'A tip is missing.')
  assert.equal(aboutOf(item({ card: card() })), undefined)
  assert.equal(aboutOf(item()), undefined)
  assert.equal(aboutOf(item({ short: 'Fix the total on a receipt' })), 'receipt.ts totalOf drops the tip line')
  const long = ' The tip line sits above the tax line, and people read the wrong number.'
  assert.equal(aboutOf(item({ text: 'Move the tip line.' + long })), long.trim())
  assert.equal(aboutOf(item({ text: 'Show the tip line on the receipt:' + long })), long.trim())
  assert.equal(aboutOf(item({ text: 'Move the tip line' + long })), 'Move the tip line' + long)
})
