import './temp-home'
import { describe, it, before, after, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { execFileSync } from 'child_process'
import { checkCommand, endedMerges, fixUpDue, fixUpPrompt, gitOp, mergeNote, mergeWorktrees, noteFixUp, pidAlive, runCheck, triedLately } from '../src/hub/git'
import { excludeWorktrees } from '../src/hub/advanced'

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
const idle = () => false

describe('merge checks', () => {
  it('keeps macOS awake for both checks and runs them directly elsewhere', () => {
    for (const script of ['typecheck', 'test']) {
      assert.deepEqual(checkCommand('/some path/pnpm', script, 'darwin'), ['/usr/bin/caffeinate', ['-i', '-s', '/some path/pnpm', 'run', script]])
      assert.deepEqual(checkCommand('npm.cmd', script, 'win32'), ['npm.cmd', ['run', script]])
      assert.deepEqual(checkCommand('yarn', script, 'linux'), ['yarn', ['run', script]])
    }
  })

  it('stops the child of a timed out check', { skip: process.platform === 'win32' }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-check-'))
    try {
      fs.writeFileSync(path.join(dir, 'run'), `
        const child = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'])
        require('fs').writeFileSync('pid', String(child.pid))
      `)
      const result = await runCheck(process.execPath, 'test', dir, 1500)
      assert.equal(result.timedOut, true)
      const pid = Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8'))
      for (let i = 0; i < 50 && pidAlive(pid); i++) await new Promise(resolve => setTimeout(resolve, 20))
      assert.ok(!pidAlive(pid))
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })

  it('ends at the limit although a helper the check left running holds its output', { skip: process.platform === 'win32' }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-check-'))
    try {
      fs.writeFileSync(path.join(dir, 'run'), `
        const child = require('child_process').spawn('sleep', ['20'], { detached: true, stdio: 'inherit' })
        require('fs').writeFileSync('pid', String(child.pid))
        setTimeout(() => {}, 20000)
      `)
      const from = Date.now(), result = await runCheck(process.execPath, 'test', dir, 1500)
      process.kill(Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8')))
      assert.equal(result.timedOut, true)
      assert.ok(Date.now() - from < 15_000)
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })

  it('keeps the check output limit in bytes through the wrapper', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-check-'))
    try {
      fs.writeFileSync(path.join(dir, 'run'), "process.stdout.write('字'.repeat(3 << 20))")
      assert.equal((await runCheck(process.execPath, 'test', dir)).ok, false)
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })
})

describe('merge back uncommitted worktree work', () => {
  let tmp = '', main = ''
  const add = (slug: string) => { const w = path.join(main, '.claude', 'worktrees', slug); sh(main, 'worktree', 'add', '-q', '-b', `worktree-${slug}`, w); return w }
  before(() => {
    tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-mb-')))
    main = path.join(tmp, 'repo')
    fs.mkdirSync(main)
    sh(main, 'init', '-q', '-b', 'main')
    sh(main, 'config', 'user.email', 't@t'); sh(main, 'config', 'user.name', 'T'); sh(main, 'config', 'commit.gpgsign', 'false')
    // The throwaway home hides the global config, and Git for Windows then checks files out with CRLF.
    sh(main, 'config', 'core.autocrlf', 'false')
    fs.writeFileSync(path.join(main, 'a.txt'), '1\n')
    sh(main, 'add', '.'); sh(main, 'commit', '-qm', 'init')
    excludeWorktrees(main)
  })
  after(() => fs.rmSync(tmp, { recursive: true, force: true }))

  it('takes the work back out of main when the checks after it cannot start', async () => {
    const wt = add('nostart')
    fs.writeFileSync(path.join(wt, 'a.txt'), 'unchecked\n')
    let ran = 0
    const r = await mergeWorktrees(main, idle, async () => { if (ran++) throw new Error('spawn EMFILE'); return { ok: true, text: 'ok' } }, wt)
    assert.match(r.text, /Kept nostart: the checks could not start \(spawn EMFILE\), undone/)
    assert.equal(fs.readFileSync(path.join(main, 'a.txt'), 'utf8'), '1\n')
    assert.ok(fs.existsSync(wt))
    sh(main, 'worktree', 'remove', '--force', wt); sh(main, 'branch', '-D', 'worktree-nostart')
  })

  it('folds only this worktree into main as uncommitted changes and removes it', async () => {
    const wt = add('one'), other = add('other')
    fs.writeFileSync(path.join(wt, 'a.txt'), 'wt\n')
    fs.writeFileSync(path.join(wt, 'new.txt'), 'new\n')
    fs.writeFileSync(path.join(other, 'o.txt'), 'o\n')
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, idle)
    assert.equal(r.ok, true, r.text)
    assert.match(r.text, /uncommitted/)
    assert.equal(fs.readFileSync(path.join(main, 'a.txt'), 'utf8'), 'wt\n')
    assert.equal(fs.readFileSync(path.join(main, 'new.txt'), 'utf8'), 'new\n')
    assert.equal(sh(main, 'log', '--format=%s'), 'init')
    assert.ok(!fs.existsSync(wt))
    assert.equal(sh(main, 'branch', '--list', 'worktree-one'), '')
    // The other idle worktree is left alone.
    assert.ok(fs.existsSync(path.join(other, 'o.txt')) && !fs.existsSync(path.join(main, 'o.txt')))
    sh(main, 'checkout', '--', 'a.txt'); fs.rmSync(path.join(main, 'new.txt'))
  })

  it('keeps the bytes of a text file that is not UTF-8, in main and in the saved patch', async () => {
    const wt = add('latin'), cafe = Buffer.from('caf\u00e9\n', 'latin1')
    fs.writeFileSync(path.join(wt, 'latin.txt'), cafe)
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, idle)
    assert.equal(r.ok, true, r.text)
    assert.deepEqual(fs.readFileSync(path.join(main, 'latin.txt')), cafe)
    const kept = path.join(main, '.git', 'switchboard-merged'), dir = fs.readdirSync(kept).find(d => d.startsWith('latin-'))!
    assert.ok(fs.readFileSync(path.join(kept, dir, 'work.patch')).includes(cafe))
    fs.rmSync(path.join(main, 'latin.txt'))
  })

  it('takes commits and uncommitted files together, keeping the unmerged branch', async () => {
    const wt = add('both')
    fs.writeFileSync(path.join(wt, 'c.txt'), 'c\n'); sh(wt, 'add', '.'); sh(wt, 'commit', '-qm', 'c')
    fs.writeFileSync(path.join(wt, 'd.txt'), 'd\n')
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, idle)
    assert.equal(r.ok, true, r.text)
    assert.equal(fs.readFileSync(path.join(main, 'c.txt'), 'utf8'), 'c\n')
    assert.equal(fs.readFileSync(path.join(main, 'd.txt'), 'utf8'), 'd\n')
    assert.equal(sh(main, 'log', '--format=%s'), 'init')
    assert.ok(!fs.existsSync(wt))
    assert.match(sh(main, 'branch', '--list', 'worktree-both'), /worktree-both/)
    fs.rmSync(path.join(main, 'c.txt')); fs.rmSync(path.join(main, 'd.txt'))
  })

  it('refuses while a chat runs in the worktree and changes nothing', async () => {
    const wt = add('busy')
    fs.writeFileSync(path.join(wt, 'b.txt'), 'b\n')
    for (const r of [
      await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, true, idle),
      await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, w => w === fs.realpathSync.native(wt)),
    ]) {
      assert.equal(r.ok, false)
      assert.match(r.text, /chat is still running in it/)
    }
    assert.ok(!fs.existsSync(path.join(main, 'b.txt')))
    assert.ok(fs.existsSync(path.join(wt, 'b.txt')))
  })

  it('keeps a worktree holding a nested git repo main does not track', async () => {
    const wt = add('nested'), sub = path.join(wt, 'sub')
    fs.mkdirSync(sub)
    sh(sub, 'init', '-q', '-b', 'main')
    sh(sub, 'config', 'user.email', 't@t'); sh(sub, 'config', 'user.name', 'T'); sh(sub, 'config', 'commit.gpgsign', 'false')
    fs.writeFileSync(path.join(sub, 'keep.txt'), 'k\n'); sh(sub, 'add', '.'); sh(sub, 'commit', '-qm', 'k')
    fs.writeFileSync(path.join(wt, 'n.txt'), 'n\n')
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, idle)
    assert.equal(r.ok, false)
    assert.match(r.text, /nested git repo/)
    assert.ok(fs.existsSync(path.join(sub, 'keep.txt')))
    assert.ok(!fs.existsSync(path.join(main, 'n.txt')) && !fs.existsSync(path.join(main, 'sub')))
    assert.equal(sh(main, 'status', '--porcelain'), '')
    fs.rmSync(wt, { recursive: true, force: true }); sh(main, 'worktree', 'prune')
  })

  it('says why a linked worktree outside .claude/worktrees does not merge back', async () => {
    const wt = path.join(tmp, 'elsewhere')
    sh(main, 'worktree', 'add', '-q', '-b', 'elsewhere', wt)
    fs.writeFileSync(path.join(wt, 'e.txt'), 'e\n')
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, idle)
    assert.equal(r.ok, false)
    assert.match(r.text, /Only Switchboard worktrees under \.claude\/worktrees merge back from here/)
    assert.ok(fs.existsSync(path.join(wt, 'e.txt')))
  })

  it('keeps the worktree when its work clashes with main', async () => {
    const wt = add('clash')
    fs.writeFileSync(path.join(wt, 'a.txt'), 'clash\n')
    fs.writeFileSync(path.join(main, 'a.txt'), 'main edit\n')
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, idle)
    assert.equal(r.ok, false)
    assert.match(r.text, /clashes with main/)
    assert.match(r.text, /same lines in a\.txt/)
    assert.equal(fs.readFileSync(path.join(main, 'a.txt'), 'utf8'), 'main edit\n')
    assert.ok(fs.existsSync(wt))
    // Handed on for a fix-up chat, which names both copies of the file to make match.
    assert.equal(r.fix?.length, 1)
    assert.equal(r.fix[0].wt, wt)
    assert.match(r.fix[0].why, /clashes with main .*same lines in a\.txt/)
    // git gives the main path with forward slashes on Windows too.
    const prompt = fixUpPrompt(r.fix[0]), at = main.split(path.sep).join('/')
    assert.doesNotMatch(prompt, /--confirm/)
    assert.ok(prompt.includes(`both ${at}/<file> and this worktree's <file>`))
    assert.ok(prompt.includes(`every other worktree in ${at}/.claude/worktrees that still holds main's old copy`))
    assert.match(prompt, /If a chat is live in that worktree, message it the file list instead/)
    sh(main, 'checkout', '--', 'a.txt')
  })

  it('caps fix-up chats per worktree and retries the merge as soon as one ran', () => {
    const wt = path.join(main, '.claude', 'worktrees', 'clash')
    const tried = mergeNote(main)!.tried!.clash
    assert.equal(triedLately(wt, tried + 1000), true)
    assert.equal(fixUpDue(wt), true)
    // Same millisecond as the try still counts.
    noteFixUp(wt, tried)
    // Not while the fix-up chat may still be starting, unseen by other windows.
    assert.equal(triedLately(wt, tried + 1000), true)
    assert.equal(triedLately(wt, tried + 2 * 60_000), false)
    // A second clash right after (another window's merge) starts no twin chat.
    assert.equal(fixUpDue(wt, tried + 1000), false)
    assert.equal(fixUpDue(wt, tried + 2 * 60_000), true)
    noteFixUp(wt, tried + 2)
    assert.equal(fixUpDue(wt, tried + 10 * 60_000), false)
    assert.deepEqual(mergeNote(main)!.fixups, { clash: { n: 2, at: tried + 2 } })
  })

  it('merges a patch bigger than 8 MB', async () => {
    const wt = add('big')
    const big = ('y'.repeat(99) + '\n').repeat(100_000)
    fs.writeFileSync(path.join(wt, 'big.txt'), big)
    const r = await mergeWorktrees(main, idle, async () => ({ ok: true, text: 'ok' }), wt)
    assert.equal(r.ok, true, r.text)
    assert.equal(fs.readFileSync(path.join(main, 'big.txt'), 'utf8'), big)
    fs.rmSync(path.join(main, 'big.txt'))
  })

  it('hands out a queued worktree only once its chat has ended', () => {
    const wt = add('queued')
    const q = new Map([['s1', path.join(wt, 'sub')], ['gone', path.join(main, '.claude', 'worktrees', 'nope')]])
    let live = true
    assert.deepEqual(endedMerges(q, () => live), [])
    assert.deepEqual([...q.keys()], ['s1'])
    live = false
    assert.deepEqual(endedMerges(q, () => live), [['s1', wt]])
    assert.equal(q.size, 0)
    sh(main, 'worktree', 'remove', '--force', wt); sh(main, 'branch', '-D', 'worktree-queued')
  })

  it('merges a worktree whose files were already copied into main by hand', async () => {
    const wt = add('copied')
    fs.writeFileSync(path.join(wt, 'a.txt'), 'copied\n')
    fs.writeFileSync(path.join(wt, 'b.txt'), 'b\n')
    fs.writeFileSync(path.join(main, 'a.txt'), 'copied\n')
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, idle)
    assert.equal(r.ok, true, r.text)
    assert.equal(fs.readFileSync(path.join(main, 'a.txt'), 'utf8'), 'copied\n')
    assert.equal(fs.readFileSync(path.join(main, 'b.txt'), 'utf8'), 'b\n')
    assert.ok(!fs.existsSync(wt))
    sh(main, 'checkout', '--', 'a.txt'); fs.rmSync(path.join(main, 'b.txt'))
  })

  it('merges a rename and a non-ASCII file main already holds the same', async () => {
    const wt = add('renamed')
    fs.renameSync(path.join(wt, 'a.txt'), path.join(wt, 'z.txt'))
    fs.writeFileSync(path.join(wt, 'caf\u00e9 \u00fc.txt'), 'c\n')
    fs.renameSync(path.join(main, 'a.txt'), path.join(main, 'z.txt'))
    fs.writeFileSync(path.join(main, 'caf\u00e9 \u00fc.txt'), 'c\n')
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, idle)
    assert.equal(r.ok, true, r.text)
    assert.ok(!fs.existsSync(path.join(main, 'a.txt')))
    assert.equal(fs.readFileSync(path.join(main, 'z.txt'), 'utf8'), '1\n')
    assert.ok(!fs.existsSync(wt))
    fs.rmSync(path.join(main, 'z.txt')); fs.rmSync(path.join(main, 'caf\u00e9 \u00fc.txt')); sh(main, 'checkout', '--', 'a.txt')
  })

  it('never skips a link, a dangling link or a mode change that only looks the same', async () => {
    const wt = add('kinds')
    fs.writeFileSync(path.join(main, 'old.txt'), 'o\n'); fs.writeFileSync(path.join(wt, 'old.txt'), 'o\n')
    fs.symlinkSync('nowhere', path.join(wt, 'dangle'))
    fs.chmodSync(path.join(wt, 'a.txt'), 0o755)
    fs.symlinkSync('old.txt', path.join(wt, 'ln.txt')); fs.writeFileSync(path.join(main, 'ln.txt'), 'o\n')
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, idle)
    // ln.txt is a file in main and a link here: a clash, so nothing is lost.
    assert.equal(r.ok, false, r.text)
    assert.ok(fs.existsSync(wt))
    fs.rmSync(path.join(main, 'ln.txt')); fs.rmSync(path.join(wt, 'ln.txt'))
    const r2 = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, idle)
    assert.equal(r2.ok, true, r2.text)
    assert.equal(fs.readlinkSync(path.join(main, 'dangle')), 'nowhere')
    if (process.platform !== 'win32') assert.ok(fs.statSync(path.join(main, 'a.txt')).mode & 0o100)
    fs.rmSync(path.join(main, 'dangle')); fs.rmSync(path.join(main, 'old.txt')); fs.chmodSync(path.join(main, 'a.txt'), 0o644); sh(main, 'checkout', '--', 'a.txt')
  })

  it('undoes only what it applied when checks fail on a partly copied worktree', async () => {
    const wt = add('partcheck')
    fs.writeFileSync(path.join(wt, 'a.txt'), 'same\n')
    fs.writeFileSync(path.join(wt, 'e.txt'), 'e\n')
    fs.writeFileSync(path.join(main, 'a.txt'), 'same\n')
    const r = await mergeWorktrees(wt, idle, async () => ({ ok: !fs.existsSync(path.join(main, 'e.txt')), text: 'test failed' }), wt)
    assert.equal(r.ok, false)
    assert.equal(fs.readFileSync(path.join(main, 'a.txt'), 'utf8'), 'same\n')
    assert.ok(!fs.existsSync(path.join(main, 'e.txt')))
    assert.ok(fs.existsSync(wt))
    sh(main, 'checkout', '--', 'a.txt')
  })

  // Last: these commit a longer file to main's history.
  const lines = (edit: Record<number, string>) => Array.from({ length: 9 }, (_, i) => edit[i + 1] ?? `l${i + 1}`).join('\n') + '\n'
  const nearby = (slug: string) => {
    if (!fs.existsSync(path.join(main, 'list.txt'))) { fs.writeFileSync(path.join(main, 'list.txt'), lines({})); sh(main, 'add', 'list.txt'); sh(main, 'commit', '-qm', 'list') }
    const wt = add(slug)
    // Two lines apart: inside the patch's context, so a plain apply fails, but the edits do not touch.
    fs.writeFileSync(path.join(wt, 'list.txt'), lines({ 6: 'w6' }))
    fs.writeFileSync(path.join(wt, 'n.txt'), 'n\n')
    fs.writeFileSync(path.join(main, 'list.txt'), lines({ 4: 'm4' }))
    return wt
  }

  it('merges a clashing file three-way when the two sides changed different lines', async () => {
    const wt = nearby('threeway')
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, idle)
    assert.equal(r.ok, true, r.text)
    assert.equal(fs.readFileSync(path.join(main, 'list.txt'), 'utf8'), lines({ 4: 'm4', 6: 'w6' }))
    assert.equal(fs.readFileSync(path.join(main, 'n.txt'), 'utf8'), 'n\n')
    assert.ok(!fs.existsSync(wt))
    sh(main, 'checkout', '--', 'list.txt'); fs.rmSync(path.join(main, 'n.txt'))
  })

  it('puts main back exactly when checks fail after a three-way merge', async () => {
    const wt = nearby('threecheck')
    const r = await mergeWorktrees(wt, idle, async () => ({ ok: !fs.existsSync(path.join(main, 'n.txt')), text: 'test failed' }), wt)
    assert.equal(r.ok, false)
    assert.match(r.text, /test failed, undone/)
    assert.equal(fs.readFileSync(path.join(main, 'list.txt'), 'utf8'), lines({ 4: 'm4' }))
    assert.ok(!fs.existsSync(path.join(main, 'n.txt')))
    assert.ok(fs.existsSync(wt))
    sh(main, 'checkout', '--', 'list.txt')
  })

  it('settles release clashes: both changelog entries and the higher version of a package and a plugin', async () => {
    const pkg = (v: string) => `{\n  "name": "x",\n  "version": "${v}",\n  "license": "MIT"\n}\n`
    fs.writeFileSync(path.join(main, 'CHANGELOG.md'), '# Changelog\n\n## 1.0.0\n\n- first\n')
    fs.writeFileSync(path.join(main, 'package.json'), pkg('1.0.0')); fs.writeFileSync(path.join(main, 'plugin.json'), pkg('1.0.0'))
    sh(main, 'add', '.'); sh(main, 'commit', '-qm', 'release files')
    const wt = add('release')
    fs.writeFileSync(path.join(wt, 'CHANGELOG.md'), '# Changelog\n\n## 1.0.1\n\n- wt\n\n## 1.0.0\n\n- first\n')
    fs.writeFileSync(path.join(wt, 'package.json'), pkg('1.0.1')); fs.writeFileSync(path.join(wt, 'plugin.json'), pkg('1.0.3'))
    fs.writeFileSync(path.join(main, 'CHANGELOG.md'), '# Changelog\n\n## 1.0.2\n\n- main\n\n## 1.0.0\n\n- first\n')
    fs.writeFileSync(path.join(main, 'package.json'), pkg('1.0.2')); fs.writeFileSync(path.join(main, 'plugin.json'), pkg('1.0.2'))
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, idle)
    assert.equal(r.ok, true, r.text)
    assert.equal(fs.readFileSync(path.join(main, 'package.json'), 'utf8'), pkg('1.0.2'))
    assert.equal(fs.readFileSync(path.join(main, 'plugin.json'), 'utf8'), pkg('1.0.3'))
    const log = fs.readFileSync(path.join(main, 'CHANGELOG.md'), 'utf8')
    assert.match(log, /- main/); assert.match(log, /- wt/); assert.doesNotMatch(log, /<{7}/)
    assert.ok(!fs.existsSync(wt))
    sh(main, 'checkout', '--', 'CHANGELOG.md', 'package.json', 'plugin.json')
  })

  it('still clashes on package.json when more than the version differs', async () => {
    const wt = add('pkgclash')
    const p = path.join(main, 'package.json'), base = fs.readFileSync(p, 'utf8')
    fs.writeFileSync(path.join(wt, 'package.json'), base.replace('"MIT"', '"ISC"').replace('1.0.0', '1.0.1'))
    fs.writeFileSync(p, base.replace('"MIT"', '"BSD"').replace('1.0.0', '1.0.2'))
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, idle)
    assert.equal(r.ok, false)
    assert.match(r.text, /package\.json/)
    assert.ok(fs.existsSync(wt))
    sh(main, 'checkout', '--', 'package.json')
  })

  it('lands nothing when one file merges and another conflicts', async () => {
    const wt = nearby('threehalf')
    fs.writeFileSync(path.join(wt, 'a.txt'), 'wt a\n')
    fs.writeFileSync(path.join(main, 'a.txt'), 'main a\n')
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, idle)
    assert.equal(r.ok, false)
    assert.match(r.text, /same lines in a\.txt/)
    assert.equal(fs.readFileSync(path.join(main, 'list.txt'), 'utf8'), lines({ 4: 'm4' }))
    assert.equal(fs.readFileSync(path.join(main, 'a.txt'), 'utf8'), 'main a\n')
    assert.ok(!fs.existsSync(path.join(main, 'n.txt')))
    assert.ok(fs.existsSync(wt))
    sh(main, 'checkout', '--', 'list.txt', 'a.txt')
  })

  it('never overwrites a file both sides added, even an empty one in main', async () => {
    const wt = add('bothnew')
    fs.writeFileSync(path.join(wt, 'e0.txt'), 'wt\n')
    fs.writeFileSync(path.join(main, 'e0.txt'), '')
    const r = await gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, idle)
    assert.equal(r.ok, false)
    assert.match(r.text, /same lines in e0\.txt/)
    assert.equal(fs.readFileSync(path.join(main, 'e0.txt'), 'utf8'), '')
    assert.ok(fs.existsSync(wt))
    fs.rmSync(path.join(main, 'e0.txt'))
  })
})

