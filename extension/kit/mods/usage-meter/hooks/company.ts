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
/** Starts a test run, build, dev server, browser or local model: what took the Mac's memory down on 2026-12-24. */
export const heavy = (command: string) => command.slice(0, 20_000)
  .replace(/'([^']*)'|"([^"]*)"/g, (_, a, b) => (/^[\w./:@=-]*$/.test(a ?? b) ? a ?? b : 'text'))
  .split(/[;&|\n()]+|\s--\s|\b(?:then|do)\s/).some(part => START.test(part.trim().replace(WRAP, '')))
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
    // A window on an older Switchboard writes neither: the 5-hour window then holds at pauseAt, and pauseOff is for the limit that resets then.
    company.pauseAtFiveHour = typeof l.pauseAtFiveHour === 'number' ? l.pauseAtFiveHour : company.pauseAt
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
export async function startsToday($: EngineInterface) {
  const day = new Date(await $.clock.now()).toISOString().slice(0, 10)
  const kept = ((await $.store.get('starts')) ?? {}) as { day?: string; used?: Record<string, number> }
  return { day, used: kept.day === day ? kept.used ?? {} : {} }
}
