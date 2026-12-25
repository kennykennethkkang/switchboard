import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextRow } from './next-focus'

const rows = (...on: number[]) => on.map((c, id) => ({ id, on: !!c }))

test('focus stays on the row, else goes to the next one, else back', () => {
  assert.equal(nextRow(rows(1, 1, 1), 1)?.id, 1)
  assert.equal(nextRow(rows(1, 0, 0, 1), 1)?.id, 3)
  assert.equal(nextRow(rows(1, 1, 0), 2)?.id, 1)
  assert.equal(nextRow(rows(0), 0), undefined)
})
