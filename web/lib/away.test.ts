import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { HubState, News } from './hub-types'
import { addSpan, awayRead, awayView, clockOf, comeBack, gotIt, keepRows, noteDue, NONE, step, unsent, type Away, type Seen } from './away'
import { needNotices } from './notices'

const MIN = 60_000, now = 1_800_000_000_000, left = now - 130 * MIN
const news = (id: string, extra: Partial<News> = {}): News => ({ id, kind: 'done', title: id, text: 'Finished', at: now - 60 * MIN, ...extra })
const hub = (rows: News[], h: Record<string, unknown> = {}) => ({ chats: [], progress: [], archive: [], news: rows, ...h }) as unknown as HubState
const gone: Away = { spans: [[left, now]], kept: [] }
const ids = (a: Away, h: HubState) => awayView(a, h)?.lines.map(l => l.id) ?? []

test('he is back after 30 minutes without a press, never on a device with no note', () => {
  assert.deepEqual(comeBack(now - 30 * MIN, now), [now - 30 * MIN, now])
  assert.equal(comeBack(now - 30 * MIN + 1, now), undefined)
  assert.equal(comeBack(undefined, now), undefined)
  // A clock set back is no absence.
  assert.equal(comeBack(now + 90 * MIN, now), undefined)
})

test('a press is noted once a minute', () => {
  assert.equal(noteDue(undefined, now), true)
  assert.equal(noteDue(now - MIN, now), true)
  assert.equal(noteDue(now - MIN + 1, now), false)
  assert.equal(noteDue(now + 90 * MIN, now), true)
})

test('back on the first press or the page shown again', () => {
  const at = (m: number): Seen => ({ last: now - m * MIN, away: NONE }), back = (m: number): Seen => ({ last: now, away: { spans: [[now - m * MIN, now]], kept: [] } })
  for (const what of ['press', 'shown'] as const) {
    assert.deepEqual(step(at(30), what, now), back(30))
    assert.equal(step({ away: NONE }, 'shown', now).away, NONE)
  }
  assert.deepEqual(step(at(29), 'press', now), { last: now, away: NONE })
  // Looking is no press: the time still runs.
  const seen = at(29)
  assert.equal(step(seen, 'shown', now), seen)
  const busy: Seen = { last: now - 5000, away: NONE }
  assert.equal(step(busy, 'press', now), busy)
})

test('a hidden tab waits until it is shown, a closed page until it opens', () => {
  const hidden: Seen = { last: left, away: NONE }
  assert.equal(step(hidden, 'shown', now - 60 * MIN, true), hidden)
  assert.deepEqual(step(hidden, 'shown', now).away.spans, [[left, now]])
  const opened: Seen = { last: left, away: awayRead(JSON.stringify(hidden.away)) }
  assert.deepEqual(step(opened, 'shown', now).away.spans, [[left, now]])
})

test('once per return, and not again after Got it', () => {
  const h = hub([news('a')]), back = step({ last: left, away: NONE }, 'shown', now)
  for (const what of ['shown', 'press'] as const) assert.equal(step(back, what, now + 1000).away, back.away)
  assert.deepEqual(ids(back.away, h), ['a'])
  const done: Seen = { ...back, away: gotIt(keepRows(back.away, h)) }, read = hub([news('a', { read: true })])
  assert.deepEqual(done.away.kept, [])
  const again = step(done, 'shown', now + 20 * MIN)
  assert.equal(again, done)
  assert.equal(awayView(keepRows(again.away, read), read), undefined)
  // Gone once more with nothing new.
  const twice = step(done, 'shown', now + 60 * MIN)
  assert.equal(twice.away.spans.length, 2)
  assert.equal(awayView(twice.away, read), undefined)
})

test('a time on the clock, with its day when that is another one', () => {
  const at = (d: number, h: number, m: number) => new Date(2027, 0, d, h, m).getTime(), say = (t: number, n: number) => clockOf(t, n).replace(/\s/g, ' ')
  assert.equal(say(at(5, 19, 52), at(5, 21, 39)), '7:52 PM')
  assert.equal(say(at(4, 23, 40), at(5, 0, 20)), 'yesterday 11:40 PM')
  assert.equal(say(at(2, 23, 40), at(5, 0, 20)), 'Jan 2, 11:40 PM')
})

test('only unread events of the time he was gone', () => {
  const h = hub([news('in'), news('read', { read: true }), news('before', { at: left }), news('after', { at: now + 1 })])
  assert.deepEqual(ids(gone, h), ['in'])
})

