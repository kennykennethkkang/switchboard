/** The Notifications list: what needs you from live state, then news, and what your own presses did. */
import { isOut, offIds, waitsFor, withoutLater } from '../../extension/src/hub/later'
import { liveChats, projectName } from './archive'
import { isClosing } from './approve'
import { orderQueue, type Kind } from './home-focus'
import type { HubState, News } from './hub-types'
import { ago } from './look'
import type { Said } from './said'
import { isShipId } from './ship-list'
import { plainStuck } from './stuck'

export type Topic = 'ask' | 'done' | 'stuck' | 'signin' | 'report'
export type Group = 'needs' | 'new' | 'earlier'
export type Next = 'Answer' | 'Check it' | 'Open chat' | 'Read report' | 'Sign in again' | 'Open Ship' | 'Open Usage'
export type Notice = {
  /** A need keeps its chat's news id, so the pick holds when one turns into the other. */
  id: string; group: 'needs' | 'news'; topic: Topic; title: string; text: string; project?: string; at?: number; next: Next
  chat?: string; research?: string
  /** What the need is, and how many more things the same chat waits for. */
  need?: Kind; also?: number
  read?: boolean; n?: number; was?: { text: string; at: number }[]
}
export type Did = Said & { at: number }

export const TOPICS: [Topic, string][] = [['ask', 'Questions'], ['done', 'Finished'], ['stuck', 'Problems'], ['signin', 'Sign-ins'], ['report', 'Reports']]
const OF_NEED: Record<Kind, Topic> = { signin: 'signin', question: 'ask', approve: 'done', loop: 'done', stuck: 'stuck', fail: 'stuck', offer: 'report', learn: 'report' }
const OF_NEWS: Record<News['kind'], Topic> = { ask: 'ask', done: 'done', loop: 'done', merge: 'done', stuck: 'stuck', signin: 'signin', research: 'report', day: 'report', pause: 'stuck' }

const line = (s: string) => s.replace(/\s+/g, ' ').trim()
/** A worktree chat belongs to its repo. */
const placeName = (c: { cwd: string; project?: string }) => projectName({ ...c, cwd: c.cwd.replace(/[\\/]\.claude[\\/]worktrees[\\/].*$/, '') })
export const when = (at: number, now: number) => { const a = ago(at, now); return a === 'now' ? 'just now' : `${a} ago` }

/** Sign-ins that ran out and are not back yet. */
export const signedOut = (hub: HubState): News[] => (hub.news ?? []).filter(n => isOut(n, hub))

/** Mirrors hubCounts, with one row per chat. */
export function needNotices(hub: HubState, now = Date.now()): Notice[] {
  hub = withoutLater(hub, now)
  const chats = liveChats(hub.chats, hub.archive ?? [])
  const items: { key: string; id: string; kind: Kind; sessionId?: string; at?: number; text: string; title?: string; project?: string }[] = []
  const add = (kind: Kind, id: string, text: string, rest: { sessionId?: string; at?: number; title?: string; project?: string }) => items.push({ key: `${kind}:${id}`, id, kind, text, ...rest })
  for (const { sessionId } of chats) {
    const p = hub.progress.find(x => x.sessionId === sessionId)
    const over = p?.state === 'done' || p?.ask?.questions?.some(isClosing)
    if (over) add('approve', sessionId, 'Finished. Check it, then approve.', { sessionId, at: p!.finishedAt ?? p!.at })
    else if (p?.state === 'needs-you') add('question', sessionId, p.ask?.kind === 'permission' ? 'Asks to run a command.' : line(p.question || p.ask?.questions?.[0]?.question || 'Waits for your answer.'), { sessionId, at: p.at })
  }
  for (const s of hub.stuck ?? []) add('stuck', s.id, `${plainStuck(s, now)}.`, { sessionId: s.sessionId, at: s.since })
  if (hub.repo?.ci?.conclusion === 'failure' && !isShipId(hub.repo.sessionId)) add('fail', hub.repo.sessionId, 'The checks on GitHub failed.', { sessionId: hub.repo.sessionId })
  for (const e of hub.loopEnds ?? []) if (!e.seen && e.you.length) add('loop', e.id, `${e.kind === 'goal' ? 'Goal' : 'Autopilot'} ended with ${e.you.length} ${e.you.length === 1 ? 'step' : 'steps'} for you.`, { sessionId: e.sessionId, at: e.endedAt, title: e.name, project: placeName(e) })
  for (const o of hub.researchOffers ?? []) add('offer', o.sessionId, 'A research report could settle this.', { sessionId: o.sessionId, at: o.at })
  for (const l of hub.learnReady ?? []) add('learn', l.id, `Right ${Math.round(l.after * 100)}% of the time in tests, up from ${Math.round(l.before * 100)}%.`, { title: 'A better rule to try' })

  const rows = new Map<string, Notice>()
  for (const i of orderQueue(items)) {
    const id = i.sessionId ? `chat:${i.sessionId}` : i.key, seen = rows.get(id)
    if (seen) { seen.also = (seen.also ?? 0) + 1; continue }
    const c = chats.find(x => x.sessionId === i.sessionId), n = hub.news?.find(x => x.id === id)
    rows.set(id, {
      id, group: 'needs', topic: OF_NEED[i.kind], need: i.kind, title: (c && (c.name || placeName(c))) || i.title || 'A chat', text: i.text, project: c ? placeName(c) : i.project, at: i.at, chat: i.sessionId,
      next: i.kind === 'question' ? 'Answer' : 'Check it',
      ...(n ? { was: [{ text: n.text, at: n.at }, ...n.was ?? []] } : {}),
    })
  }
  const out = signedOut(hub).map((n): Notice => ({ ...newsRow(n, hub), group: 'needs', need: 'signin' }))
  return [...rows.values(), ...out]
}

