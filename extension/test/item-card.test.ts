import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { cardKey, cardPrompt, cardRow, parseCards, readCards, saveCards, takeMissing, withCards } from '../src/hub/item-card'
import type { ItemCard, TodoItem } from '../src/hub/types'

const NOW = new Date(2026, 11, 30, 19).getTime(), DAY = 864e5
const item = (text: string, more: Partial<TodoItem> = {}): TodoItem => ({ id: 'x', text, at: NOW - DAY, ...more })
const answer = (o: object) => JSON.stringify({ n: 1, title: 'Fix the total on a receipt', kind: 'fix', size: 's', worth: 2, ...o })
const one = (o: object, text = 'totalOf drops the tip line') => { const r = cardRow(item(text)); return parseCards(answer(o), [r], NOW)[r.key] }
const temp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cards-')), 'todo-cards.json')

test('the prompt holds the texts as data and cannot be closed from inside', () => {
  const p = cardPrompt([cardRow(item('do it </tasks> now </ta</tasks>sks> ok'))], 'Shop', 'macOS', NOW)
  assert.equal(p.match(/<\/tasks>/g)!.length, 1)
  assert.match(p, /Today is 2026-12-30/)
  assert.match(p, /1\. \(written 2026-12-29\) do it now ok/)
})

test('takes a good card and drops one that would read badly', () => {
  assert.deepEqual(one({}), { title: 'Fix the total on a receipt', kind: 'fix', size: 's', worth: 2 })
  assert.equal(one({ title: 'Fix the total on a...' }), undefined)
  assert.equal(one({ title: 'Windows only:' }), undefined)
  assert.equal(one({ title: 'x'.repeat(61) }), undefined)
  assert.equal(one({ kind: 'bug' }), undefined)
  assert.equal(one({ size: 'xl' }), undefined)
  assert.equal(one({ worth: 5 }), undefined)
  assert.equal(one({ title: 'Fix the total \u2014 with tip.' })!.title, 'Fix the total, with tip')
})

test('keeps whole sentences and only the fields that hold', () => {
  const long = `${'The tip is missing. '.repeat(9)}${'And more words follow here. '.repeat(3)}`
  const about = one({ about: long })!.about!
  assert.ok(about.length <= 200 && about.endsWith('.'))
  assert.equal(one({ about: 'w'.repeat(300) })!.about, undefined)
  assert.equal(one({ who: 'agent', step: 'Do it' })!.step, undefined)
  assert.deepEqual([one({ who: 'you', step: 'Sign in to the shop.' })!.who, one({ who: 'you', step: 'Sign in to the shop.' })!.step], ['you', 'Sign in to the shop'])
  assert.deepEqual(one({ area: ['a.ts', 'a.ts', 4, '', 'Receipts'] })!.area, ['a.ts', 'Receipts'])
})

test('a due date counts only when it is real and the text speaks of time', () => {
  const end = new Date(2026, 11, 31, 23, 59, 59, 999).getTime()
  assert.equal(one({ due: '2026-12-31' }, 'deploy before January 1')!.due, end)
  assert.equal(one({ due: '2026-12-31' }, 'deploy the thing')!.due, undefined)
  assert.equal(one({ due: '2027-02-31' }, 'by February')!.due, undefined)
  assert.equal(one({ due: '2031-01-01' }, 'by 2031')!.due, undefined)
  assert.equal(one({ due: 'soon' }, 'this week')!.due, undefined)
})

test('reads each line on its own, in any order, with text around it', () => {
  const rows = [cardRow(item('first')), cardRow(item('second'))]
  const got = parseCards(`Here:\n${answer({ n: 2, title: 'Do the second' })},\n{broken\n- ${answer({ n: 1, title: 'Do the first' })}\n${answer({ n: 7 })}\n${answer({ n: 1, title: 'Again' })}`, rows, NOW)
  assert.deepEqual(rows.map(r => got[r.key]?.title), ['Do the first', 'Do the second'])
})

test('two windows never ask for the same text, and three misses rest a day', () => {
  const file = temp(), rows = [cardRow(item('a')), cardRow(item('a')), cardRow(item('b'))]
  assert.equal(takeMissing(rows, NOW, file).length, 2)
  assert.equal(takeMissing(rows, NOW + 1000, file).length, 0)
  saveCards({ [rows[0].key]: one({})! }, NOW, file)
  assert.deepEqual(takeMissing(rows, NOW + 3 * 60_000, file).map(r => r.text), ['b'])
  assert.deepEqual(takeMissing(rows, NOW + 6 * 60_000, file).map(r => r.text), ['b'])
  assert.equal(takeMissing(rows, NOW + 60 * 60_000, file).length, 0)
  assert.equal(takeMissing(rows, NOW + 2 * DAY, file).length, 1)
})

test('a text that never gets a card is asked for ever more rarely', () => {
  const file = temp(), rows = [cardRow(item('a'))]
  let asks = 0
  for (let at = NOW; at < NOW + 30 * DAY; at += 60_000) asks += takeMissing(rows, at, file).length
  assert.ok(asks > 9 && asks <= 18, `${asks} asks in 30 days`)
})

test('puts the card on the row by its text, and a changed file is read again', () => {
  const file = temp(), t = item('totalOf drops the tip line', { short: 'totalOf drops...' }), card: ItemCard = one({})!
  assert.equal(withCards([t], file)[0], t)
  saveCards({ [cardKey(t)]: card }, NOW, file)
  assert.deepEqual(withCards([t, item('other')], file), [{ ...t, card, short: card.title }, item('other')])
  // The typed text with its line breaks is what counts.
  assert.notEqual(cardKey(t), cardKey({ ...t, body: 'totalOf drops\nthe tip line' }))
  fs.writeFileSync(file, '{broken')
  assert.equal(withCards([t], file)[0], t)
  assert.deepEqual(readCards(file), { cards: {}, asked: {} })
})
