import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { Idea } from '../src/hub/types'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-pilot-'))
process.env.HOME = process.env.USERPROFILE = home
process.env.TMPDIR = process.env.TMP = process.env.TEMP = home
after(() => fs.rmSync(home, { recursive: true, force: true }))
const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
const fresh = '1f8fad5b-d9cb-469f-a165-70867728950e'
const progress = { sessionId: id, state: 'working' }
const state = {
  installed: [], chats: [{ sessionId: id, status: 'idle' }], progress: [progress], ideas: [] as Idea[],
  controls: { switchboard: { autoMerge: false }, claude: {} }, signIns: { projects: {}, chrome: [] },
  live: [], projects: [], archive: [], pause: false,
}
const hub = {
  get: () => state, set: (patch: object) => Object.assign(state, patch), isToken: (v: string) => v === 'tok',
  takes: () => true, trueUp() {}, retryIds: () => [], setCodexWaits() {}, pauseTick() {}, goneDue: () => [],
}
const sent: string[] = []
const Module = require('module') as { _load: (...args: any[]) => any }
const original = Module._load
Module._load = function (name, ...args) {
  if (name === 'vscode') return { window: {} }
  if (name === './hub-service') return { hub }
  const panel = args[0].filename.endsWith('hub-panel-codex.ts')
  if (!panel && !args[0].filename.endsWith('actions.ts')) return original.call(this, name, ...args)
  if (name === './ais') return { ...original.call(this, name, ...args), cliPath: async () => 'codex', readAis: async () => ({ chats: state.chats }) }
  if (name === './terminals') return {
    openChatTerminal: () => ({ show() {}, sendText() {} }), tags: { host() {} },
    syncTerminals: async () => {}, revivedChats: async () => [],
  }
  if (!panel) return original.call(this, name, ...args)
  if (name === './reap') return { rememberChats: async () => {} }
  if (name === './devcontainer') return { sweepContainers: async () => [] }
  if (name === './learn') return { learnTick() {} }
  if (name === './memory-pressure') return { readMemoryPressure: async () => undefined }
  if (name === './actions') return { ...original.call(this, name, ...args), codexTied: () => true, sendToCodex: async (_chat: unknown, text: string) => { sent.push(text) } }
  return original.call(this, name, ...args)
}
const { setLoop, setBudget, continueInFreshChat, bindCodexTerminals } = require('../src/hub/actions') as typeof import('../src/hub/actions')
const { savedProfile, saveProfile, handoffSettings, clearIndefinite, INDEFINITE } = require('../src/hub/tools') as typeof import('../src/hub/tools')
const { codexPanel } = require('../src/hub/hub-panel-codex') as typeof import('../src/hub/hub-panel-codex')
const { handleHub } = require('../src/hub/routes') as typeof import('../src/hub/routes')
const { readIdeas } = require('../src/hub/ideas-file') as typeof import('../src/hub/ideas-file')
Module._load = original

test('binding a Codex handoff moves the original start, budget and pending Stop to the fresh chat', async () => {
  const note = path.join(home, 'handoff.md')
  fs.writeFileSync(note, 'Continue')
  const budget = { autopilot: true as const, maxHours: 3, stopAt: 5 }
  const profile = { plugins: {}, skills: {}, indefinite: 1, budget }
  saveProfile(id, profile)
  assert.equal(await continueInFreshChat({ sessionId: id, name: 'Pilot', cwd: home, branch: 'main', note, ai: 'codex' }, home), true)
  assert.deepEqual(savedProfile(id), profile)
  bindCodexTerminals([{ sessionId: fresh, name: 'Pilot v2', ai: 'codex', cwd: home, updatedAt: Date.now() } as never])
  assert.deepEqual(savedProfile(fresh), profile)
  assert.equal(savedProfile(id)?.indefinite, undefined)
  assert.deepEqual(JSON.parse(fs.readFileSync(INDEFINITE, 'utf8')), { [fresh]: { onAt: 1, ...budget } })
})

