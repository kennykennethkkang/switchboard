// What a to-do row says about its item, in words for a person who does not read code.
import type { ItemCard, TickedItem, TodoItem } from './hub-types'
import { ago } from './look'
import { titleOf } from './todo-view'
import { dueWords } from '../../extension/src/hub/smart-start'

const KIND: Record<ItemCard['kind'], string> = { fix: 'Fix', feature: 'Feature', check: 'Check', chore: 'Upkeep', release: 'Release', research: 'Research' }
export const kindWord = (c: ItemCard) => KIND[c.kind]
const SIZE: Record<ItemCard['size'], { word: string; tip: string }> = {
  s: { word: 'Small', tip: 'Small: under an hour for a chat' }, m: { word: 'Medium', tip: 'Medium: a few hours for a chat' }, l: { word: 'Large', tip: 'Large: more than a few hours' },
}
export const sizeWord = (c: ItemCard) => SIZE[c.size]

/** The due date as said on the row; tone: late, soon (within 3 days) or none. */
export function dueOf(t: Pick<TodoItem, 'card'>, now: number): { text: string; tone?: 'late' | 'soon' } | undefined {
  const due = t.card?.due
  if (due === undefined) return undefined
  return { text: dueWords(due, now), ...(due < now ? { tone: 'late' as const } : due - now < 3 * 864e5 ? { tone: 'soon' as const } : {}) }
}

const NAME_MAX = 60
/** A chat's name was cut when it was saved: drop the half word it ends on. */
const whole = (name: string) => (name.length < NAME_MAX ? name : name.slice(0, NAME_MAX).replace(/\s+\S*$/, '')).replace(/[\s.,:;]+$/, '')

/** Where it came from and when. */
export function fromWords(t: Pick<TodoItem, 'from' | 'name' | 'at' | 'why'>, now: number): string {
  const a = ago(t.at, now), when = a === 'now' ? 'just now' : `${a} ago`
  if (!t.from) return `You added it ${when}`
  if (t.from === 'organize') return `Found in ${/^backlog/i.test(t.name ?? '') ? 'the backlog' : /^change note/i.test(t.name ?? '') ? 'the notes of a finished chat' : 'the project notes'} ${when}`
  return `${t.why ? 'Left by' : 'Added by'} ${t.name ? `the chat "${whole(t.name)}"` : 'a chat'} ${when}`
}

/** What it is, in a sentence or two. With no card yet: what its text says past the title. */
export function aboutOf(t: Pick<TodoItem, 'card' | 'text' | 'short' | 'body'>): string | undefined {
  if (t.card) return t.card.about
  const text = noteOf(t), title = titleOf(t), rest = text?.startsWith(title) ? text.slice(title.length) : ''
  return (/[.!?]$/.test(title) ? /^\s/ : /^[.:;,]\s/).test(rest) ? rest.replace(/^[.:;,]?\s+/, '') : text
}

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** The text as it was written, when it says more than the row does. */
export function noteOf(t: Pick<TodoItem | TickedItem, 'text' | 'short' | 'body'>): string | undefined {
  const text = t.body ?? t.text
  return plain(text) === plain(titleOf(t)) ? undefined : text
}
