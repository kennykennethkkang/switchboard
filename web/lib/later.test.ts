import { test } from 'node:test'
import assert from 'node:assert/strict'
import { needKeys } from '../../extension/src/hub/later'
import { sendBackChoice, sendBackText } from './approve'
import type { HubState, News } from './hub-types'
import { demoApply, demoCleared, demoHub } from './hub-demo'
import { laterTimes } from './later-times'
import { canUndoDid, didRead, laterNotices, listCount, needCount, needNotices, pageNotes, viewNotices } from './notices'
import { hubCounts } from './now'
import { saidFor } from './said'

const now = new Date(2026, 11, 30, 15, 20).getTime(), MIN = 60_000
const chat = (sessionId: string, name: string) => ({ pid: 1, sessionId, name, cwd: '/x/shop', link: '', live: true, why: [] })
const prog = (sessionId: string, state: string, extra = {}) => ({ sessionId, cwd: '/x/shop', state, at: now - 5 * MIN, roles: [], tasks: [], ...extra })
const base = (h: Record<string, unknown> = {}) => ({
  chats: [chat('q', 'Colors'), chat('d', 'Banner')], archive: [], signIns: { chrome: [], projects: {} }, aws: [{ name: 'shop', status: 'expired' }],
  progress: [prog('q', 'needs-you', { question: 'Blue or green?' }), prog('d', 'done')],
  news: [{ id: 'aws:shop', kind: 'signin', aws: 'shop', title: 'AWS', text: 'Signed out', at: now - MIN }, { id: 'chat:q', kind: 'ask', chat: 'q', title: 'Colors', text: 'Blue or green?', at: now - 5 * MIN }] as News[],
  loopEnds: [{ id: 'l1', sessionId: 'd', name: 'Banner', cwd: '/x/shop', kind: 'autopilot', endedAt: now, items: [], you: ['Look'] }], learnReady: [{ id: 'r', target: 'rules', before: 0.5, after: 0.9, diff: '' }], ...h,
}) as unknown as HubState
const off = (h: HubState, ...ids: string[]) => ({ ...h, later: ids.map(id => ({ id, until: now + 60 * MIN, at: now, of: needKeys(h).get(id)! })) })

test('the times to put a row off to, in his own clock', () => {
  const words = (h: number, m = 0) => { const at = new Date(2026, 11, 30, h, m).getTime(); return laterTimes(at).map(t => [t.word, new Date(t.until).toString().slice(4, 21)]) }
  assert.deepEqual(words(15, 20), [['In 1 hour', 'Dec 30 2026 16:20'], ['Tonight', 'Dec 30 2026 20:00'], ['Tomorrow morning', 'Dec 31 2026 08:00']])
  assert.deepEqual(words(19, 0)[1], ['Tonight', 'Dec 30 2026 20:00'])
  assert.deepEqual(words(19, 1)[1], ['Tomorrow evening', 'Dec 31 2026 20:00'])
  assert.deepEqual(words(23, 30)[2], ['Tomorrow morning', 'Dec 31 2026 08:00'])
  assert.deepEqual(words(0, 30), [['In 1 hour', 'Dec 30 2026 01:30'], ['This morning', 'Dec 30 2026 08:00'], ['This evening', 'Dec 30 2026 20:00']])
  assert.equal(words(5, 0)[2][0], 'Tomorrow morning')
})

test('what he put off leaves the list, the bell and every count alike, and waits under Later', () => {
  const h = base()
  assert.equal(needCount(viewNotices(h, now)), 5)
  for (const [ids, left] of [[['chat:q'], 4], [['chat:d'], 3], [['aws:shop'], 4], [['learn:r'], 4], [['chat:q', 'chat:d', 'aws:shop', 'learn:r'], 0]] as [string[], number][]) {
    const x = off(h, ...ids)
    assert.equal(needCount(viewNotices(x, now)), left, ids.join())
    assert.equal(hubCounts(x, [], now).needs, left, ids.join())
    assert.deepEqual(laterNotices(x, now).map(r => r.id).sort(), [...ids].sort())
    assert.ok(!viewNotices(x, now).some(r => ids.includes(r.id)), 'not under New or Earlier either')
  }
  const later = laterNotices(off(h, 'chat:q'), now)
  assert.deepEqual([later[0].title, later[0].until], ['Colors', now + 60 * MIN])
  assert.equal(needCount(viewNotices(off(h, 'chat:q'), now + 61 * MIN)), 5)
})

test('a row with two things takes two off every count, and the bar says so', () => {
  const h = base({ news: [...base().news!, { id: 'n1', kind: 'research', title: 'Report', text: 'Ready', at: now }] })
  const counts = (x: HubState) => { const rows = viewNotices(x, now); return [needCount(rows), listCount(rows), hubCounts(x, [], now).needs] }
  assert.deepEqual(counts(h), [5, 6, 5])
  assert.deepEqual(counts(off(h, 'chat:d')), [3, 4, 3])
  assert.match(saidFor({ type: 'hub-news-later', id: 'chat:d', until: now }, h, false)!.text, /^Banner and 1 more thing come back /)
})

