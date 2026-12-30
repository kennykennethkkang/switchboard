import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { tryLock } from '../src/fs-utils'
import { claimReopen, cutOff, readOpen, waitingFolders } from '../src/hub/cut-off'
import { HubService } from '../src/hub/hub-service'

const MIN = 60_000, DAY = 24 * 60 * MIN
const chats = [{ sessionId: 'a', cwd: '/r/a', busy: true as const }, { sessionId: 'b', cwd: '/r/b' }]
const boxed = (fn: (dir: string) => void) => () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cut-off-')); try { fn(dir) } finally { fs.rmSync(dir, { recursive: true, force: true }) } }
const opened = (dir: string) => { const h = new HubService(); h.keepRetries(path.join(dir, 'retries-w1.json')); return h }

test('cutOff: a crash and a restart bring chats back, a window closed by hand does not', () => {
  const now = 100 * DAY, boot = now - 5 * MIN
  assert.deepEqual(cutOff(undefined, now, boot), [])
  assert.deepEqual(cutOff({ at: boot - 6 * 60 * MIN, chats }, now, boot), chats, 'power lost')
  assert.deepEqual(cutOff({ at: now - MIN, chats }, now, now - DAY), chats, 'VS Code crashed, no restart')
  assert.deepEqual(cutOff({ at: boot - 2 * MIN, chats, clean: true }, now, boot), chats, 'restarted from the menu')
  assert.deepEqual(cutOff({ at: boot - 60 * MIN, chats, clean: true }, now, boot), [], 'closed long before the restart')
  assert.deepEqual(cutOff({ at: now - MIN, chats, clean: true }, now, now - DAY), [], 'closed by hand')
  assert.deepEqual(cutOff({ at: now - 8 * DAY, chats }, now, boot), [], 'too old')
})

test('after a crash each open chat comes back once, one a tick, and none while held', boxed(dir => {
  const before = opened(dir)
  before.noteOpen(chats)
  const h = opened(dir), later = Date.now() + 2 * MIN
  assert.deepEqual(h.goneDue(() => false), [], 'the live list gets a minute to load')
  assert.ok(h.retrying(), 'autopilot waits')
  assert.ok(h.reopening(later))
  assert.deepEqual(h.goneDue(() => false, later, true), [])
  assert.deepEqual(h.goneDue(() => false, later), [{ sessionId: 'a', cwd: '/r/a', restarted: 'busy' }])
  // A second crash in the middle: the one back already and the one still waiting both return.
  h.noteOpen([chats[0]], Date.now() + 5)
  const again = opened(dir)
  assert.deepEqual([later, later, later + 11 * MIN].flatMap(t => again.goneDue(() => false, t)).map(r => [r.sessionId, r.restarted]), [['b', 'idle'], ['a', 'busy']])
  assert.ok(again.retrying(), 'until both show')
  assert.deepEqual(again.goneDue(() => true, later + 12 * MIN), [])
  assert.equal(again.retrying(), false)
}))

test('a reload keeps live chats as they are: no second process, no prompt', boxed(dir => {
  opened(dir).noteOpen(chats)
  const h = opened(dir), later = Date.now() + 2 * MIN
  assert.deepEqual(h.take('a', later), [], 'it polls, so it runs')
  assert.deepEqual(h.goneDue(() => true, later), [])
  assert.equal(h.retrying(), false)
}))

test('a window closed by itself brings nothing back; noteOpen clears a chat that ended', boxed(dir => {
  const h = opened(dir)
  h.noteOpen(chats)
  h.noteOpen([chats[1]])
  assert.deepEqual(readOpen(path.join(dir, 'open-w1.json'))?.chats, [chats[1]])
  h.closeOpen()
  assert.equal(opened(dir).retrying(), false)
}))

