/**
 * Per-project to-do list of future work: Kenneth's items and what chats add with todo_add. What finished chats left waits in suggested for Accept or Dismiss. Hand steps (why 'you') never stay: the chat opens the page for them, and prune drops any an older device wrote. A repo keeps it as todo.json in a commit on refs/switchboard/todo,
 * synced through origin by fetch, merge and a plain push; branches, the index, the working tree and HEAD
 * are never touched. A folder with no git keeps them in ~/.claude/switchboard/todo/<sha>.json, unsynced.
 */
import * as crypto from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { execFile } from 'child_process'
import { ghPath, git, githubRepo, readGit, repoRoot } from './git'
import { cloneTarget, repoTop } from './projects'
import { MISSED, RUN_PROMPT, missed, plainText, workText } from './progress'
import { writeJsonAtomic } from '../hook-entries'
import { boxedAs, boxRan, gitDirs } from './git-dir'
import { foldPathCase } from '../fs-utils'
import { createLogger } from '../logger'
import { hub } from './hub-service'
import { quickAsk, type About } from './brain'
import { allowed, noteSent } from './sent'
import { SENT_OFF, type SentKind } from './sent-kinds'
import { readArchive } from './chains'
import { isAi, staysHere } from './ais'
import { clock, clockDay } from './limit-pause'
import { isLoopPick } from './loop'
import { newer } from './sessions'
import { applyOrganization, backlog, changeNote, checkPrompt, organizes, organizePrompt, parseCheck, type Evidence, type Found, type Row, type Source } from './organize'
import { ANSWER_MAX, ASK_MAX, askLine, asksOf } from './item-asks'
import { cardKey, cardPrompt, cardRow, hasCard, parseCards, readCards, saveCards, takeMissing, withCards } from './item-card'
import { ideaText, shownIdeas } from './ideas-file'
import { type Move, type SavedCheck, type SavedEntry, type SavedKeep, finalOrder, itemKey, moveOf, movePair, parseSort, readChecks, readSorts, saveCheck, saveSort, sortPrompt } from './todo-sort'
import { noTitle } from './title'
import { bareLabel, todoTitle } from './todo-title'
import type { ChatProgress, HubState, Idea, TickedItem, TodoAnswer, TodoDoc, TodoItem, TodoList, TodoOffer, TodoOpts, TodoPilot, TodoProof, TodoStart, TodoSync, TodoWhen, TodoWhy } from './types'

export const TODO_REF = 'refs/switchboard/todo'
const REMOTE_REF = 'refs/switchboard/todo-remote'
const FILE = 'todo.json'
const log = createLogger('Todo')
const NO_REF = '0'.repeat(40)
const UNREADABLE = 'remote list unreadable'
const TEXT_MAX = 2000
export const BODY_MAX = 4000
const ID = () => crypto.randomBytes(4).toString('hex')
const ID_OK = /^[A-Za-z0-9_-]{1,64}$/
export const okId = (id: unknown): id is string => typeof id === 'string' && ID_OK.test(id) && id !== '__proto__'
// A ticked item put back: its own tombstone, so a merge never shows it as ticked again.
const BACK = (id: string) => `${id}.back`
const okKey = (k: string) => okId(k.replace(/\.back$/, ''))
// Options, a start or line breaks taken off by hand. A plain id, so versions before 0.21.330 keep it when they write the list.
const CLEARED = (id: string, what: Hand | 'body') => `${id}_${what}`
const TICKED_MAX = 10
// todo_add refuses what was done this recently, word for word.
const RECENT_MS = 7 * 864e5
// Past these a change that grows the list is refused; git's output buffer is 8 MB.
const MAX_ITEMS = 500, MAX_BYTES = 1 << 20
let host: string | undefined
/**
 * This machine, on the items it starts, so another device's chats are never judged gone here. A random id
 * made once in ~/.claude/switchboard/host-id: the hostname changes between networks on macOS.
 */
export function hostId(): string {
  if (host) return host
  const file = path.join(os.homedir(), '.claude', 'switchboard', 'host-id')
  const read = () => { try { const t = fs.readFileSync(file, 'utf8').trim(); return /^[0-9a-f]{16}$/.test(t) ? t : undefined } catch { return undefined } }
  host = read()
  if (!host) {
    const made = crypto.randomBytes(8).toString('hex')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    // wx: another window that wrote first wins, and both use its id.
    try { fs.writeFileSync(file, `${made}\n`, { flag: 'wx', mode: 0o600 }); host = made } catch { host = read() ?? made }
  }
  return host
}
// Commits on the ref are Switchboard's, never signed (no 1Password prompt on a list change).
const AS = ['-c', 'user.name=Switchboard', '-c', 'user.email=switchboard@localhost']

export const emptyDoc = (): TodoDoc => ({ version: 1, todo: [], removed: {} })
const clean = (text: string) => plainText(text).replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX).trim()

const model = (v: unknown) => typeof v === 'string' && /^[\w.[\]:-]{1,80}$/.test(v)
const bool = (v: unknown) => typeof v === 'boolean'
/** Hermes has no chat row, so a to-do could never tell that it runs. */
const todoAi = (v: unknown) => isAi(v) && v !== 'hermes'
export const startChecks = {
  ai: todoAi, model, effort: (v: unknown) => ['low', 'medium', 'high', 'xhigh', 'max'].includes(v as string),
  ultracode: bool, advisor: model, auto: bool, worktree: bool, container: bool, research: bool, loop: isLoopPick,
  doneWhen: (v: unknown) => typeof v === 'string',
}

export function todoOpts(v: unknown): TodoOpts | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
  const o = v as Record<string, unknown>
  const opts: TodoOpts = Object.fromEntries(Object.entries(startChecks).flatMap(([k, check]) => check(o[k]) ? [[k, o[k]]] : []))
  const lines = (opts.doneWhen ?? '').split('\n').map(l => clean(l).slice(0, 200).trim()).filter(Boolean).slice(0, 5)
  if (lines.length) opts.doneWhen = lines.join('\n')
  else delete opts.doneWhen
  if (opts.loop?.mode === 'turn') delete opts.loop
  if (opts.loop) opts.loop = { mode: opts.loop.mode, ...Object.fromEntries(Object.entries(opts.loop).filter(([k]) => ['doneWhen', 'everyMin', 'text', 'hours'].includes(k))) }
  return Object.keys(opts).length ? opts : undefined
}

const doneLines = (t: Pick<TodoItem, 'opts'>) => t.opts?.doneWhen?.split('\n') ?? []
const proofHow = (v: unknown) => (typeof v === 'string' ? clean(v).slice(0, 300).trim() : '')
/** The proof of the lines it still has. */
const proofOf = (v: unknown, lines: string[]) => lines.flatMap((check): TodoProof[] => {
  const p = Array.isArray(v) ? v.find(x => x?.check === check) : undefined
  return p && ['met', 'unmet', 'unknown'].includes(p.state) ? [{ check, state: p.state, how: proofHow(p.how) }] : []
})
/** Every line met with evidence, or no lines. Without it only the user closes the item. */
const proven = (t: TodoItem) => doneLines(t).every(l => t.proof?.some(p => p.check === l && p.state === 'met' && p.how))

export function todoWhen(v: unknown): TodoWhen | undefined {
  const o = (v ?? {}) as Record<string, unknown>
  const when: TodoWhen = { ...(o.parked === true ? { parked: true } : {}), ...(okId(o.after) ? { after: o.after } : {}) }
  return Object.keys(when).length ? when : undefined
}

// What the user sets on an item, and the field that says when it was last set by hand.
const SET_AT = { opts: 'optsAt', when: 'whenAt', answers: 'answersAt' } as const
type Hand = keyof typeof SET_AT
/** -1: never set by hand. */
const setAt = (x: Partial<TodoItem>, k: Hand) => x[SET_AT[k]] ?? (x[k] ? x.at ?? -1 : -1)
/** A new pick's stamp: past the last one and its clear mark, so a clock that runs behind still wins. */
const nextSet = (d: TodoDoc, x: Partial<TodoItem> & { id: string }, k: Hand, now: number) => Math.max(now, (d.removed[CLEARED(x.id, k)] ?? -1) + 1, setAt(x, k) + 1)
/** When d's row had its start set: the row's stamp, or the clear mark an older version keeps while it drops the stamp. Half under, so a row that still has its stamp wins. */
const startAt = (d: TodoDoc, x: TodoItem) => { const at = setAt(x, 'when'), mark = d.removed[CLEARED(x.id, 'when')] ?? -1; return mark > at ? mark - 0.5 : at }
const noWhen = <T extends TodoItem>({ when: _w, whenAt: _a, ...t }: T) => t

function messageFields(raw: string, original: unknown = raw) {
  // eslint-disable-next-line no-control-regex
  const body = typeof original === 'string' ? original.replace(/\r\n?|[\u2028\u2029]/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, ' ').trim().slice(0, BODY_MAX).trim() : ''
  const text = clean(original === raw ? body : raw)
  return body && body !== text && clean(body) === text ? { text, body } : { text }
}

const said = (v: unknown, max: number) => (typeof v === 'string' ? messageFields(v).text.slice(0, max).trim() : '')
const answersOf = (v: unknown): TodoAnswer[] => (Array.isArray(v) ? v : []).flatMap((x): TodoAnswer[] => {
  const q = said(x?.q, ASK_MAX), a = said(x?.a, ANSWER_MAX)
  return q && a && typeof x.of === 'string' && /^[0-9a-f]{12}$/.test(x.of) ? [{ q, a, of: x.of }] : []
}).slice(-4)
/** The question is still on the row, and no chat works on it. */
export const canAnswer = (d: TodoDoc, id: string, q: string) => d.todo.some(t => t.id === id && !t.chat && asksOf(withCards([t])[0]).some(x => x.q === q))
/** hub-todo-answer: one question of an item; null hands it back to the chat. at stays, as in setWhen. */
export function setAnswer(d: TodoDoc, id: string, q: string, a: string | null, now = Date.now()): TodoDoc {
  return { ...d, todo: d.todo.map(t => {
    if (t.id !== id) return t
    const { answers: _a, ...row } = t, answers = answersOf([...(withCards([t])[0].answers ?? []).filter(x => x.q !== q), { q, a, of: cardKey(t) }])
    return { ...row, ...(answers.length ? { answers } : {}), answersAt: nextSet(d, t, 'answers', now) }
  }) }
}

/** Only well formed rows with plain ids survive; the remote's copy is anyone's. Bad JSON throws, so nothing writes over it. */
export function parseDoc(raw: string): TodoDoc {
  const j = JSON.parse(raw) as Record<string, unknown>
  const rows = <T>(v: unknown, extras: string[], ids = new Set<string>()) => (Array.isArray(v) ? v : []).flatMap(x => {
    const o = (x ?? {}) as Record<string, unknown>
    // The first row with an id is the one: a second would pass for it wherever rows are found by id.
    if (!okId(o.id) || typeof o.text !== 'string' || typeof o.at !== 'number' || ids.has(o.id)) return []
    ids.add(o.id)
    const more = Object.fromEntries(extras.flatMap(k => (typeof o[k] === 'string' ? [[k, (o[k] as string).slice(0, 64)]] : [])))
    if (more.why && !WHYS.has(more.why)) delete more.why
    const shipped = o.shipped as Partial<Shipped> | undefined
    const match = extras.includes('by') && typeof shipped?.sha === 'string' && /^(?:[a-f0-9]{7,40}|CHANGELOG)$/i.test(shipped.sha) && typeof shipped.subject === 'string'
      ? { shipped: { sha: shipped.sha, subject: clean(shipped.subject) } } : {}
    const gate = { ...(typeof o.needsOk === 'boolean' ? { needsOk: o.needsOk } : {}), ...(time(o.notBefore) ? { notBefore: o.notBefore } : {}) }
    const opts = todoOpts(o.opts), when = todoWhen(o.when), answers = answersOf(o.answers)
    // whenAt stays without when: it is the stamp of notBefore too.
    const byHand = { ...(opts ? { opts, ...(time(o.optsAt) ? { optsAt: o.optsAt } : {}) } : {}), ...(when ? { when } : {}), ...(time(o.whenAt) ? { whenAt: o.whenAt } : {}), ...(answers.length ? { answers } : {}), ...(time(o.answersAt) ? { answersAt: o.answersAt } : {}) }
    const proof = proofOf(o.proof, doneLines({ opts }))
    return [{ id: o.id, ...messageFields(o.text, o.body ?? null), ...byHand, ...(proof.length ? { proof } : {}), at: o.at, ...more, ...match, ...gate, ...(count(o.run) ? { run: o.run } : {}), ...(o.auto === true ? { auto: true } : {}), ...(o.stopped === true ? { stopped: true } : {}), ...(o.kept === true ? { kept: true } : {}), ...(o.local === true ? { local: true } : {}) } as T]
  })
  const removed = Object.fromEntries(Object.entries((j?.removed ?? {}) as object).filter(([id, at]) => okKey(id) && typeof at === 'number'))
  // Older docs keep finished chats' items in left; they are to-do items now, and an older device may still write them.
  const todo = rows<TodoItem>(j?.todo, ['chat', 'host', 'from', 'before', 'name', 'why', 'short'])
  const ids = new Set(todo.map(t => t.id))
  const left = rows<TodoItem>(j?.left, ['from']).filter(l => !ids.has(l.id) && !Object.hasOwn(removed, l.id))
  const o = (j?.order ?? {}) as { ids?: unknown; at?: unknown }
  const order = Array.isArray(o.ids) && typeof o.at === 'number' ? { ids: o.ids.filter(okId).slice(0, 500) as string[], at: o.at } : undefined
  const p = (j?.pilot ?? {}) as Record<string, unknown>
  const pilot = typeof p.at === 'number' ? { ...(typeof p.on === 'boolean' ? { on: p.on } : {}), ...(p.paused === true ? { paused: true } : {}), ...(okMax(p.max) ? { max: p.max, ...(time(p.maxAt) ? { maxAt: p.maxAt } : {}) } : {}), ...(p.smart === true ? { smart: true as const } : {}), ...(time(p.smartAt) ? { smartAt: p.smartAt } : {}), at: p.at } : undefined
  const runs = { ...(pilot ? { pilot } : {}), ...(count(j?.seq) ? { seq: j.seq } : {}), ...(count(j?.streak) ? { streak: j.streak } : {}) }
  const out = withTicked({ version: 1, todo: [...todo, ...left], removed, ...(order ? { order } : {}), ...runs }, rows<TickedItem>(j?.ticked, ['by', 'from', 'before', 'name', 'why', 'short']).map(noWhen))
  return withSuggested(out, rows<TodoItem>(j?.suggested, ['chat', 'host', 'from', 'name', 'why', 'short']))
}

const count = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0
// Past 8.64e15 a Date is invalid.
const time = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 8.64e15
/** pilot.max: how many to-do chats of a project run at once. */
export const okMax = (v: unknown): v is number => count(v) && v <= 4

/** d with ticked set to xs, newest first and capped; no field when empty. */
function withTicked(d: TodoDoc, xs: TickedItem[]): TodoDoc {
  const { ticked: _t, ...rest } = d
  const keep = [...xs].sort((a, b) => b.at - a.at)
  // Auto organize keeps its own Undo, so what it took off makes room first; with none (-1) the oldest goes.
  while (keep.length > TICKED_MAX) keep.splice(keep.map(t => t.by).lastIndexOf('organize'), 1)
  return keep.length ? { ...rest, ticked: keep } : rest
}

/** d with suggested set to xs; no field when empty, so an older doc reads the same. */
function withSuggested(d: TodoDoc, xs: TodoItem[]): TodoDoc {
  const { suggested: _s, ...rest } = d
  return xs.length ? { ...rest, suggested: xs } : rest
}

// Both devices have synced long before a tombstone is this old.
const TOMBSTONE_MS = 90 * 24 * 60 * 60 * 1000

const takenOff = (clearedAt: number | undefined, setAt: number) => clearedAt !== undefined && clearedAt >= setAt

/** The same picks, but o's side went through an older version that drops doneWhen. */
const lostLines = (x: TodoItem, o: TodoItem) => !!x.opts?.doneWhen && !!o.opts && !o.opts.doneWhen && setAt(x, 'opts') === setAt(o, 'opts')

/** Union by id; an id removed on either side is gone; the same id on both sides keeps the newer at. */
export function mergeDocs(a: TodoDoc, b: TodoDoc, now = Date.now()): TodoDoc {
  const removed = new Map<string, number>()
  for (const [id, at] of [...Object.entries(a.removed), ...Object.entries(b.removed)]) if (now - at < TOMBSTONE_MS) removed.set(id, Math.max(at, removed.get(id) ?? 0))
  // The row that wins, with the options, start and answers last set by hand on either side (a run moves at, not their own time) and line breaks an older version dropped.
  const joined = <T extends TodoItem>(won: T, other: TodoItem, wonAt = -1, otherAt = -1): T => {
    const { opts: _o, optsAt: _a, when: _w, whenAt: _b, notBefore: _n, proof: _p, answers: _q, answersAt: _r, ...row } = won, told = setAt(other, 'answers') > setAt(won, 'answers') ? other : won
    const picks = other.opts && (!won.opts || setAt(other, 'opts') > setAt(won, 'opts') || lostLines(other, won)) ? other : won, optsAt = setAt(picks, 'opts')
    const opts = takenOff(removed.get(CLEARED(won.id, 'opts')), optsAt) ? undefined : picks.opts
    // A start or an edit moves at, so with the same at only an older version dropped it.
    const proof = proofOf(won.proof ?? (other.at === won.at ? other.proof : undefined), doneLines({ opts }))
    // One stamp for when and notBefore, so both come from the side that set them last; on a tie the one taken off.
    const start = otherAt > wonAt || (otherAt === wonAt && won.when && !other.when) ? other : won, whenAt = setAt(start, 'when')
    const cleared = whenAt < Math.max(wonAt, otherAt)
    return {
      ...row, ...(opts ? { opts, optsAt } : {}), ...(proof.length ? { proof } : {}),
      ...(start.when && !cleared ? { when: start.when } : {}), ...(whenAt >= 0 && !cleared ? { whenAt } : {}), ...(start.notBefore !== undefined ? { notBefore: start.notBefore } : {}),
      ...(told.answers ? { answers: told.answers } : {}), ...(told.answersAt !== undefined ? { answersAt: told.answersAt } : {}),
      ...(other.local ? { local: true } : {}),
      ...(other.body && !won.body && other.text === won.text && !takenOff(removed.get(CLEARED(won.id, 'body')), other.at) ? { body: other.body } : {}),
    } as T
  }
  const pick = (xs: TodoItem[], ys: TodoItem[]) => {
    const m = new Map<string, TodoItem>()
    for (const [d, x] of [...xs.map(x => [a, x] as const), ...ys.map(y => [b, y] as const)]) {
      const o = m.get(x.id)
      if (!o) m.set(x.id, x)
      else if (x.at <= o.at) m.set(x.id, joined(o, x, startAt(a, o), startAt(d, x)))
      else m.set(x.id, joined({
        ...(o.name ? { name: o.name } : {}), ...(o.needsOk !== undefined ? { needsOk: o.needsOk } : {}),
        ...(o.notBefore !== undefined && x.whenAt === undefined ? { notBefore: o.notBefore } : {}), ...(o.short && o.text === x.text ? { short: o.short } : {}),
        ...(o.why ? { why: o.why } : {}), ...(o.run ? { run: o.run } : {}), ...(o.auto ? { auto: o.auto } : {}),
        ...(o.kept ? { kept: o.kept } : {}), ...(o.stopped && !x.chat ? { stopped: o.stopped } : {}), ...x,
      }, o, startAt(d, x), startAt(a, o)))
    }
    return [...m.values()].filter(x => !removed.has(x.id))
  }
  // Ticked ids are tombstoned as items, so only the put-back tombstone drops one.
  const ticked = new Map<string, TickedItem>()
  for (const x of [...a.ticked ?? [], ...b.ticked ?? []]) {
    if (removed.has(BACK(x.id)) || now - x.at >= TOMBSTONE_MS) continue
    const o = ticked.get(x.id)
    const row = o && o.at >= x.at ? o : x
    const other = o ? (row === x ? o : x) : [...a.todo, ...b.todo].find(t => t.id === x.id)
    ticked.set(x.id, other ? joined(row, noWhen(other)) : row)
  }
  const order = [a.order, b.order].reduce<TodoDoc['order']>((m, o) => (o && (!m || o.at > m.at) ? o : m), undefined)
  const todo = order ? byOrder(pick(a.todo, b.todo), order.ids) : pick(a.todo, b.todo)
  const [won, lost] = (b.pilot?.at ?? 0) > (a.pilot?.at ?? 0) ? [b.pilot, a.pilot] : [a.pilot, b.pilot]
  // max has its own stamp; it is never unset, so without one an older version wrote it.
  const set = lost?.max && (!won?.max || (lost.maxAt ?? 0) > (won.maxAt ?? 0)) ? lost : won
  // So does smart, off as well; on a tie off wins.
  const smartOf = (p?: TodoPilot) => p?.smartAt ?? -1
  const { smart, smartAt } = (lost && (smartOf(lost) > smartOf(won) || (smartOf(lost) === smartOf(won) && !lost.smart)) ? lost : won) ?? {}
  const { smart: _s, smartAt: _t, ...rest } = won ?? { at: 0 }
  const pilot = won ? { ...rest, ...(set?.max ? { max: set.max, ...(set.maxAt !== undefined ? { maxAt: set.maxAt } : {}) } : {}), ...(smart ? { smart: true as const } : {}), ...(smartAt !== undefined ? { smartAt } : {}) } : lost
  // The higher seq knows the latest claim; on a tie an ended chain (no streak) wins.
  const [hi, lo] = (a.seq ?? 0) >= (b.seq ?? 0) ? [a, b] : [b, a]
  const streak = hi.seq === lo.seq && lo.streak === undefined ? undefined : hi.streak
  const runs = { ...(pilot ? { pilot } : {}), ...(hi.seq ? { seq: hi.seq } : {}), ...(streak ? { streak } : {}) }
  const out = withTicked({ version: 1, todo, removed: Object.fromEntries(removed), ...(order ? { order } : {}), ...runs }, [...ticked.values()])
  return withSuggested(out, pick(a.suggested ?? [], b.suggested ?? []))
}

// Listed ids first in that order; the rest keep their place after them.
const byOrder = (todo: TodoItem[], ids: string[]) => {
  const at = new Map(ids.map((id, i) => [id, i]))
  return todo.map((t, i) => ({ t, k: at.get(t.id) ?? ids.length + i })).sort((x, y) => x.k - y.k).map(x => x.t)
}
/** hub-todo-move: the panel's new order for the items it shows. */
export function moveTodo(d: TodoDoc, ids: string[], now = Date.now()): TodoDoc {
  return { ...d, todo: byOrder(d.todo, ids), order: { ids: ids.slice(0, 500), at: now } }
}

/** The same on every computer, so two that bring one item back end with one row. */
const UNDONE = (id: string, mark = '-u') => okId(id + mark) ? id + mark : ID()

/** The Put back link: the item is open again under a new id (its old one stays tombstoned on every device). */
export function restoreTicked(d: TodoDoc, id: string, now = Date.now(), newId = UNDONE(id)): TodoDoc {
  const t = d.ticked?.find(x => x.id === id)
  if (!t) return d
  const { id: _i, at: _a, by: _b, shipped: _s, proof: _p, text, ...more } = t
  const out = withTicked({ ...d, removed: { ...d.removed, [BACK(id)]: now } }, d.ticked!.filter(x => x !== t))
  return addTodo(out, text, now, newId, { ...more, ...(_s || _b === 'organize' ? { kept: true as const } : {}) })
}

