import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { execFileSync } from 'child_process'
import { codeGet, codeList, codeRead, codeRoot, codeSearch, isSecretFile } from '../src/hub/code-files'
import { HubService } from '../src/hub/hub-service'
import { commandProblem, handleHub, type HubReply } from '../src/hub/routes'

let tmp = '', root = ''
const put = (rel: string, text: string | Buffer, dir = root) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  fs.writeFileSync(path.join(dir, rel), text)
}
const git = (...args: string[]) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args])
const repo = () => {
  git('init', '-q', '-b', 'main')
  put('.gitignore', 'ignored.txt\n')
  put('src/a.ts', 'const needle = 1\nNeedles here\n')
  put('gone.txt', 'x\n')
  put('.env', 'needle=secret\n')
  git('add', '-A')
  git('commit', '-qm', 'one')
  fs.rmSync(path.join(root, 'gone.txt'))
  put('src/a.ts', 'const needle = 1\nNeedles here\nmore\n')
  put('new file.md', 'é needle\n')
  put('ignored.txt', 'needle\n')
}

beforeEach(() => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'code-')))
  root = path.join(tmp, 'p')
  fs.mkdirSync(root)
})
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

describe('isSecretFile', () => {
  it('names secret files and spares examples', () => {
    for (const p of ['.env', 'a/.env.local', '.ENV', 'x.pem', 'x.key', 'c.p12', 'c.pfx', 'r.keystore', 'id_rsa', 'k/id_ed25519', '.npmrc', '.netrc', '.pypirc', '.git-credentials', 'credentials.json', 'my-service-account.json', '.ssh/config', 'a/.aws/credentials', '.git/config',
      'AuthKey_1.p8', 'client_secret_12.apps.googleusercontent.com.json', 'client_secret.json', 'application_default_credentials.json', '.env-prod', '.env_prod', '.cargo/credentials', '.cargo/credentials.toml',
      '.config/gcloud/access_tokens.db', '_netrc', '.s3cfg', '.boto', '.terraformrc', 'id_rsa.bak', 'server.key.old', '.npmrc~', 'prod.tfvars.json'])
      assert.equal(isSecretFile(p), true, p)
    for (const p of ['.env.example', '.env.sample', '.env.template', 'id_rsa.pub', 'env.ts', 'src/keys.ts', 'package.json', '.gitignore', '.github/ci.yml', '.env-example', 'src/credentials.ts', 'docs/client_secret.md', '.config/app.json', 'id_rsa_notes.md'])
      assert.equal(isSecretFile(p), false, p)
  })
})

describe('codeList', () => {
  it('lists a repo with changes, branch and secret flags', async () => {
    repo()
    const l = await codeList(root)
    assert.deepEqual(l.files, [{ path: '.env', secret: true }, { path: '.gitignore' }, { path: 'new file.md' }, { path: 'src/a.ts' }])
    assert.equal(l.branch, 'main')
    assert.equal(l.cut, false)
    assert.deepEqual(l.changes.map(c => [c.path, c.status]).sort(), [['gone.txt', 'deleted'], ['new file.md', 'untracked'], ['src/a.ts', 'modified']])
  })
  it('keeps paths relative to a subfolder root', async () => {
    repo()
    const l = await codeList(path.join(root, 'src'))
    assert.deepEqual(l.files, [{ path: 'a.ts' }])
    assert.deepEqual(l.changes.map(c => c.path), ['a.ts'])
  })
  it('walks a folder that is not a repo, and cuts', async () => {
    put('a.txt', ''); put('d/b.txt', ''); put('node_modules/x.js', ''); put('.hidden/y', '')
    assert.deepEqual(await codeList(root), { files: [{ path: 'a.txt' }, { path: 'd/b.txt' }], changes: [], cut: false })
    const l = await codeList(root, 1)
    assert.equal(l.files.length, 1)
    assert.equal(l.cut, true)
  })
})

