/** The chats open in each window, kept on disk, so a crash or restart brings them back instead of dropping them from every list. */
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { isRecord, readJsonOr, tryLock } from '../fs-utils'

/** busy: mid-turn, asking or running jobs, so it needs a prompt to go on. */
export type OpenChat = { sessionId: string; cwd: string; ai?: 'codex'; busy?: true }
/** clean: the window closed by itself, so its chats were meant to end. */
type OpenFile = { at: number; chats: OpenChat[]; clean?: true }

export const RESTARTED = 'Switchboard: this computer restarted, or VS Code closed, and cut this chat off. Continue where you stopped. Subagents, background jobs and dev servers from before are gone, and temp files may be too: start again only what you still need. If a question was open, ask it again.'

/** How long a cut-off chat waits for its window to open. */
export const KEEP_MS = 7 * 24 * 60 * 60_000
// A resumed chat needs a while to show as live.
export const BACK_MS = 10 * 60_000
// A normal restart closes the windows first.
const RESTART_MS = 30 * 60_000

export function readOpen(file: string): OpenFile | undefined {
  const f = readJsonOr(file)
  if (!isRecord(f) || typeof f.at !== 'number' || !Array.isArray(f.chats)) return undefined
  const chats = (f.chats as OpenChat[]).filter(c => typeof c?.sessionId === 'string' && typeof c.cwd === 'string')
  return { at: f.at, chats, ...(f.clean === true ? { clean: true } : {}) }
}

/** The chats a crash or a restart took down; none when the window was closed by hand. */
export function cutOff(f: OpenFile | undefined, now = Date.now(), boot = now - os.uptime() * 1000): OpenChat[] {
  if (!f || now - f.at > KEEP_MS) return []
  return f.clean && !(f.at < boot && boot - f.at < RESTART_MS) ? [] : f.chats
}

const claimFile = (dir: string, id: string) => path.join(dir, 'reopened', id.replace(/[^\w-]/g, '_'))
/** One window resumes a chat that several had open: a mark stands unless it is from before at, when they last saved it. False when another's stands, undefined when none could be written. */
export const claimReopen = (dir: string, id: string, at: number): boolean | undefined => {
  const file = claimFile(dir, id), now = Date.now()
  if (tryLock(file, now - at, now)) return true
  // A mark from before at is nobody's claim: this one could not be written.
  try { return fs.statSync(file).mtimeMs > at ? false : undefined } catch { return undefined }
}

/** A time past the chat's mark. Windows stamps files with a finer clock than Date.now, which can read a little behind. */
export const afterMark = (dir: string, id: string) => Math.max(Date.now(), fs.statSync(claimFile(dir, id), { throwIfNoEntry: false })?.mtimeMs ?? 0) + 1

/** Folders of cut-off chats that are not back yet, from every window's files: their worktrees hold unfinished work. */
export function waitingFolders(dir: string): string[] {
  let names: string[]
  try { names = fs.readdirSync(dir) } catch { return [] }
  const waits = (id: string, at: number) => {
    if (Date.now() - at > KEEP_MS) return false
    try { const back = fs.statSync(claimFile(dir, id)).mtimeMs; return back <= at || Date.now() - back < BACK_MS } catch { return true }
  }
  return names.flatMap(n => {
    const file = path.join(dir, n)
    if (/^open-\w+\.json$/.test(n)) { const f = readOpen(file); return cutOff(f).flatMap(c => waits(c.sessionId, f!.at) ? [c.cwd] : []) }
    if (!/^retries-\w+\.json$/.test(n)) return []
    const r = readJsonOr(file)
    return isRecord(r) ? Object.entries(r).flatMap(([id, v]) => isRecord(v) && v.restarted && typeof v.cwd === 'string' && typeof v.at === 'number' && waits(id, v.at) ? [v.cwd] : []) : []
  })
}
