import './temp-home'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { HubService } from '../src/hub/hub-service'
import { addNews, clearNews, markNews, newsText, newsTitle, readNews, pauseNews, toldNews, watchQuestions } from '../src/hub/news'

const temp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'news-')), 'news.json')
const at = Date.now()
const ask = { id: 'chat:s', chat: 's', kind: 'ask' as const, title: 'Login', text: 'Which?', at }

test('a repeat moves up, reopens and keeps the last five texts and times', () => {
  const file = temp()
  addNews(ask, file)
  for (let i = 1; i <= 5; i++) addNews({ ...ask, text: String(i), at: at + i }, file)
  markNews([ask.id], at + 5, false, file)
  clearNews([ask.id], at + 5, false, file)
  addNews({ ...ask, id: 'chat:b', chat: 'b', at: at + 6 }, file)
  addNews({ ...ask, kind: 'done', text: 'Finished', at: at + 7 }, file)
  const rows = readNews(file)
  assert.deepEqual(rows.map(r => r.id), ['chat:s', 'chat:b'])
  assert.equal(rows[0].kind, 'done')
  assert.equal(rows[0].text, 'Finished')
  assert.equal(rows[0].at, at + 7)
  assert.equal(rows[0].n, 7)
  assert.ok(!rows[0].read)
  assert.deepEqual(rows[0].was, [5, 4, 3, 2, 1].map(i => ({ text: String(i), at: at + i })))
})

test('a duplicate from another window leaves read and cleared marks alone for a minute', () => {
  const file = temp()
  addNews(ask, file)
  markNews([ask.id], at, false, file)
  clearNews([ask.id], at, false, file)
  addNews({ ...ask, at: at + 59_999, title: 'Other' }, file)
  assert.deepEqual(readNews(file), [])
  clearNews([ask.id], at, true, file)
  assert.equal(readNews(file)[0].read, true)
  addNews({ ...ask, at: at + 60_001 }, file)
  assert.equal(readNews(file)[0].n, 2)
  addNews({ ...ask, kind: 'stuck', at: at + 60_002 }, file)
  assert.equal(readNews(file)[0].n, 3)
})

test('read, unread, clear and undo apply only through the timestamp the panel saw', () => {
  const file = temp(), ids = ['chat:s', 'chat:b', 'missing']
  addNews(ask, file)
  addNews({ ...ask, id: 'chat:b', chat: 'b', at: at + 1 }, file)
  markNews(ids, at, false, file)
  assert.deepEqual(readNews(file).map(r => !!r.read), [false, true])
  markNews(ids, at, true, file)
  assert.deepEqual(readNews(file).map(r => !!r.read), [false, false])
  clearNews(ids, at, false, file)
  assert.deepEqual(readNews(file).map(r => r.id), ['chat:b'])
  clearNews(ids, at - 1, true, file)
  assert.equal(readNews(file).length, 1)
  clearNews(ids, at, true, file)
  assert.equal(readNews(file).length, 2)
})

test('broken files and bad rows do not hide valid notices or break the next fold', () => {
  const file = temp()
  assert.deepEqual(readNews(file), [])
  fs.writeFileSync(file, '{')
  assert.deepEqual(readNews(file), [])
  fs.writeFileSync(file, JSON.stringify([null, {}, { ...ask, text: 1 }, { ...ask, kind: 'oops' }, { ...ask, was: [null] }, ask]))
  assert.deepEqual(readNews(file), [ask])
  addNews({ ...ask, text: 'Again?' }, file)
  assert.equal(readNews(file)[0].n, 2)
})

test('the file holds at most 100 rows and a cached read still drops events after 14 days', () => {
  const file = temp(), day = 86_400_000
  for (let i = 0; i <= 100; i++) addNews({ ...ask, id: 'chat:' + i, at: at + i }, file)
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).length, 100)
  assert.equal(readNews(file).at(-1)?.id, 'chat:1')
  assert.equal(readNews(file, at + 14 * day + 99).length, 1)
  assert.deepEqual(readNews(file, at + 15 * day), [])
})

test('titles use the project for ids, paths and prompts, and shorten names at words', () => {
  for (const name of [undefined, 'session-xyz', 'deadbeef', '019124ab-2345-6789-abcd-123456789abc', '019124ab-2345', '/work/Repo', 'C:\\work\\Repo', 'Please fix the tests and then '.repeat(8)]) {
    assert.equal(newsTitle(name, 'Repo', 'session-xyz'), 'A chat in Repo')
  }
  assert.equal(newsTitle('  Login\n  fixes  ', 'Repo'), 'Login fixes')
  for (const name of ['Fix/rename settings', 'Please fix the header', 'facade', 'CI/CD', 'PR 1234567 review', '2026-12-30 notes']) assert.equal(newsTitle(name, 'Repo', 's'), name)
  assert.equal(newsTitle('Notification settings for conversations across several devices', 'Repo'), 'Notification settings for conversations across several…')
  const prompt = 'Find out why the sign in page keeps failing after I reload the window'
  assert.equal(newsTitle(prompt, 'Repo', 's', [prompt]), 'A chat in Repo')
  assert.equal(newsTitle(prompt.slice(0, 60), 'Repo', 's', [prompt]), 'A chat in Repo')
  assert.equal(newsTitle(undefined), 'A chat')
})

