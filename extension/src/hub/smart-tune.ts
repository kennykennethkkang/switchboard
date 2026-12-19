/** Smart select tuning (smart-settings.json): the pure parts the hub, the web demo and the pick rules share. No node imports: web/lib imports this file. */
import type { SmartMode, SmartSettings, SmartTunedKind } from './types'

export const SMART_TASKS = ['tiny', 'fix', 'feature', 'ui', 'research', 'review', 'audit', 'other'] as const
export const SMART_TUNED: SmartTunedKind[] = ['ponytail', 'model', 'effort', 'loop', 'question']
export const SMART_MODES: SmartMode[] = ['learn', 'fixed', 'off']
/** Values a per-task rule may hold. Question has none: its pick is the option marked Recommended, else the first. */
export const TUNE_OPTIONS: Record<SmartTunedKind, readonly string[]> = {
  ponytail: ['off', 'lite', 'full', 'ultra'],
  model: ['haiku', 'sonnet', 'opus', 'fable'],
  effort: ['low', 'medium', 'high', 'xhigh', 'max'],
  loop: ['turn', 'goal', 'autopilot', 'timer', 'proactive'],
  question: [],
}
/** Built-in ponytail level per task. Copied from claude-mods smart-select/hooks/smart.ts RULE: keep in step. */
export const PONYTAIL_RULE: Record<string, string> = { tiny: 'ultra', fix: 'full', feature: 'full', ui: 'lite', research: 'off', review: 'lite', audit: 'lite', other: 'full' }
export const MIN_N = 5
export const MARGIN = 0.15
export const MIN_N_RANGE = [1, 50] as const
export const MARGIN_RANGE = [0, 0.5] as const

/** One kind's tuning with the defaults filled in. */
export function tuneOf(s: SmartSettings | undefined, kind: SmartTunedKind) {
  const k = s?.kinds?.[kind]
  return { mode: k?.mode ?? 'learn' as SmartMode, rules: k?.rules ?? {}, minN: s?.minN ?? MIN_N, margin: s?.margin ?? MARGIN }
}

/** One change from the Live page. value null clears a task's rule; reset with a kind clears that kind, without one clears everything. */
export type SmartSet = { kind?: SmartTunedKind; task?: string; mode?: SmartMode; value?: string | null; minN?: number; margin?: number; reset?: boolean }

const isKind = (k: unknown): k is SmartTunedKind => SMART_TUNED.includes(k as SmartTunedKind)
const isTask = (t: unknown): t is string => (SMART_TASKS as readonly string[]).includes(t as string)
const inRange = (n: unknown, [lo, hi]: readonly [number, number]) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi

/** The settings after one change; a change with a bad kind, task, value or number leaves them as they were. */
export function applySmartSet(s: SmartSettings, c: SmartSet, now = Date.now()): SmartSettings {
  if (c.reset) {
    if (c.kind === undefined) return { updatedAt: now }
    if (!isKind(c.kind)) return s
    const kinds = { ...s.kinds }
    delete kinds[c.kind]
    return { ...s, kinds, updatedAt: now }
  }
  let out: SmartSettings = s
  if (c.minN !== undefined) { if (!inRange(c.minN, MIN_N_RANGE) || !Number.isInteger(c.minN)) return s; out = { ...out, minN: c.minN } }
  if (c.margin !== undefined) { if (!inRange(c.margin, MARGIN_RANGE)) return s; out = { ...out, margin: Math.round(c.margin * 100) / 100 } }
  if (c.mode !== undefined || c.task !== undefined) {
    if (!isKind(c.kind)) return s
    const cur = { ...out.kinds?.[c.kind] }
    if (c.mode !== undefined) { if (!SMART_MODES.includes(c.mode)) return s; cur.mode = c.mode }
    if (c.task !== undefined) {
      if (!isTask(c.task)) return s
      const rules = { ...cur.rules }
      if (c.value === null || c.value === undefined) delete rules[c.task]
      else if (TUNE_OPTIONS[c.kind].includes(c.value)) rules[c.task] = c.value
      else return s
      cur.rules = rules
    }
    out = { ...out, kinds: { ...out.kinds, [c.kind]: cur } }
  }
  return out === s ? s : { ...out, updatedAt: now }
}

/** A settings file as read from disk: unknown kinds, tasks and values and out-of-range numbers are dropped. */
export function cleanSettings(raw: unknown): SmartSettings {
  const r = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const out: SmartSettings = {}
  if (inRange(r.minN, MIN_N_RANGE) && Number.isInteger(r.minN)) out.minN = r.minN as number
  if (inRange(r.margin, MARGIN_RANGE)) out.margin = r.margin as number
  if (typeof r.updatedAt === 'number') out.updatedAt = r.updatedAt
  const kinds = r.kinds && typeof r.kinds === 'object' ? r.kinds as Record<string, unknown> : {}
  for (const kind of SMART_TUNED) {
    const k = kinds[kind] && typeof kinds[kind] === 'object' ? kinds[kind] as Record<string, unknown> : undefined
    if (!k) continue
    const mode = SMART_MODES.includes(k.mode as SmartMode) ? k.mode as SmartMode : undefined
    const rules: Record<string, string> = {}
    const raws = k.rules && typeof k.rules === 'object' ? k.rules as Record<string, unknown> : {}
    for (const t of SMART_TASKS) if (typeof raws[t] === 'string' && TUNE_OPTIONS[kind].includes(raws[t] as string)) rules[t] = raws[t] as string
    if (mode || Object.keys(rules).length) (out.kinds ??= {})[kind] = { ...(mode ? { mode } : {}), ...(Object.keys(rules).length ? { rules } : {}) }
  }
  return out
}
