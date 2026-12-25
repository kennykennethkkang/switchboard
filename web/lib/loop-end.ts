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

/** "5 kept, 1 taken back, 2 wait for you". */
export function endSum(e: Pick<LoopEnd, 'items' | 'you'>): string {
  const kept = e.items.filter(i => i.kept).length, back = e.items.length - kept
  return [kept && `${kept} kept`, back && `${back} taken back`, e.you.length && `${e.you.length} ${e.you.length === 1 ? 'waits' : 'wait'} for you`].filter(Boolean).join(', ') || 'No list of changes. Open the chat to read its last message.'
}
