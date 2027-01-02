import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reviewNote } from './diff-line'
import { reviewDiff, diffHash, markKey, setMark, nextUnread, noteMessage, savedNotes, savedMarks } from './review'

test('numbers restart at each hunk and skip metadata', () => {
  const { lines } = reviewDiff('--- a/f\n+++ b/f\n@@ -9,2 +15,2 @@ fn\n keep\n-old\n+new\n\\ No newline at end of file\n@@ -40 +50 @@\n end')
  assert.deepEqual(lines.map(l => [l.old, l.next]), [
    [undefined, undefined], [undefined, undefined], [undefined, undefined],
    [9, 15], [10, undefined], [undefined, 16], [undefined, undefined], [undefined, undefined], [40, 50],
  ])
})

test('untracked additions without a hunk still have note targets', () => {
  const { lines, source } = reviewDiff('+first\n+last')
  assert.deepEqual(lines.map(l => l.next), [1, 2])
  assert.equal(reviewNote('f', source, lines[1].at, 'why'), 'Review note on f:2 (`+last`): why')
})

test('pairs by position, marks separate changed words and aligns uneven blocks', () => {
  const { lines, pairs } = reviewDiff('@@ -1,4 +1,4 @@\n-set old name to red\n-two is here\n-extra\n+set new name to blue\n+three is here\n keep\n+tail')
  assert.deepEqual(lines.map(l => l.ranges?.map(([a, b]) => l.text.slice(a, b))), [
    undefined, ['old', 'red'], ['two'], undefined, ['new', 'blue'], ['three'], undefined, undefined,
  ])
  assert.deepEqual(pairs.map(([a, b]) => [a?.at, b?.at]), [[0, 0], [1, 4], [2, 5], [3, undefined], [6, 6], [undefined, 7]])
})

test('skips unrelated lines and includes an exact half match', () => {
  const { lines } = reviewDiff('@@ -1,2 +1,2 @@\n-  no apples here\n-same red\n+  no oranges there\n+same tan')
  assert.equal(lines[1].ranges, undefined)
  assert.deepEqual(lines[2].ranges, [[5, 8]])
})

test('marks separate folders and paths, detect edits and survive storage', () => {
  const key = markKey('dir', 'a/b'), hash = diffHash('+hello')
  const marks = savedMarks(JSON.stringify([...setMark(new Map(), key, hash)]))
  assert.equal(marks.get(key), diffHash('+hello'))
  assert.notEqual(marks.get(key), diffHash('+Hello'))
  assert.equal(marks.has(markKey('dir/a', 'b')), false)
  assert.equal(marks.has(markKey('other', 'a/b')), false)
  assert.equal(setMark(marks, key, undefined).size, 0)
  assert.equal(savedMarks('bad').size, 0)
})

test('keeps the 500 most recently read, including a reread', () => {
  let marks = new Map<string, string>()
  for (let i = 0; i < 500; i++) marks.set(String(i), 'hash')
  marks = setMark(setMark(marks, '0', 'new'), '500', 'hash')
  assert.equal(marks.size, 500)
  assert.equal(marks.get('0'), 'new')
  assert.equal(marks.has('1'), false)
})

test('next unread wraps, skips read files and stops when done', () => {
  assert.equal(nextUnread([false, true, true, false], 1), 3)
  assert.equal(nextUnread([false, true, true, true], 3), 0)
  assert.equal(nextUnread([true], 0), -1)
  assert.equal(nextUnread([], -1), -1)
})

test('queued notes restore in order and send one per line', () => {
  const notes = savedNotes(JSON.stringify(['first\npart two', 'last']))
  assert.equal(noteMessage(notes), 'first part two\nlast')
  assert.deepEqual(savedNotes('null'), [])
  assert.deepEqual(savedNotes('["ok",5]'), [])
})

test('a last line with no newline keeps its pair and its marked words', () => {
  const { pairs } = reviewDiff('@@ -1 +1 @@\n-const a = 1\n\\ No newline at end of file\n+const a = 2\n\\ No newline at end of file')
  assert.deepEqual(pairs.slice(1).map(p => p.map(l => l?.text)), [['const a = 1', 'const a = 2'], ['\\ No newline at end of file', '\\ No newline at end of file']])
  assert.deepEqual(pairs[1].map(l => l?.ranges), [[[10, 11]], [[10, 11]]])
})
