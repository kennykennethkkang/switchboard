import type { JobKind, LoadJob, LoadPart, LoadPoint, MacLoad, PastJob } from './hub-types'
import { clockDur } from './runs'

export type SeriesId = 'test' | 'browser' | 'build' | 'server' | 'quick' | 'ai' | 'editor' | 'rest'
/** What the processor does, in the fixed order of the chart colors (mac-load.css --ld-1 to --ld-7; the last one is gray). */
export const SERIES: { id: SeriesId; label: string; verb: string; parts: LoadPart[] }[] = [
  { id: 'test', label: 'Tests', verb: 'Tests use', parts: ['test'] },
  { id: 'browser', label: 'Browsers, emulators', verb: 'Test browsers and emulators use', parts: ['browser', 'emulator'] },
  { id: 'build', label: 'Builds and checks', verb: 'Builds and checks use', parts: ['build', 'check'] },
  { id: 'server', label: 'Dev servers', verb: 'Dev servers use', parts: ['server'] },
  { id: 'quick', label: 'Other commands', verb: 'Other commands of chats use', parts: ['quick', 'other'] },
  { id: 'ai', label: 'Claude, Codex, models', verb: 'Claude, Codex and local models use', parts: ['ai', 'model'] },
  { id: 'editor', label: 'VS Code', verb: 'VS Code uses', parts: ['editor'] },
  { id: 'rest', label: 'System and other apps', verb: 'The system and other apps use', parts: ['system', 'apps', 'rest'] },
]
export const KIND: Record<JobKind, string> = { test: 'Test', check: 'Check', build: 'Build', browser: 'Browser', server: 'Server', emulator: 'Emulator', model: 'Model', other: 'Command' }
export const seriesOf = (p: LoadPart): SeriesId => SERIES.find(s => s.parts.includes(p))!.id
export const bySeries = (by: MacLoad['by']): Record<SeriesId, number> =>
  Object.fromEntries(SERIES.map(s => [s.id, s.parts.reduce((n, p) => n + (by[p] ?? 0), 0)])) as Record<SeriesId, number>

/** "3.7", "0.4", "8": cores, without a trailing .0. */
export const cores = (n: number) => String(Math.round(n * 10) / 10)

export const HEAT = [
  { word: 'Normal', hint: 'No heat problem', tone: 'ok' }, { word: 'Warm', hint: 'A little above normal', tone: 'warm' },
  { word: 'Hot', hint: 'macOS slows work down to cool off', tone: 'hot' }, { word: 'Too hot', hint: 'Stop something now', tone: 'hot' },
] as const

/** One word for how hard it works, and one sentence on what does it and for which chat. */
export function headline(l: MacLoad): { word: string; tone: 'ok' | 'warm' | 'hot'; line: string } {
  const share = l.busy / l.cores, s = bySeries(l.by)
  const [word, tone] = share >= 0.9 ? ['Very busy', 'hot'] as const : share >= 0.6 ? ['Working hard', 'warm'] as const : share >= 0.25 ? ['Busy', 'ok'] as const : ['Calm', 'ok'] as const
  const top = [...SERIES].sort((a, b) => s[b.id] - s[a.id])[0], [id, most = 0] = Object.entries(l.chats).sort((a, b) => b[1] - a[1])[0] ?? []
  if (l.blind) return { word, tone, line: `${cores(l.busy)} of ${l.cores} cores in use. Switchboard can't see what runs on this system yet.` }
  if (share < 0.25) return { word, tone, line: `${cores(l.busy)} of ${l.cores} cores in use. Nothing big runs.` }
  const who = id && l.names[id] && most >= l.busy * 0.3 ? ` The chat ${l.names[id]} uses the most, ${cores(most)}.` : ''
  return { word, tone, line: `${top.verb} ${cores(s[top.id])} of ${l.cores} cores.${who}` }
}