describe('codeRead', () => {
  it('reads a text file', async () => {
    put('d/a.txt', 'one\ntwo\n')
    const f = await codeRead(root, 'd/a.txt')
    assert.equal(f.text, 'one\ntwo\n')
    assert.equal(f.lines, 2)
    assert.equal(f.size, 8)
    assert.ok(f.mtime)
    assert.equal(f.diff, undefined)
  })
  it('brings the lines changed since HEAD, by exact name', async () => {
    repo()
    put('sub/[a].ts', 'one\n'); put('sub/a.ts', 'one\n')
    git('add', '-A'); git('commit', '-qm', 'two')
    git('config', 'diff.suppressBlankEmpty', 'true')
    put('sub/a.ts', 'two\n')
    assert.equal((await codeRead(root, 'sub/[a].ts')).diff, '')
    assert.equal((await codeRead(path.join(root, 'sub'), 'a.ts')).diff, '@@ -1 +1 @@\n-one\n+two\n')
    put('sub/a.ts', '\none\n')
    git('add', '-A'); git('commit', '-qm', 'three')
    put('sub/a.ts', '\ntwo\n')
    assert.match((await codeRead(root, 'sub/a.ts')).diff!, /\n \n-one\n\+two\n$/)
  })
  it('says nothing about changes git cannot compare', async () => {
    git('init', '-q', '-b', 'main')
    put('a.ts', 'one\n'); git('add', '-A')
    assert.deepEqual([(await codeRead(root, 'a.ts')).text, (await codeRead(root, 'a.ts')).diff], ['one\n', undefined])
    git('commit', '-qm', 'one')
    put('.git/info/attributes', '*.ts -diff\n')
    put('a.ts', 'two\n')
    assert.equal((await codeRead(root, 'a.ts')).diff, undefined)
  })
  it('refuses with a note', async () => {
    put('big', 'a'.repeat((1 << 20) + 1)); put('bin', Buffer.from([1, 0, 2])); put('.env', 'S=1'); put('d/x', '')
    put('out.txt', 'outside', tmp)
    fs.symlinkSync(path.join(tmp, 'out.txt'), path.join(root, 'link'))
    fs.symlinkSync(path.join(root, '.env'), path.join(root, 'innocent'))
    for (const rel of ['big', 'bin', '.env', 'innocent', 'd', 'nope', 'link', '../out.txt', 'd/../../out.txt', path.join(tmp, 'out.txt'), '']) {
      const f = await codeRead(root, rel)
      assert.equal(f.text, undefined, rel)
      assert.ok(f.note, rel)
    }
  })
})

describe('codeSearch', () => {
  const at = (r: Awaited<ReturnType<typeof codeSearch>>) => r.hits.map(h => `${h.path}:${h.line}:${h.col}`)
  it('searches tracked and new files, not ignored or secret ones', async () => {
    repo()
    assert.deepEqual(at(await codeSearch(root, 'needle')).sort(), ['new file.md:1:3', 'src/a.ts:1:7', 'src/a.ts:2:1'])
    assert.deepEqual(at(await codeSearch(root, 'needle', { caseSensitive: true, word: true })).sort(), ['new file.md:1:3', 'src/a.ts:1:7'])
    assert.deepEqual(at(await codeSearch(root, 'Need.es', { regex: true, caseSensitive: true })), ['src/a.ts:2:1'])
    assert.deepEqual(at(await codeSearch(root, 'Need.es')), [])
    assert.deepEqual(await codeSearch(root, '--open-files-in-pager=id'), { hits: [], cut: false })
    assert.ok((await codeSearch(root, '(', { regex: true })).problem)
    git('config', 'submodule.recurse', 'true')
    assert.equal((await codeSearch(root, 'needle')).hits.length, 3)
  })
  it('works outside a repo', async () => {
    put('a.txt', 'needle\n'); put('node_modules/x.js', 'needle'); put('.env', 'needle'); put('out', 'needle', tmp)
    fs.symlinkSync(path.join(tmp, 'out'), path.join(root, 'link'))
    assert.deepEqual(at(await codeSearch(root, 'needle')), ['a.txt:1:1'])
    assert.ok((await codeSearch(root, '(', { regex: true })).problem)
  })
  it('cuts long lines around the match and caps hits', async () => {
    put('long', 'a'.repeat(1000) + 'needle' + 'b'.repeat(1000) + '\n')
    const [h] = (await codeSearch(root, 'needle')).hits
    assert.equal(h.text.length, 300)
    assert.equal(h.text.slice(h.col - 1 - h.from, h.col - 1 - h.from + 6), 'needle')
    for (let i = 0; i < 11; i++) put(`m${i}`, 'hit\n'.repeat(60))
    const r = await codeSearch(root, 'hit')
    assert.equal(r.hits.length, 500)
    assert.equal(r.cut, true)
    assert.equal(r.hits.filter(x => x.path === 'm0').length, 50)
  })
})

