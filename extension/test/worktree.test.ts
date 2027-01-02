/** An own-worktree chat: the start command, the project mapping and the Merge back op. */
import { describe, it, before, after, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { execFileSync } from 'child_process'
import { newChatCommand, repoTop } from '../src/hub/projects'
import { addWorktree, cleanWorktree, endedWorktrees, failedTests, fixUpDue, fixUpPrompt, gitOp, liveIn, mergeDue, mergeNote, mergeWorktrees, noteFixUp, QUIET_MS, readRepo, removeTree, sweepChats, triedLately, worktreeDirs, type MergeClock } from '../src/hub/git'
import { MAC_ONLY_GIT } from '../src/hub/types'
import { excludeSwitchboard, excludeWorktrees } from '../src/hub/advanced'
import { commandProblem } from '../src/hub/routes'

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

describe('worktree start', () => {
  it('never passes --worktree to claude', () => {
    assert.equal(newChatCommand({ name: 'Fix it' }, 'posix'), "claude --name 'Fix it'")
  })
  it('accepts worktree on hub-new-chat', () => {
    assert.equal(commandProblem({ type: 'hub-new-chat', path: '/x', remote: false, worktree: true }), undefined)
    assert.match(commandProblem({ type: 'hub-new-chat', path: '/x', remote: false, worktree: 'y' }) ?? '', /worktree/)
  })
})

describe('worktree chats', () => {
  let tmp = '', main = '', wt = ''
  before(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-wt-')))
    main = path.join(tmp, 'repo')
    fs.mkdirSync(main)
    sh(main, 'init', '-q', '-b', 'main')
    sh(main, 'config', 'user.email', 't@t'); sh(main, 'config', 'user.name', 'T'); sh(main, 'config', 'commit.gpgsign', 'false')
    fs.writeFileSync(path.join(main, 'a.txt'), '1\n')
    sh(main, 'add', '.'); sh(main, 'commit', '-qm', 'init')
    excludeWorktrees(main)
    wt = path.join(main, '.claude', 'worktrees', 'fix')
    sh(main, 'worktree', 'add', '-q', '-b', 'worktree-fix', wt)
  })
  after(() => fs.rmSync(tmp, { recursive: true, force: true }))

  it('maps a worktree folder to its main checkout', () => {
    assert.equal(repoTop(wt), main)
    assert.equal(repoTop(path.join(wt, 'sub')), main)
  })

  it('flags the worktree on its repo view, not the main one', async () => {
    assert.equal((await readRepo(wt)).worktree, true)
    assert.equal((await readRepo(main)).worktree, undefined)
  })

  it('keeps .claude/worktrees out of git', () => {
    assert.equal(sh(main, 'status', '--porcelain'), '')
  })

  it('refuses outside a worktree and with uncommitted files', async () => {
    assert.match((await gitOp(main, { op: 'merge-back', confirmed: true })).text, /not a worktree/i)
    fs.writeFileSync(path.join(wt, 'b.txt'), 'x\n')
    assert.match((await gitOp(wt, { op: 'merge-back', confirmed: true })).text, /still running/)
    fs.rmSync(path.join(wt, 'b.txt'))
  })

  it('stops on a conflict and leaves main as it was', async () => {
    fs.writeFileSync(path.join(wt, 'a.txt'), 'wt\n'); sh(wt, 'commit', '-qam', 'wt')
    fs.writeFileSync(path.join(main, 'a.txt'), 'main\n'); sh(main, 'commit', '-qam', 'main')
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true })
    assert.equal(r.ok, false)
    assert.match(r.text, /conflict/i)
    assert.equal(sh(main, 'status', '--porcelain'), '')
    assert.ok(fs.existsSync(wt))
  })

  // Each is a setting people have in their own git config.
  for (const [key, value] of [['diff.external', 'true'], ['diff.noprefix', 'true'], ['diff.mnemonicPrefix', 'true'], ['color.ui', 'always'], ['color.diff', 'always'], ['diff.context', '0'], ['diff.submodule', 'log'], ['apply.whitespace', 'fix'], ['apply.whitespace', 'error']]) it(`merges the same with ${key} ${value}`, async () => {
    const own = path.join(tmp, `own-${key}-${value}`), feat = path.join(own, '.claude', 'worktrees', 'feat')
    sh(tmp, 'init', '-q', '-b', 'main', own)
    sh(own, 'config', 'user.email', 't@t'); sh(own, 'config', 'user.name', 'T'); sh(own, 'config', key, value)
    fs.writeFileSync(path.join(own, 'a.txt'), 'one\ntwo\nthree\nfour\n')
    sh(own, 'add', '.'); sh(own, 'commit', '-qm', 'init'); excludeWorktrees(own)
    sh(own, 'worktree', 'add', '-q', '-b', 'worktree-feat', feat)
    fs.writeFileSync(path.join(feat, 'a.txt'), 'one\nTWO  \nthree\nfour\n'); fs.writeFileSync(path.join(feat, 'new.txt'), 'new\n')
    const r = await mergeWorktrees(own, () => false, async () => ({ ok: true, text: 'ok' }))
    assert.ok(r.ok, r.text)
    assert.equal(fs.readFileSync(path.join(own, 'a.txt'), 'utf8'), 'one\nTWO  \nthree\nfour\n')
    assert.equal(fs.readFileSync(path.join(own, 'new.txt'), 'utf8'), 'new\n')
  })

  it('puts main back after failing checks though diff.renames asks for copies', async () => {
    const own = path.join(tmp, 'own-copies'), feat = path.join(own, '.claude', 'worktrees', 'feat'), ten = Array.from({ length: 30 }, (_, i) => `line ${i}\n`).join('')
    sh(tmp, 'init', '-q', '-b', 'main', own)
    sh(own, 'config', 'user.email', 't@t'); sh(own, 'config', 'user.name', 'T'); sh(own, 'config', 'diff.renames', 'copies')
    fs.writeFileSync(path.join(own, 'src.txt'), ten); sh(own, 'add', '.'); sh(own, 'commit', '-qm', 'init'); excludeWorktrees(own)
    sh(own, 'worktree', 'add', '-q', '-b', 'worktree-feat', feat)
    fs.writeFileSync(path.join(feat, 'copy.txt'), ten); fs.writeFileSync(path.join(feat, 'src.txt'), ten + 'more\n')
    const r = await mergeWorktrees(own, () => false, async () => fs.existsSync(path.join(own, 'copy.txt')) ? { ok: false, text: 'tests failed' } : { ok: true, text: 'ok' })
    assert.doesNotMatch(r.text, /undoing it failed/)
    assert.equal(sh(own, 'status', '--porcelain'), '')
    assert.equal(fs.readFileSync(path.join(own, 'src.txt'), 'utf8'), ten)
  })

  it('merges near an edit of main too with apply.whitespace error', async () => {
    const own = path.join(tmp, 'own-near'), feat = path.join(own, '.claude', 'worktrees', 'feat'), f = (d: string) => path.join(d, 'near.txt')
    sh(tmp, 'init', '-q', '-b', 'main', own)
    sh(own, 'config', 'user.email', 't@t'); sh(own, 'config', 'user.name', 'T'); sh(own, 'config', 'apply.whitespace', 'error')
    fs.writeFileSync(f(own), '1\n2\n3\n4\n5\n6\n7\n'); sh(own, 'add', '.'); sh(own, 'commit', '-qm', 'init'); excludeWorktrees(own)
    sh(own, 'worktree', 'add', '-q', '-b', 'worktree-feat', feat)
    fs.writeFileSync(f(feat), '1\n2\n3 \n4\n5\n6\n7\n'); fs.writeFileSync(f(own), '1\n2\n3\n4\nfive\n6\n7\n')
    const r = await mergeWorktrees(own, () => false, async () => ({ ok: true, text: 'ok' }))
    assert.ok(r.ok, r.text)
    assert.equal(fs.readFileSync(f(own), 'utf8'), '1\n2\n3 \n4\nfive\n6\n7\n')
  })

  it('merges but keeps the worktree while a chat runs in it', async () => {
    sh(wt, 'reset', '-q', '--hard', 'main')
    fs.writeFileSync(path.join(wt, 'k.txt'), 'k\n'); sh(wt, 'add', '.'); sh(wt, 'commit', '-qm', 'keep')
    // In use, or just made or claimed for a chat that is not live yet.
    for (const inUse of [true, false]) {
      const r = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, inUse)
      assert.equal(r.ok, true, r.text)
      assert.match(r.text, /Merged; worktree kept while the chat runs/)
    }
    assert.ok(fs.existsSync(path.join(main, 'k.txt')))
    assert.ok(fs.existsSync(wt))
    assert.match(sh(main, 'branch', '--list', 'worktree-fix'), /worktree-fix/)
  })

  it('merges, removes the worktree and its branch', async () => {
    sh(wt, 'reset', '-q', '--hard', 'main')
    fs.writeFileSync(path.join(wt, 'a.txt'), 'wt\n'); sh(wt, 'commit', '-qam', 'wt2')
    fs.utimesSync(path.join(wt, '.git'), 0, 0)
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true })
    assert.equal(r.ok, true, r.text)
    assert.equal(fs.readFileSync(path.join(main, 'a.txt'), 'utf8'), 'wt\n')
    assert.equal(fs.existsSync(wt), false)
    assert.equal(sh(main, 'branch', '--list', 'worktree-fix'), '')
    assert.equal(sh(main, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main')
  })
})

