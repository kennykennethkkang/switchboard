/** The words on an ended loop's card. */
import type { LoopEnd } from './hub-types'

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export function endTitle(e: Pick<LoopEnd, 'kind' | 'reason'>): string {
  const name = e.kind === 'autopilot' ? 'Autopilot' : 'Goal loop'
  if (!e.reason || e.reason === 'stopped') return `${name} finished`
  if (e.reason.endsWith('may not be finished')) return `${name} stopped before its last item was finished`
  if (e.reason === 'stopped by you') return `${name} stopped, as you asked`
  if (e.reason === 'time is up') return `${name} finished, its time is up`
  if (e.reason.startsWith('gate passed')) return `${name} finished, its check passed`
  if (e.reason === 'cost cap reached' || e.reason.startsWith('budget reached')) return `${name} stopped at its limit`
  return `${name} ended: ${e.reason}`
}

/** "6 rounds", "3 h", "$4.10", "about 35% of a 5 hour limit"; only what is known. */
export function endFacts(e: Pick<LoopEnd, 'rounds' | 'startedAt' | 'endedAt' | 'usage' | 'limitPct'>): string[] {
  const min = Math.max(1, Math.round((e.endedAt - e.startedAt) / 60_000))
  const cost = /\$\d+(\.\d+)?/.exec(e.usage ?? '')?.[0]
  return [...(e.rounds ? [plural(e.rounds, 'round')] : []), min < 60 ? `${min} min` : `${+(min / 60).toFixed(1)} h`, ...(cost ? [cost] : []),
    ...(e.limitPct === undefined ? [] : [`${e.limitPct < 1 ? 'under 1%' : `about ${Math.round(e.limitPct)}%`} of a 5 hour limit`])]
}

export const NO_LIST = 'No list of changes. Open the chat to read its last message.'

/** done: "5 kept, 1 taken back". you: "2 wait for you". */
export function endCounts(e: Pick<LoopEnd, 'items' | 'you'>): { done: string; you: string } {
  const kept = e.items.filter(i => i.kept).length, back = e.items.length - kept
  return { done: [kept && `${kept} kept`, back && `${back} taken back`].filter(Boolean).join(', '), you: e.you.length ? `${e.you.length} ${e.you.length === 1 ? 'waits' : 'wait'} for you` : '' }
}
