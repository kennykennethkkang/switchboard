import type { ChatProfile, ChatRow, IndefiniteBudget } from './hub-types'
import { formatDuration } from './duration'
import { CHECK_BACK_MAX } from '../../extension/src/hub/checkback'
import { everyText, loopOf } from './loop'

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

/** Over an idle chat whose loop is on: resting between rounds, or quiet too long to be that. */
export const restingLine = (run: LoopRun, quietMs: number): string => run.kind === 'timer' ? `Waits for its timer, ${run.detail}`
  : quietMs < 10 * 60_000 ? `Between rounds. ${run.name} goes on by itself` : `${run.name} is on, but nothing has happened for ${formatDuration(quietMs, 'ago')}. Send it a message to go on`

/** A loop a chat runs on its own: its plain name and how far it is. stopping: Autopilot is on its last round. */
export type LoopRun = { kind: 'goal' | 'autopilot' | 'timer'; name: string; detail: string; stopping?: true }

/** undefined when the chat waits for each message, or its process is gone. */
export function loopRunning(chat: Partial<Pick<ChatRow, 'budget' | 'checkBack' | 'live'>>, profile: ChatProfile | undefined, now: number): LoopRun | undefined {
  if (chat.live === false) return undefined
  // The row's budget and checkBack are copies of the profile, up to 15 s old.
  const { budget, checkBack } = profile ?? chat
  const kind = loopOf({ indefinite: profile?.indefinite, checkBack, budget })
  if (kind === 'autopilot') {
    if (budget?.stopAt) return { kind, name: 'Autopilot', detail: 'finishing its item, then it stops', stopping: true }
    return { kind, name: 'Autopilot', detail: autopilotLeft(profile?.indefinite, budget, now).replace(/^[A-Z]/, c => c.toLowerCase()) }
  }
  if (kind === 'goal') {
    const ran = formatDuration(now - profile!.indefinite!, 'ago')
    return { kind, name: 'Goal loop', detail: ran === 'now' ? 'just started' : `on for ${ran}` }
  }
  return kind === 'timer' && checkBack!.count < CHECK_BACK_MAX ? { kind, name: 'Timer', detail: everyText(checkBack!.everyMin) } : undefined
}
