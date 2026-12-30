import { execFile } from 'child_process'
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { readJsonOr, tryLock, writeJsonAtomic } from '../fs-utils'
import { createLogger } from '../logger'
import type { WebviewToExtensionMessage } from '../protocol'
import { git, inWorktree, pickBase } from './git'
import { runEnv, runPath, runStatus, spawnRun } from './run-files'
import type { Deploy, DeployRun, Project } from './types'

const ROOT = path.join(os.homedir(), '.claude', 'switchboard')
const log = createLogger('Deploy')
type Settings = Record<string, { auto?: boolean; sha?: string }>
type Command = Extract<WebviewToExtensionMessage, { type: 'hub-deploy' | 'hub-deploy-auto' }>
type Target = Pick<Deploy, 'kind' | 'label' | 'command'> & { argv: string[]; build?: string[] }

function events(yaml: string): string[] {
  const lines = yaml.split(/\r?\n/).map(s => s.replace(/\s*#.*$/, '').trimEnd()).filter(Boolean)
  const i = lines.findIndex(s => /^(on|'on'|"on")\s*:/.test(s))
  if (i < 0) return []
  let inline = lines[i].slice(lines[i].indexOf(':') + 1).trim()
  if (inline.startsWith('[')) inline = [inline, ...lines.slice(i + 1)].join(' ').split(']')[0]
  const name = (s: string) => s.trim().replace(/^-\s+/, '').split(':')[0].trim().replace(/['"]/g, '')
  if (inline) return inline.replace(/^[\[{]|[\]}]$/g, '').replace(/\{[^{}]*\}|\[[^\]]*\]/g, '').split(',').map(name)
  const out: string[] = []
  const indent = lines[i + 1]?.search(/\S/)
  for (const line of lines.slice(i + 1)) {
    if (!/^\s|^- /.test(line)) break
    if (line.search(/\S/) === indent) out.push(name(line))
  }
  return out
}

const target = (kind: Deploy['kind'], label: string, ...argv: string[]): Target => ({ kind, label, command: argv.join(' '), argv })

export function detectDeploy(dir: string): Target | undefined {
  const has = (file: string) => fs.existsSync(path.join(dir, file))
  const workflows = path.join(dir, '.github', 'workflows')
  let files: string[] = []
  try { files = fs.readdirSync(workflows) } catch { /* no workflows */ }
  for (const file of files.sort()) {
    if (file.startsWith('-') || !/deploy|pages/i.test(file) || !/\.ya?ml$/i.test(file)) continue
    try {
      const on = events(fs.readFileSync(path.join(workflows, file), 'utf8'))
      if (!on.includes('push')) continue
      const argv = on.includes('workflow_dispatch') ? ['gh', 'workflow', 'run', file] : []
      return target('actions', `GitHub Actions deploys on push (${file})`, ...argv)
    } catch { /* unreadable workflow */ }
  }
  const scripts = (readJsonOr(path.join(dir, 'package.json')) as { scripts?: Record<string, unknown> } | undefined)?.scripts
  const script = (name: string) => typeof scripts?.[name] === 'string' && !!(scripts[name] as string).trim()
  const pm = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : 'npm'
  // firebase and wrangler deploy upload the folder as it is, so build first or the row says it will not
  const build = script('build') ? [pm, 'run', 'build'] : undefined
  const buildFirst = (found: Target): Target => build ? { ...found, command: `${build.join(' ')} && ${found.command}`, build } : found
  if (script('deploy')) return target('script', 'package.json deploy script', pm, 'run', 'deploy')
  if (has('firebase.json')) {
    const installed = runPath().split(path.delimiter).some(bin => {
      try { fs.accessSync(path.join(bin, 'firebase'), fs.constants.X_OK); return true } catch { return false }
    })
    const cli = installed ? ['firebase', 'deploy'] : ['npx', '-y', 'firebase-tools', 'deploy']
    return buildFirst(target('firebase', build ? 'Firebase' : 'Firebase, no build step', ...cli))
  }
  const wrangler = ['wrangler.toml', 'wrangler.json', 'wrangler.jsonc'].find(has)
  if (wrangler) {
    let config = ''
    try { config = fs.readFileSync(path.join(dir, wrangler), 'utf8') } catch { /* unreadable config */ }
    // command is a key only under build in wrangler's schema, and wrangler runs that build itself
    const found = target('wrangler', 'Cloudflare', 'npx', '-y', 'wrangler', 'deploy')
    return /\bcommand"?\s*[=:]/.test(config.replace(/^\s*(#|\/\/).*/gm, '')) ? found : buildFirst(found)
  }
  if (has('vercel.json') || has('.vercel/project.json')) return target('vercel', 'Vercel', 'npx', '-y', 'vercel', 'deploy', '--prod', '--yes')
  // netlify deploy runs the site's build itself unless --no-build
  if (has('netlify.toml')) return target('netlify', 'Netlify', 'npx', '-y', 'netlify-cli', 'deploy', '--prod')
  if (has('fly.toml')) return target('fly', 'Fly.io', 'fly', 'deploy')
}

type FirebaseStore = { user?: { email?: string }; additionalAccounts?: { user?: { email?: string } }[]; activeAccounts?: Record<string, string>; activeProjects?: Record<string, string> }
const firebaseStore = () => path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'configstore', 'firebase-tools.json')
const cliOut = (argv: string[], cwd: string) => new Promise<string>((resolve, reject) =>
  execFile(argv[0], argv.slice(1), { cwd, env: runEnv(), timeout: 60_000, windowsHide: true }, (err, out) => err ? reject(err) : resolve(out)))

/** Firebase signs in globally: with several accounts the default may not own this project, so pin the one that does to the folder. */
export async function pinFirebaseAccount(dir: string, cli: string[], store = firebaseStore()): Promise<void> {
  const config = readJsonOr(store) as FirebaseStore | undefined
  const emails = [config?.user?.email, ...(config?.additionalAccounts ?? []).map(a => a.user?.email)].filter((e): e is string => !!e)
  if (emails.length < 2 || config?.activeAccounts?.[dir]) return
  const alias = config?.activeProjects?.[dir] ?? 'default'
  const rc = readJsonOr(path.join(dir, '.firebaserc')) as { projects?: Record<string, string> } | undefined
  const project = rc?.projects?.[alias] ?? (alias === 'default' ? undefined : alias)
  if (!project) return
  for (const email of emails) {
    try {
      const out = await cliOut([...cli, 'projects:list', '--json', '--account', email], dir)
      const list = JSON.parse(out.slice(out.indexOf('{'))) as { result?: { projectId?: string }[] }
      if (!list.result?.some(p => p.projectId === project)) continue
      if (email !== emails[0]) await cliOut([...cli, 'login:use', email], dir)
      return
    } catch (err) { log.warn(dir, email, err) }
  }
}
const pinFor = (dir: string, found: Target) => found.kind === 'firebase' ? pinFirebaseAccount(dir, found.argv.slice(0, -1)) : undefined

/** sh script for a Firebase run or a Cloudflare run with a build: logs the build and commit it ships, builds, then runs "$@". */
export const shipScript = (build?: string[]) =>
  'at=$(git rev-parse --short HEAD 2>/dev/null || echo "no commit"); [ -n "$(git status --porcelain 2>/dev/null)" ] && at="$at plus uncommitted changes"; ' +
  (build ? `echo "Build: ${build.join(' ')} at $at"; ${build.join(' ')} && "$@"` : 'echo "No build step: uploads the files already in the folder at $at"; "$@"')

const key = (dir: string) => createHash('sha256').update(dir).digest('hex')
const settings = (root: string) => readJsonOr(path.join(root, 'deploy.json'), {}) as Settings
function mainCheckout(dir: string): boolean {
  try { return !inWorktree(dir) && fs.statSync(path.join(dir, '.git')).isDirectory() } catch { return false }
}

function runIds(root: string, dir: string): string[] {
  const prefix = key(dir) + '-'
  try {
    return fs.readdirSync(path.join(root, 'deploy')).filter(id => id.startsWith(prefix) && /^\d+$/.test(id.slice(prefix.length)))
      .sort((a, b) => Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)))
  } catch { return [] }
}

