import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changeMarks, changeStarts, chatsFor, codeRoots, diffRows, hitRange, inView, keptTabs, lineNow, parseFind, rowOffsets } from './files-page'
import type { ChatRow, ShipRepo } from './hub-types'

test('diffRows marks added lines and puts removed ones back', () => {
  const rows = diffRows(['a', 'B', 'c', 'd'], 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,3 +1,4 @@\n a\n-b\n+B\n c\n+d')
  assert.deepEqual(rows.map(r => [r.n, r.text, r.kind]), [[1, 'a', undefined], [undefined, 'b', 'r'], [2, 'B', 'a'], [3, 'c', undefined], [4, 'd', 'a']])
  assert.deepEqual(changeStarts(rows), [1, 4])
})

test('a removal at the end and an empty hunk side', () => {
  assert.deepEqual(diffRows(['a'], '@@ -1,2 +1 @@\n a\n-z').map(r => r.kind), [undefined, 'r'])
  assert.deepEqual(diffRows(['a', 'b'], '@@ -2 +1,0 @@\n-z').map(r => r.text), ['a', 'z', 'b'])
})

test('only the rows in view', () => {
  const at = rowOffsets(Array.from({ length: 20000 }, () => ({ text: 'x'.repeat(30) })), 20)
  assert.deepEqual(inView(at, 200000, 600), [9980, 10051])
  assert.equal(rowOffsets([{ text: 'x'.repeat(30) }, { text: '' }], 20, 10)[2], 80)
})

test('roots and the chats of one', () => {
  const ship = [{ id: '/r', name: 'r', trees: [{ id: '/r/.claude/worktrees/t', name: 't', branch: 'b' }] }] as unknown as ShipRepo[]
  const roots = codeRoots([{ name: 'r', path: '/r', kind: 'repo', isOpen: true }], ship)
  assert.deepEqual(roots.map(r => r.key), ['r', 'r/t'])
  const chat = (sessionId: string, cwd: string, updatedAt: number) => ({ sessionId, cwd, updatedAt, live: true, takes: true }) as ChatRow
  const chats = [chat('old', '/r', 1), chat('new', '/r/web', 2), chat('tree', '/r/.claude/worktrees/t', 3), chat('other', '/rr', 4)]
  assert.deepEqual(chatsFor(chats, roots, '/r').map(c => c.sessionId), ['new', 'old'])
  assert.deepEqual(chatsFor(chats, roots, '/r/.claude/worktrees/t').map(c => c.sessionId), ['tree'])
})

test('hitRange', () => {
  assert.deepEqual(hitRange({ path: 'a', line: 1, col: 5, from: 0, text: 'let a.b = 1' }, 'a.b', {}), [4, 7])
  assert.equal(hitRange({ path: 'a', line: 1, col: 1, from: 0, text: 'x' }, '(', { regex: true }), undefined)
})

test('a new file diff has no hunk header: every line is added', () => {
  assert.deepEqual(diffRows(['# T', '', '++ x'], '+# T\n+\n+++ x').map(r => r.kind), ['a', 'a', 'a'])
})

test('a hunk that no longer matches the file is left out', () => {
  const diff = '@@ -1,2 +1,2 @@\n-a\n+A\n b\n@@ -4,2 +4,2 @@\n-d\n+D\n e'
  assert.deepEqual(diffRows(['A', 'b', 'c', 'changed since', 'e'], diff).map(r => r.kind), ['r', 'a', undefined, undefined, undefined, undefined])
  // cut short: what is left of the hunk still matches
  assert.deepEqual(diffRows(['A', 'b'], '@@ -1,9 +1,9 @@\n-a\n+A').map(r => r.kind), ['r', 'a', undefined])
})

test('parseFind', () => {
  assert.deepEqual(parseFind('rece:24'), { name: 'rece', line: 24 })
  assert.deepEqual(parseFind(':7'), { name: '', line: 7 })
  assert.deepEqual(parseFind('rece:'), { name: 'rece', line: undefined })
  assert.deepEqual(parseFind('rece'), { name: 'rece' })
})

test('change marks stay few on a long file', () => {
  const rows = Array.from({ length: 20000 }, (_, i) => ({ text: '', kind: i % 2 ? ('a' as const) : ('r' as const) }))
  const marks = changeMarks(rows, rowOffsets(rows, 24), 600)
  assert.ok(marks.length <= 2)
  const one = changeMarks([{ text: '' }, { text: '', kind: 'a' }, { text: '' }, { text: '' }], [0, 24, 48, 72, 96], 600)
  assert.deepEqual(one, [{ kind: 'a', y: 150, h: 150, row: 1 }])
})

test('lineNow follows a line past lines added or taken above it', () => {
  const old = ['a', 'b', 'c', 'd']
  assert.deepEqual([1, 3, 4].map(n => lineNow(old, ['a', 'x', 'y', 'b', 'c', 'd'], n)), [1, 5, 6])
  assert.deepEqual([1, 4].map(n => lineNow(old, ['a', 'd'], n)), [1, 2])
  assert.equal(lineNow(old, ['a', 'b', 'c', 'd', 'e'], 4), 4)
  assert.equal(lineNow(old, old, 3), 3)
  assert.equal(lineNow(old, ['z'], 4), 1)
  // Added at the top and at the end in one go.
  assert.equal(lineNow(old, ['x', 'y', 'a', 'b', 'c', 'd', 'e'], 3), 5)
  // The line itself changed, or one beside it, with lines added above: its neighbours say where it went.
  const long = Array.from({ length: 100 }, (_, i) => `l${i + 1}`), top = Array.from({ length: 30 }, (_, i) => `import ${i}`)
  const edited = (n: number, l = long) => l.map((s, i) => (i === n - 1 ? `${s} edited` : s))
  assert.deepEqual([50, 51, 90].map(n => lineNow(long, [...top, ...edited(n)], 50)), [80, 80, 80])
  assert.equal(lineNow(long, edited(50), 50), 50)
  assert.equal(lineNow(long, edited(90).slice(10), 50), 40)
  assert.equal(lineNow(long, long.filter((_, i) => i !== 49), 50), 50)
  // Blocks that look alike.
  const list = Array.from({ length: 40 }, (_, i) => ['  {', '    a: 1,', '    b: 2,', `    id: ${i}`, '  },']).flat()
  assert.equal(lineNow(list, [...top, ...list, 'end'], 97), 127)
  assert.equal(lineNow(list, [...top, ...edited(98, list)], 97), 127)
  // Same text over and over: the end wins only past what the start already took.
  assert.equal(lineNow(['', '', ''], ['', '', '', ''], 2), 2)
})

test('open files come back for their own project only', () => {
  const kept = (o: object) => JSON.stringify({ root: '/a', tabs: ['x.ts', 'y.ts'], path: 'y.ts', ...o })
  assert.deepEqual(keptTabs(kept({}), '/a'), { tabs: ['x.ts', 'y.ts'], path: 'y.ts' })
  assert.deepEqual(keptTabs(kept({ path: undefined }), '/a'), { tabs: ['x.ts', 'y.ts'] })
  assert.equal(keptTabs(kept({}), '/b'), undefined)
  for (const bad of [null, '', '{', 'null', '{"root":"/a"}']) assert.equal(keptTabs(bad, '/a'), undefined)
})
