// Smart start, Smart remove and Smart sort over every project on the Plan page: what each one shows before it does anything.
import type { TodoItem, TodoList, TodoOffer } from './hub-types'
import { START_MAX, startPlans, type StartOut, type StartPlan } from '../../extension/src/hub/smart-start'
import { sortLine } from './plan-line'

/** queued: it starts by itself already, so a press adds nothing. */
export type StartRow = { folder: string; t: TodoItem; why: string; k?: StartOut['k']; queued?: true }
export type StartRows = Record<'now' | 'next' | 'out', StartRow[]>
type Lists = Record<string, TodoList>
type Live = (chat?: string) => boolean

const pickLists = (todos: Lists, folders: string[]) => Object.fromEntries(folders.flatMap(f => (todos[f]?.todo.length ? [[f, todos[f]]] : [])))
/** limited: a usage limit is used up. hidden: rows that are on their way off. */
export function startRows(todos: Lists, folders: string[], live: Live, now: number, limited = false, hidden: ReadonlySet<string> = new Set()): StartRows {
  const off = new Set(folders.flatMap(f => (todos[f]?.offers?.rows ?? []).flatMap(o => (o.sure ? [o.id] : []))))
  // What the check is sure about is not worth a chat, nor is anything that waits for it, link by link.
  const skips = (todo: TodoItem[]) => {
    const skip = new Set(todo.flatMap(t => (off.has(t.id) ? [t.id] : [])))
    for (let was = -1; was !== skip.size;) { was = skip.size; for (const t of todo) if (skip.has(t.when?.after ?? '') || todo.some(x => x.before === t.id && skip.has(x.id) && !off.has(x.id))) skip.add(t.id) }
    return skip
  }
  const all = Object.entries(pickLists(todos, folders)).map(([f, l]) => { const todo = l.todo.filter(t => !hidden.has(t.id)); return { f, l, todo, skip: skips(todo) } }), lists = Object.fromEntries(all.map(({ f, l, todo, skip }) => [f, { ...l, todo: todo.filter(t => !skip.has(t.id)) }]))
  const left = all.flatMap(({ f: folder, todo, skip }) => todo.filter(t => skip.has(t.id) && !live(t.chat)).map(t => ({ folder, t, id: t.id, why: off.has(t.id) ? 'Smart remove found it can go' : 'Waits for one that can go' })))
  const running = new Set(Object.values(todos).flatMap(l => l.todo.flatMap(t => (live(t.chat) ? [t.chat] : []))))
  const plans = startPlans(lists, { now, live, free: Math.max(0, START_MAX - running.size), limited })
  const rows = (k: keyof StartPlan) => Object.entries(plans).flatMap(([folder, p]) => p[k].flatMap(x => { const t = lists[folder].todo.find(y => y.id === x.id); return t ? [{ folder, t, ...x }] : [] }))
  const due = (r: StartRow) => r.t.card?.due ?? Infinity
  // Nothing that follows an item in the tray starts by itself either. A circle of them is in out.
  const queued = (folder: string, t?: TodoItem): boolean => !t || (!(t.when?.parked && !t.notBefore) && queued(folder, lists[folder].todo.find(x => x.id === t.when?.after)))
  return { now: rows('now').sort((a, b) => (due(a) === due(b) ? 0 : due(a) - due(b))), next: rows('next').map(r => (queued(r.folder, r.t) ? { ...r, queued: true } : r)), out: [...left, ...rows('out')] }
}

/** next: the queue in its new order, empty when nothing joins it. adds: how many join. */
export type Go = { folder: string; now: string[]; next: string[]; adds: number }
/** What one press sends, one part per project; an item that stays off takes what waits for it along. */
export function goOf(rows: StartRows, off: ReadonlySet<string>, queue: boolean): Go[] {
  const now = rows.now.filter(r => !off.has(r.t.id)), next = queue ? rows.next.filter(r => !off.has(r.t.id) && !off.has(r.t.when?.after ?? '')) : []
  return [...new Set([...now, ...next].map(r => r.folder))].flatMap(folder => {
    const starts = now.filter(r => r.folder === folder), after = next.filter(r => r.folder === folder), adds = after.filter(r => !r.queued).length
    return starts.length || adds ? [{ folder, now: starts.map(r => r.t.id), next: adds ? after.map(r => r.t.id) : [], adds }] : []
  })
}
const n = (x: number, one: string, many = one + 's') => `${x} ${x === 1 ? one : many}`
/** The button's words. */
export function goWords(go: Go[]): string {
  const a = go.reduce((s, g) => s + g.now.length, 0), b = go.reduce((s, g) => s + g.adds, 0)
  return [a && `Start ${n(a, 'chat')}`, b && `${a ? 'queue' : 'Queue'} ${b}`].filter(Boolean).join(', ') || 'Nothing picked'
}