test('Codex waits until a pause lifts to send a pending wrap once', async t => {
  const { chats, pause } = state
  t.after(() => { Object.assign(state, { chats, pause }) })
  const chat = { sessionId: fresh, ai: 'codex', cwd: home, status: 'idle', live: true, updatedAt: 10 }
  saveProfile(fresh, { plugins: {}, skills: {}, indefinite: 1, budget: { autopilot: true, stopAt: 5 } })
  Object.assign(state, { chats: [chat], pause: true })
  const panel = codexPanel({
    state: () => ({ closingCodex: new Set(), handedOff: new Set(), codexBusySince: new Map() }) as never,
    store: () => undefined, workspace: () => undefined, pendingWaits: new Map(), refuse: p => p,
    sendToChat: () => true, startWaits() {}, refreshStages() {}, controlsKey: 'c', handedKey: 'h',
  })
  await panel.refreshChats()
  assert.deepEqual(sent, [])
  state.pause = false
  await panel.refreshChats()
  await panel.refreshChats()
  assert.equal(sent.length, 1)
  assert.match(sent[0], /Autopilot is stopping \(stopped by you\)/)
})

test('Autopilot replaces a timer, updates only hours and hands off a pending Stop with the original start', async () => {
  await setLoop(id, { mode: 'timer', everyMin: 30 })
  await setBudget(id, { maxCostUsd: 5, gate: 'make test' })
  const text = await setLoop(id, { mode: 'autopilot', hours: 3 })
  assert.match(text!, /Start round 1 now\.\n\nAutopilot is on \(round 1, 3.0 h left\)/)
  const onAt = savedProfile(id)!.indefinite
  assert.ok(onAt)
  assert.equal(savedProfile(id)!.checkBack, undefined)
  assert.equal(await setLoop(id, { mode: 'autopilot' }), undefined)
  assert.deepEqual(savedProfile(id)!.budget, { maxCostUsd: 5, gate: 'make test', autopilot: true })
  await setLoop(id, { mode: 'autopilot', hours: 8 })
  assert.equal(await setLoop(id, { mode: 'autopilot', stop: true }), undefined)
  const profile = savedProfile(id)!
  const stopAt = profile.budget?.stopAt
  assert.ok(stopAt)
  handoffSettings(id, fresh, profile)
  clearIndefinite(id)
  assert.deepEqual(JSON.parse(fs.readFileSync(INDEFINITE, 'utf8')), { [fresh]: { onAt, autopilot: true, maxHours: 8, maxCostUsd: 5, gate: 'make test', stopAt } })
})

test('Stop wraps an idle chat immediately and Goal clears the Autopilot flags', async () => {
  progress.state = 'idle'
  await setLoop(id, { mode: 'autopilot' })
  assert.match((await setLoop(id, { mode: 'autopilot', stop: true }))!, /Autopilot is stopping \(stopped by you\)/)
  await setLoop(id, { mode: 'goal' })
  assert.ok(savedProfile(id)?.indefinite)
  assert.equal(savedProfile(id)?.budget?.autopilot, undefined)
  assert.equal(savedProfile(id)?.budget?.stopAt, undefined)
})

test('idea_add requires the hub token, defaults to the repo name and updates the board on disk and in memory', async () => {
  const repo = path.join(home, 'demo')
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true })
  const add = (props: object, token = 'tok') => handleHub(hub as never, 'POST', '/hub/idea?token=' + token, JSON.stringify({ cwd: path.join(repo, 'src'), ...props }))
  assert.equal((await add({ title: 'x' }, 'bad'))?.status, 403)
  assert.equal((await add({ title: ' ' }))?.status, 400)
  assert.equal((await add({ title: 'x', note: 1 }))?.status, 400)
  assert.equal((await add({ title: ' Search ', note: 'index', link: 'https://example.org' }))?.status, 200)
  assert.equal(state.ideas.length, 1)
  assert.equal(state.ideas[0].project, 'demo')
  assert.equal(state.ideas[0].title, 'Search')
  assert.equal(state.ideas[0].note, 'index')
  assert.equal(state.ideas[0].link, 'https://example.org')
  await add({ title: 'Sync', project: 'client' })
  assert.equal(state.ideas[0].project, 'client')
  assert.deepEqual(readIdeas(), state.ideas)
})
