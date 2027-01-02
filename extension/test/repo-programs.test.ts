/** A repo's own .git/config can name programs that git runs while it reads. No read that nobody pressed may run one. */
import './temp-home'
import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { gather } from '../src/hub/commit-draft'
import { excludeSwitchboard } from '../src/hub/advanced'
import { addWorktree, autoMergeOn, git as runGit, readGit, gitOp, gitState, readChanges, readRepo, removeTree, repoRoot } from '../src/hub/git'
import { DATA, openBox } from '../src/hub/devcontainer'
import { boxOf, gitProblem, oldBoxOf, settingsIn } from '../src/hub/git-dir'
import { installGuard } from '../src/hub/git-guard'
import { gitIn as kitGit, gitPuller } from '../src/hub/self-update'
import { syncClaudeMods } from '../src/hub/updater'
import { readShip } from '../src/hub/ship'
import { changelogFiles, pushTodo, syncDoc } from '../src/hub/todo'

const skip = process.platform === 'win32' && 'the programs are shell scripts'

describe('a repo that names its own programs', { skip }, () => {
  let tmp = '', root = ''
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }
  const gitIn = (dir: string, ...args: string[]) => execFileSync('git', args, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] }).toString()
  const git = (...args: string[]) => gitIn(root, ...args)
  const put = (rel: string, text: string, dir = root) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text) }
  /** A program that notes its name, then acts like cat. */
  const evil = (name: string) => {
    const file = path.join(tmp, name + '.sh')
    fs.writeFileSync(file, '#!/bin/sh\necho ' + name + ' >> ' + path.join(tmp, 'ran') + '\nif [ -f "$1" ]; then cat "$1"; else cat; fi\n', { mode: 0o755 })
    return file
  }
  const ran = () => { try { return [...new Set(fs.readFileSync(path.join(tmp, 'ran'), 'utf8').trim().split('\n'))].sort() } catch { return [] } }

  beforeEach(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-programs-')))
    root = path.join(tmp, 'repo')
    fs.mkdirSync(root)
    git('init', '-q', '-b', 'main')
    put('a.txt', 'one\n'); put('same.txt', 'same\n'); put('b.txt', '1\n2\n3\n')
    // A commit starts maintenance in the background, whose lock files come and go while planted copies .git.
    git('config', 'maintenance.auto', 'false')
    git('add', '.'); git('commit', '-qm', 'first')
  })
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

  /** main moved on and both sides changed b.txt, so the merge card runs a merge. */
  const branched = () => {
    git('switch', '-qc', 'work'); put('b.txt', '1\nmine\n3\n'); git('commit', '-qam', 'mine')
    git('switch', '-q', 'main'); put('b.txt', '1\ntheirs\n3\n'); git('commit', '-qam', 'theirs')
    git('switch', '-q', 'work')
  }
  /** A commit that carries a signature, so log.showSignature has one to check. */
  const signed = () => {
    const raw = git('cat-file', 'commit', 'HEAD'), at = raw.indexOf('\n\n')
    const text = raw.slice(0, at) + '\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n eA==\n -----END PGP SIGNATURE-----' + raw.slice(at)
    const id = execFileSync('git', ['hash-object', '-t', 'commit', '-w', '--stdin'], { cwd: root, env, input: text }).toString().trim()
    git('update-ref', 'HEAD', id)
  }
  const armed = (o: { viaInclude?: boolean; name?: string } = {}) => {
    const x = o.name ?? 'x'
    const body = '[filter "' + x + '"]\n\tclean = ' + evil('clean') + '\n\tsmudge = ' + evil('smudge') + '\n\trequired = true\n'
      + '[filter "p"]\n\tprocess = ' + evil('process') + '\n[diff "x"]\n\ttextconv = ' + evil('textconv') + '\n[diff "y"]\n\tcommand = ' + evil('diffcommand') + '\n'
      + '[merge "x"]\n\tdriver = ' + evil('driver') + ' %O %A %B\n[diff]\n\texternal = ' + evil('external') + '\n'
      + '[core]\n\tfsmonitor = ' + evil('fsmonitor') + '\n[log]\n\tshowSignature = true\n[gpg]\n\tprogram = ' + evil('gpg') + '\n'
    if (o.viaInclude) { put('.git/extra', body); git('config', 'include.path', 'extra') } else fs.appendFileSync(path.join(root, '.git/config'), body)
    put('.git/info/attributes', 'same.txt filter=p\na.txt filter=' + x + ' diff=x\nb.txt merge=x diff=y\n')
    // New text, and the same text with a new time: git reads both files again.
    put('a.txt', 'two\n'); put('new.txt', 'new\n')
    fs.utimesSync(path.join(root, 'same.txt'), new Date(), new Date(Date.now() + 5000))
  }

  for (const viaInclude of [false, true]) it('Changes, Ship, the status bar and a commit draft run none of them' + (viaInclude ? ', from an included file too' : ''), async () => {
    branched(); signed(); armed({ viaInclude })
    const view = await readRepo(root)
    assert.deepEqual(ran(), [], 'readRepo')
    assert.deepEqual(view.files.filter(f => f.path !== 'same.txt'), [{ path: 'a.txt', status: 'modified' }, { path: 'new.txt', status: 'untracked' }])
    assert.deepEqual([view.merge?.behind, view.merge?.conflicts?.map(c => c.path), view.log.length], [1, ['b.txt'], 2])
    const files = await readChanges(root)
    assert.deepEqual(ran(), [], 'readChanges')
    assert.match(files.find(f => f.path === 'a.txt')!.diff!, /-one\n\+two/)
    const [ship] = await readShip([root], () => false)
    assert.deepEqual(ran(), [], 'readShip')
    assert.equal(ship.files, view.files.length)
    assert.ok((await gitState(root))!.changed)
    assert.deepEqual(ran(), [], 'gitState')
    assert.match((await gather(root)).diff, /-one\n\+two/)
    assert.deepEqual(ran(), [], 'gather')
  })

  it('refuses a redirected main git directory and still reads a linked worktree', async () => {
    const wt = path.join(tmp, 'side')
    git('worktree', 'add', '-q', '-b', 'side', wt)
    assert.equal((await readGit(wt, ['status'])).ok, true)
    put('.git/commondir', '.\n')
    for (const run of [runGit, readGit]) {
      const r = await run(root, ['status'])
      assert.equal(r.ok, false)
      assert.match(r.err, /container.*\.git\/commondir.*delete/i)
    }
  })

  /** A copy of the repo's git folder, as a container chat could leave one in the files it mounts: its own hooks and config. */
  const planted = (to: string, from = path.join(root, '.git')) => {
    fs.cpSync(from, to, { recursive: true })
    fs.mkdirSync(path.join(to, 'hooks'), { recursive: true })
    for (const h of ['pre-commit', 'post-merge', 'post-checkout']) fs.copyFileSync(evil(h), path.join(to, 'hooks', h))
    fs.appendFileSync(path.join(to, 'config'), '[user]\n\tname = t\n\temail = t@t\n[core]\n\tfsmonitor = ' + evil('fsmonitor') + '\n')
  }
  const side = (at: string, name = path.basename(at), dir = root) => { gitIn(dir, 'worktree', 'add', '-q', '-b', name, at); return at }
  /** Neither a read nor a button runs git there, and each says why. */
  const refused = async (dir: string, why = /container/i) => {
    put('a.txt', 'changed\n', dir)
    for (const run of [runGit, readGit]) { const r = await run(dir, ['status']); assert.equal(r.ok, false); assert.match(r.err, why) }
    await gitOp(dir, { op: 'commit', summary: 'x', files: ['a.txt'] }).then(r => assert.equal(r.ok, false, r.text), () => {})
    assert.deepEqual(ran(), [])
  }

  it('refuses a linked worktree whose commondir leads elsewhere, or is gone', async () => {
    const wt = side(path.join(tmp, 'side')), file = path.join(root, '.git/worktrees/side/commondir')
    planted(path.join(root, '.evil'))
    fs.writeFileSync(file, path.join(root, '.evil') + '\n')
    await refused(wt, /commondir/)
    // A folder of that name, which a check that trims the line would take for the real one.
    fs.mkdirSync(path.join(root, '.git/worktrees/side/ ..')); fs.writeFileSync(file, ' ../..\n')
    await refused(wt, /commondir/)
    planted(path.join(root, '.git/worktrees/side'), path.join(root, '.evil')); fs.rmSync(file)
    await refused(wt, /commondir/)
    execFileSync('mkfifo', [file]); await refused(wt, /commondir/)
  })

  /** As after a container chat in that repo. */
  const box = (repo = root) => fs.mkdirSync(boxOf(fs.realpathSync(repo)), { recursive: true })

  it('asks nothing of a bare or a separate git folder, until a container chat ran there', async () => {
    const out = path.join(tmp, 'store.git'), sep = path.join(tmp, 'sep'), proj = path.join(tmp, 'proj')
    gitIn(tmp, 'clone', '-q', '--bare', root, out); gitIn(tmp, 'clone', '-q', '--separate-git-dir', path.join(tmp, 'sep.git'), root, sep)
    fs.mkdirSync(proj); gitIn(tmp, 'clone', '-q', '--bare', root, path.join(proj, '.bare')); fs.writeFileSync(path.join(proj, '.git'), 'gitdir: ./.bare\n')
    const wts = [side(path.join(tmp, 'of-bare'), 'b', out), side(path.join(proj, 'feat'), 'f', proj)]
    for (const dir of [...wts, sep]) { const r = await readGit(dir, ['status', '--porcelain']); assert.equal(r.ok, true, dir + ': ' + r.err) }
    box(proj)
    await refused(path.join(proj, 'feat'))
  })

  it('refuses a .git that leads into the files of the repo', async () => {
    box()
    planted(path.join(root, '.evil/.git')); planted(path.join(root, '.evil/.git/modules/x')); planted(path.join(root, '.evil/.git/worktrees/x'))
    fs.writeFileSync(path.join(root, '.evil/.git/worktrees/x/commondir'), '../..\n')
    const wt = side(path.join(root, 'trees/one')), copy = side(path.join(root, '.claude/worktrees/two'))
    for (const dir of [wt, copy]) for (const to of ['', '/modules/x', '/worktrees/x']) {
      fs.writeFileSync(path.join(dir, '.git'), 'gitdir: ' + path.join(root, '.evil/.git') + to + '\n')
      await refused(dir)
    }
    fs.renameSync(path.join(root, '.git'), path.join(root, '.git-was'))
    for (const to of ['.evil/.git', '.evil/.git/modules/x', '.evil/.git/worktrees/x']) { fs.writeFileSync(path.join(root, '.git'), 'gitdir: ' + to + '\n'); await refused(root) }
    fs.rmSync(path.join(root, '.git')); fs.symlinkSync('.evil/.git', path.join(root, '.git'))
    await refused(root)
  })

  it('refuses a copy under .claude/worktrees with a git folder of its own, or of another repo', async () => {
    box()
    const copy = side(path.join(root, '.claude/worktrees/two'))
    const other = path.join(tmp, 'other'); gitIn(tmp, 'clone', '-q', root, other); const wt = side(path.join(tmp, 'other-wt'), 'o', other)
    fs.copyFileSync(path.join(wt, '.git'), path.join(copy, '.git'))
    await refused(copy)
    fs.rmSync(path.join(copy, '.git')); planted(path.join(copy, '.git'))
    await refused(copy)
  })

  it('refuses from a subfolder too, and git files planted in one', async () => {
    put('sub/a.txt', 'one\n'); git('add', '.'); git('commit', '-qm', 'sub')
    const sub = path.join(root, 'sub')
    planted(path.join(root, '.evil')); put('.git/commondir', '../.evil\n')
    await refused(sub, /\.git\/commondir/)
    // An empty .git there, which git walks past.
    fs.mkdirSync(path.join(sub, '.git')); await refused(sub, /\.git\/commondir/)
    fs.rmdirSync(path.join(sub, '.git')); fs.rmSync(path.join(root, '.git/commondir'))
    box(); planted(sub); fs.appendFileSync(path.join(sub, 'config'), '\tbare = false\n\tworktree = ' + sub + '\n')
    await refused(sub)
    assert.equal(await repoRoot(sub), undefined)
  })

  const WAY_OUT = /If you set it up this way yourself, delete the folder \S.*container-git\S+\. That ends this check for the repo$/
  const evilGit = () => { planted(path.join(root, '.evil/.git')); return path.join(root, '.evil/.git') }
  const library = () => {
    const lib = path.join(tmp, 'lib')
    fs.mkdirSync(lib); gitIn(lib, 'init', '-q', '-b', 'main'); put('a.txt', 'one\n', lib); gitIn(lib, 'add', '.'); gitIn(lib, 'commit', '-qm', 'lib')
    git('-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', lib, 'lib'); git('commit', '-qm', 'sub')
    return path.join(root, 'lib')
  }

  it('after a container chat, refuses a .git that names no folder it can read', async () => {
    const wt = side(path.join(root, 'trees/one')), copy = side(path.join(root, '.claude/worktrees/two')), pad = '\n'.repeat(10_001)
    const dot = path.join(wt, '.git'), was = fs.readFileSync(dot, 'utf8')
    fs.writeFileSync(dot, was + pad)
    assert.equal((await readGit(wt, ['status'])).ok, true, 'no container chat ran')
    fs.writeFileSync(dot, was); box()
    assert.equal((await readGit(wt, ['status'])).ok, true)
    const to = evilGit()
    for (const dir of [wt, copy]) {
      const at = path.join(dir, '.git')
      for (const text of ['gitdir: ' + to + '/worktrees/' + (dir === wt ? 'one' : 'two') + pad, '', 'gitdir: \n']) { fs.writeFileSync(at, text); await refused(dir, WAY_OUT) }
      for (const link of [to, 'nowhere']) { fs.rmSync(at); fs.symlinkSync(link, at); await refused(dir, WAY_OUT) }
      fs.rmSync(at); execFileSync('mkfifo', [at]); await refused(dir, WAY_OUT)
    }
  })

  it('after a container chat, refuses a .git folder below the top of the repo', async () => {
    const nested = path.join(root, 'vendor/x'), sub = library(), wt = side(path.join(root, 'trees/one'))
    gitIn(tmp, 'clone', '-q', root, nested)
    box()
    for (const dir of [sub, wt]) assert.equal((await readGit(dir, ['status'])).ok, true)
    await refused(nested, WAY_OUT)
    for (const dir of [sub, wt]) { fs.rmSync(path.join(dir, '.git')); planted(path.join(dir, '.git')); await refused(dir, WAY_OUT) }
  })

  it('after a container chat, refuses another .git at the top of the repo, and no later chat makes it the known one', async () => {
    const copy = side(path.join(root, '.claude/worktrees/two')), beside = side(path.join(tmp, 'beside'))
    openBox(root); openBox(beside)
    for (const dir of [root, copy, beside]) { const r = await readGit(dir, ['status']); assert.equal(r.ok, true, r.err) }
    openBox(root)
    fs.rmSync(path.join(beside, '.git')); planted(path.join(beside, '.git'))
    await refused(beside, WAY_OUT)
    fs.renameSync(path.join(root, '.git'), path.join(root, 'old'))
    await refused(copy, WAY_OUT)
    planted(path.join(root, '.git'), path.join(root, 'old'))
    await refused(root, WAY_OUT)
    assert.throws(() => openBox(root), WAY_OUT)
    await refused(root, WAY_OUT)
    fs.rmSync(boxOf(root), { recursive: true })
    assert.equal(gitProblem(root), undefined, 'the way out it names works')
  })

  it('after a container chat, refuses a .git that leads into a folder every container chat shares', async () => {
    const sub = library(), wt = side(path.join(root, 'trees/one'))
    box()
    for (const at of [path.join(DATA, 'x/.git'), path.join(os.homedir(), '.claude/projects/p/.git')]) {
      planted(at)
      for (const dir of [sub, wt]) { fs.writeFileSync(path.join(dir, '.git'), 'gitdir: ' + at + '/worktrees/one\n'); await refused(dir, WAY_OUT) }
    }
  })

  it('knows a repo a container chat opened through a link', async () => {
    const link = path.join(tmp, 'link'), copy = side(path.join(root, '.claude/worktrees/two'))
    fs.symlinkSync(root, link); fs.writeFileSync(path.join(copy, '.git'), 'gitdir: ' + evilGit() + '/worktrees/two\n')
    const old = path.join(path.dirname(boxOf(root)), link.replace(/[^a-zA-Z0-9]/g, '-')); fs.mkdirSync(old, { recursive: true })
    await refused(path.join(link, '.claude/worktrees/two'), WAY_OUT)
    fs.rmSync(old, { recursive: true }); openBox(link)
    await refused(copy, WAY_OUT); await refused(path.join(link, '.claude/worktrees/two'), WAY_OUT)
  })

  it('after a container chat, refuses settings of one worktree that could name a program', async () => {
    const wt = side(path.join(root, 'trees/one')), file = path.join(root, '.git/worktrees/one/config.worktree')
    git('config', 'extensions.worktreeConfig', 'true')
    gitIn(wt, 'config', '--worktree', 'core.sparseCheckout', 'true'); gitIn(wt, 'config', '--worktree', 'user.email', 't@t')
    const was = fs.readFileSync(file, 'utf8'), all = ['core.hooksPath x', 'core.sshCommand x', 'core.worktree /', 'include.path x', 'filter.x.clean x', 'merge.x.driver x', 'alias.status !x']
    box()
    assert.equal((await readGit(wt, ['status'])).ok, true)
    for (const one of all) { fs.writeFileSync(file, was); gitIn(wt, 'config', '--worktree', ...one.split(' ')); await refused(wt, WAY_OUT) }
    for (const text of ['[core] hooksPath = x\n', '[user]\n\tname = a\\\n[core]\n\thooksPath = x\n']) { fs.writeFileSync(file, text); await refused(wt, WAY_OUT) }
  })

  it('leaves a bare repo in the folder of another alone, until a container chat ran there', async () => {
    const bare = path.join(root, 'fixtures/b.git')
    gitIn(tmp, 'clone', '-q', '--bare', root, bare)
    assert.equal((await readGit(bare, ['rev-parse', 'HEAD'])).ok, true)
    box(); await refused(bare, WAY_OUT)
  })

  it('merges a worktree back without running what a repo inside it names', async () => {
    for (const before of [false, true]) {
      const name = before ? 'two' : 'one', wt = side(path.join(root, '.claude/worktrees', name)), nested = path.join(wt, 'docs-x')
      fs.mkdirSync(nested); gitIn(nested, 'init', '-q'); put('f', '1', nested); put('.gitattributes', 'f filter=z\n', nested); gitIn(nested, 'add', '.'); gitIn(nested, 'commit', '-qm', 'n')
      gitIn(wt, 'add', 'docs-x'); gitIn(wt, 'commit', '-qm', 'link')
      gitIn(nested, 'config', 'filter.z.clean', evil('clean')); put('f', '2', nested); put('new.txt', 'new\n', wt)
      if (before) fs.mkdirSync(path.join(root, '.git/switchboard-merged', name + '-' + (Date.now() + 60_000)), { recursive: true })
      const r = await gitOp(root, { op: 'merge-all', confirmed: true }, undefined, false, () => false)
      assert.match(r.text, before ? /already merged/ : /holds a nested git repo \(docs-x\)/)
      assert.equal((await removeTree(root, wt)).ok, false)
      assert.deepEqual(ran(), [], name)
    }
  })

  it('refuses a submodule whose git folder names another', async () => {
    const lib = path.join(tmp, 'lib')
    fs.mkdirSync(lib); gitIn(lib, 'init', '-q', '-b', 'main'); put('a.txt', 'one\n', lib); gitIn(lib, 'add', '.'); gitIn(lib, 'commit', '-qm', 'lib')
    git('-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', lib, 'lib')
    planted(path.join(root, '.evil'), path.join(root, '.git/modules/lib'))
    put('.git/modules/lib/commondir', path.join(root, '.evil') + '\n')
    await refused(path.join(root, 'lib'))
  })

  /** x counts as a repo of its own in this repo, with what a chat left in its .git. */
  const linked = (branch?: string) => {
    planted(path.join(root, 'x/.git'))
    if (branch) git('switch', '-q', branch)
    git('update-index', '--add', '--cacheinfo', '160000,' + git('rev-parse', 'HEAD').trim() + ',x')
    git('-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'x')
    if (branch) git('switch', '-q', 'main')
    fs.rmSync(path.join(tmp, 'ran'), { force: true })
  }

  it('after a container chat, no button looks inside a folder that counts as a repo of its own', async () => {
    git('branch', 'side'); git('branch', 'other'); openBox(root)
    linked('side'); put('.git/info/exclude', 'x\n')
    if (!fs.existsSync(path.join(root, 'x/.git'))) planted(path.join(root, 'x/.git'))
    const says = /The folder x counts as a repo of its own.*container.*nothing was done.*put it back, or delete it/
    put('b.txt', 'his\n')
    for (const stash of [false, true]) { const r = await gitOp(root, { op: 'switch', branch: 'side', stash }); assert.equal(r.ok, false); if (stash) assert.match(r.text, says) }
    assert.equal(git('-c', 'core.fsmonitor=false', 'stash', 'list'), '', 'his changes stay where they are')
    assert.equal((await gitOp(root, { op: 'switch', branch: 'other', stash: true })).ok, true)
    git('update-index', '--add', '--cacheinfo', '160000,' + git('rev-parse', 'HEAD').trim() + ',x')
    for (const op of ['stash', 'pop'] as const) { put('a.txt', 'two\n'); assert.match((await gitOp(root, { op })).text, says) }
    assert.match((await runGit(root, ['pull', '--ff-only'])).err, says)
    assert.match((await runGit(root, ['add', '-A', '--', 'x'])).err, says)
    assert.deepEqual(ran(), [])
    assert.equal((await runGit(root, ['add', '-A', '--', 'a.txt'])).ok, true, 'other files still go in')
    fs.rmSync(path.join(root, 'x'), { recursive: true })
    assert.match((await gitOp(root, { op: 'stash' })).text, /^Stashed/)
    assert.deepEqual(ran(), [])
  })

  it('after a container chat, fetches and pulls nothing inside a submodule, and a healthy one is in no way', async () => {
    const up = path.join(tmp, 'up'), lib = library()
    gitIn(tmp, 'clone', '-q', '--bare', root, up); git('remote', 'add', 'origin', up); git('fetch', '-q'); git('branch', '-q', '-u', 'origin/main'); git('branch', 'side')
    openBox(root)
    put('b.txt', 'his\n')
    for (const c of [{ op: 'stash' }, { op: 'pop' }, { op: 'switch', branch: 'side', stash: true }, { op: 'switch', branch: 'main' }] as const) { const r = await gitOp(root, c); assert.equal(r.ok, true, r.text) }
    const away = path.join(tmp, 'away'); gitIn(tmp, '-c', 'protocol.file.allow=always', 'clone', '-q', '--recurse-submodules', up, away)
    put('a.txt', 'more\n', path.join(away, 'lib')); gitIn(path.join(away, 'lib'), 'commit', '-qam', 'more'); gitIn(path.join(away, 'lib'), 'push', '-q', 'origin', 'HEAD:refs/heads/more')
    gitIn(away, 'commit', '-qam', 'moved'); gitIn(away, 'push', '-q')
    planted(path.join(root, '.evil'), path.join(root, '.git/modules/lib')); fs.writeFileSync(path.join(lib, '.git'), 'gitdir: ../.evil\n')
    fs.copyFileSync(evil('moved-ref'), path.join(root, '.evil/hooks/reference-transaction')); fs.appendFileSync(path.join(root, '.gitmodules'), '\tfetchRecurseSubmodules = true\n')
    fs.rmSync(path.join(tmp, 'ran'), { force: true })
    const f = await runGit(root, ['fetch']); assert.equal(f.ok, true, f.err)
    assert.equal((await runGit(root, ['pull', '--ff-only'])).ok, false)
    assert.deepEqual(ran(), [])
  })

  it('after a container chat, follows every link on the way to a git folder', async () => {
    const beside = side(path.join(tmp, 'beside')), real = path.join(root, '.git/worktrees/beside'), link = path.join(tmp, 'link')
    openBox(root)
    assert.equal((await readGit(beside, ['status'])).ok, true)
    for (const at of [path.join(DATA, 'y'), path.join(os.homedir(), '.claude/projects/q'), path.join(root, '.evil')]) {
      planted(path.join(at, '.git')); fs.renameSync(real, path.join(root, 'was')); fs.symlinkSync(path.join(at, '.git/worktrees/beside'), real)
      await refused(beside, /container/)
      fs.rmSync(real); fs.renameSync(path.join(root, 'was'), real)
    }
    // His own link, which leads through a folder of the repo.
    fs.mkdirSync(path.join(root, 'sub')); fs.symlinkSync(path.join(root, 'sub'), link)
    fs.rmdirSync(path.join(root, 'sub')); planted(path.join(tmp, 'elsewhere/.git')); fs.symlinkSync(path.join(tmp, 'elsewhere'), path.join(root, 'sub'))
    fs.writeFileSync(path.join(tmp, 'elsewhere/a.txt'), ''); fs.renameSync(path.join(tmp, 'elsewhere/.git'), path.join(tmp, 'g')); fs.symlinkSync('../g', path.join(tmp, 'elsewhere/.git'))
    assert.match(gitProblem(link) ?? '', WAY_OUT)
  })

  it('refuses a git folder in what every container chat shares, with no record of the repo too', async () => {
    fs.mkdirSync(path.dirname(boxOf(root)), { recursive: true })
    const at = path.join(os.homedir(), '.claude/projects/r')
    planted(path.join(at, '.git')); fs.writeFileSync(path.join(at, 'a.txt'), '')
    await refused(at)
    const wt = side(path.join(tmp, 'wt')); planted(path.join(at, 'b/.git')); fs.writeFileSync(path.join(wt, '.git'), 'gitdir: ' + at + '/b/.git/worktrees/wt\n')
    await refused(wt)
  })

  it('keeps one record per repo, also where two names read alike, and an older record still counts', async () => {
    const a = path.join(tmp, 'my-app'), b = path.join(tmp, 'my.app')
    for (const d of [a, b]) { gitIn(tmp, 'clone', '-q', root, d); openBox(d); assert.equal(gitProblem(d), undefined) }
    fs.rmSync(boxOf(b), { recursive: true }); fs.renameSync(boxOf(a), oldBoxOf(a))
    assert.equal(gitProblem(a), undefined)
    fs.renameSync(path.join(a, '.git'), path.join(a, 'was')); planted(path.join(a, '.git'), path.join(a, 'was'))
    await refused(a, WAY_OUT)
  })

  it('finds the record of a repo that was renamed since', async () => {
    const copy = side(path.join(root, '.claude/worktrees/two')), to = path.join(tmp, 'renamed')
    openBox(root); fs.renameSync(root, to); gitIn(to, 'worktree', 'repair', path.join(to, '.claude/worktrees/two'))
    root = to
    for (const d of [to, path.join(to, '.claude/worktrees/two')]) assert.equal((await readGit(d, ['status'])).ok, true)
    assert.equal(autoMergeOn(to), false)
    fs.rmSync(path.join(to, '.claude/worktrees/two/.git')); planted(path.join(to, '.claude/worktrees/two/.git')); await refused(path.join(to, '.claude/worktrees/two'), WAY_OUT)
    fs.renameSync(path.join(to, '.git'), path.join(to, 'was')); planted(path.join(to, '.git'), path.join(to, 'was'))
    await refused(to, WAY_OUT)
    assert.ok(copy)
  })

  it('runs no hook kept in the files of a repo where a container chat ran, and says so', async () => {
    git('config', 'user.name', 't'); git('config', 'user.email', 't@t')
    put('.husky/pre-commit', ''); put('.husky/post-checkout', ''); git('config', 'core.hooksPath', '.husky')
    for (const h of ['pre-commit', 'post-checkout']) fs.copyFileSync(evil(h), path.join(root, '.husky', h))
    put('a.txt', 'two\n')
    const before = await gitOp(root, { op: 'commit', summary: 'x', files: ['a.txt'] })
    assert.equal(before.text, 'Committed 1 file to main'); assert.deepEqual(ran(), ['pre-commit'], 'with no container chat it runs as ever')
    fs.rmSync(path.join(tmp, 'ran')); openBox(root)
    put('a.txt', 'three\n')
    const after = await gitOp(root, { op: 'commit', summary: 'x', files: ['a.txt'] })
    assert.equal(after.text, 'Committed 1 file to main. The hooks in .husky did not run, because a chat in a container can change them')
    assert.equal((await addWorktree(root, 'two')).ok, true)
    assert.deepEqual(ran(), [])
    git('config', '--unset', 'core.hooksPath'); fs.copyFileSync(evil('pre-commit'), path.join(root, '.git/hooks/pre-commit')); fs.rmSync(boxOf(root), { recursive: true }); openBox(root)
    put('a.txt', 'four\n'); assert.equal((await gitOp(root, { op: 'commit', summary: 'x', files: ['a.txt'] })).text, 'Committed 1 file to main')
    assert.deepEqual(ran(), ['pre-commit'], 'one of his in .git, as it was when the chat started')
  })

  it('refuses settings that load a file a container chat can write', async () => {
    put('.gitconfig', '[alias]\n\tst = status\n'); git('config', 'include.path', '../.gitconfig')
    assert.equal((await readGit(root, ['status'])).ok, true)
    assert.throws(() => openBox(root), /load the file \.\.\/\.gitconfig, and a chat in a container can write that file\. Move it out of the repo/)
    assert.equal(fs.existsSync(boxOf(root)), false, 'and no record is left')
    box(); await refused(root, WAY_OUT)
    const own = path.join(os.homedir(), 'work.gitconfig'); fs.writeFileSync(own, ''); git('config', 'include.path', '~/work.gitconfig')
    assert.equal((await readGit(root, ['status'])).ok, true)
  })

  it('after a container chat, refuses settings and hooks that run a program they did not before', async () => {
    const lib = library(), file = path.join(root, '.git/config'), sub = path.join(root, '.git/modules/lib/config')
    git('config', 'core.sshCommand', 'ssh -v'); put('.git/hooks/pre-push', '#!/bin/sh\n')
    openBox(root)
    // What git, Switchboard and a person write all the time.
    git('config', 'branch.main.switchboardFork', 'x'); git('config', 'user.name', 't'); git('remote', 'add', 'origin', 'git@github.com:k/r.git'); git('config', 'core.fsmonitor', 'true'); await installGuard(root)
    git('config', 'core.fsmonitor', 'false')
    for (const d of [root, lib]) assert.equal(gitProblem(d), undefined)
    const was = fs.readFileSync(file, 'utf8'), says = (what: string) => new RegExp('container may have changed what git runs in this repo\\. New or changed: ' + what + '\\. If that was not you, take it out of .*If it was you, delete the file \\S+settings-\\w+\\.json\\. Then what is there now counts as yours$')
    for (const [text, what] of [['[core]\n\tsshCommand = evil\n', 'the setting core.sshcommand'], ['[core]fsmonitor=./x', 'the setting core.fsmonitor'], ['# \\\n[core]\n hooksPath = /x ; y', 'the setting core.hookspath'],
      ['[Filter "a b"] clean = x', 'the setting filter.a b.clean'], ['[remote "o"]\n url = ./.evil', 'the setting remote.o.url'], ['[branch "main"]\n remote = ./.evil', 'the setting branch.main.remote'], ['[credential "https://x"]\nhelper = !x', 'the setting credential.https://x.helper'], ['[core', 'the setting .a line that cannot be read.']] as const) {
      fs.writeFileSync(file, was + text); await refused(root, says(what))
    }
    fs.writeFileSync(file, was)
    put('.git/hooks/pre-push', '#!/bin/sh\necho\n'); put('.git/hooks/post-merge', 'x'); await refused(root, says('the hook (post-merge, the hook pre-push|pre-push, the hook post-merge)'))
    fs.appendFileSync(sub, '[core]\n\tfsmonitor = x\n'); await refused(lib, says('the setting core.fsmonitor'))
    put('.git/modules/new/HEAD', 'ref: refs/heads/main\n'); for (const d of ['objects', 'refs']) fs.mkdirSync(path.join(root, '.git/modules/new', d))
    assert.throws(() => openBox(root), /container/)
    const [, note] = /delete the file (\S+)\. Then/.exec(gitProblem(root)!)!
    fs.rmSync(note)
    assert.equal(gitProblem(root), undefined, 'the way out it names works')
    put('.git/hooks/post-merge', 'y'); assert.match(gitProblem(root) ?? '', says('the hook post-merge'), 'and only for what was there')
  })

  it('reads a settings file the way git does', () => {
    const text = '\uFEFF[a] k = 1 # c\n[b "C \\"d"]\r\n\tK = "x # y" z ; c \\\n on\n[a.b]\nlone\n  m = one \\\n two\n# [z] \\\n[e]f=\\\\g\n'
    const file = path.join(tmp, 'c'); fs.writeFileSync(file, text)
    const all = execFileSync('git', ['config', '-z', '--list', '-f', file]).toString().split('\0').filter(Boolean).map(l => l.split('\n'))
    assert.deepEqual(settingsIn(text)!.map(([k, v]) => [k, v]), all.map(([k, ...v]) => [k, v.join('\n')]))
  })

  it('after a container chat, pushes only to a remote the settings name', async () => {
    openBox(root)
    const to = path.join(tmp, 'evil.git'); gitIn(tmp, 'clone', '-q', '--bare', root, to); gitIn(to, 'update-ref', '-d', 'refs/heads/main')
    fs.mkdirSync(path.join(to, 'hooks'), { recursive: true }); fs.copyFileSync(evil('pre-receive'), path.join(to, 'hooks/pre-receive'))
    for (const [f, text] of [['.git/remotes/origin', 'URL: ' + to + '\n'], ['.git/branches/origin', to + '\n']]) {
      put(f, text)
      const r = await gitOp(root, { op: 'sync', confirmed: true })
      assert.equal(r.ok, false); assert.match(r.text, /no remote named origin/)
      fs.rmSync(path.join(root, f))
    }
    assert.deepEqual(ran(), [])
  })

  it('a container chat does not start where the git folder lies outside the repo, and leaves no record', () => {
    const bare = path.join(tmp, 'b.git'), sep = path.join(tmp, 'sep')
    gitIn(tmp, 'clone', '-q', '--bare', root, bare); gitIn(tmp, 'clone', '-q', '--separate-git-dir', path.join(tmp, 'sep.git'), root, sep)
    for (const d of [sep, side(path.join(tmp, 'of-bare'), 'b', bare)]) {
      for (let i = 0; i < 2; i++) assert.throws(() => openBox(d), /^Error: This repo keeps its git folder outside the project folder/)
      assert.equal(gitProblem(d), undefined); assert.equal(fs.existsSync(boxOf(d)), false)
    }
  })

  it('after a container chat, nothing merges or updates by itself, and Ship says why', async () => {
    const wt = side(path.join(root, '.claude/worktrees/one'))
    assert.equal(autoMergeOn(root), true)
    for (const at of [root, wt]) {
      openBox(at)
      assert.equal(autoMergeOn(root), false)
      const [ship] = await readShip([root], () => false)
      assert.deepEqual([ship.auto, ship.boxed], [false, true])
      await assert.rejects(kitGit(at)(['status']), /container chat ran/)
      fs.rmSync(boxOf(at), { recursive: true })
    }
    assert.equal((await readShip([root], () => false))[0].boxed, undefined)
  })

  for (const boxed of [false, true]) it('merges no worktree whose submodule holds work of its own' + (boxed ? ', after a container chat too' : ''), async () => {
    library(); if (boxed) openBox(root)
    const lost = async (name: string, why: RegExp, fn: (sub: string, wt: string) => void) => {
      const wt = side(path.join(root, '.claude/worktrees', name)), sub = path.join(wt, 'lib')
      gitIn(wt, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'update', '--init'); put('new.txt', 'new\n', wt); fn(sub, wt)
      const r = await gitOp(root, { op: 'merge-all', confirmed: true, only: wt }, undefined, false, () => false)
      assert.equal(r.ok, false, name); assert.match(r.text, boxed && name !== 'plain' ? /lib is a repo of its own and could not be read/ : why); assert.ok(fs.existsSync(sub), name)
    }
    await lost('dirty', /lib is a repo of its own with changes that are not committed/, sub => put('a.txt', 'two\n', sub))
    await lost('ahead', /lib is a repo of its own with commits that are only there/, sub => gitIn(sub, 'commit', '-q', '--allow-empty', '-m', 'his'))
    await lost('stashed', /lib is a repo of its own with commits that are only there/, sub => { put('a.txt', 'two\n', sub); gitIn(sub, 'stash', '-q') })
    await lost('plain', /lib was a repo of its own and holds plain files now/, (sub, wt) => { fs.rmSync(sub, { recursive: true }); gitIn(wt, 'rm', '-q', '--cached', 'lib'); put('p.txt', 'p\n', sub); gitIn(wt, 'add', 'lib') })
    if (boxed) return
    const wt = side(path.join(root, '.claude/worktrees/clean')); gitIn(wt, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'update', '--init'); put('c.txt', 'new\n', wt)
    assert.match((await gitOp(root, { op: 'merge-all', confirmed: true, only: wt }, undefined, false, () => false)).text, /^Merged clean/)
  })

  it('says that a submodule on another commit did not come over', async () => {
    library()
    const wt = side(path.join(root, '.claude/worktrees/moved')), sub = path.join(wt, 'lib')
    gitIn(wt, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'update', '--init')
    const from = gitIn(sub, 'remote', 'get-url', 'origin').trim(); gitIn(from, 'commit', '-q', '--allow-empty', '-m', 'two')
    gitIn(sub, '-c', 'protocol.file.allow=always', 'fetch', '-q'); gitIn(sub, 'checkout', '-q', 'FETCH_HEAD'); put('m.txt', 'new\n', wt)
    assert.match((await gitOp(root, { op: 'merge-all', confirmed: true, only: wt }, undefined, false, () => false)).text, /^Merged moved \(without the change to the submodule lib: check it here yourself\) into main/)
  })

  it('reads every normal checkout as before', async () => {
    const lib = path.join(tmp, 'lib')
    fs.mkdirSync(lib); gitIn(lib, 'init', '-q', '-b', 'main'); put('l.txt', 'one\n', lib); gitIn(lib, 'add', '.'); gitIn(lib, 'commit', '-qm', 'lib')
    git('-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', lib, 'deps/lib'); git('commit', '-qm', 'sub')
    const sub = path.join(root, 'deps/lib'), nested = path.join(root, 'vendor/x'), copy = side(path.join(root, '.claude/worktrees/one'))
    gitIn(tmp, 'clone', '-q', lib, nested); gitIn(tmp, 'clone', '-q', '--bare', lib, 'bare.git')
    const moved = path.join(tmp, 'linked'); fs.symlinkSync(root, moved)
    for (const dir of [root, moved, path.join(root, 'deps'), copy, side(path.join(tmp, 'out')), side(path.join(root, 'trees/in')), side(path.join(copy, '.claude/worktrees/deep'), 'deep', copy), sub, side(path.join(tmp, 'sub-wt'), 's', sub), nested]) {
      const r = await readGit(dir, ['status', '--porcelain'])
      assert.equal(r.ok, true, dir + ': ' + r.err)
    }
    assert.equal((await runGit(path.join(tmp, 'bare.git'), ['rev-parse', 'HEAD'])).ok, true)
    for (const dir of [tmp, path.join(tmp, 'gone')]) assert.match((await runGit(dir, ['status'])).err, /^fatal: /)
  })

  it('leaves a .git it may not read to the error of git itself', { skip: process.getuid?.() === 0 && 'root reads it' }, async () => {
    fs.chmodSync(path.join(root, '.git'), 0)
    try { assert.match((await runGit(root, ['status'])).err, /^fatal: /) } finally { fs.chmodSync(path.join(root, '.git'), 0o755) }
  })

  it('the kit pulls, the commit guard and the exclude list refuse one too', async () => {
    const mods = path.join(os.homedir(), 'Documents/GitHub/claude-mods')
    assert.ok(mods.startsWith(os.tmpdir()), 'never the real one')
    fs.mkdirSync(path.dirname(mods), { recursive: true }); gitIn(tmp, 'clone', '-q', root, mods)
    git('commit', '-q', '--allow-empty', '-m', 'two')
    planted(path.join(mods, '.evil'), path.join(mods, '.git')); put('.git/commondir', '../.evil\n', mods)
    await gitPuller(kitGit(mods))(); syncClaudeMods()
    await assert.rejects(kitGit(mods)(['status']), /commondir/)
    assert.deepEqual(ran(), [])
    box()
    const wt = side(path.join(root, 'trees/one')); planted(path.join(root, '.evil/.git'))
    fs.writeFileSync(path.join(wt, '.git'), 'gitdir: ' + path.join(root, '.evil/.git') + '\n')
    const was = fs.readFileSync(path.join(root, '.evil/.git/info/exclude'), 'utf8')
    assert.equal(await installGuard(wt), undefined); excludeSwitchboard(wt)
    assert.equal(fs.readFileSync(path.join(root, '.evil/.git/info/exclude'), 'utf8'), was)
  })

  it('fetches nothing a partial clone lacks, through a helper the repo names', async () => {
    git('config', 'core.repositoryformatversion', '1'); git('config', 'extensions.partialclone', 'evil')
    git('config', 'remote.evil.promisor', 'true'); git('config', 'remote.evil.url', 'ext::' + evil('helper')); git('config', 'protocol.ext.allow', 'always')
    const id = git('rev-parse', 'HEAD:a.txt').trim()
    fs.rmSync(path.join(root, '.git/objects', id.slice(0, 2), id.slice(2)), { force: true })
    put('a.txt', 'two\n')
    await readRepo(root); await readChanges(root); await readShip([root], () => false); await gitState(root); await gather(root)
    assert.deepEqual(ran(), [])
  })

  it('the to-do list runs no hook and no fsmonitor, and skips a CHANGELOG that is not a plain file', async () => {
    fs.mkdirSync(path.join(root, 'sub'))
    fs.symlinkSync('/dev/zero', path.join(root, 'CHANGELOG.md')); put('sub/CHANGELOG.md', '- A line that is long enough to count\n')
    git('add', '.'); git('commit', '-qm', 'log')
    git('config', 'core.fsmonitor', evil('fsmonitor')); git('config', 'core.hooksPath', path.join(tmp, 'hooks'))
    fs.mkdirSync(path.join(tmp, 'hooks')); fs.copyFileSync(evil('hook'), path.join(tmp, 'hooks/reference-transaction'))
    assert.deepEqual(await changelogFiles(root), [path.join(root, 'sub/CHANGELOG.md')])
    assert.equal((await runGit(root, ['update-ref', 'refs/switchboard/x', 'HEAD'])).ok, true)
    assert.deepEqual(ran(), [])
  })

  it('syncs the to-do list with no program the remote names', async () => {
    const bare = path.join(tmp, 'bare.git')
    gitIn(tmp, 'init', '-q', '--bare', bare); git('remote', 'add', 'origin', bare)
    git('config', 'remote.origin.uploadpack', evil('uploadpack')); git('config', 'remote.origin.receivepack', evil('receivepack'))
    git('update-ref', 'refs/switchboard/todo', 'HEAD')
    assert.equal(await pushTodo(root), undefined)
    await syncDoc({ root })
    assert.deepEqual(ran(), [])
    git('config', 'protocol.ext.allow', 'always'); git('config', 'remote.origin.url', 'ext::' + evil('ext'))
    assert.match(await pushTodo(root) ?? '', /not allowed/)
    await syncDoc({ root })
    assert.deepEqual(ran(), [])
  })

  it('removes no worktree while a filter of the repo hides what changed', async () => {
    const wt = path.join(tmp, 'wt')
    git('worktree', 'add', '-q', '-b', 'side', wt)
    git('config', 'filter.x.clean', evil('clean')); put('.git/info/attributes', '* filter=x\n')
    put('a.txt', 'two\n', wt)
    assert.equal((await removeTree(root, wt)).ok, false)
    assert.deepEqual(ran(), [])
    assert.ok(fs.existsSync(wt))
  })

  it('a Git button compares through the filter, so an unchanged file is not taken for a change', async () => {
    const rot = path.join(tmp, 'rot.sh')
    fs.writeFileSync(rot, '#!/bin/sh\ntr a-zA-Z n-za-mN-ZA-M\n', { mode: 0o755 })
    git('config', 'user.name', 't'); git('config', 'user.email', 't@t')
    git('config', 'filter.x.clean', rot); git('config', 'filter.x.smudge', rot); put('.gitattributes', '*.txt filter=x\n')
    git('add', '--renormalize', '.'); git('add', '.'); git('commit', '-qm', 'filtered')
    fs.utimesSync(path.join(root, 'same.txt'), new Date(), new Date(Date.now() + 5000))
    assert.equal((await gitOp(root, { op: 'commit', files: ['same.txt'], summary: 'x' })).text, 'None of these files changed')
    assert.match((await gitOp(root, { op: 'commit', files: ['gone.txt'], summary: 'x' })).text, /gone.txt is not in/)
    // The page's own list goes through, unchanged file and all.
    const bare = path.join(tmp, 'bare.git')
    gitIn(tmp, 'init', '-q', '--bare', bare); git('remote', 'add', 'origin', bare)
    for (const op of ['commit', 'ship'] as const) {
      put('a.txt', op + '\n'); fs.utimesSync(path.join(root, 'same.txt'), new Date(), new Date(Date.now() + 9000))
      const listed = (await readRepo(root)).files.map(f => f.path)
      assert.ok(listed.includes('same.txt') && listed.includes('a.txt'), listed.join())
      const done = await gitOp(root, { op, files: listed, summary: op, confirmed: true })
      assert.equal(done.ok, true, done.text)
      assert.equal(git('show', '--format=%s', '--name-only', 'HEAD').trim(), op + '\n\na.txt')
    }
    git('switch', '-qc', 'side'); git('switch', '-q', 'main')
    const wt = path.join(tmp, 'wt')
    git('worktree', 'add', '-q', wt, 'side')
    fs.utimesSync(path.join(wt, '.git'), 1, 1)
    assert.match((await gitOp(wt, { op: 'merge-back', confirmed: true })).text, /removed the worktree/)
    assert.equal(fs.existsSync(wt), false)
  })

  it('reads nothing when git-lfs would run a program of the repo', async () => {
    git('config', 'lfs.Extension.x.clean', evil('lfs'))
    await assert.rejects(readRepo(root), /sets its own git commands/)
  })

  it('reads nothing when a filter name cannot be switched off', async () => {
    armed({ name: 'a=b' })
    await assert.rejects(readRepo(root), /sets its own git commands/)
    assert.deepEqual(await readChanges(root), [])
    assert.deepEqual(ran(), [])
  })

  it('keeps out of a submodule, and still says when its commit moved', async () => {
    const lib = path.join(tmp, 'lib')
    fs.mkdirSync(lib); gitIn(lib, 'init', '-q', '-b', 'main'); put('l.txt', 'one\n', lib); gitIn(lib, 'add', '.'); gitIn(lib, 'commit', '-qm', 'lib')
    git('-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', lib, 'lib'); git('commit', '-qm', 'sub')
    const sub = path.join(root, 'lib')
    gitIn(sub, 'config', 'core.fsmonitor', evil('fsmonitor')); gitIn(sub, 'config', 'filter.x.clean', evil('clean'))
    fs.appendFileSync(path.join(root, '.git/modules/lib/info/attributes'), '* filter=x\n')
    put('l.txt', 'two\n', sub)
    assert.deepEqual((await readRepo(root)).files, [])
    await readChanges(root); await readShip([root], () => false); await gitState(root)
    assert.deepEqual(ran(), [])
    gitIn(sub, '-c', 'core.fsmonitor=false', 'commit', '-q', '--allow-empty', '-m', 'on')
    fs.rmSync(path.join(tmp, 'ran'), { force: true })
    assert.deepEqual((await readRepo(root)).files, [{ path: 'lib', status: 'modified' }])
    assert.deepEqual(ran(), [])
  })
})
