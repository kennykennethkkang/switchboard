import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ALL_SENT, OWN_SENT, SENT_KINDS, type SentRow } from '../../extension/src/hub/sent-kinds'
import { demoApply, demoHub, demoSent, demoSentAsk, demoSentText } from './hub-demo'
import { gapWords, headline, KIND_TO, KIND_WORDS, kindName, kindOn, kindRows, noSwitch, receivers, removedWords, SENT_SCOPE, sentAt, sentFrom, switchFor, TO_WORDS, todayWords, toName } from './sent'
import type { HubState } from './hub-types'

const NOW = new Date(2026, 11, 31, 9).getTime(), H = 3_600_000
const row = (at: number): SentRow => ({ id: String(at), at, kind: 'tidy', to: 'claude', length: 3 })
const hub = (sb: object = {}, rest: object = {}) => ({ controls: { switchboard: sb }, ...rest }) as unknown as HubState

test('today in one line, most first', () => {
  assert.equal(todayWords({ phone: 2, claude: 12 }), '12 texts today to Claude, 2 to your phone')
  assert.equal(todayWords({ notes: 1 }), '1 text today to GitHub')
  assert.equal(todayWords({ claude: 0 }), 'Nothing sent today')
  assert.equal(todayWords(), 'Nothing sent today')
})

test('words for every kind and receiver, plain ones', () => {
  const said = [SENT_SCOPE, ...Object.values(TO_WORDS), ...ALL_SENT.flatMap(k => [KIND_WORDS[k].name, KIND_WORDS[k].what])]
  assert.equal(new Set(ALL_SENT.map(kindName)).size, ALL_SENT.length)
  assert.ok(said.every(s => s && !/[\u2013\u2014]/.test(s)))
  assert.equal(kindName('later' as never), 'Something new')
  assert.ok(toName('later' as never))
})

test('a switch reads and sets the one the kind already has', () => {
  assert.ok(OWN_SENT.every(k => kindOn(k, hub()) && !kindOn(k, hub({ sentOff: k }))))
  assert.deepEqual([kindOn('learn', hub({ learn: false })), kindOn('push', hub({ phoneWhen: 'never' })), kindOn('push', hub())], [false, false, true])
  assert.deepEqual([kindOn('research', hub({}, { researchFolders: { names: [], auto: true } })), kindOn('sync', hub({}, { sync: { on: true, busy: false } })), kindOn('sync', hub())], [true, true, false])
  assert.deepEqual(switchFor('tidy', false), { type: 'hub-sent-switch', kind: 'tidy', on: false })
  assert.deepEqual(switchFor('learn', true), { type: 'hub-switchboard', key: 'learn', value: true })
  // What he starts himself has none, nor has the shared Plan.
  for (const k of ALL_SENT) assert.equal(switchFor(k, true) === undefined, kindOn(k, hub()) === undefined, k)
  assert.ok(ALL_SENT.filter(k => SENT_KINDS[k] === 'none').every(k => !switchFor(k, false)))
  const rows = kindRows(hub())
  assert.equal(rows.length, ALL_SENT.length)
  assert.ok(rows.findIndex(r => r.on === undefined) > rows.findLastIndex(r => r.on !== undefined))
})

test('the demo has a list, texts, a filter, and switches that turn', () => {
  const all = demoSent({}, NOW)
  assert.ok(all.rows.length > 8 && all.rows.every((r, i) => !i || r.at <= all.rows[i - 1].at))
  assert.match(todayWords(all.today), /today to Claude, .* to your phone/)
  assert.ok(all.rows.every(r => demoSentText(r.id, NOW)?.length === r.length))
  assert.ok(demoSent({ kind: 'push' }, NOW).rows.every(r => r.kind === 'push'))
  const h = hub()
  assert.equal(kindOn('tidy', demoApply(h, { type: 'hub-sent-switch', kind: 'tidy', on: false })), false)
})

test('every switch turns both ways in the demo', () => {
  let h = demoHub(NOW)
  for (const k of ALL_SENT) for (const on of [!kindOn(k, h), !!kindOn(k, h)]) {
    const c = switchFor(k, on)
    if (c) assert.equal(kindOn(k, h = demoApply(h, c)), on, k)
  }
})

test('a time today is the clock; before that the day comes first', () => {
  assert.equal(sentAt(NOW, NOW), '9:00 AM')
  assert.equal(sentAt(NOW - 10 * H, NOW), 'Yesterday, 11:00 PM')
  assert.equal(sentAt(NOW - 60 * H, NOW), 'Monday, Dec 28, 9:00 PM')
})

