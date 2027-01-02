import { execFile, execFileSync } from 'child_process'
import { randomUUID } from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { replaceFile } from '../fs-utils'
import { boxOf, noteBox, oldBoxOf } from './git-dir'

// Claude in a container: the repo is mounted at the Mac's own path and the chat's transcript folder is
// bound in, so the hub reads it like any chat. The login lives in DATA on the Mac, shared by every container chat.
const CONFIG = '/sb-claude'
export const DATA = path.join(os.homedir(), '.claude', 'switchboard', 'container')
const HOST = path.join(os.homedir(), '.claude', 'switchboard', 'container-host')
const FEATURES = JSON.stringify({ 'ghcr.io/anthropics/devcontainer-features/claude-code:1': {} })
/** Every container chat runs on this, never the repo's own devcontainer.json: the chat bypasses permissions, and a repo config can run
 * commands on the Mac or widen the container (initializeCommand, build, mounts...). Only the host sees the override. */
export const DEFAULT_CONFIG = { name: 'Switchboard chat', image: 'mcr.microsoft.com/devcontainers/javascript-node:22', remoteUser: 'node' }
/** No host hooks or plugins in there, so the container is the guard: bypass, without its first-run warning. */
export const CONTAINER_SETTINGS = JSON.stringify({ permissions: { defaultMode: 'bypassPermissions' }, skipDangerousModePermissionPrompt: true })

export const hasOwnConfig = (dir: string) => ['.devcontainer/devcontainer.json', '.devcontainer.json'].some(f => fs.existsSync(path.join(dir, f)))

const OBJECT = /^(.+)[\\/]objects[\\/]([0-9a-f]{2}[\\/][0-9a-f]{38,62}|pack[\\/][^\\/]+\.pack)$/
/** Before a container starts: notes the repo's git folder, for gitProblem. Answers where the last copy of the submodules went, when it holds objects the repo lacks. */
export function openBox(repo: string): string | undefined {
  const box = noteBox(repo), own = path.join(fs.realpathSync.native(repo), '.git', 'modules')
  fs.mkdirSync(path.join(box, 'modules'), { recursive: true })
  return keepCommits(box, own) ?? keepCommits(oldBoxOf(repo), own)
}

/** Whether the submodule's git folder has what these files of its copy hold. git knows: a cleanup on the Mac moves objects to other files. */
function hasAll(own: string, files: string[]): boolean {
  const ask = (args: string[], input: string | Buffer) => execFileSync('git', ['--git-dir', own, ...args], { input, maxBuffer: 1 << 30, timeout: 60_000, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, GIT_ALLOW_PROTOCOL: 'none', GIT_NO_LAZY_FETCH: '1' } }).toString()
  try {
    const ids = files.flatMap(f => f.endsWith('.pack') ? ask(['show-index'], fs.readFileSync(f.replace(/pack$/, 'idx'))).split('\n').flatMap(l => l.split(' ')[1] ?? []) : f.split(/[\\/]/).slice(-2).join(''))
    return !/ missing$/m.test(ask(['cat-file', '--batch-check'], ids.join('\n') + '\n'))
  } catch { return false }
}

function keepCommits(box: string, own: string): string | undefined {
  const subs = path.join(box, 'modules'), gone = new Map<string, string[]>()
  const walk = (rel: string): void => {
    const dir = path.join(subs, rel)
    // A chat can leave a folder nobody may open.
    fs.chmodSync(dir, fs.statSync(dir).mode | 0o700)
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(rel, e.name), sub = OBJECT.exec(at)?.[1]
      if (e.isDirectory()) walk(at)
      else if (sub && !fs.existsSync(path.join(own, at))) gone.set(sub, [...gone.get(sub) ?? [], path.join(subs, at)])
    }
  }
  if (fs.existsSync(subs)) walk('')
  if ([...gone].every(([sub, files]) => hasAll(path.join(own, sub), files))) return undefined
  const kept = path.join(box, 'kept', new Date().toISOString().replace(/[:.]/g, '-'))
  fs.mkdirSync(kept, { recursive: true })
  // Not the folder itself: a running container has it mounted.
  for (const name of fs.readdirSync(subs)) fs.renameSync(path.join(subs, name), path.join(kept, name))
  // The config names a worktree that is not there, which stops git fetch, and whatever a chat added.
  const plain = (dir: string): void => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.isDirectory()) { if (e.name !== 'objects') plain(path.join(dir, e.name)) } else if (e.name.startsWith('config')) fs.rmSync(path.join(dir, e.name)) } }
  plain(kept)
  return kept
}

