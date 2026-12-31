// Words for the second-computer view (sync-devices.tsx).
import type { AiStatus, ApiKey, HubState, Missing } from './hub-types'

type Sync = NonNullable<HubState['sync']>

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

export const size = (bytes: number) => bytes < 999e6 ? `${Math.ceil(bytes / 1e6)} MB` : `${Math.round(bytes / 1e8) / 10} GB`

const total = (m: { bytes: number }[]) => size(m.reduce((n, x) => n + x.bytes, 0))
const models = (n: number) => `${n} model${n === 1 ? '' : 's'}`

/** The Local models row: the line under its name, and its button. */
export function localLine({ here, missing, folder, ollama, busy }: NonNullable<HubState['localSetup']>, away: boolean) {
  const has = here.length ? `${models(here.length)} here, ${total(here)} in ${folder}.` : `No models here yet. They go to ${folder}.`
  if (!missing.length) return { hint: `${has} Nothing Switchboard uses is missing.` }
  if (busy) return { hint: `${has} The rest is downloading in the editor window's terminal.`, button: away ? undefined : 'Downloading' }
  const get = `${models(missing.length)} ${missing.length === 1 ? 'is' : 'are'} missing, about ${total(missing)}${ollama ? '' : '. Ollama itself is installed first'}.`
  return { hint: `${has} ${get}${away ? ' Do this on the computer.' : ''}`, button: away ? undefined : `Download ${models(missing.length)} (${total(missing)})` }
}

const APP: Record<string, string> = { gh: 'GitHub CLI', ollama: 'Ollama', codex: 'Codex', whisper: 'Whisper' }

/** What is missing, kind by kind, empty kinds left out. */
export function missingParts(m: Missing) {
  return ([
    ['repo', m.repos.map(r => r.folder)], ['plugin', m.plugins.map(p => p.split('@')[0])], ['MCP server', m.mcps.map(s => s.name)],
    ['program', (m.apps ?? []).map(id => APP[id] ?? id)], ['local model', (m.models ?? []).map(s => `${s.name}, ${size(s.bytes)}`)],
  ] as const)
    .filter(([, names]) => names.length)
    .map(([kind, names]) => ({ kind, n: names.length, word: names.length === 1 ? kind : `${kind}s`, names: [...names] }))
}
export const countLine = (m: Missing) => andList(missingParts(m).map(p => `${p.n} ${p.word}`))
export const bringLine = (m: Missing) => `Missing here: ${countLine(m)} from ${andList(m.from)}`

export function bringNote(m: Missing) {
  const installs = andList(missingParts(m).filter(p => p.kind !== 'repo').map(p => p.kind + 's'))
  const bytes = m.models?.reduce((sum, s) => sum + s.bytes, 0)
  return `Bring over ${andList([m.repos.length ? 'clones repos into Documents/GitHub' : '', installs && 'runs Set up in a terminal'].filter(Boolean))}${installs && `. Set up installs the ${installs}, and any of Switchboard's own tools this computer lacks`}.${bytes ? ` About ${size(bytes)} to download. On a Mac, Set up starts Ollama if it is closed, and again at each login.` : ''} Sign-ins and API keys do not come with it.`
}

/** The locked keys on their way to a computer. */
export function keysLine(k: Sync['keys']) {
  if (!k) return undefined
  const n = `${k.keys} API key${k.keys === 1 ? '' : 's'}`
  if (!k.mine) return `${n} ${k.keys === 1 ? 'is' : 'are'} waiting from ${k.from}.`
  const until = new Date(k.at + 24 * 3_600_000).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })
  return `${n} ${k.keys === 1 ? 'waits' : 'wait'} for your other computer until ${until}.`
}

/** What only a person can finish on this computer; undefined when nothing is open. */
export function leftHere(sync: Sync, ais?: AiStatus[], keys?: ApiKey[]) {
  if ((sync.devices?.length ?? 0) < 2) return undefined
  const signIns = (ais ?? []).filter(a => a.installed && a.signedIn === false && a.id !== 'nemotron')
  const keysFrom = keys && !sync.keys && !keys.some(k => k.saved) ? sync.devices?.filter(d => !d.me).map(d => d.name).join(' or ') : undefined
  return signIns.length || keysFrom ? { signIns, keysFrom } : undefined
}

export function progressOf(step: string) {
  const got = /(\d+) of (\d+)/.exec(step)
  return got ? { value: Number(got[1]), max: Number(got[2]) } : undefined
}