test('a list cleared today does not read as a day with nothing sent', () => {
  assert.deepEqual(headline({ today: {} }, NOW), { line: 'Nothing sent today', none: true })
  assert.deepEqual(headline({ today: {}, cleared: NOW - 10 * H }, NOW), { line: 'Nothing sent today', none: true })
  assert.deepEqual(headline({ today: {}, cleared: NOW - H }, NOW), { line: 'Nothing sent since you cleared the list at 8:00 AM', none: false })
  assert.deepEqual(headline({ today: { claude: 2 }, cleared: NOW - H }, NOW), { line: '2 texts today to Claude', none: false, note: 'You cleared the list at 8:00 AM, so the count starts there.' })
})

test('[removed] says whether the key left', () => {
  assert.match(removedWords('title'), /before the text left/)
  for (const k of ['todo', 'sync'] as const) assert.match(removedWords(k), /did leave/)
})

test('a day that is not whole says so', () => {
  assert.equal(gapWords(undefined, NOW), undefined)
  assert.equal(gapWords([], NOW), undefined)
  assert.match(gapWords(['2026-12-31'], NOW)!, /^More may have left today than you see here\./)
  assert.match(gapWords(['2026-12-31', '2026-12-28'], NOW)!, /today and Monday, Dec 28/)
})

test('a row names its chat, else its project', () => {
  const h = { chats: [{ sessionId: 'a', name: 'Cart button' }], archive: [{ sessionId: 'b', name: 'Footer' }] } as unknown as HubState
  const from = (r: object) => sentFrom({ ...row(NOW), ...r }, h)
  assert.deepEqual([from({ chat: 'a', project: 'Armasu' }), from({ chat: 'b' }), from({ chat: 'gone', project: 'Armasu' }), from({})], ['Cart button', 'Footer', 'Armasu', undefined])
})

test('a kind without a switch says why in a few words', () => {
  for (const k of ALL_SENT.filter(k => kindOn(k, hub()) === undefined)) assert.ok(noSwitch(k).split(' ').length <= 4, k)
  assert.deepEqual([noSwitch('jarvis'), noSwitch('todo'), noSwitch('call'), noSwitch('later' as never)], ['You start it', 'Switch: Plan', 'Switch: Phone mode', 'No switch here'])
})

test('receivers: everyone once, most today first, each with its kinds', () => {
  const page = demoSent({}, NOW), all = receivers(page.rows, page.today, hub())
  assert.deepEqual(all.map(r => r.to).sort(), Object.keys(TO_WORDS).sort())
  assert.ok(all.every((r, i) => !i || r.today <= all[i - 1].today))
  assert.equal(all[0].to, 'claude')
  assert.deepEqual([all[0].who, all.find(r => r.to === 'jev')!.via, all.find(r => r.to === 'phone')!.who], ['Claude', 'through OpenRouter', 'Your phone'])
  // Every kind has a place, also one that sent nothing yet, and the newest text leads.
  assert.deepEqual([...new Set(all.flatMap(r => r.kinds.map(k => k.kind)))].sort(), [...ALL_SENT].sort())
  assert.equal(all[0].kinds[0].rows[0].id, all[0].last!.id)
  assert.equal(all.reduce((n, r) => n + r.kinds.reduce((m, k) => m + k.rows.length, 0), 0), page.rows.length)
  // The demo sends nothing to anyone KIND_TO leaves out.
  assert.ok(page.rows.every(r => KIND_TO[r.kind].includes(r.to)))
})

test('receivers: a kind or receiver from a newer extension still shows', () => {
  const all = receivers([{ ...row(NOW), kind: 'later' as never, to: 'mars' as never }], { mars: 1 } as never, hub())
  assert.equal(all[0].today, 1)
  assert.deepEqual(all[0].kinds.map(k => [k.name, k.on, k.rows.length]), [['Something new', undefined, 1]])
})

test('the demo shows the other states by address', async () => {
  const ask = (demo: string) => demoSentAsk({}, `?demo=${demo}`, NOW, 0)
  assert.deepEqual(await ask('sent-none'), { rows: [], today: {} })
  assert.equal(await ask('sent-error'), 'The editor did not answer')
  const quiet = await ask('sent-quiet'), full = await ask('sent-full')
  assert.ok(typeof quiet === 'object' && quiet.rows.length && todayWords(quiet.today) === 'Nothing sent today')
  assert.deepEqual(typeof full === 'object' && full.gaps, ['2026-12-31'])
})
