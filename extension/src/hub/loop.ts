import type { ChatProfile, CheckBack, SmartSettings } from './types'
import { smartPick, type Stats } from './smart-pick'
import { tuneOf } from './smart-tune'
export { codeTask, statsOf, taskLabel } from './smart-pick'

export type LoopMode = 'turn' | 'goal' | 'autopilot' | 'timer' | 'proactive'
export const LOOP_MODES: LoopMode[] = ['turn', 'goal', 'autopilot', 'timer', 'proactive']
/** New chat's picker: auto reads the message and picks a loop. */
export type LoopChoice = LoopMode | 'auto'
export type Every = CheckBack['everyMin']
export const AUTOPILOT_HOURS = [1, 3, 8, 24] as const
export const EVERY: Every[] = [10, 30, 60, 180, 1440]
export const ROUTINES_URL = 'https://claude.ai/code/routines'
/** What New chat or the chat page asks the extension to switch on; proactive starts a new chat instead. doneWhen: goal only; everyMin and text: timer only. */
export type LoopPick = { mode: 'turn' | 'goal' | 'autopilot' | 'timer'; doneWhen?: string; everyMin?: Every; text?: string; hours?: number; stop?: true }

const optText = (v: unknown, max: number) => v === undefined || (typeof v === 'string' && v.length <= max)
/** The hub-loop and hub-new-chat check; a timer needs its interval. */
export const isLoopPick = (v: unknown): v is LoopPick => {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  if (!['turn', 'goal', 'autopilot', 'timer'].includes(o.mode as string)) return false
  if (o.hours !== undefined && (o.mode !== 'autopilot' || !AUTOPILOT_HOURS.some(h => h === o.hours))) return false
  if (o.stop !== undefined && (o.mode !== 'autopilot' || o.stop !== true)) return false
  if (o.everyMin !== undefined && !EVERY.includes(o.everyMin as Every)) return false
  if (o.mode === 'timer' && o.everyMin === undefined) return false
  return optText(o.doneWhen, 2000) && optText(o.text, 500)
}

/** A chat's loop from its saved profile: Goal or Autopilot while Run indefinitely is on, Timer while a check-back is set. */
export const loopOf = (p?: Pick<ChatProfile, 'indefinite' | 'checkBack' | 'budget'>): LoopMode =>
  p?.indefinite ? (p.budget?.autopilot ? 'autopilot' : 'goal') : p?.checkBack ? 'timer' : 'turn'

export const everyText = (m: number) => m >= 1440 ? 'daily' : m >= 60 ? `every ${m / 60} h` : `every ${m} min`

/** The goal skill writes the goal file and its Check line from this; the usage-meter rounds then work toward it. */
export const goalLine = (doneWhen: string) => `Use the goal skill to pin this chat to this goal: ${doneWhen.trim()}`

/** A Proactive chat's first prompt: Claude Code's /schedule turns it into a cloud routine that runs with this Mac off. */
export const scheduleText = (what: string) => `/schedule ${what.trim()}`

/** A loop named outright: "timer mode", "use a timer", "goal loop", "on autopilot", "switch to proactive". In-turn talk ("in turn") is not a pick. */
const NAMED = /\b(?:(turn|goal|autopilot|timer|proactive)\s+(?:mode|loop)|(?:use|on|with|start|switch\s+to|turn\s+on|set|run\s+(?:it\s+|this\s+)?(?:on|in))\s+(?:an?\s+|the\s+)?(goal|autopilot|timer|proactive)(?:\s+(?:mode|loop))?)\b/i

/** The mode Kenneth named in the text, if any, and the words that named it. */
export function namedLoop(text: string): { mode: LoopMode; hit: string } | undefined {
  const m = NAMED.exec(text)
  return m ? { mode: (m[1] ?? m[2]).toLowerCase() as LoopMode, hit: m[0].toLowerCase() } : undefined
}

