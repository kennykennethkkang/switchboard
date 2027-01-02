import './temp-home'
import { describe, it, after } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { execFileSync } from 'child_process'
import { DATA } from '../src/hub/devcontainer'
import { codexTrust, trustFolder, trustedWindowRoots } from '../src/hub/trust'

// native: os.tmpdir() can be an 8.3 short path on Windows (RUNNER~1), and the keys below are long ones.
const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-trust-')))
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
const file = path.join(tmp, '.claude.json')
const read = () => JSON.parse(fs.readFileSync(file, 'utf8'))
// Folders under tmp/ws stand in for the window's workspace; real dirs, since the guard resolves real paths.
const ws = path.join(tmp, 'ws'), outside = path.join(tmp, 'other')
for (const d of ['a', 'b', 'c']) fs.mkdirSync(path.join(ws, d), { recursive: true })
fs.mkdirSync(outside)
const ok = { trusted: true, roots: [ws] }
const A = fs.realpathSync.native(path.join(ws, 'a')), B = fs.realpathSync.native(path.join(ws, 'b')), C = fs.realpathSync.native(path.join(ws, 'c'))

describe('Codex per-run trust', () => {
  it('honors Ask, workspace trust, real roots and other windows', () => {
    assert.equal(codexTrust(A, { ...ok, ask: true }), undefined)
    assert.equal(codexTrust(A, { ...ok, trusted: false }), undefined)
    assert.equal(codexTrust(outside, ok), undefined)
    assert.equal(codexTrust(tmp, { trusted: true, roots: [tmp] }, tmp), undefined)
    const root = path.parse(tmp).root
    assert.equal(codexTrust(root, { trusted: true, roots: [root] }), undefined)
    assert.equal(codexTrust(A, { trusted: false, roots: [], others: [ws] }), 'projects={' + JSON.stringify(A) + '={trust_level="trusted"}}')
  })

  it('quotes a dotted key with Windows separators and quotes, skips unsafe paths', { skip: process.platform === 'win32' }, () => {
    const dir = path.join(ws, 'C:\\a.b"c')
    fs.mkdirSync(dir)
    assert.equal(codexTrust(dir, ok), 'projects={"' + ws + '/C:\\\\a.b\\"c"={trust_level="trusted"}}')
    assert.equal(codexTrust(ws + '\0', ok), undefined)
  })
})