/** A look older than this no longer says how things are. */
export const OLD_MS = 4 * 60e3
/** Home's line in Simple view: the processor was full for the last four points of the hour, about two minutes, or macOS says hot. */
export function hotLine(l: MacLoad | undefined, now: number): string | undefined {
  if (!l || now - l.at > OLD_MS) return undefined
  const last = l.hour.slice(-4), full = last.length === 4 && now - last[0].at <= OLD_MS && last.every(p => p.busy >= 0.9 * l.cores), hot = (l.heat ?? 0) >= 2
  return full || hot ? `This computer is ${hot ? 'hot' : 'very busy'}. ${headline(l).line}` : undefined
}

/** What Live says before the first numbers. version: of the window behind the page; one before 0.21.319 never sends any. */
export const noLoadLine = (version?: string) => version && version.localeCompare('0.21.319', undefined, { numeric: true }) < 0
  ? `The VS Code window behind this page still runs Switchboard ${version}, which does not look at the computer's load. Reload that window to see it here.`
  : 'Looking at what runs on this computer. The first numbers take about half a minute.'

export type ChatLoad = { id?: string; name: string; cores: number; jobs: LoadJob[] }
/** Who runs what now, the hardest worker first. Runs of no chat come last. */
export function chatLoads(l: MacLoad): ChatLoad[] {
  const ids = new Set([...l.jobs.flatMap(j => j.sessionId ?? []), ...Object.keys(l.chats).filter(id => l.chats[id] >= 0.1)])
  const rows = [...ids].map((id): ChatLoad => ({ id, name: l.names[id] ?? l.jobs.find(j => j.sessionId === id)?.chat ?? 'A chat with no name', cores: l.chats[id] ?? 0, jobs: l.jobs.filter(j => j.sessionId === id) })).sort((a, b) => b.cores - a.cores)
  const loose = l.jobs.filter(j => !j.sessionId)
  return loose.length ? [...rows, { name: 'No chat', cores: loose.reduce((n, j) => n + j.cores, 0), jobs: loose }] : rows
}

const ENDS = new Set<JobKind>(['test', 'check', 'build', 'browser', 'other'])
/** A run that should have ended but has done nothing for a long time. */
export const leftOver = (j: LoadJob, now: number) => ENDS.has(j.kind) && j.cores < 0.02 && now - j.startedAt > 15 * 60e3
/** Runs that end by themselves and work now, for the count on the tab: not idle servers, loaded models or leftovers. */
export const runningJobs = (l?: MacLoad) => (l?.jobs ?? []).filter(j => ENDS.has(j.kind) && !leftOver(j, l!.at)).length

const about = (ms: number) => (ms < 45e3 ? 'under a minute' : `about ${Math.round(ms / 60e3) || 1} min`)
/** How long it ran, how far it is against its usual time, and what is left. */
export function progressOf(j: LoadJob, now: number): { ran: string; pct?: number; note?: string } {
  const ms = Math.max(0, now - j.startedAt), ran = clockDur(ms)
  if (leftOver(j, now)) return { ran, note: 'idle, looks left over' }
  if (!j.usualMs) return { ran }
  return ms > j.usualMs * 1.15 ? { ran, pct: 100, note: `longer than usual (${clockDur(j.usualMs)})` } : { ran, pct: Math.min(97, Math.round((ms / j.usualMs) * 100)), note: ms >= j.usualMs ? 'almost done' : `${about(j.usualMs - ms)} left` }
}

/** What an ended run brought: "938 passed", "2 of 938 failed", or how much work it was. */
export function resultOf(p: PastJob): { tone: 'ok' | 'bad' | 'none'; text: string } {
  if (p.ok === false) return { tone: 'bad', text: p.failed ? `${p.failed.toLocaleString('en-US')}${p.total ? ` of ${p.total.toLocaleString('en-US')}` : ''} failed` : 'Failed' }
  if (p.ok) return { tone: 'ok', text: p.total ? `${p.total.toLocaleString('en-US')} passed` : 'Passed' }
  return { tone: 'none', text: 'Ended' }
}
/** A run over between two looks has no length. */
export const tookOf = (p: PastJob) => (p.endedAt > p.startedAt ? clockDur(p.endedAt - p.startedAt) : 'a few seconds')

