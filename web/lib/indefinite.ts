import type { ChatProfile, IndefiniteBudget } from './hub-types'
import { formatDuration } from './duration'

/** Whether Run indefinitely is on for a chat, from its saved profile. */
export const indefiniteOn = (p?: ChatProfile): boolean => !!p?.indefinite

const H = 3_600_000

/** Autopilot's status line: time left on its run, or that it has no end. onAt: when it went on. */
export function autopilotLeft(onAt: number | undefined, b: IndefiniteBudget | undefined, now: number): string {
  if (!b?.maxHours || !onAt) return 'Runs until you stop it'
  const ms = Math.max(0, onAt + b.maxHours * H - now)
  if (!ms) return 'Time is up, wrapping up'
  return ms < H ? `${Math.max(1, Math.round(ms / 60_000))} min left` : `${+(ms / H).toFixed(1)} h left`
}

/** The line under the switch: what it does when off, how long it has run when on. */
export function indefiniteHint(p: ChatProfile | undefined, now: number, budget: IndefiniteBudget | undefined = p?.budget): string {
  if (!p?.indefinite) return 'The chat asks its questions once, then keeps auditing and fixing until nothing is left'
  const ran = formatDuration(now - p.indefinite, 'indefinite')
  const open = !budget?.maxHours && !budget?.maxCostUsd && !budget?.gate
  return `On since ${ran}. Turns itself off when the chat ends with "Run indefinitely: done"${open ? '. No limit set' : ''}`
}