describe('Codex trust stays inside what a root vouches for', () => {
  const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-trust-codex-')))
  after(() => fs.rmSync(base, { recursive: true, force: true }))
  const home = path.join(base, 'home'), repo = path.join(base, 'ws', 'repo'), sub = path.join(repo, 'src'), wt = path.join(base, 'wt'), pkg = path.join(wt, 'pkg')
  for (const d of [path.join(home, '.codex'), sub]) fs.mkdirSync(d, { recursive: true })
  sh(repo, 'init', '-q', '-b', 'main')
  sh(repo, '-c', 'user.email=t@t', '-c', 'user.name=T', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'init', '--allow-empty')
  sh(repo, 'worktree', 'add', '-q', wt)
  fs.mkdirSync(pkg)
  const inWs = { trusted: true, roots: [path.join(base, 'ws')] }
  const only = (...dirs: string[]) => 'projects={' + dirs.map(d => JSON.stringify(d) + '={trust_level="trusted"}').join(',') + '}'
  const forge = (name: string, gitdir: string) => {
    const dir = path.join(base, name)
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, '.git'), `gitdir: ${gitdir}\n`)
    return dir
  }

  it('never trusts a folder whose .git file points at a trusted repo or one of its worktrees', () => {
    assert.equal(codexTrust(forge('forged', path.join(repo, '.git')), inWs, home), undefined)
    assert.equal(codexTrust(forge('forged-wt', path.join(repo, '.git', 'worktrees', 'wt')), inWs, home), undefined)
    const bare = path.join(base, 'ws', 'bare.git'), bareWt = path.join(base, 'ws', 'bare-wt')
    sh(base, 'clone', '-q', '--bare', repo, bare)
    sh(bare, 'worktree', 'add', '-q', '-b', 'side', bareWt)
    assert.equal(codexTrust(forge('forged-bare', path.join(bare, 'worktrees', 'bare-wt')), { trusted: true, roots: [bareWt] }, home), undefined)
  })

  it('never trusts the folder a core.worktree above the roots names', () => {
    const up = path.join(base, 'up'), root = path.join(up, 'ws'), aimed = path.join(root, 'repo')
    fs.mkdirSync(aimed, { recursive: true })
    sh(aimed, 'init', '-q')
    sh(aimed, 'config', 'core.worktree', up)
    assert.equal(codexTrust(aimed, { trusted: true, roots: [root] }, home), only(aimed))
  })

  it('trusts a real worktree outside the roots, a folder in it, and the root of a repo whose subfolder is open', () => {
    assert.equal(codexTrust(wt, inWs, home), only(wt))
    assert.equal(codexTrust(pkg, inWs, home), only(pkg, wt))
    assert.equal(codexTrust(sub, { trusted: true, roots: [sub] }, home), only(sub, repo))
    assert.equal(codexTrust(repo, { trusted: true, roots: [sub] }, home), only(repo))
  })

  it('leaves a folder the Codex config marks untrusted alone', t => {
    const was = process.env.CODEX_HOME
    t.after(() => { if (was === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = was })
    delete process.env.CODEX_HOME
    const config = path.join(home, '.codex', 'config.toml'), q = JSON.stringify
    const says = (toml: string, cwd = sub) => { fs.writeFileSync(config, toml); return codexTrust(cwd, inWs, home) }
    for (const d of [sub, repo]) {
      assert.equal(says(`model = "x"\n\n[projects.${q(d)}] # [mine]\n# trust_level asked\ntrust_level = "untrusted"\n`), undefined)
      assert.equal(says(`[projects.'${d}']\ntrust_level = 'untrusted'\n`), undefined)
      assert.equal(says(`[projects]\n"/z" = {}\n${q(d)} = { trust_level = "untrusted" }\n`), undefined)
      assert.equal(says(`projects."/z".trust_level = "trusted"\nprojects.${q(d)}.trust_level = "untrusted"\n`), undefined)
    }
    // Spelled in a way the pattern cannot tie to a folder, or too big to search: no override at all.
    const other = `[projects.${q(path.join(base, 'else'))}]`
    for (const toml of [`${other}\n"trust_level" = "untrusted"\n`, `${other} # trust_level\ntrust_level = """untrusted"""\n`, `${other}\ntrust_level = "untrusted"\n${'x = 1\n'.repeat(20_000)}`]) assert.equal(says(toml), undefined)
    assert.equal(says(`${other}\ntrust_level = "untrusted"\n`), only(sub, repo))
    // A no on the main checkout covers its worktrees.
    assert.equal(says(`[projects.${q(repo)}]\ntrust_level = "untrusted"\n`, wt), undefined)
    assert.equal(says(`[projects.${q(repo)}]\ntrust_level = "trusted"\n\n[projects.${q(wt)}]\ntrust_level = "untrusted"\n`), only(sub, repo))
    fs.rmSync(config)
    process.env.CODEX_HOME = path.join(base, 'codex-home')
    fs.mkdirSync(process.env.CODEX_HOME)
    assert.equal(codexTrust(sub, inWs, home), only(sub, repo))
    fs.writeFileSync(path.join(process.env.CODEX_HOME, 'config.toml'), `[projects.${q(repo)}]\ntrust_level = "untrusted"\n`)
    assert.equal(codexTrust(sub, inWs, home), undefined)
  })
})

