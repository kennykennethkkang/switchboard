/** A repo's own .git/config can name programs that git runs while it reads. No read that nobody pressed may run one. */
import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { gather } from '../src/hub/commit-draft'
import { git as runGit, gitOp, gitState, readChanges, readRepo, removeTree } from '../src/hub/git'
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
