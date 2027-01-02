/** What he put off in Needs you. One rule for the list, the counts and the hub; web/ reads it too, so no node imports. */
import type { Ask, HubState, Later, News } from './types'

type Seen = Pick<HubState, 'progress' | 'stuck' | 'repo' | 'loopEnds' | 'researchOffers' | 'learnReady' | 'news' | 'aws' | 'signIns' | 'later'>

/** A sign-in that ran out and is not back yet. */
export function isOut(n: News, hub: Pick<HubState, 'aws' | 'signIns'>): boolean {
  const { app, id } = n.login ?? {}
  const login = hub.signIns?.apps?.find(a => a.id === app)?.logins.find(l => l.id === id)
  const state = n.aws ? hub.aws?.find(a => a.name === n.aws)?.status : login?.status ?? login?.agent?.status
  return n.kind === 'signin' && !!state && state !== 'signed-in'
}

/** What one prompt asks, in a few letters: the words on top are the same for every command. */
function askMark(a: Ask): string {
  let h = 5381
  for (const c of [a.tool, a.preview, ...(a.questions ?? []).map(q => q.question)].join('\n')) h = (h * 33 ^ c.codePointAt(0)!) >>> 0
  return h.toString(36)
}

/** What each Needs you row stands for now, by its notice id. */
export function needKeys(hub: Seen): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const add = (id: string, key: string) => { out.set(id, [...(out.get(id) ?? []), key]) }
  for (const p of hub.progress) {
    // Each event he is told moves its news row, so the same question asked again is a new one. Ask ids change when a window reloads.
    const id = `chat:${p.sessionId}`, told = hub.news?.find(n => n.id === id)?.at ?? ''
    if (p.state === 'done') add(id, `done@${told}`)
    else if (p.state === 'needs-you') add(id, `ask:${p.question || p.ask?.questions?.[0]?.question || ''}:${(p.asks ?? []).map(askMark).join()}@${told}`)
  }
  for (const s of hub.stuck ?? []) add(`chat:${s.sessionId}`, `stuck:${s.id}`)
  if (hub.repo?.ci?.conclusion === 'failure') add(`chat:${hub.repo.sessionId}`, `fail:${hub.repo.ci.url}`)
  for (const e of hub.loopEnds ?? []) if (!e.seen && e.you.length) add(`chat:${e.sessionId}`, `loop:${e.id}`)
  for (const o of hub.researchOffers ?? []) add(`chat:${o.sessionId}`, `offer:${o.at}`)
  for (const l of hub.learnReady ?? []) add(`learn:${l.id}`, 'learn')
  for (const n of hub.news ?? []) if (isOut(n, hub)) add(n.id, `out@${n.at}`)
  return out
}

/** Nothing new came under the row since. A chat's repo can load later, with checks that had failed by then. */
export const sameRow = (hub: Seen, l: Later, keys = needKeys(hub)) =>
  keys.get(l.id)?.every(k => l.of.includes(k) || (k.startsWith('fail:') && hub.repo!.ci!.at <= l.at)) ?? false

/** The rows put off now: their time is still to come and nothing new came under them. */
export function offIds(hub: Seen, now = Date.now()): Set<string> {
  const on = (hub.later ?? []).filter(l => l.until > now)
  if (!on.length) return new Set()
  const keys = needKeys(hub)
  return new Set(on.filter(l => sameRow(hub, l, keys)).map(l => l.id))
}

/** hub without what he put off. Every list and count of what needs him starts here. */
export function withoutLater<T extends Seen>(hub: T, now = Date.now()): T {
  const off = offIds(hub, now)
  if (!off.size) return hub
  const on = (x: { sessionId: string }) => !off.has(`chat:${x.sessionId}`)
  return {
    ...hub, progress: hub.progress.filter(on), stuck: hub.stuck?.filter(on), researchOffers: hub.researchOffers?.filter(on),
    loopEnds: hub.loopEnds?.filter(e => !e.you.length || on(e)), learnReady: hub.learnReady?.filter(l => !off.has(`learn:${l.id}`)),
    news: hub.news?.filter(n => !off.has(n.id)), ...(hub.repo && !on(hub.repo) ? { repo: { ...hub.repo, ci: undefined } } : {}),
  }
}

const some = (n: number, word: string) => `Waits for ${n} ${word}${n === 1 ? '' : 's'}`
export function waitsFor(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000)), h = Math.floor(min / 60)
  return h < 1 ? some(min, 'minute') : h < 24 ? some(h, 'hour') : some(Math.floor(h / 24), 'day')
}