export type OfferRow = TodoOffer & { folder: string; t: TodoItem }
export function offerRows(todos: Lists, folders: string[], hidden: ReadonlySet<string> = new Set()): OfferRow[] {
  return folders.flatMap(folder => (todos[folder]?.offers?.rows ?? []).flatMap(o => {
    const t = (o.in === 'todo' ? todos[folder].todo : todos[folder].suggested)?.find(x => x.id === o.id)
    return t && !hidden.has(t.id) ? [{ ...o, folder, t }] : []
  })).sort((a, b) => +!!b.sure - +!!a.sure)
}
export const OFFER: Record<TodoOffer['k'], string> = { done: 'Done already', repeat: 'On the list twice', old: 'Out of date', nottask: 'Nothing to do' }
/** What the check found: how many have proof, how many a person should read first. */
export function offerWords(offers: Array<Pick<OfferRow, 'sure'>>): string {
  const a = offers.filter(o => o.sure).length, b = offers.length - a
  return [a && `${n(a, 'item')} can go, with proof below.`, b && `${a ? `${b} more` : n(b, 'item')} may be able to go: read ${b === 1 ? 'it' : 'them'} before you tick ${b === 1 ? 'it' : 'them'}.`].filter(Boolean).join(' ')
}
/** When each project answered last, to tell the next answer from it. */
export const checkedAt = (todos: Lists, folders: string[]) => Object.fromEntries(folders.map(f => [f, todos[f]?.offers?.at ?? 0]))
/** Where the check stands. was: checkedAt from before it was pressed. */
export function checkState(todos: Lists, was: Record<string, number>): { left: number; notes: string[] } {
  const all = Object.entries(was).map(([f, at]) => ({ o: todos[f]?.offers, at })), over = all.filter(({ o, at }) => o && !o.busy && o.at !== at)
  return { left: all.length - over.length, notes: [...new Set(over.flatMap(({ o }) => (o!.note && !/^Nothing to/.test(o!.note) ? [o!.note] : [])))] }
}
/** Projects with something to look at. */
export const checkable = (todos: Lists, folders: string[]) => folders.filter(f => (todos[f]?.todo.length ?? 0) + (todos[f]?.suggested?.length ?? 0) > 0)

/** Projects a sort can order: two or more rows that no chat holds. */
export const sortable = (todos: Lists, folders: string[], live: Live) => folders.filter(f => (todos[f]?.todo ?? []).filter(t => !live(t.chat) && !t.stopped && !t.needsOk && t.why !== 'blocked').length > 1)
/** The projects the sort line speaks for: those of the last press here, else the newest sort and any that runs. */
export const sortedIn = (todos: Lists, folders: string[], pressed?: string[]) => {
  const at = Math.max(...folders.map(f => todos[f]?.sort?.at ?? 0))
  return folders.filter(f => (pressed ? pressed.includes(f) : !!todos[f]?.sort && (todos[f].sort!.busy || todos[f].sort!.at === at)))
}
/** One line for the last sort over all projects. back: the orders before it, for one Undo. */
export function sortedWords(todos: Lists, folders: string[], now: number): { text: string; busy?: true; back: Array<{ folder: string; ids: string[] }> } | undefined {
  const all = folders.flatMap(folder => { const s = todos[folder]?.sort, l = sortLine(s, todos[folder]?.todo ?? [], now); return s && l ? [{ folder, s, l }] : [] })
  const busy = all.filter(x => x.s.busy)
  if (busy.length) return { text: busy.length === 1 ? 'Sorting...' : `Sorting ${busy.length} projects...`, busy: true, back: [] }
  const at = Math.max(0, ...all.map(x => x.s.at)), last = all.filter(x => !x.s.note && x.s.at > at - 2 * 60_000), bad = all.find(x => x.s.note && !/nothing to sort/.test(x.s.note))
  if (bad) return { text: bad.s.note!, back: [] }
  if (!last.length || !at) return undefined
  const back = last.flatMap(x => (x.l.back ? [{ folder: x.folder, ids: x.l.back }] : []))
  return { text: back.length ? last[0].l.text : `${last[0].l.text}, the order was right`, back }
}

export function sortedMoves(todos: Lists, back: Array<{ folder: string; ids: string[] }>) {
  return back.flatMap(({ folder, ids }) => {
    const { todo, sort } = todos[folder]
    const saved = new Set(sort?.from), left = new Set(todo.map(t => t.id))
    const before = ids.filter(id => saved.has(id) && left.has(id))
    return todo.filter(t => saved.has(t.id)).flatMap((t, i) => {
      const from = before.indexOf(t.id)
      return from === i ? [] : [{ folder, t, from: from + 1, to: i + 1, why: sort?.why[t.id] }]
    })
  })
}
