/** Smart start: which items of a list a chat can start now, which come after them, and which stay out. Pure, no node: imports, no model call: the page shows it before anything starts. */
import { todoTitle } from './todo-title'
import type { TodoItem, TodoList } from './types'

export type StartPick = { id: string; why: string }
export type StartOut = StartPick & { k: 'you' | 'elsewhere' | 'ok' | 'date' | 'after' | 'blocked' | 'stopped' }
export type StartPlan = { now: StartPick[]; next: StartPick[]; out: StartOut[] }
/** free: chats that may still start now. limited: a usage limit is used up, so nothing starts now. */
export type StartCtx = { now: number; live: (chat?: string) => boolean; free: number; limited?: boolean }

const DAY = 864e5
const title = (t: TodoItem) => t.card?.title ?? todoTitle(t.text, t.short)
const daysTo = (at: number, now: number) => Math.round((new Date(at).setHours(12, 0, 0, 0) - new Date(now).setHours(12, 0, 0, 0)) / DAY)
const day = (at: number) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

export function dueWords(due: number, now: number): string {
  const n = daysTo(due, now)
  return n < 0 ? `${-n} ${n === -1 ? 'day' : 'days'} late` : n === 0 ? 'Due today' : n === 1 ? 'Due tomorrow' : n < 7 ? `Due ${new Date(due).toLocaleDateString('en-US', { weekday: 'long' })}` : `Due ${day(due)}`
}

const soon = (t: TodoItem, now: number) => t.card?.due !== undefined && daysTo(t.card.due, now) <= 7
const release = (t: TodoItem) => t.card?.kind === 'release'
const parts = (t: TodoItem) => (t.card?.area ?? []).map(a => a.trim().toLowerCase())

/** Why a chat cannot take it now, looking at the item alone. */
function ownOut(t: TodoItem, now: number): Omit<StartOut, 'id'> | undefined {
  if (t.why === 'blocked') return { k: 'blocked', why: 'Something outside holds it up' }
  if (t.why === 'you' || t.card?.who === 'you') return { k: 'you', why: t.card?.step ?? 'Only you can do this' }
  if (t.needsOk) return { k: 'ok', why: 'Needs your OK' }
  if (t.card?.who === 'elsewhere') return { k: 'elsewhere', why: 'Needs another computer' }
  if (t.chat || t.stopped) return { k: 'stopped', why: 'Its chat ended before it finished' }
  return t.notBefore && t.notBefore > now ? { k: 'date', why: `Starts ${day(t.notBefore)}` } : undefined
}

/** What runs before t in the same chat. One that t waits for as well runs on its own first. */
const presOf = (all: TodoItem[], t: TodoItem) => all.filter(x => x.before === t.id && t.when?.after !== x.id)
/** Everything one chat gets for t, in order. Not for a circle: startPlan puts those in out. */
const runOf = (all: TodoItem[], t: TodoItem): TodoItem[] => [...presOf(all, t).flatMap(p => runOf(all, p)), t]
/** Something in t's run waits for an open item that the run does not do before it. */
const early = (all: TodoItem[], t: TodoItem) => runOf(all, t).some((x, i, run) => all.some(a => a.id === x.when?.after && !run.slice(0, i).includes(a)))

