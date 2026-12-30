/** What the chat page shows of a loop: the run that goes, else the last one that ended. */
import type { ChatProfile, ChatRow, HubState, LoopEnd, LoopItem, LoopNow } from './hub-types'
import { loopRunning } from './indefinite'

/** late: it runs for a while and has not said what it works on. */
export type Report = { run?: LoopNow; left?: string; late?: boolean; end?: LoopEnd }

const LATE_MS = 15 * 60_000

export function reportOf(hub: Pick<HubState, 'runs' | 'loopEnds'>, chat: ChatRow, profile: ChatProfile | undefined, now: number): Report | undefined {
  const on = loopRunning(chat, profile, now)
  if (on?.kind === 'autopilot') return { run: hub.runs?.[chat.sessionId], left: on.detail, late: now - (profile?.indefinite ?? now) > LATE_MS }
  if (on?.kind === 'goal') return undefined
  const end = hub.loopEnds?.find(e => e.sessionId === chat.sessionId && (e.items.length > 0 || e.you.length > 0 || e.checks))
  return end && { end }
}

/** The message a change request sends to the chat. */
export const changeText = (i: Pick<LoopItem, 'text' | 'see'>, what: string) => `About this change from your last run: "${i.text}"${i.see ? ` (${i.see})` : ''}. ${what.trim()}`
