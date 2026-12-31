import { test } from 'node:test'
import assert from 'node:assert/strict'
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