describe('kept worktree cleanup', () => {
  let tmp = '', main = ''
  const add = (name: string) => { const wt = path.join(main, '.claude', 'worktrees', name); sh(main, 'worktree', 'add', '-q', '-b', `worktree-${name}`, wt); return wt }
  before(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-wtc-')))
    main = path.join(tmp, 'repo')
    fs.mkdirSync(main)
    sh(main, 'init', '-q', '-b', 'main')
    sh(main, 'config', 'user.email', 't@t'); sh(main, 'config', 'user.name', 'T'); sh(main, 'config', 'commit.gpgsign', 'false')
    fs.writeFileSync(path.join(main, 'a.txt'), '1\n'); sh(main, 'add', '.'); sh(main, 'commit', '-qm', 'init')
  })
  after(() => fs.rmSync(tmp, { recursive: true, force: true }))

  it('removes a merged, clean worktree and its branch', async () => {
    const wt = add('done')
    assert.equal(await cleanWorktree(wt), true)
    assert.equal(fs.existsSync(wt), false)
    assert.equal(sh(main, 'branch', '--list', 'worktree-done'), '')
  })
  it('leaves one with unmerged commits', async () => {
    const wt = add('ahead')
    fs.writeFileSync(path.join(wt, 'n.txt'), 'n\n'); sh(wt, 'add', '.'); sh(wt, 'commit', '-qm', 'n')
    assert.equal(await cleanWorktree(wt), false)
    assert.ok(fs.existsSync(wt))
  })
  it('leaves one with uncommitted files', async () => {
    const wt = add('dirty')
    fs.writeFileSync(path.join(wt, 'u.txt'), 'u\n')
    assert.equal(await cleanWorktree(wt), false)
    assert.ok(fs.existsSync(wt))
  })
  it('leaves a plain checkout alone', async () => {
    assert.equal(await cleanWorktree(main), false)
    assert.ok(fs.existsSync(main))
  })

  it('names a worktree only after 10 minutes with no live chat, and a live sighting resets the clock', () => {
    const seen = new Map<string, number | undefined>()
    const wt = path.join(main, '.claude', 'worktrees', 'x')
    const MIN = 60_000
    assert.deepEqual(endedWorktrees(seen, [{ live: false, cwd: wt }], 0), [])
    assert.deepEqual(endedWorktrees(seen, [{ live: true, cwd: path.join(wt, 'sub') }], 1 * MIN), [])
    assert.deepEqual(endedWorktrees(seen, [{ live: false, cwd: wt }], 2 * MIN), [])
    // A flicker back to live inside the window starts the wait over.
    assert.deepEqual(endedWorktrees(seen, [{ live: true, cwd: wt }], 8 * MIN), [])
    assert.deepEqual(endedWorktrees(seen, [], 9 * MIN), [])
    assert.deepEqual(endedWorktrees(seen, [], 18 * MIN), [])
    assert.deepEqual(endedWorktrees(seen, [], 19 * MIN), [wt])
    assert.deepEqual(endedWorktrees(seen, [], 40 * MIN), [])
  })

  it('picks up a worktree found on disk that no live chat was seen in, as after a reload', () => {
    const seen = new Map<string, number | undefined>()
    const wt = path.join(main, '.claude', 'worktrees', 'left')
    fs.mkdirSync(wt, { recursive: true })
    const MIN = 60_000
    assert.deepEqual(worktreeDirs([main, path.join(main, '.claude', 'worktrees', 'other', 'sub')]).includes(wt), true)
    assert.deepEqual(endedWorktrees(seen, [], 0, [wt]), [])
    assert.deepEqual(endedWorktrees(seen, [{ live: true, cwd: wt }], 5 * MIN, [wt]), [])
    assert.deepEqual(endedWorktrees(seen, [], 6 * MIN, [wt]), [])
    assert.deepEqual(endedWorktrees(seen, [], 16 * MIN, [wt]), [fs.realpathSync.native(wt)])
    fs.rmSync(wt, { recursive: true })
  })

  it('keeps the worktree of a chat killed without SessionEnd while its progress row stays', () => {
    const seen = new Map<string, number | undefined>()
    const wt = path.join(main, '.claude', 'worktrees', 'killed')
    const MIN = 60_000
    const fast: string[] = []
    endedWorktrees(seen, sweepChats([{ live: true, cwd: wt }], [{ cwd: wt }]), 0)
    assert.deepEqual(endedWorktrees(seen, sweepChats([{ live: false, cwd: wt }], [{ cwd: wt }]), 3 * MIN, [], fast), [])
    assert.deepEqual(endedWorktrees(seen, sweepChats([{ live: false, cwd: wt }], [{ cwd: wt }]), 30 * MIN, [], fast), [])
    assert.deepEqual(fast, [])
    // SessionEnd drops the row: the fast path takes it.
    endedWorktrees(seen, sweepChats([], []), 31 * MIN, [], fast)
    endedWorktrees(seen, sweepChats([], []), 33 * MIN, [], fast)
    assert.deepEqual(fast, [wt])
  })

  it('treats case twins of one worktree as one', () => {
    const wt = path.join(main, '.claude', 'worktrees', 'Twin')
    fs.mkdirSync(wt, { recursive: true })
    const twin = wt.replace('Twin', 'twin')
    if (!fs.existsSync(twin)) return
    const seen = new Map<string, number | undefined>()
    endedWorktrees(seen, [{ live: true, cwd: wt }], 0)
    endedWorktrees(seen, [{ live: true, cwd: twin }], 1)
    assert.equal(seen.size, 1)
  })
})

