import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { Idea } from '../src/hub/types'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-pilot-'))
process.env.HOME = process.env.USERPROFILE = home
process.env.TMPDIR = process.env.TMP = process.env.TEMP = home
// Tests move the clock forward; Codex records older than the last restart are dropped.
Object.assign(require('node:os'), { uptime: () => 86_400 })
after(() => fs.rmSync(home, { recursive: true, force: true }))
const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
const fresh = '1f8fad5b-d9cb-469f-a165-70867728950e'
const progress = { sessionId: id, state: 'working' }
const state = {
  installed: [], chats: [{ sessionId: id, status: 'idle' }], progress: [progress], ideas: [] as Idea[],
  controls: { switchboard: { autoMerge: false }, claude: {} }, signIns: { projects: {}, chrome: [] },
  live: [], projects: [], archive: [], starred: [], pause: false,
}
const hub = {
  get: () => state, set: (patch: object) => Object.assign(state, patch), isToken: (v: string) => v === 'tok',
  takes: () => true, queue: (_id: string, d: { text: string }) => { queued.push(d.text) }, link() {}, trueUp() {}, retryIds: () => [], setCodexWaits() {}, pauseTick() {}, goneDue: () => [], reopening: () => false, noteOpen() {}, waitingFolders: () => [], retrying: () => false,
}
const homed: object[] = []
let homeTakes: boolean | string | Promise<boolean> = false
const sent: string[] = [], queued: string[] = []
const repo = path.join(home, 'project'), tree = path.join(repo, '.claude', 'worktrees', 'fix')
fs.mkdirSync(tree, { recursive: true })
fs.mkdirSync(path.join(repo, '.git'))
let nvidiaKey: string | undefined
const titleAsked: boolean[] = []
let codexBin: string | undefined = 'codex'
const launched: { cwd: string; command: string; args?: string[]; name: string; prefix: string; env: Record<string, string> }[] = [], cleaned: string[] = [], keys: string[] = [], notices: string[] = []
let listed = new Set<string>()
let shellPid: number | undefined, closeShell: (() => void) | undefined, lastTerm: unknown
const Module = require('module') as { _load: (...args: any[]) => any }
const original = Module._load
let main: Parameters<typeof import('../src/hub/hub-panel-codex').codexPanel>[0]
const stubbed = Module._load = function (name, ...args) {
  if (name === 'vscode') return { window: { showWarningMessage: (m: string) => { notices.push(m) }, setStatusBarMessage() {} }, workspace: { isTrusted: true, workspaceFolders: [{ uri: { fsPath: repo } }] } }
  if (name === './dev' && args[0].filename.endsWith('hub-panel.ts')) return { sendHome: async (_: string, m: object) => { homed.push(m); return homeTakes }, readWindows: () => [], needsWindow: () => false, NEW_CHAT_MS: 85_000 }
  if (name === './hub-service') return { hub }
  if (name === './hub-panel-codex') {
    const mod = original.call(this, name, ...args)
    return { ...mod, codexPanel: (d: typeof main) => { main = d; return mod.codexPanel(d) } }
  }
  if (name === './actions' && args[0].filename.endsWith('hub-panel.ts')) return { ...original.call(this, name, ...args), sendToCodex: async (_chat: unknown, text: string) => { sent.push(text) } }
  const panel = args[0].filename.endsWith('hub-panel-codex.ts')
  if (!panel && !args[0].filename.endsWith('actions.ts')) return original.call(this, name, ...args)
  if (name === './keys') return { keyStore: () => ({ get: (name: string) => name === 'NVIDIA_API_KEY' ? nvidiaKey : undefined }) }
  if (name === './title') return { titleFor: async (_goal: string, ask?: unknown) => { titleAsked.push(!!ask); return 'Fix' } }
  if (name === './git') return { ...original.call(this, name, ...args),
    addWorktree: async () => ({ ok: true, dir: tree }), cleanWorktree: async (w: string) => { cleaned.push(w); return true } }
  if (name === './ais') return { ...original.call(this, name, ...args), codexReady: async () => undefined, cliPath: async () => { if (codexBin === 'throws') throw Error('gone'); return codexBin }, readAis: async (open: Set<string>) => { listed = open; return { chats: state.chats } } }
  if (name === './terminals') return {
    openChatTerminal: ({ cwd, name, env, shellPath, shellArgs }: { cwd: string; name: string; env: Record<string, string>; shellPath?: string; shellArgs?: string[] }, prefix: string, chat?: string) => {
      const launch = { cwd, name, env, prefix, args: shellArgs, command: [shellPath, ...shellArgs ?? []].filter(Boolean).join(' ') }
      launched.push(launch)
      const term = { show() {}, sendText(s: string) { const file = /^\. '(.+\.sh)'$/.exec(s)?.[1]; launch.command = file ? fs.readFileSync(file, 'utf8') : s; keys.push(s) }, processId: Promise.resolve(shellPid), exitStatus: undefined as unknown, chat }
      closeShell = () => { term.exitStatus = { code: 0 }; lastTerm = term }
      return term
    }, tags: { host() {}, ourOf() {}, chatOf: (t: { chat?: string }) => t.chat },
    syncTerminals: async () => {}, revivedChats: async () => [],
  }
  if (!panel) return original.call(this, name, ...args)
  if (name === './reap') return { rememberChats: async () => {} }
  if (name === './devcontainer') return { sweepContainers: async () => [] }
  if (name === './learn') return { learnTick() {}, usageOk: () => false }
  if (name === './memory-pressure') return { readMemoryPressure: async () => undefined }
  if (name === './actions') return { ...original.call(this, name, ...args), codexTied: () => true, sendToCodex: async (_chat: unknown, text: string) => { sent.push(text) } }
  return original.call(this, name, ...args)
}
const { newChat, resumeChat, setLoop, setBudget, continueInFreshChat, bindCodexTerminals, sendToCodex, answerInCodex, sendToContainer } = require('../src/hub/actions') as typeof import('../src/hub/actions')
const { savedProfile, saveProfile, handoffSettings, clearIndefinite, INDEFINITE } = require('../src/hub/tools') as typeof import('../src/hub/tools')
const { codexPanel, liveWorktree } = require('../src/hub/hub-panel-codex') as typeof import('../src/hub/hub-panel-codex')
const { handleHub } = require('../src/hub/routes') as typeof import('../src/hub/routes')
const { readIdeas } = require('../src/hub/ideas-file') as typeof import('../src/hub/ideas-file')
const { rulesState } = require('../src/hub/rules') as typeof import('../src/hub/rules')
const { handleHubMessage, typedLoop } = require('../src/hub/hub-panel') as typeof import('../src/hub/hub-panel')
const { codexRow, codexFiles } = require('../src/hub/ais') as typeof import('../src/hub/ais')
const { transcriptOf } = require('../src/hub/sessions') as typeof import('../src/hub/sessions')
const { readSmartRows } = require('../src/hub/smart-select') as typeof import('../src/hub/smart-select')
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

test('a stop typed in the terminal goes with a handoff', async () => {
  const note = path.join(home, 'handoff2.md')
  fs.writeFileSync(note, 'Continue')
  saveProfile(id, { plugins: {}, skills: {}, indefinite: 1, budget: { autopilot: true } })
  assert.equal(await continueInFreshChat({ sessionId: id, name: 'Pilot', cwd: home, branch: 'main', note, ai: 'codex', stopping: true }, home), true)
  assert.ok(savedProfile(id)?.budget?.stopAt)
  clearIndefinite(id)
})