function latest(root: string, dir: string): DeployRun | undefined {
  for (const id of runIds(root, dir)) {
    const folder = path.join(root, 'deploy', id)
    const meta = readJsonOr(path.join(folder, 'run.json')) as DeployRun | undefined
    if (!meta) continue
    const status = runStatus(folder, 'lost')
    if (status.state === 'running' && Date.now() - meta.at > 2 * 60 * 60_000) status.state = 'lost'
    return { ...meta, ...status, state: status.state === 'stopped' ? 'failed' : status.state }
  }
}

export function readDeploys(projects: Project[], root = ROOT): Deploy[] {
  const saved = settings(root), rows: Deploy[] = []
  for (const p of projects) {
    if (p.kind !== 'repo' || !mainCheckout(p.path)) continue
    const found = detectDeploy(p.path)
    if (!found) continue
    const { kind, label, command } = found
    rows.push({ project: p.name, path: p.path, kind, label, command, auto: saved[p.path]?.auto !== false, last: latest(root, p.path) })
  }
  return rows
}

async function remoteTip(dir: string) {
  const refs = await git(dir, ['for-each-ref', '--format=%(refname:strip=2) %(symref:strip=2)', 'refs/remotes/origin'])
  if (!refs.ok) throw new Error(refs.err)
  const rows = refs.out.split('\n').map(s => s.split(' '))
  const head = rows.find(([name]) => name === 'origin/HEAD')?.[1]
  const base = pickBase(undefined, head ?? '', rows.map(([name]) => name), 'origin')
  if (!base) return
  const ref = await git(dir, ['rev-parse', '--verify', '-q', `refs/remotes/origin/${base.name}`])
  if (!ref.ok) throw new Error(ref.err)
  return { branch: base.name, sha: ref.out.trim() }
}

