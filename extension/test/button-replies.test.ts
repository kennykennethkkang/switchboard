import './temp-home'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { hub } from '../src/hub/hub-service'

const Module = require('module'), load = Module._load
const fail = async () => { throw new Error('offline') }
const cancelled: string[] = []
const folder = '/Users/test/repo'
const server = { pid: 12345, cwd: folder, folder, command: 'test', port: 8701 }
let rejectAdd: (err: Error) => void
const slow = new Promise<string>((_, reject) => { rejectAdd = reject })
Module._load = (name: string, ...args: unknown[]) => {
  if (name === 'vscode') return { window: { terminals: [], showWarningMessage() {} }, workspace: {}, commands: { executeCommand: fail }, env: { openExternal: async () => false }, Uri: { parse: String } }
  const mod = load(name, ...args)
  if (name === './sweep') return { ...mod, addRepo: (repo: string) => repo === 'slow' ? slow : mod.addRepo(repo) }
  if (name === './local') return { ...mod, listServers: async () => [server], ensureWeb: async () => ({ problem: 'no app' }) }
  if (name === './health') return { ...mod, checkHealth: fail, fixHealth: fail }
  if (name === './mirofish') return { ...mod, mirofishPage: async () => ({ problem: 'missing simulation' }) }
  if (name === './dev') return { ...mod, sendHome: async () => 'cannot start here', readWindows: () => [] }
  if (name === './research-library') return { ...mod, listResearch: () => [{ id: 'report' }], addResearchAsk() {}, cancelResearchAsk: (_: string, id: string) => cancelled.push(id) }
  if (name === './actions') return { ...mod, stopDev: () => false, runSetup: (_: string, noKey?: boolean) => noKey ? fail() : new Promise(() => {}), newChat: async () => 'no CLI', pickTools: fail }
  return mod
}
const { handleHubMessage } = require('../src/hub/hub-panel') as typeof import('../src/hub/hub-panel')
Module._load = load

const sessionId = 'gone'
const cases: [string, object, RegExp][] = [
  ['terminal', { id: -1, act: 'show' }, /terminal is gone/],
  ['ai-login', { ai: 'nemotron' }, /sign-in/],
  ['spend', { key: 'bad', mode: 'ask' }, /spend setting/],
  ['setting', { key: 'unknown', value: true }, /unknown/],
  ['mirofish-open', {}, /missing simulation/],
  ['web', { phone: true }, /no app/],
  ['chat-tools', { sessionId, tools: {} }, /chat id/],
  ['pick-tools', { text: '' }, /offline/],
  ['loop', { sessionId, loop: { mode: 'goal' } }, /chat id/],
  ['budget', { sessionId, maxHours: 2 }, /chat id/],
  ['open-diff', { sessionId, file: 'missing' }, /changes/],
  ['learn', { id: 'gone', ok: true }, /handled/],
  ['setup', { noKey: true }, /offline/],
  ['health', {}, /offline/],
  ['toggle', { name: 'missing', kind: 'skill', enabled: false }, /missing/],
  ['sweep-approve', { name: 'gone' }, /gone/],
  ['sweep-fix', { name: 'gone' }, /no project/],
  ['sweep', { name: 'gone' }, /gone/],
  ['tool-add', { repo: '?' }, /owner\/repo/],
  ['update-check', {}, /offline/],
  ['open-url', { url: 'https://example.com' }, /open/],
  ['resume', { sessionId }, /cannot start here/],
  ['window-tab', { op: 'merge' }, /offline/],
  ['switchboard', { key: 'idleMinutes', value: 7 }, /idleMinutes/],
]
for (const [name, fields, why] of cases) test(name + ' returns its refusal to the sender', async () => {
  if (name === 'window-tab') hub.set({ windowTabs: { live: true, mac: true } })
  if (name === 'resume') hub.set({ chats: [{ sessionId, cwd: folder }] as never })
  assert.match(String(await handleHubMessage({ type: 'hub-' + name, ...fields } as never)), why)
})

test('settings errors name the file and leave it untouched', () => {
  const file = path.join(os.homedir(), '.claude', 'settings.json')
  fs.writeFileSync(file, '{bad')
  assert.match(String(handleHubMessage({ type: 'hub-setting', key: 'autoCompactEnabled', value: true })), /settings.json/)
  assert.equal(fs.readFileSync(file, 'utf8'), '{bad')
})

test('turning hooks off names a settings file it cannot read', async () => {
  const file = path.join(os.homedir(), '.claude', 'settings.json')
  fs.writeFileSync(file, '{bad')
  assert.match(String(await handleHubMessage({ type: 'hub-switchboard', key: 'hooks', value: false })), /settings.json/)
  assert.equal(fs.readFileSync(file, 'utf8'), '{bad')
})

test('health refuses a second run and displays a failed fix in the results', async () => {
  hub.set({ health: { busy: true, results: [] } })
  assert.match(String(await handleHubMessage({ type: 'hub-health-fix' })), /already/)
  hub.set({ health: { busy: false, results: [] } })
  await handleHubMessage({ type: 'hub-health-fix' })
  assert.equal(hub.get().health?.busy, false)
  assert.match(hub.get().health?.results[0]?.detail ?? '', /offline/)
})