describe('own worktree creation', () => {
  let tmp = '', main = ''
  before(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-wta-')))
    main = path.join(tmp, 'repo')
    fs.mkdirSync(main)
    sh(main, 'init', '-q', '-b', 'main')
    sh(main, 'config', 'user.email', 't@t'); sh(main, 'config', 'user.name', 'T'); sh(main, 'config', 'commit.gpgsign', 'false')
    fs.writeFileSync(path.join(main, 'a.txt'), '1\n'); sh(main, 'add', '.'); sh(main, 'commit', '-qm', 'init')
  })
  after(() => fs.rmSync(tmp, { recursive: true, force: true }))

  it('adds repo/.claude/worktrees/<slug> on worktree-<slug> from HEAD and excludes the folder', async () => {
    const r = await addWorktree(main, 'fix-it-ab12')
    assert.equal(r.ok, true)
    const dir = path.join(main, '.claude', 'worktrees', 'fix-it-ab12')
    assert.equal(r.ok && r.dir, dir)
    assert.equal(sh(dir, 'rev-parse', '--abbrev-ref', 'HEAD'), 'worktree-fix-it-ab12')
    assert.equal(sh(dir, 'rev-parse', 'HEAD'), sh(main, 'rev-parse', 'HEAD'))
    assert.equal(sh(main, 'status', '--porcelain'), '')
    assert.equal(repoTop(dir), main)
  })
  it('says why when git refuses, and rejects a bad name', async () => {
    const again = await addWorktree(main, 'fix-it-ab12')
    assert.equal(again.ok, false)
    assert.equal(again.ok === false && again.error.length > 0, true)
    assert.equal((await addWorktree(main, '../x')).ok, false)
  })
  it('runs in the main checkout of a repo with no commit yet', async () => {
    const empty = path.join(tmp, 'empty')
    fs.mkdirSync(empty)
    sh(empty, 'init', '-q', '-b', 'main')
    assert.deepEqual(await addWorktree(empty, 'first'), { ok: true, dir: empty })
    assert.equal(fs.existsSync(path.join(empty, '.claude', 'worktrees')), false)
  })
})

describe('merged worktree cleanup', () => {
  let tmp = '', main = ''
  const add = (name: string) => { const wt = path.join(main, '.claude', 'worktrees', name); sh(main, 'worktree', 'add', '-q', '-b', `worktree-${name}`, wt); return wt }
  const commit = (wt: string, f: string) => { fs.writeFileSync(path.join(wt, f), f); sh(wt, 'add', '.'); sh(wt, 'commit', '-qm', f) }
  const merged = async () => 'MERGED'
  const open = async () => 'OPEN'
  before(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-wtm-')))
    main = path.join(tmp, 'repo')
    fs.mkdirSync(main)
    sh(main, 'init', '-q', '-b', 'main')
    sh(main, 'config', 'user.email', 't@t'); sh(main, 'config', 'user.name', 'T'); sh(main, 'config', 'commit.gpgsign', 'false')
    fs.writeFileSync(path.join(main, 'a.txt'), '1\n'); sh(main, 'add', '.'); sh(main, 'commit', '-qm', 'init')
  })
  after(() => fs.rmSync(tmp, { recursive: true, force: true }))

  it('removes a squash-merged worktree with branch -D when its PR is merged', async () => {
    const wt = add('squash'); commit(wt, 's.txt')
    assert.equal(await cleanWorktree(wt, async (_r, b, sha) => (b === 'worktree-squash' && sha === sh(wt, 'rev-parse', 'HEAD') ? 'MERGED' : 'OPEN')), true)
    assert.equal(fs.existsSync(wt), false)
    assert.equal(sh(main, 'branch', '--list', 'worktree-squash'), '')
  })
  it('keeps unmerged work when the PR is open or absent', async () => {
    const wt = add('openpr'); commit(wt, 'o.txt')
    assert.equal(await cleanWorktree(wt, open), false)
    assert.equal(await cleanWorktree(wt, async () => undefined), false)
    assert.ok(fs.existsSync(wt))
  })
  it('keeps a merged PR worktree that is dirty', async () => {
    const wt = add('squashdirty'); commit(wt, 'd.txt'); fs.writeFileSync(path.join(wt, 'x.txt'), 'x')
    assert.equal(await cleanWorktree(wt, merged), false)
    assert.ok(fs.existsSync(wt))
  })
  it('unlocks a lock left by a process that is gone, then removes', async () => {
    const wt = add('stale')
    const gone = require('child_process').spawnSync('true').pid
    sh(main, 'worktree', 'lock', '--reason', `claude session stale (pid ${gone} host x)`, wt)
    assert.equal(await cleanWorktree(wt, open), true)
    assert.equal(fs.existsSync(wt), false)
  })
  it('keeps a worktree locked by a live pid', async () => {
    const wt = add('livelock')
    sh(main, 'worktree', 'lock', '--reason', `claude session x (pid ${process.pid} host x)`, wt)
    assert.equal(await cleanWorktree(wt, open), false)
    assert.ok(fs.existsSync(wt))
  })
  it('scans repos with no chat when given the project roots', () => {
    const wt = add('scanned')
    assert.equal(worktreeDirs([], [main]).includes(wt), true)
  })
  it('names a worktree its chat left only after 2 minutes, not on a live-flag blip', () => {
    const MIN = 60_000, seen = new Map<string, number | undefined>(), fast: string[] = []
    const w = path.join(main, '.claude', 'worktrees', 'chatty')
    fs.mkdirSync(w, { recursive: true })
    const real = fs.realpathSync.native(w)
    endedWorktrees(seen, [{ live: true, cwd: w }], 0, [], fast)
    endedWorktrees(seen, [], 1000, [], fast)
    endedWorktrees(seen, [{ live: true, cwd: w }], 15_000, [], fast)
    endedWorktrees(seen, [], 30_000, [], fast)
    endedWorktrees(seen, [], 30_000 + 1.5 * MIN, [], fast)
    assert.deepEqual(fast, [])
    endedWorktrees(seen, [], 30_000 + 2 * MIN, [], fast)
    assert.deepEqual(fast, [real])
    endedWorktrees(seen, [], 30_000 + 3 * MIN, [], fast)
    assert.deepEqual(fast, [real])
    fs.rmSync(w, { recursive: true })
  })
})

