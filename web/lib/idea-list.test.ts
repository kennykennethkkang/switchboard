import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bestFirst, ideaNote, ideaOffers, ideaText, ideaTitle, onPlan, planText } from './idea-list'
import type { Idea, ItemCard } from './hub-types'

const card = (more: Partial<ItemCard> = {}): ItemCard => ({ title: 'Show the total', kind: 'feature', size: 's', worth: 2, ...more })
const idea = (id: string, more: Partial<Idea> = {}): Idea => ({ id, title: 'idea ' + id, status: 'new', at: 1, updatedAt: 1, ...more })

test('your own short title stays; a chat\'s or a long one shows the card, with the words as written kept', () => {
  assert.equal(ideaTitle(idea('a', { card: card() })), 'idea a')
  assert.equal(ideaNote(idea('a', { card: card() })), undefined)
  const chat = idea('b', { title: 'sum() in cart.ts footer', note: 'n', from: 'Cart', card: card() })
  assert.equal(ideaTitle(chat), 'Show the total')
  assert.equal(ideaNote(chat), 'sum() in cart.ts footer\nn')
  assert.equal(ideaTitle(idea('c', { title: 'x'.repeat(61), card: card() })), 'Show the total')
  assert.equal(ideaTitle(idea('d', { title: 'x'.repeat(61) })).length, 61)
})

test('best first: worth, then small, then new; no card counts as middling', () => {
  const list = [idea('low', { card: card({ worth: 1 }) }), idea('bare', { updatedAt: 9 }), idea('big', { card: card({ worth: 3, size: 'l' }) }), idea('top', { card: card({ worth: 3 }) }), idea('quick', { card: card() })]
  assert.deepEqual(list.sort(bestFirst).map(i => i.id), ['top', 'big', 'quick', 'bare', 'low'])
})

test('offers drop what is done or gone, proven ones first', () => {
  const rows = [{ id: 'a', k: 'old' as const, why: 'w' }, { id: 'b', k: 'done' as const, why: 'w', sure: true as const }, { id: 'c', k: 'done' as const, why: 'w' }, { id: 'gone', k: 'old' as const, why: 'w' }]
  assert.deepEqual(ideaOffers([idea('a'), idea('b'), idea('c', { status: 'done' })], { at: 1, rows }).map(o => o.id), ['b', 'a'])
  assert.deepEqual(ideaOffers([], undefined), [])
})

test('an idea that went to the Plan finds its item until that is off the list', () => {
  const i = idea('a', { project: '/p', note: 'under 640 px', status: 'done' }), row = { id: 't', text: 'idea a under 640 px', body: ideaText(i), at: 2 }
  assert.equal(onPlan(i, { '/p': { todo: [row] } })?.id, 't')
  assert.equal(onPlan(i, { '/p': { todo: [] }, '/q': { todo: [row] } }), undefined)
  assert.equal(onPlan(idea('b', { project: '/p' }), { '/p': { todo: [{ id: 't', text: 'idea b', at: 2 }] } })?.id, 't')
  assert.equal(onPlan(idea('c'), undefined), undefined)
  // The to-do takes 4,000 characters: the note gives way, the title and the link stay.
  const long = idea('d', { project: '/p', note: 'n'.repeat(4000), link: 'https://example.com/a', status: 'done' }), sent = planText(long)
  assert.deepEqual([sent.length, sent.startsWith('idea d\nnnn'), sent.endsWith('n\nhttps://example.com/a')], [4000, true, true])
  assert.equal(onPlan(long, { '/p': { todo: [{ id: 't', text: 'idea d', body: sent, at: 2 }] } })?.id, 't')
  assert.equal(planText(i), ideaText(i))
})
