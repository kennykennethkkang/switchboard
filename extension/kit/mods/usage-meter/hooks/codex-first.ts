import type { Window } from './limits'
import { msOf, untilText } from './limits'

// Keep in step with Switchboard extension/src/hub/picker.ts CODEX_FULL.
export const CODEX_FULL = 85
// Covers the gap until the hub's next Codex account read (every 10 minutes) shows the window full.
export const LIMIT_HOLD_MS = 30 * 60_000
export const LIMIT_TEXT = /hit (?:its|your) usage limit|usage_limit_exceeded/i
const recent = (limitAt: number | undefined, now: number) => limitAt !== undefined && now - limitAt < LIMIT_HOLD_MS

/** The fullest Codex 5h or week window over CODEX_FULL and not past its reset. */
export const codexFull = (codex: Window[], now: number) =>
  codex.filter(w => (w.kind === 'codex_five_hour' || w.kind === 'codex_seven_day') && w.percentUsed > CODEX_FULL && !(msOf(w.resetsAt) <= now)).sort((a, b) => b.percentUsed - a.percentUsed)[0]

/** An engineer-codex or qa-codex start while Codex is near its limit, or just stopped on it here: the job could stop halfway. */
export function codexOutDenial(input: { role: string; codex: Window[]; now: number; limitAt?: number }): string | undefined {
  if (input.role !== 'engineer-codex' && input.role !== 'qa-codex') return undefined
  const to = input.role.replace(/-codex$/, '')
  if (recent(input.limitAt, input.now)) return `Switchboard: a Codex job in this chat just stopped on Codex's usage limit. Send this brief to ${to} (Claude) instead; it picks up any part Codex already changed.`
  const w = codexFull(input.codex, input.now)
  if (!w) return undefined
  const reset = msOf(w.resetsAt)
  return `Switchboard: Codex is at ${Math.floor(w.percentUsed)}% of its ${w.kind === 'codex_five_hour' ? '5-hour' : 'week'} limit${Number.isFinite(reset) ? `, resets in ${untilText(reset - input.now)}` : ''}, so a Codex job could stop halfway. Send this brief to ${to} (Claude) instead.`
}

const hash = (text: string) => {
  let a = 0x811c9dc5, b = 0x9e3779b9
  for (const c of text) { a = Math.imul(a ^ c.charCodeAt(0), 0x01000193); b = Math.imul(b ^ c.charCodeAt(0), 0x85ebca6b) }
  return `${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}`
}

export function codexDenial(input: { role: string; prompt: string; session: string; enabled: boolean; roleFile: boolean; codex: Window[]; claude: Window[]; now: number; seen: Set<string>; limitAt?: number }): string | undefined {
  if (!input.enabled || !input.roleFile || recent(input.limitAt, input.now) || !['engineer', 'qa'].includes(input.role) || /^claude only:/im.test(input.prompt)) return undefined
  const week = input.codex.find(w => w.kind === 'codex_seven_day'), five = input.codex.find(w => w.kind === 'codex_five_hour')
  const claudeWeek = input.claude.find(w => w.kind === 'seven_day')
  if (!week || !five || !claudeWeek) return undefined
  const used = (w: Window) => msOf(w.resetsAt) <= input.now ? 0 : w.percentUsed
  const weekUsed = used(week), fiveUsed = used(five), claudeUsed = used(claudeWeek)
  if (weekUsed > CODEX_FULL || fiveUsed > CODEX_FULL || weekUsed >= claudeUsed) return undefined
  const key = `${input.session}:${hash(`${input.role}\0${input.prompt}`)}`
  if (input.seen.has(key)) return undefined
  input.seen.add(key)
  const target = input.role === 'qa' ? 'qa-codex' : 'engineer-codex'
  return `Switchboard: Codex has ${100 - Math.floor(weekUsed)}% of its week left, Claude has ${100 - Math.floor(claudeUsed)}% left. Send this to ${target}, or add a line 'Claude only: <reason>' to the brief and send it again (reasons: MCP tools, browser, UI or screen work, skills, mcp__switchboard__ask).`
}
