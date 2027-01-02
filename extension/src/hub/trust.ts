/**
 * Marks a chat's folder trusted in ~/.claude.json before Switchboard starts Claude there, so no
 * trust prompt holds a chat that nobody is watching. Never for the home folder or the root, nor outside a trusted window's workspace.
 */
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { execFileSync } from 'child_process'
import { writeJsonAtomic } from '../hook-entries'
import { DATA, readContainerJson, writeContainerJson } from './devcontainer'
import { gitProblem } from './git-dir'
import { readWindows } from './dev'
import { createLogger } from '../logger'

const log = createLogger('Trust')

/**
 * Who vouches for a folder: this window's folders while VS Code trusts its workspace, and others, the workspaces of
 * other live windows that say they are trusted (trustedWindowRoots). A folder outside all of them is never trusted.
 */
export type TrustGuard = { trusted: boolean; roots: string[]; others?: string[]; ask?: boolean }

/** The workspaces of live Switchboard windows whose discovery file says VS Code trusts them. */
export const trustedWindowRoots = (dir?: string) => readWindows(dir).filter(w => w.trusted === true).map(w => w.workspace)

const git = (dir: string, ...args: string[]) => {
  const bad = gitProblem(dir)
  if (bad) throw new Error(bad)
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 3000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n')
}
const revParse = (dir: string, ...what: string[]) => git(dir, 'rev-parse', '--path-format=absolute', ...what)
/** A repo's main checkout and worktrees by its own list, which a forged .git file or a core.worktree cannot join. */
const worktrees = (repo: string) => git(repo, 'worktree', 'list', '--porcelain').filter(l => l.startsWith('worktree ')).map(l => path.resolve(l.slice('worktree '.length)))

/** A folder's repository, as its real git common dir (a worktree shares its main checkout's); none outside git or on a failure. */
function commonDir(dir: string): string | undefined {
  try { return fs.realpathSync(revParse(dir, '--git-common-dir')[0]) } catch { return undefined }
}

/**
 * The folder Claude keys trust on: a repo's root (a worktree's main checkout), else the folder itself.
 * git through execFile, no shell; any failure is the folder.
 */
function trustKey(dir: string) {
  try {
    const [common, top] = revParse(dir, '--git-common-dir', '--show-toplevel')
    // A submodule's common dir is inside its parent's .git/modules: its own top level then.
    return { key: fs.realpathSync(path.basename(common) === '.git' ? path.dirname(common) : top), top }
  } catch { return { key: dir, top: dir } }
}

/** The real folder, when it is one of the roots or below one; symlinks resolved on both sides, so none leads out. */
function insideRoots(cwd: string, roots: string[]): string | undefined {
  const dir = fs.realpathSync(cwd)
  for (const r of roots) {
    let root: string
    try { root = fs.realpathSync(r) } catch { continue }
    const rel = path.relative(root, dir)
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) return dir
  }
  return undefined
}

/**
 * A root vouches for the key when the key is inside it, or both are the same repository (same git common dir): a
 * window on a repo subfolder or a worktree vouches for the repo root. A nested repo or submodule has its own, so never.
 */
function vouched(key: string, roots: string[]): boolean {
  if (insideRoots(key, roots)) return true
  const mine = commonDir(key)
  return !!mine && roots.some(r => commonDir(r) === mine)
}

/**
 * Claude Code's own lock on the file (proper-lockfile: a <file>.lock folder, stale after 10s untouched), held for fn.
 * Waits up to about a second, then throws: the launch goes on and Claude asks itself.
 */
export function locked(file: string, fn: () => void): void {
  const lock = `${file}.lock`
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(lock); break } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      // Every pass counts, so a lock that cannot be cleared still gives up.
      if (i >= 40) throw new Error(`${lock} held`)
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 10_000) { fs.rmdirSync(lock); continue } } catch { /* gone, or not ours to clear: wait */ }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25)
    }
  }
  try { fn() } finally { try { fs.rmdirSync(lock) } catch { /* gone already */ } }
}

