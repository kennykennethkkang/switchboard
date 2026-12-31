import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { HOOK_EVENTS } from '../src/hook-entries'
import { checkHealth, fixHealth, type HealthDeps } from '../src/hub/health'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'health-'))
const kit = path.join(home, 'kit')
const put = (f: string, body: string) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body) }
put(path.join(kit, 'mods', 'tab-close', '.claude-plugin', 'plugin.json'), JSON.stringify({ version: '0.1.4' }))
put(path.join(kit, 'mods', 'chat-wait', '.claude-plugin', 'plugin.json'), JSON.stringify({ version: '0.2.0' }))
put(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'tab-close@kenneth-mods': [{ version: '0.1.3' }] } }))
put(path.join(home, '.claude.json'), '{"mcpServers":{}}')

const ran: string[][] = []
let synced = false
const deps = (o: Partial<HealthDeps> = {}): HealthDeps => ({
  home, kit, mods: ['tab-close', 'chat-wait'],
  ports: () => [4000], reach: async p => p === 4000,
  webUrl: async () => 'http://localhost:4000',
  statfs: () => ({ bsize: 1000, bavail: 10e6 }),
  onPath: c => c === 'claude',
  sync: write => { if (write) synced = true; return synced ? [] : ['CLAUDE.md (older)'] },
  run: async (...a) => { ran.push(a); return true },
  ...o,
})
const by = (r: Awaited<ReturnType<typeof checkHealth>>) => Object.fromEntries(r.map(x => [x.id, x]))

test('Claude Code needs every Switchboard hook and readable settings', async () => {
  const file = path.join(home, '.claude', 'settings.json')
  const check = async () => { const r = by(await checkHealth(deps())); return r.hooks ?? r['hooks-missing'] }
  const hooks = (events: readonly string[]) => JSON.stringify({ hooks: Object.fromEntries(events.map(e => [e, [{ hooks: [{ command: 'node switchboard/hook.js' }] }]])) })
  assert.equal((await check())?.status, 'fail')
  put(file, hooks(HOOK_EVENTS.slice(1)))
  const partial = await check()
  assert.equal(partial.status, 'fail')
  assert.equal(partial.id, 'hooks-missing')
  put(file, '{bad')
  const bad = await check()
  assert.deepEqual([bad.id, bad.status], ['hooks', 'fail'])
  assert.match(bad.detail!, /settings\.json/)
  put(file, '{"hooks":{"SessionStart":[{"hooks":42}]}}')
  assert.equal((await check()).status, 'fail')
  put(file, hooks(HOOK_EVENTS))
  assert.equal((await check()).status, 'ok')
})

test('the phone and browser app has its own live check', async () => {
  assert.equal(by(await checkHealth(deps())).app?.status, 'ok')
  const app = by(await checkHealth(deps({ webUrl: async () => null }))).app
  assert.equal(app.status, 'warn')
  assert.match(app.detail!, /Reload the editor window to start it/)
  assert.equal(by(await checkHealth(deps({ webUrl: async () => { throw new Error('down') } }))).app.status, 'warn')
})

test('sync reports a note before age, and only when on', async () => {
  const check = async (on: boolean, hours: number, note?: string) => by(await checkHealth(deps({
    state: { ais: [], sync: { on, busy: false, last: Date.now() - hours * 3600e3, note } },
  }))).sync
  assert.equal(await check(false, 5, 'Offline'), undefined)
  assert.equal((await check(true, 1))?.status, 'ok')
  const late = await check(true, 5)
  assert.equal(late.status, 'warn')
  assert.equal(late.detail, 'Last synced 5 h ago')
  const note = await check(true, 5, 'Offline')
  assert.equal(note.status, 'warn')
  assert.equal(note.detail, 'Offline')
  const never = async (busy: boolean) => by(await checkHealth(deps({ state: { ais: [], sync: { on: true, busy } } }))).sync
  assert.equal((await never(false)).detail, 'Not synced yet')
  assert.equal((await never(true)).status, 'ok')
  const running = by(await checkHealth(deps({ state: { ais: [], sync: { on: true, busy: true, last: Date.now() - 5 * 3600e3 } } }))).sync
  assert.equal(running.status, 'ok')
})

