// Pure parts of the Home queue: order, what is picked after an answer, keys.
export type Kind = 'question' | 'stuck' | 'fail' | 'approve' | 'loop' | 'signin' | 'offer' | 'learn'
export type Answer = 'sent' | 'failed' | 'late'
export type QueueItem = { key: string; kind: Kind; id: string; sessionId?: string; at?: number; sent?: boolean; answer?: Answer }

const RANK: Record<Kind, number> = { question: 0, stuck: 1, fail: 1, approve: 2, loop: 3, signin: 3, offer: 4, learn: 5 }
/** Most urgent first; within a rank the longest wait first, unknown waits last. Already answered ones go to the end. */
export const orderQueue = <T extends QueueItem>(items: T[]): T[] =>
  [...items].sort((a, b) => Number(!!a.sent) - Number(!!b.sent) || RANK[a.kind] - RANK[b.kind] || (a.at ?? Infinity) - (b.at ?? Infinity))

/** The picked key while it lasts, else whatever now sits at its old place. */
export const pickKey = (keys: string[], picked: string | undefined, at: number): string | undefined =>
  picked && keys.includes(picked) ? picked : keys[Math.min(Math.max(at, 0), keys.length - 1)]

export type KeyDo = { step: 1 | -1 } | { pick: number } | { open: true }
/** count: items in the queue. A number only picks: nothing is answered until Enter on the focused button. */
export function keyAction(key: string, count: number): KeyDo | undefined {
  if (!count) return
  // one item: leave the arrows to page scroll
  if (count > 1 && (key === 'j' || key === 'ArrowDown')) return { step: 1 }
  if (count > 1 && (key === 'k' || key === 'ArrowUp')) return { step: -1 }
  if (/^[1-9]$/.test(key)) return { pick: Number(key) - 1 }
  if (key === 'Enter') return { open: true }
}

/** A new ask from the same chat is a new item, so nothing focused on the last one carries over. */
export const questionKey = (n: { sessionId: string; question?: string; at?: number; ask?: { id: string } }) => `q:${n.sessionId}:${n.ask?.id ?? n.question}`

/** The question's answer slot: a plain question asked twice in the same words is two. */
export const sentKey = (n: Parameters<typeof questionKey>[0]) => (n.ask ? questionKey(n) : `${questionKey(n)}@${n.at}`)

export const LATE = 30_000
/** An answer given here at `at`, while the hub still shows its question. fail: why the hub refused it. */
export type Sent = { at: number; sessionId: string; fail?: string }
export const answerState = (s: Sent | undefined, now: number): Answer | undefined => (!s ? undefined : s.fail !== undefined ? 'failed' : now - s.at >= LATE ? 'late' : 'sent')

type Problem = { text: string; at: number; for?: { type: string; sessionId?: string } } | null | undefined
export function markFailed<T extends Record<string, Sent>>(all: T, problem: Problem): Record<string, Sent> {
  const by = problem?.for
  if (!by || (by.type !== 'hub-answer' && by.type !== 'hub-send')) return all
  const hit = Object.entries(all).filter(([, s]) => s.sessionId === by.sessionId && s.at <= problem.at)
  return hit.length ? { ...all, ...Object.fromEntries(hit.map(([k, s]) => [k, { ...s, fail: problem.text.replace(/^\S+ failed: /, '') }])) } : all
}

/** A card that swapped in takes no answer at first: a key or tap may be meant for the one before. until: for taps; keys: for keys; all: j and k wait too, not only Enter. */
export type Guard = { until: number; keys: number; all: boolean }
export const FREE: Guard = { until: 0, keys: 0, all: false }
/** own: your own answer brought the card. */
export const guardFor = (own: boolean, now: number): Guard => { const until = now + (own ? 500 : 1000); return { until, keys: until, all: !own } }
/** byKey: Enter or Space on a focused button. */
export const heldClick = (g: Guard, now: number, byKey: boolean) => now < (byKey ? g.keys : g.until)
/** inCard: typed in the card's own reply box. */
export function guardKey(guard: Guard, key: string, now: number, inCard = false): { held: boolean; guard: Guard } {
  if (now >= guard.keys || /^[1-9]$/.test(key)) return { held: false, guard }
  if (!guard.all) return { held: key === 'Enter', guard }
  // Someone typing on has not looked yet.
  return { held: true, guard: inCard || key.length > 1 || /[ jk]/.test(key) ? guard : { ...guard, keys: now + 1000 } }
}
