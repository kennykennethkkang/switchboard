import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clock, fieldOf, fromField, QUEUE, quickTimes, readWhen, startOf, whenOf, whenWords, type When } from './plan-when'

// Tuesday, 2:30 in the afternoon, local time.
const now = new Date(2026, 11, 29, 14, 30).getTime()
const d = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime()
const names = (id: string) => ({ a: 'Fix the login' } as Record<string, string>)[id]

test('an item reads as the pick that made it, and back', () => {
  const picks: When[] = [QUEUE, { kind: 'time', at: d(30, 9) }, { kind: 'after', id: 'a' }, { kind: 'parked' }, { kind: 'parked', at: d(29, 18) }]
  for (const w of picks) { const { notBefore, ...when } = startOf(w) ?? {}; assert.deepEqual(whenOf({ ...(notBefore ? { notBefore } : {}), ...(Object.keys(when).length ? { when } : {}) }, now), w) }
  assert.equal(startOf({ kind: 'next' }), null)
})

test('a time that passed is the plain queue, for a start and for a joining time', () => {
  assert.deepEqual(whenOf({ notBefore: now - 1 }, now), QUEUE)
  assert.deepEqual(whenOf({ notBefore: now - 1, when: { parked: true } }, now), QUEUE)
  assert.deepEqual(whenOf({ notBefore: 0 }, now), QUEUE)
})

test('words', () => {
  const say = (w: When) => whenWords(w, now, names)
  assert.equal(say({ kind: 'time', at: d(29, 20) }), 'starts at 8:00 PM')
  assert.equal(say({ kind: 'time', at: d(30, 9) }), 'starts tomorrow at 9:00 AM')
  assert.equal(say({ kind: 'time', at: d(31, 9) }), 'starts Thu at 9:00 AM')
  assert.equal(say({ kind: 'after', id: 'a' }), 'after Fix the login')
  assert.equal(say({ kind: 'after', id: 'gone' }), 'after another item')
  assert.equal(say({ kind: 'parked' }), 'not queued yet')
  assert.equal(say({ kind: 'parked', at: d(29, 18) }), 'joins the queue at 6:00 PM')
  assert.equal(clock(new Date(2027, 0, 8, 9).getTime(), now), 'Jan 8, 2027 at 9:00 AM')
})

test('quick times drop tonight once it is over', () => {
  assert.deepEqual(quickTimes(now).map(q => q.label), ['In 1 hour', 'Tonight 8 PM', 'Tomorrow 9 AM'])
  assert.deepEqual(quickTimes(d(29, 21)).map(q => q.label), ['In 1 hour', 'Tomorrow 9 AM'])
})

test('the date field round trips to the minute', () => {
  assert.equal(fromField(fieldOf(d(30, 9, 5))), d(30, 9, 5))
  assert.equal(fromField(''), undefined)
  assert.equal(fromField('2026-13-40T99'), undefined)
})

// sure: the time stands on its own, so the box takes it out of the text. Else it is only offered.
const reads: Array<[string, When, string, boolean]> = [
  ['Fix the login, tomorrow at 9', { kind: 'time', at: d(30, 9) }, 'Fix the login', true],
  ['Fix the login, tonight.', { kind: 'time', at: d(29, 20) }, 'Fix the login', true],
  ['Fix the login, next', { kind: 'next' }, 'Fix the login', true],
  ['Fix the login, not yet', { kind: 'parked' }, 'Fix the login', true],
  ['Next: fix the login', { kind: 'next' }, 'fix the login', true],
  ['Tomorrow: fix\nthe login', { kind: 'time', at: d(30, 9) }, 'fix\nthe login', true],
  ['Tonight, fix the login', { kind: 'time', at: d(29, 20) }, 'fix the login', true],
  ['Fix the login\ntomorrow at 9', { kind: 'time', at: d(30, 9) }, 'Fix the login', true],
  ['Fix the login\n\n- one\n- two\n\nin 2 hours', { kind: 'time', at: now + 7_200_000 }, 'Fix the login\n\n- one\n- two', true],
  ['Tomorrow at 9\nFix the login', { kind: 'time', at: d(30, 9) }, 'Fix the login', true],
  ['Fix the login tomorrow at 9', { kind: 'time', at: d(30, 9) }, 'Fix the login', false],
  ['Fix the login tomorrow', { kind: 'time', at: d(30, 9) }, 'Fix the login', false],
  ['Fix the login tonight at 10', { kind: 'time', at: d(29, 22) }, 'Fix the login', false],
  ['Fix the login in an hour.', { kind: 'time', at: now + 3_600_000 }, 'Fix the login', false],
  ['Fix the login at 5', { kind: 'time', at: d(29, 17) }, 'Fix the login', false],
  ['Fix the login at 9 am', { kind: 'time', at: d(30, 9) }, 'Fix the login', false],
  ['Fix the login on Friday at 4:15 pm', { kind: 'time', at: new Date(2027, 0, 1, 16, 15).getTime() }, 'Fix the login', false],
  // Ordinary words that end like a time.
  ['Move the team call to Friday', { kind: 'time', at: new Date(2027, 0, 1, 9).getTime() }, 'Move the team call to', false],
  ['Prepare the slides by Friday', { kind: 'time', at: new Date(2027, 0, 1, 9).getTime() }, 'Prepare the slides by', false],
  ['Make the week start on Monday', { kind: 'time', at: new Date(2027, 0, 4, 9).getTime() }, 'Make the week start', false],
  ['Cap concurrent runs at 4', { kind: 'time', at: d(29, 16) }, 'Cap concurrent runs', false],
  ['Make the test suite finish in 2 minutes', { kind: 'time', at: now + 120_000 }, 'Make the test suite finish', false],
  // A list of days is no start, and half a time is never cut.
  ['Compare the traffic of Monday, Friday', { kind: 'time', at: new Date(2027, 0, 1, 9).getTime() }, 'Compare the traffic of Monday', false],
  ['Fix the login tomorrow\nat 9', { kind: 'time', at: d(30, 9) }, 'Fix the login', false],
  ['Keep the list\nas it is on Friday', { kind: 'time', at: new Date(2027, 0, 1, 9).getTime() }, 'Keep the list\nas it is', false],
]
for (const [text, when, left, sure] of reads) test(`${sure ? 'takes' : 'offers'} "${text.replace(/\n+/g, ' / ')}"`, () => {
  const r = readWhen(text, now)
  assert.deepEqual(r && { when: r.when, text: r.text, sure: r.sure }, { when, text: left, sure })
})

for (const text of ['Show what comes next', 'Say why the login is not yet done', 'Look at 3 files', 'Ship version 9', 'next', 'tomorrow', 'Make it work at 25', 'Fix the header today', 'Fix it: the page is slow', 'Say good morning today at 9', 'Say what comes\nnext up', 'Friday, Monday and Sunday were slow'])
  test(`leaves "${text}" alone`, () => assert.equal(readWhen(text, now), undefined))