test('only installed AIs known to be signed out need a sign-in', async () => {
  const results = await checkHealth(deps({ state: { ais: [
    { id: 'claude', name: 'Claude Code', installed: true, chats: 0 },
    { id: 'codex', name: 'Codex', installed: true, signedIn: false, chats: 0 },
    { id: 'hermes', name: 'Hermes', installed: false, signedIn: false, chats: 0 },
    { id: 'nemotron', name: 'Nemotron', installed: true, signedIn: false, chats: 0 },
  ] } }))
  assert.deepEqual(results.filter(r => r.id.startsWith('signin:')).map(r => [r.id, r.label, r.status, r.detail]), [['signin:codex', 'Codex', 'warn', 'Signed out']])
  const signedIn = by(await checkHealth(deps({ state: { ais: [{ id: 'codex', name: 'Codex', installed: true, signedIn: true, chats: 0 }] } })))
  assert.equal(signedIn['signin:codex'], undefined)
})

test('local-only checks Ollama and models when setup is available, including during a download', async () => {
  const missing = ['a', 'b'].map(name => ({ name, why: 'Drafts', bytes: 100 }))
  const check = async (ollama: boolean, count: number, busy?: true, localOnly = true) => by(await checkHealth(deps({ state: {
    ais: [], testLab: { localOnly, profiles: [], plans: [], agreement: [], lessons: [], runs: [] },
    localSetup: { ollama, missing: missing.slice(0, count), here: [], folder: home, busy },
  } }))).models
  assert.equal(by(await checkHealth(deps({ state: { ais: [] } }))).models, undefined)
  assert.equal(await check(false, 2, undefined, false), undefined)
  assert.equal((await check(true, 0))?.status, 'ok')
  const absent = await check(false, 0)
  assert.equal(absent.status, 'warn')
  assert.match(absent.detail!, /Ollama/)
  assert.equal((await check(true, 1)).detail, '1 model missing. Get it in Settings, Local models')
  const need = await check(true, 2)
  assert.equal(need.status, 'warn')
  assert.equal(need.detail, '2 models missing. Get them in Settings, Local models')
  const active = await check(false, 2, true)
  assert.equal(active.status, 'ok')
  assert.equal(active.detail, 'Downloading')
})

test('home disk shows free space at both cutoffs and skips an unreadable disk', async () => {
  for (const [gb, status] of [[1, 'fail'], [2, 'warn'], [9, 'warn'], [10, 'ok']] as const) {
    const disk = by(await checkHealth(deps({ statfs: dir => {
      assert.equal(dir, home)
      return { bsize: 1000, bavail: gb * 1e6 }
    } }))).disk
    assert.equal(disk?.status, status)
    assert.ok(disk.detail?.includes(`${gb} GB free`))
  }
  assert.equal(by(await checkHealth(deps({ statfs: () => { throw new Error('unavailable') } }))).disk, undefined)
})

test('each check reports its status and fixable flag', async () => {
  const r = by(await checkHealth(deps()))
  assert.equal(r.hook.status, 'ok')
  assert.equal(r.hub.status, 'ok')
  assert.equal(r.kit.status, 'warn')
  assert.equal(r.kit.fixable, true)
  assert.equal(r['mod:tab-close'].status, 'warn')
  assert.equal(r['mod:tab-close'].fixable, true)
  assert.equal(r['mod:chat-wait'].status, 'warn')
  assert.equal(r.claude.status, 'ok')
  assert.equal(r.codex.status, 'warn')
  assert.equal(r.codex.fixable, false)
  assert.equal(r['codex-plugins'], undefined)
  assert.equal(r['codex-version'], undefined)
  assert.equal(r.mcp.status, 'ok')
})

test('a mod newer than the kit is fine', async () => {
  const file = path.join(home, '.claude', 'plugins', 'installed_plugins.json'), before = fs.readFileSync(file, 'utf8')
  put(file, JSON.stringify({ plugins: { 'tab-close@kenneth-mods': [{ version: '0.1.10' }] } }))
  const r = by(await checkHealth(deps()))
  put(file, JSON.stringify({ plugins: { 'tab-close@kenneth-mods': [{ version: 'unknown' }] } }))
  const odd = by(await checkHealth(deps()))
  put(file, before)
  assert.deepEqual([r['mod:tab-close'].status, r['mod:tab-close'].detail, r['mod:tab-close'].fixable], ['ok', undefined, false])
  assert.equal(odd['mod:tab-close'].detail, 'Installed unknown, kit has 0.1.4')
})

