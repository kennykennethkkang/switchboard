import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as path from 'path'
import { buildMapping, runSync } from '../src/hub/sync-core'
import { claudeTurn } from '../src/hub/sync-switches'
import { NO_LOCKS, pair, r, twoPrefs, w } from './sync-box'

// Two computers whose Claude settings travel as sync.ts does it; during: what happens to the file at the end of a run.
const claudePair = (n: string) => {
  const p = twoPrefs(n), set = (m: { h: string }) => path.join(m.h, 'settings.json')
  const full = async (m: typeof p.a, during = () => {}) => { const put = claudeTurn(set(m), path.join(m.h, 'sb', 'claude-settings.json')); return m.sync({ 'prefs/claude-settings.json': async text => { during(); return put(text) } }) }
  return { ...p, set, have: (m: { h: string }) => JSON.parse(r(set(m))!), full }
}
const inStep = async (n: string) => {
  const p = claudePair(n)
  w(p.set(p.a), '{"model":"opus"}'); w(p.set(p.b), '{"hooks":{},"env":{"B":"1"}}'); await p.full(p.a); await p.full(p.b); await p.full(p.a)
  return { ...p, model: (m: typeof p.a, v: string) => w(p.set(m), JSON.stringify({ ...p.have(m), model: v })), both: () => [p.have(p.a).model, p.have(p.b).model], end: () => fs.rmSync(p.root, { recursive: true, force: true }) }
}

test('runSync: Claude settings broken here for two runs do not bring an old value back', async () => {
  const { a, b, set, have, full, model, both, end } = await inStep('twice'), was = r(set(b))!
  w(set(b), '{"model":"opus",')
  model(a, 'sonnet'); await full(a); await full(b); model(a, 'opus'); await full(a); await full(b); await full(a)
  assert.equal(have(a).model, 'opus')
  w(set(b), was); await full(b); await full(a)
  assert.deepEqual(both(), ['opus', 'opus'])
  end()
})

test('runSync: a push that fails leaves the Claude settings that came in for the next run', { skip: process.platform === 'win32' }, async () => {
  const { a, b, bare, set, full, model, both, end } = await inStep('push'), hook = path.join(bare, 'hooks', 'pre-receive')
  const vault = (t: string) => w(path.join(b.h, 'vault', 'n.md'), t)
  // Refused once, and the settings broken at the end of that run.
  model(a, 'sonnet'); await full(a); vault('1\n'); w(hook, `#!/bin/sh\n[ -e "${bare}/once" ] && exit 0\ntouch "${bare}/once"; exit 1\n`); fs.chmodSync(hook, 0o755)
  const was = r(set(b))!; assert.deepEqual((await full(b, () => w(set(b), '{"model":'))).failed, ['prefs/claude-settings.json'])
  w(set(b), was); await full(b); await full(a)
  assert.deepEqual(both(), ['sonnet', 'sonnet'])
  // Refused for good, then broken for a run.
  model(a, 'opus'); await full(a); vault('2\n'); w(hook, '#!/bin/sh\nexit 1\n'); await assert.rejects(full(b)); fs.rmSync(hook)
  const now = r(set(b))!; w(set(b), '{"model":'); await full(b); await full(a); w(set(b), now); await full(b); await full(a)
  assert.deepEqual(both(), ['opus', 'opus'])
  end()
})

test('runSync: cut off while broken Claude settings are tried again, the change of the other computer stays', async () => {
  const { a, b, set, have, full, model, both, end } = await inStep('killed'), files = ['files.json', 'sb/claude-settings.json'].map(f => path.join(b.h, f))
  model(a, 'sonnet'); await full(a)
  const was = r(set(b))!; w(set(b), '{"model":'); let then: (string | undefined)[] = []; await full(b, () => { then = files.map(r) })
  // As a run killed there left them.
  files.forEach((f, i) => w(f, then[i]!)); await full(b); await full(a)
  assert.equal(have(a).model, 'sonnet')
  w(set(b), was); await full(b); await full(a)
  assert.deepEqual(both(), ['sonnet', 'sonnet'])
  end()
})

