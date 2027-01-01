import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { HubState, News } from './hub-types'
import { canUndoDid, didAdd, didRead, filterNotices, groupNotices, inPlace, needCount, needNotices, newsNotices, pageNotes, unreadCount, viewNotices, type Did, type Notice } from './notices'
import { hubCounts } from './now'
import { saidFor, saysItself } from './said'

const now = 1_800_000_000_000, MIN = 60_000
const chat = (sessionId: string, name: string, cwd = '/x/shop', extra = {}) => ({ pid: 1, sessionId, name, cwd, link: '', live: true, why: [], ...extra })
const prog = (sessionId: string, state: string, extra = {}) => ({ sessionId, cwd: '/x/shop', state, at: now - 5 * MIN, roles: [], tasks: [], ...extra })
const news = (id: string, extra: Partial<News> = {}): News => ({ id, kind: 'done', title: id, text: 'Finished', at: now - MIN, ...extra })
const hub = (h: Record<string, unknown> = {}) => ({ chats: [], progress: [], archive: [], aws: [], signIns: { chrome: [], projects: {} }, ...h }) as unknown as HubState
const ask = (question: string, options: string[]) => ({ id: 'a1', kind: 'question', tool: 'AskUserQuestion', options: [], questions: [{ question, options }] })

test('a question, a finished chat and the closing question each say what is wanted', () => {
  const rows = needNotices(hub({
    chats: [chat('q', 'Colors'), chat('d', 'Banner'), chat('c', 'Filters')],
    progress: [prog('q', 'needs-you', { question: 'Blue or green?', ask: ask('Blue or green?', ['Blue', 'Green']) }), prog('d', 'done'),
      prog('c', 'needs-you', { ask: ask('Approve this chat as finished?', ['Approve', 'Send back']) })],
  }), now)
  assert.deepEqual(rows.map(r => [r.title, r.text, r.next, r.topic]), [
    ['Colors', 'Blue or green?', 'Answer', 'ask'],
    ['Banner', 'Finished. Check it, then approve.', 'Check it', 'done'],
    ['Filters', 'Finished. Check it, then approve.', 'Check it', 'done'],
  ])
  assert.ok(rows.every(r => r.group === 'needs' && r.project === 'shop'))
})

test('a permission says so without the command', () => {
  const [r] = needNotices(hub({ chats: [chat('p', 'Deploy')], progress: [prog('p', 'needs-you', { question: 'rm -rf /x/y', ask: { id: 'a', kind: 'permission', tool: 'Bash', options: ['Yes', 'No'], preview: 'rm -rf /x/y' } })] }), now)
  assert.equal(r.text, 'Asks to run a command.')
})

test('a chat with two things shows once, by the most urgent', () => {
  const rows = needNotices(hub({
    chats: [chat('a', 'Login')], progress: [prog('a', 'needs-you', { question: 'Which page?' })],
    stuck: [{ id: 's', kind: 'job', sessionId: 'a', what: 'pnpm test pid 3', since: now - 20 * MIN }],
    researchOffers: [{ sessionId: 'a', score: 1, reason: 'x', at: now }],
  }), now)
  assert.deepEqual(rows.map(r => [r.title, r.text, r.also]), [['Login', 'Which page?', 2]])
})

test('stuck, failed checks, an ended loop, a rule and a report offer read as plain words', () => {
  const rows = needNotices(hub({
    chats: [chat('a', 'Login'), chat('b', 'Cart'), chat('o', 'Copy')],
    stuck: [{ id: 's', kind: 'job', sessionId: 'a', what: 'pnpm test pid 3', since: now - 20 * MIN }],
    repo: { sessionId: 'b', name: 'shop', files: [], ahead: 0, ci: { conclusion: 'failure', workflow: 'ci.yml', jobs: [] } },
    loopEnds: [{ id: 'l', sessionId: 'z', name: 'Night run', cwd: '/x/shop', kind: 'autopilot', startedAt: 0, endedAt: now - MIN, items: [], you: ['a', 'b'] },
      { id: 'l2', sessionId: 'y', name: 'Seen', cwd: '/x/shop', kind: 'goal', startedAt: 0, endedAt: now, items: [], you: ['a'], seen: true }],
    learnReady: [{ id: 'r', target: 'qa.md', before: 0.6, after: 0.8, diff: '' }],
    researchOffers: [{ sessionId: 'o', score: 1, reason: 'x', at: now }],
  }), now)
  assert.deepEqual(rows.map(r => [r.title, r.text]), [
    ['Login', 'No progress for 20 min.'], ['Cart', 'The checks on GitHub failed.'], ['Night run', 'Autopilot ended with 2 steps for you.'],
    ['Copy', 'A research report could settle this.'], ['A better rule to try', 'Right 80% of the time in tests, up from 60%.']])
  assert.ok(!JSON.stringify(rows.map(r => [r.title, r.text, r.project])).match(/pid|\/x|\.md|ci\.yml/))
})

