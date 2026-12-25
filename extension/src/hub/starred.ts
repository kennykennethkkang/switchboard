/**
 * Starred chats: the list in ~/.claude/switchboard/starred.json and each star's
 * digest (last prompt, newest handoff note, how to resume), read from disk and
 * hub state with no model call. Called from hub-panel.ts and brain.ts.
 */
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { withLock, writeJsonAtomic } from '../fs-utils'
import { AIS, isAi } from './ais'
import { chainBase } from './projects'
import type { AiId, HubState, StarredChat } from './types'

export type Star = { sessionId: string; ai: AiId; nemotron?: string; name: string; cwd: string; starredAt: number }

const FILE = path.join(os.homedir(), '.claude', 'switchboard', 'starred.json')
const HANDOFFS = path.join(os.homedir(), '.claude', 'handoffs')
const NOTE_MAX = 300

export function readStarred(): Star[] {
  try {
    const list = JSON.parse(fs.readFileSync(FILE, 'utf8'))
    return Array.isArray(list) ? list.filter(s => typeof s?.sessionId === 'string' && isAi(s.ai)) : []
  } catch { return [] }
}

export function saveStar(star: Omit<Star, 'starredAt'>, on: boolean, now = Date.now()): void {
  withLock(`${FILE}.lock`, () => writeJsonAtomic(FILE, toggleStar(readStarred(), star, on, now)))
}

export function toggleStar(list: Star[], s: Omit<Star, 'starredAt'>, on: boolean, now = Date.now()): Star[] {
  const rest = list.filter(x => x.sessionId !== s.sessionId)
  return on ? [...rest, { ...s, starredAt: list.find(x => x.sessionId === s.sessionId)?.starredAt ?? now }] : rest
}

/** The newest handoff note per session id, named <stamp>-<first 8 of the id>.md. */
export async function newestNotes(ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  if (!ids.length) return out
  const projects = await fs.promises.readdir(HANDOFFS).catch(() => [] as string[])
  const files = (await Promise.all(projects.map(async p => (await fs.promises.readdir(path.join(HANDOFFS, p)).catch(() => [] as string[])).map(n => path.join(HANDOFFS, p, n))))).flat()
  for (const id of ids) {
    let best: { file: string; mtime: number } | undefined
    for (const file of files) {
      if (!file.endsWith(`-${id.slice(0, 8)}.md`)) continue
      const st = await fs.promises.stat(file).catch(() => undefined)
      if (st && (!best || st.mtimeMs > best.mtime)) best = { file, mtime: st.mtimeMs }
    }
    if (best) out[id] = await fs.promises.readFile(best.file, 'utf8').catch(() => '')
  }
  return out
}

/** chains: chains.json, for a star whose chat is no longer listed. */
export function starredRows(list: Star[], state: HubState, notes: Record<string, string>, chains: Record<string, string> = {}): StarredChat[] {
  return list.map(s => {
    const chat = state.chats.find(c => c.sessionId === s.sessionId)
    const live = state.live.find(l => l.sessionId === s.sessionId)
    const note = notes[s.sessionId]?.slice(0, NOTE_MAX) || undefined
    return {
      sessionId: s.sessionId, ai: s.ai, nemotron: chat?.nemotron ?? s.nemotron, name: chat?.name ?? s.name, cwd: chat?.cwd || s.cwd, starredAt: s.starredAt,
      live: chat?.live ?? false, chain: chat?.chain ?? chainBase(chat?.name ?? s.name) ?? chains[s.sessionId],
      digest: { lastPrompt: live?.prompt, note, resume: AIS[s.ai].resumeCommand(s.sessionId, s.ai === 'codex' ? chat?.nemotron ?? s.nemotron : undefined), updatedAt: chat?.updatedAt },
    }
  })
}
