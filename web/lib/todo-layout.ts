// Pure parts of the to-do panel; statusOf in todo-view.ts says where an item stands.
import type { TickedItem, TodoItem, TodoList, TodoProof } from './hub-types'
import { inside, isYours, ordered } from './todo'
import { recentDone, statusOf, titleOf, waitOf, type Status, type Wait } from './todo-view'

export const DAY = 86_400_000

/** depth: how many items it is a prerequisite for; suggestions and top-level items are 0. */
export type Row = { t: TodoItem; status: Status; wait?: Wait; depth: number }

/** One project's rows: open items in list order (prerequisites above), suggestions that are not snoozed, done from the last week. */
export function rowsOf(list: TodoList, live: (chat?: string) => boolean, now: number, snoozedId: (id: string) => boolean, days = 7) {
  const open: Row[] = ordered(list.todo).map(({ t, depth }) => ({ t, depth, status: statusOf(t, live, now, list), wait: waitOf(t, live, now, list) }))
  const inbox: Row[] = (list.suggested ?? []).filter(t => !snoozedId(t.id)).map(t => ({ t, depth: 0, status: 'inbox' as const }))
  const done: TickedItem[] = recentDone(list, now, days)
  return { open, inbox, done }
}
export type Rows = ReturnType<typeof rowsOf>

/** A step only the user can do; one a chat works on is not. */
export const yours = (r: Row) => isYours(r.t) && r.status !== 'running' && r.status !== 'inbox'
/** Rows that wait for the user: they are under Needs you, not on a project's line. */
export const decides = (r: Row) => yours(r) || r.wait?.why === 'ok'
/** A: Needs you (your steps by their last day, approvals, then suggestions), Running, Queue, Stopped, Waiting. */
export function splitA({ open, inbox }: Rows) {
  const w = (r: Row, why: Wait['why']) => r.status === 'waiting' && r.wait?.why === why, rest = open.filter(r => !yours(r))
  const due = (r: Row) => r.t.card?.due ?? Infinity
  return {
    decide: [...open.filter(yours).sort((a, b) => (due(a) === due(b) ? 0 : due(a) - due(b))), ...rest.filter(r => w(r, 'ok')), ...inbox],
    running: rest.filter(r => r.status === 'running'),
    queue: rest.filter(r => r.status === 'ready'),
    stopped: rest.filter(r => w(r, 'stopped')),
    waiting: rest.filter(r => r.status === 'waiting' && !w(r, 'ok') && !w(r, 'stopped')),
  }
}

/** Collapsed sections, as stored; anything unreadable opens them all. */
export const closedOf = (raw: string | null): string[] => {
  try { const v = JSON.parse(raw ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [] } catch { return [] }
}
export const toggled = (list: string[], k: string) => (list.includes(k) ? list.filter(x => x !== k) : [...list, k])

/** What a waiting row says: the label, and a sentence for the detail. day formats a date. */
export function waitText(w: Wait, day: (at: number) => string): { label: string; detail?: string } {
  switch (w.why) {
    case 'ok': return { label: 'Needs your OK', detail: 'A chat asked for your go-ahead before this runs.' }
    case 'date': return { label: `Starts ${day(w.until ?? 0)}`, detail: 'Auto-run leaves it until then. Start anyway runs it now.' }
    case 'stopped': return { label: 'Stopped', detail: 'Its chat ended before it finished.' }
    case 'you': return { label: 'Your step', detail: 'Only you can do this one.' }
    case 'parked': return { label: 'Not in the queue', detail: 'Auto-run leaves it. Start anyway runs it now.' }
    case 'blocked': return { label: 'Blocked', detail: 'A chat marked this as blocked.' }
    case 'after': return { label: 'Waiting', detail: w.on ? `Runs after "${titleOf(w.on)}" is done.` : 'Runs after another item is done.' }
  }
}

type Checked = Pick<TodoItem, 'opts' | 'proof'>
/** The checks, each with what a chat showed for it; state is unset while no chat showed anything. */
export function checksOf(t: Checked): Array<{ check: string } & Partial<TodoProof>> {
  return (t.opts?.doneWhen?.split('\n') ?? []).map(check => t.proof?.find(p => p.check === check) ?? { check, ...(t.proof?.length ? { state: 'unknown', how: '' } : {}) })
}
const tally = (t: Checked) => { const all = checksOf(t), met = all.filter(c => c.state === 'met').length, n = `${all.length} ${all.length === 1 ? 'check' : 'checks'}`; return { all: met === all.length, words: met === all.length ? n : `${met} of ${n}` } }
/** A done item's proof in short. */
export const metText = (t: Checked) => (t.opts?.doneWhen && t.proof?.length ? `${tally(t).words} met` : undefined)
/** How far a stopped item came. */
export const unproven = (t: Checked) => { const c = tally(t); return c.all ? undefined : `${c.words} proven` }

/** Snooze lengths. Kept on this device until the store has a field for it. */
export const snoozeTo = (now: number, kind: 'tomorrow' | 'week') => now + (kind === 'week' ? 7 : 1) * DAY
export const snoozed = (m: Record<string, number>, id: string, now: number) => (m[id] ?? 0) > now
export const liveSnoozes = (m: Record<string, number>, now: number) => Object.fromEntries(Object.entries(m).filter(([, at]) => at > now))

/** Folders that are not (under) a known project go to Other folders. No known list: none do. */
export const splitKnown = (folders: string[], known?: string[]) => {
  const main = known ? folders.filter(f => known.some(k => inside(k, f))) : folders
  return { main, other: folders.filter(f => !main.includes(f)) }
}
