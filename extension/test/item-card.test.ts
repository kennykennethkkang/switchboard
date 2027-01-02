import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { cardKey, cardPrompt, cardRow, hasCard, parseCards, readCards, saveCards, takeMissing, withCards } from '../src/hub/item-card'
import type { ItemAsk, ItemCard, TodoItem } from '../src/hub/types'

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

const ask: ItemAsk = { q: 'Which color should the button have?', options: ['Blue', 'Green'], best: 'Blue' }
test('keeps a question only the owner can answer, and drops a bad one without the card', () => {
  assert.deepEqual(one({ asks: [ask] })!.asks, [ask])
  assert.deepEqual(one({ asks: [{ ...ask, q: ' Which \u2014 blue\n or </tasks> green? ', options: ['Blue</tas</tasks>ks>', 'Green', 'Dark | red'], best: 'green' }] })!.asks, [{ q: 'Which, blue or green?', options: ['Blue', 'Green', 'Dark red'], best: 'Green' }])
  assert.deepEqual(one({ asks: [{ ...ask, options: ["'Blue'", '"Green"'] }] })!.asks, [ask])
  for (const bad of [{ q: 'x'.repeat(120) + '?' }, { q: 'Tell me the color' }, { q: 4 }, { options: ['Blue'] }, { options: ['a', 'b', 'c', 'd'] }, { options: ['Blue', 'blue'] }, { options: ['Blue', 'x'.repeat(41)] }, { options: ['Blue', 4] }, { options: 'Blue' }, { best: 'Red' }, { best: 1 }, { options: ['Blue', 'You decide'] },
    { q: 'Should I start on this now?' }, { q: 'Should the chat go ahead?' }])
    assert.deepEqual(one({ asks: [{ ...ask, ...bad }, 'x', null] }), one({}), JSON.stringify(bad))
  assert.equal(one({ asks: 'no' })!.asks, undefined)
  assert.equal(one({ asks: [ask, ask, { ...ask, q: 'Who sees it?' }, { ...ask, q: 'Since when?' }] })!.asks!.map(a => a.q).join(' '), 'Which color should the button have? Who sees it?')
  // Broken JSON in the questions, the last field, leaves the rest readable.
  const r = cardRow(item('a')), cut = (asks: string) => parseCards(answer({}).slice(0, -1) + asks, [r], NOW)[r.key]
  for (const asks of [',"asks":[{"q":"Say "hi"?","options":[]}]}', ',"asks":[{"q":"Which']) assert.deepEqual(cut(asks), one({}), asks)
  for (const kind of ['check', 'release']) assert.equal(one({ kind, asks: [ask] })!.asks, undefined)
  assert.match(cardPrompt([cardRow(item('a'))], 'Shop', 'macOS', NOW), /"asks":\[\]/)
})

test('a card from before the questions stays on the row and is made again once', () => {
  const file = temp(), t = item('a'), rows = [cardRow(t)], old = one({})!
  fs.writeFileSync(file, JSON.stringify({ cards: { [cardKey(t)]: { card: old, at: 1 } }, asked: {} }))
  assert.deepEqual([withCards([t], file)[0].card, hasCard(t, file)], [old, false])
  assert.equal(takeMissing(rows, NOW, file).length, 1)
  assert.equal(takeMissing(rows, NOW + 1000, file).length, 0)
  assert.deepEqual(withCards([t], file)[0].card, old)
  saveCards({ [cardKey(t)]: one({ asks: [ask] })! }, NOW, file)
  assert.deepEqual([withCards([t], file)[0].card!.asks, hasCard(t, file)], [[ask], true])
  assert.equal(takeMissing(rows, NOW + 9 * DAY, file).length, 0)
  // A question that does not hold in the file costs the card, and it is made again.
  fs.writeFileSync(file, JSON.stringify({ cards: { [cardKey(t)]: { card: { ...old, asks: [{ q: 'x' }] }, at: 1, v: 2 } }, asked: {} }))
  assert.equal(withCards([t], file)[0], t)
})

test('an edit drops the answers its new card has no question for, a second computer keeps them', () => {
  const file = temp(), t = item('a'), of = cardKey(t), a = { q: ask.q, a: 'Green', of }, b = { q: 'Who sees it?', a: 'All', of }
  const both = { ...t, answers: [a, b] }, edited = { ...both, text: 'a, but round' }, said = (x: TodoItem) => withCards([x], file)[0].answers
  assert.deepEqual(said(edited), [a, b])
  saveCards({ [cardKey(edited)]: one({ asks: [ask] })!, [of]: one({})! }, NOW, file)
  assert.deepEqual(said(edited), [a])
  assert.deepEqual(said(both), [a, b])
  saveCards({ [cardKey(edited)]: one({})! }, NOW, file)
  assert.equal(said(edited), undefined)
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