describe('trustFolder', () => {
  it('marks the exact folder trusted and keeps every other key', () => {
    fs.writeFileSync(file, JSON.stringify({ numStartups: 3, projects: { [A]: { allowedTools: ['x'] }, [B]: { hasTrustDialogAccepted: false, mcpServers: {} } } }))
    trustFolder(A, ok, file, tmp)
    trustFolder(`${B}/`, ok, file, tmp)
    trustFolder(C, ok, file, tmp)
    const j = read()
    assert.equal(j.numStartups, 3)
    assert.deepEqual(j.projects[A], { allowedTools: ['x'], hasTrustDialogAccepted: true })
    assert.deepEqual(j.projects[B], { hasTrustDialogAccepted: true, mcpServers: {} })
    assert.deepEqual(j.projects[C], { hasTrustDialogAccepted: true })
  })

  it('does not follow links while marking the container login trusted', () => {
    fs.mkdirSync(DATA, { recursive: true })
    const config = path.join(DATA, '.claude.json'), other = path.join(DATA, 'other')
    fs.writeFileSync(other, '{}')
    fs.symlinkSync(other, config)
    trustFolder(A, ok, config, tmp)
    assert.equal(fs.readFileSync(other, 'utf8'), '{}')
    fs.unlinkSync(config)
    fs.writeFileSync(config, '{}')
    fs.symlinkSync(other, config + '.' + process.pid + '.tmp')
    trustFolder(A, ok, config, tmp)
    assert.equal(fs.readFileSync(other, 'utf8'), '{}')
    assert.equal(JSON.parse(fs.readFileSync(config, 'utf8')).projects[A].hasTrustDialogAccepted, true)
  })

  it('writes nothing with Ask before actions on', () => {
    fs.writeFileSync(file, JSON.stringify({ projects: {} }))
    trustFolder(A, { ...ok, ask: true }, file, tmp)
    assert.deepEqual(read(), { projects: {} })
  })

  it('waits on a fresh Claude lock, clears a stale one, and frees it after', () => {
    const lock = `${file}.lock`
    fs.writeFileSync(file, JSON.stringify({ projects: {} }))
    fs.mkdirSync(lock)
    const t = Date.now()
    trustFolder(A, ok, file, tmp)
    assert.ok(Date.now() - t >= 900, 'waited')
    assert.deepEqual(read(), { projects: {} }, 'held lock: no write')
    const old = new Date(Date.now() - 60_000)
    fs.utimesSync(lock, old, old)
    trustFolder(A, ok, file, tmp)
    assert.equal(read().projects[A].hasTrustDialogAccepted, true)
    assert.ok(!fs.existsSync(lock))
  })

  it('gives up on a stale lock it cannot clear', () => {
    const lock = `${file}.lock`
    fs.writeFileSync(file, JSON.stringify({ projects: {} }))
    fs.mkdirSync(lock)
    fs.writeFileSync(path.join(lock, 'x'), '')
    const old = new Date(Date.now() - 60_000)
    fs.utimesSync(lock, old, old)
    const t = Date.now()
    trustFolder(A, ok, file, tmp)
    assert.ok(Date.now() - t < 5000, 'bounded')
    assert.deepEqual(read(), { projects: {} })
    fs.rmSync(lock, { recursive: true })
  })

  it('leaves the file alone when already trusted', () => {
    fs.writeFileSync(file, JSON.stringify({ projects: { [A]: { hasTrustDialogAccepted: true } } }))
    fs.utimesSync(file, 1, 1)
    trustFolder(A, ok, file, tmp)
    assert.equal(fs.statSync(file).mtimeMs, 1000)
  })

  it('never trusts the home folder or the root', () => {
    fs.writeFileSync(file, '{}')
    trustFolder(tmp, { trusted: true, roots: [tmp, '/'] }, file, tmp)
    trustFolder('/', { trusted: true, roots: ['/'] }, file, tmp)
    assert.deepEqual(read(), {})
  })

  it('skips an untrusted workspace, a folder outside it, and a symlink out of it', () => {
    fs.writeFileSync(file, '{}')
    trustFolder(A, { trusted: false, roots: [ws] }, file, tmp)
    trustFolder(outside, ok, file, tmp)
    trustFolder(A, { trusted: true, roots: [] }, file, tmp)
    // ws-sibling shares the prefix but is not under ws.
    fs.mkdirSync(`${ws}-sibling`)
    trustFolder(`${ws}-sibling`, ok, file, tmp)
    fs.symlinkSync(outside, path.join(ws, 'link'))
    trustFolder(path.join(ws, 'link'), ok, file, tmp)
    trustFolder(path.join(ws, 'missing'), ok, file, tmp)
    assert.deepEqual(read(), {})
    trustFolder(path.join(ws, '..', 'ws', 'a'), ok, file, tmp)
    assert.deepEqual(Object.keys(read().projects), [A])
  })

  it('never throws, and never writes over a file it cannot read', () => {
    fs.writeFileSync(file, '{broken')
    trustFolder(A, ok, file, tmp)
    assert.equal(fs.readFileSync(file, 'utf8'), '{broken')
    trustFolder(A, ok, path.join(tmp, 'missing', '.claude.json'), tmp)
    assert.ok(!fs.existsSync(path.join(tmp, 'missing')))
  })
})