/** Same text as an open item, ignoring case and spacing. */
export const sameText = (a: string, b: string) => clean(a).toLowerCase() === clean(b).toLowerCase()
/** The local midnight of the date the text opens with. Only at the start: a date elsewhere may be a quote or a source. */
const dateOf = (t: string) => { const m = /^(?:on or after|not before) (\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/i.exec(t); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : undefined }
/** Every add path (panel, accept, put back, todo_add) comes here, so an open item is never on the list twice. */
export function addTodo(d: TodoDoc, text: string, now = Date.now(), id = ID(), more: Partial<TodoItem> = {}): TodoDoc {
  const { body, opts: raw, optsAt: _t, when: start, whenAt: _w, ...rest } = more
  const fields = messageFields(text, body), t = fields.text, short = more.short ?? shortOf(t), opts = todoOpts(raw), when = todoWhen(start)
  // An accepted suggestion keeps its id, so a clear mark may be there already.
  const at = (k: Hand) => nextSet(d, { id }, k, now)
  return t && !d.todo.some(x => sameText(x.text, t)) ? { ...d, todo: [...d.todo, { id, at: now, ...rest, ...fields, ...(opts ? { opts, optsAt: at('opts') } : {}), ...(when ? { when, whenAt: at('when') } : {}), ...(more.notBefore === undefined && (dateOf(t) ?? 0) > now ? { notBefore: dateOf(t) } : {}), ...(short ? { short } : {}) }] } : d
}
const startFields = (s: TodoStart | null) => ({ when: todoWhen(s), notBefore: s?.notBefore ?? 0 })
/** hub-todo-add: the message with its picks; next puts it on top of the list. */
export function addAsked(d: TodoDoc, m: { text: string; opts?: TodoOpts; when?: TodoStart; next?: true; local?: true }, now = Date.now(), id = ID()): TodoDoc {
  const out = addTodo(d, m.text, now, id, { opts: m.opts, ...(m.local ? { local: true } : {}), ...(m.when ? startFields(m.when) : {}) })
  return m.next && out !== d ? moveTodo(out, [id, ...d.todo.map(t => t.id)], now) : out
}
/** hub-todo-when: when the items start, replaced whole. at stays: a claim made elsewhere keeps the row. */
export function setWhen(d: TodoDoc, ids: string[], start: TodoStart | null, now = Date.now()): TodoDoc {
  const { when, notBefore } = startFields(start), removed = { ...d.removed }
  const todo = d.todo.map(t => {
    if (!ids.includes(t.id)) return t
    const whenAt = nextSet(d, t, 'when', now)
    if (!when) removed[CLEARED(t.id, 'when')] = whenAt
    return { ...noWhen(t), whenAt, notBefore, ...(when ? { when } : {}) }
  })
  return { ...d, removed, todo }
}
/** hub-todo-go: these go on top in this order and may start; a wait for another item stays. */
export function queueGo(d: TodoDoc, ids: string[], now = Date.now()): TodoDoc {
  const out = ids.reduce((o, id) => {
    const t = o.todo.find(x => x.id === id)
    return t?.when?.parked || t?.notBefore ? setWhen(o, [id], t.when?.after ? { after: t.when.after } : null, now) : o
  }, d)
  return moveTodo(out, [...ids, ...out.todo.map(t => t.id).filter(id => !ids.includes(id))], now)
}
// Cleanup also rewrites items. Only an edit or a manual start approves one from origin.
const touched = new WeakSet<TodoItem>()
export function editTodo(d: TodoDoc, id: string, text: string, now = Date.now(), picks?: TodoOpts | null): TodoDoc {
  const fields = messageFields(text), short = shortOf(fields.text)
  const old = d.todo.find(x => x.id === id)
  if (!fields.text || !old) return d
  const { short: _s, body, opts: saved, optsAt: _t, proof, ...rest } = old
  const opts = picks === undefined ? saved : todoOpts(picks)
  // Distinguish an explicit clear from a sync through an older device.
  const removed = { ...d.removed }
  const optsAt = picks === undefined ? setAt(old, 'opts') : nextSet(d, old, 'opts', now)
  if (picks !== undefined && !opts) removed[CLEARED(id, 'opts')] = optsAt
  if (body && !fields.body) removed[CLEARED(id, 'body')] = Math.max(now, old.at, removed[CLEARED(id, 'body')] ?? 0)
  const row = { ...rest, ...fields, at: now, ...(opts ? { opts, optsAt } : {}), ...(proof && opts?.doneWhen === saved?.doneWhen ? { proof } : {}), ...(short ? { short } : {}) }
  touched.add(row)
  return { ...d, removed, todo: d.todo.map(x => x === old ? row : x) }
}

const SHORT_MAX = 60
/** A row title for text over 60 characters: the model's when it gave one, else the first clause or a cut at a word. None when the text already fits. */
export function shortOf(text: string, title?: string): string | undefined {
  if (text.length <= SHORT_MAX) return undefined
  const given = clean(title ?? '')
  if (given && given.length <= SHORT_MAX && !noTitle(given)) return given
  const clause = text.split(/(?<=[.:;?!])\s/)[0]
  if (clause.length >= 12 && clause.length <= SHORT_MAX && !bareLabel(clause)) return clause
  const cut = text.slice(0, SHORT_MAX - 3), space = cut.lastIndexOf(' '), at = space > 20 ? space : Math.max(...[...'/-_.?&='].map(c => cut.lastIndexOf(c))) + 1
  return `${cut.slice(0, at > 20 ? at : cut.length)}...`
}

export function removeItem(d: TodoDoc, id: string, now = Date.now()): TodoDoc {
  if (!okId(id)) return d
  const out = { ...d, todo: d.todo.filter(x => x.id !== id), removed: { ...d.removed, [id]: now } }
  // The queue went empty: the next claim starts a new chain.
  if (!out.todo.some(x => x.why !== 'you')) delete out.streak
  return out
}

/** hub-todo-pilot: the fields given change, the rest stay; at stamps them for the merge, maxAt stamps max, smartAt smart. */
export function setPilot(d: TodoDoc, set: { on?: boolean; paused?: boolean; max?: number; smart?: boolean }, now = Date.now()): TodoDoc {
  const { at, ...was } = d.pilot ?? { at: 0 }
  const p: Omit<TodoPilot, 'at'> = { ...was, ...(set.on !== undefined ? { on: set.on } : {}), ...(set.paused !== undefined ? { paused: set.paused } : {}), ...(set.max !== undefined ? { max: set.max, maxAt: Math.max(now, (was.maxAt ?? -1) + 1) } : {}) }
  if (!p.paused) delete p.paused
  if (set.smart !== undefined) { p.smartAt = Math.max(now, (was.smartAt ?? -1) + 1); if (set.smart) p.smart = true; else delete p.smart }
  return { ...d, pilot: { ...p, at: set.on === undefined && set.paused === undefined ? at : now } }
}

/** SWITCHBOARD_TODO for a chat started on items: run number, autopilot or Start, the item the run is for (and its short title), who left it, project, item count. */
export type RunLabel = { n: number; auto: boolean; text: string; short?: string; from: string; project: string; total: number }
export function runLabel(items: TodoItem[], folder: string): RunLabel | undefined {
  const r = items.find(t => t.run), t = items.find(x => !items.some(y => y.id === x.before)) ?? items[0]
  return r?.run ? { n: r.run, auto: !!r.auto, text: t.text, ...(t.short ? { short: t.short } : {}), from: t.name ?? 'you', project: path.basename(folder), total: items.length } : undefined
}
/** The run label of the items any of chats holds (a resume, or a handoff by old or new id), in run order. */
export function heldLabel(todo: TodoItem[] | undefined, folder: string, chats: string[]): RunLabel | undefined {
  const all = todo ?? []
  return runLabel(runOrder(all, all.filter(t => !!t.chat && chats.includes(t.chat)).map(t => t.id)), folder)
}
/** A chat terminal's SWITCHBOARD_TODO, none when it is not a to-do chat. */
export const todoEnv = (label?: RunLabel): Record<string, string> => (label ? { SWITCHBOARD_TODO: JSON.stringify(label) } : {})
/** Done: off the list (or the tray) and into the finished archive; by is the chat that did it, none for the user. */
export function finishItem(d: TodoDoc, id: string, by?: string, now = Date.now()): TodoDoc {
  const t = d.todo.find(x => x.id === id)
  if (!t) { const s = d.suggested?.find(x => x.id === id); return s ? tickSuggestion(d, s, by, now) : d }
  return closeKin(removeItem(withTicked(d, [tickRow(t, by, now), ...d.ticked ?? []]), id, now), t, now)
}
/** finishItem for whatever closes items by itself. */
const autoFinish = (d: TodoDoc, id: string, by?: string, now = Date.now()): TodoDoc => (d.todo.some(x => x.id === id && !proven(x)) ? d : finishItem(d, id, by, now))
/** The finished row keeps name, why and title, so Put back brings a hand step back as one; a gate or a start means nothing once done. */
const tickRow = ({ chat: _c, host: _h, at: _a, needsOk: _n, notBefore: _b, when: _w, whenAt: _s, ...t }: TodoItem, by: string | undefined, now: number): TickedItem => ({ ...t, at: now, ...(by ? { by } : {}) })
/**
 * The done item's own chat left other suggestions; the ones that say the same thing (two or more distinctive words, half of
 * theirs) go with it, tombstoned. Same chat alone is not enough: a chat leaves several unrelated lines.
 */
function closeKin(d: TodoDoc, t: TodoItem, now: number): TodoDoc {
  if (!t.from) return d
  const mine = keys(t.text)
  const kin = (d.suggested ?? []).filter(s => {
    if (s.from !== t.from || s.why === 'missed') return false
    const k = keys(s.text), n = k.filter(w => mine.includes(w)).length
    return n >= 2 && n / k.length >= 0.5
  })
  // The chat's own asks it was flagged as missing: its follow-up (a Release or Merge back) being done means they shipped.
  // Shares a distinctive word with the follow-up too, so an unrelated ask the chat skipped stays.
  const asks = /^(release|merge|ship|publish)\b/i.test(t.text) ? (d.suggested ?? []).filter(s => s.from === t.from && s.why === 'missed' && keys(s.text).some(w => mine.includes(w))) : []
  return asks.reduce((o, s) => tickSuggestion(o, s, undefined, now), kin.reduce((o, s) => dismissSuggestion(o, s.id, now), d))
}
export function startTodo(d: TodoDoc, id: string, chat: string | undefined, now = Date.now()): TodoDoc {
  return { ...d, todo: d.todo.map(x => { if (x.id !== id) return x; const { chat: _c, host: _h, stopped: _s, ...rest } = x; return { ...rest, at: now, ...(chat ? { chat, host: hostId() } : {}) } }) }
}
/** Started by hand, in a new chat or a running one: the OK, the date and the start it overrode are cleared, so an unfinished chat leaves it stopped, not asking again. */
export function handStart(d: TodoDoc, ids: string[], chat: string, now = Date.now()): TodoDoc {
  const waits = d.todo.filter(t => ids.includes(t.id) && (t.when || t.notBefore)).map(t => t.id)
  const out = ids.reduce((o, id) => startTodo(o, id, chat, now), waits.length ? setWhen(d, waits, null, now) : d)
  return { ...out, todo: out.todo.map(t => {
    if (!ids.includes(t.id)) return t
    const { proof: _p, fromOrigin: _f, ...rest } = t
    const row = { ...rest, ...(t.needsOk ? { needsOk: false } : {}) }
    touched.add(row)
    return row
  }) }
}
/** Not started and marked stopped: the item stays on the list, and only Start again runs it. */
const stopItem = (d: TodoDoc, id: string, now: number): TodoDoc => ({ ...d, todo: startTodo(d, id, undefined, now).todo.map(x => (x.id === id ? { ...x, stopped: true as const } : x)) })

/** Left lines the chat may still do itself: held they stay out of Suggested (show), with no chat they are back. One ms newer, so a merge takes the change and the line keeps its age. */
function holdTray(d: TodoDoc, hit: (s: TodoItem) => boolean, chat?: string): TodoDoc {
  if (!d.suggested?.some(hit)) return d
  return { ...d, suggested: d.suggested.map(s => { if (!hit(s)) return s; const { chat: _c, host: _h, ...rest } = s; return { ...rest, at: s.at + 1, ...(chat ? { chat, host: hostId() } : {}) } }) }
}

/** A handoff: the item, and the Left lines held for the chat, follow it to the fresh one. */
export function moveChat(d: TodoDoc, from: string, to: string, now = Date.now()): TodoDoc {
  const hit = d.todo.filter(x => x.chat === from)
  return holdTray(hit.reduce((out, x) => startTodo(out, x.id, to, now), d), s => s.chat === from, to)
}

// A chat started from an item takes a while to show in the chat list.
export const START_GRACE_MS = 2 * 60_000
/** Items this machine started whose chat is no longer live here go back to not started, marked stopped: only Start again runs them. Left lines held for such a chat are back in Suggested. */
export function clearGone(input: TodoDoc, live: Set<string>, now = Date.now()): TodoDoc {
  const d = holdTray(input, s => !!s.chat && s.host === hostId() && !live.has(s.chat))
  const gone = new Set(d.todo.filter(x => x.chat && x.host === hostId() && !live.has(x.chat) && now - x.at > START_GRACE_MS).map(x => x.id))
  const out = [...gone].reduce((o, id) => startTodo(o, id, undefined, now), d)
  return gone.size ? { ...out, todo: out.todo.map(x => (gone.has(x.id) ? { ...x, stopped: true as const } : x)) } : d
}

/** The ids of known items an answer names, each as a whole word. */
export function parseDoneIds(answer: string, ids: string[]): string[] {
  const words = new Set(answer.toLowerCase().split(/[^a-z0-9_-]+/))
  return ids.filter(id => words.has(id.toLowerCase()))
}

export function finishPrompt(left: TodoItem[], p: ChatProgress): string {
  const said = [...(p.report?.done ?? []), ...(p.asked ?? [])].map(s => `- ${s}`).join('\n')
  return `Open to-do items for a project, one per line as "id: text":\n${left.map(l => `${l.id}: ${l.text}`).join('\n')}\n\n`
    + `A coding chat in the project just finished. What it did and what it was asked:\n${said}\n\n`
    + 'Which open items are now done? Answer with their ids only, comma separated, or "none".'
}

/** A chat's standup Left items, cleaned, once each. Its open tasks stay on its card, and For you stays there too: the to-do is for later work. */
const leftTexts = (p: ChatProgress) => [...new Set((p.report?.left ?? []).map(clean).filter(Boolean))]

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
/** Whether a Left line and an item say the same thing: one holds the other, or most of the shorter one's longer words are in both. */
export function mentions(a: string, b: string): boolean {
  const x = words(a), y = words(b)
  if (!x || !y) return false
  return x.includes(y) || y.includes(x) || overlap(x, y, 2)
}
/** Most of the shorter one's longer words (at least min) are in both. */
function overlap(x: string, y: string, min: number): boolean {
  const [short, long] = x.length < y.length ? [x, y] : [y, x]
  const key = short.split(' ').filter(w => w.length > 3), has = new Set(long.split(' '))
  // Word overlap, not meaning; the quick model call in todoFinished covers the rest.
  return key.length >= min && key.filter(w => has.has(w)).length / key.length >= 0.7
}
/** todo_add's repeat check: no substring match, so "CI" never swallows "Add CircleCI config". */
const repeats = (a: string, b: string) => { const x = words(a), y = words(b); return !!x && !!y && (x === y || overlap(x, y, 3)) }

const WHYS = new Set<string>(['blocked', 'you', 'scope', 'later', 'missed'])
/** Why a Left line was left, from its words. */
export function whyLeft(text: string): TodoWhy {
  const t = text.toLowerCase()
  // Keyword guess; swap in a quick model call if these read wrong too often.
  if (/out of scope|not in scope|unrelated|separate (task|chat|pr)|beyond (this|the) (task|brief)/.test(t)) return 'scope'
  if (/\bblocked\b|\bblocker|waiting (on|for)|waits (on|for)|no access|missing (key|token|access|credentials)/.test(t)) return 'blocked'
  // No 'you' guess: For you lines are the hand steps, and a word guess dropped real work ("add retries to your handler").
  return 'later'
}

/** The chat's name now, so a suggestion still says it after the chat leaves the list. */
const chatName = (id: string) => hub.get().chats.find(c => c.sessionId === id)?.name?.slice(0, 64)

const VERBS = new Set(('add set re-run rerun run fix build make write create update remove delete drop replace rename move merge split check test verify review audit confirm ' +
  'wire hook connect ship release publish deploy push pull install uninstall configure enable disable turn show hide display list print log record save load open close ' +
  'start stop restart reload retry rebuild refactor simplify clean tidy port migrate upgrade bump revert undo restore handle support allow block prevent guard ' +
  'document explain describe research investigate find look trace debug profile measure benchmark compare decide choose pick design draft sketch redesign polish ' +
  'tune adjust change edit extend expand reduce cut trim cap limit sync import export copy paste send post call fetch read parse render sort filter group ' +
  'track watch monitor notify alert warn ask tell ping sign log rotate revoke grant approve reject accept dismiss tick mark flag tag name label ' +
  'map rework wrap implement introduce expose surface include exclude skip combine blocked waiting needs need wait try use apply keep make ensure give take get put prefer move teach train index scan seed backfill dedupe cover finish complete continue resume').split(' '))
// Steps addressed to Kenneth: For you work, never a to-do.
const HAND = /^(commit|quit|type|say go|reconnect|let the other|leave (out|unstaged)|delete the old|reload (vs ?code|each|the)|give me|approve or drop|open a new chat|log (out|in) of|sign (in|out)|close (vs ?code|the chats?)|keep waiting|reload (the )?window|call me|phone me)\b/i
/** The line without a leading "Before/After/Once/When/Next ..." clause, a short "Label (note):" and a list number. */
const lead = (text: string) => {
  let t = text.trim().replace(/^(?:before|after|once|when|next)\b[^,:]*[,:]\s*/i, '')
  const m = /^([^:]{1,60}?)(?:\s*\([^)]*\))?:\s+(.+)$/.exec(t)
  if (m) t = m[2]
  return { t: t.replace(/^\d+[.)]\s+/, ''), label: m?.[1] }
}
// Openers that make a line a statement: determiners, pronouns, numbers, adverb clauses.
const STATEMENT = new Set('the a an this that these those it its there i we you they he she one once some all no also still currently now just only already yet maybe probably sometimes often because if so'.split(' '))
const AUX = new Set(['is', 'are', 'was', 'were', 'has', 'have', 'had', "hasn't", "haven't", "doesn't", "didn't", "isn't", "won't", "can't", 'would', 'could', 'will', 'should', 'need', 'needs'])
/** A real to-do: an imperative. Kept when it opens on a known verb; otherwise kept unless it reads as a statement (determiner, pronoun, number or gerund opener, "JustTCG answers", or a finite auxiliary early). Hand steps fail. */
export function actionLine(text: string): boolean {
  const { t, label } = lead(text)
  if (HAND.test(t)) return false
  // "Verify X once on a board: clicking ..." opens on a verb before its label is stripped.
  if (VERBS.has(text.trim().split(/\s+/)[0].toLowerCase().replace(/[^a-z-]/g, ''))) return true
  const raw = t.split(/\s+/), w = raw.map(x => x.toLowerCase().replace(/[^a-z0-9'-]/g, ''))
  if (!w[0]) return false
  if (VERBS.has(w[0]) || (w[0] === 'also' && VERBS.has(w[1] ?? ''))) return true
  if (label && /\b(fix|plan|proposed|to-do|todo|task)\b/i.test(label)) return true
  // A quoted title, a question, or a place or time opener with no verb up front is not a task.
  if (/^["`]/.test(t) || questionLike(t) || (/^(on|in|at|for|with|from|your|my)$/.test(w[0]) && !w.slice(1, 4).some(x => VERBS.has(x)))) return false
  if (STATEMENT.has(w[0]) || /^\d/.test(w[0]) || (w[0].endsWith('ing') && w[0].length > 5)) return false
  // A CamelCase name opener ("JustTCG answers ...") is a subject, not a verb.
  if (/^[A-Z][a-z0-9]*[A-Z]/.test(raw[0])) return false
  for (const x of w.slice(0, 5)) { if (VERBS.has(x)) break; if (AUX.has(x)) return false }
  // "... still say", "... no longer", "Your x is": a state report, unless a verb comes first.
  const head = w.slice(0, 10)
  for (const [i, x] of head.entries()) {
    // Nouns like list, approve or name sit on the verb list, so only an opener verb ends the scan.
    if (w[0] === 'your' && AUX.has(x)) return false
    if (VERBS.has(x) && i < 3 && w[0] !== 'your') break
    if (x === 'still' || x === 'already' || x === 'currently' || (x === 'no' && head[i + 1] === 'longer')) return false
  }
  return true
}
// Questions and complaints typed at a chat are not work to do.
const QUESTION = /^(sorry\b|how come\b|why\b|is it because\b|are we\b|are they\b|is (this|that|there)\b|did you\b|do you\b|does\b|what (is|s|are)\b|where (is|s|are)\b|when (is|will|did)\b|who\b)|\bhow come\b|\bis it because\b/
const questionLike = (t: string) => QUESTION.test(t.toLowerCase().replace(/[^a-z0-9?' ]+/g, ' ').replace(/\s+/g, ' ').trim())

/** Paths that are never a to-do project: test and cache dirs. */
export const junkPath = (p: string) => [path.join(os.homedir(), '.cache'), os.tmpdir(), '/tmp', '/private/tmp', '/var/folders'].some(j => { const f = foldPathCase(p), q = foldPathCase(j); return f === q || f.startsWith(q + path.sep) })

/** The item ticked in the last week with the same words as text: todo_add's twin check and the suggestion filter. */
const twinOf = (d: TodoDoc, text: string, now: number) => d.ticked?.find(t => now - t.at < RECENT_MS && words(t.text) === words(text))

/** This chat's lines as suggestions, skipping junk, a tombstone, a known id and text an open item or suggestion already says; then prune. */
function suggest(d: TodoDoc, p: ChatProgress, texts: string[], now: number, why: (t: string) => TodoWhy, idOf = leftId, strict = true, titles: Record<string, string> = {}): TodoDoc {
  const add: TodoItem[] = [], had = d.suggested ?? [], name = chatName(p.sessionId)
  for (const raw of texts) {
    const text = workText(raw)
    if (!text || (strict && !actionLine(text))) continue
    const id = idOf(p.sessionId, text)
    if (Object.hasOwn(d.removed, id) || [...d.todo, ...had, ...add].some(l => l.id === id || sameWork(l.text, text)) || twinOf(d, text, now)) continue
    const short = shortOf(text, titles[raw] ?? titles[text])
    add.push({ id, text, at: now, from: p.sessionId, ...(name ? { name } : {}), why: why(text), ...(short ? { short } : {}) })
  }
  return prune(add.length ? withSuggested(d, [...had, ...add]) : d, now)
}

/** Whole-word match on normalized text, so an open "CI" never matches "Decide pricing". */
const sameWork = (a: string, b: string) => { const x = words(a), y = words(b); return !!x && !!y && (` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `) || overlap(x, y, 2)) }
// Oldest first, then smallest id: every machine keeps the same one of two duplicates.
const byAge = <T extends { id: string; at: number }>(xs: T[]) => [...xs].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

export type ShippedSources = { commits: Array<{ sha: string; subject: string; at: number; body?: string }>; changelog: string[] }
const STOP = new Set('the and for with that this from into when then than have has not are was were its their about after before under over each only also more most some such what which while will would should could there here your you our out all any can but via per use used using'.split(' '))
const keys = (t: string) => [...new Set(words(t).split(' ').filter(w => w.length > 3 && !STOP.has(w)).map(w => w.slice(0, 5)))]
/** Strong overlap on distinctive words: 3 or more shared and 75% of the longer side. */
const shippedBy = (a: string[], b: ReadonlySet<string>) => {
  const n = a.filter(w => b.has(w)).length
  return n >= 3 && n / Math.max(a.length, b.size) >= 0.75
}
// Keyed and matched once per read of the sources: thousands of lines against every open item, on every to-do refresh.
type Shipped = { sha: string; subject: string }
const srcKeys = new WeakMap<ShippedSources, { commits: Set<string>[]; changelog: Set<string>[]; found: Map<string, Shipped | undefined> }>()
const keysOf = (src: ShippedSources) => {
  let k = srcKeys.get(src)
  if (!k) srcKeys.set(src, k = { commits: src.commits.map(c => new Set(keys(c.subject))), changelog: src.changelog.map(l => new Set(keys(l))), found: new Map() })
  return k
}
function shippedIn(src: ShippedSources, text: string, at: number): Shipped | undefined {
  const k = keysOf(src), id = `${at} ${text}`
  if (k.found.has(id)) return k.found.get(id)
  const a = keys(text)
  const c = a.length < 3 ? undefined : src.commits.find((x, i) => x.at >= at && shippedBy(a, k.commits[i]))
  const line = c || a.length < 3 ? undefined : src.changelog.find((_, i) => shippedBy(a, k.changelog[i]))
  const got = c ? { sha: c.sha, subject: c.subject } : line ? { sha: 'CHANGELOG', subject: line } : undefined
  k.found.set(id, got)
  return got
}
/** Open items and suggestions that a later commit subject or a CHANGELOG line already says, ticked with the match. */
export function tickShipped(d: TodoDoc, src: ShippedSources, now = Date.now()): TodoDoc {
  let out = d
  for (const t of [...d.todo.filter(x => !x.chat), ...d.suggested ?? []]) {
    if (handStep(t) || (t as TodoItem).kept || !proven(t)) continue
    const shipped = shippedIn(src, t.text, t.at)
    if (!shipped) continue
    out = tickWith(out, t.id, shipped, now)
  }
  return out
}
/** Done with the commit or CHANGELOG line that says so, which Put back undoes. */
function tickWith(d: TodoDoc, id: string, shipped: { sha: string; subject: string }, now: number): TodoDoc {
  const out = autoFinish(d, id, undefined, now)
  return out.ticked ? { ...out, ticked: out.ticked.map(x => (x.id === id ? { ...x, shipped } : x)) } : out
}
const shippedCache = new Map<string, { key: string; src: ShippedSources }>()
// A link can point at a pipe or a device, which would hold the window.
const readable = (f: string) => { try { const s = fs.lstatSync(f); return s.isFile() && s.size < 5 << 20 } catch { return false } }
/** Tracked CHANGELOG.md at the root and one folder down (Switchboard's is extension/CHANGELOG.md), not a vendored one. */
export async function changelogFiles(root: string): Promise<string[]> {
  const r = await git(root, ['ls-files', '--', 'CHANGELOG.md', '*/CHANGELOG.md'])
  const vendored = new Set(['vendor', 'third_party', 'node_modules'])
  const ok = (f: string) => { const p = f.split('/'); return p[p.length - 1] === 'CHANGELOG.md' && p.length <= 2 && !vendored.has(p[0]) }
  return r.ok ? r.out.split('\n').filter(ok).map(f => path.join(root, f)).filter(readable) : []
}
const clMtime = (files: string[]) => files.map(f => { try { return fs.statSync(f).mtimeMs } catch { return 0 } }).join(',')
/** The repo's last 300 commit subjects and CHANGELOG lines; cached per HEAD and CHANGELOG mtime, and a failed git log is not cached. */
async function shippedSources(root: string): Promise<ShippedSources | undefined> {
  const head = (await git(root, ['rev-parse', '-q', '--verify', 'HEAD'])).out.trim()
  const files = await changelogFiles(root)
  const key = `${head}:${files.join(',')}:${clMtime(files)}`
  const hit = shippedCache.get(root)
  if (hit && hit.key === key) return hit.src
  const r = head ? await git(root, ['log', '-n', '300', '--no-show-signature', '--format=%h%x09%ct%x09%s%x00%b%x00']) : undefined
  if (!r?.ok) return hit?.src
  const parts = r.out.split('\0'), commits: ShippedSources['commits'] = []
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [sha, ct, ...x] = parts[i].trim().split('\t'), body = parts[i + 1].trim()
    if (sha && x.length) commits.push({ sha, subject: x.join('\t'), at: Number(ct) * 1000, ...(body && body.length <= 600 ? { body } : {}) })
  }
  const changelog = files.flatMap(f => { try { return fs.readFileSync(f, 'utf8').split('\n').map(l => l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim()).filter(l => l.length > 20 && !l.startsWith('#')) } catch { return [] } })
  const src = { commits, changelog }
  shippedCache.set(root, { key, src })
  return src
}
/** After the list shows: refresh the sources and tick what shipped, written back like a prune. */
function tickLater(folder: string, s: TodoStore): void {
  if (!s.root) return
  shippedSources(s.root).then(async src => {
    if (!src) return
    const d = await readDoc(s)
    if (tickShipped(d, src) !== d) await changeTodo(folder, x => tickShipped(x, src))
    await afterShipped(folder, s, src)
  }).catch(err => log.warn('Shipped check failed:', err))
}

/** The item a to-do run prompt wraps, nested wrappers included; undefined for any other text. */
export function runItem(text: string): string | undefined {
  if (!text.startsWith(RUN_PROMPT)) return undefined
  let t = text
  while (t.startsWith(RUN_PROMPT)) t = t.slice(RUN_PROMPT.length).replace(/^\s*(\(id [\w-]+[^)]*\)\s+)?(\d+\.\s+)?/, '')
  const [first, ...lines] = t.split('\n')
  const body = [first.replace(/ \(id [\w-]+(?:, needed first for \d+)?\)$/, '')]
  if (first === body[0]) return first.split(' (id ')[0].trim()
  for (const line of lines) {
    if (!line.startsWith('   ')) break
    body.push(line.slice(3))
  }
  return body.join('\n').trim()
}
/** Run prompts an older build let into the list as items, suggestions or ticked rows: the item they wrap takes the text, or the row goes when it is empty or repeats an open or ticked one. */
function unwrapRuns(d: TodoDoc, now: number): TodoDoc {
  const nested = (x: TodoItem) => runItem(x.body ?? x.text) !== undefined
  if (!d.todo.some(nested) && !d.suggested?.some(nested) && !d.ticked?.some(nested)) return d
  // The title came from the wrapped text, so it is cut again from the item's own text.
  const retext = <T extends TodoItem>(o: T, x: string) => {
    const { short: _s, body: _b, ...rest } = o
    const fields = messageFields(x), short = shortOf(fields.text)
    return { ...rest, ...fields, ...(short ? { short } : {}) }
  }
  let out: TodoDoc = d.ticked ? { ...d, ticked: d.ticked.map(t => { const x = runItem(t.body ?? t.text); return x === undefined ? t : retext(t, x) }) } : d
  const repeat = (text: string, id: string) => !text || out.todo.some(o => o.id !== id && sameWork(o.text, text)) || (out.ticked ?? []).some(k => sameWork(k.text, text))
  for (const t of d.todo) {
    const x = runItem(t.body ?? t.text)
    if (x !== undefined) out = repeat(x, t.id) ? removeItem(out, t.id, now) : { ...out, todo: out.todo.map(o => (o.id === t.id ? retext(o, x) : o)) }
  }
  for (const s of d.suggested ?? []) {
    const x = runItem(s.body ?? s.text)
    // A missed ask that is a run prompt was never an ask: the run started items already on the list.
    if (x !== undefined) out = s.why === 'missed' || repeat(x, s.id) ? dismissSuggestion(out, s.id, now) : { ...out, suggested: out.suggested?.map(o => (o.id === s.id ? retext(o, x) : o)) }
  }
  return out
}

/**
 * The list without junk. A For you hand step, open (accepted) or suggested. Suggestions: wrapped blocks or nudges (workText),
 * a pointer at an open item's id, a repeat of an open item or an older suggestion. Open items: an exact repeat that a chat
 * added and nobody accepted (no -ok id); accepted and typed items stay. Order free: the same set prunes the same on every
 * machine. Drops are tombstoned, so sync keeps them gone. d itself when nothing goes.
 */
export function prune(input: TodoDoc, now = Date.now()): TodoDoc {
  const d = unwrapRuns(input, now)
  const open = new Set(d.todo.map(t => t.id))
  const pointsAt = (x: TodoItem) => [...x.text.matchAll(/\b[0-9a-f]{8}(?:-ok)?\b/g)].some(m => m[0] !== x.id && open.has(m[0]))
  let out = d
  const seen = new Set<string>()
  for (const t of byAge(d.todo)) {
    const w = words(t.text)
    if (handStep(t) || (seen.has(w) && t.from && !t.chat && !t.kept && !t.id.endsWith('-ok'))) out = removeItem(out, t.id, now)
    else seen.add(w)
  }
  const kept: TodoItem[] = []
  for (const s of byAge(d.suggested ?? [])) {
    if (handStep(s) || !workText(s.text, s.why === 'missed') || (s.why === 'missed' ? questionLike(s.text) || chatty(s.text) : !actionLine(s.text)) || pointsAt(s) || [...out.todo, ...kept].some(l => sameWork(l.text, s.text))) out = dismissSuggestion(out, s.id, now)
    else kept.push(s)
  }
  const n = input.todo.length + (input.suggested?.length ?? 0) - out.todo.length - (out.suggested?.length ?? 0)
  return n ? { ...out, cleared: n } : out
}
const addLeft = (d: TodoDoc, p: ChatProgress, texts: string[], now: number, titles?: Record<string, string>) => suggest(d, p, texts, now, whyLeft, leftId, true, titles)

// For you lines used to land as suggestions under this id; only those go, not a Left line once guessed as 'you'.
const youId = (chat: string, text: string) => leftId(chat, `you\n${text}`)
const handStep = (t: TodoItem) => t.why === 'you' && !!t.from && t.id.replace(/-ok$/, '') === youId(t.from, t.text)

const missedId = (chat: string, text: string) => leftId(chat, `missed\n${text}`)
// Talk to the chat, not work: call me, carry on from a handoff, how is it going, a system notice pasted into a turn.
const CHATTY = /^(switchboard to do in this order|cross session idle notice|switchboard stopped|subagent .* (has been quiet|no new output)|agent message from|developer reload window|(please )?(complete|do|finish) (what s|what is|everything) (left|remaining))\b|^(please )?(give me a (phone )?call|call me|phone me|ring me|text me)\b|^(please )?(continue|carry on|pick up|resume) (from|with) |^(so )?(what s|what is|how s|how is|how are|where are|where s|are you|is it) (the )?(status|progress|it going|things going|going|we at|you at|done|finished|up to)\b/
const chatty = (t: string) => CHATTY.test(t.toLowerCase().replace(/[^a-z0-9/]+/g, ' ').trim())
/** Kenneth's requests Jev found the Done list does not cover, as suggestions; one Jev now scores covered goes. */
export function addMissed(d: TodoDoc, p: ChatProgress, now = Date.now()): TodoDoc {
  const scored = p.covered?.length === p.asked?.length ? p.asked ?? [] : []
  const covered = new Set(scored.filter((_, i) => (p.covered?.[i] ?? 0) > MISSED).map(t => clean(workText(t, true) ?? t)))
  const gone = (d.suggested ?? []).filter(x => x.from === p.sessionId && x.why === 'missed' && covered.has(x.text) && x.id === missedId(p.sessionId, x.text))
  const out = gone.reduce((o, x) => dismissSuggestion(o, x.id, now), d)
  return suggest(out, p, [...new Set(missed(p).map(clean).filter(t => t && !chatty(t) && !questionLike(t)))], now, () => 'missed', missedId, false)
}

/** Kenneth approved the chat as finished, so the requests Jev scored as missed were covered after all. */
export function approvedMissed(d: TodoDoc, sessionId: string, now = Date.now()): TodoDoc {
  return (d.suggested ?? []).filter(x => x.from === sessionId && x.why === 'missed').reduce((o, x) => dismissSuggestion(o, x.id, now), d)
}

/** hub-panel.ts calls this on Approve. Always reads the list: this window may not have loaded it. No write when the chat left no missed rows. */
export async function chatApproved(sessionId: string, cwd: string): Promise<void> {
  await changeTodo(projectOf(cwd), d => approvedMissed(d, sessionId))
}

/** Accept: into the to-do keeping where it came from and why; the suggestion stays tombstoned. The new id comes from the old one, so two devices accepting it make one item. */
export function acceptSuggestion(d: TodoDoc, id: string, now = Date.now(), newId = `${id}-ok`): TodoDoc {
  const s = d.suggested?.find(x => x.id === id)
  if (!s) return d
  const { id: _i, at: _a, text, ...more } = s
  return addTodo(dismissSuggestion(d, id, now), text, now, newId, more)
}
function tickSuggestion(d: TodoDoc, s: TodoItem, by: string | undefined, now: number): TodoDoc {
  return withTicked(dismissSuggestion(d, s.id, now), [tickRow(s, by, now), ...d.ticked ?? []])
}
export function dismissSuggestion(d: TodoDoc, id: string, now = Date.now()): TodoDoc {
  if (!okId(id) || !d.suggested?.some(x => x.id === id)) return d
  return withSuggested({ ...d, removed: { ...d.removed, [id]: now } }, d.suggested.filter(x => x.id !== id))
}

/**
 * A chat ended (SessionEnd) without reaching Done: its standup Left lines become suggestions;
 * its items go back to not started, marked stopped like clearGone: a reload or a kill ends a chat that may come back
 * (To-do 240 mid-question), and autopilot's tried set does not outlive a reload. A handoff never comes here.
 * waits: it resumes after its usage limit, so its items stay its own and its Left lines are held for it.
 */
export function afterEnd(d: TodoDoc, p: ChatProgress, now = Date.now(), add = leftTexts(p), titles?: Record<string, string>, waits = false): TodoDoc {
  if (p.state === 'done') return d
  if (waits) return holdTray(addLeft(d, p, add, now, titles), s => ownLeft(s, p.sessionId), p.sessionId)
  let out = holdTray(d, s => s.chat === p.sessionId)
  for (const t of d.todo.filter(x => x.chat === p.sessionId)) out = stopItem(out, t.id, now)
  return addLeft(out, p, add, now, titles)
}

const leftId = (chat: string, text: string) => crypto.createHash('sha1').update(`${chat}\n${text}`).digest('hex').slice(0, 8)
/** An open Left line of this chat, not one of its missed asks. */
const ownLeft = (l: TodoItem, chat: string) => l.from === chat && !l.chat && l.id === leftId(chat, l.text)

/**
 * A chat reached Done: the ids the model named are done; items it worked on are done unless its Left
 * mentions them (then open again, not started); its Left and For you lines replace the suggestions it made before.
 * add: the Left lines laterOnly kept, titles: the model's short title per line. Only adding goes by it, so a wrong filter answer never tombstones a line the chat still lists.
 */
export function afterFinish(d: TodoDoc, p: ChatProgress, doneIds: string[], now = Date.now(), add?: string[], titles?: Record<string, string>): TodoDoc {
  const texts = leftTexts(p)
  const fresh = new Set(texts.map(t => leftId(p.sessionId, t)))
  // Only the model's guesses can be put back; the user's Done and the chat's own items cannot.
  let out = doneIds.reduce((o, id) => autoFinish(o, id, p.sessionId, now), d)
  // Older docs hold auto added Left items in todo; those and the suggestions both follow the chat's latest Left.
  for (const l of out.todo) if (proven(l) && l.from === p.sessionId && !l.chat && l.id === leftId(p.sessionId, l.text) && !fresh.has(l.id)) out = removeItem(out, l.id, now)
  for (const l of out.suggested ?? []) if (l.from === p.sessionId && l.id === leftId(p.sessionId, l.text) && !fresh.has(l.id)) out = dismissSuggestion(out, l.id, now)
  out = holdTray(out, s => s.chat === p.sessionId)
  // Held and not done: open again if its Left names it, else (or not proven) stopped, so only Start again runs it.
  for (const t of out.todo.filter(x => x.chat === p.sessionId)) out = proven(t) && texts.some(l => mentions(l, t.text)) ? startTodo(out, t.id, undefined, now) : stopItem(out, t.id, now)
  return addLeft(out, p, add ?? texts, now, titles)
}

/** The picked items with their open prerequisites first, each once, in list order. */
export function runOrder(todo: TodoItem[], ids: string[]): TodoItem[] {
  const out: TodoItem[] = [], seen = new Set<string>()
  const visit = (t: TodoItem) => {
    if (seen.has(t.id)) return
    seen.add(t.id)
    for (const pre of todo.filter(x => x.before === t.id)) visit(pre)
    out.push(t)
  }
  for (const t of todo) if (ids.includes(t.id)) visit(t)
  return out
}

/**
 * Auto-start: the items one fresh chat should run in this window's project, or none. folder: the project this window
 * owns (none: a mirror). busy: held for another reason. live: live chat ids; one holding an item here keeps it busy,
 * other chats in the project do not. pilot: the project's switch over the global on; paused starts nothing, running
 * chats go on. limited: a usage limit is used up or a retry waits. tried: items
 * auto-started before, never again (a chat that keeps failing to start would loop). pilot.max: how many to-do chats
 * may run at once here, 1 when unset. resumed: when a chat in it was last
 * resumed after a usage limit. A claim or a resume still in its grace counts as busy: that chat is not live yet.
 * failedAt: the last auto claim origin did not confirm (offline, rejected); nothing for SYNC_MS after it.
 */
export function autoStartPlan(s: { on: boolean; pilot?: TodoPilot; folder?: string; todo: TodoItem[]; busy: boolean; live?: Set<string>; limited: boolean; memory?: { level: number; chats: number }; tried: Set<string>; now: number; resumed?: number; failedAt?: number; trees?: string[] }): { folder: string; items: TodoItem[] } | undefined {
  if (!(s.pilot?.on ?? s.on) || s.pilot?.paused || !s.folder || s.busy || s.limited) return undefined
  if (s.memory && ((s.memory.level === 2 && s.memory.chats >= 8) || (s.memory.level === 4 && s.memory.chats >= 4))) return undefined
  if (runningChats(s.todo, s.live, s.now).size >= (s.pilot?.max ?? 1)) return undefined
  if (s.resumed !== undefined && s.now - s.resumed <= START_GRACE_MS) return undefined
  if (s.failedAt !== undefined && s.now - s.failedAt < SYNC_MS) return undefined
  const items = nextAutoRun(s)
  return items && { folder: s.folder, items }
}

/** The to-do chats at work: live here, or claimed within the grace. */
export const runningChats = (todo: TodoItem[], live: Set<string> | undefined, now: number) =>
  new Set(todo.flatMap(x => (x.chat && (live?.has(x.chat) || now - x.at <= START_GRACE_MS) ? [x.chat] : [])))

const nameOf = (x: TodoItem) => x.short ?? x.text
type Gate = Parameters<typeof nextAutoRun>[0] & { live?: Set<string>; pilot?: TodoPilot; limited?: boolean; resetAt?: number }
/** When the first item starts once gone are off the list: now, a start time, or never while every slot stays taken. */
function startsFrom(s: Gate, gone: TodoItem[] = []): number | undefined {
  const todo = s.todo.filter(x => !gone.includes(x)), ready = (now: number) => !!nextAutoRun({ ...s, trees: [], todo, now })
  const times = [s.now, ...todo.flatMap(x => (x.notBefore && x.notBefore > s.now ? [x.notBefore] : []))].sort((a, b) => a - b)
  return runningChats(todo, s.live, s.now).size < (s.pilot?.max ?? 1) && ready(times[times.length - 1]) ? times.find(ready) : undefined
}
const chatsEnd = (n: number) => (n > 1 ? 'the running chats finish' : 'the running chat finishes')
/** With nothing ready: the first start time a chat is free for, else what has to be done first: a running item, all of them, or the item a chain hangs on. */
function startsWhen(s: Gate, held: Holds): TodoHold | undefined {
  const day = (at: number) => clockDay(at, s.now)
  const first = startsFrom(s)
  if (first !== undefined) return s.limited && !(s.resetAt && s.resetAt <= first) ? limitHold(s.resetAt) : { kind: 'waiting', text: `Next to-do starts at ${day(first)}` }
  const once = (what: string, at: number): TodoHold => {
    const from = Math.max(at, (s.limited && s.resetAt) || 0)
    return { kind: 'waiting', text: `Next to-do starts when ${what}${from > s.now ? `, not before ${day(from)}` : ''}` }
  }
  const chats = runningChats(s.todo, s.live, s.now), busy = s.todo.filter(x => x.chat && chats.has(x.chat))
  const soonest = (xs: TodoItem[]) => xs.flatMap(x => { const at = startsFrom(s, [x]); return at === undefined ? [] : [{ x, at }] }).sort((a, b) => a.at - b.at)[0]
  const one = soonest(busy), all = one || !busy.length ? undefined : startsFrom(s, busy)
  if (one) return once(`${nameOf(one.x)} is done`, one.at)
  if (all !== undefined) return once(chatsEnd(chats.size), all)
  const roots = s.todo.filter(x => !busy.includes(x) && held.get(x.id) && held.get(x.id) !== 'after' && s.todo.some(y => y.when?.after === x.id || y.id === x.before))
  const ask = roots.find(x => held.get(x.id) === 'ok' && nextAutoRun({ ...s, trees: [], todo: s.todo.filter(y => y !== x) }))
  const root = soonest(roots.filter(x => held.get(x.id) !== 'ok'))
  return root ? once(`${nameOf(root.x)} is done`, root.at) : ask ? { kind: 'waiting', text: `Next to-do waits: ${nameOf(ask)} needs your OK` } : undefined
}
const limitHold = (resetAt?: number): TodoHold => ({ kind: 'limit', text: `Next to-do waits for the usage limit to reset${resetAt ? ` at ${clock(resetAt)}` : ''}` })

export const cameFrom = (t: TodoItem) => (t.fromOrigin === 'box' ? 'another computer or a container chat' : 'another computer')

export type TodoHold = { kind: 'waiting' | 'running' | 'limit' | 'sync' | 'paused' | 'memory'; text: string }
/**
 * Why autoStartPlan holds the next item, as the to-do list says it: the same gates in the same order. label names a
 * chat or file a live chat waits on; resetAt: when the usage limit resets (epoch ms).
 */
export function holdReason(s: { on: boolean; pilot?: TodoPilot; folder?: string; todo: TodoItem[]; limited: boolean; memory?: { level: number; chats: number }; resetAt?: number; live?: Set<string>; links?: Array<{ from: string; to: string[] }>; label?: (id: string) => string; open?: (id: string) => string | undefined; tried: Set<string>; now: number; resumed?: number; failedAt?: number; trees?: string[]; sync?: TodoSync }): TodoHold | undefined {
  if (!(s.pilot?.on ?? s.on) || !s.folder) return undefined
  const held = holds(s.todo, s.now), ready = nextAutoRun({ ...s, trees: [] }, held), later = ready ? undefined : startsWhen(s, held)
  if (!ready && !later && s.todo.some(t => t.fromOrigin && !t.chat)) return { kind: 'waiting', text: `This item came from ${cameFrom(s.todo.find(t => t.fromOrigin && !t.chat)!)}${s.sync?.only === false ? ', and this repo is not on GitHub, so Switchboard cannot check who can push to it' : ''}. Approve it here to run it.` }
  if (!ready && !later) return undefined
  if (s.pilot?.paused) return { kind: 'paused', text: 'Next to-do waits: autopilot is paused' }
  if (later) return later
  if (s.limited) return limitHold(s.resetAt)
  if (s.memory && ((s.memory.level === 2 && s.memory.chats >= 8) || (s.memory.level === 4 && s.memory.chats >= 4))) return { kind: 'memory', text: `Next to-do waits: memory is low and ${s.memory.chats} chats are open` }
  const full = runningChats(s.todo, s.live, s.now).size >= (s.pilot?.max ?? 1)
  const busy = full ? s.todo.filter(x => x.chat && s.live?.has(x.chat)) : []
  if (busy.length) {
    // None when more run than max, or its chat has other items open.
    const one = busy.find(x => startsFrom(s, [x]) !== undefined), live = one ?? busy[0]
    // open: the chat a wait lands on now (after a handoff), undefined once it finished; none left open reads as running.
    const open = (s.links?.find(l => l.from === live.chat)?.to ?? []).flatMap(id => { const t = s.open ? s.open(id) : id; return t ? [s.label?.(t) ?? t] : [] })
    if (open.length) {
      const names = open.map(title => `"${title}"`).join(' and ')
      return { kind: 'waiting', text: `Next starts when ${names} ${open.length === 1 ? 'is' : 'are'} done ("${nameOf(live)}" needs ${open.length === 1 ? 'it' : 'them'}).` }
    }
    return { kind: 'running', text: `Next to-do starts when ${one ? `${nameOf(one)} finishes` : chatsEnd(new Set(busy.map(x => x.chat)).size)}` }
  }
  // The same order as autoStartPlan: resumed, failed start, then the claim grace.
  if (s.resumed !== undefined && s.now - s.resumed <= START_GRACE_MS) return { kind: 'running', text: 'Next to-do waits for a chat that is just starting' }
  if (s.failedAt !== undefined && s.now - s.failedAt < SYNC_MS) return { kind: 'sync', text: 'Next to-do waits: the last start failed, retrying' }
  if (full) return { kind: 'running', text: 'Next to-do waits for a chat that is just starting' }
  if (nextAutoRun(s, held)) return undefined
  const tree = s.todo.map(t => mergeGate(t.text, s.trees)).find(Boolean)
  return tree ? { kind: 'waiting', text: `Next to-do waits for Ship to merge ${tree}` } : undefined
}

/**
 * The worktree an item waits on ("once Ship has merged <tree>", "After the worktree <tree> merges") while Ship still
 * lists it in trees; a chat picked up before the merge can only wait (To-do 24 in clearcard).
 */
export function mergeGate(text: string, trees: string[] = []): string | undefined {
  return trees.find(n => {
    const e = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const at = `(?<![\\w-])${e}(?![\\w-])`
    // "merges"/"merged" after the name, so "has merge conflicts" is not a gate
    return new RegExp(`\\b(after|once|when)\\b[^.]*?(\\bmerged?\\b[^.]*${at}|${at}[^.]*\\bmerge[sd]\\b)`, 'i').test(text)
  })
}


/** The open item t runs after; none once that one is off the list, or when it waits for t itself (when.after, or t is its prerequisite). */
function waitsFor(t: TodoItem, open: TodoItem[]): TodoItem | undefined {
  const to = t.when?.after ? open.find(x => x.id === t.when?.after) : undefined, seen = new Set(to ? [to] : [])
  // shortcut: reads the whole list per link, about 1 s for 500 items in one chain; index it by id if lists grow to that
  for (const x of seen) for (const y of open) if (y.id === x.when?.after || y.before === x.id) seen.add(y)
  return seen.has(t) ? undefined : to
}
// Which reason a chain of items shows when several hold it.
const HOLD_ORDER = ['blocked', 'you', 'ok', 'parked', 'stopped', 'date', 'after'] as const
type Held = (typeof HOLD_ORDER)[number]
/** Why auto-start leaves an item alone, nor starts anything it is needed for; none when it would start. Mirrored by web/lib/todo.ts holdOf; Start by hand skips it. */
const hold = (t: TodoItem, now: number, open: TodoItem[]): Held | undefined =>
  t.why === 'blocked' ? 'blocked' : t.why === 'you' ? 'you' : t.needsOk ? 'ok' : t.when?.parked && !t.notBefore ? 'parked'
    : t.chat || t.stopped ? 'stopped' : t.notBefore && t.notBefore > now ? 'date' : waitsFor(t, open) ? 'after' : undefined
type Holds = Map<string, Held | undefined>
const holds = (open: TodoItem[], now: number): Holds => new Map(open.map(t => [t.id, hold(t, now, open)]))
// A start time that came goes before the rest, the earliest first; a parked item joins at its place.
const due = (t: TodoItem, now: number) => (t.notBefore && !t.when?.parked && t.notBefore <= now ? t.notBefore : Number.MAX_SAFE_INTEGER)

/** The first item in the queue that starts with its prerequisites all ready; those items in run order. */
export function nextAutoRun(s: { todo: TodoItem[]; tried: Set<string>; now: number; trees?: string[] }, held = holds(s.todo, s.now)): TodoItem[] | undefined {
  const ready = (t: TodoItem) => !held.get(t.id) && !s.tried.has(t.id) && !mergeGate(t.text, s.trees)
  for (const t of s.todo.filter(ready).sort((a, b) => due(a, s.now) - due(b, s.now))) {
    const items = runOrder(s.todo, [t.id])
    if (items.every(ready)) return items
  }
  return undefined
}

export type TodoPlan = { runs: Array<{ n: number; ids: string[] }>; held: Array<{ id: string; why: Held }> }
/**
 * What auto-start will run, in order, each run one chat with one number after seq; held: what it does not start yet and why
 * (its own or a prerequisite's). Items in a live chat are running and in neither. max: pilot.max; trees: see mergeGate.
 */
export function upcoming(all: TodoItem[], seq = 0, live = new Set<string>(), now = Date.now(), max = 1, trees: string[] = []): TodoPlan {
  const held = holds(all, now), gated = new Set(all.filter(t => mergeGate(t.text, trees)).map(t => t.id))
  const runs: TodoPlan['runs'] = [], taken = new Set<string>(), free = max - runningChats(all, live, now).size
  const left = () => all.filter(t => !taken.has(t.id))
  // A live chat's items leave the list when it is done; only a start in a slot free now still finds them there.
  const idle = () => left().filter(t => !(t.chat && live.has(t.chat)))
  const next = () => (runs.length < free ? nextAutoRun({ todo: left(), tried: gated, now }, held) : undefined)
    ?? nextAutoRun({ todo: idle(), tried: gated, now }, held) ?? nextAutoRun({ todo: idle(), tried: new Set(), now }, held)
  for (let items; (items = next());) {
    for (const t of items) taken.add(t.id)
    runs.push({ n: seq + runs.length + 1, ids: items.map(t => t.id) })
  }
  const rest = idle()
  return { runs, held: rest.map(t => { const chain = runOrder(rest, [t.id]).map(x => held.get(x.id)); return { id: t.id, why: HOLD_ORDER.find(w => chain.includes(w)) ?? 'stopped' } }) }
}

/**
 * The items claimed for chat, or d unchanged when any is gone or taken: running here, claimed within the grace (its
 * chat may not be live yet), or on another machine. manual (Run): another machine's claim past the grace is taken over,
 * since only that machine's clearGone frees it and it may be off. Auto-run also leaves one held since the plan was made,
 * here or on origin's list. Runs inside updateDoc, on the list as it is on disk.
 */
export function claimItems(d: TodoDoc, ids: string[], chat: string, live: Set<string>, now = Date.now(), manual = false): TodoDoc {
  const taken = (t: TodoItem | undefined) => !t || (!!t.chat && ((t.host !== hostId() && !manual) || live.has(t.chat) || now - t.at <= START_GRACE_MS))
  if (ids.some(id => taken(d.todo.find(x => x.id === id)))) return d
  // Without the dead chats, which taken let through.
  const open = d.todo.map(({ chat: _c, ...t }) => t)
  if (!manual && open.some(t => ids.includes(t.id) && hold(t, now, open))) return d
  const n = (d.seq ?? 0) + 1, out = manual ? handStart(d, ids, chat, now) : ids.reduce((o, id) => startTodo(o, id, chat, now), d)
  const todo = out.todo.map(t => {
    if (!ids.includes(t.id)) return t
    const { auto: _a, proof: _p, ...rest } = t
    const row = { ...rest, run: n, ...(manual ? {} : { auto: true as const }) }
    if (manual) touched.add(row)
    return row
  })
  return { ...out, todo, seq: n, streak: d.streak ?? n }
}

/**
 * claimItems on the stored list; false when another window or tap got there first. Auto-start on a synced list waits
 * for origin to take the claim (claimRemote), so two devices cannot both start an item; offline it starts nothing.
 * Run (manual) claims locally and pushes on the next sync: a person pressed it.
 */
/** tried: gets the ids once claimed, so auto-start never picks them again; an unconfirmed claim leaves them for later. */
export async function claimTodo(folder: string, ids: string[], chat: string, live: Set<string>, manual = false, optIn = readOptIn(), tried?: Set<string>): Promise<boolean> {
  const ok = await claimOnce(folder, ids, chat, live, manual, optIn)
  if (ok) for (const id of ids) tried?.add(id)
  return ok
}

async function claimOnce(folder: string, ids: string[], chat: string, live: Set<string>, manual: boolean, optIn: Record<string, true>): Promise<boolean> {
  const s = await storeOf(folder), asked = !manual && s.root ? await syncFor(folder, s.root, optIn) : undefined
  await asked?.who?.()
  const claim = (d: TodoDoc) => {
    // The fetch for a claim can replace the prompt or its options after planning.
    if (asked && !mayStart(s.root!, d, ids)) return d
    return claimItems(d, ids, chat, live, Date.now(), manual)
  }
  if (s.root && asked?.mode.state === 'synced') {
    const d = await claimRemote(s.root, claim, { onFailure: why => startFailed(folder, ids, why) })
    if (d) show(folder, guarded(s.root, d))
    return !!d
  }
  let ok = false
  // updateDoc may run fn again on a ref race, so ok follows the last run.
  await changeTodo(folder, d => { const next = claim(d); ok = next !== d; return next })
  return ok
}

/** Not held, and there at the last yes or his since: the fetch for a claim can bring more. */
function mayStart(root: string, d: TodoDoc, ids: string[]): boolean {
  const local = here(root), mine = new Set(local.items)
  return guarded(root, d, local).todo.every(t => !ids.includes(t.id) || (!t.fromOrigin && (local.shared !== false || mine.has(runKey(t)))))
}

/** An item from elsewhere that a start of ids would take along without a press of its own. */
export const unapproved = (items: TodoItem[], ids: string[]) => items.find(t => t.fromOrigin && !ids.includes(t.id))

/** The prompt a run sends: the items numbered, then how to handle prerequisites and closing. */
export function runMessage(items: TodoItem[]): string {
  // After an edit an old answer may answer something else, unless the new card asks the same.
  const settled = (t: TodoItem) => asksOf({ card: t.card, answers: t.answers?.filter(a => a.of === cardKey(t) || t.card?.asks?.some(x => x.q === a.q)) })
  const lines = items.map((t, i) => {
    const n = t.before ? items.findIndex(x => x.id === t.before) : -1
    const [first, ...rest] = (t.body ?? t.text).split('\n')
    const line = `${i + 1}. ${first} (id ${t.id}${n >= 0 ? `, needed first for ${n + 1}` : ''})`
    // Not indented: runItem reads indented lines as the item's own.
    const done = doneLines(t).map((l, k) => `${k + 1}. ${l}`).join(' ')
    return [line, ...rest.map(s => '   ' + s), ...(done ? [`Done when: ${done}`] : []), ...settled(t).map(askLine)].join('\n')
  })
  const proof = items.some(t => t.opts?.doneWhen) ? ' An item with Done when lines closes only on proof: give todo_done a proof for every line (check: its number), met with the evidence in how (the command and its result, the file, the page), or unmet or unknown when it is not shown. One line that is not met keeps the item open.' : ''
  const asks = items.some(t => settled(t).length) ? ' A Decided line is the answer to that question, and a You decide line is yours to settle with its suggestion as the default: do not ask about either.' : ''
  return [RUN_PROMPT, ...lines, '',
    "Do prerequisites first. When you find something that must be done before an item, add it to the to-do with the switchboard todo_add tool (before_id: that item's id) as a prerequisite, do it, then continue. Mark each item done with todo_done (its id) when it is finished." + proof + asks].join('\n')
}

/** An open item by id, else by its text (exact, else the one item holding it); throws when none or several. */
export function findItem(d: TodoDoc, key: string, miss?: (msg: string) => Error): TodoItem {
  const k = key.trim().toLowerCase()
  const hit = d.todo.find(t => t.id === key.trim()) ?? d.todo.find(t => t.text.toLowerCase() === k)
  if (hit) return hit
  const some = k ? d.todo.filter(t => t.text.toLowerCase().includes(k)) : []
  if (some.length === 1) return some[0]
  const msg = some.length ? `"${key}" matches ${some.length} items; use the id` : `no open to-do item matches "${key}"`
  throw miss?.(msg) ?? new Error(msg)
}

/** A todo_add or todo_done call from a chat (the ask server's MCP tools). session: the calling chat. */
export type TodoCall = { op: 'add' | 'done'; text?: string; id?: string; before?: string; /** before_id: before holds it too, for a window on an older version. */ beforeId?: string; session?: string; /** todo_add needs_ok: the item waits for Kenneth, auto-start skips it. */ needsOk?: boolean; /** todo_done: what was shown per doneWhen line, check from 1. */ proof?: { check: number; state: TodoProof['state']; how?: string }[] }

/** d with only the item that has this id: an id never finds one whose text names it. */
const only = (d: TodoDoc, id: string): TodoDoc => ({ ...d, todo: d.todo.filter(t => t.id === id), suggested: d.suggested?.filter(t => t.id === id) })

/** What the call makes of the doc, and the line the tool answers with. A prerequisite is in progress where its item is. */
export function toolStep(d: TodoDoc, c: TodoCall, now = Date.now(), id = ID()): { doc: TodoDoc; said: string } {
  if (c.op === 'done') {
    const key = c.id ?? c.text ?? '', own = c.id?.trim()
    const open = own ? only(d, own) : d
    const was = own && !open.todo.length && !open.suggested?.length ? d.ticked?.find(x => x.id === own) : undefined
    if (was) return { doc: d, said: `Already done: ${was.text}` }
    let t: TodoItem
    try { t = findItem(open, key) } catch (err) {
      // Only a key that matches nothing falls through to the tray; several matches stay an error.
      if (!(err as Error).message.startsWith('no open to-do item')) throw err
      // A chat closing its own leftover: the suggestion goes to the finished list.
      const s = findItem({ ...d, todo: open.suggested ?? [] }, key, () => err as Error)
      return { doc: tickSuggestion(d, s, c.session, now), said: `Done: ${s.text}` }
    }
    const proof = doneLines(t).map((check, i): TodoProof => {
      const p = c.proof?.find(x => x.check === i + 1), how = proofHow(p?.how)
      return { check, state: p && (how || p.state !== 'met') ? p.state : 'unknown', how }
    })
    const left = proof.flatMap((p, i) => (p.state === 'met' ? [] : [`${i + 1}. ${p.check} (${p.how ? `${p.state}: ${p.how}` : p.state === 'unmet' ? 'unmet' : 'no proof'})`]))
    const doc = proof.length ? { ...d, todo: d.todo.map(x => (x.id === t.id ? { ...x, at: now, proof } : x)) } : d
    if (left.length) return { doc, said: `Not closed: ${t.text}. Still open: ${left.join('; ')}. Finish what is missing, then call todo_done again with a proof for every line: check (its number), state, and how (the command and its result, the file or the page that shows it). If a line cannot be shown here, leave the item open and say so.` }
    return { doc: finishItem(doc, t.id, c.session, now), said: `Done: ${t.text}` }
  }
  const text = clean(c.text ?? '')
  if (!text) throw new Error('text is empty')
  // Open items only: a tray line may still be dismissed.
  const dup = d.todo.find(t => repeats(t.text, text))
  if (dup) return { doc: d, said: `Already on the list as ${dup.id}: ${dup.text}` }
  // Done in the last week, same words: a twin would run again. Looser wording is a new item.
  const twin = twinOf(d, text, now)
  if (twin) { const n = Math.floor((now - twin.at) / 864e5); return { doc: d, said: `Already done ${n ? `${n} day${n === 1 ? '' : 's'} ago` : 'today'} as ${twin.id}: ${twin.text}. Not added.` } }
  const to = c.beforeId ? findItem(only(d, c.beforeId), c.beforeId) : c.before ? findItem(d, c.before) : undefined
  const more: Partial<TodoItem> = { ...(to ? { before: to.id } : {}), ...(to?.chat ? { chat: to.chat, host: to.host } : {}), ...(to?.run && to.chat && to.chat === c.session ? { run: to.run, ...(to.auto ? { auto: true as const } : {}) } : {}), ...(c.session ? { from: c.session.slice(0, 64) } : {}), ...(c.session && chatName(c.session) ? { name: chatName(c.session) } : {}), ...(c.needsOk ? { needsOk: true } : {}) }
  return { doc: addTodo(d, text, now, id, more), said: `Added ${id}: ${text}${to ? ` (needed first for ${to.id})` : ''}${c.needsOk ? ' (needs your OK before it runs)' : ''}` }
}

/** Where a folder's lists live: its repo's ref, else a file. */
export type TodoStore = { root?: string; file?: string }

export async function storeFor(folder: string, dir = path.join(os.homedir(), '.claude', 'switchboard', 'todo')): Promise<TodoStore> {
  const root = fs.existsSync(folder) ? await repoRoot(folder) : undefined
  return root ? { root } : { file: path.join(dir, `${crypto.createHash('sha1').update(folder).digest('hex')}.json`) }
}

export function todoRefFromFiles(root: string, ref = TODO_REF): string | undefined | null {
  try {
    const { dir, common } = gitDirs(root), dirs = [...new Set([dir, common])]
    if (dirs.some(base => fs.existsSync(path.join(base, 'reftable')))) return null
    for (const base of dirs) {
      const loose = path.join(base, ref)
      if (fs.existsSync(loose)) {
        const value = fs.readFileSync(loose, 'utf8').trim()
        return /^[0-9a-f]{40,64}$/i.test(value) ? value : null
      }
    }
    for (const base of dirs) {
      const packed = path.join(base, 'packed-refs')
      if (!fs.existsSync(packed)) continue
      const row = fs.readFileSync(packed, 'utf8').split('\n').find(line => line.endsWith(` ${ref}`))
      if (row) return row.split(' ')[0]
    }
    return dirs.some(base => fs.existsSync(path.join(base, 'refs')) || fs.existsSync(path.join(base, 'packed-refs'))) ? undefined : null
  } catch { return null }
}
const revParse = async (root: string, ref: string) => {
  if (ref === TODO_REF) {
    const file = todoRefFromFiles(root, ref)
    if (file !== null) return file
  }
  const r = await git(root, ['rev-parse', '--verify', '-q', `${ref}^{commit}`]); return r.ok ? r.out.trim() : undefined
}
/** No ref yet is an empty list; a ref that cannot be read throws, so no write replaces it with an empty one. */
const docAt = async (root: string, commit: string | undefined) => {
  if (!commit) return emptyDoc()
  const hit = blobs.get(root)
  if (hit?.commit === commit) return parseDoc(hit.text)
  const r = await git(root, ['cat-file', 'blob', `${commit}:${FILE}`])
  if (!r.ok) throw new Error(`could not read the to-do list (${r.err.trim().split('\n')[0]})`)
  blobs.set(root, { commit, text: r.out })
  return parseDoc(r.out)
}
// A commit's blob never changes, and every refresh reads each repo's list again.
const blobs = new Map<string, { commit: string; text: string }>()

const size = (d: TodoDoc) => JSON.stringify(d).length
const tooBig = (d: TodoDoc) => d.todo.length > MAX_ITEMS || size(d) > MAX_BYTES
/** What a local chat left keeps that mark, so it holds without the chat's History row and on other computers. */
const mark = <T extends TodoItem>(t: T): T => (!t.local && stays(t) ? { ...t, local: true } : t)
const marked = (d: TodoDoc): TodoDoc => ({ ...d, todo: d.todo.map(mark), ...(d.suggested ? { suggested: d.suggested.map(mark) } : {}), ...(d.ticked ? { ticked: d.ticked.map(mark) } : {}) })
/** What fn makes of was; a change that grows a list past the cap is refused. */
function grown(was: TodoDoc, fn: (d: TodoDoc) => TodoDoc): TodoDoc {
  const next = marked(fn(was))
  if (tooBig(next) && size(next) > size(was)) throw new Error(`the to-do list is full (${MAX_ITEMS} items)`)
  return next
}

/** A commit holding only todo.json, on the given parents; undefined when git refused. */
async function commitDoc(root: string, d: TodoDoc, parents: string[]): Promise<string | undefined> {
  const blob = await git(root, ['hash-object', '-w', '--stdin'], undefined, `${JSON.stringify(d, null, 1)}\n`)
  if (!blob.ok) return undefined
  const tree = await git(root, ['mktree'], undefined, `100644 blob ${blob.out.trim()}\t${FILE}\n`)
  if (!tree.ok) return undefined
  const c = await git(root, [...AS, 'commit-tree', '--no-gpg-sign', tree.out.trim(), ...parents.flatMap(p => ['-p', p]), '-m', 'Switchboard to-do'])
  return c.ok ? c.out.trim() : undefined
}

// The list syncs on its own, so no hook of the repo runs, and no program its config names as the remote.
const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null', '-c', 'protocol.ext.allow=never']
/** Moves the ref only if it still points at old, so two windows never lose each other's change. */
const setRef = async (root: string, next: string, old: string | undefined) => (await git(root, ['update-ref', TODO_REF, next, old ?? NO_REF])).ok

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex')
type Own = Pick<TodoPilot, 'on' | 'paused' | 'max'>
/**
 * What only this computer knows, since a writer can copy an id, host or timestamp.
 * items: run keys that are his: on the list at the last fetch with a fresh yes that only he can push, or added, released or started here since.
 * held: ids that stay held though he is alone again. shared: someone else can push, joined until the next fetch; unsure: GitHub never said. only: the origin he said only he can push to, hashed.
 * on, paused, max: his own switches once someone else can push. known: knowList filled items.
 */
type Here = Own & { items: string[]; held?: string[]; shared?: boolean; joined?: true; unsure?: true; only?: string; known?: true }
const hereAt = (dir: string) => path.join(os.homedir(), '.claude', 'switchboard', 'todo', sha(dir) + '.here.json')
/** One per repo, since its worktrees share the list. */
const hereFile = (root: string) => { try { return hereAt(fs.realpathSync.native(gitDirs(root).common)) } catch { return hereAt(root) } }
// stopped and the answers only when set, so the keys saved before they counted still fit.
export const runKey = (t: TodoItem) => sha(JSON.stringify([t.id, t.text, t.body, t.opts, t.before, t.when, t.notBefore, !!t.needsOk, ...(t.stopped ? [true] : []), ...(t.answers ? [t.answers] : [])]))
const savedHere = (file: string): Here | undefined => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) }
  catch (err) { if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err; return undefined }
}
/** What was known before the repo's folder got another name. Only where a container chat ran: else the list is his anyway. */
const renamed = (root: string) => { const was = boxedAs(root); return was ? savedHere(hereAt(path.join(was, '.git'))) : undefined }
function here(root: string): Here {
  // Each worktree had its own file before.
  const now = savedHere(hereFile(root)) ?? renamed(root), was = savedHere(hereAt(root))
  return was ? { ...was, ...now, items: [...new Set([...now?.items ?? [], ...was.items])] } : now ?? { items: [] }
}
/** Changes the file; windows and worktrees take turns. */
const keepHere = (root: string, fn: (local: Here) => Here | Promise<Here>) => withLock(hereFile(root), async () => {
  const file = hereFile(root), next = await fn(here(root))
  if (JSON.stringify(next) !== JSON.stringify(savedHere(file))) writeJsonAtomic(file, next)
  if (hereAt(root) !== file) fs.rmSync(hereAt(root), { force: true })
  return next
})

const OWN = ['on', 'paused', 'max'] as const
const ownOf = (p?: Own): Own => ({ ...(p?.on !== undefined ? { on: p.on } : {}), ...(p?.paused ? { paused: true } : {}), ...(p?.max ? { max: p.max } : {}) })
const withOwn = (p: TodoPilot | undefined, own: Own): TodoPilot => { const { on: _o, paused: _p, max: _m, ...rest } = p ?? { at: 0 }; return { ...rest, ...ownOf(own) } }
/** The switches with someone else on the list: this computer's own; where it has none, off or paused at origin still beats the default. */
const pilotHere = (p: TodoPilot | undefined, local: Here) =>
  p || local.on !== undefined || local.paused || local.max ? withOwn(p, { on: local.on ?? (p?.on === false ? false : undefined), paused: local.paused ?? p?.paused, max: local.max }) : undefined
/** The switches where a container chat ran: the list can turn Autopilot off or down, never on or up. */
const pilotBoxed = (p: TodoPilot | undefined, local: Here) => {
  const his = pilotHere(p, local)
  return his && withOwn(his, { on: p?.on === false ? false : his.on, paused: p?.paused || his.paused, max: his.max && p?.max ? Math.min(his.max, p.max) : his.max })
}
/** next for origin: a switch fn did not change stays as origin has it. */
function forOrigin(raw: TodoPilot | undefined, was: TodoPilot | undefined, next: TodoPilot | undefined): TodoPilot | undefined {
  if (next === was || !next) return raw
  const from = (k: keyof Own) => (next[k] === was?.[k] ? raw : next)
  const { maxAt: _m, ...rest } = withOwn(next, { on: from('on')?.on, paused: from('paused')?.paused, max: from('max')?.max })
  return { ...rest, ...(from('max')?.maxAt !== undefined ? { maxAt: from('max')!.maxAt } : {}) }
}

const strict = (local: Here) => !!local.shared || !!local.unsure
/** A container chat can write the ref, so where one ran only what this computer knows is his. */
const boxed = (root: string, local: Here) => (!!local.known || local.shared !== undefined) && boxRan(root)
function guarded(root: string, d: TodoDoc, local = here(root)): TodoDoc {
  const only = strict(local), box = boxed(root, local)
  if (!only && !box && !local.held?.length) return d
  const mine = new Set(local.items), held = new Set(local.held)
  const todo = d.todo.map(t => (only || box ? mine.has(runKey(t)) : !held.has(t.id)) ? t : { ...t, needsOk: true, fromOrigin: box ? 'box' as const : true as const })
  return { ...d, todo, pilot: only ? pilotHere(d.pilot, local) : box ? pilotBoxed(d.pilot, local) : d.pilot }
}
/** d for origin. A row held here waits for him on his other computers too, which cannot tell who wrote it; what origin has already came from them. */
function heldThere(root: string, d: TodoDoc, theirs?: TodoDoc): TodoDoc {
  const local = here(root)
  if (!boxed(root, local)) return d
  const his = new Set([...local.items, ...(theirs?.todo ?? []).map(runKey)]), held = (t: TodoItem) => !t.needsOk && !his.has(runKey(t))
  return d.todo.some(held) ? { ...d, todo: d.todo.map(t => held(t) ? { ...t, needsOk: true } : t) } : d
}
/** Before a container chat starts: what is on a list nobody checked yet is his, so only what comes later is held. */
export async function knowList(root: string): Promise<void> {
  const d = await docAt(root, await revParse(root, TODO_REF))
  await keepHere(root, local => (local.known || local.unsure || local.shared !== undefined ? local : { ...local, known: true, items: [...new Set([...local.items, ...d.todo.map(runKey)])], ...ownOf(d.pilot) }))
}

async function remember(root: string, was: TodoDoc, next: TodoDoc): Promise<TodoDoc> {
  const old = new Map(was.todo.map(t => [t.id, t])), before = new Set(was.todo.map(runKey))
  return guarded(root, next, await keepHere(root, local => {
    const mine = new Set(local.items)
    const his = next.todo.filter(t => { const prev = old.get(t.id); return !prev || touched.has(t) || mine.has(runKey(prev)) })
    // Keys of items not in was belong to another window's add.
    const items = [...new Set([...local.items.filter(k => !before.has(k)), ...his.map(runKey)])]
    const held = local.held?.filter(id => !his.some(t => t.id === id))
    const set = Object.fromEntries(OWN.flatMap(k => (was.pilot?.[k] !== next.pilot?.[k] ? [[k, k === 'paused' ? !!next.pilot?.paused : next.pilot?.[k]]] : [])))
    return { ...local, items, ...(local.held ? { held } : {}), ...set }
  }))
}

/** After a fetch that worked, with origin's list merged in. alone: the yes or no asked once it was here. */
const settle = (root: string, alone: boolean | undefined) => keepHere(root, async local => {
  const tip = await revParse(root, TODO_REF), d = await docAt(root, tip), p = d.pilot, mine = new Set(local.items)
  if (!alone) {
    if (!strict(local)) return local
    const { joined, ...rest } = local, listed = new Set(d.todo.map(runKey))
    // Saved, so the next push cannot take an off or a pause back. One set on his other computer while he was alone is in the first fetch after; with no word from GitHub it counts each time.
    return { ...rest, items: local.items.filter(k => listed.has(k)), ...((joined || local.unsure || local.on === undefined) && p?.on === false ? { on: false } : {}), ...((joined || local.unsure || local.paused === undefined) && p?.paused ? { paused: true } : {}) }
  }
  const held = (local.shared ? d.todo.filter(t => !mine.has(runKey(t))) : d.todo.filter(t => local.held?.includes(t.id))).map(t => t.id), box = boxed(root, local)
  let own = ownOf(box ? pilotBoxed(p, local) : p)
  if (local.shared) {
    // The switches someone else left at origin would be his from now on. max is never unset there (mergeDocs).
    const his = pilotHere(p, local)
    own = { ...ownOf(his), ...(p?.max && !his?.max ? { max: 1 } : {}) }
    if (OWN.some(k => own[k] !== ownOf(p)[k])) {
      const at = Math.max(Date.now(), (p?.at ?? 0) + 1), maxAt = Math.max(at, (p?.maxAt ?? 0) + 1)
      const c = await commitDoc(root, { ...d, pilot: { ...withOwn(p, own), at, ...(own.max ? { maxAt } : {}) } }, tip ? [tip] : [])
      // Lost to another write: still shared, and the next sync tries again.
      if (!c || !(await setRef(root, c, tip))) return local
    }
  }
  return { items: d.todo.filter(t => !held.includes(t.id)).map(runKey).filter(k => !box || mine.has(k)), ...(held.length ? { held } : {}), shared: false, ...(local.only ? { only: local.only } : {}), ...own }
})

export async function readDoc(s: TodoStore): Promise<TodoDoc> {
  if (s.root) return guarded(s.root, await docAt(s.root, await revParse(s.root, TODO_REF)))
  let raw: string
  try { raw = await fs.promises.readFile(s.file!, 'utf8') } catch (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') return emptyDoc(); throw err }
  return parseDoc(raw)
}

// Per-file queue in this process; withLock keeps other windows out.
const fileQueue = new Map<string, Promise<unknown>>()
const LOCK_STALE_MS = 5_000
/** <file>.lock made with wx around fn; a lock older than staleMs is a crashed window's and is taken over.
 * fn gets owned(): false once another window took the lock over, so it must not write. Release only removes our own lock. */
export async function withLock<T>(file: string, fn: (owned: () => boolean) => Promise<T>, staleMs = LOCK_STALE_MS): Promise<T> {
  const lock = `${file}.lock`, me = `${process.pid}-${crypto.randomUUID()}`
  const read = () => { try { return fs.readFileSync(lock, 'utf8') } catch { return '' } }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  for (let i = 0; ; i++) {
    try { fs.writeFileSync(lock, me, { flag: 'wx' }); break } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      // Rename first so only one waiter removes a stale lock, never a fresh one.
      try { if (Date.now() - fs.statSync(lock).mtimeMs > staleMs) { const gone = `${lock}.${me}`; fs.renameSync(lock, gone); fs.rmSync(gone, { force: true }) } } catch { /* another waiter got it */ }
      if (i > 400) throw new Error('the to-do list stayed locked')
      await new Promise(r => setTimeout(r, 10 + Math.random() * 20))
    }
  }
  try { return await fn(() => read() === me) } finally { if (read() === me) fs.rmSync(lock, { force: true }) }
}

/** Applies fn to the latest doc and writes it; with git, again on a lost race (another window wrote first). */
export async function updateDoc(s: TodoStore, fn: (d: TodoDoc) => TodoDoc): Promise<TodoDoc> {
  if (!s.root) {
    const file = s.file!
    const once = () => withLock(file, async owned => {
      const was = await readDoc(s), next = grown(was, fn)
      // Lost the lock to a stall takeover: read again under a new lock.
      if (!owned()) return undefined
      if (JSON.stringify(next) !== JSON.stringify(was)) writeJsonAtomic(file, next)
      return next
    })
    const run = (fileQueue.get(file) ?? Promise.resolve()).catch(() => {}).then(async () => {
      for (let i = 0; i < 3; i++) { const r = await once(); if (r) return r }
      throw new Error('the to-do list kept changing hands')
    })
    fileQueue.set(file, run)
    void run.finally(() => { if (fileQueue.get(file) === run) fileQueue.delete(file) }).catch(() => {})
    return run
  }
  for (let i = 0; i < 3; i++) {
    const old = await revParse(s.root, TODO_REF)
    const raw = await docAt(s.root, old), view = guarded(s.root, raw)
    const was = view === raw ? raw : { ...raw, pilot: view.pilot }, next = grown(was, fn)
    if (JSON.stringify(next) === JSON.stringify(was)) return view
    const c = await commitDoc(s.root, { ...next, pilot: forOrigin(raw.pilot, was.pilot, next.pilot) }, old ? [old] : [])
    if (!c) throw new Error('git could not write the to-do list')
    if (await setRef(s.root, c, old)) return remember(s.root, was, next)
  }
  throw new Error('the to-do list kept changing under us')
}

const hasOrigin = async (root: string) => !!(await git(root, ['config', '--get', 'remote.origin.url'])).out.trim()
const isAncestor = async (root: string, a: string, b: string) => (await git(root, ['merge-base', '--is-ancestor', a, b])).ok

/** Notes what a push of the list carries: the lines new or changed since origin's copy. Nothing when it has them all. */
async function noteList(root: string, ref = TODO_REF): Promise<() => void> {
  const [seen, to] = await Promise.all([revParse(root, REMOTE_REF), revParse(root, ref)])
  if (seen === to) return () => {}
  const rows = async (c?: string) => { try { const d = await docAt(root, c); return [...d.todo, ...d.suggested ?? []] } catch { return [] } }
  const had = new Set((await rows(seen)).map(t => JSON.stringify(t)))
  return noteSent({ kind: 'todo', to: 'repo', project: path.basename(root), text: (await rows(to)).filter(t => !had.has(JSON.stringify(t))).map(t => t.text).join('\n') || 'The order of the list, or lines taken off it' })
}

/** Pushes the ref to origin; never forced, no pre-push hooks. A string says why it did not go. */
export async function pushTodo(root: string): Promise<string | undefined> {
  if (!(await hasOrigin(root))) return undefined
  const failed = await noteList(root)
  const r = await git(root, [...NO_HOOKS, 'push', '--receive-pack=git-receive-pack', '--no-verify', '-q', 'origin', `${TODO_REF}:${TODO_REF}`], 60_000)
  if (!r.ok) failed()
  return r.ok ? undefined : r.err.trim().split('\n')[0] || 'push failed'
}

// At call time, so a test's HOME applies (imports run before it is set).
export const optInFile = () => path.join(os.homedir(), '.claude', 'switchboard', 'todo-sync.json')
// A test repo in a temp folder once landed in the real file; such paths are never projects.
const inTemp = (k: string) => { const t = os.tmpdir(); return [t, fs.realpathSync(t)].some(d => k.startsWith(d + path.sep)) }

/** Folders the user chose to sync even though their repo is not known to be private. */
export function readOptIn(file = optInFile()): Record<string, true> {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
    return Object.fromEntries(Object.entries(j).filter(([k, v]) => v === true && k !== '__proto__' && !inTemp(k))) as Record<string, true>
  } catch { return {} }
}

export function setOptIn(folder: string, on: boolean, file = optInFile()): void {
  const o = new Map(Object.entries(readOptIn(file)))
  if (on) o.set(folder, true); else o.delete(folder)
  writeJsonAtomic(file, Object.fromEntries(o))
}

/** owner/repo of a GitHub remote, by cloneTarget's rules. */
export const ownerRepo = (url: string) => { const t = cloneTarget(url); return t ? /github\.com[:/](.+)\.git$/.exec(t.url)?.[1] : undefined }

let ghRun: ((args: string[]) => Promise<string | undefined>) | undefined
/** Tests only: answers in place of gh. */
export const setGh = (next?: typeof ghRun) => { ghRun = next }
const ghApi = async (args: string[]): Promise<string | undefined> => {
  if (ghRun) return ghRun(args)
  const gh = await ghPath()
  if (!gh) return undefined
  return new Promise(resolve => execFile(gh, args, { timeout: 15_000, windowsHide: true, env: { ...process.env, GH_PROMPT_DISABLED: '1' } }, (err, out) => resolve(err ? undefined : String(out))))
}
// gh's yes or no per repo, for the session; a failure is asked again next time.
const privates = new Map<string, boolean>()
/** When GitHub last named someone else who can push. A yes is asked again each time. */
const others = new Map<string, number>()

/** Whether the signed-in account is the only one that can push; undefined when GitHub did not say. */
export async function soleWriter(url: string, gh = ghApi): Promise<boolean | undefined> {
  const repo = githubRepo(url)?.slice('https://github.com/'.length)
  if (!repo) return false
  if (Date.now() - (others.get(repo) ?? -SYNC_MS) < SYNC_MS) return false
  try {
    const [me, list] = await Promise.all([gh(['api', 'user', '--jq', '.login']), gh(['api', `repos/${repo}/collaborators`, '--paginate', '--jq', '.[] | [.login, .permissions.push] | @tsv'])])
    const login = me?.trim().toLowerCase(), rows = (list ?? '').split(/\r?\n/).filter(Boolean).map(l => /^([^\t]+)\t(true|false)$/.exec(l))
    if (!login || !rows.length || rows.some(r => !r)) return undefined
    const push = rows.filter(r => r![2] === 'true').map(r => r![1].toLowerCase()), alone = push.length === 1 && push[0] === login
    if (!alone) others.set(repo, Date.now())
    return alone
  } catch { return undefined }
}

/** Only a private GitHub repo syncs by itself; public, other hosts or no answer from gh stay local until opted in. */
export async function syncMode(folder: string, url: string, optIn = readOptIn(), gh = ghApi): Promise<TodoSync> {
  if (!url) return { state: 'local', why: 'no origin remote' }
  if (Object.hasOwn(optIn, folder)) return { state: 'synced', canSync: true, optIn: true }
  const repo = ownerRepo(url)
  if (!repo) return { state: 'local', why: 'origin is not on GitHub', canSync: true }
  if (!privates.has(repo)) {
    const a = await gh(['api', `repos/${repo}`, '--jq', '.private']).then(x => x?.trim(), () => undefined)
    if (a === 'true' || a === 'false') privates.set(repo, a === 'true')
  }
  const priv = privates.get(repo)
  return priv ? { state: 'synced', canSync: true } : { state: 'local', why: priv === false ? 'public repo' : 'could not check the repo with gh', canSync: true }
}

const originUrl = async (root: string) => (await readGit(root, ['config', '--get', 'remote.origin.url'])).out.trim()

/** How the folder syncs; who asks whether only he can push there now (see settle), and notes a no. */
async function syncFor(folder: string, root: string, optIn = readOptIn()): Promise<{ mode: TodoSync; who?: () => Promise<boolean | undefined> }> {
  const url = await originUrl(root), mode = await syncMode(folder, url, optIn)
  // Without sync nothing new comes in, so the last answer stands.
  if (mode.state !== 'synced') return { mode }
  // What an older version left here is his, before this fetch adds to it: else an upgrade holds all he typed and drops his switches.
  // A damaged list throws here; the sync then says so.
  if (!boxRan(root)) await knowList(root).catch(() => {})
  // Read again when asked: he can press it while the fetch runs.
  const said = () => githubRepo(url) ? undefined : here(root).only === sha(url), only = said(), shown = only === undefined ? mode : { ...mode, only }
  const who = async () => {
    const now = said(), alone = now ?? await soleWriter(url)
    if (now !== undefined) shown.only = now
    if (!alone) await keepHere(root, local => {
      if (alone === undefined) return local.shared === undefined ? { ...local, unsure: true } : local
      const { held: _h, unsure: _u, ...rest } = local
      return local.shared ? local : { ...rest, shared: true, joined: true }
    })
    return alone
  }
  return { mode: shown, who }
}

/** hub-todo-only: GitHub cannot say who pushes to this repo, so he does. What is on the list is his then, but not where a container chat could have written it; taken back, what comes later is held again. */
export async function setOnlyMe(folder: string, on: boolean): Promise<void> {
  const s = await storeOf(folder), url = s.root ? await originUrl(s.root) : ''
  if (!s.root || !url || githubRepo(url)) throw new Error('GitHub says who can push to this repo')
  const root = s.root, d = await docAt(root, await revParse(root, TODO_REF))
  await keepHere(root, ({ only: _o, held: _h, ...local }) => (on ? { ...local, items: boxed(root, local) ? local.items : d.todo.map(runKey), shared: true, only: sha(url) } : { ...local, shared: true }))
  if (on) await settle(root, true)
  syncState.set(folder, { ...syncState.get(folder) ?? { state: 'synced' }, only: on })
  show(folder, await readDoc(s))
}

/** Whether theirs lost what an older device cannot write: an untombstoned suggestion, or an item's or finished row's name, why, gate or title. */
export function dropped(mine: TodoDoc, theirs: TodoDoc): boolean {
  const has = new Set((theirs.suggested ?? []).map(x => x.id))
  if ((mine.suggested ?? []).some(x => !has.has(x.id) && !Object.hasOwn(theirs.removed, x.id)) || (mine.pilot?.max && (!theirs.pilot?.max || (mine.pilot.maxAt ?? 0) > (theirs.pilot.maxAt ?? 0))) || (mine.pilot?.smartAt ?? -1) > (theirs.pilot?.smartAt ?? -1)) return true
  const lost = (xs: Array<TodoItem | TickedItem>, ys: Array<TodoItem | TickedItem>) => {
    const by = new Map(ys.map(x => [x.id, x]))
    // needsOk and notBefore: set here, unset there (false and 0 are set); a title only counts against its own text.
    const gone = (x: TodoItem, o: TodoItem) => (!!x.opts && !(o.opts && setAt(o, 'opts') >= setAt(x, 'opts')) && !takenOff(theirs.removed[CLEARED(x.id, 'opts')], setAt(x, 'opts')))
      || lostLines(x, o) || (!!x.proof && !o.proof && x.at === o.at)
      || startAt(mine, x) > startAt(theirs, o) || setAt(x, 'answers') > setAt(o, 'answers')
      || (!!x.body && !o.body && x.text === o.text && !takenOff(theirs.removed[CLEARED(x.id, 'body')], x.at))
      || (x.needsOk !== undefined && o.needsOk === undefined) || (x.notBefore !== undefined && o.notBefore === undefined) || (!!x.short && !o.short && x.text === o.text)
    return xs.some(x => { const o = by.get(x.id); return !!o && ((!o.name && !o.why && !!(x.name || x.why)) || gone(x as TodoItem, o as TodoItem)) })
  }
  return lost(mine.todo, [...theirs.todo, ...theirs.ticked ?? []]) || lost(mine.ticked ?? [], theirs.ticked ?? []) || lost(mine.suggested ?? [], theirs.suggested ?? [])
}

const NO_LIST = /couldn't find remote ref/i
/** Fetches origin's list into REMOTE_REF; local and remote are the two tips (remote only when the fetch worked). */
async function fetchTodo(root: string) {
  const f = await git(root, [...NO_HOOKS, 'fetch', '--upload-pack=git-upload-pack', '-q', '--no-tags', '--no-write-fetch-head', 'origin', `+${TODO_REF}:${REMOTE_REF}`], 60_000)
  const local = await revParse(root, TODO_REF), remote = f.ok ? await revParse(root, REMOTE_REF) : undefined
  return { f, local, remote }
}

/** Fetch origin's ref, merge it in (both parents when both moved), push what origin lacks. Offline or no origin: local only. */
export async function syncDoc(s: TodoStore, who?: () => Promise<boolean | undefined>): Promise<string | undefined> {
  const root = s.root
  if (!root || !(await hasOrigin(root))) return undefined
  const { f, local, remote } = await fetchTodo(root), fetched = f.ok || NO_LIST.test(f.err)
  // Between the fetch and the merge: nothing pushed after the answer comes in with it, and nothing starts before it is held.
  const alone = fetched ? await who?.() : undefined
  if (remote && remote !== local) {
    // Read before adopting or merging: a list that cannot be read would lock this one, and is never pushed over.
    const theirs = await docAt(root, remote).catch(() => undefined)
    if (!theirs) return UNREADABLE
    const ff = !local || await isAncestor(root, local, remote)
    // An unreadable local list is simply replaced by origin's, as before.
    const mine = local ? await docAt(root, local).catch(() => undefined) : undefined
    if (ff && !(mine && dropped(mine, theirs))) await setRef(root, remote, local)
    else if (ff) {
      // An older device wrote over fields it does not know: merge them back on top of its commit.
      const c = await commitDoc(root, mergeDocs(mine!, theirs), [remote])
      if (c) await setRef(root, c, local)
    } else if (!(await isAncestor(root, remote, local!))) {
      const c = await commitDoc(root, mergeDocs(mine ?? await docAt(root, local!), theirs), [local!, remote])
      if (c) await setRef(root, c, local)
    }
  }
  let tip = await revParse(root, TODO_REF)
  // Not when the fetch failed, or another window's write kept origin's list out.
  if (who && fetched && (!remote || tip === remote || await isAncestor(root, remote, tip!))) {
    await settle(root, alone)
    tip = await revParse(root, TODO_REF)
  }
  if (!tip || tip === remote) return undefined
  if (boxRan(root)) {
    // Which rows are new is not known then, and a push would fail too.
    if (!fetched) return f.err.trim().split('\n')[0]
    const d = await docAt(root, tip), next = heldThere(root, d, remote ? await docAt(root, remote) : undefined)
    const c = next === d ? tip : await commitDoc(root, next, [tip])
    // Another window wrote: the next sync takes it from there.
    if (!c || (c !== tip && !(await setRef(root, c, tip)))) return undefined
  }
  return pushTodo(root)
}

/**
 * A claim origin has taken: fetch, fn on the local list merged with origin's, commit on both, move the local ref, push.
 * The local move goes first, under update-ref's compare: a Run claim that landed meanwhile fails it, and one after
 * it sees this claim. A rejected push (another device pushed first) puts the local ref back and tries again, tries
 * times in all. Undefined when offline, origin's list is unreadable, fn leaves the list as it was (taken), or every
 * try lost. beforeClaim, beforePush: tests only, to race a Run press or another device. No lock is held over the network.
 */
export async function claimRemote(root: string, fn: (d: TodoDoc) => TodoDoc, opts: { onFailure?: (why: string) => void; tries?: number; beforeClaim?: () => Promise<void>; beforePush?: () => Promise<void> } = {}): Promise<TodoDoc | undefined> {
  const fail = (why: string) => { opts.onFailure?.(why); return undefined }
  if (!(await hasOrigin(root))) return fail('No remote is set for this project.')
  for (let i = 0; i < (opts.tries ?? 3); i++) {
    const { f, local, remote } = await fetchTodo(root)
    // Origin with no list yet is an empty one; any other fetch failure is offline.
    if (!f.ok && !NO_LIST.test(f.err)) return fail('Could not reach the shared list.')
    let base: TodoDoc, theirs: TodoDoc | undefined
    try { theirs = remote ? await docAt(root, remote) : undefined; base = theirs ? mergeDocs(await docAt(root, local), theirs) : await docAt(root, local) } catch { return fail('Could not read the shared list.') }
    const claimed = fn(base)
    if (claimed === base) return fail('The item changed or another chat took it.')
    const next = heldThere(root, claimed, theirs)
    const parents = [...new Set([remote, local].filter((c): c is string => !!c))]
    const keep = parents.length === 2 && await isAncestor(root, parents[1], parents[0]) ? [parents[0]] : parents.length === 2 && await isAncestor(root, parents[0], parents[1]) ? [parents[1]] : parents
    const c = await commitDoc(root, next, keep)
    if (!c) return fail('Could not save the start locally.')
    await opts.beforeClaim?.()
    // The list changed here since the read (a Run press): read it again.
    if (!(await setRef(root, c, local))) continue
    await opts.beforePush?.()
    const failed = await noteList(root, c)
    const p = await git(root, [...NO_HOOKS, 'push', '--receive-pack=git-receive-pack', '--no-verify', '-q', 'origin', `${c}:${TODO_REF}`], 60_000)
    if (p.ok) return next
    failed()
    // Not confirmed: the claim comes off here. Something written on top of it keeps it, so take the items back by chat.
    const back = local ? ['update-ref', TODO_REF, local, c] : ['update-ref', '-d', TODO_REF, c]
    if (!(await git(root, back)).ok) await updateDoc({ root }, d => unclaim(d, base, next))
  }
  return fail('The shared list did not confirm the start.')
}

/** The items next claimed over base, freed again where they still hold that claim. */
function unclaim(d: TodoDoc, base: TodoDoc, next: TodoDoc): TodoDoc {
  const ours = next.todo.filter(t => t.chat && base.todo.find(b => b.id === t.id)?.chat !== t.chat)
  return ours.reduce((out, t) => (out.todo.find(x => x.id === t.id)?.chat === t.chat ? startTodo(out, t.id, undefined) : out), d)
}

/** The remote list's commit the last fetch saw. */
export const remoteSeen = (root: string) => revParse(root, REMOTE_REF)

/**
 * The user chose to replace an unreadable remote list with this one: only refs/switchboard/todo goes, and only
 * while origin still has the commit they saw. A string says why it did not go.
 */
export async function replaceRemote(root: string, seen: string): Promise<string | undefined> {
  if (!/^[0-9a-f]{40}$/.test(seen)) return 'not a commit id'
  if (!(await revParse(root, TODO_REF))) {
    const c = await commitDoc(root, emptyDoc(), [])
    if (!c || !(await setRef(root, c, undefined))) return 'git could not write the to-do list'
  }
  const failed = await noteList(root)
  const r = await git(root, ['push', '--no-verify', '-q', `--force-with-lease=${TODO_REF}:${seen}`, 'origin', `${TODO_REF}:${TODO_REF}`], 60_000)
  if (!r.ok) failed()
  return r.ok ? undefined : r.err.trim().split('\n')[0] || 'push failed'
}

export function laterPrompt(lines: string[]): string {
  return `A coding chat's standup listed these as left, numbered:\n${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}\n\n`
    + 'Keep only work for later: something still to build, fix, check, deploy or decide, by a later chat or by the user. '
    + 'Drop lines that say nothing is open, report status, describe what was already done, or ask to retry or re-send a request. '
    + 'For each line you keep, answer one line "number: title", the title a plain task name of at most 60 characters. Answer "none" when you keep nothing.'
}

/** The numbers an answer names; undefined when it is neither numbers nor "none". */
export function parseKept(answer: string, count: number): number[] | undefined {
  if (/^\W*none\W*$/i.test(answer.trim())) return []
  const ns = answer.match(/\d+/g)?.map(Number).filter(n => n >= 1 && n <= count)
  return ns?.length ? [...new Set(ns)].map(n => n - 1) : undefined
}

/** The kept numbers (from 0) with their titles when the answer gave "number: title" lines; a bare number list, as before, has none. */
export function parseTitled(answer: string, count: number): Array<{ i: number; title?: string }> | undefined {
  const hit = new Map<number, string | undefined>()
  for (const line of answer.split('\n')) {
    const m = /^\s*(\d+)\s*[:.)-]\s*(?!\d+\s*$)(\S.*?)\s*$/.exec(line)
    if (m) { const n = Number(m[1]); if (n >= 1 && n <= count) hit.set(n - 1, m[2]); continue }
    if (/^[\d\s,]+$/.test(line)) for (const n of line.match(/\d+/g) ?? []) if (+n >= 1 && +n <= count && !hit.has(+n - 1)) hit.set(+n - 1, undefined)
  }
  if (hit.size) return [...hit].sort((a, b) => a[0] - b[0]).map(([i, title]) => (title ? { i, title } : { i }))
  return parseKept(answer, count)?.map(i => ({ i }))
}

