import './temp-home'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { HubService } from '../src/hub/hub-service'
import type { SwitchboardKey } from '../src/hub/types'

function windows() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'switches-'))
  let saved: Record<string, unknown> = { mainAi: 'codex' }, writes = 0
  const store = {
    get: (key: string) => key === 'switchboard.controls' ? structuredClone(saved) : undefined,
    update: async (key: string, value: object) => {
      assert.equal(key, 'switchboard.controls')
      saved = JSON.parse(JSON.stringify(value))
      writes++
    },
  }
  function open(id: string) {
    const hub = new HubService()
    hub.keepRetries(path.join(dir, id + '.json'))
    const Module = require('module'), load = Module._load
    const file = require.resolve('../src/hub/hub-panel')
    delete require.cache[file]
    Module._load = (name: string, ...args: unknown[]) => {
      if (name === 'vscode') return {}
      if (name === './hub-service') return { ...load(name, ...args), hub }
      return load(name, ...args)
    }
    let panel: typeof import('../src/hub/hub-panel')
    try { panel = require(file) } finally { Module._load = load }
    const tick = panel.bindSwitches(store as never)
    const set = (key: SwitchboardKey, value: boolean | number | string | null) => panel.handleHubMessage({ type: 'hub-switchboard', key, value })
    return { hub, panel, tick, set, switches: () => hub.get().controls.switchboard }
  }
  const a = open('a'), b = open('b')
  return { a, b, saved: () => saved, writes: () => writes, limits: () => JSON.parse(fs.readFileSync(path.join(dir, 'limits.json'), 'utf8')) }
}

test('a switch set before the next tick keeps changes and clears from another window', () => {
  const { a, b, saved } = windows()
  a.set('pauseAt', 85)
  a.set('mainAi', null)
  b.set('brief', false)
  assert.equal(saved().pauseAt, 85)
  assert.equal(saved().mainAi, undefined)
  assert.equal(saved().brief, false)
  assert.equal(b.switches().pauseAt, 85)
})

test('a usage feed before the next tick keeps the latest pause settings', () => {
  const { a, b, limits } = windows()
  a.set('pauseAt', 85)
  a.set('pauseAtFiveHour', 75)
  b.hub.ingest({ token: b.hub.token, kind: 'live', sessionId: 's', cwd: '/w', limits: [{ kind: 'five_hour', percentUsed: 76 }] })
  assert.deepEqual([limits().pauseAt, limits().pauseAtFiveHour], [85, 75])
  assert.equal(b.hub.get().pause?.percent, 76)
})

test('Coder view and Advanced mode keep edits from other windows', () => {
  const { a, b, saved } = windows()
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'project-'))
  a.hub.set({ projects: [{ path: folder, name: 'Project', kind: 'project', isOpen: true }] })
  a.set('pauseAt', 80)
  b.panel.handleHubMessage({ type: 'hub-coder-view', on: true })
  assert.equal(saved().pauseAt, 80)
  a.panel.handleHubMessage({ type: 'hub-advanced', path: folder, on: true })
  assert.equal(saved().coderView, true)
  assert.deepEqual(saved().advancedMode, { [folder]: true })
})

test('finishing a sync keeps a newer switch in company.json', async () => {
  const { a, b } = windows()
  const syncing = a.panel.syncedSwitches.apply({ coderView: true })
  b.set('codexFirst', false)
  await syncing
  const file = path.join(os.homedir(), '.claude', 'switchboard', 'company.json')
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).codexFirst, false)
})

test('a tick follows the store once without saving it or changing local hooks', () => {
  const { a, b, writes, limits } = windows()
  let hidden = 0
  b.panel.bindStatusBar({ show() {}, hide() { hidden++ } } as never)
  const { controls } = b.hub.get()
  b.hub.set({ controls: { ...controls, switchboard: { ...controls.switchboard, hooks: true } } })
  a.set('statusBar', false)
  a.set('autoStart', false)
  a.set('mainAi', null)
  a.set('pauseAt', null)
  const before = writes()
  b.tick()
  assert.equal(b.switches().statusBar, false)
  assert.equal(b.switches().autoStart, false)
  assert.equal(b.switches().hooks, true)
  assert.equal(b.switches().mainAi, undefined)
  assert.equal(b.switches().pauseAt, null)
  assert.equal(limits().pauseAt, null)
  const current = b.switches()
  b.tick()
  assert.equal(b.switches(), current)
  assert.equal(hidden, 1)
  assert.equal(writes(), before)
})
