import { spawn, type ChildProcess } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import { DATA, DEFAULT_CONFIG, dockerBin } from './devcontainer'
import { replaceFile } from '../fs-utils'
import { locked } from './trust'
import type { ContainerLogin } from './types'

// Container chats keep their login in DATA. Only a Linux claude writes it there (the Mac one uses the Keychain), so the
// sign-in runs claude auth login in a throwaway container: with no TTY it prints the URL and reads the code from stdin.
const LOGIN_MS = 10 * 60_000

// --init: npx as pid 1 ignores the SIGTERM docker forwards, so a replaced or timed out sign-in would keep its container.
// The Mac's own uid: DATA is 0700, and plain Docker on Linux does not map the image's node user to its owner.
const me = () => (process.getuid && process.getgid ? `${process.getuid()}:${process.getgid()}` : 'node')
export const loginArgs = (data = DATA, user = me()) => ['run', '--rm', '-i', '--init', '-u', user, '-e', 'HOME=/tmp', '--mount', `type=bind,source=${data},target=/sb-claude`, '-e', 'CLAUDE_CONFIG_DIR=/sb-claude', DEFAULT_CONFIG.image, 'npx', '-y', '@anthropic-ai/claude-code', 'auth', 'login']
// Only a whole URL: a chunk can end inside it. ANSI colour codes go first.
export const loginUrl = (out: string) => out.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').match(/https:\/\/claude\.ai\/oauth\/authorize\?\S+(?=\s)/)?.[0]
/** The code the claude.ai page shows: one line, no spaces or control characters. */
export const okCode = (c: string) => /^[A-Za-z0-9_\-#.~]{8,512}$/.test(c)

// Containers write DATA with permissions bypassed, so a symlink there could point the Mac at any file: plain files only.
const readConfig = (data: string): Record<string, unknown> | undefined => {
  try {
    const f = path.join(data, '.claude.json')
    if (!fs.lstatSync(f).isFile()) return undefined
    const j = JSON.parse(fs.readFileSync(f, 'utf8'))
    return j && typeof j === 'object' && !Array.isArray(j) ? j : undefined
  } catch { return undefined }
}

export function containerAccount(data = DATA): ContainerLogin {
  const a = readConfig(data)?.oauthAccount as { emailAddress?: unknown } | undefined
  return a ? { signedIn: true, ...(typeof a.emailAddress === 'string' ? { email: a.emailAddress } : {}) } : { signedIn: false }
}

// Temp file and rename: a running container claude never reads it half written, and a symlink is replaced, not followed.
// Under Claude's lock, like trust.ts: a container chat start writes its trust mark to the same file.
// shortcut: a container claude writing .claude.json at the same moment can drop these keys; it only brings the theme picker back.
function skipFirstRun(data: string): void {
  const file = path.join(data, '.claude.json')
  locked(file, () => {
    const j = readConfig(data)
    if (!j || j.hasCompletedOnboarding) return
    const tmp = path.join(data, `.claude.json.${process.pid}.tmp`)
    fs.writeFileSync(tmp, JSON.stringify({ theme: 'dark', ...j, hasCompletedOnboarding: true }, null, 2), { mode: 0o600 })
    replaceFile(tmp, file)
  })
}

const why = (out: string, code: number | null) => {
  if (code === null) return `No code within ${LOGIN_MS / 60_000} minutes, so the sign-in was stopped.`
  if (/docker (API|daemon)|docker\.sock/i.test(out)) return 'Docker is not running. Start Colima or OrbStack, then press Sign in again.'
  const last = out.replace(/https:\/\/\S+/g, '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).at(-1)
  return last ? last.slice(0, 200) : `claude auth login exited with code ${code}.`
}

let child: ChildProcess | undefined

/** Starts the sign-in, or starts it over. set: the row's state for the hub; open: shows the claude.ai page. */
export function startContainerLogin(set: (s: ContainerLogin) => void, open: (url: string) => void, o: { run?: typeof spawn; data?: string; bin?: string } = {}): void {
  const data = o.data ?? DATA
  const old = child
  child = undefined
  old?.kill()
  // A comma would add options to --mount.
  if (data.includes(',')) { set({ signedIn: false, error: 'The container login folder has a comma in its path, so it cannot be mounted.' }); return }
  try { fs.mkdirSync(data, { recursive: true, mode: 0o700 }) } catch (err) { set({ signedIn: false, error: `Could not make ${data}: ${(err as Error).message}` }); return }
  const base = containerAccount(data)
  set({ ...base, waiting: true })
  let c: ChildProcess
  try { c = (o.run ?? spawn)(o.bin ?? dockerBin(), loginArgs(data), { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }) } catch (err) { set({ ...base, error: `docker could not start: ${(err as Error).message}` }); return }
  child = c
  let out = '', url: string | undefined
  const keep = (b: Buffer) => {
    out = (out + b.toString()).slice(-8000)
    if (!url && (url = loginUrl(out))) { set({ ...base, waiting: true, url }); open(url) }
  }
  c.stdout?.on('data', keep)
  c.stderr?.on('data', keep)
  const timer = setTimeout(() => c.kill(), LOGIN_MS)
  // error and close can both fire; a login replaced by a newer one says nothing.
  const end = (error?: string) => {
    clearTimeout(timer)
    if (child !== c) return
    child = undefined
    const now = containerAccount(data)
    if (!error && now.signedIn) try { skipFirstRun(data) } catch { /* the picker shows once more */ }
    // An old login can still be there after a failed Sign in again; the row says why either way.
    set(error ? { ...now, error } : now)
  }
  c.on('error', err => end(`docker could not start: ${err.message}`))
  c.on('close', code => end(code === 0 ? undefined : why(out, code)))
}

/** Hands the pasted code to the waiting claude auth login. */
export function sendContainerCode(code: string): string | undefined {
  if (!child?.stdin?.writable) return 'No container sign-in is waiting for a code. Press Sign in first.'
  if (!okCode(code)) return 'That does not look like the code from the claude.ai page.'
  child.stdin.write(code + '\n')
  return undefined
}