describe('merge all worktrees', () => {
  let tmp = '', main = ''
  const add = (slug: string) => { const w = path.join(main, '.claude', 'worktrees', slug); sh(main, 'worktree', 'add', '-q', '-b', `worktree-${slug}`, w); return w }
  const pass = async () => ({ ok: true, text: 'checks passed' })
  before(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-wtall-')))
    main = path.join(tmp, 'repo')
    fs.mkdirSync(main)
    sh(main, 'init', '-q', '-b', 'main')
    sh(main, 'config', 'user.email', 't@t'); sh(main, 'config', 'user.name', 'T'); sh(main, 'config', 'commit.gpgsign', 'false')
    fs.writeFileSync(path.join(main, 'a.txt'), '1\n')
    sh(main, 'add', '.'); sh(main, 'commit', '-qm', 'init')
    excludeWorktrees(main)
  })
  after(() => fs.rmSync(tmp, { recursive: true, force: true }))

  it('needs a confirm and refuses from the phone', async () => {
    assert.match((await gitOp(main, { op: 'merge-all' })).text, /Confirm/)
    // A signed-in device may merge too.
    assert.equal(MAC_ONLY_GIT.has('merge-all'), false)
  })

  it('folds uncommitted and committed work into main uncommitted, skips live and clashing ones', async () => {
    const one = add('one'), two = add('two'), busy = add('busy'), clash = add('clash')
    fs.writeFileSync(path.join(one, 'new.txt'), 'new\n')
    fs.writeFileSync(path.join(two, 'b.txt'), 'b\n'); sh(two, 'add', '.'); sh(two, 'commit', '-qm', 'b')
    fs.writeFileSync(path.join(busy, 'busy.txt'), 'x\n')
    fs.writeFileSync(path.join(clash, 'a.txt'), 'clash\n')
    fs.writeFileSync(path.join(main, 'a.txt'), 'main edit\n')
    const r = await mergeWorktrees(main, w => w === fs.realpathSync.native(busy), pass)
    assert.equal(r.ok, true, r.text)
    assert.match(r.text, /Merged one, two/)
    assert.match(r.text, /Kept clash: clashes with main/)
    assert.match(r.text, /1 worktree with a running chat/)
    assert.equal(fs.readFileSync(path.join(main, 'new.txt'), 'utf8'), 'new\n')
    assert.equal(fs.readFileSync(path.join(main, 'b.txt'), 'utf8'), 'b\n')
    assert.equal(fs.readFileSync(path.join(main, 'a.txt'), 'utf8'), 'main edit\n')
    assert.equal(sh(main, 'log', '--format=%s'), 'init')
    assert.ok(!fs.existsSync(one) && !fs.existsSync(two))
    assert.ok(fs.existsSync(busy) && fs.existsSync(clash))
    // two's commit is not in main's history, so its branch stays.
    assert.match(sh(main, 'branch', '--list', 'worktree-two'), /worktree-two/)
    assert.ok(fs.readdirSync(path.join(main, '.git', 'switchboard-merged')).some(f => f.startsWith('one-')))
    sh(main, 'checkout', '--', 'a.txt')
  })

  it('undoes a worktree that breaks the checks and keeps it', async () => {
    const bad = add('bad')
    fs.writeFileSync(path.join(bad, 'bad.txt'), 'bad\n')
    const r = await mergeWorktrees(main, () => false, async d => fs.existsSync(path.join(d, 'bad.txt')) ? { ok: false, text: 'npm run test failed' } : { ok: true, text: 'ok' })
    assert.match(r.text, /Kept .*bad: npm run test failed, undone/)
    assert.deepEqual(r.fix?.map(f => [path.basename(f.wt), f.why]), [['bad', 'with it merged, npm run test failed']])
    assert.ok(!fs.existsSync(path.join(main, 'bad.txt')))
    assert.ok(fs.existsSync(bad))
  })

  it('merges nothing when the checks already fail on main', async () => {
    const r = await mergeWorktrees(main, () => false, async () => ({ ok: false, text: 'pnpm run test failed' }))
    assert.equal(r.ok, false)
    assert.match(r.text, /already fail/)
    // Main itself goes to one fix-up chat per failing streak.
    assert.deepEqual(r.fix?.map(f => [f.wt, f.why]), [[main, 'its own checks fail (pnpm run test failed)']])
    assert.match(fixUpPrompt(r.fix![0]), /main checkout/)
    assert.equal(fixUpDue(main), true)
    noteFixUp(main)
    assert.equal(fixUpDue(main), false)
  })

  it('names a check timeout, counts no fail and starts no fix-up chat', async () => {
    const slow = add('slow')
    fs.writeFileSync(path.join(slow, 'slow.txt'), 's\n')
    const timeout = { ok: false, timedOut: true, text: 'pnpm run test timed out after 10 min' }
    const r = await mergeWorktrees(main, () => false, async d => fs.existsSync(path.join(d, 'slow.txt')) ? timeout : { ok: true, text: 'ok' }, slow)
    assert.match(r.text, /Kept slow: pnpm run test timed out after 10 min \(the Mac was busy; it tries again later\), undone/)
    assert.equal(r.fix, undefined)
    assert.equal(mergeNote(main)?.fails?.slow, undefined)
    assert.ok(!fs.existsSync(path.join(main, 'slow.txt')) && fs.existsSync(slow))
    const onMain = await mergeWorktrees(main, () => false, async () => timeout, slow)
    assert.match(onMain.text, /^Checks on \S+ timed out \(pnpm run test timed out after 10 min\), so nothing was merged/)
    assert.equal(onMain.fix, undefined)
    assert.equal(mergeNote(main)?.fails?.slow, undefined)
  })

  it('keeps a worktree written to while its checks run, and copies ignored files of merged ones', async () => {
    const late = add('late'), ign = add('ign')
    fs.writeFileSync(path.join(late, 'l.txt'), 'l\n')
    fs.writeFileSync(path.join(ign, '.gitignore'), '*.local\nnode_modules/\n')
    fs.writeFileSync(path.join(ign, 'secrets.local'), 's\n')
    fs.mkdirSync(path.join(ign, 'node_modules')); fs.writeFileSync(path.join(ign, 'node_modules', 'x.js'), '')
    const r = await mergeWorktrees(main, () => false, async d => { if (d === main && fs.existsSync(path.join(main, 'l.txt'))) fs.writeFileSync(path.join(late, 'more.txt'), 'm\n'); return { ok: true, text: 'ok' } })
    assert.match(r.text, /late: it changed while merging, undone/)
    assert.ok(fs.existsSync(path.join(late, 'more.txt')) && !fs.existsSync(path.join(main, 'l.txt')))
    assert.ok(!fs.existsSync(ign))
    const saved = fs.readdirSync(path.join(main, '.git', 'switchboard-merged')).find(f => f.startsWith('ign-'))!
    assert.equal(fs.readFileSync(path.join(main, '.git', 'switchboard-merged', saved, 'ignored', 'secrets.local'), 'utf8'), 's\n')
    assert.ok(!fs.existsSync(path.join(main, '.git', 'switchboard-merged', saved, 'ignored', 'node_modules')))
    fs.rmSync(path.join(main, '.gitignore'), { force: true })
    // Main's checks passed, so a later failure gets a fix-up chat again.
    assert.equal(mergeNote(main)?.fixups?.[path.basename(main)], undefined)
  })

  it('keeps an edit main made while the checks ran when a three-way merge is undone', async () => {
    const lines = (n: number, v: string) => Array.from({ length: 8 }, (_, i) => i === n ? v : `l${i}`).join('\n') + '\n'
    fs.writeFileSync(path.join(main, 'v.txt'), lines(-1, '')); sh(main, 'add', 'v.txt'); sh(main, 'commit', '-qm', 'v')
    const race = add('race')
    fs.writeFileSync(path.join(race, 'v.txt'), lines(6, 'wt'))
    fs.writeFileSync(path.join(main, 'v.txt'), lines(3, 'main'))
    const bumped = lines(3, 'main').replace('l7', 'bump')
    const r = await mergeWorktrees(main, () => false, async d => {
      if (d === main && fs.readFileSync(path.join(main, 'v.txt'), 'utf8').includes('wt')) {
        fs.writeFileSync(path.join(main, 'v.txt'), bumped)
        fs.writeFileSync(path.join(race, 'more.txt'), 'm\n')
      }
      return { ok: true, text: 'ok' }
    }, race)
    assert.match(r.text, /race: it changed while merging, .*main changed v\.txt after the merge/)
    assert.equal(fs.readFileSync(path.join(main, 'v.txt'), 'utf8'), bumped)
    fs.writeFileSync(path.join(main, 'v.txt'), lines(3, 'main'))
    // Windows has no exec bit, so a chmod is no change there.
    if (process.platform === 'win32') return
    const race2 = add('race2')
    fs.writeFileSync(path.join(race2, 'v.txt'), lines(6, 'wt'))
    const r2 = await mergeWorktrees(main, () => false, async d => {
      if (d === main && fs.readFileSync(path.join(main, 'v.txt'), 'utf8').includes('wt')) { fs.chmodSync(path.join(main, 'v.txt'), 0o755); fs.writeFileSync(path.join(race2, 'more.txt'), 'm\n') }
      return { ok: true, text: 'ok' }
    }, race2)
    assert.match(r2.text, /main changed v\.txt after the merge/)
    assert.equal(fs.statSync(path.join(main, 'v.txt')).mode & 0o777, 0o755)
  })

  it('keeps a half-removed worktree whose patch would delete most tracked files', async () => {
    const half = add('half')
    for (const f of sh(main, 'ls-files').split('\n')) fs.rmSync(path.join(half, f))
    const r = await mergeWorktrees(main, () => false, pass, half)
    assert.equal(r.ok, false)
    assert.match(r.text, /Kept half: its patch deletes \d+ of \d+ tracked files/)
    assert.ok(fs.existsSync(path.join(main, 'a.txt')) && fs.existsSync(half))
    // Auto merge gives up on it: no retry on a chat end or in a merge-all, only its own Merge.
    assert.ok(mergeNote(main)?.gaveUp?.half)
    assert.equal(triedLately(half), true)
    const realHalf = fs.realpathSync.native(half)
    assert.match((await mergeWorktrees(main, w => w !== realHalf, pass)).text, /^Every worktree still has a chat running in it or waits for its own Merge/)
    // A new worktree under a name given up on before starts fresh.
    const note = path.join(main, '.git', 'switchboard-merge-note')
    fs.writeFileSync(note, JSON.stringify({ ...JSON.parse(fs.readFileSync(note, 'utf8')), gaveUp: { ...mergeNote(main)?.gaveUp, fresh: 1 } }))
    assert.equal(triedLately(add('fresh')), false)
    sh(main, 'worktree', 'remove', path.join(main, '.claude', 'worktrees', 'fresh'))
  })

  it('skips a worktree merged before whose folder is still there', async () => {
    const done = add('done')
    fs.writeFileSync(path.join(done, 'stale.txt'), 'old\n')
    fs.mkdirSync(path.join(main, '.git', 'switchboard-merged', `done-${Date.now() + 60_000}`), { recursive: true })
    const r = await mergeWorktrees(main, () => false, pass, done)
    assert.match(r.text, /Kept done: already merged/)
    assert.ok(!fs.existsSync(path.join(main, 'stale.txt')) && fs.existsSync(done))
    assert.match(r.text, /remove its folder by hand/)
    // The folder's own time (a delete at its top level moves it) is not a changed file.
    const far = (Date.now() + 120_000) / 1000
    fs.utimesSync(done, far, far)
    assert.match((await mergeWorktrees(main, () => false, pass, done)).text, /remove its folder by hand/)
    // New work there: still never applied again (its patch carries the old work too), and named for a hand fold.
    fs.writeFileSync(path.join(done, 'later.txt'), 'l\n')
    const later = (Date.now() + 120_000) / 1000
    fs.utimesSync(path.join(done, 'later.txt'), later, later)
    assert.match((await mergeWorktrees(main, () => false, pass, done)).text, /Kept done: already merged .*1 file changed since: fold it into main by hand/)
    assert.ok(!fs.existsSync(path.join(main, 'later.txt')) && !fs.existsSync(path.join(main, 'stale.txt')) && fs.existsSync(done))
    // A copy older than the folder is another worktree of that name: this one merges.
    const again = add('again')
    fs.writeFileSync(path.join(again, 'new2.txt'), 'n\n')
    fs.mkdirSync(path.join(main, '.git', 'switchboard-merged', 'again-1'), { recursive: true })
    assert.match((await mergeWorktrees(main, () => false, pass, again)).text, /Merged again/)
    assert.ok(!fs.existsSync(again) && !sh(main, 'worktree', 'list').includes('again'))
    fs.rmSync(path.join(main, 'new2.txt'))
  })

  it('removes a worktree in one move, or puts it back whole', async () => {
    const trash = path.join(main, '.git', 'switchboard-trash')
    // A copy a kill left half deleted goes on the next removal.
    fs.mkdirSync(path.join(trash, 'old-1', 'node_modules'), { recursive: true })
    // One git still lists (its move back failed) stays for a person.
    fs.mkdirSync(path.join(trash, 'lost-1'))
    fs.writeFileSync(path.join(trash, 'lost-1', '.git'), `gitdir: ${path.join(main, '.git', 'worktrees', 'done')}\n`)
    const gone = add('gone')
    assert.equal((await removeTree(main, gone)).ok, true)
    assert.ok(!fs.existsSync(gone) && !sh(main, 'worktree', 'list').includes('gone'))
    for (let i = 0; i < 50 && fs.readdirSync(trash).length > 1; i++) await new Promise(r => setTimeout(r, 100))
    assert.deepEqual(fs.readdirSync(trash), ['lost-1'])
    fs.rmSync(path.join(trash, 'lost-1'), { recursive: true })
    const held = add('held')
    fs.writeFileSync(path.join(held, 'w.txt'), 'w\n')
    // Without force, a tree with changes stays, as git itself refuses.
    assert.match((await removeTree(main, held)).err, /modified or untracked/)
    sh(main, 'worktree', 'lock', held)
    assert.equal((await removeTree(main, held, true)).ok, false)
    assert.equal(fs.readFileSync(path.join(held, 'w.txt'), 'utf8'), 'w\n')
    assert.ok(sh(main, 'worktree', 'list').includes('held'))
    sh(main, 'worktree', 'unlock', held)
    assert.deepEqual(fs.readdirSync(trash), [])
  })

  it('holds a lock another run touched recently, and counts a held Codex chat as live', async () => {
    fs.writeFileSync(path.join(main, '.git', 'switchboard-merge.lock'), 'other')
    assert.match((await mergeWorktrees(main, () => false, pass)).text, /already running/)
    fs.rmSync(path.join(main, '.git', 'switchboard-merge.lock'))
    const wt = path.join(main, '.claude', 'worktrees', 'late')
    const realWt = fs.realpathSync.native(wt)
    // Just made: its chat may still be starting, so it counts as live with no chat at all.
    assert.equal(liveIn([])(realWt), true)
    const old = (Date.now() - 6 * 60_000) / 1000
    fs.utimesSync(path.join(wt, '.git'), old, old)
    assert.equal(liveIn([{ live: false, cwd: wt, sessionId: 'c' }], id => id === 'c')(realWt), true)
    assert.equal(liveIn([{ live: false, cwd: wt, sessionId: 'c' }])(realWt), false)
  })

  it('runs automatically after 15 quiet minutes, once per quiet spell in any window', () => {
    const m: MergeClock = { seen: new Set(), since: new Map(), fired: new Map() }
    const dirs = () => ['/r/.claude/worktrees/x']
    let ran = 0
    const due = (chats: { sessionId: string; cwd: string }[], now: number, d = dirs) => mergeDue(m, chats, ['/r'], now, d, () => ran)
    assert.deepEqual(due([{ sessionId: 'a', cwd: '/r' }], 1), [])
    assert.deepEqual(due([], QUIET_MS), [])
    // A new chat starts the clock over.
    assert.deepEqual(due([{ sessionId: 'b', cwd: '/r/sub' }], QUIET_MS), [])
    assert.deepEqual(due([], 2 * QUIET_MS), ['/r'])
    // Not again while it runs, even when a folder goes.
    assert.deepEqual(due([], 2 * QUIET_MS + 5000, () => ['/r/.claude/worktrees/y']), [])
    // Another window already ran it after this quiet spell began.
    const m2: MergeClock = { seen: new Set(), since: new Map(), fired: new Map() }
    mergeDue(m2, [], ['/r'], 0, dirs, () => 0)
    ran = 5
    assert.deepEqual(mergeDue(m2, [], ['/r'], 2 * QUIET_MS, dirs, () => ran), [])
    assert.deepEqual(mergeDue(m2, [], ['/r'], 3 * QUIET_MS, () => [], () => 0), [])
  })
})