export function newsRow(n: News, hub: HubState): Notice {
  const c = hub.chats.find(x => x.sessionId === n.chat) ?? hub.archive?.find(x => x.sessionId === n.chat)
  return {
    id: n.id, group: 'news', topic: OF_NEWS[n.kind], title: n.title, text: line(n.text), project: c ? placeName(c) : n.cwd && placeName({ cwd: n.cwd }), at: n.at, chat: n.chat, research: n.research, read: n.read, n: n.n, was: n.was,
    next: n.kind === 'signin' ? 'Sign in again' : n.id.startsWith('learn:') ? 'Check it' : n.research ? 'Read report' : n.kind === 'merge' ? 'Open Ship' : n.kind === 'day' || n.kind === 'pause' ? 'Open Usage' : 'Open chat',
  }
}

export function newsNotices(hub: HubState, now = Date.now(), needs = needNotices(hub, now)): Notice[] {
  const taken = new Set(needs.map(r => r.id))
  return (hub.news ?? []).filter(n => !taken.has(n.id)).map(n => newsRow(n, hub))
}

export const clearedNotices = (news: News[], hub: HubState): Notice[] => news.map(n => newsRow(n, hub))

/** The rows he put off, the first one back on top. */
export function laterNotices(hub: HubState, now = Date.now()): (Notice & { until: number })[] {
  const off = offIds(hub, now)
  if (!off.size) return []
  return needNotices({ ...hub, later: [] }, now).filter(r => off.has(r.id)).map(r => ({ ...r, until: hub.later!.find(l => l.id === r.id)!.until })).sort((a, b) => a.until - b.until)
}

export function viewNotices(hub: HubState, now = Date.now()): Notice[] {
  hub = withoutLater(hub, now)
  const needs = needNotices(hub, now)
  return [...needs, ...newsNotices(hub, now, needs)]
}

export type PageNote = { key: string; at: number; n: Notice }
/** Unread events the hub told on the page since it loaded, newest first. The chat's need, when it has one, says what to do now. */
export const pageNotes = (hub: HubState, rows: Notice[], since: number): PageNote[] =>
  (hub.news ?? []).filter(n => n.told === 'page' && !n.read && n.at > since).sort((a, b) => b.at - a.at)
    .flatMap(e => { const n = rows.find(r => r.id === e.id); return n ? [{ key: `${e.id}:${e.at}`, at: e.at, n: e.again ? { ...n, text: `${waitsFor(e.at - e.again)}: ${n.text}` } : n }] : [] })

/** The number on Home: a chat that waits for two things counts twice. */
export const needCount = (rows: Notice[]) => rows.reduce((n, r) => n + (r.group === 'needs' ? 1 + (r.also ?? 0) : 0), 0)
/** Needs count as on Home, every other row as one. */
export const listCount = (rows: Notice[]) => needCount(rows) + rows.filter(r => r.group === 'news').length
export const unreadCount = (rows: Notice[]) => rows.filter(r => r.group === 'news' && !r.read).length

export const filterNotices = <T extends Notice>(rows: T[], f: { project?: string; topic?: Topic }) =>
  rows.filter(r => (!f.project || r.project === f.project) && (!f.topic || r.topic === f.topic))

/** seen: the ids in the order they first showed. A chat with two needs stays put after the first answer. */
export function inPlace(rows: Notice[], seen: string[]): Notice[] {
  for (const r of rows) if (!seen.includes(r.id)) seen.push(r.id)
  return [...rows].sort((a, b) => seen.indexOf(a.id) - seen.indexOf(b.id))
}

export function groupNotices(rows: Notice[]): { group: Group; title: string; rows: Notice[] }[] {
  const of = (r: Notice): Group => r.group === 'needs' ? 'needs' : !r.read ? 'new' : 'earlier'
  return ([['needs', 'Needs you'], ['new', 'New'], ['earlier', 'Earlier']] as [Group, string][]).map(([group, title]) => ({ group, title, rows: rows.filter(r => of(r) === group) })).filter(g => g.rows.length)
}

const KEEP = 30
export const didAdd = (all: Did[], d: Did): Did[] => all.some(x => x.at === d.at) ? all : [d, ...all].slice(0, KEEP)
export function didRead(raw: string | null): Did[] {
  try {
    const v: unknown = JSON.parse(raw ?? '[]')
    if (!Array.isArray(v)) return []
    return v.filter((d): d is Did => typeof d?.text === 'string' && typeof d?.at === 'number').slice(0, KEEP)
      .map(d => { const { undo, ...rest } = d; return undo && ['hub-unarchive', 'hub-news-clear', 'hub-news-read', 'hub-news-later'].includes(undo.type) ? d : rest })
  } catch { return [] }
}
export function canUndoDid(d: Did, hub: HubState): boolean {
  const u = d.undo
  if (u?.type === 'hub-unarchive') { const row = hub.archive?.find(a => a.sessionId === u.sessionId); return !!row && !row.approvedAt && !row.ended }
  if (u?.type === 'hub-news-later') return offIds(hub).has(u.id)
  if (u?.type === 'hub-news-read') return !!hub.news?.some(n => n.read && u.ids.includes(n.id))
  return u?.type === 'hub-news-clear' && u.ids.some(id => !hub.news?.some(n => n.id === id))
}
