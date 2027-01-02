// The questions before Smart start, one at a time.
import type { TodoItem } from './hub-types'
import type { StartRow } from './plan-smart'
import { asksOf, type AskRow } from './plan-asks'
import { titleOf } from './todo-view'

export type DeckCard = AskRow & { key: string; folder: string; id: string; title: string }
type Open = { key: string; a?: string }

export const deckCards = (rows: StartRow[], asks: Map<string, TodoItem[]>): DeckCard[] => rows.flatMap(r => (asks.get(r.t.id) ?? []).flatMap(t =>
  asksOf(t).map(x => ({ ...x, key: `${r.folder} ${t.id} ${x.q}`, folder: r.folder, id: t.id, title: t.id === r.t.id ? titleOf(t) : `First: ${titleOf(t)}` }))))

/** The first card after `from` with no answer that you have not passed; null when none is left. */
export function nextCard(cards: Open[], from: string | undefined, passed: ReadonlySet<string>): string | null {
  const at = cards.findIndex(c => c.key === from)
  return [...cards.slice(at + 1), ...cards.slice(0, Math.max(at, 0))].find(c => c.a === undefined && !passed.has(c.key))?.key ?? null
}
/** After a card: `was` is where you were before you went to change one (null: the end). */
export function cardAfter(cards: Open[], from: string, passed: ReadonlySet<string>, was: string | null | undefined): string | null {
  const to = was === null ? cards.length : cards.findIndex(c => c.key === was)
  return was !== undefined && to >= 0 && cards.slice(0, to).every(c => c.a !== undefined || passed.has(c.key)) ? was : nextCard(cards, from, passed)
}
/** An Enter still held or doubled from the last answer must not start chats. */
export const startHeld = (repeat: boolean, sinceMs: number) => repeat || sinceMs < 400
export const backCard = (cards: Open[], cur: string | null) => cards[(cur === null ? cards.length : cards.findIndex(c => c.key === cur)) - 1]?.key

export function deckSum(cards: Open[], starts: number) {
  const n = cards.length, done = cards.filter(c => c.a !== undefined).length, chat = starts === 1 ? 'the chat decides' : 'the chats decide'
  if (done === n) return n === 1 ? '1 answered' : `All ${n} answered`
  if (done) return `${done} answered, ${chat} ${n - done}`
  return `T${chat.slice(1)} ${n === 1 ? 'it' : `all ${n}`}`
}

export const keyAnswer = (key: string, x: { options: string[]; best?: string }, onCard: boolean): string | undefined =>
  key === 'Enter' ? (onCard ? x.best : undefined) : /^[1-9]$/.test(key) ? x.options[Number(key) - 1] : undefined