export const HOUR = 3600e3
/** Points in unbroken stretches: a sleep or a closed editor leaves a hole, never a line drawn across it. */
export function stretches(hour: LoadPoint[], gap = 100e3): LoadPoint[][] {
  const out: LoadPoint[][] = []
  for (const p of hour) {
    const run = out.at(-1), last = run?.at(-1)
    if (run && last && p.at - last.at <= gap) run.push(p)
    else out.push([p])
  }
  return out
}

export type Layer = { id: string; label: string; slot: number; of: (p: LoadPoint) => number }
/** The chart's layers by work: SERIES order, bottom first, without the ones that never showed. */
export const workLayers = (hour: LoadPoint[]): Layer[] =>
  SERIES.map((s, i) => ({ id: s.id, label: s.label, slot: s.id === 'rest' ? 0 : i + 1, of: (p: LoadPoint) => s.parts.reduce((n, k) => n + (p.by[k] ?? 0), 0) })).filter(l => hour.some(p => l.of(p) >= 0.05))

/** The same hour by chat: up to seven chats that worked most, each with a color it keeps, and everything else. */
export function chatLayers(l: MacLoad): Layer[] {
  const total = chatHour(l), top = total.slice(0, 7).map(c => c.id)
  // The color goes by id, not by rank, so a chat keeps it while the order changes.
  const slot = new Map([...top].sort().map((id, i) => [id, i + 1]))
  return [
    ...top.map((id): Layer => ({ id, label: l.names[id] ?? 'A chat', slot: slot.get(id)!, of: p => p.chats[id] ?? 0 })),
    { id: '', label: 'Everything else', slot: 0, of: p => Math.max(0, p.busy - top.reduce((n, id) => n + (p.chats[id] ?? 0), 0)) },
  ]
}
/** Each chat's share of the work of the last hour, most first. */
export function chatHour(l: MacLoad): { id: string; name: string; share: number }[] {
  const sum: Record<string, number> = {}
  let all = 0
  for (const p of l.hour) { all += p.busy; for (const [id, n] of Object.entries(p.chats)) sum[id] = (sum[id] ?? 0) + n }
  return Object.entries(sum).map(([id, n]) => ({ id, name: l.names[id] ?? 'A chat', share: all ? n / all : 0 })).filter(c => c.share >= 0.005).sort((a, b) => b.share - a.share)
}

export type Block = { id: string; kind: JobKind; name: string; from: number; to: number; live?: LoadJob; past?: PastJob }
export type Lane = { id?: string; name: string; share: number; rows: Block[][] }
/** The hour as lanes: one per chat, its runs as blocks, runs at the same time on rows of their own. min: the time the smallest block takes on screen, so no two share a spot. */
export function lanesOf(l: MacLoad, min = 0): Lane[] {
  const start = l.at - HOUR, share = new Map(chatHour(l).map(c => [c.id, c.share])), lanes = new Map<string, Block[]>()
  const put = (id: string | undefined, b: Block) => { if (b.to > start) lanes.set(id ?? '', [...(lanes.get(id ?? '') ?? []), { ...b, from: Math.max(start, b.from) }]) }
  for (const p of l.past) put(p.sessionId, { id: p.id, kind: p.kind, name: p.name, from: p.startedAt, to: p.endedAt, past: p })
  for (const j of l.jobs) if (!leftOver(j, l.at)) put(j.sessionId, { id: j.id, kind: j.kind, name: j.name, from: j.startedAt, to: l.at, live: j })
  const name = (id: string) => l.names[id] ?? [...l.jobs, ...l.past].find(j => j.sessionId === id)?.chat ?? 'A chat with no name'
  return [...lanes].map(([id, blocks]): Lane => {
    const rows: Block[][] = []
    for (const b of blocks.sort((a, c) => a.from - c.from || c.to - a.to)) {
      const shown = (x: Block) => Math.min(x.from, l.at - min), row = rows.find(r => Math.max(r.at(-1)!.to, shown(r.at(-1)!) + min) <= shown(b))
      if (row) row.push(b)
      else rows.push([b])
    }
    return { ...(id ? { id } : {}), name: id ? name(id) : 'No chat', share: share.get(id) ?? 0, rows }
  }).sort((a, b) => Number(!a.id) - Number(!b.id) || b.share - a.share)
}