describe('Autopilot notes and own worktrees', () => {
  let tmp = '', main = ''
  const NOTES = path.join('.switchboard', 'autopilot')
  const put = (root: string, f: string, text: string) => { const p = path.join(root, NOTES, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text) }
  const read = (root: string, f: string) => { try { return fs.readFileSync(path.join(root, NOTES, f), 'utf8') } catch { return undefined } }
  const add = async (slug: string) => { const r = await addWorktree(main, slug); assert.ok(r.ok); return r.dir }
  const pass = async () => ({ ok: true, text: 'checks passed' })
  beforeEach(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-wtnotes-')))
    main = path.join(tmp, 'repo')
    fs.mkdirSync(main)
    sh(main, 'init', '-q', '-b', 'main')
    sh(main, 'config', 'user.email', 't@t'); sh(main, 'config', 'user.name', 'T'); sh(main, 'config', 'commit.gpgsign', 'false')
    fs.writeFileSync(path.join(main, 'a.txt'), '1\n')
    sh(main, 'add', '.'); sh(main, 'commit', '-qm', 'init')
    put(main, 'backlog.md', '# Backlog\n\n| 1 | Slow list | next |\n')
    put(main, 'log.md', '# Log\n\n## Round 1\n\nSearch.\n')
    put(main, 'for-you.md', '- Sign in to Stripe\n')
  })
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

  it('start with the project\'s backlog, round log and steps for you, out of git', async () => {
    put(main, 'run-5.json', '{}')
    const wt = await add('run')
    for (const f of ['backlog.md', 'log.md', 'for-you.md']) assert.equal(read(wt, f), read(main, f))
    // An earlier run's own file stays where it is.
    assert.equal(read(wt, 'run-5.json'), undefined)
    assert.equal(sh(wt, 'status', '--porcelain') + sh(main, 'status', '--porcelain'), '')
    fs.rmSync(path.join(main, '.switchboard'), { recursive: true })
    assert.equal(fs.existsSync(path.join(await add('none'), '.switchboard')), false)
  })
  it('come back with a merge: new files too, and the lines both sides added', async () => {
    const wt = await add('run')
    fs.writeFileSync(path.join(wt, 'a.txt'), '2\n')
    put(wt, 'backlog.md', '# Backlog\n\n| 1 | Slow list | done |\n')
    put(wt, 'log.md', read(wt, 'log.md') + '\n## Round 2\n\nFrom the worktree.\n')
    put(wt, 'run-7.json', '{"items":[]}')
    put(wt, path.join('patches', 'x.patch'), 'x\n')
    // The name every run shared once: a run going in the project would read it as its own.
    put(wt, 'last-run.json', '{}')
    put(main, 'log.md', read(main, 'log.md') + '\n## Round 2\n\nFrom the project.\n')
    put(main, 'for-you.md', '')
    const r = await mergeWorktrees(main, () => false, pass)
    assert.equal(r.ok, true, r.text)
    assert.equal(fs.existsSync(wt), false)
    assert.equal(read(main, 'backlog.md'), '# Backlog\n\n| 1 | Slow list | done |\n')
    const log = read(main, 'log.md')!
    assert.ok(log.startsWith('# Log\n\n## Round 1\n\nSearch.\n'))
    for (const s of ['From the worktree.', 'From the project.', 'Search.']) assert.equal(log.split(s).length, 2, s)
    assert.doesNotMatch(log, /^[<=>]{7}/m)
    // The run never touched it, so the project's edit stands.
    assert.equal(read(main, 'for-you.md'), '')
    assert.equal(read(main, 'run-7.json'), '{"items":[]}')
    assert.equal(read(main, path.join('patches', 'x.patch')), 'x\n')
    assert.equal(read(main, 'last-run.json'), undefined)
  })
  it('come back from a worktree with nothing to merge, and one the project deleted stays deleted', async () => {
    const wt = await add('scout')
    put(wt, 'log.md', read(wt, 'log.md') + '\n## Round 2 (scout)\n')
    fs.rmSync(path.join(main, NOTES, 'for-you.md'))
    assert.equal(await cleanWorktree(wt), true)
    assert.match(read(main, 'log.md')!, /Round 2 \(scout\)\n$/)
    assert.equal(read(main, 'for-you.md'), undefined)
  })
  it('of a worktree made some other way are merged whole, nothing lost or doubled', async () => {
    const wt = path.join(main, '.claude', 'worktrees', 'hand')
    sh(main, 'worktree', 'add', '-q', '-b', 'worktree-hand', wt)
    put(wt, 'log.md', '# Log\n\n## Round 1\n\nSearch.\n\n## Round 2\n\nHand.\n')
    put(main, 'log.md', '# Log\n\n## Round 1\n\nSearch.\n\n## Round 2\n\nMain.\n')
    excludeWorktrees(main); excludeSwitchboard(main)
    assert.equal(await cleanWorktree(wt), true)
    const log = read(main, 'log.md')!
    for (const s of ['Search.', 'Hand.', 'Main.']) assert.equal(log.split(s).length, 2, s)
  })
  it('that git tracks are left to git', async () => {
    sh(main, 'add', '-f', '.switchboard'); sh(main, 'commit', '-qm', 'notes')
    put(main, 'log.md', '# Log\n\nEdited, not committed.\n')
    const wt = await add('tracked')
    assert.equal(sh(wt, 'status', '--porcelain'), '')
    assert.equal(await cleanWorktree(wt), true)
    assert.equal(read(main, 'log.md'), '# Log\n\nEdited, not committed.\n')
  })
  it('that cannot be written back keep the worktree', async () => {
    const wt = await add('stuck')
    put(wt, 'log.md', 'new\n')
    fs.rmSync(path.join(main, '.switchboard'), { recursive: true }); fs.writeFileSync(path.join(main, '.switchboard'), '')
    assert.equal(await cleanWorktree(wt), false)
    assert.equal(read(wt, 'log.md'), 'new\n')
    assert.ok(sh(main, 'worktree', 'list').includes('stuck'))
    // Fixed by hand, the next try brings them back once.
    fs.rmSync(path.join(main, '.switchboard'))
    assert.equal(await cleanWorktree(wt), true)
    assert.equal(read(main, 'log.md'), 'new\n')
  })
  it('keep every round when worktrees close at the same time', async () => {
    const wts: string[] = []
    for (const n of [1, 2, 3, 4, 5]) { const w = await add(`w${n}`); put(w, 'log.md', read(w, 'log.md') + `\n## Round 2\n\nFrom w${n}.\n`); wts.push(w) }
    put(main, 'log.md', read(main, 'log.md') + '\n## Round 2\n\nFrom the project.\n')
    assert.deepEqual(await Promise.all(wts.map(w => cleanWorktree(w))), wts.map(() => true))
    const log = read(main, 'log.md')!
    for (const s of ['the project', 'w1', 'w2', 'w3', 'w4', 'w5']) assert.equal(log.split(`From ${s}.`).length, 2, s)
  })
  it('keep each round in one piece when two runs log at once', async () => {
    const round = (who: string) => `\n## Round 2\n\nItem of ${who}.\n\nChecks: same gate.\nRisk: 12, Low.\nKept.\n\nLearned:\n- ${who}\n`
    const wt = await add('pair'), was = read(main, 'log.md')!
    put(wt, 'log.md', was + round('the run'))
    put(main, 'log.md', was + round('the project'))
    assert.equal(await cleanWorktree(wt), true)
    assert.equal(read(main, 'log.md'), was + round('the project') + round('the run'))
  })
  it('that the run emptied leave the project\'s copy alone', async () => {
    const wt = await add('empty'), was = read(main, 'log.md')
    put(wt, 'log.md', '\n')
    assert.equal(await cleanWorktree(wt), true)
    assert.equal(read(main, 'log.md'), was)
  })
  it('keep a table whole when both sides changed rows near each other', async () => {
    const table = (...rows: string[]) => `# Backlog\n\n| # | Item |\n|---|---|\n${rows.map(r => `| ${r} |\n`).join('')}`
    put(main, 'backlog.md', table('1', '2', '3', '4'))
    const wt = await add('rows')
    put(wt, 'backlog.md', table('1 run', '2', '3', '4 run', '5 run'))
    put(main, 'backlog.md', table('1 main', '2', '3', '4 main'))
    assert.equal(await cleanWorktree(wt), true)
    assert.equal(read(main, 'backlog.md'), table('1 main', '1 run', '2', '3', '4 main', '4 run', '5 run'))
  })
  it('leave an item one side moved to Done there, and only there', async () => {
    const two = (next: string[], done: string[]) => `## Next\n\n${next.map(r => `| ${r} |\n`).join('')}\n## Done\n\n${done.map(r => `| ${r} |\n`).join('')}`
    for (const [slug, mover, other] of [['mine', 'main', 'wt'], ['theirs', 'wt', 'main']]) {
      put(main, 'backlog.md', two(['1', '2', '3'], ['0']))
      const wt = await add(slug), at = (who: string) => who === 'main' ? main : wt
      put(at(mover), 'backlog.md', two(['1', '3'], ['0', '2']))
      put(at(other), 'backlog.md', two(['1', '2', '3 edited'], ['0']))
      assert.equal(await cleanWorktree(wt), true)
      assert.equal(read(main, 'backlog.md'), two(['1', '3 edited'], ['0', '2']), slug)
    }
  })
  it('keep every row when one side renames its heading or labels tables another way', async () => {
    const rows = '| # | Item |\n|---|---|\n| 1 |\n| 2 |\n| 3 |\n'
    put(main, 'backlog.md', `# Backlog\n\n## Next\n\n${rows}`)
    const wt = await add('renamed')
    put(wt, 'backlog.md', `# Backlog\n\n## Inbox\n\n- new\n\n## Next\n\n${rows}`)
    put(main, 'backlog.md', `# Backlog\n\n## Next (round 5)\n\n${rows}`)
    assert.equal(await cleanWorktree(wt), true)
    assert.ok(read(main, 'backlog.md')!.endsWith(rows))
    put(main, 'backlog.md', '**Next**\n\n| 1 |\n| 2 |\n| 3 |\n\n**Done**\n\n')
    const bold = await add('bold')
    put(bold, 'backlog.md', '**Next**\n\n| 1 |\n| 2 |\n| 3 edited |\n\n**Done**\n\n')
    put(main, 'backlog.md', '**Next**\n\n| 1 |\n| 3 |\n\n**Done**\n\n| 2 |\n')
    assert.equal(await cleanWorktree(bold), true)
    assert.match(read(main, 'backlog.md')!, /\*\*Done\*\*\n\n\| 2 \|\n$/)
  })
  it('that were emptied and filled again after a failed removal come back once', async () => {
    const wt = await add('refilled'), was = read(main, 'log.md')!
    put(wt, 'log.md', '')
    sh(main, 'worktree', 'lock', '--reason', `pid ${process.pid}`, wt)
    assert.equal((await removeTree(main, wt, true)).ok, false)
    put(wt, 'log.md', was + '\n## Round 2\n')
    put(main, 'log.md', was + '\n## Round 2 of the project\n')
    sh(main, 'worktree', 'unlock', wt)
    assert.equal((await removeTree(main, wt, true)).ok, true)
    assert.equal(read(main, 'log.md')!.split('## Round 1').length, 2)
  })
  it('of two first runs stay apart too', async () => {
    fs.rmSync(path.join(main, NOTES), { recursive: true })
    const log = (who: string) => `# Log of ${who}\n\n## Round 1\n\nItem.\nKept.\n\n## Round 2\n\nItem of ${who}.\n`
    const a = await add('a'), b = await add('b')
    put(a, 'log.md', log('a')); put(b, 'log.md', log('b'))
    assert.deepEqual([await cleanWorktree(a), await cleanWorktree(b)], [true, true])
    assert.equal(read(main, 'log.md'), log('a') + log('b'))
    assert.deepEqual(fs.readdirSync(path.join(main, NOTES)), ['log.md'])
  })
  it('come back on the next Merge all when the first could not write them', async () => {
    const wt = await add('later'), dir = path.join(main, '.switchboard')
    fs.writeFileSync(path.join(wt, 'a.txt'), '3\n')
    put(wt, 'log.md', 'from the run\n')
    fs.rmSync(dir, { recursive: true }); fs.writeFileSync(dir, '')
    assert.match((await mergeWorktrees(main, () => false, pass)).text, /notes did not go back/)
    assert.match((await mergeWorktrees(main, () => false, pass)).text, /notes did not go back/)
    fs.rmSync(dir)
    // Two tries is all it gets by itself; this is its own Merge on Ship.
    await mergeWorktrees(main, () => false, pass, wt)
    assert.equal(read(main, 'log.md'), 'from the run\n')
  })
  it('stay out of a worktree where git would see them', async () => {
    fs.writeFileSync(path.join(main, '.gitignore'), '!.switchboard/\n'); sh(main, 'add', '.gitignore'); sh(main, 'commit', '-qm', 'ignore')
    const wt = await add('seen')
    assert.equal(fs.existsSync(path.join(wt, '.switchboard')), false)
  })
  it('keep their mode, and a read-only one does not hold the worktree', { skip: process.platform === 'win32' }, async () => {
    const at = (f: string) => path.join(main, NOTES, f)
    fs.chmodSync(at('for-you.md'), 0o600); fs.chmodSync(at('backlog.md'), 0o444)
    const wt = await add('modes')
    put(wt, 'for-you.md', '- Sign in to Vercel\n')
    assert.equal(await cleanWorktree(wt), true)
    assert.equal(read(main, 'for-you.md'), '- Sign in to Vercel\n')
    assert.deepEqual(['for-you.md', 'backlog.md'].map(f => fs.statSync(at(f)).mode & 0o777), [0o600, 0o444])
  })
  it('that cannot be copied in still let the chat start', { skip: process.platform === 'win32' }, async () => {
    const exclude = path.join(main, '.git', 'info', 'exclude')
    excludeWorktrees(main); fs.chmodSync(exclude, 0o444)
    await add('ro')
    fs.chmodSync(exclude, 0o644)
  })
})

describe('failedTests', () => {
  it('names leaf tests from the failing tests summary, deduped', () => {
    const out = '  ✖ breaks here (0.8ms)\n✖ outer (1.7ms)\n✖ top fail (0.4ms)\nℹ fail 2\n\n✖ failing tests:\n\ntest at a.test.mjs:2:60\n✖ breaks here (0.8ms)\n  AssertionError\n\ntest at a.test.mjs:3:1\n✖ top fail (0.4ms)\n'
    assert.deepEqual(failedTests(out), ['breaks here', 'top fail'])
  })
  it('falls back to every ✖ line, first three, and none from tsc output', () => {
    assert.deepEqual(failedTests('✖ a (1ms)\n✖ b (2s)\n✖ c\n✖ d (1ms)\n'), ['a', 'b', 'c'])
    assert.deepEqual(failedTests('src/x.ts(3,1): error TS2304'), [])
  })
})
