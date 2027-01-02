import { test } from 'node:test'
import assert from 'node:assert/strict'
import { headEnd, noteLine, noteSpot } from './note-line'

test('one note at a time: the one in use, then what he just pressed, then news in the order it came', () => {
  const note = (came: number, x = {}) => ({ came, ...x }), order = (all: { came: number }[]) => noteLine(all).map(n => n.came)
  assert.deepEqual(order([note(1, { news: true }), note(2, { news: true }), note(3, { news: true })]), [1, 2, 3], 'a later one does not push out the one on screen')
  assert.deepEqual(order([note(1, { news: true }), note(2), note(3)]), [3, 2, 1])
  assert.deepEqual(order([note(1, { news: true, held: true }), note(2), note(3, { news: true })]), [1, 2, 3])
  const all = [note(2), note(1, { news: true })]
  assert.equal(noteLine(all).length, 2, 'none is dropped')
  assert.deepEqual(all.map(n => n.came), [2, 1])
})

test('a note never stands on the answers', () => {
  const box = (top: number, bottom: number, left = 0, right = 390) => ({ top, bottom, left, right })
  const phone = { under: box(104, 208), top: box(0, 104) }, desk = { bottom: box(600, 740, 824, 1264), under: box(90, 190, 824, 1264) }
  assert.equal(noteSpot(undefined, phone, []), 'under')
  assert.equal(noteSpot('under', phone, [box(300, 344)]), 'under')
  assert.equal(noteSpot('under', phone, [box(150, 194)]), 'top')
  assert.equal(noteSpot('top', phone, [box(300, 344)]), 'under', 'off the header and its bell as soon as it can')
  assert.equal(noteSpot('under', desk, [box(300, 344)]), 'under', 'stays where it is while that is clear')
  assert.equal(noteSpot('top', phone, [box(60, 104)]), 'under', 'touching is clear')
  assert.equal(noteSpot('under', phone, [box(60, 150)]), 'wait')
  assert.equal(noteSpot('wait', phone, []), 'under')
  assert.equal(noteSpot('bottom', desk, [box(650, 694, 480, 800)]), 'bottom', 'beside it is clear')
  assert.equal(noteSpot('bottom', desk, [box(650, 694, 480, 1000)]), 'under')
  assert.equal(noteSpot('bottom', phone, []), 'under', 'the window got narrow')
})

test('the header ends under the last bar that stands right under the one before', () => {
  const bar = (top: number, bottom: number) => ({ top, bottom })
  assert.equal(headEnd([]), 0)
  assert.equal(headEnd([bar(0, 61), bar(61, 117)]), 117, 'a phone on its side: the page header, then the one of the chat')
  assert.equal(headEnd([bar(0, 0), bar(0, 60)]), 60, 'the page header is hidden')
  assert.equal(headEnd([bar(-300, -239), bar(900, 956)]), 0, 'scrolled away, and a chat below its list')
  assert.equal(headEnd([bar(-20, 41), bar(41, 97)]), 97)
})
