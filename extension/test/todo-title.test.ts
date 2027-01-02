import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shortOf } from '../src/hub/todo'
import { todoTitle } from '../src/hub/todo-title'

test('todoTitle follows the Plan row title rule', () => {
  assert.equal(todoTitle('Fix the title and rerun checks'), 'Fix the title and rerun checks')
  assert.equal(todoTitle('Make the export match what accounting asked for: one row per line item, split tax'), 'Make the export match what accounting asked for')
  assert.equal(todoTitle('Long task '.repeat(10)), 'Long task Long task Long task Long task Long task Long...')
  assert.equal(todoTitle('anything', 'Short name:'), 'Short name')
  // A bare label says too little, also one kept from an older version.
  const text = 'Linux laptop only: show battery, charger and heat in the bar and warn early'
  for (const short of [undefined, 'Linux laptop only:']) assert.equal(todoTitle(text, short), 'Linux laptop only: show battery, charger and heat in the...')
})

test('todoTitle drops a leading source note and start date', () => {
  assert.equal(todoTitle('(from chat "To-do 35: Armasu RDS rows decision", 099e831c, Kenneth chose New chat). Backfill label_version on 95 rows'), 'Backfill label_version on 95 rows')
  assert.equal(todoTitle('On or after 2026-11-30, compare a week of token use'), 'compare a week of token use')
  assert.equal(todoTitle('Ship it (from chat 77c6ce68 seo-humanize)'), 'Ship it (from chat 77c6ce68 seo-humanize)')
})

test('a model title over 60 characters is left out, so no title ends inside a word', () => {
  const text = 'Make the product page show the size chart next to every size button and remember the last one picked'
  const own = 'Make the product page show the size chart next to every...'
  assert.equal(shortOf(text), own)
  assert.equal(shortOf(text, 'Show the size chart next to every size button and remember it'), own)
  assert.equal(shortOf(text, 'Show the size chart next to every size button and keep it'), 'Show the size chart next to every size button and keep it')
})

test('a refusal is no to-do title, and a long link is cut at a slash', () => {
  const text = 'The usage page shows a wrong number for chats that ran on two models in one day'
  for (const refused of ["I can't help with that request.", 'Sorry, I need more context to title this', 'I am unable to name this item', 'Happy to help', 'My apologies, the text is unclear']) assert.equal(shortOf(text, refused), shortOf(text), refused)
  for (const title of ['No title on usage rows', 'There is no back button', "Can't tell which tab is open"]) assert.equal(shortOf(text, title), title)
  assert.equal(shortOf('Fix https://example.com/some/very/long/path/that/goes/on/and/on/without/spaces and more'), 'Fix https://example.com/some/very/long/path/that/goes/on/...')
})