test('Main AI saves Claude or Codex, refuses the rest, and null clears it', () => {
  const set = (value: string | null) => { handleHubMessage({ type: 'hub-switchboard', key: 'mainAi', value } as never); return (state.controls as { switchboard: { mainAi?: string } }).switchboard.mainAi }
  assert.equal(set('claude'), 'claude')
  assert.equal(set('codex'), 'codex')
  assert.equal(set('hermes'), 'codex')
  assert.equal(set(null), undefined)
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

test('a check-back the chat turned down does not count as one of its sends', async t => {
  const { chats } = state, id = '4c0e7a52-93b1-4d0f-8a66-1f2b3c4d5e6f', text = 'Watch tests'
  t.after(() => { state.chats = chats })
  saveProfile(id, { plugins: {}, skills: {}, checkBack: { everyMin: 10, count: 0, text } })
  Object.assign(state, { chats: [{ sessionId: id, ai: 'claude', cwd: home, status: 'idle', live: true, takes: true, updatedAt: 10 }] })
  const said: string[] = []
  const panel = codexPanel({
    state: () => ({ closingCodex: new Set(), handedOff: new Set(), codexBusySince: new Map() }) as never,
    store: () => undefined, workspace: () => undefined, pendingWaits: new Map(), refuse: p => p,
    sendToChat: (_, m) => { said.push(m); return true }, startWaits() {}, refreshStages() {}, controlsKey: 'c', handedKey: 'h',
  })
  const count = () => savedProfile(id)!.checkBack!.count
  await panel.refreshChats()
  assert.deepEqual([said, count()], [[text], 1])
  const drop = { sessionId: id, text, why: 'the chat was stopped with Esc', at: 1 }
  panel.checkBackDropped({ ...drop, text: 'a message of mine' })
  assert.equal(count(), 1)
  panel.checkBackDropped(drop)
  panel.checkBackDropped(drop)
  assert.equal(count(), 0)
})

test('a full Codex chat approved in another window gets no fresh chat', async t => {
  const { recordArchive, removeArchive } = require('../src/hub/chains') as typeof import('../src/hub/chains')
  const { chats } = state
  t.after(() => { state.chats = chats; removeArchive('full') })
  const chat = { sessionId: 'full', ai: 'codex', name: 'Full', cwd: home, status: 'idle', live: true, updatedAt: Date.now(), fill: 0.95 }
  Object.assign(state, { chats: [chat] })
  const handedOff = new Set<string>()
  let waits: unknown[] = []
  Object.assign(hub, { dropRetry() {}, setCodexWaits: (w: unknown[]) => { waits = w } })
  const panel = codexPanel({
    state: () => ({ closingCodex: new Set(), handedOff, codexBusySince: new Map() }) as never,
    store: () => undefined, workspace: () => home, pendingWaits: new Map(), refuse: p => p,
    sendToChat: () => true, startWaits() {}, refreshStages() {}, controlsKey: 'c', handedKey: 'h',
  })
  // On disk only: this window's own list has not been read since.
  recordArchive({ sessionId: 'full', ai: 'codex', name: 'Full', origin: 'Full', version: 1, cwd: home, project: 'x', archivedAt: 1, approvedAt: 1 })
  await panel.refreshChats()
  assert.deepEqual([...handedOff], [])
  state.chats = [{ ...chat, status: 'busy' }]
  await panel.refreshChats()
  assert.deepEqual(waits, [])
  state.chats = [chat]
  removeArchive('full')
  await panel.refreshChats()
  assert.deepEqual([...handedOff], ['full'])
})

test('a full Codex chat whose fresh chat cannot start is handed off again later', async t => {
  const { chats } = state
  t.after(() => { state.chats = chats; codexBin = 'codex' })
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  codexBin = undefined
  const chat = () => ({ sessionId: 'full-stuck', ai: 'codex', name: 'Full', cwd: home, status: 'idle', live: true, updatedAt: now, fill: 0.95 })
  const handedOff = new Set<string>(), saved: string[][] = []
  Object.assign(hub, { dropRetry() {}, setCodexWaits() {} })
  const panel = codexPanel({
    state: () => ({ closingCodex: new Set(), handedOff, codexBusySince: new Map() }) as never,
    store: () => ({ get: () => undefined, update: async (_: string, v: string[]) => { saved.push(v) } }) as never, workspace: () => home, pendingWaits: new Map(), refuse: p => p,
    sendToChat: () => true, startWaits() {}, refreshStages() {}, controlsKey: 'c', handedKey: 'h',
  })
  const n = launched.length, told = notices.length
  for (let i = 0; i < 3; i++) { state.chats = [chat()]; await panel.refreshChats() }
  assert.equal(launched.length, n)
  assert.equal(notices.length, told + 1)
  assert.deepEqual([...handedOff], [])
  assert.deepEqual(saved.at(-1), [])
  // A start that throws is tried again too.
  codexBin = 'throws'
  now += 3 * 60_000
  state.chats = [chat()]
  await panel.refreshChats()
  assert.deepEqual([...handedOff], [])
  assert.deepEqual(saved.at(-1), [])
  codexBin = 'codex'
  now += 3 * 60_000
  state.chats = [chat()]
  await panel.refreshChats()
  assert.equal(launched.length, n + 1)
  assert.deepEqual([...handedOff], ['full-stuck'])
})

test('a full Nemotron chat that cannot start is handed off again later', async t => {
  const { chats } = state
  t.after(() => { state.chats = chats; nvidiaKey = undefined })
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  nvidiaKey = undefined
  const chat = () => ({ sessionId: 'full-nemo', ai: 'codex', nemotron: 'nvidia:nemotron-test', name: 'Full', cwd: home, status: 'idle', live: true, updatedAt: now, fill: 0.95 })
  const handedOff = new Set<string>(), saved: string[][] = []
  Object.assign(hub, { dropRetry() {}, setCodexWaits() {} })
  const panel = codexPanel({
    state: () => ({ closingCodex: new Set(), handedOff, codexBusySince: new Map() }) as never,
    store: () => ({ get: () => undefined, update: async (_: string, v: string[]) => { saved.push(v) } }) as never, workspace: () => home, pendingWaits: new Map(), refuse: p => p,
    sendToChat: () => true, startWaits() {}, refreshStages() {}, controlsKey: 'c', handedKey: 'h',
  })
  const n = launched.length, told = notices.length
  for (let i = 0; i < 3; i++) { state.chats = [chat()]; await panel.refreshChats() }
  assert.equal(launched.length, n)
  assert.equal(notices.length, told + 1)
  assert.deepEqual([...handedOff], [])
  assert.deepEqual(saved.at(-1), [])
  nvidiaKey = 'saved'
  now += 3 * 60_000
  state.chats = [chat()]
  await panel.refreshChats()
  assert.equal(launched.length, n + 1)
  assert.deepEqual([...handedOff], ['full-nemo'])
})

test('Autopilot replaces a timer, updates only hours and hands off a pending Stop with the original start', async () => {
  await setLoop(id, { mode: 'timer', everyMin: 30 })
  await setBudget(id, { maxCostUsd: 5, gate: 'make test' })
  const text = await setLoop(id, { mode: 'autopilot', hours: 3 })
  const onAt = savedProfile(id)!.indefinite
  assert.match(text!, /Start round 1 now\.\n\nAutopilot is on \(round 1, 3.0 h left\)/)
  assert.ok(text!.includes(`run-${onAt}.json`))
  assert.ok(onAt)
  assert.equal(savedProfile(id)!.checkBack, undefined)
  assert.equal(await setLoop(id, { mode: 'autopilot' }), undefined)
  const { setAt, ...budget } = savedProfile(id)!.budget!
  assert.ok(setAt! >= onAt)
  assert.deepEqual(budget, { maxCostUsd: 5, gate: 'make test', autopilot: true })
  await setLoop(id, { mode: 'autopilot', hours: 8 })
  assert.equal(await setLoop(id, { mode: 'autopilot', stop: true }), undefined)
  const profile = savedProfile(id)!
  const { stopAt, maxHours, setAt: changed } = profile.budget!
  assert.ok(stopAt)
  handoffSettings(id, fresh, profile)
  clearIndefinite(id)
  assert.deepEqual(JSON.parse(fs.readFileSync(INDEFINITE, 'utf8')), { [fresh]: { onAt, autopilot: true, maxHours, maxCostUsd: 5, gate: 'make test', stopAt, setAt: changed } })
})

test('A time named while Autopilot runs counts from now, more adds to it, and both take back a pending Stop', async t => {
  const H = 3_600_000, start = Date.now()
  await setLoop(id, { mode: 'turn' })
  await setLoop(id, { mode: 'autopilot', hours: 3 })
  t.mock.method(Date, 'now', () => start + 2 * H)
  await setLoop(id, { mode: 'autopilot', stop: true })
  assert.ok(savedProfile(id)!.budget?.stopAt)
  assert.equal(await setLoop(id, { mode: 'autopilot', hours: 5 }), undefined)
  assert.ok(Math.abs(savedProfile(id)!.budget!.maxHours! - 7) < 0.02)
  assert.equal(savedProfile(id)!.budget?.stopAt, undefined)
  await setLoop(id, { mode: 'autopilot', hours: 2, more: true })
  assert.ok(Math.abs(savedProfile(id)!.budget!.maxHours! - 9) < 0.03)
  assert.ok(savedProfile(id)!.indefinite! <= start + 1000)
  await setLoop(id, { mode: 'turn' })
})

test('2 more hours adds two, from the message box or typed in the terminal', async t => {
  const { chats } = state
  t.after(() => { state.chats = chats })
  const chat = { sessionId: id, cwd: repo, status: 'busy', live: true }
  Object.assign(state, { chats: [chat] })
  const file = transcriptOf(chat), hours = () => Math.round(savedProfile(id)!.budget!.maxHours!)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const prompt = (kind: string) => {
    fs.appendFileSync(file, `${JSON.stringify({ type: 'user', uuid: randomUUID(), timestamp: new Date().toISOString(), origin: { kind }, message: { content: '2 more hours' } })}\n`)
    typedLoop({ session_id: id, hook_event_name: 'UserPromptSubmit', prompt: '2 more hours' })
  }
  await setLoop(id, { mode: 'turn' })
  await setLoop(id, { mode: 'autopilot', hours: 3 })
  fs.writeFileSync(file, `${JSON.stringify({ type: 'assistant', message: { content: [] } })}\n`)
  handleHubMessage({ type: 'hub-loop', sessionId: id, loop: { mode: 'autopilot', hours: 2, more: true } } as never)
  prompt('plugin')
  await new Promise(r => setTimeout(r, 1_500))
  assert.equal(hours(), 5)
  prompt('human')
  for (let i = 0; i < 100 && hours() === 5; i++) await new Promise(r => setTimeout(r, 100))
  assert.equal(hours(), 7)
  await setLoop(id, { mode: 'turn' })
})

test("a loop switched on mid-turn starts at the turn's end, with no first-round text left over for after its last round", async t => {
  const { chats } = state, was = progress.state
  const turns = async (n: number) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)) }
  const wait = async (ms: number) => { await turns(20); t.mock.timers.tick(ms); await turns(500) }
  // The status file is read from disk, so a slow disk needs more turns than a fixed count.
  const text = async () => { for (const end = performance.now() + 5_000; !queued.length && performance.now() < end;) await turns(1) }
  // Claude Code's own status, read fresh: the rows above can be seconds old.
  const row = path.join(home, '.claude', 'sessions', `${process.pid}.json`)
  const status = (s: string) => { fs.mkdirSync(path.dirname(row), { recursive: true }); fs.writeFileSync(row, JSON.stringify({ pid: process.pid, sessionId: id, cwd: repo, status: s })) }
  t.after(async () => { fs.rmSync(row, { force: true }); state.chats = chats; progress.state = was; await setLoop(id, { mode: 'turn' }) })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  Object.assign(state, { chats: [{ sessionId: id, cwd: repo, status: 'idle', live: true }] })
  const start = async (loop: object, at: string) => { await setLoop(id, { mode: 'turn' }); queued.length = 0; progress.state = at; handleHubMessage({ type: 'hub-loop', sessionId: id, loop } as never); await wait(0) }

  await start({ mode: 'autopilot', hours: 3 }, 'idle')
  assert.equal(queued.length, 1)
  status('busy')
  await start({ mode: 'autopilot', hours: 3 }, 'working')
  await wait(10_000)
  assert.deepEqual(queued, [])
  // The turn ended just before the loop was on, so no round came.
  await start({ mode: 'autopilot', hours: 3 }, 'working')
  status('idle')
  await wait(10_000)
  await text()
  assert.match(queued[0], /Start round 1 now/)
  // Off and on again meanwhile: only the last one's text.
  await start({ mode: 'autopilot', hours: 3 }, 'working')
  await start({ mode: 'autopilot', hours: 1 }, 'working')
  await wait(10_000)
  await text()
  await turns(500)
  assert.equal(queued.length, 1)
  // Switched off again meanwhile.
  await start({ mode: 'autopilot', hours: 3 }, 'working')
  await setLoop(id, { mode: 'turn' })
  await wait(10_000)
  assert.deepEqual(queued, [])
  // The goal itself is in this text.
  await start({ mode: 'goal', doneWhen: 'tests pass' }, 'working')
  assert.match(queued[0], /tests pass/)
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

test('switched off, Autopilot finishes its item first; End now does not wait; a Goal loop gets one finishing turn', async t => {
  const { chats } = state, was = progress.state
  t.after(async () => { state.chats = chats; progress.state = was; await setLoop(id, { mode: 'turn' }) })
  const loop = async (l: object) => { handleHubMessage({ type: 'hub-loop', sessionId: id, loop: l } as never); await new Promise(r => setTimeout(r, 50)) }
  const begin = async (l: Parameters<typeof setLoop>[1], at: string, live = true) => { Object.assign(state, { chats: [{ sessionId: id, cwd: repo, status: at === 'idle' ? 'idle' : 'busy', live }] }); progress.state = at; await setLoop(id, { mode: 'turn' }); await setLoop(id, l); queued.length = 0 }

  await begin({ mode: 'autopilot', hours: 3 }, 'working')
  await loop({ mode: 'turn' })
  const stopAt = savedProfile(id)?.budget?.stopAt
  assert.ok(savedProfile(id)?.indefinite && stopAt)
  assert.deepEqual(queued, [])
  // Off twice changes nothing.
  await loop({ mode: 'turn' })
  assert.equal(savedProfile(id)?.budget?.stopAt, stopAt)
  await loop({ mode: 'turn', now: true })
  assert.equal(savedProfile(id)?.indefinite, undefined)
  assert.deepEqual(queued, [])

  await begin({ mode: 'autopilot', hours: 3 }, 'idle')
  await loop({ mode: 'turn' })
  assert.match(queued[0], /Autopilot is stopping \(stopped by you\)/)

  // Nothing would ever finish it.
  await begin({ mode: 'autopilot', hours: 3 }, 'idle', false)
  await loop({ mode: 'turn' })
  assert.equal(savedProfile(id)?.indefinite, undefined)

  // Another window holds it: that one gets the command and this one leaves the chat alone.
  homeTakes = true
  homed.length = 0
  const takes = hub.takes
  hub.takes = () => false
  await begin({ mode: 'autopilot', hours: 3 }, 'idle')
  await loop({ mode: 'turn' })
  assert.deepEqual(homed, [{ type: 'hub-loop', sessionId: id, loop: { mode: 'turn' } }])
  assert.ok(savedProfile(id)?.indefinite && !savedProfile(id)?.budget?.stopAt)
  await begin({ mode: 'goal' }, 'working')
  await loop({ mode: 'turn' })
  assert.equal(homed.length, 2)
  assert.ok(savedProfile(id)?.indefinite)
  await begin({ mode: 'autopilot', hours: 3 }, 'idle')
  homeTakes = false
  // No window can type to this Codex chat, so no wrap-up would ever go out.
  Object.assign(state.chats[0], { ai: 'codex', status: 'busy' })
  await loop({ mode: 'autopilot', stop: true })
  assert.equal(savedProfile(id)?.indefinite, undefined)
  hub.takes = takes

  await begin({ mode: 'autopilot', hours: 3 }, 'working')
  await loop({ mode: 'timer', everyMin: 30 })
  assert.match(queued[0], /Finish the item you were on/)
  assert.ok(savedProfile(id)?.checkBack)

  await begin({ mode: 'goal' }, 'working')
  await loop({ mode: 'turn' })
  assert.equal(queued.length, 1)
  assert.match(queued[0], /Finish the item you were on/)
  assert.equal(savedProfile(id)?.indefinite, undefined)

  await begin({ mode: 'goal' }, 'idle')
  await loop({ mode: 'turn' })
  assert.deepEqual(queued, [])
})

test('Codex gets a second wrap-up when the first turn ended without the closing line', async t => {
  const { chats, pause } = state
  t.after(() => { Object.assign(state, { chats, pause }); clearIndefinite(fresh) })
  const row = (updatedAt: number) => [{ sessionId: fresh, ai: 'codex', cwd: home, status: 'idle', live: true, updatedAt }]
  saveProfile(fresh, { plugins: {}, skills: {}, indefinite: 2, budget: { autopilot: true, stopAt: 5 } })
  Object.assign(state, { chats: row(20), pause: false })
  const panel = codexPanel({
    state: () => ({ closingCodex: new Set(), handedOff: new Set(), codexBusySince: new Map() }) as never,
    store: () => undefined, workspace: () => undefined, pendingWaits: new Map(), refuse: p => p,
    sendToChat: () => true, startWaits() {}, refreshStages() {}, controlsKey: 'c', handedKey: 'h',
  })
  sent.length = 0
  const poll = async () => { await panel.refreshChats(); await new Promise(r => setTimeout(r, 30)) }
  await poll()
  await poll()
  state.chats = row(30) as never
  await poll()
  assert.equal(sent.length, 2)
  assert.match(sent[0], /Autopilot is stopping/)
  assert.match(sent[1], /Autopilot is still stopping/)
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
  Object.assign(state, { projects: [{ name: 'Demo', path: repo }], chats: [{ sessionId: 's1', name: 'Search work' }] })
  await add({ title: 'Filters', session: 's1' })
  assert.deepEqual([state.ideas[0].project, state.ideas[0].from], [repo, 'Search work'])
  await add({ title: 'Badges', project: 'demo' })
  assert.deepEqual([state.ideas[0].project, state.ideas[0].from], [repo, undefined])
  assert.equal((await add({ title: 'x', session: 1 }))?.status, 400)
})

const startPanel = (pendingWaits = new Map()) => codexPanel({
  state: () => ({ closingCodex: new Set(), handedOff: new Set(), codexBusySince: new Map() }) as never,
  store: () => undefined, workspace: () => undefined, pendingWaits, refuse: p => p,
  sendToChat: () => true, startWaits() {}, refreshStages() {}, controlsKey: 'c', handedKey: 'h',
})

test('Codex uses a supplied worktree and trusts it on start and resume', async () => {
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], starred: [] })
  assert.equal(await newChat(repo, 'Fix', false, undefined, 'codex', undefined, undefined, false, undefined, undefined, undefined, tree, { auto: false }), undefined)
  assert.equal(await resumeChat(id, 'codex', undefined, tree), undefined)
  for (const { cwd, command } of launched.slice(-2)) {
    assert.equal(cwd, tree)
    assert.match(command, /projects=.*trust_level="trusted"/)
    assert.match(command, /check_for_update_on_startup=false/)
  }
})

