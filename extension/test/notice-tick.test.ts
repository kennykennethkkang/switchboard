import './temp-home'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hub } from '../src/hub/hub-service'
import { addNews, putOff, readLater, readNews } from '../src/hub/news'

const shown: string[] = [], show = async (text: string) => { shown.push(text) }
const Module = require('module'), load = Module._load
Module._load = (name: string, ...args: unknown[]) => {
  if (name === 'vscode') return { window: { terminals: [], showWarningMessage: show, showInformationMessage: show }, workspace: {}, commands: {}, env: {}, Uri: { parse: String } }
  const mod = load(name, ...args)
  return 'isAway' in mod ? { ...mod, isAway: async () => false } : mod
}
const { noticeTick } = require('../src/hub/notify') as typeof import('../src/hub/notify')
Module._load = load

const MIN = 60_000
const sb = (over: object) => hub.set({ controls: { ...hub.get().controls, switchboard: { ...hub.get().controls.switchboard, notices: 'toast', quietHours: undefined, askAgain: undefined, ...over } } } as never)
/** A chat that asked this long ago and was told then. */
function asked(id: string, question: string, ago: number): void {
  const at = Date.now() - ago
  hub.hook({ session_id: id, cwd: '/work/Shop', hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion', tool_use_id: `${id}-q`, tool_input: { questions: [{ question, options: [{ label: 'A' }, { label: 'B' }] }] } } as never, at)
  addNews({ id: `chat:${id}`, chat: id, kind: 'ask', title: 'Shop', text: question, at })
  hub.set({ news: readNews() })
}
const tick = async () => { shown.length = 0; noticeTick(); await new Promise(r => setTimeout(r, 30)); return [...shown] }

test('a question left alone is told once more, with how long it waits', async () => {
  sb({})
  asked('a', 'Which one?', 10 * MIN)
  assert.deepEqual(await tick(), ['Shop asks you: Waits for 10 minutes: Which one?'])
  assert.deepEqual(await tick(), [])
})

test('switched off or in quiet hours nothing is told; after them it is', async () => {
  asked('b', 'Blue or red?', 10 * MIN)
  sb({ askAgain: false })
  assert.deepEqual(await tick(), [])
  const h = new Date().getHours()
  sb({ quietHours: `${h}-${(h + 2) % 24}` })
  assert.deepEqual(await tick(), [])
  sb({})
  assert.deepEqual(await tick(), ['Shop asks you: Waits for 10 minutes: Blue or red?'])
})

test('a row put off is told as new when its time comes, and not again after that', async () => {
  asked('c', 'Ship it?', 40 * MIN)
  const then = Date.now() - 30 * MIN
  assert.equal(putOff(hub.get(), 'chat:c', Date.now() - 1000, undefined, then), undefined)
  hub.set({ later: readLater() })
  assert.deepEqual(await tick(), ['A chat in Shop asks you: Ship it?'])
  const row = readNews().find(n => n.id === 'chat:c')!
  assert.ok(row.again && row.again < row.at, 'counts as told twice, so ten minutes on it stays quiet')
})
