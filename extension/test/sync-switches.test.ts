import { test } from 'node:test'
import assert from 'node:assert/strict'
import { broughtIn, changedClaude, changedSwitches, claudeFile, refusedOf, switchesFile, withClaude } from '../src/hub/sync-switches'

test('switches travel, but not the ones of this computer', () => {
  // How much a chat may do unasked is set on each computer.
  const file = switchesFile({ claudeMode: 'bypass', codexMode: 'bypass', askClaude: false, askCodex: false, hooks: true, oneWindow: true, nemotronModel: 'x', phone: true, pauseAt: null, pauseAtFiveHour: 90, toasts: undefined })
  assert.deepEqual(file, { codexEffort: null, codexModel: null, mainAi: null, pauseAt: null, pauseAtFiveHour: 90, phone: true, quietHours: null })
  assert.deepEqual(changedSwitches({ hooks: false, oneWindow: false }, file), { pauseAt: null, pauseAtFiveHour: 90, phone: true })
})

test('nothing changed after a round trip, and a cleared pick clears on the other side', () => {
  const kept = { phone: true, mainAi: 'codex', advancedMode: { '/p': true } }
  assert.deepEqual(changedSwitches(kept, JSON.parse(JSON.stringify(switchesFile(kept)))), {})
  assert.deepEqual(changedSwitches(kept, switchesFile({ phone: true, advancedMode: { '/p': true } })), { mainAi: null })
  assert.deepEqual(changedSwitches({ quietHours: '22-7' }, switchesFile({})), { quietHours: null })
})

test('a switch this version does not take stays as the other computer set it, until it is changed here', () => {
  const kept = { phone: true, codexModel: 'old' }, file = { ...switchesFile(kept), codexModel: 'new', brandNew: 1 }
  // Neither took.
  const refused = JSON.parse(JSON.stringify(refusedOf(kept, changedSwitches(kept, file))))
  assert.deepEqual(switchesFile(kept, refused), Object.fromEntries(Object.entries(file).sort(([a], [b]) => (a < b ? -1 : 1))))
  assert.equal(switchesFile({ ...kept, codexModel: 'mine' }, refused).codexModel, 'mine')
  assert.equal(switchesFile({ ...kept, brandNew: 2 }, refused).brandNew, 2)
  assert.deepEqual(refusedOf({ phone: false }, { phone: false }), {})
  // Picked here while the run refused the other's.
  assert.equal(switchesFile({ codexModel: 'mine' }, refusedOf({ codexModel: 'mine' }, { codexModel: 'new' }, { codexModel: 'old' })).codexModel, 'mine')
})

test('a missing or broken file changes nothing', () => {
  for (const f of [undefined, null, 'x', 3]) assert.deepEqual(changedSwitches({ phone: true }, f), {})
})

test('Claude settings: the look and the limits travel, never what runs or what is allowed', () => {
  const mac = { model: 'opus', theme: 'dark', autoCompactWindow: 400000, skillOverrides: { 'x:y': 'off' }, env: { K: 'v' }, permissions: { defaultMode: 'bypassPermissions' }, hooks: {}, statusLine: { command: 'x' }, enabledPlugins: {}, skipDangerousModePermissionPrompt: true }
  const file = claudeFile(mac)!
  assert.deepEqual(Object.keys(file).filter(k => file[k] !== null).sort(), ['autoCompactWindow', 'model', 'skillOverrides', 'theme'])
  assert.deepEqual(changedClaude(mac, JSON.parse(JSON.stringify(file))), {})
  // Nothing set here: nothing to say to the others.
  assert.equal(claudeFile({ env: {}, hooks: {} }), undefined)
  const win = { theme: 'light', env: { W: '1' }, tui: 'fullscreen' }
  assert.deepEqual(withClaude(win, changedClaude(win, file)), { theme: 'dark', env: { W: '1' }, model: 'opus', autoCompactWindow: 400000, skillOverrides: { 'x:y': 'off' } })
  // The file is only text from a repo: other keys and odd values stay out.
  assert.deepEqual(changedClaude({}, { hooks: { Stop: [] }, env: { A: 'b' }, permissions: {}, model: { a: 1 }, theme: 'a b;c', skillOverrides: { ok: 'off', bad: { command: 'x' } }, tui: 'default', autoCompactWindow: 'big', remoteControlAtStartup: 1, idleCompaction: true }), { idleCompaction: true, tui: 'default' })
  assert.deepEqual(changedClaude({}, 'x'), {})
  // The last one cleared travels too; a settings file that is gone does not.
  assert.equal(claudeFile({ env: {} }, file)!.theme, null)
  assert.equal(claudeFile({}, file), undefined)
  // A setting only a newer version knows stays in the file: the two would take turns with it.
  assert.equal(claudeFile({ theme: 'dark' }, { ...file, newer: 1 })!.newer, 1)
})

test('a setting changed here while a sync runs is not put back', () => {
  const sent = claudeFile({ theme: 'dark', model: 'opus' })!, file = { ...sent, model: 'sonnet' }
  assert.deepEqual(broughtIn(changedClaude({ theme: 'light', model: 'opus' }, file), sent), { model: 'sonnet' })
  assert.deepEqual(broughtIn(changedClaude({}, file), undefined), { model: 'sonnet', theme: 'dark' })
  assert.deepEqual(broughtIn(changedSwitches({ phone: false }, switchesFile({ phone: true, pauseAt: 5 })), switchesFile({ phone: true })), { pauseAt: 5 })
})