export function startPlan(list: TodoList, ctx: StartCtx): StartPlan {
  const { now } = ctx, busy = list.todo.filter(t => ctx.live(t.chat)), open = list.todo.filter(t => !busy.includes(t))
  const by = new Map(list.todo.map(t => [t.id, t])), out = new Map<string, StartOut>()
  const pres = (t: TodoItem) => presOf(list.todo, t)
  const needs = (t: TodoItem) => [...pres(t), ...(t.when?.after && by.has(t.when.after) ? [by.get(t.when.after)!] : [])]
  for (const t of open) { const o = ownOut(t, now); if (o) out.set(t.id, { id: t.id, ...o }) }
  // Behind one that stays out or is at work, one after the other; then those that wait in a circle.
  const waits = (stuck: (n: TodoItem) => boolean) => {
    const more = open.filter(t => !out.has(t.id)).flatMap(t => { const n = needs(t).find(stuck); return n ? [{ t, n }] : [] })
    for (const { t, n } of more) out.set(t.id, { id: t.id, k: 'after', why: `After ${title(n)}` })
    return more.length > 0
  }
  while (waits(n => out.has(n.id) || busy.includes(n))) { /* the next link */ }
  let circle = new Set(open.filter(t => !out.has(t.id)).map(t => t.id))
  for (let n = -1; n !== circle.size;) { n = circle.size; circle = new Set([...circle].filter(id => needs(by.get(id)!).some(x => circle.has(x.id)))) }
  waits(n => circle.has(n.id))

  const free = open.filter(t => !out.has(t.id)), works = free.some(t => !release(t))
  const rank = (t: TodoItem) => (soon(t, now) ? 0 : release(t) && works ? 2 : 1)
  const tops = free.filter(t => !(t.when?.after && by.has(t.when.after)) && !free.some(x => x.id === t.before && x.when?.after !== t.id))
    .map((t, i) => ({ t, i })).sort((a, b) => rank(a.t) - rank(b.t) || (rank(a.t) ? 0 : a.t.card!.due! - b.t.card!.due!) || a.i - b.i).map(x => x.t)
  const why = (t: TodoItem) => soon(t, now) ? dueWords(t.card!.due!, now) : release(t) && works ? 'Ships the others, so it comes last'
    : t.card?.worth === 3 ? t.card.kind === 'fix' ? 'Broken for users' : 'Matters most' : t.card?.size === 's' && t.card.worth === 2 ? 'Quick win' : 'Next in your order'
  const chain = (t: TodoItem) => runOf(list.todo, t)

  const plan: StartPlan = { now: [], next: [], out: open.flatMap(t => out.get(t.id) ?? []) }
  let slots = ctx.limited ? 0 : Math.min(ctx.free, (list.pilot?.max ?? 1) - new Set(busy.map(t => t.chat)).size)
  const taken = busy.flatMap(t => parts(t).map(p => [p, title(t)] as const))
  const beside = () => busy.length + plan.now.length > 0
  const placed = new Set<string>()
  /** Puts t in the queue, behind all it needs. */
  const queue = (t: TodoItem, say?: string) => {
    if (placed.has(t.id)) return
    placed.add(t.id)
    const after = by.get(t.when?.after ?? '')
    if (after) queue(after)
    pres(t).forEach(p => queue(p, `Needed for ${title(t)}`))
    plan.next.push({ id: t.id, why: say ?? (after ? `After ${title(after)}` : why(t)) })
  }
  for (const t of [...tops.filter(x => !early(list.todo, x)), ...tops.filter(x => early(list.todo, x))]) {
    const run = chain(t), clash = run.flatMap(parts).map(p => taken.find(([x]) => x === p)).find(Boolean)
    if (slots > 0 && !clash && !early(list.todo, t) && !(release(t) && beside())) {
      plan.now.push({ id: t.id, why: why(t) })
      run.forEach(x => placed.add(x.id))
      plan.next = plan.next.filter(p => !run.some(x => x.id === p.id))
      taken.push(...run.flatMap(x => parts(x).map(p => [p, title(t)] as const)))
      // Nothing goes beside a release.
      slots = release(t) ? 0 : slots - 1
    } else queue(t, clash && slots > 0 ? `Works on the same part as ${clash[1]}` : why(t))
    // What this one lets start comes right behind it.
    for (let n = -1; n !== placed.size;) { n = placed.size; for (const x of free) if (x.when?.after && placed.has(x.when.after)) queue(x) }
  }
  free.forEach(t => queue(t))
  return plan
}

/** To-do chats that Smart start lets run at once, over all projects. */
export const START_MAX = 3
/** What of a press may still start on the list as it is now: a page can be old, or two of them pressed at once. */
export function startAsked(lists: Record<string, TodoList>, folder: string, asked: { now: string[]; next: string[] }, now: number, live: StartCtx['live']): { now: string[]; next: string[] } {
  const list = lists[folder] ?? { todo: [] }, stays = new Set(startPlan(list, { now, live, free: START_MAX }).out.map(o => o.id))
  const ok = (ids: string[]) => ids.filter(id => !stays.has(id) && list.todo.some(t => t.id === id && !live(t.chat)))
  const soonest = ok(asked.now), first = soonest.filter(id => !early(list.todo, list.todo.find(t => t.id === id)!)), running = new Set(Object.values(lists).flatMap(l => l.todo.flatMap(t => (live(t.chat) ? [t.chat] : [])))).size
  const go = first.slice(0, Math.max(0, START_MAX - running))
  // One that has to wait takes along what runs before it.
  const wait = [...soonest.filter(id => !go.includes(id)), ...ok(asked.next).filter(id => !soonest.includes(id))].flatMap(id => runOf(list.todo, list.todo.find(t => t.id === id)!).map(t => t.id))
  return { now: go, next: [...new Set(wait)] }
}

/** One plan per project, together never above free: the first of each project before any second, the most pressing first. */
export function startPlans(lists: Record<string, TodoList>, ctx: StartCtx): Record<string, StartPlan> {
  const plans = Object.fromEntries(Object.entries(lists).map(([f, l]) => [f, startPlan(l, ctx)]))
  const card = (f: string, id: string) => lists[f].todo.find(t => t.id === id)?.card
  const all = Object.entries(plans).flatMap(([f, p]) => p.now.map((x, n) => ({ f, x, n, due: card(f, x.id)?.due ?? Infinity, worth: card(f, x.id)?.worth ?? 2 })))
  const late = all.sort((a, b) => a.n - b.n || (a.due === b.due ? 0 : a.due - b.due) || b.worth - a.worth).slice(Math.max(0, ctx.free))
  for (const { f, x } of late.sort((a, b) => b.n - a.n)) {
    plans[f].now = plans[f].now.filter(y => y !== x)
    const t = lists[f].todo.find(y => y.id === x.id)!, before = runOf(lists[f].todo, t).slice(0, -1)
    plans[f].next.unshift(...before.map(p => ({ id: p.id, why: `Needed for ${title(t)}` })), { id: x.id, why: 'Starts when another chat is done' })
  }
  return plans
}