/** The chat's Left lines that are later work, each with the model's title when it gave one. A failed or unreadable answer keeps them all. */
export async function laterTitled(p: ChatProgress, ask: (prompt: string, ms: number) => Promise<string>): Promise<Array<{ text: string; short?: string }>> {
  const left = leftTexts(p)
  if (!left.length) return []
  const kept: Array<{ i: number; title?: string }> = parseTitled(await ask(laterPrompt(left), 60_000).catch(() => ''), left.length) ?? left.map((_, i) => ({ i }))
  return kept.map(({ i, title }) => {
    const short = clean(title ?? '')
    return { text: left[i], ...(short && short.length <= SHORT_MAX && !noTitle(short) ? { short } : {}) }
  })
}
const titlesOf = (xs: Array<{ text: string; short?: string }>) => Object.fromEntries(xs.flatMap(x => (x.short ? [[x.text, x.short]] : [])))

/** The chat's Left lines that are later work. A failed or unreadable answer keeps them all. */
export async function laterOnly(p: ChatProgress, ask: (prompt: string, ms: number) => Promise<string>): Promise<string[]> {
  return (await laterTitled(p, ask)).map(x => x.text)
}

// The latest Done or resume per chat: a slower, older todoFinished must not write over a newer one.
const turns = new Map<string, number>()
const nextTurn = (id: string) => { const n = (turns.get(id) ?? 0) + 1; turns.set(id, n); return n }

