/** Worktrees that hold main's uncommitted files: copying them in, and merging back. */
import './temp-home'
import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { execFileSync } from 'child_process'
import { fixUpPrompt, mergeWorktrees } from '../src/hub/git'
import { excludeWorktrees } from '../src/hub/advanced'

const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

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

  it('runs no checks when main already holds every change', async () => {
    const wt = add('one')
    copyMain(wt)
    put(wt, 'c.txt', 'c\n'); put(main, 'c.txt', 'c\n')
    let ran = 0
    const r = await mergeWorktrees(main, () => false, async () => { ran++; return { ok: false, text: 'busy' } }, wt)
    assert.equal(ran, 0)
    assert.match(r.text, /^Merged one \(main already had it\)/)
    assert.ok(!fs.existsSync(wt))
    assert.equal(read(main, 'c.txt') + read(main, 'a.txt'), 'c\n' + lines({ 1: 'main' }))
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

  const removeAdded = () => {
    const wt = add('one')
    put(main, 'a.txt', lines({ 1: 'main\nadded', 2: 'new' }))
    copyMain(wt)
    put(wt, 'a.txt', lines({ 1: 'main' }))
    return wt
  }

  it('keeps a clash when a line added by main disappeared without confirmation', async () => {
    const wt = removeAdded()
    const r = await mergeWorktrees(main, () => false, pass, wt)
    assert.match(r.text, /both changed the same lines in a\.txt/)
    assert.equal(read(main, 'a.txt'), lines({ 1: 'main\nadded', 2: 'new' }))
  })

  it('merges confirmed removals and rewrites from the saved copies without copying again', async () => {
    const wt = removeAdded()
    put(wt, 'b.txt', 'rewritten\n')
    copyMain(wt, '--confirm', 'a.txt', 'b.txt')
    assert.equal(read(main, 'a.txt'), lines({ 1: 'main\nadded', 2: 'new' }))
    assert.equal(read(wt, 'a.txt'), lines({ 1: 'main' }))
    const r = await mergeWorktrees(main, () => false, pass, wt)
    assert.match(r.text, /^Merged one /)
    assert.equal(read(main, 'a.txt'), lines({ 1: 'main' }))
    assert.equal(read(main, 'b.txt'), 'rewritten\n')
  })

  it('still clashes when main edits the removed line after confirmation', async () => {
    const wt = removeAdded()
    copyMain(wt, '--confirm', 'a.txt')
    put(main, 'a.txt', lines({ 1: 'main\nchanged', 2: 'new' }))
    const r = await mergeWorktrees(main, () => false, pass, wt)
    assert.match(r.text, /both changed the same lines in a\.txt/)
    assert.doesNotMatch(fixUpPrompt(r.fix![0]), /--confirm/)
    assert.equal(read(main, 'a.txt'), lines({ 1: 'main\nchanged', 2: 'new' }))
  })

  it('offers confirmation only while every clash still matches the saved copy in main', async () => {
    const wt = removeAdded()
    put(wt, 'b.txt', 'rewritten\n')
    const prompt = async () => fixUpPrompt((await mergeWorktrees(main, () => false, pass, wt)).fix![0])
    const first = await prompt()
    assert.match(first, /copy-main\.mjs --confirm/)
    assert.match(first, /do not write to main/i)
    assert.doesNotMatch(first, /save it to both/)
    put(main, 'b.txt', 'changed since\n')
    assert.doesNotMatch(await prompt(), /--confirm/)
  })

  it('offers confirmation, with the file names, beside a binary file or a renamed one', async () => {
    const wt = removeAdded()
    fs.writeFileSync(path.join(wt, 'pic.bin'), Buffer.from([0, 1, 2, 255]))
    fs.renameSync(path.join(wt, 'gone.txt'), path.join(wt, 'moved.txt'))
    const text = fixUpPrompt((await mergeWorktrees(main, () => false, pass, wt)).fix![0])
    assert.match(text, /copy-main\.mjs --confirm a\.txt here/)
    copyMain(wt, '--confirm', 'a.txt')
    assert.match((await mergeWorktrees(main, () => false, pass, wt)).text, /^Merged one /)
    assert.equal(read(main, 'a.txt'), lines({ 1: 'main' }))
    assert.equal(read(main, 'moved.txt'), 'g\n')
  })

  it('offers no confirmation beside a renamed file when the clash is in a file that is no saved copy', async () => {
    put(main, 'ren.txt', lines({ 3: 'ren' })); sh(main, 'add', 'ren.txt'); sh(main, 'commit', '-qm', 'ren')
    const wt = add('one')
    copyMain(wt)
    put(wt, 'a.txt', lines({}).replace('l1\n', ''))
    fs.renameSync(path.join(wt, 'ren.txt'), path.join(wt, 'ren2.txt'))
    put(wt, 'gone.txt', 'worktree\n'); put(main, 'gone.txt', 'main later\n')
    const text = fixUpPrompt((await mergeWorktrees(main, () => false, pass, wt)).fix![0])
    assert.doesNotMatch(text, /--confirm/)
  })

  it('offers confirmation when git turns line ends into CRLF', async () => {
    sh(main, 'config', 'core.autocrlf', 'true')
    const wt = add('one'), crlf = (s: string) => s.replace(/\n/g, '\r\n')
    put(main, 'a.txt', crlf(lines({ 1: 'main\nadded', 2: 'new' })))
    copyMain(wt)
    put(wt, 'a.txt', crlf(lines({ 1: 'main' })))
    assert.match(fixUpPrompt((await mergeWorktrees(main, () => false, pass, wt)).fix![0]), /--confirm a\.txt here/)
  })

  it('requires named copies and does not confirm later worktree edits', async () => {
    const wt = removeAdded()
    assert.throws(() => copyMain(wt, '--confirm'))
    assert.throws(() => copyMain(wt, '--confirm', 'gone.txt'))
    copyMain(wt, '--confirm', 'a.txt')
    put(wt, 'a.txt', lines({ 1: 'main', 9: 'later' }))
    assert.match((await mergeWorktrees(main, () => false, pass, wt)).text, /both changed the same lines in a\.txt/)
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
