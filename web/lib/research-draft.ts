// Research flow pieces: the depth prefix, when New chat starts as research, and live report drafts.
import type { HubState } from './hub-types'
import { researchNow, type ResearchRow } from './research-now'

export const DEPTHS = [
  ['auto', 'Auto', 'Picks the depth from the question.'],
  ['quick', 'Quick', 'A short answer from a few sources.'],
  ['standard', 'Standard', 'A full report from a dozen or so sources.'],
  ['deep', 'Deep', 'Many sources and several researchers. Takes longer.'],
] as const
export type Depth = (typeof DEPTHS)[number][0]
export const TIMES = [5, 15, 30, 60] as const
export type Minutes = (typeof TIMES)[number]
/** Quick, Standard and Deep lead the message with their level; Auto leaves it as typed. */
export const withDepth = (text: string, depth: Depth) => (depth === 'auto' ? text : `${depth[0].toUpperCase()}${depth.slice(1)} level: ${text}`)
export const withTime = (text: string, minutes: Minutes, now = new Date()) => {
  const finish = new Date(now)
  finish.setMinutes(finish.getMinutes() + minutes)
  const time = `${String(finish.getHours()).padStart(2, '0')}:${String(finish.getMinutes()).padStart(2, '0')}`
  return `Time budget: ${minutes} min (finish by ${time}). ${text}`
}
export const withoutDepth = (text: string) => {
  for (let i = 0; i < 2; i++) text = text.replace(/^(?:(?:quick|standard|deep) level:|Time budget: \d+ min \(finish by \d{2}:\d{2}\)\.)\s*/i, '')
  return text
}

/** New chat starts as research only on the Research page. */
export const startsAsResearch = (page: string) => page === 'research'

export type LiveDraft = { sessionId: string; text: string; at: number; title: string; chat: string; now?: ResearchRow }

// Same folder as RESEARCH_ROOT in extension/src/hub/research.ts.
const inResearch = (cwd?: string) => !!cwd && /[\\/]Documents[\\/]Research(?:[\\/]|$)/.test(cwd)

/** Drafts still being written, newest first, each matched to its chat. A draft whose report is saved, or whose chat is gone, drops off.
 *  A Research-space chat shows from its first search, with empty text until it writes. */
export function liveDrafts(hub: Pick<HubState, 'researchDrafts' | 'research' | 'chats' | 'progress'>, now = Date.now()): LiveDraft[] {
  const rows = researchNow(hub, now)
  const drafts = (hub.researchDrafts ?? []).filter(d => d.text.trim())
  const starting = rows.filter(r => r.live && !drafts.some(d => d.sessionId === r.sessionId) && inResearch(hub.progress.find(p => p.sessionId === r.sessionId)?.cwd))
    .map(r => ({ sessionId: r.sessionId, text: '', at: r.at }))
  return [...drafts, ...starting].sort((a, b) => b.at - a.at).flatMap(d => {
    const chat = hub.chats.find(c => c.sessionId === d.sessionId)
    const p = hub.progress.find(x => x.sessionId === d.sessionId)
    // A chat killed without SessionEnd leaves its draft for up to 2 h: show only drafts of live or working chats.
    if (!(chat?.live || p?.state === 'working')) return []
    if (hub.research?.some(r => r.sessionId === d.sessionId && r.at >= d.at)) return []
    const ask = p?.asked?.[0]?.replace(/\s+/g, ' ').trim()
    const title = p?.question?.trim() || (ask && withoutDepth(ask)) || chat?.name || 'Research'
    const row = rows.find(r => r.sessionId === d.sessionId)
    return [{ sessionId: d.sessionId, text: d.text, at: d.at, title, chat: chat?.name || title, ...(row ? { now: row } : {}) }]
  })
}

/** How many sections the draft has so far, for the screen reader line. */
export const sectionsOf = (text: string) => (text.match(/^##\s+\S/gm) ?? []).length