type Ask = (prompt: string, ms: number) => Promise<string>
/**
 * The ids of open items and tray lines, from any chat, that this chat's work covers: a chat often finishes one while
 * on another. Not asked about: items in progress on a chat, or what its own Left still lists. withAsked: what it was
 * asked counts as evidence too (a chat at Done).
 */
async function coveredIds(d: TodoDoc, p: ChatProgress, ask: Ask, withAsked: boolean): Promise<string[]> {
  const left = leftTexts(p)
  // Its own missed lines are its asks, which the evidence repeats; Jev's score in addMissed judges those.
  // A Done chat judges the items it held too: its report is the evidence.
  const open = [...d.todo.filter(l => !l.chat || (withAsked && l.chat === p.sessionId)), ...(d.suggested ?? []).filter(l => !(l.why === 'missed' && l.from === p.sessionId))].filter(l => proven(l) && !stays(l) && !left.some(t => mentions(t, l.text)))
  const q = withAsked ? p : { ...p, asked: [] }
  if (!open.length || !(q.report?.done.length || q.asked?.length)) return []
  return parseDoneIds(await ask(finishPrompt(open, q), 60_000).catch(() => ''), open.map(l => l.id))
}

/** A chat reached Done: one quick model call ticks the open items and tray lines its work covers, another keeps only later work from its Left, then afterFinish. */
export async function todoFinished(s: TodoStore, p: ChatProgress, ask: Ask): Promise<TodoDoc> {
  const turn = nextTurn(p.sessionId)
  const was = await readDoc(s)
  const [done, later] = await Promise.all([coveredIds(was, p, ask, true), laterTitled(p, ask)])
  if (turns.get(p.sessionId) !== turn) return readDoc(s)
  return updateDoc(s, d => afterFinish(d, p, done, Date.now(), later.map(x => x.text), titlesOf(later)))
}