test('a quiet Codex rollout with an open terminal holds the tree through the idle sweep', async t => {
  const now = Date.now()
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [{ sessionId: fresh, cwd: tree, ai: 'codex', live: false, updatedAt: now }] })
  const panel = startPanel()
  await panel.refreshChats()
  t.mock.method(Date, 'now', () => now + 11 * 60_000)
  await panel.refreshChats()
  assert.deepEqual(cleaned, [])
})

test('an open Codex terminal holds a worktree after its rollout drops out of the recent list', async t => {
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [], starred: [] })
  assert.equal(await resumeChat(id, 'codex', undefined, tree), undefined)
  assert.ok(liveWorktree([])(fs.realpathSync.native(tree)))
  const panel = startPanel(), now = Date.now()
  await panel.refreshChats()
  t.mock.method(Date, 'now', () => now + 11 * 60_000)
  await panel.refreshChats()
  assert.deepEqual(cleaned, [])
})

/** A second window, or this one after a reload: the same modules with empty memory. */
function otherWindow() {
  for (const f of ['actions', 'hub-panel-codex']) delete require.cache[require.resolve('../src/hub/' + f)]
  // The harness says every chat is tied to a terminal; a second window holds none.
  Module._load = function (name, ...args) {
    return name === './actions' && args[0].filename.endsWith('hub-panel-codex.ts') ? original.call(this, name, ...args) : stubbed.call(this, name, ...args)
  }
  const panel = require('../src/hub/hub-panel-codex') as typeof import('../src/hub/hub-panel-codex')
  Module._load = original
  return panel
}
const startPanelIn = (w: ReturnType<typeof otherWindow>) => w.codexPanel({
  state: () => ({ closingCodex: new Set(), handedOff: new Set(), codexBusySince: new Map() }) as never, store: () => undefined, pendingWaits: new Map(), workspace: () => repo, refuse: () => '', sendToChat: () => true, startWaits() {}, refreshStages() {}, controlsKey: 'c', handedKey: 'h' })