test('handoffs and research follow-ups return the launch failure and cancel the pending ask', async () => {
  hub.set({ projects: [{ name: 'Test', path: folder, kind: 'repo', isOpen: false }], chats: [{ sessionId, cwd: folder }] as never })
  assert.match(String(await handleHubMessage({ type: 'hub-hand-to', sessionId })), /no CLI/)
  assert.match(String(await handleHubMessage({ type: 'hub-research-ask', id: 'report', text: 'More?' })), /cannot start here/)
  assert.deepEqual(cancelled, ['report'])
})

test('a slow add releases the button, refuses a second sweep and leaves its error on the row', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const add = handleHubMessage({ type: 'hub-tool-add', repo: 'slow' })
  assert.equal(hub.get().sweep?.busy, true)
  assert.match(String(await handleHubMessage({ type: 'hub-sweep' })), /already running/)
  t.mock.timers.tick(10_000)
  assert.equal(await add, true)
  rejectAdd(new Error('cannot fetch the repo'))
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(hub.get().sweep?.busy, false)
  assert.match(hub.get().sweep?.note ?? '', /cannot fetch/)
})

test('a cancelled editor prompt leaves the dev server alone and tells the caller', async t => {
  hub.set({ dev: [{ project: 'test', repo: 'test', command: 'test', folder }], servers: [server] })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const stop = handleHubMessage({ type: 'hub-dev-stop', folder })
  t.mock.timers.tick(3000)
  assert.match(String(await stop), /cancel|left running/)
})

test('an unanswered setup prompt tells the sender where to finish before the relay expires', { timeout: 2000 }, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const setup = handleHubMessage({ type: 'hub-setup' })
  t.mock.timers.tick(115_000)
  assert.match(String(await setup), /editor/)
})

test('a stop during an open question goes to the chat, and never to a mod too old for it', async () => {
  const id = '5b0c1111-2222-4333-8444-555555555555', stop = () => handleHubMessage({ type: 'hub-stop', sessionId: id } as never)
  hub.set({ chats: [{ sessionId: id, cwd: folder, live: true, status: 'waiting', ai: 'claude' }] as never, progress: [{ sessionId: id, cwd: folder, state: 'needs-you', roles: [], tasks: [], startedAt: 1, at: Date.now() }] as never })
  hub.take(id)
  assert.match(String(await stop()), /older kit/)
  assert.deepEqual(hub.take(id), [])
  hub.stoppable.add(id)
  const answer = stop()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(hub.take(id).map(i => i.kind), ['stop'])
  hub.ingest({ token: hub.token, kind: 'stopped', sessionId: id })
  assert.equal(await answer, true)
  // At rest, Put item back still goes to the chat: a usage pause may owe it a resume.
  const back = handleHubMessage({ type: 'hub-stop', sessionId: id, back: true } as never)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(hub.take(id).map(i => i.kind), ['stop'])
  hub.ingest({ token: hub.token, kind: 'stopped', sessionId: id })
  assert.equal(await back, true)
  hub.set({ chats: [], progress: [] })
})

test('an edit says so when its item went off the list meanwhile', async () => {
  const { changeTodo } = require('../src/hub/todo') as typeof import('../src/hub/todo')
  const list = path.join(os.homedir(), 'plan')
  fs.mkdirSync(list)
  await changeTodo(list, d => ({ ...d, todo: [{ id: 'a', text: 'Paint the fence', at: 1 }] }))
  const edit = (id: string) => handleHubMessage({ type: 'hub-todo-edit', path: list, id, text: 'Paint the fence blue' } as never)
  assert.equal(await edit('a'), true)
  assert.equal(hub.get().todos![list].todo[0].text, 'Paint the fence blue')
  assert.match(String(await edit('b')), /no longer on the list/)
})

test('an answer is kept for a question the item has, and refused for any other', async () => {
  const { changeTodo } = require('../src/hub/todo') as typeof import('../src/hub/todo')
  const { cardKey, saveCards } = require('../src/hub/item-card') as typeof import('../src/hub/item-card')
  const list = path.join(os.homedir(), 'asks'), t = { id: 'a', text: 'Paint the fence', at: 1 }
  fs.mkdirSync(list)
  saveCards({ [cardKey(t)]: { title: 'Paint the fence', kind: 'feature', size: 's', worth: 2, asks: [{ q: 'Which color?', options: ['Blue', 'Red'], best: 'Blue' }] } }, 1)
  await changeTodo(list, d => ({ ...d, todo: [t] }))
  const answer = (q: string, a: string | null, id = 'a') => handleHubMessage({ type: 'hub-todo-answer', path: list, id, q, a } as never)
  assert.equal(await answer('Which color?', 'Red'), true)
  assert.equal(hub.get().todos![list].todo[0].answers![0].a, 'Red')
  for (const gone of [answer('Which fence?', 'Red'), answer('Which color?', 'Red', 'b')]) assert.match(String(await gone), /no longer/)
  assert.equal(await answer('Which color?', null), true)
  assert.equal(hub.get().todos![list].todo[0].answers, undefined)
})