/** A chat ended without Done: what its Done list covers is ticked all the same, then afterEnd. */
export async function todoEnded(s: TodoStore, p: ChatProgress, ask: Ask, waits = false): Promise<TodoDoc> {
  if (p.state === 'done') return readDoc(s)
  // Read, not advanced: a second end with no standup must not drop the first one's lines.
  const turn = turns.get(p.sessionId), was = await readDoc(s)
  // A report seen at an earlier Done was judged then, unless the chat went on with Left lines held for it.
  // ponytail: with none held a newer standup is skipped too, add a report time if that matters.
  const judged = p.finishedAt && !was.suggested?.some(l => l.chat === p.sessionId)
  const [done, later] = await Promise.all([judged ? [] : coveredIds(was, p, ask, false), laterTitled(p, ask)])
  if (turns.get(p.sessionId) !== turn) return readDoc(s)
  return updateDoc(s, d => afterEnd(done.reduce((o, id) => autoFinish(o, id, p.sessionId), d), p, Date.now(), later.map(x => x.text), titlesOf(later), waits))
}

/** The Ask the suggestion filter, the later-work check and the commit check use: Sonnet, a few calls per finished chat. */
export const filterAsk = (run: (prompt: string, ms: number, model: string) => Promise<string>): Ask => (prompt, ms) => run(prompt, ms, 'sonnet')
const planAsk = (about?: Omit<About, 'kind'>) => filterAsk(quickAsk({ kind: 'plan', ...about }))
const folderAsk = (folder: string) => planAsk({ project: path.basename(folder) })
export const isLocalChat = (id: string) => staysHere(hub.get(), id)
/** Why Ask and Summary do nothing for such a chat. */
export const LOCAL_STAYS = 'This chat runs on a local model, so its words stay on this computer.'
/** Left by a chat on a local model: its text goes to no other AI. */
const stays = (t: { from?: string; local?: true }) => !!t.local || (!!t.from && isLocalChat(t.from))
/** A local chat is judged by nobody: its Left lines all stay and it ticks nothing. */
export const askFor = (id: string): Ask => isLocalChat(id) ? async () => '' : planAsk({ chat: id })

