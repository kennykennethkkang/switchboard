/** Ended Goal and Autopilot loops, kept in ~/.claude/switchboard/loop-ends.json until Kenneth has seen their card on Home. */
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { isRecord, readJsonOr, withLock, writeJsonAtomic } from '../fs-utils'
import { redact } from './brain'
import { AUTOPILOT_DIR } from './indefinite'
import type { ChatProfile, ChatProgress, LoopEnd, LoopItem } from './types'

const FILE = path.join(os.homedir(), '.claude', 'switchboard', 'loop-ends.json')
const KEEP = 10, KEEP_MS = 7 * 24 * 3_600_000
const MAX_ITEMS = 24, MAX_TEXT = 300, MAX_BYTES = 200_000

const line = (v: unknown) => typeof v === 'string' && v.trim() ? redact(v.replace(/\s+/g, ' ').trim()).slice(0, MAX_TEXT) : undefined
const lines = (v: unknown) => (Array.isArray(v) ? v : []).slice(0, MAX_ITEMS).flatMap(x => line(x) ?? [])

type Run = Pick<LoopEnd, 'rounds' | 'items' | 'checks' | 'you'>
/** last-run.json as the chat wrote it; anything of the wrong shape is left out. */
export function parseRun(raw: unknown): Run | undefined {
  if (!isRecord(raw) || Array.isArray(raw)) return undefined
  const items = (Array.isArray(raw.items) ? raw.items : []).slice(0, MAX_ITEMS).flatMap((i): LoopItem[] => {
    const text = isRecord(i) ? line(i.text) : undefined, check = isRecord(i) ? line(i.check) : undefined
    return text && isRecord(i) && typeof i.kept === 'boolean' ? [{ text, kept: i.kept, ...(check ? { check } : {}) }] : []
  })
  const checks = line(raw.checks)
  return { ...(Number.isInteger(raw.rounds) && (raw.rounds as number) > 0 ? { rounds: raw.rounds as number } : {}), items, ...(checks ? { checks } : {}), you: lines(raw.you) }
}

/** The run file in the chat's folder or the nearest parent with a new one (a worktree has its own); one an earlier run left is skipped. */
export function readRun(cwd: string, since: number): Run | undefined {
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    const file = path.join(dir, AUTOPILOT_DIR, 'last-run.json')
    try {
      const st = fs.statSync(file)
      const run = st.mtimeMs >= since && st.size <= MAX_BYTES ? parseRun(JSON.parse(fs.readFileSync(file, 'utf8'))) : undefined
      if (run) return run
    } catch { /* try the parent */ }
    if (path.dirname(dir) === dir) return undefined
  }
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
/** Changes a card that is still up; one already seen stays away. */
export const updateLoopEnd = (e: Pick<LoopEnd, 'id'> & Partial<LoopEnd>, file = FILE) => change(list => list.map(x => x.id === e.id ? { ...x, ...e } : x), file)
export const dropLoopEnd = (id: string, file = FILE) => change(list => list.filter(x => x.id !== id), file)