test('waitingFolders: every window, until the chat is back', boxed(dir => {
  opened(dir).noteOpen(chats)
  fs.writeFileSync(path.join(dir, 'retries-w2.json'), JSON.stringify({ c: { due: 1, at: Date.now(), cwd: '/r/c', restarted: 'idle' }, d: { due: 1, cwd: '/r/d' }, e: { due: 1, at: Date.now() - 8 * DAY, cwd: '/r/e', restarted: 'idle' } }))
  fs.writeFileSync(path.join(dir, 'open-w3.json'), '{ broken')
  assert.deepEqual(opened(dir).waitingFolders().sort(), ['/r/a', '/r/a', '/r/b', '/r/b', '/r/c'])
}))

test('two windows that both had a chat open bring it back once', boxed(dir => {
  const win = (n: string) => { const h = new HubService(); h.keepRetries(path.join(dir, `retries-${n}.json`)); return h }
  for (const n of ['w1', 'w2']) win(n).noteOpen(chats)
  const [one, two] = [win('w1'), win('w2')], later = Date.now() + 2 * MIN
  assert.deepEqual([one, two, one, two].flatMap(h => h.goneDue(() => false, later).map(r => r.sessionId)), ['a', 'b'])
  for (const h of [one, two]) { h.goneDue(() => true, later); assert.equal(h.retrying(), false) }
}))

test('a chat that does not show after its resume is tried three times in all, across a second crash too', boxed(dir => {
  opened(dir).noteOpen([chats[0]])
  let at = Date.now()
  for (const more of [true, true, false]) {
    const h = opened(dir)
    at += 11 * MIN
    assert.deepEqual(h.goneDue(() => false, at).map(r => r.sessionId), ['a'])
    assert.equal(h.retrying(), more)
    assert.deepEqual(h.goneDue(() => false, at + MIN), [], 'not at once')
    if (more) assert.ok(h.waitingFolders().includes('/r/a'))
    fs.rmSync(path.join(dir, 'open-w1.json'), { force: true })
  }
}))

test('a chat found running, then closed, does not come back from a second window', boxed(dir => {
  const win = (n: string) => { const h = new HubService(); h.keepRetries(path.join(dir, `retries-${n}.json`)); return h }
  for (const n of ['w1', 'w2']) win(n).noteOpen([chats[0]])
  const later = Date.now() + 2 * MIN
  assert.deepEqual(win('w1').goneDue(() => true, later), [])
  const two = win('w2')
  assert.deepEqual(two.goneDue(() => false, later), [])
  assert.equal(two.retrying(), false)
}))

test('a mark stands when the Mac stalls between two looks at the clock', t => boxed(dir => {
  const real = Date.now, at = real() - 100
  assert.equal(claimReopen(dir, 'a', at), true)
  let looks = 0
  t.mock.method(Date, 'now', () => real() + 1000 * looks++)
  assert.equal(claimReopen(dir, 'a', at), false)
})())

test('an old mark that cannot be replaced is no other window\'s claim', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, boxed(dir => {
  const at = Date.now(), marks = path.join(dir, 'reopened'), mark = path.join(marks, 'a')
  fs.mkdirSync(marks); fs.writeFileSync(mark, 'x'); fs.utimesSync(mark, 1, 1); fs.chmodSync(marks, 0o555)
  try { assert.equal(claimReopen(dir, 'a', at), undefined) } finally { fs.chmodSync(marks, 0o755) }
  assert.equal(claimReopen(dir, 'a', at), true)
  assert.equal(claimReopen(dir, 'a', at), false)
}))

test('a taker that stalls leaves the lock with the one that came meanwhile', t => boxed(dir => {
  const lock = path.join(dir, 'l'), move = fs.renameSync
  fs.writeFileSync(lock, 'dead'); fs.utimesSync(lock, 1, 1)
  let first = true
  t.mock.method(fs, 'renameSync', (a: string, b: string) => { if (first) { first = false; fs.rmSync(lock); fs.writeFileSync(lock, 'other') } move(a, b) })
  assert.equal(tryLock(lock, 60_000), undefined)
  assert.equal(first, false)
  assert.equal(fs.readFileSync(lock, 'utf8'), 'other')
})())