describe('trustFolder keys and other windows', () => {
  const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-trust-git-')))
  after(() => fs.rmSync(base, { recursive: true, force: true }))
  const json = path.join(base, '.claude.json')
  const keys = () => Object.keys(JSON.parse(fs.readFileSync(json, 'utf8')).projects ?? {})
  const repo = path.join(base, 'repo'), sub = path.join(repo, 'src', 'deep'), wt = path.join(base, 'wt'), plain = path.join(base, 'plain', 'x')
  const all = { trusted: true, roots: [base] }
  fs.mkdirSync(sub, { recursive: true }); fs.mkdirSync(plain, { recursive: true })
  sh(repo, 'init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(repo, 'f.txt'), '1\n')
  sh(repo, 'add', '.'); sh(repo, '-c', 'user.email=t@t', '-c', 'user.name=T', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'init')
  sh(repo, 'worktree', 'add', '-q', wt)

  it('trusts the working folder and its own git top for Codex', () => {
    const entry = (d: string) => JSON.stringify(d) + '={trust_level="trusted"}'
    assert.equal(codexTrust(sub, all), 'projects={' + entry(sub) + ',' + entry(repo) + '}')
    assert.equal(codexTrust(wt, { trusted: true, roots: [repo] }), 'projects={' + entry(wt) + '}')
  })

  it('never adds a sibling when git output loses trailing whitespace', { skip: process.platform === 'win32' }, () => {
    const space = repo + ' '
    fs.mkdirSync(space)
    sh(space, 'init', '-q')
    assert.equal(codexTrust(space, { trusted: true, roots: [space] }), undefined)
  })

  it('a repo subfolder writes the repo root; a worktree writes the main checkout; a plain folder writes itself', () => {
    fs.writeFileSync(json, '{}')
    trustFolder(sub, all, json, tmp)
    assert.deepEqual(keys(), [fs.realpathSync.native(repo)])
    fs.writeFileSync(json, '{}')
    trustFolder(wt, all, json, tmp)
    assert.deepEqual(keys(), [fs.realpathSync.native(repo)])
    fs.writeFileSync(json, '{}')
    trustFolder(plain, all, json, tmp)
    assert.deepEqual(keys(), [fs.realpathSync.native(plain)])
  })

  const windows = path.join(base, 'windows')
  fs.mkdirSync(windows)
  const win = (name: string, w: object) => fs.writeFileSync(path.join(windows, `${name}-1.json`), JSON.stringify({ port: 1, hubToken: 't', ...w }))

  it('trusts inside another live window that says trusted; never a dead one or one that says untrusted', () => {
    win('dead', { pid: 999_999_9, workspace: repo, trusted: true })
    win('untrusted', { pid: process.pid, workspace: repo, trusted: false })
    win('older', { pid: process.pid, workspace: repo })
    fs.writeFileSync(json, '{}')
    // This window is untrusted, and no other live window vouches for repo.
    trustFolder(sub, { trusted: false, roots: [repo], others: trustedWindowRoots(windows) }, json, tmp)
    trustFolder(sub, { trusted: true, roots: [], others: trustedWindowRoots(windows) }, json, tmp)
    assert.deepEqual(keys(), [])
    win('live', { pid: process.pid, workspace: repo, trusted: true })
    assert.deepEqual(trustedWindowRoots(windows), [repo])
    trustFolder(sub, { trusted: false, roots: [], others: trustedWindowRoots(windows) }, json, tmp)
    assert.deepEqual(keys(), [fs.realpathSync.native(repo)])
  })
})

describe('trustFolder: a trusted root vouches for its own repository', () => {
  const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-trust-same-')))
  after(() => fs.rmSync(base, { recursive: true, force: true }))
  const json = path.join(base, '.claude.json')
  const keys = () => Object.keys(JSON.parse(fs.readFileSync(json, 'utf8')).projects ?? {})
  const init = (dir: string) => {
    fs.mkdirSync(dir, { recursive: true })
    sh(dir, 'init', '-q', '-b', 'main')
    fs.writeFileSync(path.join(dir, 'f.txt'), '1\n')
    sh(dir, 'add', '.'); sh(dir, '-c', 'user.email=t@t', '-c', 'user.name=T', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'init')
  }
  const outer = path.join(base, 'outer'), sub = path.join(outer, 'pkg'), wt = path.join(base, 'wt'), nested = path.join(outer, 'nested')
  const lib = path.join(base, 'lib'), other = path.join(base, 'other'), plain = path.join(base, 'plain')
  init(outer); init(nested); init(lib); init(other)
  fs.mkdirSync(sub); fs.mkdirSync(plain)
  sh(outer, 'worktree', 'add', '-q', wt)
  sh(outer, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', lib, 'mods/lib')
  const subm = path.join(outer, 'mods', 'lib')
  const only = (root: string) => ({ trusted: true, roots: [root] })
  const run = (cwd: string, root: string) => { fs.writeFileSync(json, '{}'); trustFolder(cwd, only(root), json, base); return keys() }

  it('a window on a repo subfolder or a worktree trusts the repo root', () => {
    const realOuter = fs.realpathSync.native(outer)
    assert.deepEqual(run(sub, sub), [realOuter])
    assert.deepEqual(run(wt, wt), [realOuter])
    // Another live trusted window on the worktree vouches the same way.
    fs.writeFileSync(json, '{}')
    trustFolder(sub, { trusted: false, roots: [], others: [wt] }, json, base)
    assert.deepEqual(keys(), [realOuter])
  })

  it('a nested repo or submodule never vouches for the repo around it; an unrelated repo or a git failure refuses', () => {
    assert.deepEqual(run(outer, nested), [])
    assert.deepEqual(run(outer, subm), [])
    assert.deepEqual(run(outer, other), [])
    assert.deepEqual(run(outer, plain), [])
    assert.deepEqual(run(outer, path.join(base, 'missing')), [])
  })
})
