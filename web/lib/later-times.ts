const HOUR = 3_600_000

/** When a put off row can come back, in the clock of the page he reads. */
export function laterTimes(now: number): { word: string; until: number; time: string }[] {
  const at = (h: number, days = 0) => { const d = new Date(now); d.setDate(d.getDate() + days); return d.setHours(h, 0, 0, 0) }
  const late = now > at(19), early = now < at(5)
  return ((early ? [['In 1 hour', now + HOUR], ['This morning', at(8)], ['This evening', at(20)]] : [['In 1 hour', now + HOUR], late ? ['Tomorrow evening', at(20, 1)] : ['Tonight', at(20)], ['Tomorrow morning', at(8, 1)]]) as [string, number][])
    .map(([word, until]) => ({ word, until, time: new Date(until).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) }))
}