/** A commit was made: one model call ticks the open items and suggestions its message already does, each with the commit as proof. Undefined when none or the call failed (no write). */
export async function commitCovered(s: TodoStore, c: { sha: string; message: string }, ask: Ask, now = Date.now()): Promise<TodoDoc | undefined> {
  const was = await readDoc(s)
  // Same skips as tickShipped: hand steps are Kenneth's, kept items were put back after a tick.
  const open = [...was.todo.filter(l => !l.chat), ...(was.suggested ?? [])].filter(l => !handStep(l) && !l.kept && proven(l) && !stays(l))
  if (!open.length) return undefined
  const prompt = `Open to-do items for a project, one per line as "id: text":\n${open.map(l => `${l.id}: ${l.text}`).join('\n')}\n\n`
    + `A commit was just made in the project. Its message:\n${c.message.slice(0, 3000)}\n\n`
    + 'Which open items does that commit already do? Answer with their ids only, comma separated, or "none".'
  const ids = parseDoneIds(await ask(prompt, 60_000).catch(() => ''), open.map(l => l.id))
  if (!ids.length) return undefined
  const shipped = { sha: c.sha.slice(0, 7), subject: c.message.split('\n')[0].slice(0, 200) }
  return updateDoc(s, d => ids.reduce((o, id) => tickWith(o, id, shipped, now), d))
}

export type ShippedSeen = Record<string, { head?: string; cl?: string[] }>
export const shippedSeenFile = () => path.join(os.homedir(), '.claude', 'switchboard', 'todo-shipped-seen.json')
const lineKey = (l: string) => crypto.createHash('sha1').update(l).digest('hex').slice(0, 10)
/**
 * What shipped since the last look: the new HEAD and the CHANGELOG lines not seen before. Kept on disk, since windows
 * reload after every release and an in-memory HEAD lost every commit made in between. The first look only records.
 */
/** room: characters of new notes to judge this look; the rest stay unseen for the next one. */
export function shippedSince(seen: ShippedSeen, root: string, head: string, changelog: string[], room = 1500): { seen: ShippedSeen; was?: string; notes: string[] } {
  const prev = seen[root], cl = changelog.map(lineKey), known = new Set(prev?.cl ?? [])
  const fresh = prev ? [...new Set(changelog.filter((_, i) => !known.has(cl[i])))] : []
  const notes: string[] = []
  for (const l of fresh) { if (notes.length && notes.join('\n').length + l.length > room) break; notes.push(l) }
  const later = new Set(fresh.slice(notes.length).map(lineKey))
  return { seen: { ...seen, [root]: { head, cl: [...new Set(cl.filter(k => !later.has(k)))] } }, was: prev?.head && prev.head !== head ? prev.head : undefined, notes }
}
const readSeen = (file: string): ShippedSeen => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return {} } }
/** New commits and release notes since the last look feed commitCovered; marked seen only once the model answered. */
async function afterShipped(folder: string, s: TodoStore, src: ShippedSources, file = shippedSeenFile()): Promise<void> {
  const root = s.root!
  const head = (await git(root, ['rev-parse', '-q', '--verify', 'HEAD'])).out.trim()
  if (!head) return
  const seen = readSeen(file)
  const r = shippedSince(seen, root, head, src.changelog)
  if (JSON.stringify(r.seen[root]) === JSON.stringify(seen[root])) return
  const log = r.was ? await git(root, ['log', '-n', '5', '--no-show-signature', '--format=%B%x00', `${r.was}..${head}`]) : undefined
  const commits = log?.ok ? log.out.split('\0').map(x => x.trim()).filter(Boolean).join('\n\n').slice(0, 1400) : ''
  const notes = r.notes.join('\n')
  const message = [commits, notes && (commits ? `Release notes:\n${notes}` : notes)].filter(Boolean).join('\n\n')
  let failed = false
  const d = message ? await commitCovered(s, { sha: commits ? head : 'CHANGELOG', message }, (q, ms) => folderAsk(folder)(q, ms).catch(err => { failed = true; throw err })) : undefined
  // A failed call leaves the lines unseen, so the next look judges them again. Fresh read: another window may have written other repos.
  if (!failed) writeJsonAtomic(file, { ...readSeen(file), [root]: r.seen[root] })
  if (d) { show(folder, d); laterSync(folder, s) }
}

/** The chat's items go back to not started; only Start again runs them. */
export const putBack = (d: TodoDoc, chat: string, now = Date.now()): TodoDoc => d.todo.filter(t => t.chat === chat).reduce((out, t) => stopItem(out, t.id, now), d)

/** A chat goes on past Done: what its Left put on the list or in Suggested is that chat's work again, until its next Done says what is still left. */
export function backInChat(d: TodoDoc, sessionId: string, now = Date.now()): TodoDoc {
  const mine = d.todo.filter(l => ownLeft(l, sessionId))
  return holdTray(mine.reduce((out, l) => startTodo(out, l.id, sessionId, now), d), s => ownLeft(s, sessionId), sessionId)
}

// The hub side: lists by project folder in hub.todos, synced at most every SYNC_MS and a few seconds after a change.
const SYNC_MS = 5 * 60_000
const PUSH_WAIT_MS = 3000
// The shipped check spawns git three times per folder; new commits and release notes can wait a minute.
const SHIPPED_MS = 60_000
const shippedAt = new Map<string, number>()
const stores = new Map<string, Promise<TodoStore>>()
const syncedAt = new Map<string, number>()
const syncState = new Map<string, TodoSync>()
const pushes = new Map<string, NodeJS.Timeout>()
const storeOf = (folder: string) => { let s = stores.get(folder); if (!s) stores.set(folder, s = storeFor(folder)); return s }
// Left lines held for a chat, per folder: not shown, but clearGoneChats and moveTodoChat need them.
const heldTray = new Map<string, TodoItem[]>()
const planOf = (l?: Pick<TodoList, 'todo' | 'seq' | 'pilot'>) => upcoming(l?.todo ?? [], l?.seq, new Set([...hub.get().chats.filter(c => c.live).map(c => c.sessionId), ...hub.get().starting ?? []]), undefined, l?.pilot?.max, hub.get().ship?.flatMap(r => r.trees.map(t => t.name)))
/** Folders this window is sorting. */
const sorting = new Set<string>(), organizing = new Set<string>()
const lastSort = (folder: string): NonNullable<TodoList['sort']> => readSorts()[folder]?.sort ?? { at: 0, why: {}, from: [] }
function sortShown(folder: string) {
  const { sort, keep } = readSorts()[folder] ?? {}
  const busy = organizing.has(folder)
  return {
    ...(sorting.has(folder) ? { sort: { at: sort?.at ?? 0, why: sort?.why ?? {}, from: sort?.from ?? [], busy: true as const } } : sort ? { sort } : {}),
    ...(keep || busy ? { keep: { at: keep?.at ?? 0, entries: keep?.entries.map(({ undo: _u, ...e }) => e) ?? [],
      ...(busy ? { busy: true as const } : keep?.note ? { note: keep.note } : {}) } } : {}),
  }
}
const carded = <T extends Pick<TodoList, 'todo' | 'suggested' | 'ticked'>>(l: T | undefined): T | undefined =>
  l && { ...l, todo: withCards(l.todo), ...(l.suggested ? { suggested: withCards(l.suggested) } : {}), ...(l.ticked ? { ticked: withCards(l.ticked) } : {}) }
/** Folders this window is checking. */
const checking = new Set<string>()
type Rows = Pick<TodoDoc, 'todo' | 'suggested'>
const rowOf = (l: Rows, f: SavedCheck['found'][number]) => (f.row.kind === 'item' ? l.todo : l.suggested)?.find(t => t.id === f.row.t.id && !t.chat && itemKey(t) === f.row.key)
/** Not edited, started or taken off since, and a repeat still has the row it repeats. */
const stillOffered = (l: Rows, f: SavedCheck['found'][number]) => !!rowOf(l, f) && (!f.repeatOf || [...l.todo, ...l.suggested ?? []].some(t => t.id === f.repeatOf && itemKey(t) === f.repeatKey))
function offersShown(folder: string, l: Rows = { todo: [] }): Pick<TodoList, 'offers'> {
  const c = readChecks().checks[folder], busy = checking.has(folder)
  if (!c && !busy) return {}
  const rows = (c?.found ?? []).filter(f => stillOffered(l, f)).map(({ row, k, why, proof, sure }): TodoOffer =>
    ({ id: row.t.id, in: row.kind === 'item' ? 'todo' : 'suggested', k, why, ...(proof ? { proof } : {}), ...(sure ? { sure } : {}) }))
  return { offers: { at: c?.at ?? 0, rows, ...(busy ? { busy: true } : c?.note ? { note: c.note } : {}) } }
}
// hold: undefined keeps the last one shown, null clears it (holdShown).
const show = (folder: string, d?: TodoDoc, hold?: TodoHold | null, failure?: { ids: string[]; why: string }) => {
  const was = hub.get().todos?.[folder]
  if (d) heldTray.set(folder, (d.suggested ?? []).filter(s => s.chat))
  const src = carded(d ? withSuggested(d, (d.suggested ?? []).filter(s => !s.chat)) : was)
  const failed: Record<string, string> = {}
  for (const t of src?.todo ?? []) {
    const why = failure?.ids.includes(t.id) ? failure.why : was?.plan?.failed?.[t.id]
    if (!t.chat && typeof why === 'string') failed[t.id] = why
  }
  const h = hold === undefined ? was?.plan?.hold : hold ?? undefined
  hub.set({ todos: { ...hub.get().todos, [folder]: { todo: src?.todo ?? [], ticked: src?.ticked, suggested: src?.suggested, cleared: src?.cleared, pilot: src?.pilot, seq: src?.seq, streak: src?.streak, sync: syncState.get(folder), ...sortShown(folder), ...offersShown(folder, src),
    plan: { ...planOf(src), ...(Object.keys(failed).length ? { failed } : {}), ...(h ? { hold: h } : {}) } } } })
}
export const startFailed = (folder: string, ids: string[], why: string) => show(folder, undefined, undefined, { ids, why })
/** The auto-start hold for a folder (holdReason), shown with its plan. */
export const holdShown = (folder: string, hold: TodoHold | null) => show(folder, undefined, hold)

/** Syncs when the repo may (syncMode) and keeps how it went for the panel. */
async function syncNow(folder: string, s: TodoStore): Promise<void> {
  if (!s.root) { syncState.set(folder, { state: 'local', why: 'not a git repo' }); return }
  const { mode, who } = await syncFor(folder, s.root)
  const why = mode.state === 'synced' ? await syncDoc(s, who).catch(err => (err as Error).message) : undefined
  if (why) log.warn(`To-do sync for ${folder}: ${why}`)
  // Unreadable: the panel offers to replace it, under a lease on this commit.
  const remote = why === UNREADABLE ? await remoteSeen(s.root) : undefined
  syncState.set(folder, why ? { ...mode, state: 'failing', why: why.slice(0, 120), ...(remote ? { remote } : {}) } : mode)
}

