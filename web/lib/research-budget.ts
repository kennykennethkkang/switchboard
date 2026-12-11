import type { HubState } from './hub-types'

// New research leads its message with "Time budget: 15 min (finish by 14:30)."
const BUDGET = /Time budget:\s*(\d+)\s*min\s*\(finish by (\d{1,2}):(\d{2})\)/i

export type Budget = { minutes: number; by: number }

/** The time budget a research chat was asked for, and when it should finish; undefined for a chat started without one. */
export function budgetOf(hub: Pick<HubState, 'progress'>, sessionId: string, now = Date.now()): Budget | undefined {
  for (const a of hub.progress.find(p => p.sessionId === sessionId)?.asked ?? []) {
    const m = a.match(BUDGET)
    if (!m) continue
    const d = new Date(now)
    d.setHours(Number(m[2]), Number(m[3]), 0, 0)
    // a finish time that already looks past by hours is tomorrow's
    return { minutes: Number(m[1]), by: d.getTime() < now - 12 * 3600e3 ? d.getTime() + 86400e3 : d.getTime() }
  }
}

export const minutesLeft = (b: Budget, now = Date.now()) => Math.max(0, Math.ceil((b.by - now) / 60e3))
