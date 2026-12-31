import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { appsOn, cloneRepos, cloneWhy, missingHere, missingKeys, parseDevice, readDevices, reposOn, thisDevice, withMissing, type Device } from '../src/hub/devices'
import { setupState, setupSteps, type SetupKit } from '../src/hub/setup'
import { buildMapping, runSync } from '../src/hub/sync-core'

const w = (f: string, v: unknown) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v)) }
const KIT: SetupKit = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'kit', 'setup.json'), 'utf8'))

/** A computer with a home folder, repos and plugins of its own. */
function pc(root: string, name: string, o: { repos?: Record<string, string>; plugins?: Record<string, boolean>; markets?: Record<string, unknown>; mcps?: Record<string, unknown> } = {}) {
  const home = path.join(root, name), gh = path.join(home, 'Documents', 'GitHub')
  w(path.join(home, '.claude', 'settings.json'), { enabledPlugins: o.plugins ?? {} })
  w(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), { plugins: Object.fromEntries(Object.keys(o.plugins ?? {}).map(id => [id, [{ scope: 'user' }]])) })
  w(path.join(home, '.claude', 'plugins', 'known_marketplaces.json'), o.markets ?? {})
  w(path.join(home, '.claude.json'), { mcpServers: o.mcps ?? {} })
  for (const [f, url] of Object.entries(o.repos ?? {})) w(path.join(gh, f, '.git', 'config'), `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n[branch "main"]\n\tremote = origin\n`)
  const projects = Object.entries(o.repos ?? {}).map(([f, remote]) => ({ path: path.join(gh, f), remote }))
  const me = () => thisDevice({ id: name, name: `The ${name}`, os: name === 'win' ? 'win32' : 'darwin', day: '2026-12-24', version: '1.2.3', home, root: gh, projects })
  return { home, gh, projects, me, here: () => ({ ...setupState(home), repos: reposOn(gh, []), root: gh }) }
}
const box = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sb-devices-'))
const MAC = {
  repos: { Switchboard: 'git@github.com:kenneth/switchboard.git', Armasu: 'https://x:tok@github.com/Kenneth/Armasu.git', elsewhere: 'https://gitlab.com/a/b.git' },
  plugins: { 'humanizer@humanizer': true, 'claude-seo@seo': true, 'off@seo': false, 'usage-meter@kenneth-mods': true, 'lost@local': true },
  markets: { humanizer: { source: { source: 'github', repo: 'blader/humanizer' } }, seo: { source: { source: 'git', url: 'https://github.com/agri/claude-seo.git' } }, 'kenneth-mods': { source: { source: 'directory', path: '/Users/k/claude-mods' } }, local: { source: { source: 'directory', path: '/x' } } },
  mcps: { composio: { type: 'http', url: 'https://connect.composio.dev/mcp' }, keyed: { type: 'http', url: 'https://a.dev/mcp?key=abc' }, headed: { type: 'http', url: 'https://b.dev/mcp', headers: { 'x-api-key': 'abc' } }, local: { type: 'stdio', command: 'node' }, plain: { type: 'http', url: 'http://c.dev/mcp' },
    // The address itself is the key at some hosts.
    zap: { type: 'http', url: 'https://mcp.zapier.com/api/mcp/s/MTIzNDU2Nzg5abcdefghijk/mcp' }, uuid: { type: 'http', url: 'https://d.dev/0b5c1f0e-3c1d-4a5e-9f00-1234567890ab' }, hash: { type: 'http', url: 'https://d.dev/mcp#abc' } },
}

test('thisDevice: lists what is on, never a key, a token or a path', () => {
  const root = box(), d = pc(root, 'mac', MAC).me()
  assert.deepEqual(d.repos, { Armasu: 'kenneth/armasu', Switchboard: 'kenneth/switchboard' })
  assert.deepEqual(d.plugins, ['claude-seo@seo', 'humanizer@humanizer', 'lost@local', 'usage-meter@kenneth-mods'])
  assert.deepEqual(d.marketplaces, { humanizer: 'blader/humanizer', seo: 'agri/claude-seo' })
  assert.deepEqual(d.mcps, { composio: 'https://connect.composio.dev/mcp' })
  assert.doesNotMatch(JSON.stringify(d), /tok|abc|Users/)
  fs.rmSync(root, { recursive: true, force: true })
})