describe('merge back with core.autocrlf on, as Git for Windows sets it', () => {
  const crlf = (s: string) => s.replace(/\n/g, '\r\n')
  const text = (edit: Record<number, string> = {}) => Array.from({ length: 9 }, (_, i) => edit[i + 1] ?? `l${i + 1}`).join('\n') + '\n'
  let tmp = '', main = '', wt = ''
  const put = (dir: string, f: string, s: string) => fs.writeFileSync(path.join(dir, f), s)
  const get = (f: string) => fs.readFileSync(path.join(main, f), 'utf8')
  const back = () => gitOp(wt, { op: 'merge-back', confirmed: true }, undefined, false, idle)
  beforeEach(() => {
    tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-mb-')))
    main = path.join(tmp, 'repo'); wt = path.join(main, '.claude', 'worktrees', 'w')
    fs.mkdirSync(main)
    sh(main, 'init', '-q', '-b', 'main')
    for (const [k, v] of [['user.email', 't@t'], ['user.name', 'T'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'true']]) sh(main, 'config', k, v)
    for (const f of ['list.txt', 'run.sh', 'old.txt', 'gone.txt']) put(main, f, text())
    sh(main, 'add', '.'); sh(main, 'commit', '-qm', 'init')
    excludeWorktrees(main)
    sh(main, 'worktree', 'add', '-q', '-b', 'worktree-w', wt)
    // As a fresh clone has them, and the worktree too; run.sh is one a chat wrote in main.
    for (const f of ['list.txt', 'old.txt', 'gone.txt']) put(main, f, crlf(text()))
  })
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

  it('keeps the line ends each file has in main: edited, new and renamed', async () => {
    put(main, 'was.sh', text()); sh(main, 'add', 'was.sh'); sh(main, 'commit', '-qm', 'was'); sh(wt, 'merge', '-q', 'main')
    put(wt, 'run.sh', crlf(text({ 2: 'w2' })))
    put(wt, 'list.txt', text({ 2: 'w2' }))
    put(wt, 'new.sh', '#!/bin/sh\n')
    fs.rmSync(path.join(wt, 'was.sh')); put(wt, 'is.sh', crlf(text({ 2: 'w2' })))
    const r = await back()
    assert.equal(r.ok, true, r.text)
    assert.deepEqual(['run.sh', 'list.txt', 'new.sh', 'is.sh'].map(get), [text({ 2: 'w2' }), crlf(text({ 2: 'w2' })), '#!/bin/sh\n', text({ 2: 'w2' })])
    assert.ok(!fs.existsSync(path.join(main, 'was.sh')))
  })

  it('gives CRLF where the repo asks for it', async () => {
    put(main, '.gitattributes', '*.bat text eol=crlf\n'); sh(main, 'add', '.'); sh(main, 'commit', '-qm', 'attributes'); sh(wt, 'merge', '-q', 'main')
    put(wt, 'new.bat', 'echo\n')
    const r = await back()
    assert.equal(r.ok, true, r.text)
    assert.equal(get('new.bat'), 'echo\r\n')
  })

  const failing = (then = () => {}) => mergeWorktrees(main, idle, async () => { const merged = fs.existsSync(path.join(main, 'new.sh')); if (merged) then(); return { ok: !merged, text: 'test failed' } }, wt)

  it('puts main back byte for byte when the checks fail', async () => {
    const mixed = crlf(text()).replace('\r\n', '\n')
    put(main, 'old.txt', mixed); put(wt, 'new.sh', 'n\n'); fs.rmSync(path.join(wt, 'gone.txt'))
    for (const f of ['run.sh', 'list.txt', 'old.txt']) put(wt, f, crlf(text({ 2: 'w2' })))
    const r = await failing()
    assert.match(r.text, /test failed, undone/)
    assert.deepEqual(['run.sh', 'list.txt', 'old.txt', 'gone.txt'].map(get), [text(), crlf(text()), mixed, crlf(text())])
    assert.ok(!fs.existsSync(path.join(main, 'new.sh')))
  })

  it('keeps what main changed while the checks ran, line ends too', async () => {
    put(wt, 'new.sh', 'n\n'); put(main, 'list.txt', crlf(text({ 5: 'same' }))); put(wt, 'list.txt', crlf(text({ 5: 'same' })))
    for (const f of ['run.sh', 'old.txt']) put(wt, f, crlf(text({ 2: 'w2' })))
    const r = await failing(() => { put(main, 'run.sh', text({ 2: 'w2', 9: 'mine' })); put(main, 'old.txt', text({ 2: 'w2' })); put(main, 'list.txt', text({ 5: 'same' })) })
    assert.match(r.text, /test failed, undone/)
    assert.deepEqual(['run.sh', 'old.txt', 'list.txt'].map(get), [text({ 9: 'mine' }), text(), text({ 5: 'same' })])
  })

  it('merges three-way when the two sides changed different lines', async () => {
    // Side by side, so a plain apply fails.
    for (const f of ['list.txt', 'run.sh']) put(wt, f, crlf(text({ 6: 'w6' })))
    put(main, 'list.txt', crlf(text({ 4: 'm4' }))); put(main, 'run.sh', text({ 4: 'm4' }))
    fs.rmSync(path.join(wt, 'gone.txt'))
    const r = await back()
    assert.equal(r.ok, true, r.text)
    assert.deepEqual([get('list.txt'), get('run.sh')], [crlf(text({ 4: 'm4', 6: 'w6' })), text({ 4: 'm4', 6: 'w6' })])
    assert.ok(!fs.existsSync(path.join(main, 'gone.txt')))
  })

  it('still clashes when both sides changed the same line, or main mixes line ends', async () => {
    for (const mine of [crlf(text({ 4: 'm4' })), crlf(text({ 5: 'm5' })).replace('\r\n', '\n')]) {
      put(wt, 'list.txt', crlf(text({ 4: 'w4' }))); put(main, 'list.txt', mine)
      const r = await back()
      assert.equal(r.ok, false)
      assert.match(r.text, /same lines in list\.txt/)
      assert.equal(get('list.txt'), mine)
    }
  })

  it('never doubles a CR when the work itself tells git to leave line ends alone', async () => {
    put(wt, '.gitattributes', '* -text\n'); put(wt, 'list.txt', crlf(text({ 2: 'w2' })))
    put(wt, 'run.sh', crlf(text({ 6: 'w6' }))); put(main, 'run.sh', text({ 4: 'm4' }))
    const r = await back()
    assert.equal(r.ok, false, r.text)
    assert.deepEqual([get('list.txt'), get('run.sh')], [crlf(text()), text({ 4: 'm4' })])
    assert.ok(fs.existsSync(wt))
  })

  it('takes a change of line ends that is the work itself', async () => {
    sh(main, 'config', 'core.autocrlf', 'false')
    for (const d of [main, wt]) sh(d, 'checkout', '--', '.')
    put(wt, 'list.txt', crlf(text()))
    const r = await back()
    assert.equal(r.ok, true, r.text)
    assert.equal(get('list.txt'), crlf(text()))
  })
})