test('an open Codex terminal holds its worktree from another window until it closes', async t => {
  const { spawn, execFileSync } = require('node:child_process') as typeof import('node:child_process')
  const root = path.join(home, 'held'), wt = path.join(root, '.claude', 'worktrees', 'held')
  const run = (...a: string[]) => execFileSync('git', ['-C', root, '-c', 'user.email=t@t', '-c', 'user.name=t', ...a])
  fs.mkdirSync(root)
  run('init', '-q')
  run('commit', '-q', '--allow-empty', '-m', 'init')
  run('worktree', 'add', '-q', '-b', 'worktree-held', wt)
  const old = new Date(Date.now() - 3_600_000)
  fs.utimesSync(path.join(wt, '.git'), old, old)
  const shell = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'])
  t.after(() => { shell.kill(); shellPid = undefined })
  shellPid = shell.pid
  Object.assign(state, { projects: [{ path: root, name: 'Held' }], chats: [], starred: [], progress: [] })
  assert.equal(await resumeChat(randomUUID(), 'codex', undefined, wt), undefined)
  shellPid = undefined
  const real = fs.realpathSync.native(wt), other = otherWindow(), now = Date.now()
  // Merge back keeps a clean worktree it is told is in use.
  assert.equal(other.repoInUse(wt, []), true)
  assert.equal(other.repoInUse(path.join(home, 'elsewhere'), []), false)
  const link = path.join(home, 'link')
  fs.symlinkSync(wt, link, 'dir')
  assert.equal(other.repoInUse(link, []), true)
  const quiet = [{ sessionId: fresh, cwd: wt, ai: 'codex', live: false, updatedAt: now }]
  let clock = now
  t.mock.method(Date, 'now', () => clock)

  cleaned.length = 0
  for (const chats of [quiet, []]) {
    Object.assign(state, { chats })
    const panel = startPanelIn(otherWindow())
    await panel.refreshChats()
    clock += 11 * 60_000
    await panel.refreshChats()
    assert.deepEqual(cleaned, [])
  }

  fs.writeFileSync(path.join(wt, 'work.txt'), 'x')
  const { gitOp } = require('../src/hub/git') as typeof import('../src/hub/git')
  await gitOp(root, { op: 'merge-all', confirmed: true }, undefined, false, other.liveWorktree(quiet as never))
  assert.ok(fs.existsSync(path.join(wt, 'work.txt')))
  assert.equal(fs.existsSync(path.join(root, 'work.txt')), false)

  const gone = new Promise(resolve => shell.once('exit', resolve))
  shell.kill('SIGKILL')
  await gone
  assert.equal(other.liveWorktree([])(real), false)
  // A Claude chat is judged by its own live flag, as before.
  assert.equal(other.liveWorktree([{ sessionId: id, cwd: wt, live: false } as never])(real), false)
  assert.ok(other.liveWorktree([{ sessionId: id, cwd: wt, live: true } as never])(real))
})

test('a quiet Codex chat still runs while its process does: it gets its timer, and other windows show it running', async t => {
  const { spawn } = require('node:child_process') as typeof import('node:child_process')
  const sessionId = randomUUID(), started = randomUUID(), got: string[] = []
  const shells = [0, 1].map(() => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']))
  const takes = hub.takes as unknown
  t.after(() => { shells.forEach(s => s.kill()); shellPid = undefined; Object.assign(hub, { takes, hook: undefined }) })
  Object.assign(hub, { takes: (c: { live: boolean }) => c.live })
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [], starred: [], progress: [] })
  shellPid = shells[0].pid
  assert.equal(await resumeChat(sessionId, 'codex', undefined, tree), undefined)
  shellPid = shells[1].pid
  assert.equal(await newChat(repo, 'Quiet start', false, undefined, 'codex', undefined, undefined, false, undefined, undefined, undefined, false, { auto: false }), undefined)
  bindCodexTerminals([{ sessionId: started, name: 'Quiet start', ai: 'codex', cwd: repo, live: true, updatedAt: Date.now() } as never])
  await new Promise(resolve => setImmediate(resolve))
  saveProfile(sessionId, { plugins: {}, skills: {}, checkBack: { everyMin: 30, count: 0, text: 'Watch tests' } })
  const now = Date.now(), old = now - 3_600_000, limits: unknown[] = []
  const row = (id: string, cwd: string) => ({ sessionId: id, cwd, ai: 'codex', live: false, status: 'idle', updatedAt: old })
  // Its last turn, long over, ended on the usage limit.
  const file = path.join(home, 'limit.jsonl')
  fs.writeFileSync(file, JSON.stringify({ type: 'event_msg', payload: { type: 'task_complete', error: { message: 'usage limit', codex_error_info: 'usage_limit_exceeded' } } }))
  codexFiles.set(sessionId, file)
  Object.assign(hub, { hook: (p: unknown) => { limits.push(p) } })
  const seen = async (w: Pick<ReturnType<typeof otherWindow>, 'codexPanel'>) => {
    Object.assign(state, { chats: [row(sessionId, tree), row(started, repo), row(randomUUID(), repo)] })
    await w.codexPanel({
      state: () => ({ closingCodex: new Set(), handedOff: new Set(), codexBusySince: new Map() }) as never, store: () => undefined, pendingWaits: new Map(), workspace: () => repo, refuse: () => '',
      sendToChat: (_id, text) => { got.push(text); return true }, startWaits() {}, refreshStages() {}, controlsKey: 'c', handedKey: 'h',
    }).refreshChats()
    await new Promise(resolve => setImmediate(resolve))
    return state.chats.map(c => (c as { live?: boolean }).live)
  }
  assert.deepEqual(await seen({ codexPanel }), [true, true, false])
  assert.deepEqual(got, [], 'the timer counts from when the chat was reopened')
  t.mock.method(Date, 'now', () => now + 31 * 60_000)
  assert.deepEqual(await seen({ codexPanel }), [true, true, false])
  assert.deepEqual(got, ['Watch tests'])
  assert.deepEqual(await seen(otherWindow()), [true, true, false])
  await Promise.all(shells.map(s => new Promise(resolve => { s.once('exit', resolve); s.kill('SIGKILL') })))
  assert.deepEqual(await seen(otherWindow()), [false, false, false])
  assert.deepEqual(limits, [], 'an old limit stop is not handled again')
})

test('a Codex chat whose terminal closed is read once more, so it gets its History row', async () => {
  const sessionId = randomUUID()
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [], starred: [], progress: [] })
  assert.equal(await resumeChat(sessionId, 'codex', undefined, tree), undefined)
  const panel = startPanel()
  closeShell!()
  await panel.refreshChats()
  await panel.refreshChats()
  assert.ok(listed.has(sessionId))
})

for (const reloaded of [false, true]) {
  test('a Codex chat goes to History when its terminal closes' + (reloaded ? ' after a window reload' : ''), async t => {
    const sessionId = randomUUID(), now = Date.now()
    t.after(() => Object.assign(state, { archive: [] }))
    Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [], starred: [], progress: [], archive: [] })
    let clock = now
    t.mock.method(Date, 'now', () => clock)
    const load = () => ({ panel: startPanelIn(otherWindow()), actions: require('../src/hub/actions') as typeof import('../src/hub/actions') })
    let mine = load()
    assert.equal(await mine.actions.resumeChat(sessionId, 'codex', undefined, tree), undefined)
    // Its rollout moved a moment ago, so the raw row still reads as live. A chat in a temp folder is never archived, so not tree.
    const seen = async (w: ReturnType<typeof load>, updatedAt = now) => {
      Object.assign(state, { chats: [{ sessionId, name: 'Fix', cwd: '/Users/k/repo', ai: 'codex', live: true, updatedAt }] })
      await w.panel.refreshChats()
      return [(state.chats[0] as { live?: boolean }).live, (state.archive as { sessionId: string }[]).some(a => a.sessionId === sessionId)]
    }
    assert.deepEqual(await seen(mine), [true, false])
    closeShell!()
    if (reloaded) {
      mine = load()
      assert.deepEqual(await seen(mine), [true, false])
    }
    assert.equal(mine.actions.codexClosed(lastTerm as never), true)
    assert.deepEqual(await seen(mine), [false, true])
    assert.deepEqual(await seen(mine), [false, true], 'the next refresh keeps it there')
    assert.deepEqual(await seen(load()), [false, true], 'another window agrees')
    clock = now + 2 * 60_000
    assert.deepEqual(await seen(mine, clock), [true, false], 'resumed in a terminal of its own')
  })
}