describe('security review', () => {
  const secrets = ['.credentials.json', '.claude/.credentials.json', '.codex/auth.json', 'panel.secret', 'lan.secret', 'prod.env', '.envrc', '.dev.vars', '.dev.vars.local', '.pgpass', '.htpasswd', 'terraform.tfstate', 'terraform.tfstate.backup', 'prod.tfvars', '.docker/config.json', '.kube/config', '.config/gh/hosts.yml', 'secrets.yaml', 'secrets.yml', 'secrets.json', 'secrets.toml', 'kubeconfig', 'a.ovpn', 'a.ppk', 'a.jks', 'wallet.dat', 'my.wallet', '.gnupg/x', '.azure/x', '.gcloud/x']
  it('hides more secret files from read and search', async () => {
    for (const p of secrets) assert.equal(isSecretFile(p), true, p)
    for (const p of ['example.env', 'prod.env.example', 'hosts.yml', 'src/auth.ts', 'src/secrets.ts', 'wallet.tsx']) assert.equal(isSecretFile(p), false, p)
    for (const p of secrets) put(p, 'needle\n')
    for (const p of secrets) assert.equal((await codeRead(root, p)).text, undefined, p)
    assert.deepEqual((await codeSearch(root, 'needle')).hits, [])
  })
  it('hides files whose name says credentials, secret, token or password', async () => {
    const more = ['credentials.local.json', 'credentials-prod.yml', 'secrets.local.json', 'app_secrets.yaml', 'secret.json', 'token.json', 'access_token.json', 'token.txt', '.secrets', '.vault-token', 'passwords.txt', 'prod.env.local', '.mcp.json', '.claude/settings.local.json', 'keys.json', 'x/api-keys.json', 'api_key.txt', 'gcp-key.json', 'private-key.json', 'token.json.bak', 'env.production', '.vault_pass', 'secrets/prod.json', 'app/.secrets/api.txt', 'age/keys.txt', 'openai-keys.json', 'key.json', 'keys.yaml', 'apikey.txt', 'vault-password.txt', 'password.yml', '.github/token.txt', '.github/.mcp.json']
    const fine = ['tokens.json', 'design-tokens.json', 'token-prices.json', 'tokenizer.json', 'secrets.example.json', 'credentials.sample.yml', 'src/secret.ts', 'src/token.py', 'docs/password.md', 'secretary.json', '.claude/settings.json', 'keyboard.json', 'monkeys.json', 'src/tokens', 'locales/en/password.json', 'i18n/keys.json', 'translation-keys.json', 'public-keys.json', 'credentials.schema.json', '.github/workflows/secret-scan.yml', 'src/secrets/index.ts', 'env.ts']
    for (const p of more) assert.equal(isSecretFile(p), true, p)
    for (const p of fine) assert.equal(isSecretFile(p), false, p)
    for (const p of more) put(p, 'needle\n')
    for (const p of more) assert.equal((await codeRead(root, p)).text, undefined, p)
    assert.deepEqual((await codeSearch(root, 'needle')).hits, [])
    // A folder called a sample spares nothing in it.
    assert.equal(isSecretFile('/x/my.example-app/token.json'), true)
  })
  it('a secrets folder above the project hides nothing in it', async () => {
    root = path.join(tmp, 'secrets', 'app')
    put('package.json', '{"needle":1}\n'); put('secrets/prod.json', 'needle\n'); put('locales/en/password.json', 'needle\n')
    fs.symlinkSync('secrets/prod.json', path.join(root, 'link.json'))
    assert.equal((await codeRead(root, 'package.json')).text, '{"needle":1}\n')
    for (const p of ['secrets/prod.json', 'link.json']) assert.equal((await codeRead(root, p)).text, undefined, p)
    assert.deepEqual((await codeSearch(root, 'needle')).hits.map(h => h.path).sort(), ['locales/en/password.json', 'package.json'])
  })
  it('refuses a root inside a dot folder, except a Claude worktree', async () => {
    const dirs = ['.claude', '.codex/x', 'p/.claude/worktrees', 'p/.claude/worktrees/w/.cache', 'p/.claude/worktrees/w/src', '.claude/worktrees/.x'].map(d => path.join(tmp, d))
    for (const d of dirs) fs.mkdirSync(d, { recursive: true })
    const s = { projects: [], chats: dirs.map(cwd => ({ cwd })), archive: [] } as never
    const got = await Promise.all(dirs.map(async d => !!await codeRoot(s, d)))
    assert.deepEqual(got, [false, false, false, false, true, false])
  })
  const marker = () => path.join(tmp, 'ran')
  const hook = () => {
    put('hook.sh', `#!/bin/sh\ntouch '${marker()}'\ncat\n`, tmp)
    fs.chmodSync(path.join(tmp, 'hook.sh'), 0o755)
    return path.join(tmp, 'hook.sh')
  }
  it('does not run the repo fsmonitor', async () => {
    repo()
    git('config', 'core.fsmonitor', hook())
    await codeList(root)
    await codeSearch(root, 'needle')
    assert.equal(fs.existsSync(marker()), false)
  })
  it('skips status rather than run a repo filter, included files too', async () => {
    for (const viaInclude of [false, true]) {
      fs.rmSync(root, { recursive: true }); fs.mkdirSync(root); repo()
      put('.git/info/attributes', '* filter=x\n')
      if (viaInclude) { put('.git/extra', `[filter "x"]\n\tclean = ${JSON.stringify(hook())}\n`); git('config', 'include.path', 'extra') }
      else git('config', 'filter.x.clean', hook())
      const l = await codeList(root)
      assert.equal(fs.existsSync(marker()), false)
      assert.deepEqual([l.changes, l.noStatus, l.branch], [[], 'this repo sets its own git commands', 'main'])
      assert.ok(l.files.length)
    }
  })
  it('reads a changed file without its filter, textconv or outside diff', async () => {
    repo()
    git('config', 'core.fsmonitor', hook())
    git('config', 'diff.external', hook())
    git('config', 'diff.x.textconv', hook())
    git('config', 'diff.y.command', hook())
    put('.git/info/attributes', '*.ts diff=x\n*.md diff=y\n')
    assert.match((await codeRead(root, 'src/a.ts')).diff!, /^@@ .*\n const needle = 1\n Needles here\n\+more\n$/)
    git('config', 'filter.x.clean', hook())
    put('.git/info/attributes', '* filter=x\n')
    const f = await codeRead(root, 'src/a.ts')
    assert.deepEqual([f.text, f.diff], ['const needle = 1\nNeedles here\nmore\n', undefined])
    assert.equal(fs.existsSync(marker()), false)
  })
  it('runs no git hook and leaves the index alone', async () => {
    for (const own of [true, false]) {
      fs.rmSync(root, { recursive: true }); fs.mkdirSync(root); repo()
      put('same.ts', 'one\n'); git('add', 'same.ts'); git('commit', '-qm', 'two')
      const dir = own ? path.join(tmp, 'hooks') : path.join(root, '.git/hooks')
      fs.mkdirSync(dir, { recursive: true })
      fs.copyFileSync(hook(), path.join(dir, 'post-index-change'))
      if (own) git('config', 'core.hooksPath', dir)
      // Same text, new time: git would write the index to note it.
      const at = new Date(Date.now() - 60_000)
      fs.utimesSync(path.join(root, 'same.ts'), at, at)
      const index = fs.readFileSync(path.join(root, '.git/index'))
      assert.equal((await codeRead(root, 'same.ts')).diff, '')
      await codeList(root); await codeSearch(root, 'needle')
      assert.equal(fs.existsSync(marker()), false)
      assert.ok(index.equals(fs.readFileSync(path.join(root, '.git/index'))))
    }
  })
  it('says why a failed status left the changes out', async () => {
    repo()
    put('.git/index', 'broken')
    assert.match((await codeList(root)).noStatus!, /index/)
  })
  it('keeps status with the git-lfs filter', async () => {
    repo()
    git('config', 'filter.lfs.clean', 'git-lfs clean -- %f')
    git('config', 'filter.lfs.smudge', 'git-lfs smudge -- %f')
    git('config', 'filter.lfs.process', 'git-lfs filter-process')
    git('config', 'filter.lfs.required', 'true')
    const l = await codeList(root)
    assert.equal(l.noStatus, undefined)
    assert.ok(l.changes.length)
  })
  it('is not fooled by a second line in the git-lfs filter', async () => {
    repo()
    put('.git/info/attributes', '* filter=lfs\n')
    git('config', 'filter.lfs.clean', `git-lfs clean -- %f\n${hook()}`)
    const l = await codeList(root)
    assert.equal(fs.existsSync(marker()), false)
    assert.equal(l.noStatus, 'this repo sets its own git commands')
  })
  it('does not fetch through a repo that says it is a partial clone', async () => {
    repo()
    git('config', 'core.repositoryformatversion', '1')
    git('config', 'extensions.partialClone', 'origin')
    git('config', 'remote.origin.url', tmp)
    git('config', 'remote.origin.promisor', 'true')
    git('config', 'remote.origin.uploadpack', hook())
    const tree = git('rev-parse', 'HEAD^{tree}').toString().trim()
    fs.rmSync(path.join(root, '.git/objects', tree.slice(0, 2), tree.slice(2)), { force: true })
    const l = await codeList(root)
    assert.equal(fs.existsSync(marker()), false)
    assert.deepEqual([l.noStatus, l.branch], ['this repo sets its own git commands', 'main'])
  })
  it('does not fetch a missing .gitignore for any way to name a partial clone', async () => {
    const ways = [['remote.origin.partialclonefilter', 'blob:none'], ['remote.origin.promisor', 'true'], ['extensions.partialClone', 'origin']]
    for (const [key, value] of ways) for (const name of ['.gitattributes', 'sub/.gitignore']) {
      fs.rmSync(root, { recursive: true }); fs.mkdirSync(root); repo(); put('sub/b.ts', 'needle\n')
      git('update-index', '--add', '--cacheinfo', `100644,${'1'.repeat(40)},${name}`)
      git('update-index', '--skip-worktree', name)
      git('config', 'core.repositoryformatversion', '1')
      git('config', 'remote.origin.url', path.join(tmp, 'gone'))
      git('config', 'remote.origin.uploadpack', hook())
      git('config', key, value)
      const l = await codeList(root), s = await codeSearch(root, 'needle')
      assert.equal(fs.existsSync(marker()), false, `${key} ${name}`)
      assert.ok(l.files.some(f => f.path === 'src/a.ts'))
      assert.ok(s.hits.some(h => h.path === 'sub/b.ts'))
    }
  })
  it('names files from the opened folder in a partial clone', async () => {
    repo(); put('sub/b.ts', 'needle\n')
    git('config', 'remote.origin.promisor', 'true')
    const at = path.join(root, 'sub')
    assert.deepEqual((await codeList(at)).files.map(f => f.path), ['b.ts'])
    assert.deepEqual((await codeSearch(at, 'needle')).hits.map(h => h.path), ['b.ts'])
  })
  it('ignores a core.worktree outside the root', async () => {
    repo()
    put('far/outside-name.txt', 'needle\n', tmp)
    git('config', 'core.worktree', path.join(tmp, 'far'))
    const l = await codeList(root)
    assert.ok(!l.files.some(f => f.path.includes('outside-name')))
    assert.ok(l.files.some(f => f.path === 'src/a.ts'))
    assert.deepEqual(l.changes, [])
    const s = await codeSearch(root, 'needle')
    assert.ok(!s.hits.some(h => h.path.includes('outside-name')))
    assert.ok(s.hits.some(h => h.path === 'src/a.ts'))
  })
  it('parses renames for a subfolder root', async () => {
    repo()
    put('src/b.ts', 'one\ntwo\nthree\n'); put('c.ts', 'four\nfive\nsix\n')
    git('add', '-A'); git('commit', '-qm', 'two')
    git('mv', 'src/b.ts', 'src/b2.ts'); git('mv', 'c.ts', 'src/c.ts')
    assert.deepEqual((await codeList(path.join(root, 'src'))).changes, [{ path: 'b2.ts', status: 'renamed', from: 'b.ts' }, { path: 'c.ts', status: 'added' }])
  })
})

