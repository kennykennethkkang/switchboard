// One project's items as a line in time: what runs, what starts next, what waits, and where a dragged row lands.
import type { KeepEntry, TodoItem, TodoList } from './hub-types'
import { decides, type Row } from './todo-layout'
import { ago } from './look'
import { canWaitFor, holdOf } from './todo'
import { titleOf } from './todo-view'
import { clock, whenOf } from './plan-when'

/** One start: the item, its prerequisites that run first in the same chat, and what starts once it is done. */
export type Stop = { r: Row; pre: Row[]; then: Stop[] }
export type Zone = 'now' | 'next' | 'later' | 'held' | 'tray'
export type Line = Record<Zone, Stop[]>

/** The list as auto-run takes it: start times that passed come first, the earliest first. due: the ids those times put there. */
export function asShown(todo: TodoItem[], now: number): { todo: TodoItem[]; due: string[] } {
  const due = todo.filter(t => t.notBefore && t.notBefore <= now && !t.when?.parked && !holdOf(t, now, todo)).sort((a, b) => a.notBefore! - b.notBefore!)
  return { todo: [...due, ...todo.filter(t => !due.includes(t))], due: due.map(t => t.id) }
}
/** Two lists with the same key show the same line. */
export const listKey = (todo: TodoItem[]) => JSON.stringify(todo.map(t => [t.id, t.when ?? 0, t.notBefore || 0]))

const zoneOf = (r: Row): Zone => {
  if (r.status === 'running') return 'now'
  if (r.status === 'ready') return 'next'
  const why = r.wait?.why
  return why === 'date' || why === 'after' ? 'later' : why === 'parked' ? 'tray' : 'held'
}

/** rows: the project's open rows (rowsOf). One that waits for the user is under Needs you, not here. */
export function lineOf(list: TodoList, rows: Row[], now: number): Line {
  const on = new Map(rows.filter(r => !decides(r)).map(r => [r.t.id, r]))
  const up = (r: Row) => { const id = r.wait?.why === 'after' ? r.wait.on?.id : undefined; return id && on.has(id) ? id : undefined }
  const seen = new Set<string>(), line: Line = { now: [], next: [], later: [], held: [], tray: [] }
  const stop = (r: Row, pre: Row[] = []): Stop => {
    const own = [...pre, r]
    for (const x of own) seen.add(x.t.id)
    return { r, pre, then: own.flatMap(p => [...on.values()].filter(x => up(x) === p.t.id && !seen.has(x.t.id)).map(x => stop(x))) }
  }
  for (const { ids } of list.plan?.runs ?? []) {
    const run = ids.flatMap(id => { const r = on.get(id); return r?.status === 'ready' ? [r] : [] })
    if (run.length === ids.length) line.next.push(stop(run.at(-1)!, run.slice(0, -1)))
  }
  for (const r of on.values()) if (!seen.has(r.t.id) && !up(r)) line[zoneOf(r)].push(stop(r))
  // Two that wait for each other have no top; they still show.
  for (const r of on.values()) if (!seen.has(r.t.id)) line.later.push(stop(r))
  const at = (s: Stop) => (s.r.t.notBefore && s.r.t.notBefore > now ? s.r.t.notBefore : Infinity)
  line.later.sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)))
  return line
}

/** How many of the first ones start at the same moment; 0 when they go one by one. */
export function together(line: Line, max = 1): number {
  const n = Math.min(line.next.length, max - new Set(line.now.map(s => s.r.t.chat)).size)
  return n > 1 ? n : 0
}

const idsOf = (s: Stop): string[] => [...s.pre.map(r => r.t.id), s.r.t.id, ...s.then.flatMap(idsOf)]
/** Rows on screen, top to bottom, and the two places a row can be dropped into. */
export type Spot = { id: string; top: number; bottom: number }
type Band = { top: number; bottom: number }
/** first: it would land below id, which needs it done before; nothing moves. */
export type Drop = { k: 'order'; at: number } | { k: 'after'; id: string } | { k: 'park' } | { k: 'first'; id: string }

/** The one of these stops that id has to run before. */
function neededBy(todo: TodoItem[], id: string, stops: Stop[]): string | undefined {
  const seen = new Set<string>()
  for (let t = todo.find(x => x.id === id); t?.before && !seen.has(t.before);) {
    const up = t.before
    if (stops.some(s => s.r.t.id === up || s.pre.some(r => r.t.id === up))) return up
    seen.add(up); t = todo.find(x => x.id === up)
  }
  return undefined
}