test('no unread event, no card', () => {
  assert.equal(awayView(gone, hub([news('a', { read: true })])), undefined)
  assert.equal(awayView(gone, hub([])), undefined)
  assert.equal(awayView(gone, { ...hub([]), news: undefined }), undefined)
  assert.equal(awayView(NONE, hub([news('a')])), undefined)
})

test('what asks for him is no line, a chat that hit a limit is', () => {
  const rows = [news('ask', { kind: 'ask', chat: 'q' }), news('out', { kind: 'signin' }), news('day', { kind: 'day' }), news('cut', { kind: 'ask', chat: 'c', text: 'Usage limit reached' })]
  const [l, ...rest] = awayView(gone, hub(rows, { progress: [{ sessionId: 'q' }, { sessionId: 'c', limited: { at: 1, error: 'rate_limit' } }] }))!.lines
  assert.deepEqual([l.id, l.what, l.topic, l.text, rest.length], ['cut', 'stopped', 'stuck', 'Usage limit reached', 0])
})

test('a stopped chat gives the reason and the time the bell gives', () => {
  const rows = [news('chat:s', { kind: 'stuck', chat: 's', text: 'the tests gave no new output for 30 min' })]
  const h = hub(rows, { chats: [{ sessionId: 's', cwd: '/x/shop' }], stuck: [{ id: 's:agent', kind: 'agent', sessionId: 's', what: 'x', since: now - 124 * MIN }] })
  const [bell] = needNotices(h, now), [l] = awayView(gone, h, now)!.lines
  assert.deepEqual([l.text, l.when], [bell.text, bell.at])
  // Opening it marks the event read, which is newer than the time the bell shows.
  assert.equal(l.at, rows[0].at)
  assert.match(l.text, /^No progress for 2 h/)
  // It went on by itself: what the event said.
  assert.deepEqual(awayView(gone, hub(rows), now)!.lines.map(x => [x.text, x.when]), [['The tests gave no new output for 30 min', now - 60 * MIN]])
})

test('stopped first, then finished, then the rest, newest first in each', () => {
  const at = (m: number) => ({ at: now - m * MIN })
  const h = hub([news('merge', { kind: 'merge', ...at(5) }), news('a', at(50)), news('b', at(10)), news('run', { kind: 'loop', ...at(20) }), news('s', { kind: 'stuck', ...at(90) }), news('p', { kind: 'pause', ...at(70) }), news('r', { kind: 'research', ...at(3) })])
  assert.deepEqual(ids(gone, h), ['s', 'b', 'run', 'a', 'r', 'merge', 'p'])
})

test('a finished chat says what it did, else what the event said', () => {
  const rows = [news('chat:a', { chat: 'a' }), news('chat:b', { chat: 'b', text: 'finished, all 3 tasks done' }), news('chat:c', { chat: 'c' })]
  const v = awayView(gone, hub(rows, { progress: [{ sessionId: 'a', report: { done: ['The form keeps its text', 'More'], left: [] } }], archive: [{ sessionId: 'c', cwd: '/x/shop', report: { done: ['New footer'], left: [] } }] }))!
  assert.deepEqual(v.lines.map(l => l.text), ['The form keeps its text', 'Finished, all 3 tasks done', 'New footer'])
})

test('a finished line is plain text', () => {
  const v = awayView(gone, hub([news('chat:a', { chat: 'a' })], { progress: [{ sessionId: 'a', report: { done: ['Login now lands on `auth.ts`, see [notes](https://x.y) **now** [2]'], left: [] } }] }))!
  assert.equal(v.lines[0].text, 'Login now lands on auth.ts, see notes now [2]')
})

test('after Got it the rows stay away until the hub has read them, newer ones too', () => {
  const first = news('chat:a'), sent = { at: now, rows: [first] }, h = hub([first])
  assert.equal(awayView(gone, unsent(h, sent, now + 1000)), undefined)
  assert.deepEqual(keepRows(gotIt(gone), unsent(h, sent, now + 1000)).kept, [])
  // The chat told more before the press landed: that is for the bell.
  const newer = hub([news('chat:a', { at: now + MIN })])
  assert.equal(awayView(keepRows(gotIt(gone), unsent(newer, sent, now + 1000)), newer), undefined)
  // No answer from the hub: the card comes back.
  assert.deepEqual(ids(gone, unsent(h, sent, now + 11_000)), ['chat:a'])
  assert.equal(unsent(h, undefined, now), h)
})