describe('allowed folders, routes and the command', () => {
  const hubWith = () => {
    const hub = new HubService()
    hub.set({ projects: [{ id: 'p', name: 'p', path: root } as never] })
    return hub
  }
  it('takes listed folders only', async () => {
    const s = { projects: [{ path: root }], chats: [{ cwd: os.homedir() }, { cwd: '/' }], archive: [], ship: [{ id: root, trees: [{ id: tmp }] }] } as never
    assert.equal(await codeRoot(s, root), root)
    assert.equal(await codeRoot(s, tmp), tmp)
    for (const no of [os.homedir(), '/', path.join(root, 'sub'), 'p']) assert.equal(await codeRoot(s, no), undefined, no)
    assert.equal(await codeGet(s, os.homedir(), 'files'), undefined)
  })
  it('serves the three reads behind the token', async () => {
    put('a.txt', 'Needle\n')
    const hub = hubWith()
    const get = async (url: string) => await handleHub(hub, 'GET', url, '') as HubReply
    const q = `root=${encodeURIComponent(root)}`
    assert.equal((await get(`/hub/code/files?${q}&token=no`)).status, 403)
    const other = await get(`/hub/code/files?root=%2F&token=${hub.token}`)
    assert.deepEqual([other.status, other.body], [400, 'Switchboard does not know this folder'])
    const ok = async (url: string) => JSON.parse((await get(`${url}&token=${hub.token}`)).body)
    assert.deepEqual((await ok(`/hub/code/files?${q}`)).files, [{ path: 'a.txt' }])
    assert.equal((await ok(`/hub/code/file?${q}&path=a.txt`)).text, 'Needle\n')
    assert.equal((await ok(`/hub/code/search?${q}&q=needle`)).hits.length, 1)
    assert.equal((await ok(`/hub/code/search?${q}&q=needle&case=1`)).hits.length, 0)
  })
  it('checks hub-open-file and keeps it panel only', () => {
    assert.equal(commandProblem({ type: 'hub-open-file', root, file: 'a', line: 3 }), undefined)
    assert.ok(commandProblem({ type: 'hub-open-file', root }))
    const hub = hubWith()
    hub.runner = () => true
    assert.equal((handleHub(hub, 'POST', `/hub/command?token=${hub.token}`, JSON.stringify({ type: 'hub-open-file', root, file: 'a' })) as HubReply).status, 403)
  })
})