/**
 * What goes in front of `claude ...` in the chat's terminal: start or reuse the chat folder's own container
 * (id-label per folder, so each worktree gets one), then run the rest in it from the same path.
 * repo: the git top, mounted whole so a worktree's .git link resolves. override: the default config's file, which replaces any repo config.
 */
export function containerPrefix(o: { repo: string; cwd: string; override: string; home?: string; data?: string; exists?: (p: string) => boolean }): string {
  const home = o.home ?? os.homedir()
  // shellQuote folds whitespace, which would point a mount at another folder.
  const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
  // macOS paths ignore case, so a lowercase twin of home must not slip past.
  const fold = (p: string) => process.platform === 'darwin' ? p.toLowerCase() : p
  if (fold(home) === fold(o.repo) || fold(home).startsWith(`${fold(o.repo).replace(/\/+$/, '')}/`)) throw new Error('A container chat needs a project folder inside your home folder, not the home folder itself')
  if ([o.repo, o.cwd, home, o.data ?? ''].some(p => p.includes(','))) throw new Error('A container chat cannot mount a path with a comma in it')
  const key = path.join(home, '.claude', 'projects', o.cwd.replace(/[^a-zA-Z0-9]/g, '-')), data = o.data ?? DATA
  const host = path.dirname(o.override)
  const real = (p: string) => fold(fs.existsSync(p) ? fs.realpathSync(p) : path.resolve(p)) + path.sep
  const prefix = real(host)
  if ([o.repo, data, key].map(real).some(p => prefix.startsWith(p) || p.startsWith(prefix))) throw new Error('A container chat cannot mount its host settings folder')
  // --prefix: from the repo folder npx would run a CLI the repo ships in node_modules and read its .npmrc, on the Mac.
  const cli = `npx --prefix ${q(host)} -y @devcontainers/cli@0`
  const where = `--workspace-folder ${q(o.repo)} --id-label ${q(`switchboard.dir=${o.cwd}`)} --override-config ${q(o.override)}`
  // Hooks or git config written in there would run on the Mac at the next git command, so the container
  // gets copies (--mount has no readonly): an empty hooks folder, and the configs and the submodules' git folders as they were at start.
  // config.worktree and modules also where there are none: a chat could leave one for the day they are used.
  const gitDir = path.join(o.repo, '.git'), shadow = boxOf(o.repo, home)
  const has = (f: string) => (o.exists ?? fs.existsSync)(path.join(gitDir, f)), git = has('config')
  const mounts = [[o.repo, o.repo], ...(git ? ['hooks', 'config', 'config.worktree', 'modules'].map(f => [path.join(shadow, f), path.join(gitDir, f)]) : []), [data, CONFIG], [key, `${CONFIG}/projects/${path.basename(key)}`]]
    .map(([s, t]) => ` --mount ${q(`type=bind,source=${s},target=${t}`)}`).join('')
  const subs = q(path.join(shadow, 'modules'))
  // Emptied first: cp would write through a link an older chat left in there. The folder stays, a running container has it mounted.
  const copy = git ? ` ${q(path.join(shadow, 'hooks'))} ${subs} && cp ${q(path.join(gitDir, 'config'))} ${q(path.join(shadow, 'config'))} && cp ${has('config.worktree') ? q(path.join(gitDir, 'config.worktree')) : '/dev/null'} ${q(path.join(shadow, 'config.worktree'))} && find ${subs} -mindepth 1 -delete${has('modules') ? ` && cp -R ${q(`${path.join(gitDir, 'modules')}/.`)} ${subs}` : ''}` : ''
  // The repo shows as root-owned in there, so git refuses it without safe.directory; env config counts as command line.
  const env = ` --remote-env CLAUDE_CONFIG_DIR=${CONFIG} --remote-env IS_SANDBOX=1 --remote-env GIT_CONFIG_COUNT=1 --remote-env GIT_CONFIG_KEY_0=safe.directory --remote-env 'GIT_CONFIG_VALUE_0=*'`
  // Our own config has no lockfile; without --no-lockfile the CLI writes one into the repo's .devcontainer, and fails when that folder is missing.
  return `mkdir -p ${q(key)} ${q(data)}${copy} && ${cli} up --no-lockfile ${where}${mounts} --additional-features ${q(FEATURES)} > /dev/null && ${cli} exec ${where}${env} sh -c 'cd "$1" && shift && exec "$@"' sh ${q(o.cwd)} `
}

