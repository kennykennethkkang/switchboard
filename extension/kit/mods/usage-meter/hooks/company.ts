import type { EngineInterface } from 'claude-code'
import { homeDir } from './hub'
import { msOf } from './limits'
import { company } from './state'

export function budgetDenial(role: string, used: Record<string, number>, budgets: Record<string, number>): string | undefined {
  const cap = budgets[role]
  return cap !== undefined && (used[role] ?? 0) >= cap ? `Switchboard: ${role} has used its ${cap} starts for today. Raise the budget on the Company card, or do this yourself.` : undefined
}
export const READS = new Set(['Read', 'Grep', 'Glob'])
export const pausedDenial = (tool: string, paused: boolean) => (paused && !READS.has(tool) ? 'Switchboard is paused from the Company card: reading only until it is resumed.' : undefined)
export const MEMORY_MS = 2 * 60_000
const FLAGS = String.raw`(?:\s+-\S+(?:\s+[^-\s]\S*)?)*`
const WRAP = new RegExp(String.raw`^(?:(?:time|nohup|env|npx|bunx|-y|--yes|[A-Za-z_]\w*=\S*|pnpm${FLAGS}\s+(?:exec|dlx))\s+)+`)
const START = new RegExp([
  String.raw`(?:pnpm|npm|yarn|bun)${FLAGS}\s+(?:run\s+)?(?:test|t|build|dev|typecheck)(?![\w-])`,
  String.raw`(?:tsx|node)\s(?:.*\s)?--test\b`,
  String.raw`(?:\S*node_modules/\.bin/)?(?:vitest|jest|pytest|playwright|tsc)(?![\w.-])`,
  String.raw`(?:next|vite)(?:\s+(?:dev|build)\b|\s+-|$)`,
  String.raw`python3?\s+(?:-m\s+pytest\b|\S*(?:sb-pilot|crowd-ab)\.py\b)`,
  String.raw`claude\s+plugin\s+test\b`,
  String.raw`ollama\s+(?:run|serve)\b`,
  String.raw`agent-browser${FLAGS}\s+open(?![\w-])`,
].map(s => `^${s}`).join('|'))
const FULL = new RegExp([
  String.raw`(?:pnpm|npm|yarn|bun)${FLAGS}\s+(?:run\s+)?(?:test|t|build)(?![\w-])`,
  String.raw`(?:tsx|node)\s(?:.*\s)?--test\b`,
  String.raw`(?:\S*node_modules/\.bin/)?(?:vitest|jest|pytest|playwright\s+test)(?![\w.-])`,
  String.raw`(?:next|vite)\s+build\b`,
  String.raw`python3?\s+-m\s+pytest\b`,
  String.raw`claude\s+plugin\s+test\b`,
].map(s => `^${s}`).join('|'))
const TEST_FILE = /[\w)\]-]\.(?:test|spec)\.\w+|\btest_\w+\.py\b/g
const plain = (command: string) => command.slice(0, 20_000).replace(/'([^']*)'|"([^"]*)"/g, (_, a, b) => (/^[\w./:@=-]*$/.test(a ?? b) ? a ?? b : 'text'))
const starts = (part: string, what: RegExp) => what.test(part.trim().replace(WRAP, ''))
/** Starts a whole test suite or a build. Up to three named test files stay free, so a test-first loop keeps its pace. */
export const fullRun = (command: string) => plain(command).split(/[;&|\n()]+|\b(?:then|do)\s/).some(part => {
  const named = part.match(TEST_FILE)?.length ?? 0
  return !(named > 0 && named <= 3) && part.split(/\s--\s/).some(p => starts(p, FULL))
})
/** Starts a test run, build, dev server, browser or local model: what took the Mac's memory down on 2026-12-24. */
export const heavy = (command: string) => plain(command)
  .split(/[;&|\n()]+|\s--\s|\b(?:then|do)\s/).some(part => starts(part, START))
/** Switchboard's memory.json says the computer is nearly out of memory; it is rewritten every half minute while that lasts. */
export const memoryDenial = (f: { low?: unknown; at?: unknown } | undefined, now: number, what = 'subagent') => (f?.low === true && typeof f.at === 'number' && now - f.at < MEMORY_MS
  ? `Switchboard: this computer is nearly out of memory, so no new ${what} starts now. Stop browsers, dev servers and jobs you no longer need, ${what === 'subagent' ? 'do this step yourself, ' : ''}or wait (perl -e 'sleep 300') and try again.` : undefined)
