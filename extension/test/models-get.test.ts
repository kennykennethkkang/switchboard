/** Download in Local models: what starts, what is refused, and what a second press or window sees. */
import './temp-home'
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { hub } from '../src/hub/hub-service'
import type { SetupStep } from '../src/hub/setup'

const PID = path.join(os.homedir(), '.claude', 'switchboard', 'setup', 'models.json.pid')
let names: string[] = [], started: SetupStep[][] = [], notes: string[] = [], problem: string | undefined
const none = () => ({ dispose() {} })
const say = async (t: string) => { notes.push(t) }
const Module = require('module'), load = Module._load
Module._load = (name: string, ...args: unknown[]) => {
  if (name === 'vscode') return { window: { terminals: [], onDidCloseTerminal: none, showWarningMessage: say, showInformationMessage: say }, env: {}, workspace: {}, commands: { registerCommand: none } }
  const mod = load(name, ...args)
  if (name === './devices') return { ...mod, appsOn: () => ['ollama'] }
  if (name === './local-models') return { ...mod, deviceModels: async () => ({ names, pull: Object.fromEntries(names.map(n => [n, 1e9])) }) }
  if (name === './actions') return { ...mod, startSetup: (_: string, __: string, steps: SetupStep[]) => { started.push(steps) } }
  if (name.endsWith('model-room.mjs')) return { modelRoom: () => problem }
  return mod
}
const { syncPanel } = require('../src/hub/sync') as typeof import('../src/hub/sync')
Module._load = load

const opened = () => {
  const panel = syncPanel(), context = { subscriptions: [] as { dispose(): void }[], extensionPath: '/ext' }
  panel.start(context as never)
  for (const s of context.subscriptions) s.dispose()
  return () => panel.handle({ type: 'hub-models-get' })
}

beforeEach(() => { names = []; started = []; notes = []; problem = undefined; fs.rmSync(PID, { force: true }) })

test('one download at a time, in this window and in another', async () => {
  const press = opened()
  const both = await Promise.all([press(), press()])
  assert.equal(started.length, 1)
  assert.equal(both[0], true)
  assert.match(String(both[1]), /downloading in the editor window's terminal/)
  assert.equal(hub.get().localSetup?.busy, true)
  assert.ok(started[0].some(s => s.run?.join(' ').startsWith('ollama pull nemotron-3.5-bolt:')))

  // The terminal has not started its runner yet.
  const other = opened()
  const claim = PID.replace(/pid$/, 'lock')
  assert.equal(fs.existsSync(claim), false)
  fs.renameSync(PID, PID + '.kept')
  fs.writeFileSync(claim, '1:other')
  assert.match(String(await other()), /downloading/, 'another window is between its look and its claim')
  fs.rmSync(claim)
  fs.renameSync(PID + '.kept', PID)
  assert.match(String(await other()), /downloading/)
  fs.writeFileSync(PID, String(process.pid))
  assert.match(String(await other()), /downloading/)
  assert.equal(started.length, 1)
  // The runner writes done as it ends.
  fs.writeFileSync(PID, 'done')
  assert.equal(await other(), true)
  assert.equal(started.length, 2)
})

test('a terminal closed before it started leaves the button usable after a minute', async () => {
  const press = opened()
  assert.equal(await press(), true)
  const old = new Date(Date.now() - 61_000)
  fs.utimesSync(PID, old, old)
  assert.equal(await press(), true)
  assert.equal(started.length, 2)
})

test('too little room or nothing missing starts nothing', async () => {
  problem = '14.7 GB to download, 9.1 GB free on this disk. Keep 5 GB free'
  const press = opened()
  assert.match(String(await press()), /9\.1 GB free/)
  names = hub.get().localSetup!.missing.map(m => m.name)
  problem = undefined
  assert.match(String(await press()), /No local models to download/)
  assert.deepEqual([started.length, hub.get().localSetup?.busy], [0, undefined])
})