async function checkoutProblem(dir: string, branch: string, sha: string) {
  const ref = await git(dir, ['symbolic-ref', '-q', 'HEAD'])
  if (!ref.ok) log.warn(dir, ref.err)
  if (!ref.ok || ref.out.trim() !== `refs/heads/${branch}`) {
    const current = ref.ok ? ref.out.trim().replace(/^refs\/heads\//, '') : 'detached HEAD'
    return `is on ${current}, not ${branch}`
  }
  const head = await git(dir, ['rev-parse', '--verify', 'HEAD'])
  if (!head.ok) log.warn(dir, head.err)
  if (!head.ok || head.out.trim() !== sha) return 'is not at the pushed commit'
  // untracked files count too: a deploy can ship a new file no commit holds
  const status = await git(dir, ['status', '--porcelain'])
  if (!status.ok) log.warn(dir, status.err)
  if (!status.ok || status.out.trim()) return 'has uncommitted changes'
}

function start(root: string, dir: string, found: Target, why: DeployRun['why'], sha?: string, skip?: string) {
  if (!found.argv.length) throw new Error('GitHub Actions deploys on push only')
  if (latest(root, dir)?.state === 'running') throw new Error('A deploy is already running')
  const at = Date.now(), id = `${key(dir)}-${at}`, folder = path.join(root, 'deploy', id)
  fs.mkdirSync(folder, { recursive: true })
  writeJsonAtomic(path.join(folder, 'run.json'), { id, at, why, sha })
  if (skip) {
    fs.writeFileSync(path.join(folder, 'run.log'), `Auto deploy skipped: the folder ${skip}. Deploy now deploys the folder as it is.\n`)
    fs.writeFileSync(path.join(folder, 'exit'), '1')
  } else {
    const [cmd, ...args] = found.kind === 'firebase' || found.build ? ['/bin/sh', '-c', shipScript(found.build), 'sh', ...found.argv] : found.argv
    spawnRun(folder, dir, cmd, args)
  }
  for (const old of runIds(root, dir).slice(8)) {
    try { fs.rmSync(path.join(root, 'deploy', old), { recursive: true, force: true }) }
    catch (err) { log.warn('Could not remove old deploy:', old, err) }
  }
}

export async function deployCommand(rows: Deploy[], m: Command, root = ROOT): Promise<void> {
  const dir = m.path, row = rows.find(r => r.path === dir)
  const found = row && mainCheckout(dir) && detectDeploy(dir)
  if (!found || found.command !== row?.command) throw new Error('That deploy is not listed')
  const sha = m.type === 'hub-deploy-auto' && m.on ? (await remoteTip(dir))?.sha : undefined
  if (m.type === 'hub-deploy') await pinFor(dir, found)
  const file = path.join(root, 'deploy.json'), release = tryLock(file + '.lock')
  if (!release) throw new Error('Another window is updating deploys. Try again')
  try {
    if (m.type === 'hub-deploy') return start(root, dir, found, 'button')
    const saved = settings(root)
    saved[dir] = { auto: m.on, sha: m.on ? sha : saved[dir]?.sha }
    writeJsonAtomic(file, saved)
  } finally { release() }
}

async function checkDeploy(row: Deploy, root: string) {
  const dir = row.path, before = settings(root)[dir]?.sha, tip = await remoteTip(dir)
  if (!tip?.sha || before === tip.sha) return
  const { branch, sha } = tip
  const auto = before && row.kind !== 'actions'
  const skip = auto ? await checkoutProblem(dir, branch, sha).catch(err => {
    log.warn(dir, err)
    return 'could not be checked'
  }) : undefined
  const pre = auto && !skip && mainCheckout(dir) && detectDeploy(dir)
  if (pre && pre.command === row.command) await pinFor(dir, pre)
  const file = path.join(root, 'deploy.json'), release = tryLock(file + '.lock')
  if (!release) return
  try {
    const saved = settings(root), was = saved[dir]
    if (was?.auto === false || was?.sha !== before || latest(root, dir)?.state === 'running') return
    let claim: string | undefined
    if (auto) {
      const found = mainCheckout(dir) && detectDeploy(dir)
      if (!found || found.command !== row.command) return
      const runs = path.join(root, 'deploy'), target = path.join(runs, `claim-${key(dir)}-${sha}`)
      try {
        fs.mkdirSync(runs, { recursive: true })
        try { fs.closeSync(fs.openSync(target, 'wx')) } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'EEXIST') return
          throw err
        }
        claim = target
        start(root, dir, found, 'auto', sha, skip)
      } catch (err) { log.warn(dir, err) }
    }
    try {
      saved[dir] = { ...was, sha }
      writeJsonAtomic(file, saved)
    } finally { if (claim) fs.unlinkSync(claim) }
  } finally { release() }
}

export async function checkDeploys(projects: Project[], root = ROOT): Promise<void> {
  for (const row of readDeploys(projects, root)) {
    if (!row.auto || row.last?.state === 'running') continue
    try { await checkDeploy(row, root) } catch (err) { log.warn(row.path, err) }
  }
}
