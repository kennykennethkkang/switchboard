/** "While you were away" on Home: when he left and came back, and what the hub told in that time. */
import type { HubState, News } from './hub-types'
import { endCounts, endTitle } from './loop-end'
import { needNotices, newsRow, type Notice } from './notices'
import { inline } from './research'

const MIN = 60_000, GONE = 30 * MIN, NEWS_KEPT = 14 * 24 * 60 * MIN
export type Span = [left: number, back: number]
/** kept: the events shown, so a chat told something new since he came back keeps its line. */
export type Away = { spans: Span[]; kept: News[] }
export type What = 'stopped' | 'finished' | 'other'
/** when: the time to show, the bell's for a stopped chat. fact: its files, or a run's part of the limit. */
export type Line = Notice & { at: number; when: number; what: What; fact?: string }
/** ids and upTo: what Got it marks read. */
export type AwayView = { gone: number; from: number; lines: Line[]; ids: string[]; upTo: number }
export const NONE: Away = { spans: [], kept: [] }

export const comeBack = (last: number | undefined, now: number): Span | undefined => last !== undefined && now - last >= GONE ? [last, now] : undefined
export const noteDue = (last: number | undefined, now: number) => last === undefined || last > now || now - last >= MIN
export const addSpan = (a: Away, s: Span): Away => ({ ...a, spans: [...a.spans.filter(([, back]) => s[1] - back < NEWS_KEPT), s] })

/** last: the last press this device noted. */
export type Seen = { last?: number; away: Away }
/** What the device keeps after a press or after the page shows; the same object when nothing is due. */
export function step(was: Seen, what: 'press' | 'shown', now: number, hidden = false): Seen {
  if (hidden) return was
  const gone = comeBack(was.last, now)
  if (gone) return { last: now, away: addSpan(was.away, gone) }
  return what === 'press' && noteDue(was.last, now) ? { ...was, last: now } : was
}
export const gotIt = (a: Away): Away => ({ ...a, kept: [] })
/** The rows Got it was pressed on. */
export type Sent = { at: number; rows: News[] }
/** Without them, until the hub says they are read or 10 s went by without that. */
export const unsent = (hub: HubState, sent: Sent | undefined, now: number): HubState => !sent || now - sent.at > 10_000 ? hub
  : { ...hub, news: hub.news?.filter(n => n.read || !sent.rows.some(r => r.id === n.id && r.at === n.at)) }

export function awayRead(raw: string | null): Away {
  try {
    const v = JSON.parse(raw ?? 'null') as Away
    const ok = v.spans.every(s => s.length === 2 && s.every(Number.isFinite)) && v.kept.every(n => typeof n.id === 'string' && typeof n.title === 'string' && typeof n.text === 'string' && Number.isFinite(n.at))
    return ok ? { spans: v.spans, kept: v.kept } : NONE
  } catch { return NONE }
}

const inside = (a: Away, at: number) => a.spans.some(([left, back]) => at > left && at <= back)
// A question only counts as Needs you; a chat cut off by a limit asks too, and did stop.
const listed = (n: News, hub: HubState) => n.kind === 'ask' ? !!hub.progress.find(p => p.sessionId === n.chat)?.limited : n.kind !== 'signin' && n.kind !== 'day'

function rowsOf(a: Away, hub: HubState): News[] {
  const news = hub.news ?? []
  const later = a.kept.filter(k => news.some(n => n.id === k.id && !n.read && n.at > k.at && !inside(a, n.at)))
  return [...news.filter(n => !n.read && inside(a, n.at) && listed(n, hub)), ...later]
}

/** The same object when nothing changed. */
export function keepRows(a: Away, hub: HubState): Away {
  if (!hub.news) return a
  const kept = rowsOf(a, hub)
  return JSON.stringify(kept) === JSON.stringify(a.kept) ? a : { ...a, kept }
}

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0)
/** "7:52 PM", "yesterday 11:40 PM", "Jan 2, 11:40 PM". */
export function clockOf(at: number, now: number): string {
  const d = new Date(at), time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }), days = Math.round((midnight(now) - midnight(at)) / (24 * 60 * MIN))
  return days === 0 ? time : days === 1 ? `yesterday ${time}` : `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${time}`
}

const ORDER: What[] = ['stopped', 'finished', 'other']
const whatOf = (k: News['kind']): What => k === 'stuck' || k === 'ask' ? 'stopped' : k === 'done' || k === 'loop' ? 'finished' : 'other'
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const plain = (s: string) => inline(s).map(p => p.t === 'cite' ? `[${p.s}]` : p.s).join('')

/** Only a chat in its own worktree has a count of its own; the folder's count is everybody's. */
function filesOf(n: News, hub: HubState): string | undefined {
  const cwd = n.cwd ?? hub.chats.find(c => c.sessionId === n.chat)?.cwd
  const files = cwd && hub.ship?.flatMap(r => r.trees).find(t => cwd === t.id || cwd.startsWith(t.id + '/'))?.files
  return files ? `${files} ${files === 1 ? 'file' : 'files'}` : undefined
}

function lineOf(n: News, hub: HubState, needs: Notice[]): Line {
  const line: Line = { ...newsRow(n, hub), at: n.at, when: n.at, what: whatOf(n.kind), text: capital(n.text) }
  if (line.what === 'stopped') {
    const bell = needs.find(r => r.id === n.id && r.need !== 'approve')
    return { ...line, topic: 'stuck', text: bell?.text ?? line.text, when: bell?.at ?? n.at }
  }
  if (n.kind === 'done') {
    const did = (hub.progress.find(p => p.sessionId === n.chat) ?? hub.archive?.find(a => a.sessionId === n.chat))?.report?.done[0]
    return { ...line, text: did ? plain(did) : line.text, fact: filesOf(n, hub) }
  }
  const end = n.kind === 'loop' && hub.loopEnds?.find(e => e.sessionId === n.chat && Math.abs(e.endedAt - n.at) < MIN)
  if (!end) return line
  const { done } = endCounts(end)
  return { ...line, text: [endTitle(end), done].filter(Boolean).join('. '), fact: end.limitPct === undefined ? undefined : `${end.limitPct < 1 ? 'under 1' : Math.round(end.limitPct)}% of the 5 hour limit` }
}

/** None without an unread event of his time away. */
export function awayView(a: Away, hub: HubState, now = Date.now()): AwayView | undefined {
  const rows = rowsOf(a, hub)
  if (!rows.length) return undefined
  const spans = a.spans.filter(([left, back]) => rows.some(n => n.at > left && n.at <= back))
  const needs = needNotices(hub, now), lines = rows.map(n => lineOf(n, hub, needs)).sort((x, y) => ORDER.indexOf(x.what) - ORDER.indexOf(y.what) || y.when - x.when)
  const shown = rows.filter(n => hub.news!.some(x => x.id === n.id && x.at === n.at))
  return { gone: spans.reduce((t, [left, back]) => t + back - left, 0), from: spans[0][0], lines, ids: shown.map(n => n.id), upTo: Math.max(...shown.map(n => n.at)) }
}