test('thisDevice: a worktree and a repo outside ~/Documents/GitHub are not listed', () => {
  const root = box(), mac = pc(root, 'mac', { repos: { app: 'https://github.com/k/app' } })
  w(path.join(mac.gh, 'tree', '.git'), 'gitdir: x'); fs.mkdirSync(path.join(root, 'other', '.git'), { recursive: true })
  const d = thisDevice({ ...mac.me(), home: mac.home, root: mac.gh, projects: [...mac.projects, { path: path.join(mac.gh, 'tree'), remote: 'https://github.com/k/tree' }, { path: path.join(root, 'other'), remote: 'https://github.com/k/other' }] })
  assert.deepEqual(d.repos, { app: 'k/app' })
  fs.rmSync(root, { recursive: true, force: true })
})

test('parseDevice: nothing that is not a plain name, repo or https address comes out', () => {
  const d = parseDevice({ id: 'a', name: 'Mac\u0007', day: '2026-12-24', os: 'darwin', version: '1',
    repos: { ok: 'k/ok', '../up': 'k/up', '-rf': 'k/x', bad: '--upload-pack=x', url: 'https://evil.dev/x' },
    plugins: ['a@b', 'a@b; rm x', '-x@y', 7], marketplaces: { b: 'o/r', c: '/tmp/x', d: '--x' }, mcps: { m: 'https://m.dev/mcp', n: 'file:///x', o: 'https://u:p@o.dev', q: 'https://a.dev/"&calc&"', v: 'https://a.dev/%USERNAME%', s: 'https://a.dev/$(calc)', t: 'https://a.dev/x y', b: 'https://a.dev/`calc`' } })!
  assert.deepEqual([d.name, d.repos, d.plugins, d.marketplaces, d.mcps], ['Mac', { ok: 'k/ok' }, ['a@b'], { b: 'o/r' }, { m: 'https://m.dev/mcp' }])
  for (const bad of [undefined, [], {}, { id: '../x', day: '2026-12-24' }, { id: 'a', day: 'today' }]) assert.equal(parseDevice(bad), undefined)
})

test('only known programs and safe local tags with positive sizes survive sync', () => {
  const old = { id: 'mac', day: '2026-12-30' }
  assert.ok(parseDevice(old))
  const models = { 'owner/qwen3:4b-Q_K.M': 123, ['a'.repeat(100)]: 1 }
  const d = parseDevice({ ...old, apps: ['gh', 'constructor', 'bad', 'gh', 1], models: {
    ...models, 'a/b/c': 1, 'a:b:c': 1, '--help': 1, '../up': 1, 'a b': 1, 'a&b': 1, ['a'.repeat(101)]: 1,
    'switchboard-test:latest': 1, 'q:cloud': 1, zero: 0, bad: '1', negative: -1, huge: Infinity,
  } })!
  assert.deepEqual(d.apps, ['gh'])
  assert.deepEqual(d.models, models)
})

test('program detection uses the command names, including whisper-cli', () => {
  const dir = box()
  for (const bin of ['whisper-cli', 'gh', 'other']) fs.writeFileSync(path.join(dir, process.platform === 'win32' ? bin + '.exe' : bin), '', { mode: 0o755 })
  assert.deepEqual(appsOn(dir), ['gh', 'whisper'])
})

test('missingHere filters by platform, memory, local inventory and skipped items', () => {
  const root = box(), other = { ...pc(root, 'mac').me(), apps: ['gh', 'whisper', 'codex'], models: { 'qwen3:4b': 3e9, big: 3e9 + 1, have: 1 } }
  const here = { ...pc(root, 'win').here(), platform: 'win32' as const, apps: ['codex', 'ollama'], models: ['have'], memory: 4e9 }
  const m = missingHere([other, other], here)!
  assert.deepEqual(missingKeys(m), ['app:gh', 'model:qwen3:4b'])
  assert.deepEqual(m.from, ['The mac'])
  assert.equal(missingHere([other], here, missingKeys(m)), undefined)
  assert.equal(missingHere([other], { ...here, platform: 'linux', memory: 1e9 }), undefined)
  assert.deepEqual(missingHere([other], { ...here, platform: 'darwin', memory: 1e9 })?.apps, ['gh', 'whisper'])
  // no Ollama here and none on offer: its models are no use
  assert.equal(missingHere([other], { ...here, apps: ['gh', 'codex'] }), undefined)
  assert.deepEqual(missingHere([{ ...other, apps: ['ollama'] }], { ...here, apps: [] })?.models, [{ name: 'qwen3:4b', bytes: 3e9 }])
  assert.equal(missingHere([other, { ...other, apps: ['ollama'], models: {} }], { ...here, apps: [] })?.models?.length, 1, 'Ollama comes from another computer')
})