test('runSync: a push that fails brings no old line back in a note that came in', { skip: process.platform === 'win32' }, async () => {
  const { x, bare, a, b } = pair('unsent'), hook = path.join(bare, 'hooks', 'pre-receive'), note = (l: string, end = 'end') => `one\n${l}\nthree\nfour\n${end}\n`
  for (const f of ['in.md', 'both.md']) w(a.v(f), note('two')); await a.sync(); await b.sync()
  for (const f of ['in.md', 'both.md']) w(a.v(f), note('two a')); await a.sync()
  w(b.v('own.md'), 'b\n'); w(b.v('both.md'), note('two', 'end b')); w(hook, '#!/bin/sh\nexit 1\n'); fs.chmodSync(hook, 0o755)
  await assert.rejects(b.sync()); fs.rmSync(hook)
  for (const f of ['in.md', 'both.md']) w(a.v(f), note('two c')); await a.sync(); await b.sync(); await a.sync()
  for (const m of [a, b]) assert.deepEqual(['in.md', 'both.md', 'own.md'].map(f => r(m.v(f))), [note('two c'), note('two c', 'end b'), 'b\n'])
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a copy of the settings that cannot be opened does not stop the notes', NO_LOCKS, async () => {
  const { a, b, full, end } = await inStep('shut'), copy = path.join(b.h, 'sb', 'claude-settings.json')
  w(path.join(a.h, 'vault', 'n.md'), 'x\n'); await full(a)
  fs.chmodSync(copy, 0); const got = await full(b); fs.chmodSync(copy, 0o644)
  assert.deepEqual([got.failed, r(path.join(b.h, 'vault', 'n.md'))], [['prefs/claude-settings.json'], 'x\n'])
  end()
})

test('runSync: a settings.json made anew gets its settings back and clears none elsewhere', async () => {
  const { a, b, set, have, full, end } = await inStep('anew'), all = { model: 'opus', theme: 'dark', autoCompactWindow: 5 }
  w(set(a), JSON.stringify(all)); await full(a); await full(b)
  fs.rmSync(set(b)); await full(b); w(set(b), '{"hooks":{}}'); await full(b); await full(a)
  assert.deepEqual([have(a), have(b)], [all, { hooks: {}, ...all }])
  // With a new pick in it already.
  w(set(b), '{"model":"haiku"}'); await full(b); await full(a)
  for (const m of [a, b]) assert.deepEqual(have(m), { ...all, model: 'haiku' })
  // Cleared by hand while the others stay: that travels.
  w(set(b), '{"model":"haiku","autoCompactWindow":5}'); await full(b); await full(a)
  assert.deepEqual(have(a), { model: 'haiku', autoCompactWindow: 5 })
  w(set(b), '{"autoCompactWindow":6}'); await full(b); await full(a)
  assert.deepEqual(have(a), { autoCompactWindow: 6 })
  end()
})

test('runSync: a Claude setting changed twice here wins over its own first version', async () => {
  const { a, b, set, full, model, both, end } = await inStep('own')
  model(b, 'sonnet'); const was = r(set(b))!; await full(b, () => w(set(b), '{"model":')); w(set(b), was)
  model(b, 'haiku'); await full(b); await full(a)
  assert.deepEqual(both(), ['haiku', 'haiku'])
  end()
})

test('runSync: a Claude settings file that is empty for a moment loses nothing', async () => {
  const { a, b, set, have, full, model, both, end } = await inStep('empty')
  // At the start of a run: the edit being saved is kept and sent.
  const next = JSON.stringify({ ...have(b), model: 'sonnet' }); w(set(b), ''); await full(b, () => w(set(b), next)); await full(b); await full(a)
  assert.deepEqual(both(), ['sonnet', 'sonnet'])
  // At its end: the rest of the file is not replaced by the one setting that came in.
  model(a, 'opus'); await full(a); const was = r(set(b))!
  assert.deepEqual((await full(b, () => w(set(b), ''))).failed, ['prefs/claude-settings.json'])
  assert.equal(r(set(b)), ''); w(set(b), was); await full(b)
  assert.deepEqual(have(b), { hooks: {}, env: { B: '1' }, model: 'opus' })
  end()
})

