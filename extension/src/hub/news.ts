import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { isRecord, readJsonOr, withLock, writeJsonAtomic } from '../fs-utils'
import { redact } from './brain'
import type { HubService } from './hub-service'
import { needKeys, offIds, sameRow } from './later'
import { askText, plainText } from './progress'
import type { ChatProgress, HubState, Later, LimitPause, News } from './types'

const FILE = path.join(os.homedir(), '.claude', 'switchboard', 'news.json')
const LATER = path.join(path.dirname(FILE), 'later.json')
const HOUR = 3_600_000, KEEP = 100, KEEP_MS = 14 * 24 * HOUR
type Row = News & { cleared?: true }
const kinds: News['kind'][] = ['done', 'ask', 'stuck', 'signin', 'loop', 'merge', 'research', 'day', 'pause']

const line = (s: string) => plainText(s).replace(/\s+/g, ' ').trim()
function cut(s: string, max: number): string {
  if (s.length <= max) return s
  const space = s.lastIndexOf(' ', max - 1)
  return s.slice(0, space > 0 ? space : max - 1) + '…'
}

// A path has no spaces around its slashes ("Fix/rename settings" is a name); an id has a digit ("facade" is a word).
const idOrPath = /^(?:~|[a-z]:)?[\\/]\S|\S[\\/]\S*[\\/]\S|\b(?=[a-f]*\d)(?=\d*[a-f])[\da-f]{8,}\b|\b[\da-f]{8}-[\da-f]{4}\b|^[\da-f]{8,}$|^(?=.*\d)[\da-f]{4}(?:-[\da-f]+)*$/i