/** The default config file, rewritten on each start so a new build ships its changes; its path for --override-config. */
export function defaultConfigFile(dir = HOST): string {
  const file = path.join(dir, 'devcontainer.json')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (!fs.lstatSync(dir).isDirectory() || fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('The container settings must not be a link')
  writeContainerJson(file, DEFAULT_CONFIG)
  return file
}

// writeJsonAtomic follows dotfile links. A container can plant one at either path.
export function writeContainerJson(file: string, value: unknown): void {
  const tmp = file + '.' + randomUUID() + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
  replaceFile(tmp, file)
}

export function readContainerJson(file: string): unknown {
  if (!fs.lstatSync(file).isFile()) throw new Error('Expected a plain container settings file')
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
  try { return JSON.parse(fs.readFileSync(fd, 'utf8')) } finally { fs.closeSync(fd) }
}

// Session files are <pid>.json with the pid inside the container; a live one is a claude process there ($$ is this sh, whose script says claude).
const LIVE_PIDS = `for f in ${CONFIG}/sessions/*.json; do p=\${f##*/}; p=\${p%.json}; case $p in ''|*[!0-9]*) continue;; esac; [ "$p" != "$$" ] && grep -qs claude /proc/$p/cmdline && echo "$p"; done; true`

export const dockerBin = () => ['/opt/homebrew/bin/docker', '/usr/local/bin/docker'].find(p => fs.existsSync(p)) ?? 'docker'
const docker = (args: string[]) => new Promise<string>((ok, no) => execFile(dockerBin(), args, { timeout: 20_000, windowsHide: true }, (err, out) => err ? no(err) : ok(out)))

/** "<chat folder>\n<pid>" for each claude running in a chat container. Every container sees all of DATA/sessions, so the folder label tells whose file it is. */
export async function containerChats(run = docker): Promise<Set<string>> {
  const live = new Set<string>()
  const rows = (await run(['ps', '--filter', 'label=switchboard.dir', '--format', '{{.ID}}\t{{.Label "switchboard.dir"}}'])).split('\n').filter(Boolean)
  await Promise.all(rows.map(async row => {
    const [id, dir] = row.split('\t')
    const pids = await run(['exec', id, 'sh', '-c', LIVE_PIDS]).catch(() => '')
    for (const p of pids.split('\n').filter(Boolean)) live.add(`${dir}\n${p}`)
  }))
  return live
}

// up builds the image before the container starts, so this covers postCreateCommand and the exec into claude.
const STALE_MS = 15 * 60_000
async function pastBoot(id: string, run: typeof docker, now: number): Promise<boolean> {
  const started = Date.parse((await run(['inspect', '-f', '{{.State.StartedAt}}', id]).catch(() => '')).trim())
  // Docker's zero time (year 1) parses negative.
  return started > 0 && now - started > STALE_MS
}

/**
 * docker rm -f each chat container whose claude has exited (SessionEnd, or Approve closing the terminal).
 * Keys on claude inside the container, not the hub's chat list: a container chat's session file lives in
 * there, so the hub reads it as ended while it runs. seen: ids where claude ran, so a booting one stays.
 * seen is per window and sampled every 30 s, so a container whose chat ended before a reload, or ran under
 * 30 s, is never in it: one with no claude goes once it has run longer than any boot (STALE_MS).
 */
export async function sweepContainers(seen: Set<string>, run = docker, now = Date.now()): Promise<string[]> {
  let ids: string[]
  try { ids = (await run(['ps', '-q', '--filter', 'label=switchboard.dir'])).split('\n').filter(Boolean) } catch { return [] }
  for (const id of seen) if (!ids.includes(id)) seen.delete(id)
  const gone: string[] = [], failed: string[] = []
  for (const id of ids) {
    let procs: string
    try { procs = await run(['top', id, '-o', 'pid,args']) } catch { continue }
    if (procs.split('\n').slice(1).some(l => /(^|[/ ])claude(\s|$)|claude-code\//.test(l))) { seen.add(id); continue }
    if (!seen.has(id) && !(await pastBoot(id, run, now))) continue
    // A failed rm stays in seen, so the next sweep tries again.
    try { await run(['rm', '-f', id]) } catch (err) { failed.push(`${id}: ${err instanceof Error ? err.message : err}`); continue }
    seen.delete(id)
    gone.push(id)
  }
  if (failed.length) throw new Error(`docker rm failed for ${failed.join('; ')}${gone.length ? ` (removed ${gone.join(', ')})` : ''}`)
  return gone
}
