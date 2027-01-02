import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BASKET, CARP, CARP_PAL, pixGrid } from './carp'

test('pixGrid: pads by one and rings the art in ink', () => {
  const g = pixGrid(['.a.'], { a: '#f00' }, '#000')
  assert.deepEqual(g, [[undefined, undefined, '#000', undefined, undefined], [undefined, '#000', '#f00', '#000', undefined], [undefined, undefined, '#000', undefined, undefined]])
})

test('carp and basket rows are rectangles', () => {
  for (const rows of [CARP, BASKET]) assert.ok(rows.every(r => r.length === rows[0].length))
})