test('text drops formatting, prefix and repeated title, keeps words and redacts on disk', () => {
  assert.equal(newsText('Switchboard: **Login**: ## Try\n- [this](https://example.com)\n```ts\n`code`\n```', 'Login'), 'Try this code')
  assert.equal(newsText('Switchboard: Login asks: _Ready_?', 'Login'), 'Ready?')
  assert.equal(newsText('today_sent and __init__.py: a * b', 'Login'), 'today_sent and __init__.py: a * b')
  assert.equal(newsText('Switchboard: Login: ```test```', 'Login'), 'test')
  assert.equal(newsText('word '.repeat(39) + 'longword', 'Login'), 'word '.repeat(39).trim() + '…')
  const file = temp()
  addNews({ ...ask, text: 'Switchboard: Login: **Use** sk-abcdefghijklmnopqrstuvwxyz123456' }, file)
  assert.equal(readNews(file)[0].text, 'Use [removed]')
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /abcdefghijklmnopqrstuvwxyz/)
})

test('a finish is read once he approves it or writes on, and stays news when its chat just ends', () => {
  const file = temp(), h = new HubService(), sub = watchQuestions(h, file)
  const done = { ...ask, kind: 'done' as const, text: 'Finished' }
  const stop = () => h.set({ progress: h.get().progress.map(p => ({ ...p, state: 'done' as const })) })
  h.hook({ session_id: 's', cwd: '/work/Repo', hook_event_name: 'UserPromptSubmit', prompt: 'Fix it' }, at)
  stop()
  addNews(done, file)
  h.hook({ session_id: 's', cwd: '/work/Repo', hook_event_name: 'UserPromptSubmit', prompt: 'One more thing' }, at + 5000)
  assert.equal(readNews(file)[0].read, true)
  stop()
  addNews({ ...done, at: at + 70_000 }, file)
  h.set({ progress: [] })
  assert.ok(!readNews(file)[0].read)
  sub.dispose()
})

test('the place it was told is kept on that very event', () => {
  const file = temp()
  const first = addNews(ask, file)!
  assert.equal(first.old, undefined)
  toldNews(first.row, 'page', file)
  assert.equal(readNews(file)[0].told, 'page')
  assert.equal(addNews({ ...ask, at: at + 10 }, file), undefined)
  const next = addNews({ ...ask, kind: 'done', at: at + 20 }, file)!
  assert.equal(next.old?.at, at)
  toldNews(first.row, 'phone', file)
  assert.equal(readNews(file)[0].told, undefined)
})

test('only the owning window reads a resolved question, leaving replacement notices unread', () => {
  const file = temp(), h = new HubService()
  const sub = watchQuestions(h, file)
  const hook = { session_id: 's', cwd: '/work/Repo', hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion', tool_use_id: 'q', tool_input: { questions: [{ question: 'Which?', options: [{ label: 'a' }, { label: 'b' }] }] } }
  addNews(ask, file)
  h.hook(hook, at, true)
  h.answered('s', 'q')
  assert.ok(!readNews(file)[0].read)
  h.hook(hook, at + 1)
  h.answered('s', 'q')
  assert.equal(h.get().news?.[0].read, true)
  h.hook(hook, at + 2)
  addNews({ ...ask, kind: 'stuck', at: at + 3 }, file)
  h.answered('s', 'q')
  assert.ok(!readNews(file)[0].read)
  sub.dispose()
})

test('a usage pause and its end are one row, added once by all windows, the phone switched off', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'news-')), file = path.join(dir, 'news.json'), reset = at + 3_600_000
  const wins = [new HubService(), new HubService()]
  wins.forEach((h, i) => h.keepRetries(path.join(dir, `retries-${i}.json`)))
  for (const h of wins) h.ingest({ token: h.token, kind: 'hold', sessionId: 's', hold: { kind: 'five_hour', percent: 99, resetsAt: reset } }, at)
  const [row, ...rest] = readNews(file)
  assert.deepEqual(rest, [])
  assert.deepEqual([row.id, row.kind, row.title, row.n], ['pause:Claude', 'pause', 'Claude usage', undefined])
  assert.match(row.text, /^Close to the limit, so chats wait until .*\d:\d\d [AP]M\.$/)
  for (const h of wins) h.pauseTick(reset + 120_000)
  assert.deepEqual(readNews(file).map(r => [r.text, r.n]), [['The pause is over. Paused chats go on.', 2]])
})

test('a window minutes behind adds nothing, and the phone keeps its own claims', () => {
  // Over midnight, where the end loses its weekday.
  const late = new Date(at).setHours(23, 58, 0, 0)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'news-')), file = path.join(dir, 'news.json'), p = { kind: 'five_hour', percent: 99, resumeAt: late + 3 * 3_600_000, chats: [] }
  pauseNews(p, false, dir, late)
  clearNews(['pause:Claude'], late, false, file)
  pauseNews(p, false, dir, late + 5 * 60_000)
  assert.deepEqual(readNews(file), [])
  pauseNews(p, true, dir, late + 6 * 60_000)
  pauseNews(p, true, dir, late + 12 * 60_000)
  assert.equal(readNews(file)[0].n, 2)
  assert.deepEqual(fs.readdirSync(dir), ['news.json'])
})

test('a pause names its AI, and the day when it ends on another one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'news-')), noon = new Date(2026, 11, 28, 12).getTime(), file = path.join(dir, 'news.json')
  const text = (resumeAt?: number) => { pauseNews({ kind: 'codex_seven_day', percent: 99, resumeAt, chats: [] }, false, dir, noon); return readNews(file, noon)[0].text.replace(/[\s,]+/g, ' ') }
  assert.equal(text(noon + 3_600_000), 'Close to the limit so chats wait until 1:00 PM.')
  assert.equal(text(noon + 49 * 3_600_000), 'Close to the limit so chats wait until Wed 1:00 PM.')
  assert.equal(text(), 'Close to the limit so chats wait.')
  assert.equal(readNews(file, noon)[0].title, 'Codex usage')
})
