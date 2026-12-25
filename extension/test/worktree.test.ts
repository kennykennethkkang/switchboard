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
import { excludeWorktrees } from '../src/hub/advanced'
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

  it('merges but keeps the worktree while a chat runs in it', async () => {
    sh(wt, 'reset', '-q', '--hard', 'main')
    fs.writeFileSync(path.join(wt, 'k.txt'), 'k\n'); sh(wt, 'add', '.'); sh(wt, 'commit', '-qm', 'keep')
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, true)
    assert.equal(r.ok, true, r.text)
    assert.match(r.text, /Merged; worktree kept while the chat runs/)
    assert.ok(fs.existsSync(path.join(main, 'k.txt')))
    assert.ok(fs.existsSync(wt))
    assert.match(sh(main, 'branch', '--list', 'worktree-fix'), /worktree-fix/)
  })

  it('merges, removes the worktree and its branch', async () => {
    sh(wt, 'reset', '-q', '--hard', 'main')
    fs.writeFileSync(path.join(wt, 'a.txt'), 'wt\n'); sh(wt, 'commit', '-qam', 'wt2')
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
    assert.ok(MAC_ONLY_GIT.has('merge-all'))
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

describe('a worktree with main\'s uncommitted files copied in', () => {
  let tmp = '', main = ''
  const pass = async () => ({ ok: true, text: 'checks passed' })
  const add = (slug: string) => { const w = path.join(main, '.claude', 'worktrees', slug); sh(main, 'worktree', 'add', '-q', '-b', `worktree-${slug}`, w); return w }
  const copyMain = (wt: string, ...paths: string[]) => execFileSync(process.execPath, [path.join(__dirname, '..', 'ask', 'copy-main.mjs'), ...paths], { cwd: wt, encoding: 'utf8', stdio: 'pipe' })
  const put = (dir: string, f: string, text: string) => fs.writeFileSync(path.join(dir, f), text)
  const read = (dir: string, f: string) => fs.readFileSync(path.join(dir, f), 'utf8')
  const lines = (edits: Record<number, string>) => Array.from({ length: 12 }, (_, i) => edits[i] ?? `l${i}`).join('\n') + '\n'
  // a.txt has an uncommitted edit in main, b.txt is new there.
  beforeEach(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-wtcopy-')))
    main = path.join(tmp, 'repo')
    fs.mkdirSync(main)
    sh(main, 'init', '-q', '-b', 'main')
    sh(main, 'config', 'user.email', 't@t'); sh(main, 'config', 'user.name', 'T'); sh(main, 'config', 'commit.gpgsign', 'false'); sh(main, 'config', 'core.autocrlf', 'false')
    put(main, 'a.txt', lines({})); put(main, 'gone.txt', 'g\n')
    sh(main, 'add', '.'); sh(main, 'commit', '-qm', 'init')
    excludeWorktrees(main)
    put(main, 'a.txt', lines({ 1: 'main' })); put(main, 'b.txt', lines({ 1: 'new' }))
  })
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

  it('merges when main edits those files again', async () => {
    const wt = add('one')
    fs.rmSync(path.join(main, 'gone.txt'))
    assert.match(copyMain(wt), /^Copied 3 /)
    assert.equal(read(wt, 'a.txt') + read(wt, 'b.txt'), read(main, 'a.txt') + read(main, 'b.txt'))
    assert.ok(!fs.existsSync(path.join(wt, 'gone.txt')))
    put(wt, 'c.txt', 'c\n')
    put(main, 'a.txt', lines({ 1: 'main 2' })); put(main, 'b.txt', lines({ 1: 'new 2' })); put(main, 'gone.txt', 'back\n')
    const r = await mergeWorktrees(main, () => false, pass, wt)
    assert.match(r.text, /^Merged one /)
    assert.equal(read(main, 'a.txt'), lines({ 1: 'main 2' }))
    assert.equal(read(main, 'b.txt'), lines({ 1: 'new 2' }))
    assert.equal(read(main, 'gone.txt'), 'back\n')
    assert.equal(read(main, 'c.txt'), 'c\n')
  })

  it('merges its own edits to them three-way', async () => {
    const wt = add('one')
    copyMain(wt)
    put(wt, 'a.txt', lines({ 1: 'main', 9: 'wt' })); put(wt, 'b.txt', lines({ 1: 'new', 9: 'wt' }))
    // A second copy keeps the first one's base for the files edited since.
    copyMain(wt)
    put(main, 'a.txt', lines({ 1: 'main 2' })); put(main, 'b.txt', lines({ 1: 'new 2' }))
    const r = await mergeWorktrees(main, () => false, pass, wt)
    assert.match(r.text, /^Merged one /)
    assert.equal(read(main, 'a.txt'), lines({ 1: 'main 2', 9: 'wt' }))
    assert.equal(read(main, 'b.txt'), lines({ 1: 'new 2', 9: 'wt' }))
  })

  it('never takes back main\'s work for a copy that was dropped or put back to the last commit', async () => {
    const wt = add('one')
    copyMain(wt)
    put(wt, 'a.txt', lines({ 9: 'wt' })); fs.rmSync(path.join(wt, 'b.txt'))
    const r = await mergeWorktrees(main, () => false, pass, wt)
    assert.match(r.text, /^Merged one /)
    assert.equal(read(main, 'a.txt'), lines({ 1: 'main', 9: 'wt' }))
    assert.equal(read(main, 'b.txt'), lines({ 1: 'new' }))
  })

  it('keeps all of main\'s change when a copy put back gets part of it again', async () => {
    const wt = add('one'), all = lines({ 1: 'main', 2: 'main', 7: 'main' })
    put(main, 'a.txt', all)
    copyMain(wt)
    put(wt, 'a.txt', lines({ 1: 'main', 2: 'main' }))
    const r = await mergeWorktrees(main, () => false, pass, wt)
    assert.match(r.text, /^Merged one /)
    assert.equal(read(main, 'a.txt'), all)
  })

  it('keeps a worktree whose edit brings back a line main took out, or whose new file is hardly main\'s any more', async () => {
    const wt = add('one')
    put(main, 'a.txt', 'l0\nl1\nl2\nM\nl7\nl8\nl9\nl10\nl11\n'); put(main, 'b.txt', 'x\ny\n')
    copyMain(wt)
    put(wt, 'a.txt', 'l0\nl1\nl2\nM\nl5\nwt\nl7\nl8\nl9\nl10\nl11\n'); put(wt, 'b.txt', 'x\nz\nw\n')
    const r = await mergeWorktrees(main, () => false, pass, wt)
    assert.match(r.text, /Kept one: clashes with main \(both changed the same lines in a\.txt, b\.txt\)/)
  })

  const plugin = (v: string) => `{\n  "name": "p",\n  "version": "${v}"\n}\n`

  it('merges its edits to the lines main changed, as long as main left those alone since', async () => {
    put(main, 'line.txt', lines({ 8: '}' })); put(main, 'plugin.json', plugin('0.6.26')); sh(main, 'add', 'line.txt', 'plugin.json'); sh(main, 'commit', '-qm', 'more')
    const wt = add('one')
    put(main, 'line.txt', lines({ 4: 'if (live && !hosted && busy(id))', 8: 'end()' })); put(main, 'plugin.json', plugin('0.6.29'))
    copyMain(wt)
    // Next to main's line, on it, with a brace main had taken out there, and the version above main's.
    const line = lines({ 4: 'if (live && !hosted && cutOff(id))', 8: 'end()\n}' })
    put(wt, 'a.txt', lines({ 1: 'main', 2: 'wt' })); put(wt, 'line.txt', line); put(wt, 'plugin.json', plugin('0.6.30'))
    sh(wt, 'status', '--short')
    copyMain(wt)
    put(main, 'a.txt', lines({ 1: 'main', 9: 'main 2' }))
    const r = await mergeWorktrees(main, () => false, pass, wt)
    assert.match(r.text, /^Merged one /)
    assert.equal(read(main, 'a.txt'), lines({ 1: 'main', 2: 'wt', 9: 'main 2' }))
    assert.equal(read(main, 'line.txt'), line)
    assert.equal(read(main, 'plugin.json'), plugin('0.6.30'))
  })

  it('clashes without a note of the copy, until a second run notes the copies not edited yet', async () => {
    const wt = add('one'), copy = read(main, 'a.txt'), own = lines({ 1: 'main', 2: 'wt' })
    copyMain(wt)
    sh(wt, 'update-ref', '-d', `refs/worktree/switchboard-copied/${sh(main, 'rev-parse', 'HEAD').trim()}`)
    put(wt, 'a.txt', own)
    assert.match((await mergeWorktrees(main, () => false, pass, wt)).text, /both changed the same lines in a\.txt/)
    put(wt, 'a.txt', copy)
    assert.match(copyMain(wt), /; 2 already matched\n$/)
    put(wt, 'a.txt', own)
    assert.match((await mergeWorktrees(main, () => false, pass, wt)).text, /^Merged one /)
    assert.equal(read(main, 'a.txt'), own)
  })

  it('takes no later note for a copy that was put back and edited', async () => {
    const theirs = read(main, 'a.txt'), own = lines({ 1: 'wt' })
    // git leaves 0:0 as the time of every file it unstages.
    const unstage = (wt: string) => { sh(wt, 'add', 'a.txt'); sh(wt, 'reset', '-q') }
    const putBack = (wt: string) => { sh(wt, 'checkout', '--', 'a.txt'); put(wt, 'a.txt', own) }
    for (const [slug, steps] of [
      ['unstaged', (wt: string) => { unstage(wt); copyMain(wt); putBack(wt); unstage(wt) }],
      ['matching', (wt: string) => { putBack(wt); put(main, 'a.txt', own); copyMain(wt); put(main, 'a.txt', theirs) }],
    ] as [string, (wt: string) => void][]) {
      const wt = add(slug)
      copyMain(wt)
      steps(wt)
      assert.match((await mergeWorktrees(main, () => false, pass, wt)).text, /both changed the same lines in a\.txt/, slug)
      assert.equal(read(main, 'a.txt'), theirs, slug)
    }
  })

  it('clashes on those lines once main edited them again', async () => {
    const wt = add('one')
    copyMain(wt)
    put(wt, 'a.txt', lines({ 1: 'main', 2: 'wt' })); put(main, 'a.txt', lines({ 1: 'main 2', 2: 'main 2' }))
    const r = await mergeWorktrees(main, () => false, pass, wt)
    assert.match(r.text, /Kept one: clashes with main \(both changed the same lines in a\.txt\)/)
    assert.equal(read(main, 'a.txt'), lines({ 1: 'main 2', 2: 'main 2' }))
  })

  it('never takes main\'s change out for a copy put back with git and edited on the same lines', async () => {
    const it8 = (name: string) => `it('${name}', () => {\n  const r = run('${name}')\n  assert.equal(r.ok, true)\n})`
    put(main, 'a.txt', lines({ 3: 'if (ready) {', 5: 'f(a: string)' })); put(main, 'plugin.json', plugin('0.6.26')); sh(main, 'add', 'a.txt', 'plugin.json'); sh(main, 'commit', '-qm', 'more')
    const fork = { 3: 'if (ready) {', 5: 'f(a: string)' }
    // Both edits share words, so the text alone looks built on main's copy.
    for (const [slug, theirs, own] of [
      ['word', { 3: 'if (ready && !live(id)) {' }, { 3: 'if (ready && open(id)) {' }],
      ['arg', { 5: 'f(a: string, b?: number)' }, { 5: 'f(a: string, c?: number)' }],
      ['block', { 7: 'l7\n' + it8('one') }, { 7: 'l7\n' + it8('two') }],
      ['part', { 1: 'main', 7: 'main' }, { 1: 'main', 7: 'wt' }],
    ] as [string, Record<number, string>, Record<number, string>][]) {
      const all = lines({ ...fork, ...theirs })
      put(main, 'a.txt', all); put(main, 'plugin.json', plugin('0.6.29'))
      const wt = add(slug)
      copyMain(wt)
      sh(wt, 'checkout', '--', 'a.txt', 'plugin.json')
      put(wt, 'a.txt', lines({ ...fork, ...own })); put(wt, 'plugin.json', plugin('0.6.27'))
      // A second copy leaves the edited file, and what was noted of it, alone.
      copyMain(wt)
      const r = await mergeWorktrees(main, () => false, pass, wt)
      assert.match(r.text, /clashes with main \(both changed the same lines in a\.txt\)/, slug)
      assert.equal(read(main, 'a.txt'), all, slug)
      assert.equal(read(main, 'plugin.json'), plugin('0.6.29'))
    }
  })

  it('keeps all of main\'s change when lines of a copy were put back by hand', async () => {
    put(main, 'a.txt', lines({ 3: '昔の行' })); sh(main, 'commit', '-qm', 'more', 'a.txt')
    const theirs = { 1: 'main', 3: '新しい行', 7: 'l7\nmain' }
    put(main, 'a.txt', lines(theirs))
    for (const [slug, own] of [['added', { ...theirs, 7: 'l7' }], ['changed', { ...theirs, 3: '昔の行' }]] as [string, Record<number, string>][]) {
      const wt = add(slug)
      copyMain(wt)
      put(wt, 'a.txt', lines(own))
      await mergeWorktrees(main, () => false, pass, wt)
      assert.equal(read(main, 'a.txt'), lines(theirs), slug)
    }
  })

  // Windows has no exec bit.
  it('keeps the exec bit main set', { skip: process.platform === 'win32' }, async () => {
    const wt = add('one')
    fs.chmodSync(path.join(main, 'a.txt'), 0o755)
    copyMain(wt)
    put(wt, 'a.txt', lines({ 1: 'main', 9: 'wt' })); fs.chmodSync(path.join(wt, 'a.txt'), 0o644)
    const r = await mergeWorktrees(main, () => false, pass, wt)
    assert.match(r.text, /^Merged one /)
    assert.equal(read(main, 'a.txt'), lines({ 1: 'main', 9: 'wt' }))
    assert.equal(fs.statSync(path.join(main, 'a.txt')).mode & 0o777, 0o755)
  })

  it('brings in a file the worktree wrote itself, also when main had the same one and dropped it', async () => {
    const wt = add('one')
    put(wt, 'b.txt', lines({ 1: 'new' }))
    assert.match(copyMain(wt), /; 1 already matched\n$/)
    fs.rmSync(path.join(main, 'b.txt'))
    const r = await mergeWorktrees(main, () => false, pass, wt)
    assert.match(r.text, /^Merged one /)
    assert.equal(read(main, 'b.txt'), lines({ 1: 'new' }))
  })

  it('keeps work done after the worktree merged main\'s new commits in', async () => {
    const wt = add('one')
    copyMain(wt)
    put(main, 'n.txt', 'n\n'); put(main, 'gone.txt', 'edited\n'); sh(main, 'add', 'n.txt', 'gone.txt'); sh(main, 'commit', '-qm', 'n')
    sh(wt, 'add', '-A'); sh(wt, 'commit', '-qm', 'wt'); sh(wt, 'merge', '-q', '--no-edit', 'main')
    fs.rmSync(path.join(wt, 'n.txt')); put(wt, 'gone.txt', 'g\n')
    copyMain(wt)
    const r = await mergeWorktrees(main, () => false, pass, wt)
    assert.match(r.text, /^Merged one /)
    assert.ok(!fs.existsSync(path.join(main, 'n.txt')))
    assert.equal(read(main, 'gone.txt'), 'g\n')
  })

  it('writes over nothing that is in the way', () => {
    const wt = add('one')
    for (const d of ['dir', 'new/deep']) fs.mkdirSync(path.join(main, d), { recursive: true })
    put(main, 'dir/x.txt', 'x\n'); put(main, 'swap', 's\n'); put(main, '.gitignore', 'local.cfg\nout/\n')
    sh(main, 'add', 'dir', 'swap', '.gitignore'); sh(main, 'commit', '-qm', 'dir'); sh(wt, 'merge', '-q', 'main')
    // Main swaps a folder and a file, adds a folder, and tracks what was ignored.
    fs.rmSync(path.join(main, 'dir'), { recursive: true }); put(main, 'dir', 'file\n')
    fs.rmSync(path.join(main, 'swap')); fs.mkdirSync(path.join(main, 'swap')); put(main, 'swap/in.txt', 'in\n')
    put(main, 'new/deep/n.txt', 'n\n'); put(main, '.gitignore', '\n'); put(main, 'local.cfg', 'main\n'); put(main, 'out', 'main\n')
    put(wt, 'dir/own.txt', 'own\n'); put(wt, 'swap', 'own\n'); put(wt, 'new', 'own\n'); put(wt, 'local.cfg', 'own\n')
    fs.mkdirSync(path.join(wt, 'out')); put(wt, 'out/o.txt', 'own\n')
    assert.match(copyMain(wt), /Left alone, the worktree has its own:\ndir\nlocal\.cfg\nnew\/deep\/n\.txt\nout\nswap\nswap\/in\.txt\n$/)
    for (const f of ['dir/own.txt', 'swap', 'new', 'local.cfg', 'out/o.txt']) assert.equal(read(wt, f), 'own\n')
    // With nothing of its own there, the swap goes through.
    const two = add('two')
    copyMain(two)
    assert.equal(read(two, 'dir') + read(two, 'swap/in.txt'), 'file\nin\n')
  })

  it('costs main nothing when a copy is cut off halfway', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
    const wt = add('one')
    fs.rmSync(path.join(main, 'gone.txt')); fs.mkdirSync(path.join(main, 'ro')); put(main, 'ro/r.txt', 'r\n')
    fs.mkdirSync(path.join(wt, 'ro')); fs.chmodSync(path.join(wt, 'ro'), 0o555)
    assert.throws(() => copyMain(wt), /ro\/r\.txt/)
    fs.chmodSync(path.join(wt, 'ro'), 0o755)
    assert.ok(!fs.existsSync(path.join(wt, 'gone.txt')))
    put(wt, 'c.txt', 'c\n'); put(main, 'gone.txt', 'g\n')
    const r = await mergeWorktrees(main, () => false, pass, wt)
    assert.match(r.text, /^Merged one /)
    assert.equal(read(main, 'gone.txt') + read(main, 'c.txt') + read(main, 'ro/r.txt'), 'g\nc\nr\n')
  })

  it('copies only the paths named, takes newer copies on a second run and leaves the worktree\'s own edits', () => {
    const wt = add('one')
    copyMain(wt, 'a.txt')
    assert.ok(!fs.existsSync(path.join(wt, 'b.txt')))
    put(main, 'a.txt', lines({ 1: 'main 2' })); put(wt, 'b.txt', 'mine\n')
    assert.match(copyMain(wt), /^Copied 1 .*\nLeft alone, the worktree has its own:\nb\.txt\n$/s)
    assert.equal(read(wt, 'a.txt'), lines({ 1: 'main 2' }))
    assert.equal(read(wt, 'b.txt'), 'mine\n')
    put(main, 'a.txt', lines({}))
    copyMain(wt)
    assert.equal(read(wt, 'a.txt'), lines({}))
    fs.mkdirSync(path.join(wt, 'sub'))
    assert.match(copyMain(path.join(wt, 'sub'), '../nope.txt'), /^Main has changed none of ..\/nope\.txt\n$/)
    assert.throws(() => copyMain(main), /not a worktree/)
    fs.mkdirSync(path.join(main, 'nested')); sh(path.join(main, 'nested'), 'init', '-q')
    assert.throws(() => copyMain(wt), (e: { stderr: string }) => /^error: .*nested/.test(e.stderr) && !/at .*\.mjs/.test(e.stderr))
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