test('runSync: a Claude setting this version does not send stays on its computer and changes nothing there or elsewhere', async () => {
  const { a, b, full, model, both, end } = await inStep('odd')
  model(a, 'anthropic/claude-opus'); await full(a); await full(b); await full(b); await full(a)
  assert.deepEqual(both(), ['anthropic/claude-opus', 'opus'])
  model(b, 'sonnet'); await full(b); await full(a); await full(b)
  assert.deepEqual(both(), ['anthropic/claude-opus', 'sonnet'])
  end()
})

test('runSync: cut off while settings are put to use, it still knows the notes it brought', async () => {
  const { x, bare, a, b } = pair('cut')
  w(a.v('n.md'), 'one\ntwo\n'); await a.sync(); await b.sync(); w(a.v('n.md'), 'one\ntwo a\n'); await a.sync()
  const state = path.join(b.h, 'state.json'); let during = ''
  await runSync({ repoDir: path.join(b.h, 'repo'), remote: bare, stateFile: state, backupDir: b.backups, host: 'b', map: buildMapping({ projects: b.projects, claudeProjects: b.d.claude, vault: b.d.vault, sbDir: b.d.sb }),
    apply: { 'prefs/groups.json': async () => { during = r(state)!; return true } } })
  assert.equal(during, '', 'nothing of it came, so it is not put to use')
  w(path.join(a.d.sb, 'groups.json'), '{"g":1}'); w(a.v('n.md'), 'one\ntwo b\n'); await a.sync()
  await runSync({ repoDir: path.join(b.h, 'repo'), remote: bare, stateFile: state, backupDir: b.backups, host: 'b', map: buildMapping({ projects: b.projects, claudeProjects: b.d.claude, vault: b.d.vault, sbDir: b.d.sb }),
    apply: { 'prefs/groups.json': async () => { during = r(state)!; return true } } })
  // As a run killed there left it.
  w(state, during); w(a.v('n.md'), 'one\ntwo c\n'); await a.sync(); await b.sync(); await a.sync()
  assert.deepEqual([r(a.v('n.md')), r(b.v('n.md'))], ['one\ntwo c\n', 'one\ntwo c\n'])
  assert.equal(JSON.parse(during).files['prefs/groups.json'], undefined)
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: Claude settings that came in but could not be put in place undo nothing on the other computer', async () => {
  const { root, a, b, set, have, full } = claudePair('apply')
  w(set(a), '{"model":"opus","theme":"dark","env":{"A":"1"}}'); await full(a)
  // A new computer whose settings file cannot be read on its first sync.
  w(set(b), '{"hooks":{}}')
  assert.deepEqual((await full(b, () => w(set(b), '{"hooks":'))).failed, ['prefs/claude-settings.json'])
  w(set(b), '{"hooks":{}}'); await full(b); await full(a)
  assert.deepEqual(have(a), { model: 'opus', theme: 'dark', env: { A: '1' } })
  assert.deepEqual(have(b), { model: 'opus', theme: 'dark', hooks: {} })
  // Broken here for the whole run in which the other one's change comes.
  w(set(a), '{"model":"opus","theme":"light"}'); await full(a)
  const was = r(set(b))!; w(set(b), was.slice(0, -3)); await full(b); w(set(b), was); await full(b); await full(a)
  for (const m of [a, b]) assert.equal(have(m).theme, 'light')
  // Half written when the run starts, whole again before it ends: the edit made here stays and travels.
  w(set(b), '{"model":"op'); await full(b, () => w(set(b), '{"model":"sonnet","theme":"light"}'))
  assert.equal(have(b).model, 'sonnet')
  await full(b); await full(a)
  assert.equal(have(a).model, 'sonnet')
  fs.rmSync(root, { recursive: true, force: true })
})

test('runSync: a settings file that holds only null is not sent and stops nothing', async () => {
  const { root, a, b } = twoPrefs('null', {})
  a.put('controls.json', { phone: true }); await a.sync(); await b.sync()
  b.put('controls.json', { phone: false }); await b.sync(); a.put('controls.json', 'null'); await a.sync()
  assert.deepEqual(a.get('controls.json'), { phone: false })
  fs.rmSync(root, { recursive: true, force: true })
})
