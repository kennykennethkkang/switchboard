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
/** Quick, Standard and Deep lead the message with their level; Auto leaves it as typed. */
export const withDepth = (text: string, depth: Depth) => (depth === 'auto' ? text : `${depth[0].toUpperCase()}${depth.slice(1)} level: ${text}`)
export const withoutDepth = (text: string) => text.replace(/^(quick|standard|deep) level:\s*/i, '')

/** The Research window's folder. */
export const isResearchPath = (path?: string) => !!path && /[\\/]Documents[\\/]Research[\\/]?$/i.test(path)
/** New chat starts as research on the Research page and in the Research window. */
export const startsAsResearch = (page: string, openPath?: string) => page === 'research' || isResearchPath(openPath)

export type LiveDraft = { sessionId: string; text: string; at: number; title: string; chat: string; now?: ResearchRow }

/** Drafts still being written, newest first, each matched to its chat. A draft whose report is saved, or whose chat is gone, drops off. */
export function liveDrafts(hub: Pick<HubState, 'researchDrafts' | 'research' | 'chats' | 'progress'>, now = Date.now()): LiveDraft[] {
  const rows = researchNow(hub, now)
  return (hub.researchDrafts ?? []).flatMap(d => {
    const chat = hub.chats.find(c => c.sessionId === d.sessionId)
    const p = hub.progress.find(x => x.sessionId === d.sessionId)
    // A chat killed without SessionEnd leaves its draft for up to 2 h: show only drafts of live or working chats.
    if (!(chat?.live || p?.state === 'working') || !d.text.trim()) return []
    if (hub.research?.some(r => r.sessionId === d.sessionId && r.at >= d.at)) return []
    const ask = p?.asked?.[0]?.replace(/\s+/g, ' ').trim()
    const title = p?.question?.trim() || (ask && withoutDepth(ask)) || chat?.name || 'Research'
    const row = rows.find(r => r.sessionId === d.sessionId)
    return [{ sessionId: d.sessionId, text: d.text, at: d.at, title, chat: chat?.name || title, ...(row ? { now: row } : {}) }]
  })
}

/** How many sections the draft has so far, for the screen reader line. */
export const sectionsOf = (text: string) => (text.match(/^##\s+\S/gm) ?? []).length