/** The git repo holding a folder, else the listed project holding it (the longest), else the folder itself. */
export function projectOf(cwd: string): string {
  const top = repoTop(cwd)
  if (top) return top
  // Drive letters differ in case on Windows (c:\ from VS Code, C:\ from Claude Code).
  const c = foldPathCase(cwd)
  const inside = (p: string) => { const q = foldPathCase(p); return c === q || c.startsWith(q.endsWith(path.sep) ? q : q + path.sep) }
  return hub.get().projects.filter(p => inside(p.path)).sort((a, b) => b.path.length - a.path.length)[0]?.path ?? cwd
}

/** This window's project and every chat's, shown in the panel. */
export const todoFolders = (workspace: string | undefined) => [...new Set([...(workspace ? [workspace] : []), ...hub.get().chats.map(c => c.cwd)].filter(Boolean).map(projectOf)
  .filter(f => !junkPath(f) && (repoTop(f) === f || hub.get().projects.some(p => foldPathCase(p.path) === foldPathCase(f)))))]

function laterSync(folder: string, s: TodoStore): void {
  if (!s.root) return
  clearTimeout(pushes.get(folder))
  pushes.set(folder, setTimeout(() => {
    pushes.delete(folder)
    // A failed push is retried by the next change or refresh sync.
    syncNow(folder, s).then(() => readDoc(s)).then(d => show(folder, d), err => { log.warn('To-do sync failed:', err); show(folder) })
  }, PUSH_WAIT_MS))
}

/** Every repo project the window and chats do not cover: shown on the one page, read-only here (loadLocalTodos). */
export const extraTodoFolders = (workspace: string | undefined) => {
  const own = new Set(todoFolders(workspace))
  return [...new Set(hub.get().projects.filter(p => p.kind === 'repo').map(p => projectOf(p.path)))].filter(f => !own.has(f) && !junkPath(f))
}

/** Reads those folders' local lists only: no fetch or push, no shipped check, prune written locally, never claimed or auto-started. */
export async function loadLocalTodos(folders: string[]): Promise<void> {
  await Promise.all(folders.map(async folder => {
    let d: TodoDoc | undefined
    try {
      const st = await storeOf(folder)
      d = await readDoc(st)
      // Junk goes from the file too (local write, no push); the next normal sync carries the tombstones.
      show(folder, prune(d) === d ? d : await updateDoc(st, prune))
    } catch { show(folder, d && prune(d)) }
  }))
}

/** Reads each folder's lists; fetches and merges when due (or forced by Refresh). */
export async function loadTodos(folders: string[], force = false): Promise<void> {
  await Promise.all(folders.map(async folder => {
    const s = await storeOf(folder)
    if (force || Date.now() - (syncedAt.get(folder) ?? 0) >= SYNC_MS) {
      syncedAt.set(folder, Date.now())
      await syncNow(folder, s)
    }
    try {
      const d = await readDoc(s)
      // Old junk and shipped work go on read too, written back so sync carries the tombstones.
      const src = s.root ? shippedCache.get(s.root)?.src : undefined
      const tidy = (x: TodoDoc) => { const p = prune(x); return src ? tickShipped(p, src) : p }
      if (tidy(d) === d) show(folder, d)
      else await changeTodo(folder, tidy).catch(() => show(folder, d))
      if (force || Date.now() - (shippedAt.get(folder) ?? 0) >= SHIPPED_MS) { shippedAt.set(folder, Date.now()); tickLater(folder, s) }
    } catch (err) {
      syncState.set(folder, { ...syncState.get(folder), state: 'failing', why: (err as Error).message.slice(0, 120) })
      show(folder)
    }
  }))
}

export async function changeTodo(folder: string, fn: (d: TodoDoc) => TodoDoc): Promise<void> {
  const s = await storeOf(folder)
  show(folder, await updateDoc(s, fn))
  laterSync(folder, s)
}

/** What a sort may move: the items the plan starts, in list order. */
const queued = (l: Pick<TodoList, 'todo' | 'seq' | 'pilot'>) => { const ids = new Set(planOf(l).runs.flatMap(r => r.ids)); return l.todo.filter(t => ids.has(t.id)) }

/** Kept for the next sort. The last one's Undo would drop the move, and its reasons no longer fit the two rows. One that cannot be saved is only lost to the next sort; the list has it. */
function keepMove(folder: string, move: Move | undefined): void {
  const local = hub.get().todos?.[folder]?.todo.filter(stays).map(t => t.id) ?? []
  if (move) for (const s of [move.above, move.below]) if (local.includes(s.id)) s.title = ''
  try {
    saveSort(folder, s => {
      const { [move?.above.id ?? '']: _a, [move?.below.id ?? '']: _b, ...why } = s.sort?.why ?? {}
      return { ...(move ? { moves: [...s.moves, move] } : {}), ...(s.sort ? { sort: { ...s.sort, why, from: [] } } : {}) }
    })
    show(folder)
  } catch (err) { log.warn('A to-do move was not kept for the smart order:', err) }
}

/** hub-todo-add: next is the user's own move too, over the item that was first. false: it is on the list already. */
export async function handAdd(folder: string, m: Parameters<typeof addAsked>[1]): Promise<boolean> {
  let was: TodoItem[] = [], next: TodoItem[] = []
  await changeTodo(folder, d => { const out = addAsked(d, m); was = d.todo; next = out.todo; return out })
  const added = next.length > was.length
  if (m.next && was.length && added) keepMove(folder, movePair(next[0], next[1]))
  return added
}

/** hub-todo-move: the user's own move, kept for the next sort. Going back to the order before a sort undoes it and teaches nothing. */
export async function handMove(folder: string, ids: string[]): Promise<void> {
  let was: TodoItem[] = []
  await changeTodo(folder, d => { was = d.todo; return moveTodo(d, ids) })
  try {
    const next = byOrder(was, ids), sort = readSorts()[folder]?.sort
    const from = new Set(sort?.from), shared = (xs: TodoItem[]) => xs.filter(t => from.has(t.id)).map(t => t.id).join()
    const before = sort?.from.filter(id => was.some(t => t.id === id)).join()
    if (sort && shared(next) === before && shared(was) !== before) { saveSort(folder, { sort: undefined }); show(folder); return }
    if (next.some((t, i) => t.id !== was[i]?.id)) keepMove(folder, moveOf(was, next))
  } catch (err) { log.warn('The to-do sort could not be undone:', err) }
}

type Usage = () => { limited: boolean; resetAt?: number }
/** What the plan starts, and what waits under Not queued: the page shows both in list order. */
const movable = (l: Parameters<typeof queued>[0]) => { const next = new Set(queued(l)); return l.todo.filter(t => next.has(t) || (t.when?.parked && !t.chat && !t.notBefore)) }
const sortable = (l: Parameters<typeof queued>[0]) => movable(l).filter(t => !stays(t))
/** Why Claude is not asked now. */
const limitNote = (usage: Usage, now = Date.now(), kind: SentKind = 'plan') => { if (!allowed(kind)) return SENT_OFF; const u = usage(); return u.limited ? `Claude is at its limit${u.resetAt ? ` until ${clockDay(u.resetAt, now)}` : ''}` : undefined }
/** Claude orders the queue once. With no usable answer the order stays and a note says why. usage: Claude's own limit. */
async function sort(folder: string, usage: Usage, ask: Ask, auto: boolean): Promise<void> {
  if (sorting.has(folder)) return
  const note = (text: string) => { if (lastSort(folder).note !== text) saveSort(folder, () => ({ sort: { ...lastSort(folder), note: text } })) }
  sorting.add(folder)
  show(folder)
  try {
    const full = limitNote(usage)
    if (full) return note(full)
    const d = await readDoc(await storeOf(folder)), items = withCards(sortable(d))
    if (items.length < 2) return note('Fewer than two items, so there is nothing to sort')
    // Kept before the answer: whatever comes back, these items alone ask for no sort by themselves.
    saveSort(folder, { keys: items.map(itemKey), askedAt: Date.now() })
    // Moves saved by an older version still hold a local item's title.
    const local = new Set([...d.todo, ...d.ticked ?? [], ...d.suggested ?? []].filter(stays).map(t => t.id))
    // Measured 2026-12-30: 120 items took 46 s, 200 took 68 s.
    const wait = Math.min(180_000, Math.max(60_000, items.length * 800))
    const raw = await ask(sortPrompt(items, readSorts()[folder].moves.filter(m => !local.has(m.above.id) && !local.has(m.below.id))), wait).catch(() => undefined)
    const got = raw === undefined ? undefined : parseSort(raw, items)
    if (!got) return note(limitNote(usage) ?? (raw === undefined ? 'Claude did not answer' : "The AI's answer could not be read"))
    let from: string[] = [], off = false
    await changeTodo(folder, d => {
      off = auto && !organizes(d.pilot)
      if (off) return d
      from = d.todo.map(t => t.id)
      const ids = finalOrder(d.todo, movable(d), got, readSorts()[folder].moves)
      return ids.join() === from.join() ? d : moveTodo(d, ids)
    })
    if (!off) saveSort(folder, { sort: { at: Date.now(), why: got.why, from } })
  } catch (err) {
    log.warn('To-do sort failed:', err)
    note('The new order could not be saved')
  } finally {
    sorting.delete(folder)
    show(folder)
  }
}

/** hub-todo-sort. */
export async function sortTodo(folder: string, usage: Usage, ask: Ask = folderAsk(folder)): Promise<void> {
  await sort(folder, usage, ask, false)
}

const SORT_QUIET_MS = 20_000, SORT_EVERY_MS = 2 * 60_000
const queueSeen = new Map<string, { key: string; at: number }>()
/** pilot.smart: sorts when an item is new or reworded, once the queue has been still for 20 s. Only the window that auto-starts for folder calls it. */
export async function sortTick(folder: string, usage: Usage, now = Date.now(), ask: Ask = folderAsk(folder)): Promise<void> {
  const l = hub.get().todos?.[folder]
  if (!l || !organizes(l.pilot)) return
  const items = sortable(l), keys = items.map(itemKey), key = [...keys].sort().join(), seen = queueSeen.get(folder)
  if (seen?.key !== key) { queueSeen.set(folder, { key, at: now }); return }
  if (items.length < 3 || now - seen.at < SORT_QUIET_MS) return
  const was = readSorts()[folder]
  if (keys.some(k => !was?.keys?.includes(k)) && now - (was?.askedAt ?? 0) >= SORT_EVERY_MS) await sort(folder, usage, ask, true)
}

