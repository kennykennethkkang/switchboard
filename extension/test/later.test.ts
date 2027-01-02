import './temp-home'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { closingPick } from '../src/hub/approve'
import { HubService } from '../src/hub/hub-service'
import { needKeys, offIds, waitsFor, withoutLater } from '../src/hub/later'
import { addNews, clearNews, dueAgain, dueLater, pauseNews, putOff, readCleared, readLater, readNews } from '../src/hub/news'
import { handleHub } from '../src/hub/routes'

const MIN = 60_000, at = Date.now()
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'later-'))
const asks = (question: string, id: string, extra = {}) => ({ session_id: 's', cwd: '/work/Shop', hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion', tool_use_id: id, tool_input: { questions: [{ question, options: [{ label: 'a' }, { label: 'b' }] }] }, ...extra })
const row = { id: 'chat:s', chat: 's', kind: 'ask' as const, title: 'Shop', text: 'Which?', at }
/** A window whose chat asks "Which?", told at `at`. mirror: another window owns it. */
function asking(mirror = false) {
  const d = dir(), news = path.join(d, 'news.json'), later = path.join(d, 'later.json'), h = new HubService()
  h.hook(asks('Which?', 'q1'), at, mirror)
  addNews(row, news)
  const look = () => h.set({ news: readNews(news), later: readLater(later) })
  look()
  return { news, later, h, look }
}

test('a row put off is hidden until its time and shared through the file', () => {
  const { h, later, look } = asking()
  assert.equal(putOff(h.get(), 'chat:s', at + 60 * MIN, later, at), undefined)
  look()
  assert.deepEqual([...offIds(h.get(), at + MIN)], ['chat:s'])
  assert.deepEqual(withoutLater(h.get(), at + MIN).progress, [])
  assert.equal(h.get().progress[0].state, 'needs-you')
  assert.deepEqual([...offIds(h.get(), at + 60 * MIN)], [])
  // Bring back.
  putOff(h.get(), 'chat:s', undefined, later, at)
  assert.deepEqual(readLater(later, at), [])
})

test('putting off takes only a row that waits and a time within two days', () => {
  const { h, later } = asking()
  assert.match(putOff(h.get(), 'chat:gone', at + MIN, later, at)!, /settled/)
  for (const until of [at - 1, at + 49 * 60 * MIN]) assert.match(putOff(h.get(), 'chat:s', until, later, at)!, /time/)
  assert.deepEqual(readLater(later, at), [])
})

test('a new question or a newer event brings the row back at once', () => {
  const { h, later, news, look } = asking()
  putOff(h.get(), 'chat:s', at + 60 * MIN, later, at)
  h.hook({ ...asks('Which?', 'q1'), hook_event_name: 'PostToolUse' }, at + 1)
  h.hook(asks('And the size?', 'q2'), at + 2)
  look()
  assert.equal(offIds(h.get(), at + MIN).size, 0)
  const same = asking()
  putOff(same.h.get(), 'chat:s', at + 60 * MIN, same.later, at)
  // The same words asked again two minutes on.
  addNews({ ...row, at: at + 2 * MIN }, same.news)
  same.look()
  assert.equal(offIds(same.h.get(), at + 3 * MIN).size, 0)
  assert.ok(news)
})

test('a chat that gets stuck while its question is put off comes back', () => {
  const { h, later, look } = asking()
  putOff(h.get(), 'chat:s', at + 60 * MIN, later, at)
  look()
  h.set({ stuck: [{ id: 's:1', sessionId: 's', what: 'pnpm test', since: at, kind: 'job' }] as never })
  assert.equal(offIds(h.get(), at + MIN).size, 0)
})

test('the time it comes back is handed to one window, once, and only while it still waits', () => {
  const a = asking(), b = asking(true), until = at + 60 * MIN
  putOff(a.h.get(), 'chat:s', until, a.later, at)
  assert.deepEqual(dueLater(a.h, a.later, until - 1), [])
  // The window that owns the chat goes first.
  assert.deepEqual(dueLater(b.h, a.later, until), [])
  assert.deepEqual(dueLater(a.h, a.later, until), ['chat:s'])
  assert.deepEqual(dueLater(a.h, a.later, until), [])
  assert.deepEqual(dueLater(b.h, a.later, until + 5 * MIN), [])
  // No window owns it after a reload, so another one takes it.
  putOff(a.h.get(), 'chat:s', until, a.later, at)
  assert.deepEqual(dueLater(b.h, a.later, until + 2 * MIN), ['chat:s'])
  putOff(a.h.get(), 'chat:s', until, a.later, at)
  a.h.answered('s', 'q1')
  assert.deepEqual(dueLater(a.h, a.later, until), [])
  assert.deepEqual(readLater(a.later, at), [])
})

test('a window that knows no chat yet leaves the row for later', () => {
  const a = asking(), until = at + 60 * MIN
  putOff(a.h.get(), 'chat:s', until, a.later, at)
  assert.deepEqual(dueLater(new HubService(), a.later, until + 5 * MIN), [])
  assert.deepEqual(dueLater(a.h, a.later, until + 5 * MIN), ['chat:s'])
})

test('a question with no answer is told again after ten minutes, once for all windows', () => {
  const a = asking(), b = asking(true), due = at + 10 * MIN
  assert.deepEqual(dueAgain(a.h, a.news, due - 1), [])
  assert.deepEqual(dueAgain(b.h, a.news, due), [])
  const [r] = dueAgain(a.h, a.news, due)
  assert.deepEqual([r.id, r.at, r.again, r.text, r.n], ['chat:s', due, at, 'Which?', undefined])
  assert.equal(waitsFor(r.at - r.again!), 'Waits for 10 minutes')
  a.look()
  assert.deepEqual(dueAgain(a.h, a.news, due + 60 * MIN), [])
  assert.deepEqual(dueAgain(b.h, a.news, due + 60 * MIN), [])
  // A reloaded window reads the same file.
  const c = new HubService()
  c.hook(asks('Which?', 'q1'), due + MIN)
  assert.deepEqual(dueAgain(c, a.news, due + 60 * MIN), [])
  // A new question starts over.
  a.h.hook({ ...asks('Which?', 'q1'), hook_event_name: 'PostToolUse' }, due + 1)
  a.h.hook(asks('And the size?', 'q2'), due + 2)
  addNews({ ...row, text: 'And the size?', at: due + 2 }, a.news)
  assert.equal(dueAgain(a.h, a.news, due + 11 * MIN)[0].text, 'And the size?')
})

test('no second notice once answered, while put off, on a usage pause or for a question that made no row', () => {
  const due = at + 10 * MIN
  const done = asking()
  done.h.answered('s', 'q1')
  assert.deepEqual(dueAgain(done.h, done.news, due), [])
  const off = asking()
  putOff(off.h.get(), 'chat:s', at + 60 * MIN, off.later, at)
  off.look()
  assert.deepEqual(dueAgain(off.h, off.news, due), [])
  const held = asking()
  held.h.set({ progress: held.h.get().progress.map(p => ({ ...p, limited: { at, error: 'rate_limit' } })) })
  assert.deepEqual(dueAgain(held.h, held.news, due), [])
  const other = asking()
  other.h.hook({ ...asks('Which?', 'q1'), hook_event_name: 'PostToolUse' }, at + 1)
  other.h.hook(asks('Something else?', 'q2'), at + 2)
  assert.deepEqual(dueAgain(other.h, other.news, due), [])
})

test('the wait is said in minutes, then hours', () => {
  assert.deepEqual([11 * MIN, 61 * MIN, 200 * MIN, 30 * 60 * MIN].map(waitsFor), ['Waits for 11 minutes', 'Waits for 1 hour', 'Waits for 3 hours', 'Waits for 1 day'])
})

test('a question asked while an older one still counts as open is a change of its own', () => {
  const h = new HubService()
  assert.equal(h.hook(asks('Old one?', 'repl_1'), at)?.to.question, 'Old one?')
  const change = h.hook(asks('New one?', 'repl_2'), at + 1)
  assert.equal(change?.to.question, 'New one?')
  assert.equal(change?.to.ask?.id, 'repl_2')
  // The terminal still shows the older one first.
  assert.equal(h.get().progress[0].question, 'Old one?')
  assert.equal(h.hook(asks('New one?', 'repl_2'), at + 2), undefined)
  assert.equal(h.hook(asks('Third?', 'repl_3'), at + 3, true), undefined)
})

test('cleared rows are read on their own, without the ones past 14 days', async () => {
  const file = path.join(dir(), 'news.json')
  addNews(row, file)
  addNews({ ...row, id: 'chat:b', at: at + 1 }, file)
  clearNews(['chat:s'], at, false, file)
  assert.deepEqual(readCleared(file).map(r => [r.id, 'cleared' in r]), [['chat:s', false]])
  assert.deepEqual(readCleared(file, at + 14 * 24 * 60 * MIN), [])
  clearNews(['chat:s'], at, true, file)
  assert.deepEqual(readCleared(file), [])
  const h = new HubService()
  assert.equal((await handleHub(h, 'GET', '/hub/cleared', ''))?.status, 403)
  const r = await handleHub(h, 'GET', `/hub/cleared?token=${h.token}`, '')
  assert.deepEqual([r?.status, r?.body], [200, '[]'])
})

test('a pause he ended adds one line, in every window', () => {
  const d = dir(), file = path.join(d, 'news.json'), p = { kind: 'five_hour', percent: 96, chats: [] }
  pauseNews(p, false, d, at)
  pauseNews(p, 'ended', d, at + MIN)
  pauseNews({ ...p, chats: [{ sessionId: 's' }] }, 'ended', d, at + 2 * MIN)
  const [r] = readNews(file)
  assert.match(r.text, /^You ended the pause\. /)
  assert.equal(r.n, 2)
})

test('Send back with a reason still reads as Send back', () => {
  const question = 'Approve this chat as finished?', options = [{ label: 'Approve' }, { label: 'Send back' }]
  const say = (answer: string) => closingPick({ hook_event_name: 'PostToolUse', tool_name: 'AskUserQuestion', tool_input: { questions: [{ question, options }] }, tool_response: { answers: { [question]: answer } } })
  const hubAsk = (answer: string) => closingPick({ hook_event_name: 'PostToolUse', tool_name: 'mcp__switchboard__ask', tool_input: { questions: [{ question, options: ['Approve', 'Send back'].map(label => ({ label })) }] }, tool_response: [{ type: 'text', text: `"${question}": ${answer}` }] })
  for (const f of [say, hubAsk]) {
    assert.equal(f('Send back: the phone page still jumps'), 'Send back')
    assert.equal(f('Send back'), 'Send back')
    assert.equal(f('Approve: looks fine'), undefined)
    assert.equal(f('Send backwards'), undefined)
  }
})

test('a new permission request shows, though the words on top are the same', () => {
  const bash = (preview: string) => ({ id: preview, kind: 'permission', tool: 'Bash', preview, options: ['Yes', 'No'] })
  const hub = (...of: string[]) => ({ progress: [{ sessionId: 's', state: 'needs-you', question: 'Claude needs your permission to use Bash', asks: of.map(bash) }] }) as never
  const put = { id: 'chat:s', until: at + 60 * MIN, at, of: needKeys(hub('ls', 'npm publish')).get('chat:s')! }
  const hidden = (x: never) => offIds({ ...(x as object), later: [put] } as never, at + MIN).size
  assert.equal(hidden(hub('ls', 'npm publish')), 1)
  assert.equal(hidden(hub('npm publish')), 0)
  assert.equal(hidden(hub('ls', 'rm x')), 0)
})

test('failed checks from before he put the row off do not bring it back, new ones do', () => {
  const hub = (ci?: object) => ({ progress: [{ sessionId: 's', state: 'needs-you', question: 'Which?' }], ...(ci ? { repo: { sessionId: 's', ci } } : {}) }) as never
  const put = { id: 'chat:s', until: at + 60 * MIN, at, of: needKeys(hub()).get('chat:s')! }
  const hidden = (ci: object) => offIds({ ...(hub(ci) as object), later: [put] } as never, at + MIN).size
  assert.equal(hidden({ conclusion: 'failure', url: 'u1', at: at - MIN }), 1)
  assert.equal(hidden({ conclusion: 'failure', url: 'u2', at: at + 1 }), 0)
})

test('a row whose time came while the Mac slept for two days is still told', () => {
  const { h, later } = asking()
  putOff(h.get(), 'chat:s', at + 60 * MIN, later, at)
  assert.deepEqual(dueLater(h, later, at + 50 * 60 * MIN), ['chat:s'])
})

test('a hundred new rows push out neither the cleared ones nor the one he put off', () => {
  const { h, later, news } = asking()
  for (let i = 0; i < 20; i++) addNews({ id: `c${i}`, kind: 'done', title: 'Old', text: 'Done', at: at + 1 }, news)
  clearNews(Array.from({ length: 20 }, (_, i) => `c${i}`), at + 1, false, news)
  putOff(h.get(), 'chat:s', at + 60 * MIN, later, at)
  for (let i = 0; i < 101; i++) addNews({ id: `n${i}`, kind: 'done', title: 'New', text: 'Done', at: at + 2 }, news)
  assert.equal(readCleared(news, at + 3).length, 20)
  const rows = readNews(news, at + 3)
  assert.ok(rows.some(r => r.id === 'chat:s'))
  assert.equal(rows.length, 101)
})
