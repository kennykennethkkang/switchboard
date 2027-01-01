// The Ideas board's words and order: what a card says, which idea to build first, what the check found.
import type { HubState, Idea, TodoList } from './hub-types'
import { IDEA_MAX, ideaText } from '../../extension/src/hub/ideas'

export { ideaText }
/** What goes to the Plan, where a to-do takes as much as a note: a long note gives way to the title and the link. */
export function planText(i: Idea): string {
  const all = ideaText(i), over = all.length - IDEA_MAX.note
  return over > 0 ? ideaText({ ...i, note: i.note?.slice(0, -over) }) : all
}

const LONG = 60
/** An idea a chat wrote, or a long one, shows its card's title; a short one typed by hand stays as typed. */
export const ideaTitle = (i: Idea) => (i.card && (i.from || i.title.length > LONG) ? i.card.title : i.title)
/** What was written, when the card shows other words. */
export function ideaNote(i: Idea): string | undefined {
  const said = [ideaTitle(i) === i.title ? '' : i.title, i.note ?? ''].filter(Boolean).join('\n')
  return said || undefined
}

const SIZE = { s: 0, m: 1, l: 2 }
/** Worth the most first, then the smallest, then the newest. One with no card yet counts as middling. */
export const bestFirst = (a: Idea, b: Idea) => (b.card?.worth ?? 2) - (a.card?.worth ?? 2) || SIZE[a.card?.size ?? 'm'] - SIZE[b.card?.size ?? 'm'] || b.updatedAt - a.updatedAt
export const newestFirst = (a: Idea, b: Idea) => b.updatedAt - a.updatedAt

export type IdeaOffer = NonNullable<HubState['ideaOffers']>['rows'][number] & { idea: Idea }
/** What the check found and the board still holds, the proven ones first. */
export function ideaOffers(ideas: Idea[], offers: HubState['ideaOffers']): IdeaOffer[] {
  return (offers?.rows ?? []).flatMap(o => { const idea = ideas.find(i => i.id === o.id && i.status !== 'done'); return idea ? [{ ...o, idea }] : [] }).sort((a, b) => +!!b.sure - +!!a.sure)
}
/** Its item, while that is still on its project's list. */
export const onPlan = (i: Idea, todos?: Record<string, Pick<TodoList, 'todo'>>) => todos?.[i.project ?? '']?.todo.find(t => (t.body ?? t.text) === planText(i))
