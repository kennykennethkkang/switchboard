/** Pause near the limit, as saved. No node imports: the settings page reads it too. */
export type PauseAt = { pauseAt?: number | null; pauseAtFiveHour?: number }

/** The % that pauses a usage window: pauseAtFiveHour (95) for a 5-hour one, pauseAt (99) for the rest, null with the pause off. A lower pauseAt from when one % held both still does. */
export function pausePct(kind: string | undefined, { pauseAt = 99, pauseAtFiveHour }: PauseAt): number | null {
  return pauseAt === null || !kind?.endsWith('five_hour') ? pauseAt : pauseAtFiveHour ?? Math.min(95, pauseAt)
}
