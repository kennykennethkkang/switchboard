/**
 * The stuck check's reads: one ps for every chat, job output file times, and the transcript lines that say a job ended.
 * hub-panel.ts calls sampleStuck every 30 s while a chat works, and stopStuck for Stop process and for Stop on a run in Live.
 */
import { execFile } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { codexRoots, isCodexCommand, type CodexPid } from './ais'
import { hub } from './hub-service'
import { finishedJobs } from './progress'
import { readChats } from './sessions'
import { listServers } from './local'
import { STUCK, detect, newWatch, parsePs, stopTarget, stopTree, type Proc } from './stuck'
import type { ChatProgress, StuckItem } from './types'

const ps = (now: number) => new Promise<Proc[]>((resolve, reject) =>
  execFile('ps', ['-A', '-o', 'pid,ppid,pcpu,rss,etime,command'], { timeout: 5000, maxBuffer: 16 << 20 }, (err, out) => (err ? reject(err) : resolve(parsePs(String(out), now)))))

/** The last ps run's time and the running total, for the log. */
export const psCost = { runs: 0, ms: 0, lastMs: 0 }
const watch = newWatch()

// Claude Code keeps a chat's task output under <tmp>/claude-<uid>/<project slug>/<session>/tasks and its transcripts under
// ~/.claude/projects/<slug>; the slug is the folder the chat started in, which a subfolder cwd may not match, so the session finds it.
const TMP = path.join(process.platform === 'darwin' ? '/private/tmp' : os.tmpdir(), `claude-${process.getuid?.() ?? ''}`)
const PROJECTS = path.join(os.homedir(), '.claude', 'projects')
const slug = (p: string) => p.replace(/[^a-zA-Z0-9]/g, '-')
const dirs = new Map<string, string | undefined>()
function sessionDir(root: string, cwd: string, session: string, leaf: string): string | undefined {
  const k = `${root}\n${session}`
  if (dirs.has(k)) return dirs.get(k)
  const named = path.join(root, slug(cwd))
  let hit: string | undefined
  if (fs.existsSync(path.join(named, leaf))) hit = named
  else { try { hit = fs.readdirSync(root).map(d => path.join(root, d)).find(d => fs.existsSync(path.join(d, leaf))) } catch { /* none */ } }
  if (hit) dirs.set(k, hit)
  return hit
}

// Transcripts are read from where the last read stopped, so a long chat costs only its new lines.
const tails = new Map<string, { at: number; ids: Set<string> }>()
function endedIn(file: string): Set<string> {
  const t = tails.get(file) ?? { at: 0, ids: new Set<string>() }
  tails.set(file, t)
  try {
    const size = fs.statSync(file).size
    if (size <= t.at) return t.ids
    const fd = fs.openSync(file, 'r')
    try {
      const buf = Buffer.alloc(size - t.at)
      fs.readSync(fd, buf, 0, buf.length, t.at)
      const text = buf.toString('utf8'), cut = text.lastIndexOf('\n') + 1
      t.at += Buffer.byteLength(text.slice(0, cut))
      for (const id of finishedJobs(text.slice(0, cut))) t.ids.add(id)
    } finally { fs.closeSync(fd) }
  } catch { /* gone or unreadable: nothing ended there */ }
  return t.ids
}

/** Claude Code ends a background shell's output file with "[exited with code N]"; a subagent gone by then has no notice to read. */
export function exited(file: string): boolean {
  try {
    const fd = fs.openSync(file, 'r')
    try {
      const size = fs.fstatSync(fd).size, buf = Buffer.alloc(Math.min(size, 256))
      fs.readSync(fd, buf, 0, buf.length, size - buf.length)
      return /\[exited with code -?\d+\]\s*$/.test(buf.toString('utf8'))
    } finally { fs.closeSync(fd) }
  } catch { return false }
}

function jobFacts(all: ChatProgress[], now: number) {
  const outAt = new Map<string, number | undefined>(), finished = new Set<string>()
  for (const p of all) for (const j of [...(p.jobs ?? []), ...(p.subJobs ?? [])]) {
    // Only jobs old enough to count; the rest cost nothing.
    if (now - j.startedAt < STUCK.jobQuietMs) continue
    const tmp = j.task ? sessionDir(TMP, p.cwd, p.sessionId, path.join(p.sessionId, 'tasks')) : undefined
    const out = tmp && path.join(tmp, p.sessionId, 'tasks', `${j.task}.output`)
    try { outAt.set(j.id, out ? fs.statSync(out).mtimeMs : undefined) } catch { outAt.set(j.id, undefined) }
    const proj = sessionDir(PROJECTS, p.cwd, p.sessionId, `${p.sessionId}.jsonl`)
    const file = proj && (j.agent ? path.join(proj, p.sessionId, 'subagents', `agent-${j.agent}.jsonl`) : path.join(proj, `${p.sessionId}.jsonl`))
    if ((file && endedIn(file).has(j.id)) || (out && exited(out))) finished.add(j.id)
  }
  return { outAt, finished }
}

/** Every stuck item now; the ps part is skipped when ps fails. */
export async function sampleStuck(now = Date.now()): Promise<StuckItem[]> {
  const s = hub.get()
  const t = performance.now()
  const procs = await ps(now).catch(() => undefined)
  psCost.lastMs = performance.now() - t
  psCost.runs++
  psCost.ms += psCost.lastMs
  const facts = jobFacts(s.progress, now)
  hub.endSubJobs(facts.finished)
  return detect({ progress: hub.get().progress, chats: s.chats, procs, ...facts }, watch, now)
}

// VS Code and its helpers, never stopped whatever the tree says.
export const EDITOR = /Visual Studio Code|Code Helper|Code - Insiders|Cursor Helper|Windsurf Helper|Antigravity Helper|VSCodium Helper|\bElectron\b/

// A Codex started by hand runs the commands of every such chat in one server.
const codexServer = (command: string) => isCodexCommand(command) && /\sapp-server\b/.test(command)

/** Stops only the process the id names, found again under its chat's claude or Codex (codex: the recorded ones) with the same start time. A string is why not. */
export async function stopStuck(sessionId: string, id: string, codex: CodexPid[] = []): Promise<string | undefined> {
  const target = stopTarget(hub.get(), sessionId, id)
  if (!target) return 'there is no process left to stop'
  // Read fresh: the cached chat row may be minutes old and its pid reused.
  const [claude, procs, servers] = await Promise.all([readChats().catch(() => []), ps(Date.now()), listServers(true).catch(() => [])])
  const chats = [...claude, ...codexRoots(hub.get().chats.filter(c => c.ai === 'codex'), codex, procs)]
  const chat = chats.find(c => c.sessionId === sessionId && c.live)
  if (!chat?.pid) return 'that chat is not running'
  const guard = new Set([process.pid, process.ppid, ...chats.map(c => c.pid), ...servers.filter(s => s.port === 3000).map(s => s.pid), ...procs.filter(p => EDITOR.test(p.command) || codexServer(p.command)).map(p => p.pid)])
  const r = await stopTree(target, chat.pid, guard, {
    list: () => ps(Date.now()),
    kill: (pid, sig) => process.kill(pid, sig),
    wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
  })
  return r.problem
}