export function newsTitle(name?: string, project?: string, session?: string, asked: string[] = []): string {
  const title = line(name ?? '')
  const prompt = title.length > 100 || /^(?:<|#|you are\b|base directory for this skill)/i.test(title)
    || asked.some(p => {
      const text = line(p)
      return text === title || text.slice(0, 60).trimEnd() === title
    })
  const fallback = project && project !== session && !idOrPath.test(project) ? 'A chat in ' + line(project) : 'A chat'
  return cut(redact(!title || title === session || idOrPath.test(title) || prompt ? fallback : title), 60)
}

export function newsText(text: string, title: string): string {
  const clean = redact(text).replace(/^[ \t]*(?:`{3,}|~{3,})[\w.+-]*[ \t]*$/gm, '').replace(/^\s*(?:[-*+] |\d+\. |>|#+\s+)/gm, '')
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/`|~~|\*+(?=\S)|(?<=\S)\*+/g, '').replace(/(^|\s)(_{1,2})(\S(?:.*?\S)?)\2(?=[.,!?]?(?:\s|$))/g, '$1$3')
  let s = line(clean).replace(/^Switchboard:\s*/i, '')
  if (s.startsWith(title + ':') || s.startsWith(title + ' ')) s = s.slice(title.length).replace(/^(?: asks:|:)?\s*/, '')
  return cut(s.replace(/^#+\s+/, ''), 200)
}

function valid(r: unknown): r is Row {
  return isRecord(r) && typeof r.id === 'string' && !!r.id && kinds.includes(r.kind as News['kind']) &&
    typeof r.title === 'string' && typeof r.text === 'string' && Number.isFinite(r.at) &&
    [r.cwd, r.chat, r.research, r.aws].every(v => v === undefined || typeof v === 'string') &&
    (r.login === undefined || (isRecord(r.login) && typeof r.login.app === 'string' && typeof r.login.id === 'string')) &&
    (r.told === undefined || ['page', 'desk', 'phone', 'list'].includes(r.told as string)) &&
    (r.read === undefined || typeof r.read === 'boolean') && (r.cleared === undefined || r.cleared === true) &&
    (r.again === undefined || Number.isFinite(r.again)) &&
    (r.n === undefined || (Number.isSafeInteger(r.n) && Number(r.n) > 0)) &&
    (r.was === undefined || (Array.isArray(r.was) && r.was.every(w => isRecord(w) && typeof w.text === 'string' && Number.isFinite(w.at))))
}

function load(file: string): Row[] {
  const list = readJsonOr(file)
  return Array.isArray(list) ? list.filter(valid).slice(0, KEEP * 3) : []
}

/** Cleared rows have a KEEP of their own, and one he put off stays. */
function capped(rows: Row[], file: string): Row[] {
  if (rows.length <= KEEP) return rows
  const off = new Set(readLater(path.join(path.dirname(file), 'later.json')).map(l => l.id))
  let live = 0, gone = 0
  return rows.filter(r => r.cleared ? ++gone <= KEEP : ++live <= KEEP || off.has(r.id))
}

function recent(rows: Row[], now: number): Row[] {
  const fresh = (r: { at: number }) => now - r.at < KEEP_MS
  return rows.filter(fresh).map(r => r.was ? { ...r, was: r.was.filter(fresh).slice(0, 5) } : r)
}

let cache: { file: string; stamp: string; rows: Row[] } | undefined
export function readNews(file = FILE, now = Date.now()): News[] {
  try {
    const st = fs.statSync(file), stamp = `${st.ino}:${st.mtimeMs}:${st.size}`
    if (cache?.file !== file || cache.stamp !== stamp) cache = { file, stamp, rows: load(file) }
    return recent(cache.rows, now).filter(r => !r.cleared)
  } catch { return [] }
}

/** What he cleared in the last 14 days. */
export const readCleared = (file = FILE, now = Date.now()): News[] =>
  recent(load(file), now).flatMap(({ cleared, ...r }) => cleared ? [r] : [])

function change(file: string, edit: (rows: Row[]) => Row[]): void {
  withLock(file + '.lock', () => {
    const rows = recent(load(file), Date.now()), next = edit(rows)
    if (next.some((r, i) => r !== rows[i])) writeJsonAtomic(file, next)
  })
}

/** The row as kept and the one it folded over; undefined when another window just added the same event. */
export function addNews(event: Omit<News, 'was' | 'n'>, file = FILE): { row: News; old?: News } | undefined {
  const row: News = { ...event, title: cut(redact(line(event.title)), 60), text: newsText(event.text, event.title) }
  let before: News | undefined, again = false
  change(file, rows => {
    const old = rows.find(r => r.id === row.id)
    if (old) {
      if (old.kind === row.kind && old.text === row.text && Math.abs(row.at - old.at) < 60_000) { again = true; return rows }
      before = old
      row.was = [{ text: old.text, at: old.at }, ...(old.was ?? [])].slice(0, 5)
      row.n = (old.n ?? 1) + 1
    }
    return capped([row, ...rows.filter(r => r.id !== row.id)], file)
  })
  return again ? undefined : { row, ...(before ? { old: before } : {}) }
}

export function toldNews(row: Pick<News, 'id' | 'at'>, told: News['told'], file = FILE): void {
  change(file, rows => rows.map(r => r.id === row.id && r.at === row.at ? { ...r, told } : r))
}

/** A usage pause, or its end ('ended': he cancelled it). Every window runs the pause; dir (the switchboard folder) makes it one row. */
export function pauseNews(p: LimitPause, resumed: boolean | 'ended', dir: string, now = Date.now()): void {
  const ai = p.kind.startsWith('codex_') ? 'Codex' : 'Claude'
  const end = p.resumeAt === undefined ? undefined : new Date(p.resumeAt)
  const until = (at: number) => end ? ` until ${end.toLocaleString('en-US', { ...(end.toDateString() === new Date(at).toDateString() ? {} : { weekday: 'short' }), hour: 'numeric', minute: '2-digit' })}` : ''
  const id = `pause:${ai}`, file = path.join(dir, 'news.json'), text = (at: number) => resumed === 'ended' ? 'You ended the pause. Chats go on, and the ones it stopped wait for you.' : resumed ? 'The pause is over. Paused chats go on.' : `Close to the limit, so chats wait${until(at)}.`
  // Another window can be minutes behind, on the other side of midnight too.
  const last = load(file).find(r => r.id === id)
  if (last && last.text === text(last.at) && now - last.at < 3_600_000) return
  addNews({ id, kind: 'pause', title: `${ai} usage`, text: text(now), at: now }, file)
}

export function markNews(ids: string[], upTo: number, unread = false, file = FILE): void {
  change(file, rows => rows.map(r => r.at <= upTo && ids.includes(r.id) ? { ...r, read: !unread } : r))
}

export function clearNews(ids: string[], upTo: number, back = false, file = FILE): void {
  change(file, rows => rows.map(r => r.at <= upTo && ids.includes(r.id) ? { ...r, cleared: back ? undefined : true } : r))
}

const validLater = (l: unknown): l is Later => isRecord(l) && typeof l.id === 'string' && Number.isFinite(l.until) && Number.isFinite(l.at) && Array.isArray(l.of) && l.of.every(k => typeof k === 'string')

/** What he put off. One whose time came while the Mac slept stays until a window tells it. */
export function readLater(file = LATER, now = Date.now()): Later[] {
  const list = readJsonOr(file)
  return Array.isArray(list) ? list.filter(validLater).filter(l => now - l.until < KEEP_MS) : []
}
/** Both files read fresh: another window may have just written one. */
const fresh = (hub: HubState, dir: string, now: number): HubState => ({ ...hub, news: readNews(path.join(dir, 'news.json'), now), later: readLater(path.join(dir, 'later.json'), now) })

/** Puts a Needs you row off until then, or brings it back with no time. Says why it cannot. */
export function putOff(hub: HubState, id: string, until?: number, file = LATER, now = Date.now()): string | undefined {
  if (until !== undefined && !(until > now && until <= now + 48 * HOUR)) return 'pick a time in the next two days'
  const of = until === undefined ? [] : needKeys(fresh(hub, path.dirname(file), now)).get(id)
  if (!of) return 'that is already settled'
  withLock(file + '.lock', () => {
    const rest = readLater(file, now).filter(l => l.id !== id)
    writeJsonAtomic(file, until === undefined ? rest : [...rest, { id, until, at: now, of }])
  })
}

type Window = Pick<HubService, 'get' | 'owns'>
// After a reload no window owns a chat that only waits, so another one takes its turn.
const AGAIN_MS = 10 * 60_000, DAY_MS = 864e5, OTHERS_MS = 60_000
const turn = (hub: Window, id: string) => !id.startsWith('chat:') || hub.owns(id.slice(5)) ? 0 : OTHERS_MS

/** The put off rows whose time is here and that still wait. Taken out of the file, so one window tells each. */
export function dueLater(hub: Window, file = LATER, now = Date.now()): string[] {
  const due = (l: Later) => now - l.until >= turn(hub, l.id), h = hub.get()
  // A window that just opened knows no chat yet, and would take a row out as settled.
  if (!h.chats.length && !h.progress.length || !readLater(file, now).some(due)) return []
  let back: Later[] = []
  withLock(file + '.lock', () => {
    const rows = readLater(file, now)
    back = rows.filter(due)
    if (back.length) writeJsonAtomic(file, rows.filter(l => !due(l)))
  })
  const s = fresh(hub.get(), path.dirname(file), now), keys = needKeys(s)
  return back.filter(l => sameRow(s, l, keys)).map(l => l.id)
}

/** Questions that waited ten minutes, marked as told again, so one window tells each once. */
export function dueAgain(hub: Window, file = FILE, now = Date.now()): News[] {
  const s = fresh(hub.get(), path.dirname(file), now), off = offIds(s, now)
  const due = (r: News): boolean => {
    const p = r.kind === 'ask' && !r.again && !off.has(r.id) ? s.progress.find(x => x.sessionId === r.chat) : undefined
    return p?.state === 'needs-you' && !p.limited && now - r.at >= AGAIN_MS + turn(hub, r.id) && now - r.at < DAY_MS &&
      [p.question ?? 'Needs you', ...(p.asks ?? []).map(askText)].some(q => newsText(q, r.title) === r.text)
  }
  if (!s.news?.some(due)) return []
  let out: Row[] = []
  change(file, rows => {
    out = rows.filter(r => !r.cleared && due(r)).map(r => ({ ...r, at: now, again: r.at, read: undefined, told: undefined }))
    return [...out, ...rows.filter(r => !out.some(o => o.id === r.id))]
  })
  return out
}

/** Turns a chat's question or finish read once the chat moves on. A panel answer can do that before the next hook. */
export function watchQuestions(hub: HubService, file = FILE) {
  let previous: ChatProgress[] | undefined, waiting = new Set<string>(), over = new Set<string>()
  return hub.onChange(({ progress }) => {
    if (progress === previous) return
    previous = progress
    const next = new Set(progress.filter(p => p.state === 'needs-you' && hub.owns(p.sessionId)).map(p => p.sessionId))
    const answered = [...waiting].filter(id => !next.has(id)).map(id => 'chat:' + id)
    waiting = next
    // Finished work he approved, or wrote on, is no news either; a chat that just ended still is.
    const done = new Set(progress.filter(p => p.state === 'done' && hub.owns(p.sessionId)).map(p => p.sessionId))
    const seen = [...over].filter(id => !done.has(id) && (progress.some(p => p.sessionId === id) || hub.get().archive.some(a => a.sessionId === id && a.approvedAt))).map(id => 'chat:' + id)
    over = done
    if (!answered.length && !seen.length) return
    try {
      change(file, rows => rows.map(r => (r.kind === 'ask' && answered.includes(r.id)) || (r.kind === 'done' && seen.includes(r.id)) ? { ...r, read: true } : r))
      hub.set({ news: readNews(file) })
    } catch { /* keep the chat moving */ }
  })
}