test('a chat that works on still counts as working when its row is put off', () => {
  const h = base({ progress: [{ sessionId: 'q', cwd: '/w', state: 'working', roles: [], tasks: [], startedAt: now, at: now }] as never, researchOffers: [{ sessionId: 'q', at: now }] as never })
  assert.equal(hubCounts(h, [], now).working, 1)
  assert.equal(hubCounts(off(h, 'chat:q'), [], now).working, 1)
})

test('a put off row that was settled is not counted under Later', () => {
  const h = off(base(), 'chat:q')
  assert.deepEqual(laterNotices({ ...h, progress: h.progress.filter(p => p.sessionId !== 'q') }, now), [])
})

test('the page note of a question told again says how long it waits', () => {
  const h = base({ news: [{ id: 'chat:q', kind: 'ask', chat: 'q', title: 'Colors', text: 'Blue or green?', at: now, again: now - 10 * MIN, told: 'page' }] })
  assert.equal(pageNotes(h, viewNotices(h, now), now - 1)[0].n.text, 'Waits for 10 minutes: Blue or green?')
  assert.equal(needNotices(h, now)[0].text, 'Blue or green?')
})

test('Later says when it comes back and can be taken back while it is still put off', () => {
  const h = base(), c = { type: 'hub-news-later' as const, id: 'chat:q', until: new Date(now).setHours(20, 0, 0, 0) }
  const said = saidFor(c, h, false)!
  assert.match(said.text, /^Colors comes back /)
  assert.deepEqual(said.undo, { type: 'hub-news-later', id: 'chat:q' })
  const did = { ...said, at: 1 }
  assert.equal(canUndoDid(did, h), false)
  // Undo goes by the clock on the wall.
  assert.equal(canUndoDid(did, { ...h, later: off(h, 'chat:q').later.map(l => ({ ...l, until: Date.now() + 60 * MIN })) }), true)
  assert.deepEqual(didRead(JSON.stringify([did])), [did])
  assert.equal(saidFor({ type: 'hub-news-later', id: 'chat:q' }, h, false)?.text, 'Colors is back under Needs you')
})

test('Send back carries a reason both ways, and keeps its words without one', () => {
  const check = { verified: false, missing: ['tests'] }
  assert.equal(sendBackText(check, '  '), sendBackText(check))
  assert.equal(sendBackText(undefined, ' the phone page\n still jumps '), 'Not approved yet: the phone page still jumps. Fix this, check it, then ask for approval again.')
  assert.equal(sendBackText(check, 'Too slow!'), 'Not approved yet: Too slow! Still missing: tests. Fix these, check them, then ask for approval again.')
  assert.deepEqual(sendBackChoice(''), [1])
  assert.deepEqual(sendBackChoice(' the page\njumps '), [{ other: 'Send back: the page jumps' }])
  const closing = { id: 'a', kind: 'question', tool: 'AskUserQuestion', options: [], questions: [{ question: 'Approve this chat as finished?', options: ['Approve', 'Send back'] }] }
  const h = base({ progress: [prog('q', 'needs-you', { ask: closing })] })
  assert.deepEqual(saidFor({ type: 'hub-answer', sessionId: 'q', askId: 'a', choice: sendBackChoice('the page jumps') }, h, false), { text: 'Sent back Colors', detail: 'the page jumps', chat: 'q' })
})

test('the sample data has a row put off, a cleared row and a closing question, and their buttons work', () => {
  const t = Date.now()
  let h = demoHub()
  const [row] = laterNotices(h, t), before = needCount(viewNotices(h, t))
  assert.ok(row)
  h = demoApply(h, { type: 'hub-news-later', id: row.id })
  assert.equal(laterNotices(h, t).length, 0)
  assert.ok(needCount(viewNotices(h, t)) > before)
  h = demoApply(h, { type: 'hub-news-later', id: row.id, until: t + 60 * MIN })
  assert.equal(needCount(viewNotices(h, t)), before)
  const [cleared] = demoCleared(h)
  assert.ok(cleared)
  h = demoApply(h, { type: 'hub-news-clear', ids: [cleared.id], upTo: cleared.at, back: true })
  assert.ok(h.news!.some(n => n.id === cleared.id))
  assert.ok(!demoCleared(h).some(n => n.id === cleared.id))
  const closing = h.progress.find(p => p.ask?.questions?.some(q => q.question.includes('Approve this chat as finished')))!
  const done = h.progress.find(p => p.state === 'done')!
  assert.equal(demoApply(h, { type: 'hub-send', sessionId: done.sessionId, text: sendBackText(undefined, 'why') }).progress.find(p => p.sessionId === done.sessionId)!.state, 'working')
  assert.equal(demoApply(h, { type: 'hub-answer', sessionId: closing.sessionId, askId: closing.ask!.id, choice: sendBackChoice('why') }).progress.find(p => p.sessionId === closing.sessionId)!.state, 'working')
})