// kept: whether this window, then another one, keeps the row.
for (const [name, hold, kept] of [
  ['drops its progress row, so its worktree goes', {}, [false, false]],
  ['drops its row after Approve too', { approved: true }, [false, false]],
  ['keeps its row and worktree on a usage limit', { limited: true }, [true, true]],
  ['keeps its row and worktree when a Codex pause holds it', { pause: true, retry: true }, [true, true]],
  ['drops its row in its own window during a pause that does not hold it', { pause: true }, [false, true]],
] as [string, { approved?: true; limited?: true; pause?: true; retry?: true }, [boolean, boolean]][]) {
  test('a closed Codex chat ' + name, async t => {
    // Not on disk, and not under the temp folder: such a chat is never archived.
    const sessionId = randomUUID(), wt = '/Users/k/repo/.claude/worktrees/' + sessionId, now = Date.now(), retryIds = hub.retryIds
    t.after(() => { Object.assign(state, { archive: [], progress: [], codexPause: undefined }); Object.assign(hub, { retryIds }) })
    Object.assign(state, {
      projects: [{ path: repo, name: 'Project' }], chats: [], starred: [], codexPause: hold.pause && { chats: [] },
      archive: hold.approved ? [{ sessionId, archivedAt: now }] : [], progress: [{ sessionId, cwd: wt, state: 'idle', roles: [], tasks: [], ...(hold.limited ? { limited: { error: 'rate_limit' } } : {}) }],
    })
    if (hold.retry) Object.assign(hub, { retryIds: () => [sessionId] })
    let clock = now
    t.mock.method(Date, 'now', () => clock)
    const load = () => ({ panel: startPanelIn(otherWindow()), actions: require('../src/hub/actions') as typeof import('../src/hub/actions') })
    const mine = load(), other = load(), rows = state.progress
    const refresh = async (w = mine) => {
      Object.assign(state, { chats: [{ sessionId, name: 'Fix', cwd: wt, ai: 'codex', live: clock - now < 10 * 60_000, updatedAt: now }] })
      await w.panel.refreshChats()
      return state.progress.length === 1
    }
    assert.equal(await mine.actions.resumeChat(sessionId, 'codex', undefined, tree), undefined)
    assert.equal(await refresh(), true, 'an open chat keeps its row')
    closeShell!()
    cleaned.length = 0
    assert.equal(await refresh(), kept[0])
    for (const min of [1, 4, 7]) { clock = now + min * 60_000; await refresh() }
    assert.equal(cleaned.includes(wt), !kept[0])
    // The other windows have their own copy of the row, and no retries of this one.
    Object.assign(state, { progress: rows })
    Object.assign(hub, { retryIds })
    clock = now + 3 * 3_600_000
    assert.equal(await refresh(other), kept[1])
  })
}

test('a Codex record from before a reboot releases its worktree', async t => {
  const wt = path.join(repo, '.claude', 'worktrees', 'boot')
  fs.mkdirSync(wt, { recursive: true })
  shellPid = process.pid
  t.after(() => { shellPid = undefined })
  assert.equal(await resumeChat(randomUUID(), 'codex', undefined, wt), undefined)
  const real = fs.realpathSync.native(wt), other = otherWindow()
  assert.ok(other.liveWorktree([])(real))
  const dir = path.join(home, '.claude', 'switchboard', 'codex-open')
  for (const n of fs.readdirSync(dir)) fs.utimesSync(path.join(dir, n), new Date(0), new Date(0))
  assert.equal(other.liveWorktree([])(real), false)
})

test('a Codex chat starts and resumes with its folder trusted and no update screen, unless Ask is on', async () => {
  const { ask } = require('../src/hub/projects') as typeof import('../src/hub/projects')
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], starred: [] })
  const run = async () => {
    launched.length = 0
    assert.equal(await newChat(repo, 'Fix', false, undefined, 'codex', undefined, undefined, false, undefined, undefined, undefined, false, { auto: false }), undefined)
    assert.equal(await resumeChat(id, 'codex', undefined, repo), undefined)
    assert.equal(launched.length, 2)
    return launched.map(l => l.command)
  }
  for (const command of await run()) {
    assert.match(command, /projects=.*trust_level="trusted"/)
    assert.match(command, /check_for_update_on_startup=false/)
  }
  ask.codexMode = 'ask'
  try { for (const command of await run()) assert.doesNotMatch(command, /projects=/) } finally { ask.codexMode = 'bypass' }
})

test('a Codex chat asked for a separate copy starts in its own worktree', async () => {
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [], starred: [] })
  const n = launched.length
  handleHubMessage({ type: 'hub-new-chat', path: repo, text: 'Fix', remote: false, ai: 'codex', auto: false, worktree: true })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(launched.slice(n).map(l => l.cwd), [tree])
})

test('a damaged Codex record keeps every worktree and the chat list still refreshes', async t => {
  const other = otherWindow(), now = Date.now(), file = path.join(home, '.claude', 'switchboard', 'codex-open', process.pid + '.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  t.after(() => fs.rmSync(file, { force: true }))
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [], starred: [], progress: [] })
  for (const damaged of ['null', '{}', '{']) {
    fs.writeFileSync(file, damaged)
    assert.equal(other.liveWorktree([])(tree), true)
    assert.equal(other.repoInUse(repo, []), true)
  }
  cleaned.length = 0
  const panel = startPanelIn(other)
  await panel.refreshChats()
  t.mock.method(Date, 'now', () => now + 11 * 60_000)
  await panel.refreshChats()
  assert.deepEqual(cleaned, [])
})

test('the cleanup leaves a worktree a chat is just starting in', async t => {
  const now = Date.now(), mark = path.join(tree, '.git'), panel = startPanelIn(otherWindow())
  fs.writeFileSync(mark, 'gitdir: x')
  t.after(() => fs.rmSync(mark))
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [], starred: [], progress: [] })
  let clock = now
  t.mock.method(Date, 'now', () => clock)
  cleaned.length = 0
  await panel.refreshChats()
  const later = async (min: number, claimed: number) => {
    clock = now + min * 60_000
    fs.utimesSync(mark, (now + claimed * 60_000) / 1000, (now + claimed * 60_000) / 1000)
    await panel.refreshChats()
    return cleaned.filter(w => w === fs.realpathSync.native(tree)).length
  }
  assert.equal(await later(11, 11), 0)
  await panel.refreshChats()
  assert.equal(await later(22, 11), 1)
})

for (const loop of [{ mode: 'goal', doneWhen: 'Green' }, { mode: 'timer', everyMin: 30, text: 'Watch tests' }, { mode: 'autopilot', hours: 3 }] as const) {
  test('New Codex chat ties waits and ' + loop.mode + ' to the rollout in its worktree once', async t => {
    if (loop.mode === 'timer') {
      rulesState.ready.codex = false
      t.after(() => { rulesState.ready.codex = true })
    }
    const sessionId = randomUUID(), waits = new Map()
    Object.assign(state, { projects: [{ path: repo, name: 'Project' }] })
    const n = launched.length
    handleHubMessage({ type: 'hub-new-chat', path: repo, text: 'Fix', remote: false, ai: 'codex', auto: false, worktree: true, waitOn: [id], loop, smartLoop: { task: 'fix', pick: loop.mode, why: 'test' } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(launched.length, n + 1)
    const { cwd, command } = launched[n]
    assert.equal(cwd, tree)
    const file = command.match(/cat '([^']+)'/)?.[1]
    const message = file ? fs.readFileSync(file, 'utf8') : command.slice(command.indexOf('Fix'))
    if (loop.mode === 'timer') assert.doesNotMatch(message, /Watch tests/)
    else assert.match(message, loop.mode === 'goal' ? /Green/ : /Start round 1 now/)
    assert.equal(savedProfile(sessionId), undefined)
    const chat = codexRow([JSON.stringify({ type: 'session_meta', payload: { id: sessionId, cwd } }), JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message } })], Date.now())
    assert.ok(chat)
    Object.assign(state, { chats: [chat] })
    const panel = startPanel(waits)
    await panel.refreshChats()
    await panel.refreshChats()
    assert.deepEqual(waits.get(sessionId)?.on, [id])
    assert.equal((await readSmartRows()).filter(r => r.session === sessionId && r.kind === 'loop').length, 1)
    const profile = savedProfile(sessionId)
    if (loop.mode === 'timer') assert.deepEqual(profile?.checkBack, { everyMin: 30, count: 0, text: 'Watch tests' })
    else assert.ok(profile?.indefinite)
    if (loop.mode === 'autopilot') assert.deepEqual(profile?.budget, { maxHours: 3, autopilot: true })
  })
}

test('a wait survives a rollout that appears before the Codex screen accepts input', async t => {
  const sessionId = randomUUID(), now = Date.now()
  let clock = now
  t.mock.method(Date, 'now', () => clock)
  Object.assign(state, { chats: [{ sessionId, cwd: tree, ai: 'codex', live: true, takes: true }, { sessionId: id, live: true }], links: [], starred: [] })
  assert.equal(await resumeChat(sessionId, 'codex'), undefined)
  main.pendingWaits.set(sessionId, { on: [id], at: now })
  main.startWaits()
  assert.ok(main.pendingWaits.has(sessionId))
  clock += 4000
  main.startWaits()
  assert.equal(main.pendingWaits.has(sessionId), false)
  assert.match(sent.at(-1)!, /Call chats_wait/)
})