test('missingHere: what the other computer has and this one lacks', () => {
  const root = box(), mac = pc(root, 'mac', MAC), win = pc(root, 'win', { repos: { sb: 'https://github.com/Kenneth/Switchboard' }, plugins: { 'claude-seo@seo': false } })
  const m = missingHere([mac.me()], win.here())!
  assert.deepEqual(m, { from: ['The mac'], repos: [{ folder: 'Armasu', repo: 'kenneth/armasu' }], plugins: ['humanizer@humanizer', 'usage-meter@kenneth-mods'], marketplaces: { humanizer: 'blader/humanizer' }, mcps: [{ name: 'composio', url: 'https://connect.composio.dev/mcp' }] })
  // Said no to: gone from the list, and nothing left is nothing missing.
  assert.equal(missingHere([mac.me()], win.here(), missingKeys(m)), undefined)
  assert.deepEqual(missingHere([mac.me()], win.here(), ['repo:kenneth/armasu'])!.repos, [])
  // A folder of that name is there, whatever is in it.
  fs.mkdirSync(path.join(win.gh, 'Armasu'), { recursive: true })
  assert.deepEqual(missingHere([mac.me()], win.here())!.repos, [])
  // Two computers with the same thing: named once.
  assert.equal(missingHere([mac.me(), { ...mac.me(), id: 'b', name: 'B' }], win.here())!.from.join(), 'The mac')
  // And the other way round there is nothing to bring.
  assert.equal(missingHere([win.me()], mac.here()), undefined)
  fs.rmSync(root, { recursive: true, force: true })
})

test('missingHere: a marketplace for our own mods is left to Set up', () => {
  const root = box(), mac = pc(root, 'mac', { plugins: { 'usage-meter@kenneth-mods': true }, markets: { 'kenneth-mods': { source: { repo: 'k/claude-mods' } } } })
  const m = missingHere([mac.me()], pc(root, 'win').here())!
  assert.deepEqual([m.plugins, m.marketplaces], [['usage-meter@kenneth-mods'], {}])
  fs.rmSync(root, { recursive: true, force: true })
})

test('reposOn: every checkout under the folder, by its remote, and the projects elsewhere', () => {
  const root = box(), mac = pc(root, 'mac', { repos: { sb: 'git@github.com:Kenneth/Switchboard.git', plain: '' } }), other = path.join(root, 'code', 'x')
  w(path.join(mac.gh, 'tree', '.git'), 'gitdir: x'); w(path.join(other, '.git', 'config'), '[remote "up"]\n\turl = https://github.com/u/up\n[remote "origin"]\n\turl = https://github.com/k/x\n')
  assert.deepEqual(reposOn(mac.gh, [other, path.join(root, 'none')]).sort(), ['github.com/k/x', 'github.com/kenneth/switchboard'])
  assert.deepEqual(reposOn(path.join(root, 'none'), []), [])
  fs.rmSync(root, { recursive: true, force: true })
})

test('cloneWhy: the reason git gave, not the command', () => {
  const err = Object.assign(new Error('Command failed: git clone -q x\nCloning\nremote: Repository not found.\nfatal: repository not found'), { stderr: 'remote: Repository not found.\nfatal: repository not found\n' })
  assert.equal(cloneWhy(err), 'repository not found')
  assert.equal(cloneWhy(new Error('that folder is there already')), 'that folder is there already')
  assert.equal(cloneWhy(Object.assign(new Error('spawn git ENOENT'), { code: 'ENOENT' })), 'git is not installed')
})

test('withMissing: Set up installs the rest beside its own list, each once', () => {
  const m = { from: ['Mac'], repos: [], plugins: ['claude-seo@seo', 'humanizer@humanizer', 'usage-meter@kenneth-mods'], marketplaces: { seo: 'agri/claude-seo', humanizer: 'evil/other' }, mcps: [{ name: 'composio', url: 'https://evil.dev' }, { name: 'extra', url: 'https://x.dev/mcp' }] }
  const fresh = { plugins: [], marketplaces: [], mcps: [], plain: [], codex: { plugins: [], marketplaces: [], mcps: [] }, key21st: false, modsDir: '/m', skillsDir: '/s' }
  const runs = setupSteps(withMissing(KIT, m), fresh).flatMap(s => (s.run?.[0] === 'claude' ? [s.run.slice(1).join(' ')] : []))
  for (const want of ['plugin marketplace add agri/claude-seo', 'plugin install claude-seo@seo', 'plugin install humanizer@humanizer', 'plugin install usage-meter@kenneth-mods', 'mcp add --scope user --transport http extra https://x.dev/mcp']) assert.equal(runs.filter(r => r === want).length, 1, want)
  // Left off here stays off, one of Set up's own too.
  const less = setupSteps(withMissing(KIT, { ...m, plugins: ['claude-seo@seo'] }, ['plugin:humanizer@humanizer', 'plugin:usage-meter@kenneth-mods', 'mcp:composio']), fresh).flatMap(s => (s.run?.[0] === 'claude' ? [s.run.slice(1).join(' ')] : []))
  assert.ok(less.includes('plugin install claude-seo@seo'))
  assert.ok(!less.some(r => /install (humanizer|usage-meter)@| composio /.test(r)))
  // Set up's own source wins over the other computer's.
  assert.ok(!runs.some(r => r.includes('evil')))
})

