/** Where one notice goes: the page in front of the user, this computer, the phone, or only the list. Each event is told in one place. */
import { execFile } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { News, SwitchboardControls } from './types'

export type Place = NonNullable<News['told']>
export const PHONE_WHEN = ['away', 'always', 'never'] as const
type Settings = Pick<SwitchboardControls, 'phoneWhen' | 'quietHours'>

/** "22-7" as its two hours. */
export function quietSpan(v: unknown): [from: number, to: number] | undefined {
  const m = typeof v === 'string' ? /^(\d{1,2})-(\d{1,2})$/.exec(v) : null, from = Number(m?.[1]), to = Number(m?.[2])
  return m && from < 24 && to < 24 && from !== to ? [from, to] : undefined
}
export function inQuiet(q: Settings['quietHours'], now: number): boolean {
  const span = quietSpan(q)
  if (!span) return false
  const [from, to] = span, h = new Date(now).getHours()
  return from < to ? h >= from && h < to : h >= from || h < to
}

/** away undefined: nobody can tell, so the phone hears it too unless a page is being watched. */
export function placeFor(s: { watching: boolean; away?: boolean; /** One is signed up. */ phone: boolean; when?: Settings['phoneWhen']; quiet: boolean; urgent?: boolean }): { place: Place; push: boolean; sound: boolean } {
  if (s.quiet) return { place: s.urgent ? 'desk' : 'list', push: false, sound: false }
  const when = s.when ?? 'away', phone = s.phone && when !== 'never'
  if (phone && s.away) return { place: 'phone', push: true, sound: true }
  const place = s.watching && !s.away ? 'page' : 'desk'
  return { place, push: phone && (when === 'always' || (s.away === undefined && !s.watching)), sound: true }
}

const AWAY_MS = 3 * 60_000
/** ioreg's idle time in ms, or undefined when it says none. */
export function idleMs(out: string): number | undefined {
  const m = /"HIDIdleTime"\s*=\s*(\d+)/.exec(out)
  return m ? Number(m[1]) / 1e6 : undefined
}
type Run = () => Promise<string>
const ioreg: Run = () => new Promise(resolve => {
  execFile('/usr/sbin/ioreg', ['-c', 'IOHIDSystem', '-r', '-d', '1'], { timeout: 1000 }, (err, out) => resolve(err ? '' : String(out)))
})
/** No key or mouse for three minutes; undefined off a Mac or when the Mac does not say. */
export async function isAway(run: Run = ioreg, platform: NodeJS.Platform = process.platform): Promise<boolean | undefined> {
  const ms = platform === 'darwin' ? idleMs(await run()) : undefined
  return ms === undefined ? undefined : ms >= AWAY_MS
}

// Every window reads it: the one that owns a chat is often not the one in front.
const STAMP = path.join(os.homedir(), '.claude', 'switchboard', 'watching')
// Stamped on the 15 s tick.
const STAMP_MS = 20_000
export function stampWatching(on: boolean, file = STAMP, pid = process.pid): void {
  try {
    if (on) fs.writeFileSync(file, String(pid))
    else if (fs.readFileSync(file, 'utf8') === String(pid)) fs.rmSync(file)
  } catch { /* none to clear, or no folder yet */ }
}
export function isWatched(now = Date.now(), file = STAMP): boolean {
  try { return now - fs.statSync(file).mtimeMs < STAMP_MS } catch { return false }
}