export const COMPANY_MS = 10_000
/** The hub's company.json, read at most every 10 seconds; missing or broken means not paused, no budgets. */
export async function readCompany($: EngineInterface) {
  const now = await $.clock.now()
  if (now - company.at < COMPANY_MS) return company
  company.at = now
  const home = await homeDir($)
  try {
    const f = JSON.parse(String(await $.fs.read(`${home}/.claude/switchboard/company.json`)))
    company.paused = f.paused === true
    company.budgets = f.budgets && typeof f.budgets === 'object' ? f.budgets : {}
    company.smart = f.smartModelSwitch !== false
    company.codexFirst = f.codexFirst !== false
    company.advanced = f.advancedMode && typeof f.advancedMode === 'object' ? f.advancedMode : {}
  } catch { company.paused = false; company.budgets = {}; company.smart = true; company.codexFirst = true; company.advanced = {} }
  try {
    const l = JSON.parse(String(await $.fs.read(`${home}/.claude/switchboard/limits.json`)))
    company.limit = l.paused === true && l.pause && typeof l.pause === 'object' ? l.pause : undefined
    company.windows = Array.isArray(l.windows) ? l.windows : []
    company.pauseAt = l.pauseAt === null ? null : typeof l.pauseAt === 'number' ? l.pauseAt : undefined
    company.pauseAtFiveHour = typeof l.pauseAtFiveHour === 'number' ? l.pauseAtFiveHour : undefined
    // A window on an older Switchboard writes only pauseOff, for the limit that resets then.
    company.resumed = l.resumed && typeof l.resumed === 'object' ? l.resumed : Object.fromEntries(company.windows.filter(w => Math.abs(msOf(w.resetsAt) + 60_000 - l.pauseOff) < 5 * 60_000).map(w => [w.kind, l.pauseOff]))
  } catch { company.limit = undefined; company.windows = []; company.pauseAt = company.pauseAtFiveHour = undefined; company.resumed = {} }
  try {
    const l = JSON.parse(String(await $.fs.read(`${home}/.claude/switchboard/codex-limits.json`)))
    company.codexWindows = Array.isArray(l.windows) ? l.windows : []
  } catch { company.codexWindows = [] }
  return company
}
export async function memoryHold($: EngineInterface, what?: string) {
  const f = await $.fs.read(`${await homeDir($)}/.claude/switchboard/memory.json`).then(t => JSON.parse(String(t)), () => undefined).catch(() => undefined)
  return memoryDenial(f, await $.clock.now(), what)
}
/** The load in words when it is over twice the cores, the line Switchboard's own load guard uses. Reads `uptime` and the core count. */
export const flatOut = (out: string) => {
  const m = /load averages?: ([\d.]+)[^\n]*\n(\d+)\s*$/.exec(out)
  return m && Number(m[1]) > Number(m[2]) * 2 ? `load ${Math.round(Number(m[1]))} on ${m[2]} cores` : undefined
}
async function readLoad($: EngineInterface) {
  return flatOut((await $.process.run(['sh', '-c', 'LC_ALL=C uptime; getconf _NPROCESSORS_ONLN'], { timeoutMs: 5_000 })).stdout)
}
const LOAD_WAIT_MS = 5 * 60_000
const TURN_MS = 60_000
/** At most one waiting run starts per minute across all chats, so the load of the first shows before the next: mkdir works for one of them only. */
async function takeTurn($: EngineInterface, now: number) {
  const script = 'mkdir -p "$1" || exit 0; [ -d "$1/$3" ] && exit 1; mkdir "$1/$2" 2>/dev/null || exit 1; find "$1" -mindepth 1 -maxdepth 1 ! -name "$2" -exec rmdir {} + 2>/dev/null; exit 0'
  const slot = Math.floor(now / TURN_MS)
  return (await $.process.run(['sh', '-c', script, 'sh', `${await homeDir($)}/.claude/switchboard/run-turns`, String(slot), String(slot - 1)], { timeoutMs: 5_000 })).exitCode === 0
}
/** Waits while the computer is flat out, five minutes at most, and says how long it was. */
export async function loadHold($: EngineInterface): Promise<string | undefined> {
  if ((await $.env.get('OS')) === 'Windows_NT') return undefined
  const load = await readLoad($)
  if (!load) return undefined
  const from = await $.clock.now()
  let now = from
  while (now - from < LOAD_WAIT_MS) {
    // A sleep process: clock.sleep would spend the handler's 10 s.
    await $.process.run(['sleep', String(Math.min(10 + Math.floor(Math.random() * 10), Math.ceil((LOAD_WAIT_MS - now + from) / 1000)))], { timeoutMs: 30_000 })
    now = await $.clock.now()
    if (!(await readLoad($)) && await takeTurn($, now)) break
  }
  return `Switchboard held this run for ${Math.round((now - from) / 1000)} s before it started, because the computer was flat out (${load}). The wait is not part of the run's own time.`
}
export async function startsToday($: EngineInterface) {
  const day = new Date(await $.clock.now()).toISOString().slice(0, 10)
  const kept = ((await $.store.get('starts')) ?? {}) as { day?: string; used?: Record<string, number> }
  return { day, used: kept.day === day ? kept.used ?? {} : {} }
}
