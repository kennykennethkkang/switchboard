/** What only the owner can settle about an item, with what he said. Pure, no node: imports: the page reads it too. */
import type { ItemAsk, TodoItem } from './types'

export const ASK_MAX = 120, ANSWER_MAX = 200
/** a: his answer; none: the chat decides. best is missing on one that another computer asked. */
export type AskRow = Omit<ItemAsk, 'best'> & { best?: string; a?: string }

/** Each computer words its own questions, so an answer to one this card lacks stands in for the open ones here. */
export function asksOf(t: Pick<TodoItem, 'card' | 'answers'>): AskRow[] {
  const said = t.answers ?? [], asks = t.card?.asks ?? []
  const rows = asks.map((x): AskRow => { const a = said.find(s => s.q === x.q)?.a; return { ...x, ...(a ? { a } : {}) } })
  const other = said.filter(s => !asks.some(x => x.q === s.q)).map(({ q, a }): AskRow => ({ q, options: [a], a }))
  return other.length ? [...rows.filter(r => r.a), ...other] : rows
}

/** As the chat's first message has it. */
export const askLine = (x: AskRow) => (x.a ? `Decided: ${x.q} ${x.a}` : `You decide: ${x.q} (suggested: ${x.best})`)