test('unreachable port fails, broken mcp json fails, no claude fails', async () => {
  put(path.join(home, '.claude.json'), '{bad')
  const r = by(await checkHealth(deps({ reach: async () => false, onPath: () => false })))
  assert.equal(r.hook.status, 'fail')
  assert.equal(r.hub.status, 'fail')
  assert.equal(r.mcp.status, 'fail')
  assert.equal(r.claude.status, 'fail')
  assert.equal(r.hook.fixable, false)
  put(path.join(home, '.claude.json'), '{}')
})

test('fix reruns only fixable ones and returns a fresh check', async () => {
  const out = await fixHealth(['kit', 'mod:tab-close', 'codex', 'hook'], deps({ state: { ais: [], sync: { on: true, busy: false, note: 'Offline' } } }))
  assert.equal(synced, true)
  const cmds = ran.map(a => a.join(' '))
  assert.ok(cmds.some(c => /plugin update tab-close@kenneth-mods/.test(c)))
  assert.ok(!cmds.some(c => /chat-wait/.test(c)))
  assert.equal(by(out).kit.status, 'ok')
  assert.equal(by(out).sync?.detail, 'Offline')
  assert.equal(by(out).app.status, 'ok')
})

test('empty ids fix every fixable result', async () => {
  ran.length = 0
  await fixHealth([], deps())
  const cmds = ran.map(a => a.join(' '))
  assert.ok(cmds.some(c => /chat-wait@kenneth-mods/.test(c)))
})

test('Codex Fix adds validated marketplaces and plugins, then disables gated plugins in its profile', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-health-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const claude = path.join(home, '.claude'), codex = path.join(home, '.codex')
  const previous = process.env.CODEX_HOME
  process.env.CODEX_HOME = codex
  t.after(() => { if (previous === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = previous })
  const ids = ['claude-seo@seo', 'founder@seo', 'bad;cmd@seo', '--flag@seo', 'x@bad', 'x@local', 'x@unknown']
  put(path.join(claude, 'settings.json'), JSON.stringify({ enabledPlugins: Object.fromEntries(ids.map(id => [id, true])) }))
  put(path.join(claude, 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: Object.fromEntries(ids.map(id => [id, [{ installPath: home }]])) }))
  put(path.join(home, 'skills', 'one', 'SKILL.md'), '$CLAUDE_PLUGIN_ROOT')
  put(path.join(claude, 'plugins', 'known_marketplaces.json'), JSON.stringify({
    seo: { source: { source: 'github', repo: 'a/b' } }, bad: { source: { source: 'github', repo: '--bad/../repo' } }, local: { source: { source: 'directory', repo: 'a/c' } },
  }))
  const calls: string[][] = []
  const d = deps({ home, onPath: () => true, run: async (...args) => {
    calls.push(args)
    if (args[2] === 'add') fs.appendFileSync(path.join(codex, 'config.toml'), `[plugins."${args[3]}"]\n`)
    return true
  } })
  put(path.join(codex, 'config.toml'), '')
  assert.deepEqual(by(await checkHealth(d))['codex-plugins'], { id: 'codex-plugins', label: "Codex has Claude's plugins", status: 'warn', detail: 'Missing in Codex: claude-seo@seo, founder@seo', fixable: true })
  const fixed = by(await fixHealth(['codex-plugins'], d))
  assert.deepEqual(calls.map(c => c.join(' ')), ['codex plugin marketplace add a/b', 'codex plugin add claude-seo@seo', 'codex plugin add founder@seo'])
  assert.equal(fixed['codex-plugins'].status, 'ok')
  assert.equal(fixed['codex-plugins'].fixable, false)
  const profile = fs.readFileSync(path.join(codex, 'switchboard.config.toml'), 'utf8')
  for (const id of ids.slice(0, 2)) assert.ok(profile.includes(`[plugins."${id}"]\nenabled = false`))
})

test('Codex version includes the update command when behind and disappears on lookup failure', async () => {
  const check = async (newest: string) => by(await checkHealth(deps({ onPath: () => true, codexVersions: async () => {
    if (!newest) throw new Error('timeout')
    return { installed: '0.9.1', newest }
  } })))['codex-version']
  const old = await check('0.10.0')
  assert.equal(old.status, 'warn')
  assert.match(old.detail!, /Installed 0\.9\.1, newest 0\.10\.0.*npm i -g @openai\/codex/)
  assert.equal((await check('0.9.1')).status, 'ok')
  assert.equal(await check('bad'), undefined)
  assert.equal(await check(''), undefined)
})