// First match wins: a schedule beats a check-back, which beats a keep-going word.
const RULES: Array<[LoopMode, RegExp, string]> = [
  ['proactive', /\b(every\s+(weekday|morning|evening|night|day|week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?|each\s+(morning|day|week|weekday)|(daily|nightly|weekly|monthly)\s+(runs?|checks?|reports?|digests?|summar(y|ies)|jobs?|sweeps?|scans?|backups?)|((run|check|send|post|report)\w*|back\s?up|back\s+(it|this|them)\s+up)\s+(it\s+|this\s+|them\s+)?(daily|nightly|weekly|monthly)|at\s+\d{1,2}(:\d\d)?\s*(am|pm)|(a|cloud)\s+routine|on\s+a\s+schedule|cron|when(ever)?\s+(a|an)\s+(new\s+)?(pr|pull request|issue)\s+(opens|comes in|is opened)|on\s+(each|every)\s+(push|pr|pull request|issue|release)|(my|the)\s+mac\s+(is\s+)?off)\b/i, 'it runs on a schedule or an event'],
  ['timer', /\b(check\s+back|keep\s+(an\s+eye|checking|watching)|monitor|poll(ing)?|watch\s+(the|for|it)|every\s+\d+\s*(m|min|mins|minutes?|h|hrs?|hours?)|every\s+(few|couple\s+of)\s+(minutes|hours)|every\s+(half\s+)?hour|hourly|remind\s+me|re-?iterat\w*|keep\s+(repeating|re-?running|looping)|repeatedly|on\s+repeat|over\s+and\s+over|periodically|every\s+so\s+often)\b/i, 'it asks to repeat or check back'],
  ['autopilot', /\b(autopilot|hands[-\s]?off|on its own|without me|while i(?:'m| am) (?:away|asleep|out))\b/i, 'it asks to run on its own'],
  ['goal', /\b(until|till|keep\s+going|don'?t\s+stop|do\s+not\s+stop|run\s+indefinitely|no\s+matter\s+how\s+long|(crash|bug|error)[-\s]?free|zero\s+(issues|errors|bugs|warnings|lag)|all\s+(the\s+)?tests\s+pass|end\s+to\s+end)\b/i, 'it asks to keep going'],
]

/** "every 2 hours" as the nearest Timer interval; 30 min when the text names none. */
export function everyOf(text: string): Every {
  const m = /\bevery\s+(\d+)\s*(m|min|mins|minutes?|h|hrs?|hours?)\b/i.exec(text)
  const min = m ? Number(m[1]) * (/^h/i.test(m[2]) ? 60 : 1) : /\bhourly\b|\bevery\s+hour\b/i.test(text) ? 60 : 30
  return EVERY.reduce((a, b) => (Math.abs(b - min) < Math.abs(a - min) ? b : a))
}

export type AutoLoop = { mode: LoopMode; rule: LoopMode; why: string; everyMin?: Every }

/** Auto: the rule pick from the words, unless the learned table (kind loop, per task label) clearly knows better. */
export function autoLoop(text: string, task: string, stats: Stats = {}, settings: SmartSettings = {}): AutoLoop {
  // A named mode beats the word rules and the learned table.
  const named = namedLoop(text)
  if (named) return { mode: named.mode, rule: named.mode, why: `you named it ("${named.hit}")`, ...(named.mode === 'timer' ? { everyMin: everyOf(text) } : {}) }
  let rule: LoopMode = 'turn', why = 'nothing asks to repeat, keep going or run on a schedule'
  for (const [mode, re, what] of RULES) {
    const hit = re.exec(text)
    if (hit) { rule = mode; why = `${what} ("${hit[0].toLowerCase()}")`; break }
  }
  const tune = tuneOf(settings, 'loop'), base = (tune.rules[task] as LoopMode | undefined) ?? rule, pickedRule = tune.mode === 'off' ? rule : base
  const s = tune.mode === 'learn' ? smartPick('loop', task, base, LOOP_MODES, stats, tune) : { pick: base }
  const mode = (tune.mode === 'off' ? rule : s.pick) as LoopMode
  return { mode, rule: pickedRule, why: s.why ? `learned override, ${s.why.slice(8).trim()}` : tune.mode === 'fixed' && tune.rules[task] ? `your rule for ${task}` : why, ...(mode === 'timer' ? { everyMin: everyOf(text) } : {}) }
}

/** What a chat start sends for Auto's pick; Turn and Proactive need no hub-loop. */
export const pickOf = (a: Pick<AutoLoop, 'mode' | 'everyMin'>, text: string): LoopPick | undefined =>
  a.mode === 'goal' ? { mode: 'goal' } : a.mode === 'timer' ? { mode: 'timer', everyMin: a.everyMin ?? everyOf(text), text: text.trim().slice(0, 500) } : a.mode === 'autopilot' ? { mode: 'autopilot', hours: 3 } : undefined

/** A loop named in a message to a running chat: the hub-loop to send with it. Proactive needs a new chat, so it is not one. */
export function namedPick(text: string): LoopPick | undefined {
  const n = namedLoop(text)
  if (!n || n.mode === 'proactive') return undefined
  return n.mode === 'turn' ? { mode: 'turn' } : pickOf({ mode: n.mode }, text)
}

/** What New chat sends so Smart select can learn: Auto's pick, and the mode Kenneth chose by hand when it differs. */
export type SmartLoop = { task: string; pick: LoopMode; why: string; final?: LoopMode }
export const isSmartLoop = (v: unknown): v is SmartLoop => {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return typeof o.task === 'string' && o.task.length <= 40 && LOOP_MODES.includes(o.pick as LoopMode) && typeof o.why === 'string' && o.why.length <= 300
    && (o.final === undefined || LOOP_MODES.includes(o.final as LoopMode))
}