function trustedFolder(cwd: string, guard: TrustGuard, home: string) {
  if (guard.ask) return
  const real = fs.realpathSync(cwd), { key, top } = trustKey(real)
  const roots = [...(guard.trusted ? guard.roots : []), ...guard.others ?? []]
  if (!vouched(key, roots)) return
  const user = fs.realpathSync(home)
  if (key === user || key === path.parse(key).root) return
  return { key, real, top, user, roots }
}

/** The folders Codex's own config.toml marks untrusted, as a table, an inline table or a dotted key. */
function codexUntrusted(home: string): string[] {
  const file = path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'config.toml')
  const toml = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/^\s*#.*$/gm, '') : ''
  const marks = toml.split('untrusted').length - 1
  if (!marks) return []
  if (toml.length > 64_000) throw new Error('Codex config too large to read for untrusted folders')
  const keys = [...toml.matchAll(/("(?:[^"\\\n]|\\.)*"|'[^'\n]*')(?=\s*[\].=](?:(?!trust_level|\n\s*\[|\})[^])*trust_level\s*=\s*["']untrusted["'])/g)]
  // One spelled another way: ask rather than guess which folder it names.
  if (keys.length < marks) throw new Error('An untrusted folder in the Codex config could not be read')
  return keys.map(([, k]) => k[0] === "'" ? k.slice(1, -1) : JSON.parse(k) as string)
}

/** The folder as the disk spells it, so a config key in another case or through a link still matches. */
const onDisk = (dir: string) => { try { return fs.realpathSync.native(dir) } catch { return dir } }

/**
 * Codex keys trust on the working folder and git top, including a worktree's own top. The key being vouched for says
 * nothing about those two, so each must be inside a root or in a worktree the repo lists.
 */
export function codexTrust(cwd: string, guard: TrustGuard, home = os.homedir()): string | undefined {
  try {
    const trusted = trustedFolder(cwd, guard, home)
    if (!trusted) return
    const { key, real, user, roots } = trusted, top = fs.realpathSync(trusted.top)
    if (!insideRoots(real, [top])) return
    const off = codexUntrusted(home).map(onDisk)
    // A no on the main checkout covers its worktrees.
    if ([real, top, key].some(d => off.includes(onDisk(d)))) return
    const known = insideRoots(top, roots) || worktrees(key).includes(top)
    const dirs = [...new Set([path.resolve(cwd), real, top])].filter(d => known || insideRoots(d, roots))
    if (!dirs.length) return
    if (dirs.some(d => /[\x00-\x1f\x7f\ud800-\udfff]/u.test(d) || insideRoots(user, [d]))) return
    // A dotted config key would split on dots in the folder name.
    return 'projects={' + dirs.map(d => JSON.stringify(d) + '={trust_level="trusted"}').join(',') + '}'
  } catch { return undefined }
}

/**
 * Never throws: a launch goes on untrusted rather than not at all, and Claude asks itself. Writes only for a trusted
 * workspace and a folder it vouches for: a trusted folder runs its own .claude hooks with nobody watching. A file it cannot read is left alone.
 */
export function trustFolder(cwd: string, guard: TrustGuard, file = path.join(os.homedir(), '.claude.json'), home = os.homedir()): void {
  try {
    const dir = trustedFolder(cwd, guard, home)?.key
    if (!dir) return
    const box = file === path.join(DATA, '.claude.json')
    const write = box ? writeContainerJson : writeJsonAtomic
    const read = () => (box ? readContainerJson(file) : JSON.parse(fs.readFileSync(file, 'utf8'))) as { projects?: Record<string, Record<string, unknown>> }
    if (read().projects?.[dir]?.hasTrustDialogAccepted === true) return
    // Every live chat rewrites this file: read again under Claude's lock, right before the write.
    locked(file, () => {
      const j = read()
      if (j.projects?.[dir]?.hasTrustDialogAccepted === true) return
      write(file, { ...j, projects: { ...j.projects, [dir]: { ...j.projects?.[dir], hasTrustDialogAccepted: true } } })
    })
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log.warn(`Could not trust ${cwd}:`, err)
  }
}
