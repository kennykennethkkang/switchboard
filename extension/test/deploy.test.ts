import assert from 'node:assert/strict'
import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { test, type TestContext } from 'node:test'
import { setTimeout as sleep } from 'timers/promises'
import { checkDeploys, deployCommand, detectDeploy, pinFirebaseAccount, readDeploys, shipScript } from '../src/hub/deploy'
import { HubService } from '../src/hub/hub-service'
import type { Project } from '../src/hub/types'

function fixture(t: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-deploy-')), dir = path.join(root, 'my site')
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const projects: Project[] = [{ name: 'site', path: dir, kind: 'repo', isOpen: false }]
  const put = (name: string, content = '') => {
    const file = path.join(dir, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
  }
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim()
  fs.mkdirSync(dir)
  git('init', '-q')
  git('symbolic-ref', 'HEAD', 'refs/heads/release')
  const push = (text: string, branch = 'release') => {
    put('value', text)
    git('add', 'value')
    const author = 'Test <test@example.com> 1700000000 +0000'
    const input = `tree ${git('write-tree')}\nauthor ${author}\ncommitter ${author}\n\n${text}\n`
    const sha = execFileSync('git', ['-C', dir, 'hash-object', '-w', '-t', 'commit', '--stdin'], { input, encoding: 'utf8' }).trim()
    git('update-ref', 'HEAD', sha)
    git('update-ref', 'refs/remotes/origin/' + branch, sha)
    return sha
  }
  git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/release')
  const settings = () => JSON.parse(fs.readFileSync(path.join(root, 'deploy.json'), 'utf8'))[dir]
  const read = () => readDeploys(projects, root)[0]
  const check = () => checkDeploys(projects, root)
  const button = () => deployCommand(readDeploys(projects, root), { type: 'hub-deploy', path: dir }, root)
  const auto = (on: boolean) => deployCommand(readDeploys(projects, root), { type: 'hub-deploy-auto', path: dir, on }, root)
  const runs = path.join(root, 'deploy'), prefix = createHash('sha256').update(dir).digest('hex') + '-'
  const run = (at: number) => {
    const id = prefix + at, folder = path.join(runs, id)
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(path.join(folder, 'run.json'), JSON.stringify({ id, at, why: 'button' }))
    fs.writeFileSync(path.join(folder, 'pid'), String(process.pid))
    return folder
  }
  return { root, dir, put, projects, push, settings, read, check, button, auto, git, runs, prefix, run }
}

test('matches markers in order and uses the repo package manager', t => {
  const { dir, put } = fixture(t)
  assert.equal(detectDeploy(dir), undefined)
  for (const [file, cmd] of [
    ['fly.toml', 'fly deploy'], ['netlify.toml', 'npx -y netlify-cli deploy --prod'],
    ['.vercel/project.json', 'npx -y vercel deploy --prod --yes'], ['vercel.json', 'npx -y vercel deploy --prod --yes'],
    ...['toml', 'json', 'jsonc'].map(ext => ['wrangler.' + ext, 'npx -y wrangler deploy']),
  ]) {
    put(file)
    assert.equal(detectDeploy(dir)?.command, cmd)
    fs.unlinkSync(path.join(dir, file))
  }
  put('fly.toml')
  put('firebase.json')
  assert.match(detectDeploy(dir)!.command, /^(firebase|npx -y firebase-tools) deploy$/)
  put('package.json', '{"scripts":{"deploy":"echo test"}}')
  assert.equal(detectDeploy(dir)?.command, 'npm run deploy')
  put('yarn.lock')
  assert.equal(detectDeploy(dir)?.command, 'yarn run deploy')
  put('pnpm-lock.yaml')
  assert.equal(detectDeploy(dir)?.command, 'pnpm run deploy')
})

test('only a push workflow takes precedence, and dispatch needs its own trigger', async t => {
  const { dir, put, button, read, push, check, settings } = fixture(t)
  const file = '.github/workflows/Pages site.yaml'
  put('firebase.json')
  put('.github/workflows/ci.yml', 'on: push')
  put(file, 'on:\n  pull_request:\n    branches: [push]\njobs:\n  push:')
  assert.equal(detectDeploy(dir)?.kind, 'firebase')
  put(file, 'on: [\n  push,\n  workflow_dispatch\n]')
  assert.deepEqual(detectDeploy(dir)?.argv, ['gh', 'workflow', 'run', 'Pages site.yaml'])
  put(file, 'on: [push, workflow_dispatch]')
  assert.equal(read().command, 'gh workflow run Pages site.yaml')
  put(file, '"on":\n  push:\n    branches: [main] # workflow_dispatch\njobs:\n  workflow_dispatch:')
  assert.equal(read().kind, 'actions')
  assert.equal(read().command, '')
  await assert.rejects(button(), /push/)
  push('first')
  await check()
  const sha = push('second')
  await check()
  assert.equal(settings().sha, sha)
  assert.equal(read().last, undefined)
})

test('skips workflow names that gh would parse as flags', t => {
  const { put, read } = fixture(t)
  put('.github/workflows/--deploy.yml', 'on: [push, workflow_dispatch]')
  put('.github/workflows/pages.yml', 'on: [push, workflow_dispatch]')
  assert.equal(read().command, 'gh workflow run pages.yml')
})

test('rejects unlisted paths and skips non-repos and linked worktrees', async t => {
  const { dir, put, projects, root, read } = fixture(t)
  put('fly.toml')
  await assert.rejects(deployCommand([], { type: 'hub-deploy', path: dir }, root), /listed|detected/)
  assert.deepEqual(readDeploys([{ ...projects[0], kind: 'project' }], root), [])
  fs.renameSync(path.join(dir, '.git'), path.join(dir, 'main'))
  put('.git', 'gitdir: /main/.git/worktrees/site')
  assert.equal(read(), undefined)
})

test('auto starts on, seeds on first sight and on re-enable, and ignores other branches', async t => {
  const { put, read, check, auto, settings, push } = fixture(t)
  put('.github/workflows/deploy.yml', 'on: push')
  assert.equal(read().auto, true)
  const first = push('a')
  await check()
  push('b', 'main')
  await check()
  assert.equal(settings().sha, first)
  await auto(false)
  const next = push('c')
  await check()
  assert.equal(read().auto, false)
  assert.equal(settings().sha, first)
  await auto(true)
  assert.deepEqual(settings(), { auto: true, sha: next })
  assert.equal(read().last, undefined)
})

test('a claim held by another window blocks the same path and SHA', async t => {
  const { root, dir, put, push, check, read, settings } = fixture(t)
  put('package.json', '{"scripts":{"deploy":"echo test"}}')
  const first = push('a', 'main')
  await check()
  assert.equal(settings().sha, first)
  const sha = push('b', 'main'), key = createHash('sha256').update(dir).digest('hex')
  fs.mkdirSync(path.join(root, 'deploy'), { recursive: true })
  fs.writeFileSync(path.join(root, 'deploy', `claim-${key}-${sha}`), '')
  await check()
  assert.equal(read().last, undefined)
})

for (const [scenario, reason] of [
  ['another branch', 'is on feature, not release'],
  ['detached HEAD', 'is on detached HEAD, not release'],
  ['another revision', 'is not at the pushed commit'],
  ['a branch without a commit', 'is not at the pushed commit'],
  ['unstaged edits', 'has uncommitted changes'],
  ['staged edits', 'has uncommitted changes'],
  ['a new untracked file', 'has uncommitted changes'],
]) {
  test(`auto records a single failed run for ${scenario}`, async t => {
    const { put, push, check, read, git, settings, runs } = fixture(t)
    put('package.json', '{"scripts":{"deploy":"echo test"}}')
    const first = push('a')
    await check()
    const sha = push('b')
    if (scenario === 'another branch') {
      git('branch', 'feature', sha)
      git('symbolic-ref', 'HEAD', 'refs/heads/feature')
    }
    if (scenario === 'detached HEAD') git('update-ref', '--no-deref', 'HEAD', sha)
    if (scenario === 'another revision') git('update-ref', 'HEAD', first)
    if (scenario === 'a branch without a commit') git('update-ref', '-d', 'refs/heads/release')
    if (scenario.endsWith('edits')) put('value', 'dirty')
    if (scenario === 'staged edits') git('add', 'value')
    if (scenario === 'a new untracked file') put('extra.txt', 'wip')
    await check()
    const last = read().last!
    assert.equal(last.state, 'failed')
    assert.equal(last.why, 'auto')
    assert.equal(last.sha, sha)
    assert.deepEqual(last.tail, [`Auto deploy skipped: the folder ${reason}. Deploy now deploys the folder as it is.`])
    assert.equal(fs.existsSync(path.join(runs, last.id, 'pid')), false)
    assert.equal(settings().sha, sha)
    await check()
    assert.deepEqual(fs.readdirSync(runs), [last.id])
  })
}

test('the 2 s tick picks up an exit and stops reading idle deploys', t => {
  const { put, run, projects, read, root } = fixture(t)
  put('fly.toml')
  const folder = run(Date.now()), hub = new HubService()
  t.after(() => hub.stopMirofish())
  t.mock.timers.enable({ apis: ['setInterval'] })
  hub.set({ projects, deploys: [read()] })
  hub.startCrowd(() => undefined, rows => readDeploys(rows, root))
  assert.equal(hub.get().deploys?.[0].last?.state, 'running')
  fs.writeFileSync(path.join(folder, 'exit'), '0')
  t.mock.timers.tick(2000)
  assert.equal(hub.get().deploys?.[0].last?.state, 'done')
  fs.writeFileSync(path.join(folder, 'exit'), '1')
  t.mock.timers.tick(2000)
  assert.equal(hub.get().deploys?.[0].last?.state, 'done')
})

test('a new deploy keeps the newest eight runs per project', async t => {
  const { put, push, check, run, runs, prefix, read } = fixture(t)
  put('package.json', '{"scripts":{"deploy":"echo test"}}')
  push('a')
  await check()
  const old = Date.now() - 10_000
  for (let i = 0; i < 9; i++) fs.writeFileSync(path.join(run(old + i), 'exit'), '0')
  const other = 'a'.repeat(64) + '-' + old
  fs.mkdirSync(path.join(runs, other))
  push('b')
  put('value', 'dirty')
  await check()
  const kept = Array.from({ length: 7 }, (_, i) => prefix + (old + i + 2))
  assert.deepEqual(fs.readdirSync(runs).sort(), [other, ...kept, read().last!.id].sort())
})

for (const failure of ['start', 'git', 'run directory']) {
  test(`a ${failure} failure is logged once, saves the SHA and lets the next project run`, async t => {
    const a = fixture(t), b = fixture(t)
    a.put('package.json', '{"scripts":{"deploy":"echo test"}}')
    b.put('.github/workflows/deploy.yml', 'on: push')
    const scan = () => checkDeploys([...a.projects, ...b.projects], a.root)
    a.push('a')
    b.push('first')
    await scan()
    const sha = a.push('b'), next = b.push('next')
    if (failure === 'start') {
      const at = Date.now()
      t.mock.method(Date, 'now', () => at)
      fs.mkdirSync(a.runs)
      fs.writeFileSync(path.join(a.runs, a.prefix + at), '')
    } else if (failure === 'git') a.put('.git/index', 'broken')
    else fs.writeFileSync(a.runs, '')
    const warnings = t.mock.method(console, 'warn', () => {})
    await scan()
    assert.equal(a.settings().sha, sha)
    assert.equal(JSON.parse(fs.readFileSync(path.join(a.root, 'deploy.json'), 'utf8'))[b.dir].sha, next)
    await scan()
    assert.equal(warnings.mock.callCount(), 1)
  })
}

test('a live pid expires after two hours unless the deploy has an exit code', t => {
  const { put, read, run } = fixture(t)
  put('fly.toml')
  const folder = run(Date.now() - 2 * 60 * 60_000 - 1)
  assert.equal(read().last?.state, 'lost')
  fs.writeFileSync(path.join(folder, 'exit'), '0')
  assert.equal(read().last?.state, 'done')
})

test('two windows start one local fixture per push, defer while busy and read redacted output', { skip: process.platform === 'win32' && 'the run wrapper uses /bin/sh' }, async t => {
  const { put, root, dir, read, check, push, settings, button, git } = fixture(t)
  put('package.json', JSON.stringify({ scripts: { deploy: 'node print.js' } }))
  put('print.js', "console.log('key sk-or-v1-0123456789abcdef0123'); console.log(process.cwd())")
  git('add', 'package.json', 'print.js')
  const finish = async () => {
    for (let i = 0; i < 200 && read().last?.state === 'running'; i++) await sleep(50)
    assert.equal(read().last?.state, 'done')
  }
  const first = push('a')
  await check()
  assert.equal(settings().sha, first)
  assert.equal(read().last, undefined)
  const sha = push('b')
  await Promise.all([check(), check()])
  await finish()
  const last = read().last!
  assert.equal(last.why, 'auto')
  assert.equal(last.sha, sha)
  assert.deepEqual(last.tail.slice(-2), ['key [removed]', fs.realpathSync(dir)])
  const runs = path.join(root, 'deploy')
  assert.equal(fs.readdirSync(runs).filter(id => fs.existsSync(path.join(runs, id, 'run.json'))).length, 1)
  const run = path.join(runs, last.id)
  fs.unlinkSync(path.join(run, 'exit'))
  fs.writeFileSync(path.join(run, 'pid'), String(process.pid))
  await assert.rejects(button(), /running/)
  push('c')
  await check()
  assert.equal(settings().sha, sha)
  fs.unlinkSync(path.join(run, 'pid'))
  assert.equal(read().last?.state, 'lost')
  fs.writeFileSync(path.join(run, 'pid'), '99999999')
  assert.equal(read().last?.state, 'lost')
  put('value', 'dirty')
  await button()
  await finish()
  assert.equal(read().last?.why, 'button')
  put('value', 'c')
  fs.writeFileSync(path.join(runs, read().last!.id, 'exit'), '2')
  assert.equal(read().last?.state, 'failed')
  assert.equal(read().last?.code, 2)
  await check()
  await finish()
  assert.notEqual(settings().sha, sha)
  push('b')
  await check()
  await finish()
  assert.equal(settings().sha, sha)
  assert.equal(read().last?.sha, sha)
})

test('Firebase builds first when package.json has a build script and logs what it shipped', { skip: process.platform === 'win32' && 'the run wrapper uses /bin/sh' }, t => {
  const { dir, put, push, git } = fixture(t)
  put('firebase.json')
  assert.equal(detectDeploy(dir)?.label, 'Firebase, no build step')
  assert.equal(detectDeploy(dir)?.build, undefined)
  put('package.json', JSON.stringify({ scripts: { build: 'node -e "require(\'fs\').writeFileSync(\'dist.txt\', \'fresh\')"' } }))
  put('pnpm-lock.yaml')
  const found = detectDeploy(dir)!
  assert.equal(found.label, 'Firebase')
  assert.deepEqual(found.build, ['pnpm', 'run', 'build'])
  assert.match(found.command, /^pnpm run build && (firebase|npx -y firebase-tools) deploy$/)
  const sha = push('a').slice(0, 7)
  const ship = (build?: string[], ...deploy: string[]) => execFileSync('/bin/sh', ['-c', shipScript(build), 'sh', ...deploy], { cwd: dir, encoding: 'utf8' })
  assert.match(ship(['npm', 'run', 'build'], 'cat', 'dist.txt'), new RegExp(`^Build: npm run build at ${sha} plus uncommitted changes\\n[\\s\\S]*fresh$`))
  git('add', '-A')
  git('commit', '-qm', 'b', '--author', 'T <t@example.com>')
  assert.equal(ship(undefined, 'echo', 'up'), `No build step: uploads the files already in the folder at ${git('rev-parse', '--short', 'HEAD')}\nup\n`)
  assert.throws(() => ship(['false'], 'echo', 'up'))
})

test('Cloudflare builds first unless wrangler runs its own build command', { skip: process.platform === 'win32' && 'the run wrapper uses /bin/sh' }, async t => {
  const { dir, put, button, read } = fixture(t)
  put('wrangler.toml', 'name = "site"\n[assets]\ndirectory = "./dist"\n')
  assert.deepEqual(detectDeploy(dir), { kind: 'wrangler', label: 'Cloudflare', command: 'npx -y wrangler deploy', argv: ['npx', '-y', 'wrangler', 'deploy'] })
  put('package.json', JSON.stringify({ scripts: { build: 'node -e "require(\'fs\').writeFileSync(\'built\', \'\'); process.exit(3)"' } }))
  const found = detectDeploy(dir)!
  assert.equal(found.label, 'Cloudflare')
  assert.deepEqual(found.build, ['npm', 'run', 'build'])
  assert.equal(found.command, 'npm run build && npx -y wrangler deploy')
  // the build fails on purpose: the run shows it built first and never reached wrangler
  await button()
  for (let i = 0; i < 200 && read().last?.state === 'running'; i++) await sleep(50)
  assert.equal(read().last?.state, 'failed')
  assert.match(read().last!.tail.join('\n'), /^Build: npm run build at /m)
  assert.ok(fs.existsSync(path.join(dir, 'built')))
  put('wrangler.toml', '[build]\n# command = "npm run build"\n')
  assert.deepEqual(detectDeploy(dir)?.build, ['npm', 'run', 'build'])
  put('wrangler.toml', '[build]\ncommand = "npm run build"\n')
  assert.equal(detectDeploy(dir)?.command, 'npx -y wrangler deploy')
  fs.unlinkSync(path.join(dir, 'wrangler.toml'))
  put('wrangler.jsonc', '{ "build": { "command": "npm run build" } }')
  assert.equal(detectDeploy(dir)?.build, undefined)
})

test('pins the signed-in Firebase account that owns the project to the folder', { skip: process.platform === 'win32' && 'the fake CLI is a sh script' }, async t => {
  const { root, dir, put } = fixture(t)
  const store = path.join(root, 'firebase-tools.json'), calls = path.join(root, 'calls'), cli = path.join(root, 'fake-firebase')
  fs.writeFileSync(cli, `#!/bin/sh
echo "$@" >> "${calls}"
[ "$1" = projects:list ] || exit 0
echo "progress text"
[ "$4" = owner@example.com ] && echo '{"result":[{"projectId":"site-prod"}]}' || echo '{"result":[]}'
`, { mode: 0o755 })
  const write = (config: object) => fs.writeFileSync(store, JSON.stringify(config))
  const both = { user: { email: 'other@example.com' }, additionalAccounts: [{ user: { email: 'owner@example.com' } }] }
  const run = async () => { fs.rmSync(calls, { force: true }); await pinFirebaseAccount(dir, [cli], store); return fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n') : [] }
  put('.firebaserc', '{"projects":{"default":"site-dev","prod":"site-prod"}}')
  write({ ...both, activeProjects: { [dir]: 'prod' } })
  assert.deepEqual(await run(), ['projects:list --json --account other@example.com', 'projects:list --json --account owner@example.com', 'login:use owner@example.com'])
  write({ user: { email: 'owner@example.com' }, additionalAccounts: [{ user: { email: 'other@example.com' } }], activeProjects: { [dir]: 'site-prod' } })
  assert.deepEqual(await run(), ['projects:list --json --account owner@example.com'])
  write({ ...both, activeAccounts: { [dir]: 'other@example.com' } })
  assert.deepEqual(await run(), [])
  write({ user: both.user })
  assert.deepEqual(await run(), [])
})
