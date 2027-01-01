import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'
import { idleMs, inQuiet, isAway, isWatched, placeFor, quietSpan, stampWatching } from '../src/hub/tell'

const at = (h: number) => new Date(2026, 11, 30, h, 30).getTime()
const base = { watching: false, away: false, phone: true, quiet: false }

test('one place per event', () => {
  const rows: [string, Partial<Parameters<typeof placeFor>[0]>, string, boolean][] = [
    ['at the computer, no page open', {}, 'desk', false],
    ['a page in front of him', { watching: true }, 'page', false],
    ['away with a phone', { away: true }, 'phone', true],
    ['away with a page left open', { away: true, watching: true }, 'phone', true],
    ['away without a phone', { away: true, watching: true, phone: false }, 'desk', false],
    ['away, phone set to never', { away: true, when: 'never' }, 'desk', false],
    ['phone set to always', { watching: true, when: 'always' }, 'page', true],
    ['nobody can tell', { away: undefined }, 'desk', true],
    ['nobody can tell, a page in front', { away: undefined, watching: true }, 'page', false],
    ['quiet hours', { quiet: true, away: true, when: 'always' }, 'list', false],
    ['quiet hours, urgent', { quiet: true, urgent: true, watching: true }, 'desk', false],
  ]
  for (const [name, s, place, push] of rows) { const to = placeFor({ ...base, ...s }); assert.deepEqual([to.place, to.push], [place, push], name) }
  assert.equal(placeFor({ ...base, quiet: true, urgent: true }).sound, false)
  assert.equal(placeFor(base).sound, true)
})

test('quiet hours run over midnight, and anything odd is no quiet hours', () => {
  assert.deepEqual([21, 22, 3, 6, 7, 12].map(h => inQuiet('22-7', at(h))), [false, true, true, true, false, false])
  assert.deepEqual([12, 13, 14].map(h => inQuiet('13-14', at(h))), [false, true, false])
  for (const bad of [undefined, null, '', '22', '7-7', '24-7', '-1-7', 5, '22-7x']) assert.equal(quietSpan(bad), undefined)
  assert.equal(inQuiet('99-1', at(3)), false)
})

test('away reads the idle time of a Mac and says nothing elsewhere', async () => {
  const out = (ms: number) => async () => `  | |   "HIDIdleTime" = ${ms * 1e6}\n`
  assert.equal(await isAway(out(179_000), 'darwin'), false)
  assert.equal(await isAway(out(180_000), 'darwin'), true)
  assert.equal(await isAway(async () => '', 'darwin'), undefined)
  assert.equal(await isAway(out(999_000), 'win32'), undefined)
  assert.equal(idleMs('"HIDIdleTime" = none'), undefined)
})

test('a page being watched is known to every window, and only its own window takes that back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tell-')), file = path.join(dir, 'watching')
  try {
    assert.equal(isWatched(Date.now(), file), false)
    stampWatching(true, file, 1)
    assert.equal(isWatched(Date.now(), file), true)
    assert.equal(isWatched(Date.now() + 21_000, file), false)
    stampWatching(false, file, 2)
    assert.equal(isWatched(Date.now(), file), true)
    stampWatching(false, file, 1)
    assert.equal(isWatched(Date.now(), file), false)
  } finally { fs.rmSync(dir, { recursive: true }) }
})
