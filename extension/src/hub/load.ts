/** Load guard: heavy jobs (Learn runs, Live test runs) wait while the Mac is overloaded, with a one-line notice on the hub. */
import * as os from 'os'
import { hub } from './hub-service'

// shortcut: 1-minute load over 2x cores counts as overloaded; Windows reports 0, so it never holds there.
// SWITCHBOARD_LOAD_GUARD=off: tests that drive learnTick must not depend on the machine's load.
export const overloaded = (avg = os.loadavg()[0], cores = os.cpus().length) => process.env.SWITCHBOARD_LOAD_GUARD !== 'off' && avg > cores * 2

const held: Array<() => void> = []

/** True when overloaded: shows the notice and queues start (if given) for releaseHeld. */
export function holdForLoad(what: string, start?: () => void, avg = os.loadavg()[0], cores = os.cpus().length): boolean {
  if (!overloaded(avg, cores)) return false
  if (start) held.push(start)
  hub.set({ loadHeld: `${what} held for load (${avg.toFixed(0)} on ${cores} cores); it starts when load drops.` })
  return true
}

/** keepGoing calls this each tick: once load drops, clears the notice and starts what was queued. */
export function releaseHeld(avg = os.loadavg()[0], cores = os.cpus().length): void {
  if ((!held.length && !hub.get().loadHeld) || overloaded(avg, cores)) return
  hub.set({ loadHeld: undefined })
  for (const start of held.splice(0)) start()
}
