/**
 * Unit tests for v0.16.0: a chat's changes (git diff of its folder), History note
 * search, the browser link and the terminal keybinding pass-through. Pure parts only.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as http from 'http'
import * as os from 'os'
import * as path from 'path'
import { execFileSync } from 'child_process'
import { phoneCode } from '../src/hub/lan'
import { ensureWeb, insideCwd, keepWeb, keepWebRetrying, parseChanges, phoneUrls, safeFile, servesLive, webUrl } from '../src/hub/local'
import { readChanges, worktreeSince } from '../src/hub/git'
import { noteSnippet, searchNotes } from '../src/hub/chains'
import { withSkipShell } from '../src/hub/controls'
import type { ArchivedChat } from '../src/hub/types'

const DIFF = [
  'diff --git a/auth/middleware.ts b/auth/middleware.ts',
  'index 1..2 100644',
  '--- a/auth/middleware.ts',
  '+++ b/auth/middleware.ts',
  '@@ -1,2 +1,2 @@',
  '-old',
  '+new',
  'diff --git a/lib/new.ts b/lib/new.ts',
  'new file mode 100644',
  '--- /dev/null',
  '+++ b/lib/new.ts',
  '@@ -0,0 +1 @@',
  '+hello',
  'diff --git a/gone.ts b/gone.ts',
  'deleted file mode 100644',
  '--- a/gone.ts',
  '+++ /dev/null',
  '@@ -1 +0,0 @@',
  '-bye',
  'diff --git a/logo.png b/logo.png',
  'Binary files a/logo.png and b/logo.png differ',
  '',
].join('\n')
const NUMSTAT = '1\t1\tauth/middleware.ts\n1\t0\tlib/new.ts\n0\t1\tgone.ts\n-\t-\tlogo.png\n'

describe('changes', () => {
  it('lists each changed file with counts, status and its diff from the first hunk', () => {
    const files = parseChanges(NUMSTAT, DIFF, [])
    assert.deepEqual(files.map(f => [f.path, f.added, f.removed, f.status]), [
      ['auth/middleware.ts', 1, 1, 'modified'], ['lib/new.ts', 1, 0, 'added'], ['gone.ts', 0, 1, 'deleted'], ['logo.png', 0, 0, 'modified'],
    ])
    assert.equal(files[0].diff, '@@ -1,2 +1,2 @@\n-old\n+new')
    assert.equal(files[3].diff, undefined)
    assert.match(files[3].note ?? '', /Binary/)
  })

  it('shows an untracked file as all added, and notes a binary or huge one instead of its text', () => {
    const files = parseChanges('', '', [{ path: 'notes.md', text: 'a\nb\n' }, { path: 'pic.jpg', binary: true }, { path: 'big.log', text: 'x\n'.repeat(5000) }])
    assert.deepEqual(files.map(f => [f.path, f.added, f.status]), [['notes.md', 2, 'untracked'], ['pic.jpg', 0, 'untracked'], ['big.log', 5000, 'untracked']])
    assert.equal(files[0].diff, '+a\n+b')
    assert.match(files[1].note ?? '', /Binary/)
    assert.equal(files[2].diff, undefined)
    assert.match(files[2].note ?? '', /too big/i)
  })

  it('keeps only paths inside the chat folder', () => {
    assert.equal(insideCwd('/u/app', 'src/a.ts'), true)
    for (const bad of ['../x', '/etc/passwd', 'src/../../x', '', '.']) assert.equal(insideCwd('/u/app', bad), false, bad)
    assert.deepEqual(parseChanges('1\t0\t../x\n', '', [{ path: '../y', text: 'a' }]).map(f => f.path), [])
  })
})

describe('worktree changes', () => {
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()
  const write = (dir: string, file: string, text: string) => fs.writeFileSync(path.join(dir, file), text + '\n')
  const setup = (t: import('node:test').TestContext) => {
    const main = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-changes-')))
    t.after(() => fs.rmSync(main, { recursive: true, force: true }))
    git(main, 'init', '-q', '-b', 'main')
    fs.mkdirSync(path.join(main, 'sub'))
    write(main, 'sub/a', 'start')
    git(main, 'add', '.')
    git(main, 'commit', '-qm', 'start')
    const wt = path.join(main, '.claude', 'worktrees', 'chat')
    git(main, 'worktree', 'add', '-q', '-b', 'chat', wt)
    return { main, wt, base: git(main, 'rev-parse', 'HEAD') }
  }

  it('compares committed, edited again and deleted files to the same starting point', async t => {
    const { wt, base } = setup(t)
    write(wt, 'sub/a', 'committed')
    git(wt, 'commit', '-qam', 'edit')
    assert.equal((await readChanges(wt, base))[0]?.diff, '@@ -1 +1 @@\n-start\n+committed')
    assert.deepEqual(await worktreeSince(wt), { base, commits: 1 })
    write(wt, 'sub/a', 'again')
    assert.equal((await readChanges(wt, base))[0].diff, '@@ -1 +1 @@\n-start\n+again')
    fs.unlinkSync(path.join(wt, 'sub/a'))
    const [gone] = await readChanges(wt, base)
    assert.equal(gone.status, 'deleted')
    assert.match(gone.diff!, /-start/)
  })

  it('keeps committed additions and untracked files in the chat folder when main advances', async t => {
    const { main, wt, base } = setup(t)
    write(wt, 'outside', 'outside')
    git(wt, 'add', 'outside')
    git(wt, 'commit', '-qm', 'outside')
    write(wt, 'sub/new', 'inside')
    git(wt, 'add', 'sub/new')
    git(wt, 'commit', '-qm', 'inside')
    write(wt, 'sub/draft', 'draft')
    write(main, 'sub/a', 'only on main')
    git(main, 'commit', '-qam', 'main moves')
    const cwd = path.join(wt, 'sub'), since = await worktreeSince(cwd)
    assert.deepEqual(since, { base, commits: 2 })
    assert.deepEqual((await readChanges(cwd, since.base)).map(f => [f.path, f.status]), [['new', 'added'], ['draft', 'untracked']])
  })

  it('shows only uncommitted edits on a plain checkout, a fresh copy or a merged branch', async t => {
    const { main, wt } = setup(t)
    assert.equal(await worktreeSince(main), undefined)
    assert.equal(await worktreeSince(wt), undefined)
    write(wt, 'sub/a', 'merged')
    git(wt, 'commit', '-qam', 'edit')
    git(main, 'merge', '-q', '--ff-only', 'chat')
    write(wt, 'sub/a', 'draft')
    const since = await worktreeSince(wt)
    const [draft] = await readChanges(wt, since?.base)
    assert.equal(since, undefined)
    assert.equal(draft.diff, '@@ -1 +1 @@\n-merged\n+draft')
    write(main, 'sub/a', 'local')
    assert.equal((await readChanges(path.join(main, 'sub')))[0].diff, '@@ -1 +1 @@\n-merged\n+local')
  })

  it('handles a detached worktree and a failed lookup', async t => {
    const { main, base } = setup(t)
    const detached = path.join(main, 'detached')
    git(main, 'worktree', 'add', '-q', '--detach', detached)
    git(detached, 'commit', '--allow-empty', '-qm', 'detached')
    assert.deepEqual(await worktreeSince(detached), { base, commits: 1 })
    assert.equal(await worktreeSince(path.join(main, 'missing')), undefined)
  })

  it('falls back to uncommitted changes if main has no HEAD to compare against', async t => {
    const { main, wt } = setup(t)
    write(wt, 'sub/a', 'saved')
    git(wt, 'commit', '-qam', 'edit')
    git(main, 'symbolic-ref', 'HEAD', 'refs/heads/unborn')
    write(wt, 'sub/a', 'draft')
    const since = await worktreeSince(wt)
    assert.equal((await readChanges(wt, since?.base))[0].diff, '@@ -1 +1 @@\n-saved\n+draft')
    assert.equal(since, undefined)
  })
})

describe('changes: files with no diff', () => {
  it('gives a binary or big file another rev when its content changes', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-rev-'))
    try {
      const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir })
      fs.writeFileSync(path.join(dir, 'pic.bin'), Buffer.from([0, 1, 2]))
      git('init', '-q'); git('add', '.'); git('commit', '-qm', 'one')
      const revs = async (byte: number, line: string) => {
        fs.writeFileSync(path.join(dir, 'pic.bin'), Buffer.from([0, 1, byte]))
        fs.writeFileSync(path.join(dir, 'new.log'), `${line}\n`.repeat(5000))
        const files = await readChanges(dir)
        assert.deepEqual(files.map(f => [f.path, f.diff]), [['pic.bin', undefined], ['new.log', undefined]])
        return files.map(f => f.rev)
      }
      const [a, b] = await revs(3, 'xx'), [c, d] = await revs(4, 'y')
      assert.ok(a && b && c && d)
      assert.notEqual(a, c)
      assert.notEqual(b, d)
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })
})

describe('changes: links and odd paths', () => {
  it('keys each diff by its numstat path, so a path holding " b/" keeps its own diff', () => {
    const diff = ['diff --git a/a b/c.txt b/a b/c.txt', '--- a/a b/c.txt', '+++ b/a b/c.txt', '@@ -1 +1 @@', '-x', '+y', ''].join('\n')
    const [f] = parseChanges('1\t1\ta b/c.txt\n', diff, [])
    assert.equal(f.path, 'a b/c.txt')
    assert.equal(f.diff, '@@ -1 +1 @@\n-x\n+y')
  })

  it('never reads or opens through a symlink, nor a file whose real path leaves the folder', async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-links-')))
    const repo = path.join(root, 'repo')
    fs.mkdirSync(path.join(repo, 'sub'), { recursive: true })
    fs.writeFileSync(path.join(root, 'secret.txt'), 'SECRET-OUTSIDE')
    fs.writeFileSync(path.join(repo, 'ok.txt'), 'fine\n')
    fs.symlinkSync(path.join(root, 'secret.txt'), path.join(repo, 'leak.txt'))
    fs.symlinkSync(root, path.join(repo, 'sub', 'up'))
    assert.equal(await safeFile(repo, 'ok.txt'), fs.realpathSync.native(path.join(repo, 'ok.txt')))
    assert.equal(await safeFile(repo, 'leak.txt'), undefined)
    assert.equal(await safeFile(repo, 'sub/up/secret.txt'), undefined)
    assert.equal(await safeFile(repo, '../secret.txt'), undefined)
    execFileSync('git', ['init', '-q', repo])
    const files = await readChanges(repo)
    assert.ok(!JSON.stringify(files).includes('SECRET-OUTSIDE'))
    const leak = files.find(f => f.path === 'leak.txt')
    assert.equal(leak?.diff, undefined)
    assert.match(leak?.note ?? '', /symlink/i)
    assert.equal(files.find(f => f.path === 'ok.txt')?.diff, '+fine')
  })
})

describe('History note search', () => {
  it('cuts a snippet around the first match, case-insensitive', () => {
    const text = `${'a'.repeat(200)} the Cookie check skipped SameSite ${'b'.repeat(200)}`
    const s = noteSnippet(text, 'cookie') ?? ''
    assert.match(s, /Cookie check/)
    assert.ok(s.startsWith('...') && s.endsWith('...'))
    assert.ok(s.length < 160)
    assert.equal(noteSnippet(text, 'nothere'), undefined)
    assert.equal(noteSnippet('Short cookie note', 'cookie'), 'Short cookie note')
  })

  it('reads only notes under the handoffs folder and finds words in them', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-notes-'))
    const handoffs = path.join(home, '.claude', 'handoffs')
    fs.mkdirSync(path.join(handoffs, 'p'), { recursive: true })
    fs.writeFileSync(path.join(handoffs, 'p', 'a.md'), 'Fixed the cookie banner')
    fs.writeFileSync(path.join(home, 'outside.md'), 'cookie outside')
    const row = (sessionId: string, note: string): ArchivedChat => ({ sessionId, ai: 'claude', name: 'n', origin: 'n', version: 1, cwd: '/u', project: 'u', note, archivedAt: 1 })
    const hits = searchNotes([row('a', path.join(handoffs, 'p', 'a.md')), row('b', path.join(home, 'outside.md')), row('c', path.join(handoffs, 'p', '..', '..', '..', 'outside.md'))], 'COOKIE', handoffs)
    assert.deepEqual(hits.map(h => h.sessionId), ['a'])
    assert.match(hits[0].snippet, /cookie banner/)
    assert.deepEqual(searchNotes([row('a', path.join(handoffs, 'p', 'a.md'))], ' ', handoffs), [])
  })
})

describe('browser link', () => {
  const appDir = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-web-'))
    fs.mkdirSync(path.join(root, 'app', 'dist'), { recursive: true })
    fs.writeFileSync(path.join(root, 'app', 'dist', 'app.js'), '')
    return root
  }
  const pidFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-pid-')), 'app.pid')
  it('opens a running app without starting another', async () => {
    let starts = 0
    assert.deepEqual(await ensureWeb(appDir(), false, { find: async () => 'http://127.0.0.1:3131', start: () => { starts++ }, pidFile: pidFile() }), { url: 'http://127.0.0.1:3131' })
    assert.equal(starts, 0)
  })
  it('says so when the app is not built', async () => {
    let starts = 0
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-web-'))
    const r = await ensureWeb(root, false, { find: async () => null, start: () => { starts++ }, pidFile: pidFile() })
    assert.match((r as { problem: string }).problem, /app(?:\/|\\)dist(?:\/|\\)app\.js/)
    assert.equal(starts, 0)
  })
  it('runs the bundled app first, the checkout only when the bundle is missing', async () => {
    const apps: string[] = []
    let up = false
    const find = async () => (up ? 'http://127.0.0.1:3131' : null)
    const start = (_r: string, _l: boolean, app: string) => { apps.push(app); up = true }
    const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ext-')), bundle = path.join(ext, 'dist', 'app', 'app.js')
    fs.mkdirSync(path.dirname(bundle), { recursive: true })
    fs.writeFileSync(bundle, '')
    const root = appDir()
    const stage = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-stage-')), 'app'), staged = path.join(stage, 'app.js')
    await ensureWeb(root, false, { find, start, bundle, stage, tries: 2, waitMs: 1, pidFile: pidFile() })
    up = false
    await ensureWeb(root, false, { find, start, bundle: path.join(ext, 'missing.js'), stage, tries: 2, waitMs: 1, pidFile: pidFile() })
    up = false
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-web-'))
    await ensureWeb(bare, false, { find, start, bundle, stage, tries: 2, waitMs: 1, pidFile: pidFile() })
    assert.deepEqual(apps, [staged, path.join(root, 'app', 'dist', 'app.js'), staged])
  })
  it('runs the bundled app from a stable copy that outlives the extension folder, refreshed when the bundle changes', async () => {
    const apps: string[] = []
    let up = false
    const find = async () => (up ? 'http://127.0.0.1:3131' : null)
    const start = (_r: string, _l: boolean, app: string) => { apps.push(app); up = true }
    const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ext-')), bundle = path.join(ext, 'dist', 'app', 'app.js')
    const stage = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-stage-')), 'app')
    fs.mkdirSync(path.join(path.dirname(bundle), 'webview'), { recursive: true })
    fs.writeFileSync(bundle, 'v1')
    fs.writeFileSync(path.join(path.dirname(bundle), 'webview', 'index.js'), 'ui1')
    const go = () => { up = false; return ensureWeb(appDir(), false, { find, start, bundle, stage, tries: 2, waitMs: 1, pidFile: pidFile() }) }
    await go()
    assert.deepEqual(apps, [path.join(stage, 'app.js')])
    fs.utimesSync(path.join(stage, 'app.js'), 1, 1)
    await go()
    assert.equal(fs.statSync(path.join(stage, 'app.js')).mtimeMs, 1000, 'same bundle: not copied again')
    fs.writeFileSync(path.join(path.dirname(bundle), 'webview', 'index.js'), 'ui2')
    await go()
    assert.equal(fs.readFileSync(path.join(stage, 'webview', 'index.js'), 'utf8'), 'ui2')
    // VS Code drops the old version folder after an update; the copy keeps serving.
    fs.rmSync(ext, { recursive: true })
    assert.equal(fs.readFileSync(path.join(stage, 'app.js'), 'utf8'), 'v1')
  })
  it('starts the app once, waits for it, and gives up after a while', async () => {
    let starts = 0
    let up = false
    const find = async () => (up ? 'http://127.0.0.1:3131' : null)
    const root = appDir(), file = pidFile()
    const both = await Promise.all([ensureWeb(root, false, { find, start: () => { starts++; setTimeout(() => { up = true }, 20) }, tries: 50, waitMs: 5, pidFile: file }), ensureWeb(root, false, { find, start: () => { starts++ }, tries: 50, waitMs: 5, pidFile: file })])
    assert.deepEqual(both, [{ url: 'http://127.0.0.1:3131' }, { url: 'http://127.0.0.1:3131' }])
    assert.equal(starts, 1)
    const never = await ensureWeb(root, false, { find: async () => null, start: () => {}, tries: 1, waitMs: 3, pidFile: file })
    assert.ok('problem' in never)
  })
  it('starts with --lan only for Phone, and keeps the pid of every start', async () => {
    const lans: boolean[] = []
    let up = false
    const find = async () => (up ? 'http://127.0.0.1:3131' : null)
    const start = (_r: string, lan: boolean) => { lans.push(lan); up = true; return 1234 }
    const listeners = async () => (up ? [1234] : [])
    const file = pidFile()
    await ensureWeb(appDir(), false, { find, start, listeners, tries: 3, waitMs: 1, pidFile: file })
    assert.equal(fs.readFileSync(file, 'utf8'), '1234')
    up = false
    await ensureWeb(appDir(), true, { find, start, listeners, tries: 3, waitMs: 1, pidFile: file })
    assert.deepEqual(lans, [false, true])
    assert.equal(fs.readFileSync(file, 'utf8'), '1234')
  })
  it('keeps the pid of a start only once it holds the port, so another window winning it leaves no dead pid', async () => {
    let up = false
    const file = pidFile()
    fs.writeFileSync(file, '42')
    // Another window's app, 42, got the port; this start, 1234, dies on EADDRINUSE.
    const r = await ensureWeb(appDir(), false, { find: async () => (up ? 'http://127.0.0.1:3131' : null), start: () => { up = true; return 1234 }, listeners: async () => [42], tries: 3, waitMs: 1, pidFile: file })
    assert.deepEqual(r, { url: 'http://127.0.0.1:3131' })
    assert.equal(fs.readFileSync(file, 'utf8'), '42')
  })
  it('restarts our app for a newer version than its copy, keeping --lan; an older window, a hand-run app or a held lock leave it', async () => {
    const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ext-')), bundle = path.join(ext, 'dist', 'app', 'app.js')
    const stage = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-stage-')), 'app')
    fs.mkdirSync(path.dirname(bundle), { recursive: true })
    fs.writeFileSync(bundle, 'v2')
    fs.mkdirSync(stage, { recursive: true })
    fs.writeFileSync(path.join(stage, 'app.js'), 'v1')
    fs.writeFileSync(`${stage}.version`, '0.1.0')
    const file = pidFile()
    fs.writeFileSync(file, '42')
    let up = true, listening = 42
    const stopped: number[] = [], lans: boolean[] = []
    const deps = (version: string, refresh = true) => ({
      find: async () => (up ? 'http://127.0.0.1:3131' : null),
      start: (_r: string, l: boolean) => { lans.push(l); up = true; listening = 43; return 43 },
      stop: (pid: number) => { stopped.push(pid); up = false },
      lan: async () => 'http://100.1.2.3:3131/?k=x', listeners: async () => (up ? [listening] : []),
      bundle, stage, version, refresh, tries: 3, waitMs: 1, pidFile: file,
    })
    await ensureWeb(appDir(), false, deps('0.0.9'))
    assert.deepEqual(stopped, [], 'older version')
    // Another window holds the restart.
    fs.writeFileSync(`${stage}.lock`, '1')
    await ensureWeb(appDir(), false, deps('0.2.0'))
    assert.deepEqual(stopped, [], 'locked')
    fs.utimesSync(`${stage}.lock`, 1, 1)
    assert.deepEqual(await ensureWeb(appDir(), false, deps('0.2.0')), { url: 'http://127.0.0.1:3131' })
    assert.deepEqual({ stopped, lans }, { stopped: [42], lans: [true] }, 'a stale lock is taken over')
    assert.equal(fs.readFileSync(path.join(stage, 'app.js'), 'utf8'), 'v2')
    assert.equal(fs.readFileSync(`${stage}.version`, 'utf8'), '0.2.0')
    assert.equal(fs.readFileSync(file, 'utf8'), '43')
    assert.equal(fs.existsSync(`${stage}.lock`), false)
    // A window still on the old version: neither a refresh nor Open in browser downgrades it.
    await ensureWeb(appDir(), false, deps('0.1.0'))
    await ensureWeb(appDir(), false, deps('0.1.0', false))
    assert.deepEqual(stopped, [42])
    fs.writeFileSync(file, '7')
    await ensureWeb(appDir(), false, deps('0.3.0'))
    assert.deepEqual(stopped, [42], 'not ours: left alone')
  })
  it('restarts our app when the same version is reinstalled with different app files, and leaves it when they match', async () => {
    const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ext-')), bundle = path.join(ext, 'dist', 'app', 'app.js')
    const stage = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-stage-')), 'app')
    fs.mkdirSync(path.dirname(bundle), { recursive: true })
    fs.mkdirSync(stage, { recursive: true })
    fs.writeFileSync(bundle, 'rebuilt')
    fs.writeFileSync(path.join(stage, 'app.js'), 'first build')
    fs.writeFileSync(`${stage}.version`, '0.18.0')
    const file = pidFile()
    fs.writeFileSync(file, '42')
    let up = true, listening = 42
    const stopped: number[] = [], lans: boolean[] = []
    const deps = { find: async () => (up ? 'http://127.0.0.1:3131' : null),
      start: (_r: string, l: boolean) => { lans.push(l); up = true; listening = 43; return 43 },
      stop: (pid: number) => { stopped.push(pid); up = false },
      lan: async () => 'http://100.1.2.3:3131/?k=x', listeners: async () => (up ? [listening] : []),
      bundle, stage, version: '0.18.0', refresh: true, tries: 3, waitMs: 1, pidFile: file }
    await ensureWeb(appDir(), false, deps)
    assert.deepEqual({ stopped, lans }, { stopped: [42], lans: [true] })
    assert.equal(fs.readFileSync(path.join(stage, 'app.js'), 'utf8'), 'rebuilt')
    await ensureWeb(appDir(), false, deps)
    assert.deepEqual(stopped, [42], 'same files: left running')
    fs.writeFileSync(bundle, 'dev host build')
    await ensureWeb(appDir(), false, { ...deps, rebuilds: false })
    assert.deepEqual(stopped, [42], 'a dev host never takes turns with the installed build')
  })
  it('a newer version with the same app files only records the version, and Phone waits on a held lock', async () => {
    const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ext-')), bundle = path.join(ext, 'dist', 'app', 'app.js')
    const stage = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-stage-')), 'app')
    fs.mkdirSync(path.dirname(bundle), { recursive: true })
    fs.writeFileSync(bundle, 'same')
    fs.cpSync(path.dirname(bundle), stage, { recursive: true })
    const file = pidFile()
    fs.writeFileSync(file, '42')
    let up = true
    const stopped: number[] = []
    const deps = (version: string, lanLink: string | null) => ({
      find: async () => (up ? 'http://127.0.0.1:3131' : null), start: () => { up = true; return 43 },
      stop: (pid: number) => { stopped.push(pid); up = false }, lan: async () => lanLink, listeners: async () => (up ? [42] : []),
      bundle, stage, version, tries: 3, waitMs: 1, pidFile: file,
    })
    for (let i = 0; i < 3; i++) await ensureWeb(appDir(), false, { ...deps('0.2.0', null), refresh: true })
    assert.deepEqual(stopped, [])
    assert.equal(fs.readFileSync(`${stage}.version`, 'utf8'), '0.2.0')
    fs.writeFileSync(`${stage}.lock`, '1')
    await ensureWeb(appDir(), true, deps('0.2.0', null))
    assert.deepEqual(stopped, [], 'another window is restarting')
    fs.rmSync(`${stage}.lock`)
  })
  it('knows our app by the copy it runs from when the pid file is missing; a hand-run app is still left alone', async () => {
    const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-ext-')), bundle = path.join(ext, 'dist', 'app', 'app.js')
    const stage = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-stage-')), 'app')
    fs.mkdirSync(path.dirname(bundle), { recursive: true })
    fs.writeFileSync(bundle, 'new')
    fs.mkdirSync(stage, { recursive: true })
    fs.writeFileSync(path.join(stage, 'app.js'), 'old')
    let up = true
    const stopped: number[] = []
    const run = (cmd: string) => ensureWeb(appDir(), false, {
      find: async () => (up ? 'http://127.0.0.1:3131' : null), start: () => { up = true; return 43 },
      stop: (pid: number) => { stopped.push(pid); up = false }, lan: async () => null, listeners: async () => (up ? [60] : []),
      command: async () => cmd, bundle, stage, version: '0.2.0', refresh: true, tries: 3, waitMs: 1, pidFile: pidFile(),
    })
    await run('node /Users/k/switchboard/app/dist/app.js -p 3131')
    assert.deepEqual(stopped, [])
    await run(`Code Helper (Plugin) ${path.join(stage, 'app.js')} -p 3131 --no-open --lan`)
    assert.deepEqual(stopped, [60])
  })
  it('a click during a refresh gets its own answer', async () => {
    let up = false, starts = 0
    const file = pidFile()
    const slow = async () => { await new Promise(r => setTimeout(r, 10)); return up ? 'http://127.0.0.1:3131' : null }
    const [refreshed, clicked] = await Promise.all([
      ensureWeb(appDir(), false, { find: slow, start: () => { starts++ }, refresh: true, pidFile: file }),
      ensureWeb(appDir(), false, { find: slow, start: () => { starts++; up = true }, tries: 3, waitMs: 1, pidFile: file }),
    ])
    assert.ok('problem' in refreshed)
    assert.deepEqual({ clicked, starts }, { clicked: { url: 'http://127.0.0.1:3131' }, starts: 1 })
  })
  it('a refresh never starts an app that is not running', async () => {
    let starts = 0
    const r = await ensureWeb(appDir(), false, { find: async () => null, start: () => { starts++ }, refresh: true, pidFile: pidFile() })
    assert.equal(starts, 0)
    assert.ok('problem' in r)
  })
  it('Phone restarts our app with --lan, even after a window reload, only while that pid is the one on the port', async () => {
    let up = true
    const lans: boolean[] = [], stopped: number[] = []
    const file = pidFile()
    let listening: number[] = []
    const deps = (on: number[]) => (listening = on, {
      find: async () => (up ? 'http://127.0.0.1:3131' : null),
      start: (_r: string, l: boolean) => { lans.push(l); up = true; listening = [43]; return 43 },
      stop: (pid: number) => { stopped.push(pid); up = false },
      lan: async () => null, listeners: async (port: string) => (port === '3131' && up ? listening : []),
      tries: 3, waitMs: 1, pidFile: file,
    })
    const root = appDir()
    // An earlier window started 42; only the file remembers it.
    fs.writeFileSync(file, '42')
    // pid gone or reused by something else: not ours, left alone
    assert.deepEqual(await ensureWeb(root, true, deps([99])), { url: 'http://127.0.0.1:3131' })
    assert.deepEqual(stopped, [])
    assert.deepEqual(await ensureWeb(root, true, deps([42])), { url: 'http://127.0.0.1:3131' })
    assert.deepEqual(stopped, [42])
    assert.deepEqual(lans, [true])
    assert.equal(fs.readFileSync(file, 'utf8'), '43')
  })
  it('Phone restart waits on our pid leaving the port, not on find, which falls back to another app on 3001', async () => {
    let ours: 'up' | 'down' | 'lan' = 'up'
    const stopped: number[] = [], started: boolean[] = []
    const file = pidFile()
    fs.writeFileSync(file, '42')
    const r = await ensureWeb(appDir(), true, {
      find: async () => (ours === 'down' ? 'http://127.0.0.1:3001' : 'http://127.0.0.1:3131'),
      start: (_r, lan) => { started.push(lan); setTimeout(() => { ours = 'lan' }, 5); return 43 },
      stop: p => { stopped.push(p); ours = 'down' },
      lan: async () => null,
      listeners: async p => (p === '3131' && ours === 'up' ? [42] : p === '3001' ? [777] : []),
      pidFile: file, tries: 20, waitMs: 2,
    })
    assert.deepEqual({ r, stopped, started }, { r: { url: 'http://127.0.0.1:3131' }, stopped: [42], started: [true] })
  })
  it('records how it started the app next to the pid, and a later start keeps --lan', async () => {
    let up = false
    const lans: boolean[] = []
    const find = async () => (up ? 'http://127.0.0.1:3131' : null)
    const start = (_r: string, lan: boolean) => { lans.push(lan); up = true; return 5 }
    const file = pidFile(), args = path.join(path.dirname(file), 'app.args'), root = appDir()
    await ensureWeb(root, true, { find, start, tries: 3, waitMs: 1, pidFile: file })
    assert.deepEqual(JSON.parse(fs.readFileSync(args, 'utf8')), { cwd: root, args: [path.join(root, 'app', 'dist', 'app.js'), '-p', '3131', '--no-open', '--lan'] })
    // After a reboot nothing runs; a plain click starts it with --lan again.
    up = false
    await ensureWeb(root, false, { find, start, tries: 3, waitMs: 1, pidFile: file })
    assert.deepEqual(lans, [true, true])
  })
  it('records a running app it never started, from the copy and its --lan, only when nothing is recorded', async () => {
    const stage = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-stage-')), 'app')
    fs.mkdirSync(stage, { recursive: true })
    fs.writeFileSync(path.join(stage, 'app.js'), '')
    const file = pidFile(), args = path.join(path.dirname(file), 'app.args')
    const deps = { find: async () => 'http://127.0.0.1:3131', lan: async () => ({}), stage, refresh: true, pidFile: file }
    await ensureWeb(appDir(), false, deps)
    assert.deepEqual(JSON.parse(fs.readFileSync(args, 'utf8')).args, [path.join(stage, 'app.js'), '-p', '3131', '--no-open', '--lan'])
    fs.writeFileSync(args, '{"cwd":"/x","args":["kept"]}')
    await ensureWeb(appDir(), false, deps)
    assert.equal(fs.readFileSync(args, 'utf8'), '{"cwd":"/x","args":["kept"]}')
  })
  it('keepWeb starts a stopped app and leaves a running one', async () => {
    let up = false, starts = 0
    const deps = { find: async () => (up ? 'http://127.0.0.1:3131' : null), start: () => { starts++; up = true }, listeners: async () => [], tries: 3, waitMs: 1, pidFile: pidFile() }
    assert.deepEqual(await keepWeb(appDir(), deps), { url: 'http://127.0.0.1:3131' })
    assert.deepEqual(await keepWeb(appDir(), deps), { url: 'http://127.0.0.1:3131' })
    assert.equal(starts, 1)
    // Something holds 3131 but does not answer as live: a second app would only die on EADDRINUSE.
    up = false
    assert.ok('problem' in await keepWeb(appDir(), { ...deps, listeners: async () => [77] }))
    assert.equal(starts, 1)
  })
  it('keepWebRetrying tries again while every window reloads and /hub/state has no window to answer from', async () => {
    // 3131 is held by our app the whole time; it answers again on the third probe.
    let probes = 0
    const deps = { find: async () => (++probes >= 3 ? 'http://127.0.0.1:3131' : null), listeners: async () => [77], tries: 3, waitMs: 1, pidFile: pidFile(), retryMs: 1 }
    assert.deepEqual(await keepWebRetrying(appDir(), deps), { url: 'http://127.0.0.1:3131' })
    assert.equal(probes, 3)
    let none = 0
    const r = await keepWebRetrying(appDir(), { ...deps, find: async () => { none++; return null }, retries: 2 })
    assert.ok('problem' in r)
    assert.equal(none, 3, 'the first try and two retries, then it gives up')
  })
  it('keepWeb with Keep Switchboard app running off leaves a stopped app stopped, and still finds a running one', async () => {
    let starts = 0, up = false
    const file = pidFile()
    fs.writeFileSync(path.join(path.dirname(file), 'app.nokeep'), '')
    const deps = { find: async () => (up ? 'http://127.0.0.1:3131' : null), start: () => { starts++; up = true }, listeners: async () => [], tries: 3, waitMs: 1, pidFile: file }
    assert.ok('problem' in await keepWeb(appDir(), deps))
    assert.equal(starts, 0)
    up = true
    assert.deepEqual(await keepWeb(appDir(), deps), { url: 'http://127.0.0.1:3131' })
  })
  it('keepWeb on a dev host leaves a stopped app stopped: only the installed build starts it', async () => {
    let starts = 0
    const deps = { find: async () => null, start: () => { starts++ }, listeners: async () => [], tries: 3, waitMs: 1, pidFile: pidFile(), installed: false }
    assert.ok('problem' in await keepWeb(appDir(), deps))
    assert.equal(starts, 0)
  })
  it('Phone leaves an app started by hand running', async () => {
    const stopped: number[] = []
    const r = await ensureWeb(appDir(), true, { find: async () => 'http://127.0.0.1:3131', start: () => 7, stop: p => { stopped.push(p) }, lan: async () => null, listeners: async () => [7], pidFile: pidFile() })
    assert.deepEqual(r, { url: 'http://127.0.0.1:3131' })
    assert.deepEqual(stopped, [])
  })
  it('gives the Tailscale link, http without certs, only for the running --lan app', async () => {
    const lan = async () => 'http://0.0.0.0:3131', secret = async () => 'abc', code = phoneCode('abc')
    assert.match(code, /^\d{6}$/)
    const names = () => ({ tailscale: 'kennys-mbp.tail1234.ts.net', https: true })
    assert.deepEqual(await phoneUrls('http://127.0.0.1:3131', lan, secret, names), { tailscaleName: 'https://kennys-mbp.tail1234.ts.net/?k=abc', code })
    assert.deepEqual(await phoneUrls('http://127.0.0.1:3131', lan, secret, () => ({ tailscale: 'kennys-mbp.tail1234.ts.net', https: false })), { tailscaleName: 'http://kennys-mbp.tail1234.ts.net/?k=abc', code })
    assert.deepEqual(await phoneUrls('http://127.0.0.1:3131', lan, secret, () => ({})), {})
    assert.deepEqual(await phoneUrls('http://127.0.0.1:3131', lan, async () => undefined, names), {})
    assert.equal(await phoneUrls('http://127.0.0.1:3001', lan, secret, names), null)
    assert.equal(await phoneUrls(null, lan, secret, names), null)
    assert.equal(await phoneUrls('http://127.0.0.1:3131', async () => undefined, secret, names), null)
  })
  it('says why there is no link', async () => {
    const lan = async () => 'http://0.0.0.0:3131', secret = async () => 'abc'
    assert.deepEqual(await phoneUrls('http://127.0.0.1:3131', lan, secret, () => ({ problem: 'Turn on HTTPS' })), { problem: 'Turn on HTTPS' })
  })
  it('answers the app the browser can use: the announced one, then 3001, never the dev web or 3000', async () => {
    const up = new Set(['http://127.0.0.1:3001'])
    assert.equal(await webUrl(async u => up.has(u), async () => undefined), 'http://127.0.0.1:3001')
    up.add('http://127.0.0.1:3131')
    assert.equal(await webUrl(async u => up.has(u), async () => 'http://127.0.0.1:3131'), 'http://127.0.0.1:3131')
    assert.equal(await webUrl(async () => false, async () => 'http://127.0.0.1:3131'), null)
    // web.url left by a copy that has since gone: the app on 3131 is still found.
    assert.equal(await webUrl(async u => u === 'http://127.0.0.1:3131', async () => 'http://127.0.0.1:3150'), 'http://127.0.0.1:3131')
    const asked: string[] = []
    await webUrl(async u => { asked.push(u); return false }, async () => 'http://127.0.0.1:3000')
    assert.ok(asked.every(u => !u.includes(':3000') && !u.includes(':3010')))
  })
  it('counts only a page with live data, not the sample-data dev web', async () => {
    const server = http.createServer((req, res) => {
      if (req.url === '/hub/state' && req.headers['x-switchboard'] === '1') res.writeHead(200, { 'content-type': 'application/json' }).end('{}')
      else res.writeHead(404).end()
    })
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    try {
      // The first fetch loads undici, which can take past 800 ms on a busy machine.
      assert.equal(await servesLive(url, 10_000), true)
      assert.equal(await servesLive(url + '/nope'), false)
    } finally { server.close() }
  })
})

describe('terminal keybinding', () => {
  it('adds the open command to commandsToSkipShell once, keeping what is there', () => {
    assert.deepEqual(withSkipShell(undefined, 'agentVisualizer.open'), ['agentVisualizer.open'])
    assert.deepEqual(withSkipShell(['a.b'], 'agentVisualizer.open'), ['a.b', 'agentVisualizer.open'])
    assert.equal(withSkipShell(['agentVisualizer.open'], 'agentVisualizer.open'), undefined)
    // The user took it out on purpose.
    assert.equal(withSkipShell(['-agentVisualizer.open'], 'agentVisualizer.open'), undefined)
    assert.equal(withSkipShell('junk', 'agentVisualizer.open'), undefined)
  })
})