test('a disk that fills halfway leaves no mark', t => boxed(dir => {
  const write = fs.writeFileSync
  const m = t.mock.method(fs, 'writeFileSync', (f: string) => { write(f, ''); throw Object.assign(new Error('full'), { code: 'ENOSPC' }) })
  assert.equal(claimReopen(dir, 'a', Date.now() - 1000), undefined)
  m.mock.restore()
  assert.equal(claimReopen(dir, 'a', Date.now() - 1000), true)
})())

test('a chat waits when its mark cannot be written', boxed(dir => {
  opened(dir).noteOpen([chats[0]])
  const h = opened(dir), later = Date.now() + 2 * MIN
  fs.writeFileSync(path.join(dir, 'reopened'), '')
  assert.deepEqual(h.goneDue(() => false, later), [])
  fs.rmSync(path.join(dir, 'reopened'))
  assert.deepEqual(h.goneDue(() => false, later).map(r => r.sessionId), ['a'])
}))

test('a chat waits a week for its window, then its row leaves the file', boxed(dir => {
  const file = path.join(dir, 'retries-w1.json'), row = (days: number) => ({ due: Date.now() - days * DAY, at: Date.now() - days * DAY, cwd: '/r/a', restarted: 'idle' })
  fs.writeFileSync(file, JSON.stringify({ a: row(3), b: row(8) }))
  assert.deepEqual(opened(dir).goneDue(() => false).map(r => r.sessionId), ['a'])
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8'))), ['a'])
}))

test('a Codex chat whose terminal outlived the crash is running, not gone', boxed(dir => {
  opened(dir).noteOpen([{ ...chats[1], ai: 'codex' }])
  const h = opened(dir), asked: unknown[] = []
  assert.deepEqual(h.goneDue((_id, restarted) => { asked.push(restarted); return restarted }, Date.now() + 2 * MIN), [])
  assert.ok(asked.includes(true))
  assert.equal(h.retrying(), false)
}))

test('the second try works on the real clock, however slow the mark was to write', boxed(dir => {
  for (let i = 0; i < 40; i++) {
    const id = `c${i}`, file = path.join(dir, 'retries-w1.json')
    fs.writeFileSync(file, JSON.stringify({ [id]: { due: 1, at: Date.now() - DAY, cwd: '/r/a', restarted: 'busy' } }))
    const h = opened(dir)
    assert.equal(h.goneDue(() => false).length, 1)
    const row = JSON.parse(fs.readFileSync(file, 'utf8'))[id]
    assert.ok(row.at > fs.statSync(path.join(dir, 'reopened', id)).mtimeMs)
    assert.equal(h.goneDue(() => false, row.due).length, 1)
  }
}))

test('a clock coarser than the file times, as on Windows, still gives the second try', t => boxed(dir => {
  const real = Date.now
  t.mock.method(Date, 'now', () => Math.floor(real() / 16) * 16)
  for (let i = 0; i < 10; i++) {
    const id = `c${i}`, file = path.join(dir, 'retries-w1.json')
    fs.writeFileSync(file, JSON.stringify({ [id]: { due: 1, at: Date.now() - DAY, cwd: '/r/a', restarted: 'busy' } }))
    const h = opened(dir)
    assert.equal(h.goneDue(() => false).length, 1)
    assert.equal(h.goneDue(() => false, JSON.parse(fs.readFileSync(file, 'utf8'))[id].due).length, 1)
  }
})())

test('a chat resumed by hand and closed does not come back from a second window', boxed(dir => {
  const win = (n: string) => { const h = new HubService(); h.keepRetries(path.join(dir, `retries-${n}.json`)); return h }
  for (const n of ['w1', 'w2']) win(n).noteOpen([chats[0]])
  win('w1').hook({ session_id: 'a', cwd: '/r/a', hook_event_name: 'SessionStart' })
  assert.deepEqual(win('w2').goneDue(() => false, Date.now() + 2 * MIN), [])
}))
