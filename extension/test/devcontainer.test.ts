import './temp-home'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { DATA, containerPrefix, defaultConfigFile, hasOwnConfig, openBox, CONTAINER_SETTINGS } from '../src/hub/devcontainer'
import { boxOf, gitProblem, oldBoxOf } from '../src/hub/git-dir'
import { newChatCommand } from '../src/hub/projects'
import { commandProblem } from '../src/hub/routes'

describe('devcontainer chats', () => {
  const O = '/h/box/devcontainer.json'
  const p = containerPrefix({ repo: '/r/app', cwd: '/r/app/.claude/worktrees/x', home: '/h', data: '/h/login', exists: () => true, override: O })

  const posix = { skip: process.platform === 'win32' && 'container chats run a POSIX sh command' }

  it('mounts the repo, the login folder and only this chat folder transcripts', posix, () => {
    assert.match(p, /--mount 'type=bind,source=\/r\/app,target=\/r\/app'/)
    assert.match(p, /--mount 'type=bind,source=\/h\/login,target=\/sb-claude'/)
    assert.match(p, /source=\/h\/\.claude\/projects\/-r-app--claude-worktrees-x,target=\/sb-claude\/projects\/-r-app--claude-worktrees-x'/)
    assert.doesNotMatch(p, /source=\/h\/\.claude\/projects,/)
  })

  it('gives the container copies of the git hooks and config, never the real ones', posix, () => {
    assert.match(p, /cp '\/r\/app\/\.git\/config' '\/h\/\.claude\/switchboard\/container-git\/-r-app-\w{12}\/config'/)
    assert.match(p, /source=\/h\/\.claude\/switchboard\/container-git\/-r-app-\w{12}\/hooks,target=\/r\/app\/\.git\/hooks'/)
    assert.match(p, /source=\/h\/\.claude\/switchboard\/container-git\/-r-app-\w{12}\/config,target=\/r\/app\/\.git\/config'/)
    assert.doesNotMatch(containerPrefix({ repo: '/r', cwd: '/r', home: '/h', exists: () => false, override: O }), /container-git/)
  })

  it('gives it a copy of the submodules too, made new on each start and never through a link left there', posix, () => {
    const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-box-'))), repo = path.join(home, "my repo's"), mod = path.join(repo, '.git/modules/lib')
    const start = () => containerPrefix({ repo, cwd: repo, home, data: path.join(home, 'login'), override: path.join(home, 'box/devcontainer.json') })
    fs.mkdirSync(path.join(repo, '.git'), { recursive: true }); fs.writeFileSync(path.join(repo, '.git/config'), '')
    // Mounted with none too, else a chat could make the folder itself.
    assert.match(start(), /target=[^ ]*my repo'\\''s\/\.git\/modules'/)
    assert.doesNotMatch(start(), /cp -R/)
    fs.mkdirSync(path.join(mod, 'objects'), { recursive: true }); fs.writeFileSync(path.join(mod, 'config'), 'mine'); fs.writeFileSync(path.join(mod, 'objects/one'), 'x', { mode: 0o444 })
    const cmd = start(), shadow = /source=([^,]*modules),target=/.exec(cmd)![1].replace(/'\\''/g, "'")
    assert.ok(cmd.includes(',target=' + path.join(repo, '.git/modules').replace(/'/g, "'\\''")))
    const copy = () => execFileSync('sh', ['-c', cmd.split(' && npx ')[0]])
    copy(); copy()
    assert.equal(fs.readFileSync(path.join(shadow, 'lib/config'), 'utf8'), 'mine')
    const out = path.join(home, 'out'); fs.mkdirSync(out)
    fs.rmSync(path.join(shadow, 'lib'), { recursive: true }); fs.symlinkSync(out, path.join(shadow, 'lib')); fs.writeFileSync(path.join(shadow, 'left'), 'x')
    copy()
    assert.deepEqual([fs.readdirSync(out), fs.readdirSync(shadow)], [[], ['lib']])
    assert.equal(fs.readFileSync(path.join(shadow, 'lib/config'), 'utf8'), 'mine')
  })

  it('covers the settings of one worktree like the config, with none there too', posix, () => {
    const work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-box-'))), repo = path.join(work, 'repo'), real = path.join(repo, '.git/config.worktree')
    fs.mkdirSync(path.join(repo, '.git'), { recursive: true }); fs.writeFileSync(path.join(repo, '.git/config'), '')
    const copy = path.join(boxOf(repo), 'config.worktree')
    const start = () => { const cmd = containerPrefix({ repo, cwd: repo, override: O }); assert.ok(cmd.includes('source=' + copy + ',target=' + real)); execFileSync('sh', ['-c', cmd.split(' && npx ')[0]]); return fs.readFileSync(copy, 'utf8') }
    assert.equal(start(), '')
    fs.writeFileSync(real, 'mine'); assert.equal(start(), 'mine')
    fs.writeFileSync(copy, 'from a chat'); fs.rmSync(real); assert.equal(start(), '')
  })

  const withSub = () => {
    const work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-box-'))), lib = path.join(work, 'lib'), repo = path.join(work, 'repo')
    const git = (cwd: string, args: string[], env = {}) => execFileSync('git', ['-c', 'protocol.file.allow=always', '-c', 'maintenance.auto=false', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } }).trim()
    for (const d of [lib, repo]) { fs.mkdirSync(d); git(d, ['init', '-q']); git(d, ['commit', '-q', '--allow-empty', '-m', 'one']) }
    git(repo, ['submodule', '--quiet', 'add', lib, 'lib'])
    const start = () => { const kept = openBox(repo); execFileSync('sh', ['-c', containerPrefix({ repo, cwd: repo, override: O }).split(' && npx ')[0]]); return kept }
    assert.deepEqual([start(), start()], [undefined, undefined])
    const modules = path.join(boxOf(repo), 'modules'), box = { GIT_DIR: path.join(modules, 'lib'), GIT_WORK_TREE: path.join(repo, 'lib') }
    return { work, repo, git, start, modules, box }
  }

  it('a cleanup on the Mac is no new commit, a closed folder stops no chat, and an older record gives its commits too', posix, () => {
    const { repo, git, start, modules, box } = withSub(), closed = path.join(modules, 'lib/closed')
    git(path.join(repo, 'lib'), ['gc', '-q', '--prune=now'])
    fs.mkdirSync(closed, { mode: 0 })
    assert.equal(start(), undefined)
    git(path.join(repo, 'lib'), ['commit', '-q', '--allow-empty', '-m', 'packed']); git(path.join(repo, 'lib'), ['gc', '-q'])
    assert.equal(start(), undefined)
    git(repo, ['commit', '-q', '--allow-empty', '-m', 'in the container'], box); git(repo, ['gc', '-q'], box)
    fs.mkdirSync(closed, { mode: 0 }); fs.renameSync(boxOf(repo), oldBoxOf(repo))
    const kept = start()!
    assert.ok(kept.startsWith(path.join(oldBoxOf(repo), 'kept') + path.sep), kept)
    assert.equal(start(), undefined)
  })

  it('keeps a commit a container chat made in a submodule, once, where git can fetch it', posix, () => {
    const { work, repo, git, start, modules, box } = withSub(), ino = fs.statSync(modules).ino
    git(repo, ['commit', '-q', '--allow-empty', '-m', 'in the container'], box)
    const id = git(repo, ['rev-parse', 'HEAD'], box), out = path.join(work, 'out'); fs.mkdirSync(out); fs.symlinkSync(out, path.join(modules, 'link'))
    const kept = start()!
    assert.ok(kept.startsWith(path.join(boxOf(repo), 'kept') + path.sep), kept)
    git(path.join(repo, 'lib'), ['fetch', '-q', path.join(kept, 'lib'), 'HEAD'])
    assert.equal(git(path.join(repo, 'lib'), ['cat-file', '-t', id]), 'commit')
    assert.equal(fs.statSync(modules).ino, ino, 'a running container has the folder mounted')
    assert.deepEqual([fs.readdirSync(modules), fs.readdirSync(out), start()], [['lib'], [], undefined])
    fs.renameSync(path.join(repo, '.git'), path.join(repo, 'old'))
    assert.match(gitProblem(repo) ?? '', /take what you need out of its kept folder, then delete the folder \S+\. That ends this check/)
  })

  it('refuses the home folder, its parents and paths with a comma, and keeps spaces exact', () => {
    assert.throws(() => containerPrefix({ repo: '/h', cwd: '/h', home: '/h', override: O }), /home folder/)
    assert.throws(() => containerPrefix({ repo: '/', cwd: '/', home: '/h', override: O }), /home folder/)
    if (process.platform === 'darwin') assert.throws(() => containerPrefix({ repo: '/Users/K', cwd: '/Users/K', home: '/users/k', override: O }), /home folder/)
    assert.throws(() => containerPrefix({ repo: '/h/a,b', cwd: '/h/a,b', home: '/h', override: O }), /comma/)
    assert.match(containerPrefix({ repo: "/h/a  b'c", cwd: "/h/a  b'c", home: '/h', exists: () => false, override: O }), /sh '\/h\/a  b'\\''c' $/)
  })

  it('keys the container by chat folder and runs claude at the same path', () => {
    assert.match(p, /--id-label 'switchboard\.dir=\/r\/app\/\.claude\/worktrees\/x'/)
    assert.match(p, /--remote-env CLAUDE_CONFIG_DIR=\/sb-claude/)
    assert.ok(p.endsWith("sh '/r/app/.claude/worktrees/x' "))
  })

  it("always runs on Switchboard's own config, never the repo's devcontainer.json", () => {
    assert.match(p, / up --no-lockfile --workspace-folder '\/r\/app' --id-label '[^']*' --override-config '\/h\/box\/devcontainer\.json' /)
    assert.match(p, / exec --workspace-folder '\/r\/app' --id-label '[^']*' --override-config '\/h\/box\/devcontainer\.json' /)
  })

  it('runs npx from its own folder, so a CLI or .npmrc in the repo is never used', posix, () => {
    assert.equal(p.match(/npx --prefix '\/h\/box' -y @devcontainers\/cli@0 (up|exec) /g)?.length, 2)
    assert.doesNotMatch(p.replace(/npx --prefix '\/h\/box' /g, ''), /npx/)
  })

  it('keeps npx and the override outside every writable mount', posix, () => {
    const override = defaultConfigFile(), host = path.dirname(override)
    const cmd = containerPrefix({ repo: '/r', cwd: '/r', override })
    assert.notEqual(host, DATA)
    assert.equal(cmd.split("npx --prefix '" + host + "'").length, 3)
    assert.ok(cmd.includes("source=" + DATA + ",target=/sb-claude"))
    assert.ok(!cmd.includes('source=' + host + ','))
    assert.throws(() => containerPrefix({ repo: path.dirname(host), cwd: '/r', override }), /mount/)
  })

  it('does not overwrite the target of a linked override', posix, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-override-'))
    try {
      const other = path.join(dir, 'other')
      fs.writeFileSync(other, 'keep')
      fs.symlinkSync(other, path.join(dir, 'devcontainer.json'))
      assert.throws(() => defaultConfigFile(dir))
      assert.equal(fs.readFileSync(other, 'utf8'), 'keep')
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })

  it('writes no lockfile into the repo and lets git run on the mounted repo', () => {
    assert.match(p, /--remote-env GIT_CONFIG_COUNT=1 --remote-env GIT_CONFIG_KEY_0=safe\.directory --remote-env 'GIT_CONFIG_VALUE_0=\*'/)
  })

  it('puts the prefix in front of claude, after a branch switch', () => {
    const c = newChatCommand({ text: 'hi', branch: 'b', prefix: 'X ', settings: CONTAINER_SETTINGS }, 'posix')
    assert.match(c, /^git switch -c 'b' && X claude --settings /)
    assert.equal(newChatCommand({ text: 'hi' }, 'posix'), "claude 'hi'")
  })

  it('accepts container on hub-new-chat', () => {
    assert.equal(commandProblem({ type: 'hub-new-chat', path: '/x', remote: false, container: true }), undefined)
    assert.match(commandProblem({ type: 'hub-new-chat', path: '/x', remote: false, container: 'y' }) ?? '', /container/)
  })

  it('finds a repo config and writes the default one outside the repo', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-dc-'))
    try {
      assert.equal(hasOwnConfig(d), false)
      fs.mkdirSync(path.join(d, '.devcontainer'))
      fs.writeFileSync(path.join(d, '.devcontainer', 'devcontainer.json'), '{}')
      assert.equal(hasOwnConfig(d), true)
      const f = defaultConfigFile(path.join(d, 'box'))
      assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).remoteUser, 'node')
    } finally { fs.rmSync(d, { recursive: true, force: true }) }
  })
})