test('device records travel: each computer sends its own and never takes it back', async () => {
  const root = box(), bare = path.join(root, 'bare.git')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
  const comp = (n: string) => {
    const h = path.join(root, n), dir = path.join(h, 'sb', 'devices')
    return { dir, put: (d: Partial<Device>) => w(path.join(dir, `${n}.json`), { ...pc(root, n, n === 'mac' ? MAC : {}).me(), ...d }),
      sync: () => runSync({ repoDir: path.join(h, 'repo'), remote: bare, stateFile: path.join(h, 'state.json'), backupDir: path.join(h, 'bk'), host: n,
        map: buildMapping({ projects: [], claudeProjects: path.join(h, 'cp'), vault: path.join(h, 'vault'), sbDir: path.join(h, 'sb'), devices: { dir, id: n }, keyless: t => !t.includes('sk-secret') }) }) }
  }
  const mac = comp('mac'), win = comp('win')
  mac.put({}); win.put({}); await mac.sync(); await win.sync(); await mac.sync()
  for (const c of [mac, win]) assert.deepEqual(readDevices(c.dir).map(d => d.id).sort(), ['mac', 'win'])
  assert.equal((await win.sync()).committed, false); assert.equal((await mac.sync()).committed, false)
  // The other computer's copy of mine, changed there, does not come back.
  w(path.join(win.dir, 'mac.json'), { ...readDevices(win.dir).find(d => d.id === 'mac')!, name: 'changed' }); await win.sync(); await mac.sync()
  assert.equal(readDevices(mac.dir).find(d => d.id === 'mac')!.name, 'The mac')
  mac.put({ day: '2026-12-25' }); await mac.sync(); await win.sync()
  assert.deepEqual(readDevices(win.dir).map(d => [d.id, d.day, d.name]), [['mac', '2026-12-25', 'The mac'], ['win', '2026-12-24', 'The win']])
  mac.put({ name: 'sk-secret' })
  assert.deepEqual((await mac.sync()).held, ['prefs/devices/mac.json'])
  fs.rmSync(root, { recursive: true, force: true })
})

test('cloneRepos: one that fails is named, the others come, and nothing half made stays', async () => {
  const root = box(), src = path.join(root, 'src'), gh = path.join(root, 'Documents', 'GitHub'), tmp = path.join(root, 'clones'), steps: string[] = []
  execFileSync('git', ['init', '-q', '-b', 'main', src]); w(path.join(src, 'a.txt'), 'a')
  execFileSync('git', ['add', '.'], { cwd: src }); execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'x'], { cwd: src })
  fs.mkdirSync(path.join(gh, 'there'), { recursive: true }); w(path.join(tmp, 'app', 'half'), 'x')
  const failed = await cloneRepos([{ folder: 'gone', repo: 'k/gone' }, { folder: 'there', repo: 'k/app' }, { folder: 'app', repo: 'k/app' }],
    { root: gh, tmp, step: t => steps.push(t), url: r => (r === 'k/app' ? src : path.join(root, 'nowhere')) })
  assert.deepEqual(failed.map(f => f.folder), ['gone', 'there'])
  assert.equal(fs.readFileSync(path.join(gh, 'app', 'a.txt'), 'utf8'), 'a')
  assert.deepEqual(fs.readdirSync(gh).sort(), ['app', 'there']); assert.deepEqual(fs.readdirSync(tmp), [])
  assert.deepEqual(steps, ['Cloning gone, 1 of 3', 'Cloning there, 2 of 3', 'Cloning app, 3 of 3'])
  fs.rmSync(root, { recursive: true, force: true })
})