test('a sign-in needs him until it is signed in again', () => {
  const n = [news('aws:shop', { kind: 'signin', aws: 'shop', title: 'AWS shop', text: 'The sign-in ran out.' })]
  const out = hub({ news: n, aws: [{ name: 'shop', status: 'expired', checkedAt: now }] }), back = hub({ news: n, aws: [{ name: 'shop', status: 'signed-in', checkedAt: now }] })
  assert.deepEqual(needNotices(out, now).map(r => [r.title, r.next]), [['AWS shop', 'Sign in again']])
  assert.equal(newsNotices(out, now).length, 0)
  assert.equal(needNotices(back, now).length, 0)
  assert.equal(newsNotices(back, now).length, 1)
  const app = [news('login:mail/me', { kind: 'signin', login: { app: 'mail', id: 'me' } })]
  assert.equal(needNotices(hub({ news: app, signIns: { chrome: [], projects: {}, apps: [{ id: 'mail', name: 'Mail', url: '', logins: [{ id: 'me', label: 'Me', url: '', agent: { status: 'expired' } }] }] } }), now).length, 1)
  // A sign-in that was deleted asks for nothing.
  assert.equal(needNotices(hub({ news: n }), now).length, 0)
})

test('news skips a chat that needs him, and says its own next step', () => {
  const h = hub({ chats: [chat('a', 'Login'), chat('b', 'Cart', '/x/shop/.claude/worktrees/cart')], progress: [prog('a', 'done')], news: [
    news('chat:a', { chat: 'a' }), news('chat:b', { chat: 'b', cwd: '/x/shop/.claude/worktrees/cart' }), news('research:r', { kind: 'research', research: 'r' }), news('merge:/x/shop', { kind: 'merge', cwd: '/x/shop' }), news('day', { kind: 'day' })] })
  assert.deepEqual(newsNotices(h, now).map(r => [r.id, r.next, r.project]), [['chat:b', 'Open chat', 'shop'], ['research:r', 'Read report', undefined], ['merge:/x/shop', 'Open Ship', 'shop'], ['day', 'Open Usage', undefined]])
})

test('a usage pause leads to Usage', () => {
  const [row] = viewNotices(hub({ news: [news('pause:Claude', { kind: 'pause', title: 'Claude usage' })] }), now)
  assert.deepEqual([row.group, row.topic, row.next], ['news', 'stuck', 'Open Usage'])
})

test('unread, groups and filters', () => {
  const h = hub({ chats: [chat('a', 'Login')], progress: [prog('a', 'done')], news: [news('n1', { cwd: '/x/app' }), news('n2', { read: true, cwd: '/x/app' }), news('n3', { read: true, kind: 'research' })] })
  const rows = viewNotices(h, now)
  assert.equal(unreadCount(rows), 1)
  assert.deepEqual(groupNotices(rows).map(g => [g.title, g.rows.map(r => r.id)]), [['Needs you', ['chat:a']], ['New', ['n1']], ['Earlier', ['n2', 'n3']]])
  assert.deepEqual(filterNotices(rows, { project: 'app' }).map(r => r.id), ['n1', 'n2'])
  assert.deepEqual(filterNotices(rows, { topic: 'report' }).map(r => r.id), ['n3'])
  assert.deepEqual(filterNotices(rows, { project: 'shop', topic: 'done' }).map(r => r.id), ['chat:a'])
})

test('a need carries what its chat did before', () => {
  const h = hub({ chats: [chat('a', 'Login')], progress: [prog('a', 'done')], news: [news('chat:a', { chat: 'a', text: 'Finished the form', was: [{ text: 'Asked about the form', at: now - 9 * MIN }], n: 2 })] })
  assert.deepEqual(viewNotices(h, now)[0].was?.map(w => w.text), ['Finished the form', 'Asked about the form'])
})

test('what a press did is kept, thirty at most, and a bad store reads as empty', () => {
  const d = (at: number): Did => ({ at, text: 't' + at })
  let all: Did[] = []
  for (let i = 1; i <= 35; i++) all = didAdd(all, d(i))
  assert.equal(all.length, 30)
  assert.equal(all[0].at, 35)
  assert.equal(didAdd(all, d(35)), all)
  assert.deepEqual(didRead(JSON.stringify(all)), all)
  for (const bad of [null, 'x', '{}', '[1,{"text":2}]']) assert.deepEqual(didRead(bad), [])
  // Only the two commands that can be taken back survive a reload.
  assert.equal(didRead(JSON.stringify([{ at: 1, text: 'a', undo: { type: 'hub-stop', sessionId: 'x' } }]))[0].undo, undefined)
})

