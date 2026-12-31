/** Goal and Autopilot loops: what a running one has done, and the ended ones in ~/.claude/switchboard/loop-ends.json. */
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { isRecord, readJsonOr, withLock, writeJsonAtomic } from '../fs-utils'
import { redact } from './brain'
import { AUTOPILOT_DIR, runFile } from './indefinite'
import type { ChatProfile, ChatProgress, ChatRow, LoopEnd, LoopItem, LoopNow } from './types'

const FILE = path.join(os.homedir(), '.claude', 'switchboard', 'loop-ends.json')
const KEEP = 20, KEEP_MS = 30 * 24 * 3_600_000
const MAX_ITEMS = 40, MAX_TEXT = 300, MAX_BYTES = 200_000

const line = (v: unknown) => typeof v === 'string' && v.trim() ? redact(v.replace(/\s+/g, ' ').trim()).slice(0, MAX_TEXT) : undefined
const lines = (v: unknown) => (Array.isArray(v) ? v : []).slice(0, MAX_ITEMS).flatMap(x => line(x) ?? [])

/** A run's file as the chat wrote it; anything of the wrong shape is left out. */
export function parseRun(raw: unknown): LoopNow | undefined {
  if (!isRecord(raw) || Array.isArray(raw)) return undefined
  const items = (Array.isArray(raw.items) ? raw.items : []).slice(-MAX_ITEMS).flatMap((i): LoopItem[] => {
    const text = isRecord(i) ? line(i.text) : undefined, check = isRecord(i) ? line(i.check) : undefined, see = isRecord(i) ? line(i.see) : undefined
    return text && isRecord(i) && typeof i.kept === 'boolean' ? [{ text, kept: i.kept, ...(check ? { check } : {}), ...(see ? { see } : {}) }] : []
  })
  const checks = line(raw.checks), now = line(raw.now)
  return { ...(now ? { now } : {}), ...(Number.isInteger(raw.rounds) && (raw.rounds as number) > 0 ? { rounds: raw.rounds as number } : {}), items, ...(checks ? { checks } : {}), you: lines(raw.you) }
}

/** The file of the run that began at since, in the chat's folder or the nearest parent with one (a worktree has its own and never takes the project's).
 * A chat on an older usage-meter ends in last-run.json, so the newer of the two counts; one an earlier run left is skipped. */
export function readRun(cwd: string, since: number): LoopNow | undefined {
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    const files = [runFile(since), 'last-run.json'].map(name => path.join(dir, AUTOPILOT_DIR, name)).flatMap(file => {
      try {
        const st = fs.statSync(file)
        return st.mtimeMs >= since && st.size <= MAX_BYTES ? [{ file, at: st.mtimeMs }] : []
      } catch { return [] }
    }).sort((a, b) => b.at - a.at)
    for (const { file } of files) {
      const run = parseRun(readJsonOr(file))
      if (run) return run
    }
    if (path.dirname(dir) === dir || /[\\/]\.claude[\\/]worktrees[\\/][^\\/]+$/.test(dir)) return undefined
  }
}

const STILL_MS = 6 * 3_600_000
/** Whether Autopilot or a goal is at work in a live chat. A usage pause ends within five hours, so one still for six is a loop left on. */
export const runsAtWork = (chats: Pick<ChatRow, 'sessionId' | 'live' | 'status' | 'statusAt' | 'updatedAt'>[], profileOf: (id: string) => ChatProfile | undefined, now: number): boolean =>
  chats.some(c => c.live && (c.status === 'busy' || now - (c.statusAt ?? c.updatedAt ?? now) < STILL_MS) && !!profileOf(c.sessionId)?.indefinite)

/** Each live chat on Autopilot with a run file. */
export function liveRuns(chats: Pick<ChatRow, 'sessionId' | 'cwd' | 'live'>[], profileOf: (id: string) => ChatProfile | undefined): Record<string, LoopNow> {
  return Object.fromEntries(chats.flatMap(c => {
    const p = c.live ? profileOf(c.sessionId) : undefined
    const run = p?.indefinite && p.budget?.autopilot ? readRun(c.cwd, p.indefinite) : undefined
    return run ? [[c.sessionId, run]] : []
  }))
}

const testLine = (p?: ChatProgress) => {
  const t = p?.tests
  return t && `${t.command}: ${t.ok ? 'passed' : 'failed'}${t.total !== undefined ? ` (${t.total - (t.failed ?? 0)} of ${t.total})` : ''}`
}

/** The card's data: the run file, else the standup and newest test run of the chat's last message. undefined when no loop was on. */
export function loopEnd(d: { sessionId: string; usage?: string; reason?: string }, chat: { name?: string; cwd: string }, profile: ChatProfile | undefined, progress: ChatProgress | undefined, now = Date.now()): LoopEnd | undefined {
  const on = profile?.indefinite
  if (on === undefined) return undefined
  const kind = profile?.budget?.autopilot ? 'autopilot' : 'goal'
  const run = kind === 'autopilot' ? readRun(chat.cwd, on) : undefined
  const said = progress?.report, checks = run?.checks ?? line(testLine(progress))
  return {
    id: `${d.sessionId}-${on}`, sessionId: d.sessionId, name: chat.name || d.sessionId.slice(0, 8), cwd: chat.cwd, kind, startedAt: on, endedAt: now,
    ...(d.usage ? { usage: d.usage } : {}), ...(line(d.reason) ? { reason: line(d.reason) } : {}), ...(run?.rounds ? { rounds: run.rounds } : {}),
    items: run ? run.items : lines(said?.done).map(text => ({ text, kept: true })), ...(checks ? { checks } : {}), you: run ? run.you : lines(said?.you),
  }
}

export function readLoopEnds(file = FILE, now = Date.now()): LoopEnd[] {
  const list = readJsonOr(file)
  return Array.isArray(list) ? list.filter((e): e is LoopEnd => isRecord(e) && typeof e.id === 'string' && Array.isArray(e.items) && Array.isArray(e.you) && typeof e.endedAt === 'number' && now - e.endedAt < KEEP_MS) : []
}

const change = (f: (list: LoopEnd[]) => LoopEnd[], file: string) => withLock(`${file}.lock`, () => writeJsonAtomic(file, f(readLoopEnds(file))))
export const saveLoopEnd = (e: LoopEnd, file = FILE) => change(list => [e, ...list.filter(x => x.id !== e.id)].slice(0, KEEP), file)
/** Changes a kept end; one that is gone stays gone. */
export const updateLoopEnd = (e: Pick<LoopEnd, 'id'> & Partial<LoopEnd>, file = FILE) => change(list => list.map(x => x.id !== e.id ? x : { ...x, ...e,
  ...(e.items ? { items: e.items.map((i, n) => x.items[n]?.review ? { ...i, review: x.items[n].review } : i) } : {}) }), file)
export const reviewItem = (id: string, n: number, review: LoopItem['review'], file = FILE) => change(list => list.map(e => e.id === id ? { ...e, items: e.items.map((i, at) => at === n ? { ...i, review } : i) } : e), file)