test('a Codex timer text is the first prompt only when there is no message', async () => {
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }] })
  const first = async (text: string) => {
    const n = launched.length
    handleHubMessage({ type: 'hub-new-chat', path: repo, text, remote: false, ai: 'codex', auto: false, worktree: true, loop: { mode: 'timer', everyMin: 30, text: 'fix teh tests' } })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(launched.length, n + 1)
    const file = launched[n].command.match(/cat '([^']+)'/)?.[1]
    return file ? fs.readFileSync(file, 'utf8') : launched[n].command
  }
  assert.doesNotMatch(await first('Fix the tests'), /teh/)
  assert.match(await first(''), /fix teh tests/)
})

test('two Codex chats whose messages share the first 60 characters both keep their group', async () => {
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }] })
  const start = 'Fix the login page so that the session survives a reload and ', rows = []
  for (const [i, end] of ['logs out', 'stays in'].entries()) {
    const sessionId = randomUUID()
    assert.equal(await newChat(repo, start + end, false, undefined, 'codex', undefined, undefined, false, undefined, 'g' + i, undefined, tree, { auto: false }), undefined)
    rows.push(codexRow([JSON.stringify({ type: 'session_meta', payload: { id: sessionId, cwd: tree } }), JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: start + end } })], Date.now())!)
  }
  bindCodexTerminals(rows)
  const { readGroups } = require('../src/hub/split') as typeof import('../src/hub/split')
  assert.deepEqual(rows.map(r => readGroups()[r.sessionId]), ['g0', 'g1'])
})

test('two messages typed into Codex in a row each get their own Tab', async t => {
  const sessionId = randomUUID(), now = Date.now()
  assert.equal(await resumeChat(sessionId, 'codex', undefined, tree), undefined)
  t.mock.method(Date, 'now', () => now + 60_000)
  const chat = { sessionId, cwd: tree, ai: 'codex', live: true } as never
  keys.length = 0
  assert.deepEqual(await Promise.all([sendToCodex(chat, 'one'), sendToCodex(chat, 'two')]), [undefined, undefined])
  await new Promise(resolve => setTimeout(resolve, 700))
  assert.deepEqual(keys.map(k => k === '\t' ? 'tab' : k.includes('one') ? 'one' : 'two'), ['one', 'tab', 'two', 'tab'])
})

const codexChat = async (t: { mock: typeof import('node:test').mock }) => {
  const sessionId = randomUUID(), now = Date.now()
  Object.assign(state, { chats: [], starred: [], progress: [] })
  assert.equal(await resumeChat(sessionId, 'codex', undefined, tree), undefined)
  t.mock.method(Date, 'now', () => now + 60_000)
  keys.length = 0
  return { sessionId, cwd: tree, ai: 'codex', live: true } as never as Parameters<typeof sendToCodex>[0]
}

test('a message to Codex is sent with Tab: Enter would approve a command it is asking about', async t => {
  const chat = await codexChat(t)
  assert.equal(await sendToCodex(chat, 'see @README'), undefined)
  await new Promise(resolve => setTimeout(resolve, 300))
  // The last space closes the /command and @file menus, which take Tab for themselves.
  assert.deepEqual([...keys], ['\x1b[200~see @README \x1b[201~', '\t'])
})

test('a message to Codex is refused while its permission prompt is open', async t => {
  const chat = await codexChat(t)
  const ask = { id: 'a', kind: 'permission', codex: true, tool: 'shell', options: ['Yes', 'No'] }
  Object.assign(state, { progress: [{ sessionId: chat.sessionId, state: 'waiting', ask }] })
  assert.match(await sendToCodex(chat, 'just a note') ?? '', /answer/i)
  // A question asked over the hub leaves the terminal free.
  Object.assign(state, { progress: [{ sessionId: chat.sessionId, state: 'waiting', ask: { ...ask, codex: undefined, kind: 'question', via: 'hub' } }] })
  assert.equal(await sendToCodex(chat, 'another note'), undefined)
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.equal(keys.filter(k => k.includes('just a note')).length, 0)
  assert.equal(keys.length, 2)
})

test('a message to Codex that starts with ! stays a message: Codex would run it as a shell command', async t => {
  const chat = await codexChat(t)
  assert.equal(await sendToCodex(chat, '!rm notes.txt'), undefined)
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.deepEqual([...keys], ['\x1b[200~ !rm notes.txt \x1b[201~', '\t'])
})

test('a /name goes to Codex as a message unless Codex runs it without opening a screen', async t => {
  const chat = await codexChat(t)
  for (const text of ['/aar this chat', '/code-review', '/planner', '/status', '/review', '/new', '/goal edit', '/compact', '/review the diff', '/goal ship it']) assert.equal(await sendToCodex(chat, text), undefined)
  assert.deepEqual(keys.filter(k => k !== '\t').map(k => k.slice(6, -7)), [' /aar this chat', ' /code-review', ' /planner', ' /status', ' /review', ' /new', ' /goal edit', '/compact', '/review the diff', '/goal ship it'])
})

test('No on a Codex prompt sends on the message queued behind it', async t => {
  const chat = await codexChat(t)
  assert.equal(await sendToCodex({ ...chat, status: 'busy' }, 'queued note'), undefined)
  keys.length = 0
  assert.equal(await answerInCodex(chat.sessionId, ['\x1b'], () => true), undefined)
  // A message sent right after No waits, or it would join the one Codex put back in its box.
  assert.equal(await sendToCodex(chat, 'next'), undefined)
  assert.deepEqual([...keys], ['\x1b', '\t', '\x1b[200~next \x1b[201~', '\t'])
  // Nothing is queued now, so No is only No, and Yes never types more than its key.
  keys.length = 0
  assert.equal(await answerInCodex(chat.sessionId, ['\x1b'], () => true), undefined)
  assert.equal(await sendToCodex({ ...chat, status: 'busy' }, 'more'), undefined)
  keys.length = 0
  assert.equal(await answerInCodex(chat.sessionId, ['y'], () => true), undefined)
  await new Promise(resolve => setTimeout(resolve, 1200))
  assert.deepEqual([...keys], ['y'])
})

test('a message to a container chat is refused while its question is open: Enter would pick an answer', () => {
  const chat = { sessionId: randomUUID(), cwd: tree, ai: 'claude', live: true, container: true, pid: 0 } as never as Parameters<typeof sendToContainer>[0]
  assert.match(sendToContainer({ ...chat, status: 'waiting' }, 'a note') ?? '', /answer/i)
  assert.match(sendToContainer({ ...chat, status: 'idle' }, 'a note') ?? '', /outside/)
})

test('a Codex start that finds no chat says so once instead of dropping its loop in silence', async () => {
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [], starred: [], progress: [] })
  assert.equal(await newChat(repo, 'Never seen', false, undefined, 'codex', undefined, undefined, false, undefined, 'g', { folder: repo, loop: { mode: 'autopilot', hours: 3 } }, tree, { auto: false }), undefined)
  const now = Date.now()
  const mine = () => notices.filter(n => n.includes('Never seen')).length
  bindCodexTerminals([], now + 60_000)
  assert.equal(mine(), 0)
  for (const min of [6, 7]) bindCodexTerminals([], now + min * 60_000)
  assert.equal(mine(), 1)
  bindCodexTerminals([], now + 61 * 60_000)
})

test('a message still waiting its turn when the Codex terminal closes is not reported as sent', async t => {
  const chat = await codexChat(t)
  const both = Promise.all([sendToCodex(chat, 'one'), sendToCodex(chat, 'two')])
  await new Promise(resolve => setTimeout(resolve, 50))
  closeShell!()
  const [, second] = await both
  assert.match(second ?? '', /quit/)
  assert.equal(keys.filter(k => k.includes('two')).length, 0)
})

test('a Codex chat with waits or a group needs a first message', async () => {
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [], starred: [], progress: [] })
  const n = launched.length
  assert.match(String(await handleHubMessage({ type: 'hub-new-chat', path: repo, remote: false, ai: 'codex', auto: false, group: 'g' })), /needs a first message/)
  assert.equal(launched.length, n)
})

test('a new chat answers once it started or was refused, and one refused in its own window does not start here', async t => {
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [], starred: [], progress: [] })
  t.after(() => { homeTakes = false; codexBin = 'codex' })
  const start = () => handleHubMessage({ type: 'hub-new-chat', path: repo, text: 'Fix', remote: false, ai: 'codex', auto: false, worktree: true })
  const n = launched.length
  assert.equal(await start(), true)
  assert.equal(launched.length, n + 1)
  codexBin = undefined
  assert.equal(await start(), 'codex is not on PATH')
  codexBin = 'throws'
  assert.equal(await start(), 'gone')
  codexBin = 'codex'
  homeTakes = 'Docker is not installed'
  assert.equal(await start(), homeTakes)
  homeTakes = true
  assert.equal(await start(), true)
  assert.equal(launched.length, n + 1)
  // Still starting when the phone's request is about to end: it counts as started.
  homeTakes = new Promise(() => {})
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const slow = start()
  t.mock.timers.tick(85_000)
  assert.equal(await slow, true)
})

test('a Codex chat first seen after a long sleep still gets its loop and no warning', async () => {
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [], starred: [], progress: [] })
  const sessionId = randomUUID(), got: unknown[] = []
  assert.equal(await newChat(repo, 'Slept on', false, undefined, 'codex', undefined, undefined, false, undefined, 'g', { folder: repo, loop: { mode: 'autopilot', hours: 3 } }, tree, { auto: false }), undefined)
  const later = Date.now() + 61 * 60_000
  const row = codexRow([JSON.stringify({ type: 'session_meta', payload: { id: sessionId, cwd: tree } }), JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: 'Slept on' } })], later)!
  bindCodexTerminals([{ ...row, name: row.name }], later, (id, after) => { got.push(id, after.loop?.mode) })
  assert.deepEqual(got, [sessionId, 'autopilot'])
  assert.equal(notices.filter(n => n.includes('Slept on')).length, 0)
})