test('undo shows only while it still works', () => {
  const back = { at: 1, text: 'a', undo: { type: 'hub-unarchive' as const, sessionId: 'a' } }
  assert.equal(canUndoDid(back, hub({ archive: [{ sessionId: 'a' }] })), true)
  assert.equal(canUndoDid(back, hub({ archive: [{ sessionId: 'a', approvedAt: 1 }] })), false)
  assert.equal(canUndoDid(back, hub()), false)
  const clear = { at: 1, text: 'a', undo: { type: 'hub-news-clear' as const, ids: ['n1'], upTo: 1, back: true as const } }
  assert.equal(canUndoDid(clear, hub({ news: [] })), true)
  assert.equal(canUndoDid(clear, hub({ news: [news('n1')] })), false)
})

test('clear says what went and how to get it back', () => {
  const h = hub({ news: [news('n1', { title: 'Login' }), news('n2')] })
  assert.deepEqual(saidFor({ type: 'hub-news-clear', ids: ['n1'], upTo: 5 }, h, false), { text: 'Cleared Login', undo: { type: 'hub-news-clear', ids: ['n1'], upTo: 5, back: true } })
  assert.equal(saidFor({ type: 'hub-news-clear', ids: ['n1', 'n2'], upTo: 5 }, h, false)?.text, 'Cleared 2 notifications')
  assert.equal(saidFor({ type: 'hub-news-clear', ids: ['n1'], upTo: 5, back: true }, h, false)?.text, 'Put back in Notifications')
})

test('a page note is an unread event told on the page since it loaded, newest first, and says the need when there is one', () => {
  const h = hub({
    chats: [chat('q', 'Colors')], progress: [prog('q', 'needs-you', { question: 'Blue or green?' })],
    news: [news('chat:q', { kind: 'ask', chat: 'q', told: 'page', at: now - 3 }), news('old', { told: 'page', at: now - 50 }), news('desk', { told: 'desk' }), news('read', { told: 'page', read: true, at: now }), news('new', { told: 'page', at: now - 1 })],
  })
  assert.deepEqual(pageNotes(h, viewNotices(h, now), now - 10).map(x => [x.key, x.n.next]), [[`new:${now - 1}`, 'Open chat'], [`chat:q:${now - 3}`, 'Answer']])
})

test('the bell and Home show the same number', () => {
  const h = hub({
    chats: [chat('q', 'Colors'), chat('d', 'Banner')], progress: [prog('q', 'needs-you', { question: 'Blue?' }), prog('d', 'done')],
    stuck: [{ id: 's1', sessionId: 'q', what: 'pnpm test', since: now - 20 * MIN, kind: 'job' }],
    aws: [{ name: 'shop', status: 'expired' }], news: [news('aws:shop', { kind: 'signin', aws: 'shop' })],
  })
  assert.equal(needCount(viewNotices(h, now)), 4)
  assert.equal(hubCounts(h, [], now).needs, 4)
})

test('Mark all read says so and can be taken back, one row too; a row read by opening it says nothing', () => {
  const h = hub({ news: [news('n1'), news('n2')] }), c = { type: 'hub-news-read' as const, ids: ['n1', 'n2'], upTo: 5 }
  const said = saidFor(c, h, false)
  assert.deepEqual(said, { text: 'Marked 2 as read', undo: { ...c, unread: true } })
  assert.equal(saidFor({ ...c, ids: ['n1'] }, h, false)?.text, 'Marked 1 as read')
  assert.equal(saidFor(saysItself({ ...c, ids: ['n1'] }), h, false), undefined)
  assert.equal(saidFor({ ...c, unread: true }, h, false)?.text, 'Unread again')
  const did = { at: 1, ...said! }
  assert.equal(canUndoDid(did, h), false)
  assert.equal(canUndoDid(did, hub({ news: [news('n1', { read: true }), news('n2')] })), true)
  assert.deepEqual(didRead(JSON.stringify([did])), [did])
})

test('a row keeps its place while the list is open, new ones come after', () => {
  const row = (id: string) => ({ id }) as Notice
  const seen: string[] = []
  assert.deepEqual(inPlace([row('a'), row('b')], seen).map(r => r.id), ['a', 'b'])
  assert.deepEqual(inPlace([row('b'), row('c'), row('a')], seen).map(r => r.id), ['a', 'b', 'c'])
  assert.deepEqual(inPlace([row('c'), row('a')], seen).map(r => r.id), ['a', 'c'])
})