/** Where the dragged row lands at y; set: pulled to the right, so it goes under the row above. None when nothing would change. */
export function dropAt(line: Line, todo: TodoItem[], id: string, spots: Spot[], bands: { next?: Band; tray?: Band }, y: number, set: boolean): Drop | undefined {
  const t = todo.find(x => x.id === id), inside = (b?: Band) => !!b && y >= b.top && y < b.bottom
  if (!t) return undefined
  if (t.chat || t.stopped) return undefined
  if (inside(bands.tray)) return line.tray.some(s => s.r.t.id === id) ? undefined : { k: 'park' }
  if (set) {
    const over = spots.filter(s => (s.top + s.bottom) / 2 <= y).at(-1), up = over && neededBy(todo, id, line.next.filter(s => s.r.t.id === over.id))
    return up ? { k: 'first', id: up } : over && t.when?.after !== over.id && canWaitFor(id, todo).some(x => x.id === over.id) ? { k: 'after', id: over.id } : undefined
  }
  if (!inside(bands.next)) return undefined
  const others = line.next.filter(s => s.r.t.id !== id), was = line.next.findIndex(s => s.r.t.id === id)
  const at = others.filter(s => {
    const own = idsOf(s), at = spots.filter(p => own.includes(p.id) && p.id !== id)
    return at.length && (at[0].top + at.at(-1)!.bottom) / 2 <= y
  }).length
  const up = neededBy(todo, id, others.slice(0, at))
  return at === was ? undefined : up ? { k: 'first', id: up } : { k: 'order', at }
}

/** The whole list with the item (and its prerequisites) in place n of the queue. */
export function moveIds(line: Line, todo: TodoItem[], id: string, n: number): string[] {
  const all = todo.map(t => t.id), own = (s: Stop) => [s.r.t.id, ...s.pre.map(r => r.t.id)]
  const me = line.next.find(s => s.r.t.id === id), mine = all.filter(x => (me ? own(me) : [id]).includes(x)), rest = all.filter(x => !mine.includes(x))
  const others = line.next.filter(s => s !== me), spot = (s: Stop) => own(s).map(x => rest.indexOf(x))
  const to = others[n] ? Math.min(...spot(others[n])) : others.length ? Math.max(...others.flatMap(spot)) + 1 : all.indexOf(id)
  return [...rest.slice(0, to), ...mine, ...rest.slice(to)]
}
/** Move up or down one place in the queue; none at an end, outside it, or below an item that needs it. */
export function stepIds(line: Line, todo: TodoItem[], id: string, dir: -1 | 1): string[] | undefined {
  const i = line.next.findIndex(s => s.r.t.id === id)
  return i < 0 || !line.next[i + dir] || (dir > 0 && neededBy(todo, id, [line.next[i + 1]])) ? undefined : moveIds(line, todo, id, i + dir)
}

export const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
/** The line shown while dragging. */
export function dropWords(line: Line, todo: TodoItem[], id: string, d: Drop | undefined, now: number): string {
  const t = (x: string) => todo.find(o => o.id === x)
  if (!d) return 'Let go to leave it as it is'
  if (d.k === 'first') return `Runs first, ${titleOf(t(d.id)!)} needs it`
  if (d.k === 'park') return 'Not queued: stays here until you queue it'
  if (d.k === 'after') return `Starts after ${titleOf(t(d.id)!)} is done`
  const w = whenOf(t(id)!, now)
  return `${d.at ? `Starts ${nth(d.at + 1)} in the queue` : 'Starts next'}${w.kind === 'time' ? `, not ${clock(w.at, now)}` : ''}`
}

export const KEPT: Record<KeepEntry['k'], string> = { off: 'Taken off', aside: 'Set aside', add: 'Added' }
/** One line for what Auto organize did last. */
export function keptLine(k: TodoList['keep'], now: number): string | undefined {
  if (k?.busy) return 'Organizing the queue...'
  if (!k?.at || !k.entries.length && k.note) return k?.note
  // The fold keeps older runs too; one run stamps all its changes within a minute.
  const a = ago(k.at, now), last = k.entries.filter(e => e.at > k.at - 60_000)
  const did = (['off', 'aside', 'add'] as const).flatMap(kind => { const n = last.filter(e => e.k === kind).length; return n ? [`${n} ${KEPT[kind].toLowerCase()}`] : [] })
  const line = `Organized ${a === 'now' ? 'just now' : `${a} ago`}: ${did.join(', ') || 'nothing to change'}`
  // A note says how the newest run went; the changes of the one before are still in the fold.
  return k.note ? `${k.note}. ${line}` : line
}
/** A change can be taken back only while it still stands. */
export function canUndo(e: KeepEntry, list: TodoList): boolean {
  if (e.k === 'off') return !list.todo.some(t => t.id === e.id)
  const t = list.todo.find(x => x.id === e.id)
  return !!t && (e.k === 'aside' ? !!t.when?.parked : !t.chat)
}

/** Why a row Auto organize added or set aside is where it is. */
export function keptNote(list: TodoList, id: string): string | undefined {
  const e = list.keep?.entries.find(x => x.id === id && x.k !== 'off')
  return e && canUndo(e, list) ? `${KEPT[e.k]}: ${e.why}` : undefined
}

/** What the smart sort did last. back: the whole order before it, for Undo; none when that is the order now. */
export function sortLine(s: TodoList['sort'], todo: TodoItem[], now: number): { text: string; back?: string[] } | undefined {
  if (s?.busy) return { text: 'Sorting the queue...' }
  if (s?.note) return { text: s.note }
  if (!s?.at) return undefined
  const all = todo.map(t => t.id), back = [...s.from.filter(id => all.includes(id)), ...all.filter(id => !s.from.includes(id))], a = ago(s.at, now)
  return { text: `Sorted ${a === 'now' ? 'just now' : `${a} ago`}`, ...(s.from.length && back.join() !== all.join() ? { back } : {}) }
}