test('a To-do run on Codex keeps its item while Codex starts, then hands it to the real chat', async t => {
  const { changeTodo, addTodo, START_GRACE_MS } = require('../src/hub/todo') as typeof import('../src/hub/todo')
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [], starred: [], progress: [], todos: {} })
  const item = () => (state as unknown as { todos: Record<string, { todo: { id: string; chat?: string; stopped?: true }[] }> }).todos[repo].todo.find(x => x.id === 'cdx1')
  await changeTodo(repo, d => addTodo(d, 'Fix the parser', Date.now(), 'cdx1'))
  const n = launched.length
  shellPid = process.pid
  t.after(() => { shellPid = undefined; fs.rmSync(path.join(home, '.claude', 'switchboard', 'codex-open', process.pid + '.json'), { force: true }) })
  handleHubMessage({ type: 'hub-todo-run', path: repo, ids: ['cdx1'], ai: 'codex', auto: false })
  for (let i = 0; i < 200 && !launched[n]?.command; i++) await new Promise(resolve => setTimeout(resolve, 10))
  assert.match(launched[n].command, /codex/)
  assert.equal(launched[n].cwd, tree)
  const claim = item()?.chat
  assert.ok(claim)
  const plan = () => (state as unknown as { todos: Record<string, { plan: { held: unknown[] } }> }).todos[repo].plan
  assert.deepEqual((state as { starting?: string[] }).starting, [claim])
  assert.deepEqual(plan().held, [])

  const later = Date.now() + START_GRACE_MS + 60_000
  t.mock.method(Date, 'now', () => later)
  const panel = startPanel(new Map())
  for (const w of [panel, startPanelIn(otherWindow())]) {
    await w.refreshChats()
    await new Promise(resolve => setTimeout(resolve, 100))
    assert.equal(item()?.chat, claim)
  }

  const bad = path.join(home, '.claude', 'switchboard', 'codex-open', process.ppid + '.json')
  fs.writeFileSync(bad, '{bad')
  await panel.refreshChats()
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal(item()?.chat, claim)
  handleHubMessage({ type: 'hub-todo-run', path: repo, ids: ['cdx1'], ai: 'codex', auto: false })
  await new Promise(resolve => setTimeout(resolve, 200))
  fs.rmSync(bad)
  assert.equal(launched.length, n + 1)
  assert.equal(item()?.chat, claim)
  assert.deepEqual((state as { starting?: string[] }).starting, [claim])

  const sessionId = randomUUID(), file = launched[n].command.match(/cat '([^']+)'/)?.[1]
  const message = file ? fs.readFileSync(file, 'utf8') : launched[n].args!.at(-1)!
  assert.match(message, /id cdx1/)
  const row = codexRow([JSON.stringify({ type: 'session_meta', payload: { id: sessionId, cwd: tree } }), JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message } })], later)
  Object.assign(state, { chats: [row] })
  await panel.refreshChats()
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal(item()?.chat, sessionId)
  assert.equal(item()?.stopped, undefined)
  assert.deepEqual(plan().held, [])
})

test('Nemotron picks the saved model, keeps its key in the terminal and resumes from History or a star', async t => {
  const sessionId = randomUUID(), model = 'nvidia:nemotron-test'
  const set = (key: 'mainAi' | 'nemotronModel', value: string | null) => handleHubMessage({ type: 'hub-switchboard', key, value })
  const controls = () => state.controls.switchboard as { mainAi?: string; nemotronModel?: string }
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [], starred: [], archive: [], ais: [{ id: 'nemotron', models: [], detail: 'Save a key' }] })
  const start = () => newChat(repo, undefined, false, undefined, 'nemotron')
  const n = launched.length
  assert.equal(await start(), 'Save a key')
  set('mainAi', 'nemotron')
  set('mainAi', 'hermes')
  assert.equal(controls().mainAi, 'nemotron')
  set('nemotronModel', model)
  set('nemotronModel', 'bad')
  assert.equal(controls().nemotronModel, model)
  Object.assign(state, { ais: [{ id: 'nemotron', installed: true, models: ['nvidia:other', model] }] })
  assert.match(await start() ?? '', /Sign-ins/)
  assert.equal(launched.length, n)
  nvidiaKey = 'fake-nvidia-secret'
  t.after(() => { nvidiaKey = undefined })
  assert.equal(await start(), undefined)
  set('mainAi', null)
  set('nemotronModel', null)
  assert.equal(controls().mainAi, undefined)
  assert.equal(controls().nemotronModel, undefined)
  const chat = { sessionId, cwd: repo, ai: 'codex' }
  const file = path.join(home, 'star.jsonl')
  fs.writeFileSync(file, [JSON.stringify({ type: 'session_meta', payload: { ...chat, id: sessionId, model_provider: 'switchboard_nvidia' } }),
    JSON.stringify({ type: 'turn_context', payload: { model: 'nvidia/nemotron-test' } })].join('\n'))
  codexFiles.set(sessionId, file)
  for (const list of ['starred', 'archive']) {
    Object.assign(state, { starred: [], [list]: [chat] })
    assert.equal(await resumeChat(sessionId, 'codex'), undefined)
  }
  Object.assign(state, { chats: [{ ...chat, nemotron: model }] })
  const note = path.join(home, 'nemotron.md')
  fs.writeFileSync(note, 'Continue')
  assert.ok(await continueInFreshChat({ sessionId, cwd: repo, note, ai: 'codex' }, repo))
  assert.equal(launched.length, n + 4)
  for (const l of launched.slice(n)) {
    assert.match(l.name, /^Nemotron: /)
    assert.equal(l.prefix, 'Nemotron')
    assert.match(l.command, /model_provider=switchboard_nvidia/)
    assert.match(l.command, /nvidia\/nemotron-test/)
    assert.ok(!l.command.includes(nvidiaKey))
    assert.ok(!JSON.stringify(l.env).includes(nvidiaKey))
    assert.match(l.command, /auth=\{command=.*NVIDIA_API_KEY/)
  }
  assert.ok(!JSON.stringify(state).includes(nvidiaKey))
})

test('a local Codex pick creates one 32K manifest, resumes it and refuses an offline Ollama', async t => {
  const sessionId = randomUUID(), model = 'local:nemotron-3.5-bolt:e2b'
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [{ sessionId, cwd: repo, ai: 'codex', nemotron: model }] })
  const requests: unknown[] = []
  let offline = false
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (offline) throw Error('offline')
    if (url.endsWith('/api/create')) requests.push(JSON.parse(String(init.body)))
    return Response.json({ status: 'success', parameters: requests.length ? 'num_ctx 32768' : '' })
  })
  const n = launched.length
  assert.equal(await newChat(repo, undefined, false, undefined, 'codex', undefined, undefined, false, undefined, undefined, undefined, false, { model, effort: 'xhigh' as never }), undefined)
  assert.equal(await resumeChat(sessionId, 'codex'), undefined)
  assert.deepEqual(requests, [{ model: 'switchboard-nemotron-3.5-bolt-e2b', from: model.slice(6), parameters: { num_ctx: 32768 }, stream: false }])
  offline = true
  assert.equal(await resumeChat(sessionId, 'codex'), 'Ollama is not running. Start it, then try again')
  assert.equal(launched.length, n + 2)
  for (const l of launched.slice(n)) {
    assert.match(l.command, /switchboard-nemotron-3.5-bolt-e2b/)
    assert.match(l.command, /model_reasoning_effort=high/)
    assert.doesNotMatch(l.command, /xhigh/)
    assert.equal(l.env.NVIDIA_API_KEY, undefined)
    assert.match(l.env.NO_PROXY, /127\.0\.0\.1,localhost$/)
    // Windows starts Codex with no shell, so the env above is all it reads.
    if (process.platform !== 'win32') assert.match(l.command, /^export NO_PROXY="\$NO_PROXY,127\.0\.0\.1,localhost"$/m)
  }
  if (process.platform !== 'win32') assert.ok(keys.slice(-2).every(k => k.startsWith('. ')), 'the long command is in a file')
})

test('only a chat on this Mac gets its title without asking Claude, and an archived one resumes on its model', async t => {
  t.after(() => { nvidiaKey = undefined; Object.assign(state, { archive: [] }) })
  t.mock.method(globalThis, 'fetch', async () => Response.json({ parameters: 'num_ctx 32768' }))
  nvidiaKey = 'saved'
  const local = 'local:nemotron-3.5-bolt:e2b', gone = randomUUID()
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [], archive: [{ sessionId: gone, ai: 'codex', cwd: repo, nemotron: local }] })
  const start = (model: string) => newChat(repo, 'sort my notes', false, undefined, 'nemotron', undefined, undefined, false, undefined, undefined, undefined, false, { model })
  titleAsked.length = 0
  assert.equal(await start(local), undefined)
  assert.equal(await start('nvidia:nemotron-test'), undefined)
  assert.deepEqual(titleAsked, [false, true])
  assert.equal(launched.at(-1)!.env.NO_PROXY, undefined)
  assert.equal(await resumeChat(gone, 'codex'), undefined)
  assert.match(launched.at(-1)!.command, /switchboard-nemotron-3.5-bolt-e2b/)
})

