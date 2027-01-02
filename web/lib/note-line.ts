type Box = { top: number; bottom: number; left: number; right: number }
/** foot: above the message box of a chat on a phone. wait: out of sight until the answers move. */
export type Spot = 'bottom' | 'under' | 'top' | 'foot' | 'wait'

/** The order notes stand in, one at a time: the one in use, what he just pressed, then news as it came. */
export const noteLine = <T extends { came: number; held?: boolean; news?: boolean }>(all: T[]): T[] =>
  [...all].sort((a, b) => +!!b.held - +!!a.held || +!!a.news - +!!b.news || (a.news ? a.came - b.came : b.came - a.came))

/** Where the header ends: bars stand under each other from the top; one further down the page is not part of it yet. */
export const headEnd = (bars: Pick<Box, 'top' | 'bottom'>[]): number =>
  [...bars].sort((a, b) => a.top - b.top).reduce((end, b) => (b.top <= end + 1 ? Math.max(end, b.bottom) : end), 0)

/** Where the note stands: where it is now, else the first place in at that is clear of the answers. Top lies over the header, so it never stays there. */
export function noteSpot(now: Spot | undefined, at: Partial<Record<Exclude<Spot, 'wait'>, Box>>, answers: Box[]): Spot {
  const clear = (b: Box) => answers.every(a => a.bottom <= b.top || a.top >= b.bottom || a.right <= b.left || a.left >= b.right)
  const free = (Object.keys(at) as (keyof typeof at)[]).filter(s => clear(at[s]!))
  return free.find(s => s === now && s !== 'top') ?? free[0] ?? 'wait'
}