test('files only for a chat in its own worktree', () => {
  const tree = '/x/shop/.claude/worktrees/form'
  const ship = [{ id: '/x/shop', files: 40, trees: [{ id: tree, files: 1 }, { id: tree + '-two', files: 12 }, { id: tree + '-none', files: 0 }] }]
  const v = awayView(gone, hub([news('a', { cwd: tree + '/web' }), news('b', { cwd: tree + '-two' }), news('c', { cwd: '/x/shop' }), news('d', { cwd: tree + '-none' })], { ship }))!
  assert.deepEqual(v.lines.map(l => l.fact), ['1 file', '12 files', undefined, undefined])
})

test('a run that ended says what it kept and its part of the limit', () => {
  const end = { id: 'e', sessionId: 'n', kind: 'autopilot', startedAt: left, endedAt: now - 60 * MIN - 5000, limitPct: 34, reason: 'time is up', items: [{ text: 'x', kept: true }, { text: 'y', kept: false }], you: [] }
  const run = news('chat:n', { kind: 'loop', chat: 'n', text: 'Autopilot finished' })
  const [l] = awayView(gone, hub([run], { loopEnds: [{ ...end, id: 'old', endedAt: left - MIN, items: [] }, end] }))!.lines
  assert.deepEqual([l.text, l.fact], ['Autopilot finished, its time is up. 1 kept, 1 taken back', '34% of the 5 hour limit'])
  assert.equal(awayView(gone, hub([run]))!.lines[0].text, 'Autopilot finished')
})

test('a chat told something new since he came back keeps its line until it is read', () => {
  const first = news('chat:a', { text: 'Did the form' }), kept = keepRows(gone, hub([first]))
  assert.deepEqual(kept.kept, [first])
  const later = news('chat:a', { kind: 'ask', text: 'Blue?', at: now + 5 * MIN })
  assert.deepEqual(awayView(kept, hub([later]))!.lines.map(l => l.text), ['Did the form'])
  assert.equal(keepRows(kept, hub([later])), kept)
  assert.equal(awayView(kept, hub([{ ...later, read: true }])), undefined)
  // Cleared in the bell.
  assert.equal(awayView(kept, hub([])), undefined)
})

test('Got it covers the lines shown and nothing newer', () => {
  const kept = keepRows(gone, hub([news('chat:a'), news('b', { at: now - 9 * MIN })]))
  const v = awayView(kept, hub([news('chat:a', { at: now + MIN }), news('b', { at: now - 9 * MIN }), news('c', { at: now + 2 * MIN })]))!
  assert.deepEqual([v.ids, v.upTo], [['b'], now - 9 * MIN])
})

test('a second absence adds to an open card and counts only the time he was gone', () => {
  const back = now + 200 * MIN, two = addSpan(gone, [back - 40 * MIN, back])
  const h = hub([news('a'), news('here', { at: now + 30 * MIN }), news('b', { at: back - 10 * MIN })])
  assert.deepEqual(ids(two, h), ['b', 'a'])
  const v = awayView(two, h)!
  assert.deepEqual([v.gone, v.from], [170 * MIN, left])
  // The first card was settled: only the new absence counts.
  const fresh = awayView(two, hub([news('a', { read: true }), news('b', { at: back - 10 * MIN })]))!
  assert.deepEqual([fresh.gone, fresh.from], [40 * MIN, back - 40 * MIN])
  // Nothing happened the second time: the title stays.
  assert.equal(awayView(two, hub([news('a')]))!.gone, 130 * MIN)
})

test('spans older than the news go', () => {
  const day = 24 * 60 * MIN
  assert.deepEqual(addSpan({ spans: [[now - 20 * day, now - 15 * day], [left, left + 40 * MIN]], kept: [] }, [now - 30 * MIN, now]).spans, [[left, left + 40 * MIN], [now - 30 * MIN, now]])
})

test('a bad store reads as never away', () => {
  for (const bad of [null, 'x', '[]', '{}', '{"spans":[[1]],"kept":[]}', '{"spans":[["a",2]],"kept":[]}', '{"spans":[],"kept":[{"id":1}]}']) assert.deepEqual(awayRead(bad), NONE)
  const a = keepRows(gone, hub([news('a')]))
  assert.deepEqual(awayRead(JSON.stringify(a)), a)
})