const system = process.platform === 'darwin' ? 'Mac' : process.platform === 'win32' ? 'Windows' : 'Linux'
const digest = (s: string) => crypto.createHash('sha1').update(s).digest('hex')
const textKey = (text: string) => digest(clean(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()).slice(0, 12)
const emptyKeep = (): SavedKeep => ({ at: 0, entries: [], no: [] })
const saveKeep = (folder: string, fn: (k: SavedKeep) => SavedKeep) => saveSort(folder, s => ({ keep: fn(s.keep ?? emptyKeep()) }))

async function localSources(root: string, now: number) {
  const dir = path.join(root, '.switchboard'), changes = path.join(dir, 'changes'), pilot = path.join(dir, 'autopilot')
  const directory = (p: string) => fs.promises.lstat(p).then(s => s.isDirectory(), () => false)
  const read = async (file: string) => {
    try {
      const s = await fs.promises.lstat(file)
      if (s.isFile() && s.size <= 256 * 1024) return { text: await fs.promises.readFile(file, 'utf8'), at: s.mtimeMs }
    } catch { /* gone since readdir */ }
    return { text: '', at: 0 }
  }
  const sources: Source[] = shownIdeas(hub.get().projects)
    .filter(i => i.project === root && i.status === 'soon' && !i.local).map(i => ({ source: 'Ideas board', text: [i.title, i.note].filter(Boolean).join(': '), value: 4 }))
  const evidence: Evidence[] = []
  if (await directory(dir)) {
    if (await directory(pilot)) sources.push(...backlog((await read(path.join(pilot, 'backlog.md'))).text))
    if (await directory(changes)) {
      const files = await fs.promises.readdir(changes, { withFileTypes: true }).catch(() => [])
      const names = files.filter(f => f.isFile() && f.name.endsWith('.md')).map(f => f.name).sort().reverse().slice(0, 40)
      for (const note of await Promise.all(names.map(async f => { const n = await read(path.join(changes, f)); return changeNote(f, n.text, now, n.at) }))) {
        sources.push(...note.left)
        evidence.push(...note.changed)
      }
    }
  }
  return { sources, evidence }
}

const eligible = (d: TodoDoc, t: TodoItem, keep: SavedKeep) => !t.chat && !t.needsOk && !t.kept && !handStep(t) && !stays(t)
  && (t.when?.parked ? keep.entries.some(e => e.id === t.id && e.k !== 'off' && e.undo.stamp === stamp(t)) : t.whenAt === undefined)
  && !(t.stopped && t.run && d.todo.some(x => x.chat && x.run === t.run))
const covered = (d: TodoDoc, text: string, now: number) => twinOf(d, text, now) || [...d.todo, ...d.suggested ?? [], ...d.ticked ?? []].some(x => sameWork(x.text, text))

/** What the to-dos a text names came to. */
function refsOf(d: TodoDoc, text: string): string | undefined {
  const named = [...new Set([...text.matchAll(/\bto-dos? (\d+)\b/gi)].map(m => +m[1]))].filter(n => d.seq && n <= d.seq)
  return named.map(n => { const t = d.todo.find(x => x.run === n); return `To-do ${n} is ${t ? (t.chat ? 'running' : 'open') : 'closed'}` }).join(', ') || undefined
}
/** The installed Switchboard's version; hub-panel.ts sets it. */
let running = ''
export const setRunning = (version: string) => { running = version }
/** Proof for a chat's step to release a version of Switchboard that is behind the running one. */
function released(t: TodoItem): string | undefined {
  // Each version it names has to be ours: "Lantern 0.21.100" is another product's.
  const named = [...t.text.matchAll(/(?:\b(?:release|ship|publish|package|switchboard|version) v?|\bto-do \d+ \()(\d+\.\d+\.\d+)\b/gi)].map(m => m[1])
  return running && t.from && named.length && named.length === t.text.match(/\d+\.\d+\.\d+/g)!.length && /^(release|ship|publish|package)\b/i.test(lead(t.text).t) && /\bswitchboard\b/i.test(t.text) && named.every(v => newer(running, v))
    ? `Switchboard ${running} runs here, released after ${named.join(' and ')}` : undefined
}
/** Worktrees with work, as Ship lists them; none while it has not looked. */
function planState(folder: string): string[] {
  const trees = hub.get().ship?.find(r => r.id === folder)?.trees
  return trees ? [trees.length ? 'worktrees not merged yet: ' + trees.map(t => t.name).join(', ') : 'every worktree is merged, nothing waits for a merge'] : []
}
/** An Autopilot run here works through the backlog itself. */
const runsAlone = (folder: string) => hub.get().chats.some(c => c.live && hub.get().tools?.chats[c.sessionId]?.indefinite && projectOf(c.cwd) === folder)
/** Of what it adds from notes, only this many wait under Not queued at a time. */
const ADDED_MAX = 3
const addsLeft = (d: TodoDoc) => Math.max(0, ADDED_MAX - d.todo.filter(t => t.from === 'organize' && t.when?.parked).length)

async function organizeRows(folder: string, d: TodoDoc, root: string | undefined, now: number, keep: SavedKeep) {
  const local = await localSources(root ?? folder, now), { evidence } = local
  const sources = addsLeft(d) ? local.sources.filter(s => !s.source.startsWith('Backlog row') || !runsAlone(folder)) : []
  const seen = [...new Set([...d.todo, ...d.suggested ?? []].map(t => textKey(t.text)))]
  const known = new Set([...seen, ...keep.seen ?? [], ...keep.no])
  const candidates = sources.sort((a, b) => b.value - a.value).map(s => ({ ...s, text: clean(s.text), key: textKey(s.text) }))
    .filter(s => s.text && !known.has(s.key) && !HAND.test(lead(s.text).t))
  const head = root ? (await git(root, ['rev-parse', '-q', '--verify', 'HEAD'])).out.trim() : ''
  const key = digest(JSON.stringify([head, ...d.todo.map(t => JSON.stringify(t)).sort(), 'suggested',
    ...(d.suggested ?? []).map(t => JSON.stringify(t)).sort(), ...candidates.map(c => c.key), ...[...d.todo, ...d.suggested ?? []].filter(released).map(t => 'released ' + t.id)]))
  // A long list goes over several asks, each kind at its own pace: a short one is whole in every ask.
  const page = keep.page ?? 0
  let pages = 1
  const part = <T>(all: T[], size: number) => {
    const n = Math.max(1, Math.ceil(all.length / size)), at = (page % n) * size
    pages = Math.max(pages, n)
    return all.slice(at, at + size)
  }
  const rowsOf = (kind: 'item' | 'suggestion', all: TodoItem[]) => [...all].sort((a, b) => a.at - b.at).flatMap((t): Row[] => {
    if (!eligible(d, t, keep) || keep.no.includes(itemKey(t))) return []
    const asideOnly = !proven(t), typed = !t.from || Object.hasOwn(d.removed, CLEARED(t.id, 'body'))
    return asideOnly && (typed || t.when?.parked) ? [] : [{ kind, t, key: itemKey(t), typed, asideOnly, refs: refsOf(d, t.text), evidence: new Map() }]
  })
  const offered: Row[] = []
  for (const { source, text, key } of candidates) {
    if (covered(d, text, now) || offered.some(o => sameWork(o.t.text, text)) || keep.entries.some(e => e.undo.key === key || sameWork(e.title, text))) continue
    offered.push({ kind: 'candidate', t: { id: key.slice(0, 8), text, at: now, from: 'organize' }, key, source, evidence: new Map() })
  }
  const rows = [...part(rowsOf('item', d.todo), 60), ...part(rowsOf('suggestion', d.suggested ?? []), 40), ...part(offered, 25)]
  return { rows, key, evidence, seen, nextPage: page + 1 < pages ? page + 1 : undefined }
}

// "Make the release after the merge": it names no version, so any release since may have been it.
const RELEASE = /^(?:(?:make|do|cut|run|ship|publish) (?:the |a |another )?(?:new |next )?release(?=[.!,:;]|$| (?:after|once)\b)|(?:release|publish|ship) (?:the |a )?(?:new|next) version(?=[.!,:;]|$| (?:after|once)\b)|(?:the |a )?(?:new |next )?release(?: (?:after|once)\b|[.!]?$))/i
const VERSION = /\b\d+\.\d+/, RELEASED = /^(?!.*\b(?:bump|pin|upgrade|update|downgrade)\b)(?:v?\d+\.\d+\.\d+\b|.*(?:\b(?:released?|version) v?\d+\.\d+\.\d+\b|\((?:v?\d+\.\d+\.\d+ to )?v?\d+\.\d+\.\d+\)$))/i
async function addEvidence(root: string | undefined, d: TodoDoc, rows: Row[], evidence: Evidence[]) {
  const src = root ? await shippedSources(root) : undefined
  if (src) {
    const dates = new Map(evidence.map(e => [e.text, e.at]))
    for (const { sha, subject, at, body } of src.commits) {
      const text = body ? subject + ' ' + body : subject
      evidence.push({ text, proof: `Commit ${sha}: ${text}`, at, shipped: { sha, subject: clean(subject) } })
    }
    for (const text of src.changelog) {
      const subject = clean(text), at = dates.get(text)
      evidence.push({ text, proof: (at === undefined ? 'Release note (undated): ' : 'Release note: ') + text, at, shipped: { sha: 'CHANGELOG', subject } })
    }
  }
  for (const t of d.ticked ?? []) if (!stays(t)) evidence.push({ text: t.text, proof: 'Ticked: ' + t.text, at: t.at })
  const index = evidence.map(e => ({ e, words: new Set(keys(e.shipped ? e.text : e.proof)) }))
  let n = 0
  for (const row of rows) {
    const proof = released(row.t)
    if (proof) row.evidence.set(++n, { text: proof, proof })
    if (row.kind === 'candidate' || row.asideOnly) continue
    const mine = keys(row.t.text)
    const matches = index.flatMap(({ e, words }) => {
      if (e.at !== undefined && e.at <= row.t.at) return []
      const score = mine.filter(w => words.has(w)).length
      if (row.typed && (score < 2 || score < 0.4 * Math.min(mine.length, words.size))) return []
      return score ? [{ e, score }] : []
    }).sort((a, b) => b.score - a.score || (b.e.at ?? 0) - (a.e.at ?? 0))
    const newest = !row.typed && RELEASE.test(lead(row.t.text).t) && !VERSION.test(row.t.text) ? src?.commits.find(c => c.at > row.t.at && RELEASED.test(c.subject)) : undefined
    if (newest) row.evidence.set(++n, { text: newest.subject, proof: `Released since, commit ${newest.sha}: ${newest.subject}`, at: newest.at, shipped: { sha: newest.sha, subject: clean(newest.subject) } })
    for (const { e } of matches.slice(0, 3)) row.evidence.set(++n, e)
  }
}

// A merge can rewrite both stamps, and a repeat taken off moves the before link.
function stamp({ at: _at, whenAt: _when, before: _before, local: _local, ...row }: TodoItem) {
  return digest(JSON.stringify(Object.entries(row).sort(([a], [b]) => a.localeCompare(b))))
}

/** Points the after and before links that hit says at another row, but never both of one row. */
function relink(d: TodoDoc, to: string, hit: (id: string, link: string, k: 'after' | 'before') => boolean, now: number): TodoDoc {
  const one = (x: TodoItem): TodoItem => {
    if (x.id === to) return x
    if (x.when?.after && x.before !== to && hit(x.id, x.when.after, 'after')) x = { ...x, when: { ...x.when, after: to }, whenAt: nextSet(d, x, 'when', now) }
    // One more, not now: what another computer did to the row meanwhile still wins.
    return x.before && x.when?.after !== to && hit(x.id, x.before, 'before') ? { ...x, before: to, at: x.at + 1 } : x
  }
  return { ...d, todo: d.todo.map(one), ...(d.suggested ? { suggested: d.suggested.map(one) } : {}) }
}

/** Makes one change and puts it on top of entries, with what Undo needs. */
const changeOf = (d: TodoDoc, entries: SavedEntry[], now: number, max = TICKED_MAX): Parameters<typeof applyOrganization>[3]['apply'] => (o, { row, k, why, proof, shipped, repeatOf }) => {
  const { t, kind, key } = row
  const moved: string[] = []
  let out = o, id = t.id, tick: TickedItem | undefined
  if (k === 'off') {
    if (entries.filter(e => e.k === 'off').length >= max) return o
    // finishItem would dismiss related suggestions that got no verdict.
    tick = { ...tickRow(t, shipped ? undefined : 'organize', now), ...(shipped ? { shipped } : {}) }
    out = withTicked(kind === 'item' ? removeItem(o, id, now) : dismissSuggestion(o, id, now), [tick, ...o.ticked ?? []])
    if (repeatOf && kind === 'item') out = relink(out, repeatOf, (x, link, k) => link === id && !!moved.push(k + ' ' + x), now)
  } else if (kind === 'item') out = setWhen(o, [id], { parked: true }, now)
  else {
    if (kind === 'suggestion') id = okId(id + '-ok') ? id + '-ok' : ID()
    if (Object.hasOwn(o.removed, id) || o.todo.some(x => x.id === id || sameWork(x.text, t.text))) return o
    out = kind === 'suggestion' ? acceptSuggestion(o, t.id, now, id) : addTodo(o, t.text, now, id, { from: 'organize', name: row.source?.slice(0, 64) })
    if (out.todo.length === o.todo.length) return o
    out = { ...out, todo: out.todo.map(x => x.id === id ? { ...noWhen(x), when: { parked: true }, notBefore: 0 } : x) }
  }
  // A full Done has no room for the tick; the entry and its Undo do not need it there.
  const changed = tick ?? out.todo.find(x => x.id === id)
  if (!changed) return o
  const over = (x: TodoDoc, max: number) => { const ids = ((kind === 'item' ? x.todo : x.suggested) ?? []).map(r => r.id); return ids.slice(0, Math.max(0, ids.indexOf(t.id))).slice(-max).reverse() }
  // The last ones are for a long clean, where the nearest 20 went too.
  const above = [...new Set([...over(d, 20), ...over(o, 3)])]
  const undo = { key, kind, t, above, stamp: stamp(changed), ...(repeatOf ? { moved: { to: repeatOf, ids: moved } } : {}) }
  // "None for this chat. X is on the list" gets X as its short title, which reads as if X went.
  entries.unshift({ id, k, title: todoTitle(changed.text, k === 'off' && !shipped ? undefined : changed.short).slice(0, 80), why, ...(proof ? { proof } : {}), at: now, undo })
  return out
}

function organizeChanges(d: TodoDoc, rows: Row[], answer: string, keep: SavedKeep, now: number) {
  const entries: SavedEntry[] = [], skipped: string[] = []
  const doc = applyOrganization(d, rows, answer, {
    sameWork, keys, adds: addsLeft(d), skip: row => skipped.push(row.key),
    current(o, row) {
      if (keep.no.includes(row.key)) return false
      if (row.kind === 'candidate') return !keep.seen?.includes(row.key) && !covered(o, row.t.text, now) && !keep.entries.some(e => e.undo.key === row.key || sameWork(e.title, row.t.text))
      const t = (row.kind === 'item' ? o.todo : o.suggested)?.find(x => x.id === row.t.id)
      return !!t && eligible(o, t, keep) && stamp(t) === stamp(row.t)
    },
    apply: changeOf(d, entries, now),
  })
  return { doc, entries, skipped }
}

/** The row a saved link means now: itself, the one Undo brought back, or the one it went into; else the link stays as it was. */
function linkNow(rows: TodoItem[], entries: SavedEntry[], id: string): string {
  const on = [id, id + '-u'].find(x => rows.some(t => t.id === x))
  const to = entries.find(e => e.undo.t.id === id)?.undo.moved?.to
  return on ?? (to && to !== id ? linkNow(rows, entries.filter(e => e.undo.t.id !== id), to) : id)
}

/** Answers why when it could not. */
export async function undoOrganize(folder: string, id: string): Promise<string | undefined> {
  const entries = readSorts()[folder]?.keep?.entries ?? [], entry = entries.find(e => e.id === id)
  if (!entry || !okId(id)) return
  const why = 'changed since, so it stays as it is'
  const u = entry.undo, original = parseDoc(JSON.stringify({ todo: [u.t] })).todo[0]
  if (!original || original.chat) return why
  let undone = false
  await changeTodo(folder, d => {
    undone = false
    const t = d.todo.find(x => x.id === id), now = Date.now(), { after, ...start } = original.when ?? {}
    const link = (x: string | undefined, self: string) => { const to = x && linkNow(d.todo, entries, x); return to === self ? undefined : to }
    const when = (self: string) => { const to = link(after, self); return to ? { ...start, after: to } : start }
    let out = d
    if (entry.k === 'off') {
      const tick = d.ticked?.find(x => x.id === id)
      // Put back already, by hand or on another computer.
      if (Object.hasOwn(d.removed, BACK(id))) { undone = true; return d }
      if (t || (tick && stamp(tick) !== u.stamp)) return d
      out = withTicked({ ...d, removed: { ...d.removed, [BACK(id)]: now } }, (d.ticked ?? []).filter(x => x.id !== id))
    } else {
      if (!t || t.chat || stamp(t) !== u.stamp) return d
      undone = true
      if (u.kind === 'item') return setWhen(d, [id], { ...when(id), notBefore: original.notBefore }, now)
      out = removeItem(d, id, now)
    }
    undone = true
    if (u.kind === 'candidate' || [...out.todo, ...out.suggested ?? []].some(x => sameText(x.text, original.text))) return out
    // Its own mark: Put back on another computer makes a list row, and one id in both places would lose both.
    const back = UNDONE(original.id, u.kind === 'suggestion' ? '-s' : undefined), rows = [...(u.kind === 'suggestion' ? out.suggested ?? [] : out.todo)]
    const at = u.above.map(x => rows.findIndex(r => r.id === linkNow(rows, [], x))).find(i => i >= 0) ?? -1
    const { before, ...row } = original, next = link(before, back)
    rows.splice(at + 1, 0, { ...row, ...(original.when ? { when: when(back) } : {}), ...(next ? { before: next } : {}), id: back, kept: true })
    if (u.kind === 'suggestion') return withSuggested(out, rows)
    const linked = relink({ ...out, todo: rows }, back, (x, link, k) => link === original.id || (link === u.moved?.to && u.moved.ids.includes(k + ' ' + x)), now)
    return moveTodo(linked, rows.map(x => x.id), now)
  })
  saveKeep(folder, k => undone
    ? { ...k, entries: k.entries.filter(e => e.id !== id), no: [u.key, ...k.no], note: undefined }
    : { ...k, note: 'Changed since, so it stays as it is' })
  show(folder)
  return undone ? undefined : why
}

const ORGANIZE_MS = 60 * 60_000
const planSeen = new Map<string, { key: string; at: number; next?: number }>()

async function organize(folder: string, usage: Usage, ask: Ask, now: number, auto: boolean) {
  if (organizing.has(folder)) return
  organizing.add(folder)
  const note = (text: string) => saveKeep(folder, k => ({ ...k, note: text }))
  let shown = !auto
  if (shown) show(folder)
  try {
    const full = limitNote(usage, now)
    if (full) return auto ? undefined : note(full)
    const store = await storeOf(folder), d = await readDoc(store)
    if (auto && !organizes(d.pilot)) return
    const keep = readSorts()[folder]?.keep ?? emptyKeep()
    if (auto && keep.askedAt !== undefined && now - keep.askedAt < ORGANIZE_MS) return
    const { rows, key, evidence, seen, nextPage } = await organizeRows(folder, d, store.root, now, keep)
    const remember = (k: SavedKeep) => ({ ...k, seen: [...new Set([...seen, ...k.seen ?? []])].slice(0, 500) })
    if (auto && ((key === keep.key && !keep.page) || !rows.length)) {
      if (seen.some(x => !keep.seen?.includes(x))) saveKeep(folder, remember)
      const plan = planSeen.get(folder)
      if (plan) plan.next = now + 10 * 60_000
      return
    }
    if (!rows.length) return saveKeep(folder, k => ({ ...remember(k), note: 'Nothing to change' }))
    if (!shown) { shown = true; show(folder) }
    await addEvidence(store.root, d, rows, evidence)
    let claimed = false
    saveKeep(folder, k => {
      const next = remember(k)
      if (k.askedAt !== keep.askedAt || k.key !== keep.key || k.page !== keep.page) return next
      claimed = true
      return { ...next, key, askedAt: now }
    })
    if (!claimed) return
    const answer = await ask(organizePrompt(rows, system, now, planState(folder)), 60_000).catch(() => undefined)
    if (answer === undefined) return saveKeep(folder, k => k.key === key && k.askedAt === now
      ? { ...k, key: undefined, page: undefined, note: limitNote(usage, now) ?? 'Claude did not answer' } : k)
    let entries: SavedEntry[] = [], skipped: string[] = [], disabled = false
    await changeTodo(folder, current => {
      disabled = auto && !organizes(current.pilot)
      if (disabled) return current
      const k = readSorts()[folder]?.keep ?? keep
      const out = organizeChanges(current, rows, answer, k, Date.now())
      entries = out.entries
      skipped = out.skipped
      return out.doc
    })
    if (disabled) return
    saveKeep(folder, k => ({ ...k, page: nextPage, no: [...skipped, ...k.no], entries: [...entries, ...k.entries.filter(old => !entries.some(e => e.id === old.id))], at: entries[0]?.at ?? k.at, note: entries.length || auto ? undefined : 'Nothing to change' }))
  } catch (err) {
    log.warn('Auto organize failed:', err)
    note('Could not organize the list')
  } finally {
    organizing.delete(folder)
    if (shown) show(folder)
  }
}

export async function organizeTodo(folder: string, usage: Usage, ask: Ask = folderAsk(folder)): Promise<void> {
  if (organizing.has(folder)) return
  await organize(folder, usage, ask, Date.now(), false)
  const l = hub.get().todos?.[folder]
  if (l && movable(l).length >= 2) await sortTodo(folder, usage, ask)
}

// shortcut: the oldest 60 items and 40 suggestions, one ask; page them like organizeRows if a list grows past that
const checkRows = (d: TodoDoc, keep: SavedKeep): Row[] => ([['item', d.todo, 60], ['suggestion', d.suggested ?? [], 40]] as const).flatMap(([kind, all, max]) =>
  all.filter(t => !t.chat && !t.kept && !stays(t) && !handStep(t) && !keep.no.includes(itemKey(t))).sort((a, b) => a.at - b.at).slice(0, max)
    .map(t => ({ kind, t, key: itemKey(t), typed: !t.from || Object.hasOwn(d.removed, CLEARED(t.id, 'body')), asideOnly: !proven(t), refs: refsOf(d, t.text), evidence: new Map() })))

/** hub-todo-check: offers rows to take off and changes nothing. */
export async function checkTodo(folder: string, usage: Usage, ask: Ask = folderAsk(folder)): Promise<void> {
  if (checking.has(folder)) return
  const end = (found: Found[], note?: string) => { checking.delete(folder); saveCheck(folder, () => ({ at: Date.now(), found, ...(note ? { note } : {}) })); show(folder) }
  checking.add(folder)
  show(folder)
  try {
    const full = limitNote(usage)
    if (full) return end([], full)
    const store = await storeOf(folder), d = await readDoc(store), now = Date.now(), rows = checkRows(d, readSorts()[folder]?.keep ?? emptyKeep())
    if (!rows.length) return end([], 'Nothing to check')
    const due = new Map(withCards(rows.map(r => r.t)).flatMap(t => (t.card?.due && t.card.due < now ? [[t.id, t.card.due] as const] : [])))
    const late = rows.filter(r => due.has(r.t.id)).map((row): Found => ({ row, k: 'old', why: `Its last day was ${new Date(due.get(row.t.id)!).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` }))
    const { evidence } = await localSources(store.root ?? folder, now)
    await addEvidence(store.root, d, rows, evidence)
    const answer = await ask(checkPrompt(rows, system, now, planState(folder)), 60_000).catch(() => undefined)
    if (answer === undefined) return end(late, limitNote(usage) ?? 'Claude did not answer')
    const found = parseCheck(d, rows, answer, { keys, sameWork, current: () => true })
    const all = [...found, ...late.filter(l => !found.some(f => f.row === l.row || f.repeatOf === l.row.t.id))]
    end(all, all.length ? undefined : 'Nothing to take off')
  } catch (err) {
    log.warn('The to-do check failed:', err)
    end([], 'Could not check the list')
  }
}

/** hub-todo-clean: takes these offers off, each with its Undo. false: none was still as offered. */
export async function cleanTodo(folder: string, ids: string[]): Promise<boolean> {
  const picked = (readChecks().checks[folder]?.found ?? []).filter(f => ids.includes(f.row.t.id))
  let entries: SavedEntry[] = []
  await changeTodo(folder, d => {
    entries = []
    const apply = changeOf(d, entries, Date.now(), CLEAN_MAX), order = [...d.todo, ...d.suggested ?? []].map(t => t.id)
    // From the top down, so what is still over a row when it goes also stays (changeOf above).
    return [...picked].sort((a, b) => order.indexOf(a.row.t.id) - order.indexOf(b.row.t.id))
      .reduce((o, f) => (stillOffered(o, f) ? apply(o, { ...f, row: { ...f.row, t: rowOf(o, f)!, evidence: new Map() }, k: 'off', proof: f.proof ?? '' }) : o), d)
  })
  const at = entries[0]?.at
  if (at) saveKeep(folder, k => ({ ...k, at, note: undefined, entries: [...entries, ...k.entries.filter(old => !entries.some(e => e.id === old.id))] }))
  saveCheck(folder, c => c && { ...c, found: c.found.filter(f => !ids.includes(f.row.t.id)) })
  show(folder)
  return !!at
}
/** All that one check can offer (checkRows). */
export const CLEAN_MAX = 100

/** hub-ideas-check: offers open ideas to move to Done, a project at a time, and changes nothing. */
export async function checkIdeas(usage: Usage, ask: Ask = filterAsk(quickAsk({ kind: 'ideas' }))): Promise<void> {
  const was = hub.get().ideaOffers, rows: NonNullable<HubState['ideaOffers']>['rows'] = []
  if (was?.busy) return
  const end = (note?: string) => hub.set({ ideaOffers: { at: Date.now(), rows, ...(note ? { note } : {}) } })
  hub.set({ ideaOffers: { at: was?.at ?? 0, rows: was?.rows ?? [], busy: true } })
  try {
    const full = limitNote(usage, undefined, 'ideas'), groups = new Map<string, Idea[]>()
    if (full) return end(full)
    for (const i of shownIdeas(hub.get().projects)) if (i.status !== 'done' && !i.local) groups.set(i.project ?? '', [...groups.get(i.project ?? '') ?? [], i])
    let silent = false
    for (const [root, ideas] of groups) {
      const now = Date.now(), here = path.isAbsolute(root) && fs.existsSync(root), d: TodoDoc = { version: 1, removed: {}, todo: ideas.sort((a, b) => a.at - b.at).slice(0, 60).map(i => ({ id: i.id, text: ideaText(i), at: i.at, ...(i.from ? { from: i.from } : {}) })) }
      const list = d.todo.map((t): Row => ({ kind: 'item', t, key: itemKey(t), typed: !t.from, evidence: new Map() }))
      if (here) await addEvidence(root, d, list, (await localSources(root, now)).evidence)
      // One idea with nothing to hold it against has no answer.
      if (list.length < 2 && !list[0].evidence.size) continue
      const answer = await ask(checkPrompt(list, system, now), 60_000).catch(() => undefined)
      if (answer === undefined) { silent = true; continue }
      rows.push(...parseCheck(d, list, answer, { keys, sameWork, current: () => true }).map(f => ({ id: f.row.t.id, k: f.k, why: f.why, ...(f.proof ? { proof: f.proof } : {}), ...(f.sure ? { sure: f.sure } : {}) })))
      hub.set({ ideaOffers: { at: was?.at ?? 0, rows: [...rows], busy: true } })
    }
    end(silent ? limitNote(usage, undefined, 'ideas') ?? 'Claude did not answer for every project' : undefined)
  } catch (err) {
    log.warn('The ideas check failed:', err)
    end('Could not check the ideas')
  }
}

const CARD_QUIET_MS = 10_000
let cardsAsking = false, cardsSeen = '', cardsMissing = { key: '', at: 0 }
/** Writes the missing item cards, and those from before the questions once more, one project at a time, where Auto organize is on; and shows what another window wrote. Any window does it for every project it lists. */
export async function cardTick(usage: Usage, now = Date.now(), ask: Ask = planAsk()): Promise<void> {
  const lists = Object.entries(hub.get().todos ?? {}), ideas = hub.get().ideas ?? [], have = Object.entries(readCards().cards).map(([k, c]) => k + (c.v ?? '')).sort().join() + readChecks().stamp
  const showIdeas = () => hub.set({ ideas: shownIdeas(hub.get().projects) })
  if (have !== cardsSeen) { cardsSeen = have; for (const [folder] of lists) show(folder); if (ideas.length) showIdeas() }
  if (cardsAsking || usage().limited || !allowed('plan')) return
  const bare = ideas.filter(i => !i.card && !i.local && i.status !== 'done' && organizes(hub.get().todos?.[i.project ?? '']?.pilot))
  const missing = [...lists.filter(([, l]) => organizes(l.pilot)).map(([folder, l]) => ({ name: path.basename(folder), done: () => show(folder), rows: [...l.todo, ...l.suggested ?? []].filter(t => !hasCard(t) && !stays(t)).sort((a, b) => +!!a.card - +!!b.card).map(cardRow) })),
    ...[...new Set(bare.map(i => i.project ?? ''))].map(p => ({ name: p ? path.basename(p) : 'none yet, ideas for new ones', done: showIdeas, rows: bare.filter(i => (i.project ?? '') === p).map(i => cardRow({ id: i.id, text: ideaText(i), at: i.at })) }))].filter(x => x.rows.length)
  const key = missing.flatMap(x => x.rows.map(r => r.key)).sort().join()
  if (cardsMissing.key !== key) { cardsMissing = { key, at: now }; return }
  if (!key || now - cardsMissing.at < CARD_QUIET_MS) return
  cardsAsking = true
  try {
    for (const { name, done, rows } of missing) {
      const due = takeMissing(rows, now)
      if (!due.length) continue
      const cards = parseCards(await ask(cardPrompt(due, name, system, now), 60_000).catch(() => ''), due, now)
      if (Object.keys(cards).length) { saveCards(cards, now); done() }
      return
    }
  } catch (err) { log.warn('Item cards failed:', err) } finally { cardsAsking = false }
}

export async function organizeTick(folder: string, usage: Usage, now = Date.now(), ask: Ask = folderAsk(folder)): Promise<void> {
  const l = hub.get().todos?.[folder]
  if (!l || !organizes(l.pilot) || organizing.has(folder)) return
  const key = JSON.stringify([l.todo, l.suggested]), seen = planSeen.get(folder)
  if (seen?.key !== key) {
    planSeen.set(folder, { key, at: now })
    // A line dismissed before the next ask must not come back from its change note.
    const texts = [...l.todo, ...l.suggested ?? []].map(t => textKey(t.text)), had = readSorts()[folder]?.keep?.seen ?? []
    if (texts.some(x => !had.includes(x))) saveKeep(folder, k => ({ ...k, seen: [...new Set([...texts, ...k.seen ?? []])].slice(0, 500) }))
  } else if (now - seen.at >= SORT_QUIET_MS && now >= (seen.next ?? 0)) {
    const last = readSorts()[folder]?.keep?.askedAt
    if (last === undefined || now - last >= ORGANIZE_MS) {
      seen.next = now + SORT_QUIET_MS
      await organize(folder, usage, ask, now, true)
    }
  }
  await sortTick(folder, usage, now, ask)
}

/** The ask server's todo_add and todo_done, on the project holding cwd. */
export async function todoTool(c: TodoCall & { cwd: string }): Promise<string> {
  let said = ''
  await changeTodo(projectOf(c.cwd), d => { const r = toolStep(d, c); said = r.said; return r.doc })
  return said
}

/** claude-runtime.ts calls this when a chat this window owns reaches Done. */
export async function chatFinished(p: ChatProgress): Promise<void> {
  const folder = projectOf(p.cwd), s = await storeOf(folder)
  show(folder, await todoFinished(s, p, askFor(p.sessionId)))
  laterSync(folder, s)
}

/** claude-runtime.ts calls this when a chat this window owns ends without Done (hub.onEnded). */
export async function chatEnded(p: ChatProgress): Promise<void> {
  if (p.state === 'done') return
  const folder = projectOf(p.cwd), s = await storeOf(folder)
  // Read before the model calls: the resume drops its retry.
  show(folder, await todoEnded(s, p, askFor(p.sessionId), hub.retryIds().includes(p.sessionId)))
  laterSync(folder, s)
}

/** claude-runtime.ts calls this once Jev scored a Done chat's requests. An approved chat files none: the score can land after Approve. The file, not the hub: another window may have approved it. */
export async function chatMissed(p: ChatProgress, archive?: string): Promise<void> {
  const folder = projectOf(p.cwd), approved = () => readArchive(archive).some(a => a.sessionId === p.sessionId && a.approvedAt)
  // Nothing missed and nothing of this chat's to clear: no write.
  if (missed(p).length || approved() || hub.get().todos?.[folder]?.suggested?.some(x => x.from === p.sessionId && x.why === 'missed')) await changeTodo(folder, d => approved() ? approvedMissed(d, p.sessionId) : addMissed(d, p))
}

/** claude-runtime.ts calls this when a chat this window owns leaves Done. */
export async function chatResumed(p: ChatProgress): Promise<void> {
  nextTurn(p.sessionId)
  const folder = projectOf(p.cwd)
  // Most chats left nothing on the list: no write and no sync for those.
  const l = hub.get().todos?.[folder]
  if (![...l?.todo ?? [], ...l?.suggested ?? []].some(x => ownLeft(x, p.sessionId))) return
  await changeTodo(folder, d => backInChat(d, p.sessionId))
}

/** hub-todo-sync: the user's choice for a folder, then a sync at once. */
export async function setTodoSync(folder: string, on: boolean): Promise<void> {
  setOptIn(folder, on)
  await loadTodos([folder], true)
}

/** hub-todo-replace: the panel's Replace button, then a sync at once. A string says why it did not go. */
export async function replaceRemoteTodo(folder: string, seen: string): Promise<string | undefined> {
  const s = await storeOf(folder)
  const why = s.root ? await replaceRemote(s.root, seen) : 'not a git repo'
  await loadTodos([folder], true)
  return why
}

/** A handoff to a fresh Claude chat: an item in progress on the old one follows it. */
export async function moveTodoChat(cwd: string, from: string, to: string): Promise<void> {
  const folder = projectOf(cwd)
  if ([...hub.get().todos?.[folder]?.todo ?? [], ...heldTray.get(folder) ?? []].some(t => t.chat === from)) await changeTodo(folder, d => moveChat(d, from, to))
}

// When a chat holding items or Left lines was first seen gone: a resume from another window takes a moment to show as live.
const goneAt = new Map<string, number>()
/** After the chat list loads: items whose chat is gone from this machine stop showing in progress. */
/** keep: chats to treat as live, such as one waiting on its usage limit or just resumed from it. */
export async function clearGoneChats(keep: Iterable<string> = [], now = Date.now()): Promise<void> {
  const live = new Set([...hub.get().chats.filter(c => c.live).map(c => c.sessionId), ...keep])
  const held = [...new Set([...heldTray.values(), ...Object.values(hub.get().todos ?? {}).map(l => l.todo)].flat().flatMap(s => (s.chat && s.host === hostId() && !live.has(s.chat) ? [s.chat] : [])))]
  const waits = new Set(held.length ? hub.allRetryIds(now) : [])
  for (const id of goneAt.keys()) if (!held.includes(id) || waits.has(id)) goneAt.delete(id)
  for (const id of held) {
    if (!waits.has(id) && !goneAt.has(id)) goneAt.set(id, now)
    if (waits.has(id) || now - goneAt.get(id)! <= START_GRACE_MS) live.add(id)
  }
  for (const [folder, l] of Object.entries(hub.get().todos ?? {})) {
    const doc: TodoDoc = { version: 1, todo: l.todo, removed: {}, suggested: heldTray.get(folder) }
    if (clearGone(doc, live, now) !== doc) await changeTodo(folder, d => clearGone(d, live, now))
  }
}
