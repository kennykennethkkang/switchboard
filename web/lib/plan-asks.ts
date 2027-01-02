// What the page asks before a chat starts on an item: the questions of its card that only you can answer.
import type { TodoItem, TodoList } from './hub-types'
import type { StartRow, StartRows } from './plan-smart'
import { runIds } from './todo'
import { yours, type Row } from './todo-layout'
import { ANSWER_MAX, asksOf, type AskRow } from '../../extension/src/hub/item-asks'

export { ANSWER_MAX, asksOf, type AskRow }
export const openAsks = (t: TodoItem) => asksOf(t).filter(x => x.a === undefined)
/** A suggestion, your own step and an item at work have none to show. */
export const rowAsks = (r: Row): AskRow[] => (r.status === 'inbox' || r.status === 'running' || yours(r) ? [] : asksOf(r.t))

export const askCount = (n: number) => `${n} ${n === 1 ? 'question' : 'questions'}`
/** The line over Smart start. starts: how many chats begin. */
export const beforeWords = (open: number, starts: number) => !open ? 'All questions answered.'
  : `${askCount(open)} before ${starts === 1 ? 'it starts' : 'they start'}. Skip ${open === 1 ? 'it' : 'them'} and the ${open === 1 || starts === 1 ? 'chat decides' : 'chats decide'}.`
export const laterWords = (open: number) => (open ? `${askCount(open)} for later` : 'Questions for later, all answered')

/** What Smart start asks. now: by row, its items with questions, the steps its chat does first included. next: queued ones with questions. open and later: how many have no answer, now and in the queue. */
export function reviewAsks(rows: StartRows, todos: Record<string, TodoList>, off: ReadonlySet<string>): { now: Map<string, TodoItem[]>; open: number; starts: number; next: StartRow[]; later: number } {
  const go = rows.now.filter(r => !off.has(r.t.id)), count = (ts: TodoItem[]) => ts.reduce((n, t) => n + openAsks(t).length, 0)
  const now = new Map(go.flatMap(r => {
    const list = todos[r.folder]?.todo ?? [], run = runIds(list, [r.t.id]), asks = list.filter(t => run.has(t.id) && asksOf(t).length)
    return asks.length ? [[r.t.id, asks] as const] : []
  }))
  const next = rows.next.filter(r => asksOf(r.t).length)
  return { now, open: count([...now.values()].flat()), starts: go.length, next, later: count(next.map(r => r.t)) }
}