test('a new chat asked for in a worktree starts there while it exists, else in the project', async () => {
  const { liveIn, realOf } = require('../src/hub/git') as typeof import('../src/hub/git')
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [], starred: [] })
  const mark = path.join(tree, '.git'), old = Date.now() / 1000 - 3600
  const start = async (at: string, more = {}) => {
    const n = launched.length
    handleHubMessage({ type: 'hub-new-chat', path: at, text: 'Fix', remote: false, ai: 'codex', auto: false, ...more })
    await new Promise(resolve => setTimeout(resolve, 20))
    return launched.slice(n).map(l => l.cwd)
  }
  assert.deepEqual(await start(tree), [repo])
  fs.writeFileSync(mark, 'gitdir: x')
  try {
    fs.utimesSync(mark, old, old)
    assert.equal(liveIn([])(realOf(tree)), false)
    assert.deepEqual(await start(path.join(tree, 'web')), [tree])
    // Not live yet, but no merge may take the folder.
    assert.equal(liveIn([])(realOf(tree)), true)
    assert.deepEqual(await start(tree, { loop: { mode: 'autopilot', hours: 3 } }), [tree])
    assert.deepEqual(await start(path.join(home, 'other', '.claude', 'worktrees', 'fix')), [])
    // A worktree opened as its own project stays one.
    Object.assign(state, { projects: [{ path: tree, name: 'Fix' }] })
    assert.deepEqual(await start(tree), [tree])
  } finally { fs.rmSync(mark) }
})

test('an Autopilot chat gets its own branch unless the switch says no', async () => {
  Object.assign(state, { projects: [{ path: repo, name: 'Project' }], chats: [], starred: [] })
  for (const [worktree, cwd] of [[undefined, tree], [true, tree], [false, repo]] as const) {
    const n = launched.length
    handleHubMessage({ type: 'hub-new-chat', path: repo, text: 'Fix', remote: false, ai: 'codex', auto: false, loop: { mode: 'autopilot', hours: 3 }, ...(worktree === undefined ? {} : { worktree }) })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(launched.slice(n).map(l => l.cwd), [cwd])
  }
})

test('Codex and Nemotron act on the latest typed stop once, even after the wrap replaces it', async t => {
  const { chats } = state
  t.after(() => { state.chats = chats; sent.length = 0 })
  for (const nemotron of [undefined, 'local:nemotron-test']) {
    const sessionId = randomUUID(), file = path.join(home, sessionId + '.jsonl')
    const panel = startPanel()
    codexFiles.set(sessionId, file)
    t.after(() => { codexFiles.delete(sessionId); clearIndefinite(sessionId) })
    saveProfile(sessionId, { plugins: {}, skills: {}, indefinite: 1000, budget: { autopilot: true } })
    const poll = async (at: number, ...messages: string[]) => {
      fs.writeFileSync(file, messages.map(message => JSON.stringify({ timestamp: new Date(at).toISOString(), type: 'event_msg', payload: nemotron ? { type: 'user_message', message } : { type: 'item_completed', item: { type: 'UserMessage', content: [{ type: 'text', text: message }] } } })).join('\n'))
      state.chats = [{ sessionId, ai: 'codex', nemotron, cwd: home, status: 'idle', live: true, updatedAt: at }] as never
      const before = sent.length
      await panel.refreshChats()
      for (let i = 0; i < 100 && sent.length === before; i++) await new Promise(r => setTimeout(r, 10))
    }
    sent.length = 0
    await poll(2000, 'stop autopilot', 'two more hours')
    assert.equal(savedProfile(sessionId)?.budget?.stopAt, undefined)
    await poll(3000, 'please stop autopilot')
    assert.ok(savedProfile(sessionId)?.budget?.stopAt)
    assert.match(sent.at(-1)!, /Autopilot is stopping \(stopped by you\)/)
    await poll(4000, sent.at(-1)!)
    assert.match(sent.at(-1)!, /Autopilot is still stopping/)
  }
})

test('a stop typed while Codex works is kept, and goes out when the turn ends', async t => {
  const { chats } = state
  const sessionId = randomUUID(), file = path.join(home, sessionId + '.jsonl')
  t.after(() => { state.chats = chats; sent.length = 0; codexFiles.delete(sessionId); clearIndefinite(sessionId) })
  const panel = startPanel()
  codexFiles.set(sessionId, file)
  saveProfile(sessionId, { plugins: {}, skills: {}, indefinite: 1000, budget: { autopilot: true } })
  const poll = async (at: number, status: string, message: string) => {
    fs.writeFileSync(file, JSON.stringify({ timestamp: new Date(at).toISOString(), type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage', content: [{ type: 'text', text: message }] } } }))
    state.chats = [{ sessionId, ai: 'codex', cwd: home, status, live: true, updatedAt: at }] as never
    await panel.refreshChats()
    await new Promise(r => setTimeout(r, 200))
  }
  sent.length = 0
  await poll(2000, 'busy', 'stop autopilot')
  assert.ok(savedProfile(sessionId)?.budget?.stopAt)
  assert.deepEqual(sent, [])
  await poll(3000, 'idle', 'a long answer pushed the stop out')
  assert.match(sent.at(-1) ?? '', /Autopilot is stopping \(stopped by you\)/)
})

test('what Switchboard types itself never reads as a stop', () => {
  const { autopilotPrompt, loopPrompt } = require('../src/hub/actions') as typeof import('../src/hub/actions')
  const { INDEFINITE_ROUND, autopilotRound, roundText, scoutRound, wrapMore, wrapRound } = require('../src/hub/indefinite') as typeof import('../src/hub/indefinite')
  const { typedStop } = require('../src/hub/hub-panel-codex') as typeof import('../src/hub/hub-panel-codex')
  const log = 'x stop autopilot\nstop autopilot\nstop the goal loop'
  const own = [autopilotRound(1, '8.0 h left', 1), scoutRound(4, '2.0 h left', 1), wrapRound('time is up', 1), wrapMore('time is up'), INDEFINITE_ROUND, roundText('pnpm test', log), roundText('pnpm test', log, '/p/goal.md'), autopilotPrompt(8, 1), loopPrompt(true, 'all tests pass')!]
  assert.deepEqual(own.filter(t => typedStop(t, true) || typedStop(t, false)), [])
  assert.deepEqual([typedStop('stop autopilot', true), typedStop('stop the goal loop', false), typedStop('stop autopilot', false)], [true, true, false])
})

test('a Codex goal loop ends on a typed stop, not on talk about another loop', async t => {
  const { chats } = state
  const sessionId = randomUUID(), file = path.join(home, sessionId + '.jsonl')
  t.after(() => { state.chats = chats; sent.length = 0; codexFiles.delete(sessionId); clearIndefinite(sessionId) })
  const panel = startPanel()
  codexFiles.set(sessionId, file)
  saveProfile(sessionId, { plugins: {}, skills: {}, indefinite: 1000 })
  const poll = async (at: number, message: string) => {
    fs.writeFileSync(file, JSON.stringify({ timestamp: new Date(at).toISOString(), type: 'event_msg', payload: { type: 'user_message', message } }))
    state.chats = [{ sessionId, ai: 'codex', cwd: home, status: 'idle', live: true, updatedAt: at }] as never
    await panel.refreshChats()
    await new Promise(r => setTimeout(r, 200))
  }
  await poll(2000, 'explain the turn loop')
  assert.ok(savedProfile(sessionId)?.indefinite)
  await poll(3000, 'stop the goal loop')
  assert.equal(savedProfile(sessionId)?.indefinite, undefined)
})

test('Run returns the start failure and frees its to-do claim', async t => {
  const { changeTodo, addTodo } = require('../src/hub/todo') as typeof import('../src/hub/todo')
  const folder = path.join(home, 'no-cli')
  fs.mkdirSync(folder)
  Object.assign(state, { projects: [{ path: folder, name: 'Example' }], chats: [], progress: [], todos: {} })
  await changeTodo(folder, d => addTodo(d, 'Explain the parser', Date.now(), 'failed'))
  codexBin = undefined
  t.after(() => { codexBin = 'codex' })
  const answer = await handleHubMessage({ type: 'hub-todo-run', path: folder, ids: ['failed'], ai: 'codex', auto: false })
  assert.match(String(answer), /codex is not on PATH/)
  assert.equal((state as unknown as { todos: Record<string, { todo: { chat?: string }[] }> }).todos[folder].todo[0].chat, undefined)
})

test('Start names an item from another computer that would run first', async () => {
  const folder = path.join(home, 'from-elsewhere')
  fs.mkdirSync(folder)
  Object.assign(state, { projects: [{ path: folder, name: 'Example' }], chats: [], progress: [], todos: { [folder]: { todo: [{ id: 'mine', text: 'Explain the parser', at: 1 }, { id: 'theirs', text: 'Read the docs', at: 1, before: 'mine', needsOk: true, fromOrigin: true }] } } })
  const answer = await handleHubMessage({ type: 'hub-todo-run', path: folder, ids: ['mine'], ai: 'claude', auto: false })
  assert.match(String(answer), /"Read the docs" has to run first and came from another computer\. /)
  const lists = (state as unknown as { todos: Record<string, { todo: { fromOrigin?: true | 'box' }[] }> }).todos
  lists[folder].todo[1].fromOrigin = 'box'
  assert.match(String(await handleHubMessage({ type: 'hub-todo-run', path: folder, ids: ['mine'], ai: 'claude', auto: false })), /came from another computer or a container chat\. /)
})
