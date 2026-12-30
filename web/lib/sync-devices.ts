// Words for the second-computer view (sync-devices.tsx).
import type { Missing } from './hub-types'

const OS: Record<string, string> = { darwin: 'Mac', win32: 'Windows', linux: 'Linux' }
export const osLabel = (os: string) => OS[os] ?? os

const ymd = (d: Date) => [d.getFullYear(), d.getMonth(), d.getDate()].join()
export function dayLabel(day: string, now = Date.now()) {
  const [y, m, d] = day.split('-').map(Number)
  const at = new Date(y, m - 1, d), back = new Date(now)
  if (ymd(at) === ymd(back)) return 'today'
  back.setDate(back.getDate() - 1)
  if (ymd(at) === ymd(back)) return 'yesterday'
  return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(y === new Date(now).getFullYear() ? {} : { year: 'numeric' }) })
}

export const andList = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`)

/** Repos, plugins and servers that are missing, empty kinds left out. */
export function missingParts(m: Missing) {
  return ([['repo', m.repos.map(r => r.folder)], ['plugin', m.plugins.map(p => p.split('@')[0])], ['MCP server', m.mcps.map(s => s.name)]] as const)
    .filter(([, names]) => names.length)
    .map(([kind, names]) => ({ kind, n: names.length, word: names.length === 1 ? kind : `${kind}s`, names: [...names] }))
}
export const countLine = (m: Missing) => andList(missingParts(m).map(p => `${p.n} ${p.word}`))
export const bringLine = (m: Missing) => `Missing here: ${countLine(m)} from ${andList(m.from)}`

export function bringNote(m: Missing) {
  const installs = andList([m.plugins.length ? 'plugins' : '', m.mcps.length ? 'MCP servers' : ''].filter(Boolean))
  return `Bring over ${andList([m.repos.length ? 'clones repos into Documents/GitHub' : '', installs && 'runs Set up in a terminal'].filter(Boolean))}${installs && `. Set up installs the ${installs}, and any of Switchboard's own tools this computer lacks`}.`
}

export function progressOf(step: string) {
  const got = /(\d+) of (\d+)/.exec(step)
  return got ? { value: Number(got[1]), max: Number(got[2]) } : undefined
}
