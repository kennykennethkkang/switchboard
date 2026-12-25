import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changedSwitches, switchesFile } from '../src/hub/sync-switches'

test('switches travel, but not the ones of this computer', () => {
  // How much a chat may do unasked is set on each computer.
  const file = switchesFile({ claudeMode: 'bypass', codexMode: 'bypass', askClaude: false, askCodex: false, hooks: true, oneWindow: true, nemotronModel: 'x', phone: true, pauseAt: null, toasts: undefined })
  assert.deepEqual(file, { codexEffort: null, codexModel: null, mainAi: null, pauseAt: null, phone: true })
  assert.deepEqual(changedSwitches({ hooks: false, oneWindow: false }, file), { pauseAt: null, phone: true })
})

test('nothing changed after a round trip, and a cleared pick clears on the other side', () => {
  const kept = { phone: true, mainAi: 'codex', advancedMode: { '/p': true } }
  assert.deepEqual(changedSwitches(kept, JSON.parse(JSON.stringify(switchesFile(kept)))), {})
  assert.deepEqual(changedSwitches(kept, switchesFile({ phone: true, advancedMode: { '/p': true } })), { mainAi: null })
})

test('a missing or broken file changes nothing', () => {
  for (const f of [undefined, null, 'x', 3]) assert.deepEqual(changedSwitches({ phone: true }, f), {})
})
