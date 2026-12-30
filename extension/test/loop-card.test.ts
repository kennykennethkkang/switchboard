import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-loop-card-'))
process.env.HOME = process.env.USERPROFILE = home
after(() => fs.rmSync(home, { recursive: true, force: true }))
const state = { chats: [] as object[], progress: [] as object[], loopEnds: [] as { items: { text: string }[]; seen?: true }[] }
const Module = require('module') as { _load: (...args: any[]) => any }
const original = Module._load
Module._load = function (name, ...args) {
  if (name === 'vscode') return { window: { terminals: [] }, workspace: { workspaceFolders: [] } }
  if (name === './hub-service') return { hub: { get: () => state, set: (s: object) => Object.assign(state, s) } }
  return original.call(this, name, ...args)
}
const { noteLoopEnd } = require('../src/hub/actions') as typeof import('../src/hub/actions')
const { readLoopEnds, updateLoopEnd } = require('../src/hub/loop-ends') as typeof import('../src/hub/loop-ends')
const { saveProfile } = require('../src/hub/tools') as typeof import('../src/hub/tools')
Module._load = original

const file = path.join(home, '.claude', 'switchboard', 'loop-ends.json')
let id = ''
const report = (done: string) => { state.progress = [{ sessionId: id, report: { done: [done], left: [], you: [] } }] }
const shown = () => state.loopEnds.map(e => e.items.map(i => i.text))
beforeEach(() => {
  id = randomUUID()
  fs.rmSync(file, { recursive: true, force: true })
  saveProfile(id, { plugins: {}, skills: {}, indefinite: 1000 })
  state.chats = [{ sessionId: id, cwd: home }]
  report('First')
})

test('a card seen before the last word comes stays away', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  noteLoopEnd({ sessionId: id })
  assert.deepEqual(shown(), [['First']])
  updateLoopEnd({ id: `${id}-1000`, seen: true })
  report('Last')
  t.mock.timers.tick(3_000)
  assert.deepEqual(readLoopEnds().map(e => e.seen), [true])
  assert.deepEqual(shown(), [['Last']])
})

test('the last word updates a card that is still up', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  noteLoopEnd({ sessionId: id })
  report('Last')
  t.mock.timers.tick(3_000)
  assert.deepEqual(shown(), [['Last']])
})

test('a card the first save could not write is added by the second', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  fs.mkdirSync(file, { recursive: true })
  noteLoopEnd({ sessionId: id })
  assert.deepEqual(shown(), [])
  fs.rmdirSync(file)
  t.mock.timers.tick(3_000)
  assert.deepEqual(shown(), [['First']])
})
