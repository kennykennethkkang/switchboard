import type { SmartMode, SmartPickRow, SmartSettings, SmartState, SmartTunedKind } from './hub-types'
import { laplace } from './smart'
import { roleBounds } from '../../extension/src/hub/pick-run'
import { smartPick, statsOf } from '../../extension/src/hub/smart-pick'
import { MARGIN, MARGIN_RANGE, MIN_N, MIN_N_RANGE, PONYTAIL_RULE, SMART_MODES, SMART_TASKS, SMART_TUNED, TUNE_OPTIONS, applySmartSet, tuneOf, type SmartSet } from '../../extension/src/hub/smart-tune'

export { MARGIN_RANGE, MIN_N_RANGE, SMART_MODES, SMART_TASKS, SMART_TUNED, TUNE_OPTIONS, applySmartSet, tuneOf }
export type { SmartSet }

type Rate = SmartState['rates'][number]
export type StepId = 'prompt' | 'task' | 'base' | 'check' | 'applied' | 'ledger' | 'judged' | 'table'
/** Same states as FlowSteps. */
export type Step = { id: StepId; title: string; detail: string; state: 'done' | 'now' | 'next' | 'skip' | 'bad'; note?: string }

export const REACH = 'Changes reach running chats at their next pick and new chats at start.'

/** label; short: one line for the mode list; about: what the kind is; what: the Applied step word; aside: what happens with Off. */
export const KINDS: Record<SmartTunedKind, { label: string; short: string; about: string; what: string; aside: string }> = {
  ponytail: { label: 'Ponytail', short: 'How small Claude keeps a code change: off, lite, full or ultra', about: 'The built-in level comes from the task: ultra for tiny, full for fixes and features, lite for UI, review and audit, off for research.', what: 'Ponytail level', aside: 'the chat keeps its own ponytail level' },
  model: { label: 'Model', short: 'Which Claude model a chat Switchboard starts runs on', about: "For chats Switchboard starts (New chat, To-do runs). Hand values are kept inside each role's floor and ceiling. Subagent spawns keep their agent file's model but follow the mode and thresholds.", what: 'Model', aside: "Switchboard's own pick from difficulty and role stands, nothing learned" },
  effort: { label: 'Effort', short: 'How long the model thinks before it answers, low to max', about: "For chats Switchboard starts (New chat, To-do runs). Hand values are kept inside each role's floor and ceiling. Subagent spawns keep their agent file's model but follow the mode and thresholds.", what: 'Effort', aside: "Switchboard's own pick from difficulty and role stands, nothing learned" },
  loop: { label: 'Loop', short: 'How a chat keeps going: each turn, to a goal, on a timer, or on its own', about: 'How a chat keeps going: turn, goal, timer or proactive. The built-in reads it from the words of the prompt.', what: 'Loop mode', aside: 'Auto still reads the loop from the words, nothing learned' },
  question: { label: 'Question', short: 'Which answer Smart marks first when Claude asks you a question', about: 'The option Smart marks on a question: Recommended, else the first, moved by learning. Mode only, no per-task values.', what: 'Marked', aside: 'no option is marked' },
}

export const MODE_TEXT: Record<SmartMode, string> = {
  learn: 'Starts from the rule (yours, else the built-in) and moves to another option once it clears the thresholds.',
  fixed: 'Always the rule. Learning never moves it.',
  off: "Smart select steps aside: Switchboard's own default stands, your per-task values are ignored and no picks are logged.",
}

const AUTO: Record<Exclude<SmartTunedKind, 'ponytail'>, string> = { model: 'Auto (difficulty and role)', effort: 'Auto (difficulty and role)', loop: 'Auto (from the words)', question: 'Recommended, else the first' }

export const builtIn = (kind: SmartTunedKind, task: string) => kind === 'ponytail' ? PONYTAIL_RULE[task] ?? PONYTAIL_RULE.other : AUTO[kind]
/** The blank option in a rule select. */
export const builtInShort = (kind: SmartTunedKind, task: string) => kind === 'ponytail' ? `Built-in: ${builtIn(kind, task)}` : 'Auto'

/** The rule a pick starts from; value is undefined when the built-in is Auto. */
export function baseOf(s: SmartSettings | undefined, kind: SmartTunedKind, task: string): { value?: string; label: string; yours: boolean } {
  const rule = tuneOf(s, kind).rules[task]
  if (rule) return { value: rule, label: rule, yours: true }
  return { value: kind === 'ponytail' ? builtIn(kind, task) : undefined, label: builtIn(kind, task), yours: false }
}

/** The overview's one line per kind: your per-task values, else the built-in. */
export function rulesLine(s: SmartSettings | undefined, kind: SmartTunedKind) {
  if (!TUNE_OPTIONS[kind].length) return 'No per-task values: Recommended, else the first'
  const set = Object.entries(tuneOf(s, kind).rules)
  return set.length ? `Yours: ${set.map(([t, v]) => `${taskName(t)} ${v}`).join(', ')}; built-in for the rest` : `Built-in for all ${SMART_TASKS.length} tasks`
}

/** The top line of All settings, for a glance: what differs from the defaults. */
export function settingsLine(s: SmartSettings | undefined) {
  const kinds = SMART_TUNED.flatMap(k => {
    const t = tuneOf(s, k), n = Object.keys(t.rules).length
    const bits = [t.mode !== 'learn' ? t.mode : '', n ? `your value for ${n} ${n === 1 ? 'task' : 'tasks'}` : ''].filter(Boolean)
    return bits.length ? [`${KINDS[k].label} ${bits.join(', ')}`] : []
  })
  const t = tuneOf(s, 'ponytail')
  const all = [...kinds, ...(t.minN !== MIN_N || t.margin !== MARGIN ? ['learning thresholds'] : [])]
  return all.length ? `Changed from the defaults: ${all.join('; ')}.` : 'Every kind learns from the built-in values. Nothing needs changing.'
}

/** Task as a row label: ui reads UI. */
export const taskName = (t: string) => t === 'ui' ? 'UI' : t.charAt(0).toUpperCase() + t.slice(1)
export const pts = (margin: number) => Math.round(margin * 100)
export const pct = (x: number) => `${Math.round(x * 100)}%`
export const thresholdText = (minN: number, margin: number) => `An option replaces the rule once it has ${minN} judged ${minN === 1 ? 'pick' : 'picks'} and a kept rate ${pts(margin)} points above the rule's.`

// Model and effort as smartRun treats the chats Switchboard starts (lead role): the rule kept inside the role's floor and ceiling,
// learned picks offered from the floor up to the rule or opus and high, whichever is higher.
const SOFT = { model: 'opus', effort: 'high' } as const
const bounded = (kind: string): kind is 'model' | 'effort' => kind === 'model' || kind === 'effort'
const span = (kind: 'model' | 'effort') => { const all = TUNE_OPTIONS[kind]; return { all, lohi: roleBounds()[kind].map(v => all.indexOf(v)) } }
/** A model or effort value moved into the lead role's range; other kinds as given. */
export function inRole(kind: string, v: string | undefined) {
  if (v === undefined || !bounded(kind)) return v
  const { all, lohi: [lo, hi] } = span(kind)
  return all[Math.max(lo, Math.min(all.indexOf(v), hi))]
}
function offered(kind: string, base: string | undefined, rows: Rate[]): string[] {
  if (bounded(kind)) {
    const { all, lohi: [lo, hi] } = span(kind)
    return all.slice(lo, Math.max(all.indexOf(base ?? ''), Math.min(all.indexOf(SOFT[kind]), hi)) + 1)
  }
  const all = TUNE_OPTIONS[kind as SmartTunedKind] ?? []
  return all.length ? [...all] : rows.map(r => r.pick)
}

/** smartPick from extension/src/hub/smart-pick.ts over the options the runtime offers, with the tuned thresholds. */
export function learnedCheck(rates: Rate[], kind: string, task: string, rule: string | undefined, minN: number, margin: number) {
  const base = inRole(kind, rule)
  const rows = rates.filter(r => r.kind === kind && r.task === task)
  const baseRate = laplace(rows.find(r => r.pick === base) ?? { n: 0, useful: 0 })
  const bar = baseRate + margin
  const opts = offered(kind, base, rows)
  // the hub's smartPick takes the later of two equal rates, the ponytail mod the earlier, so ponytail goes in reversed
  const p = smartPick(kind, task, base ?? '', kind === 'ponytail' ? [...opts].reverse() : opts, statsOf(rows), { minN, margin }).pick
  const best = p !== base ? rows.find(r => r.pick === p) : undefined
  const others = rows.filter(r => r.pick !== base && opts.includes(r.pick)).sort((a, b) => laplace(b) - laplace(a) || b.n - a.n)
  return { baseRate, bar, best, nearest: best ?? others[0], outOfRange: rows.some(r => r.pick !== base && !opts.includes(r.pick)) }
}

export function checkText(c: ReturnType<typeof learnedCheck>, minN: number, margin: number) {
  const head = `Bar ${pct(c.bar)}: the rule's ${pct(c.baseRate)} plus ${pts(margin)}.`
  const n = c.nearest
  if (!n) return `${head} No other option${c.outOfRange ? ' in range' : ''} judged yet.`
  if (c.best) return `${head} ${n.pick} clears it at ${pct(laplace(n))} over ${n.n} judged.`
  if (n.n < minN) return `${head} ${n.pick} has ${n.n} of ${minN} judged picks.`
  return `${head} ${n.pick} is at ${pct(laplace(n))}.`
}

/** What the next pick for this kind and task would be under these settings. Auto kinds without a rule show Auto: their base is chosen per chat. */
export function effectivePick(rates: Rate[], s: SmartSettings | undefined, kind: SmartTunedKind, task: string): { value: string; source: 'rule' | 'built-in' | 'learned' | 'off' } {
  const t = tuneOf(s, kind)
  if (t.mode === 'off') return { value: 'left alone', source: 'off' }
  const b = baseOf(s, kind, task)
  if (t.mode === 'learn' && b.value) {
    const c = learnedCheck(rates, kind, task, b.value, t.minN, t.margin)
    if (c.best) return { value: c.best.pick, source: 'learned' }
  }
  const v = inRole(kind, b.value)
  return { value: v !== b.value ? `${v}: your ${b.value} is outside the lead role's range` : b.label, source: b.yours ? 'rule' : 'built-in' }
}

/** A change made here until the hub's copy is newer: a hub reply for an older click cannot undo a newer one. */
export const shownSettings = (mine: SmartSettings | null, hub: SmartSettings = {}) => mine && (mine.updatedAt ?? 0) >= (hub.updatedAt ?? 0) ? mine : hub

export const newestPick = (picks: SmartPickRow[], kind: string) => picks.filter(p => p.kind === kind).sort((a, b) => b.at - a.at)[0] as SmartPickRow | undefined

const tableText = (rates: Rate[], kind: string, task: string) => {
  const rows = rates.filter(r => r.kind === kind && r.task === task && r.n > 0).sort((a, b) => laplace(b) - laplace(a)).slice(0, 3)
  return rows.length ? rows.map(r => `${r.pick} kept ${r.useful} of ${r.n}`).join('; ') : 'No judged picks for this task yet'
}

/** The diagram for one kind: the path of its newest pick, with the base, thresholds and next pick from the current settings. */
export function smartFlow(smart: SmartState, s: SmartSettings | undefined, kind: SmartTunedKind) {
  const t = tuneOf(s, kind)
  const K = KINDS[kind]
  const off = t.mode === 'off'
  const pick = newestPick(smart.picks, kind)
  const task = pick?.task ?? 'other'
  const learned = !!pick?.why.startsWith('learned:')
  const base = baseOf(s, kind, task)
  const ruleBase = base.value ?? (pick && !learned ? pick.pick : undefined)
  const check = learnedCheck(smart.rates, kind, task, ruleBase, t.minN, t.margin)
  const role = pick && smart.picks.find(p => p.kind === 'role' && p.session === pick.session)
  const ran = (st: Step['state']): Step['state'] => off ? 'skip' : pick ? st : 'next'
  const switched = pick?.final && pick.final !== pick.pick ? `, switched by hand to ${pick.final}` : ''
  const next = effectivePick(smart.rates, s, kind, task)
  const steps: Step[] = [
    { id: 'prompt', title: 'Prompt or spawn', state: pick || off ? 'done' : 'next', detail: pick && !off ? pick.title ?? 'A chat' : 'A chat starts or a role spawns', note: role && !off ? `Role ${role.pick}, record only` : undefined },
    { id: 'task', title: 'Task label', state: ran('done'), detail: off ? 'Not read' : pick ? `Labeled ${task}` : 'One of 8 tasks' },
    { id: 'base', title: 'Base pick', state: ran('done'), detail: off ? 'Not used' : `${base.label}, ${base.yours ? 'your rule' : 'built-in'}`, note: !off && !base.value && pick && !learned ? `Auto chose ${pick.pick}` : undefined },
    { id: 'check', title: 'Learned check', state: off || t.mode === 'fixed' ? 'skip' : pick ? 'done' : 'next', detail: off ? 'Not run' : t.mode === 'fixed' ? 'Fixed: the rule is never moved' : checkText(check, t.minN, t.margin), note: t.mode === 'learn' && pick ? (learned ? 'Moved off the rule' : 'Held at the rule') : undefined },
    { id: 'applied', title: 'Applied', state: off || pick ? 'done' : 'next', detail: off ? `Smart select steps aside: ${K.aside}` : pick ? `${K.what} ${pick.pick}${switched}` : K.what, note: !off && pick ? pick.why : undefined },
    { id: 'ledger', title: 'Ledger row', state: ran('done'), detail: off ? 'No row logged' : `${task}, ${pick?.pick ?? 'the pick'} and why` },
    { id: 'judged', title: 'Judged at chat end', state: off ? 'skip' : !pick ? 'next' : pick.verdict === 'useful' ? 'done' : pick.verdict === 'not' ? 'bad' : 'now', detail: 'Approved, sent back, switched by hand, or done-check', note: off || !pick ? undefined : pick.verdict === 'useful' ? 'Kept' : pick.verdict === 'not' ? 'Not kept' : 'Waiting for the chat to end' },
    { id: 'table', title: 'Learned table', state: off ? 'skip' : pick && pick.verdict !== 'pending' ? 'done' : 'next', detail: off ? 'Not updated' : tableText(smart.rates, kind, task) },
  ]
  // Auto bases are chosen per chat, so learning is named against the newest one
  const moved = t.mode !== 'learn' || base.value ? '' : ruleBase && check.best ? `; learning moves ${ruleBase} to ${check.best.pick} when offered` : '; learning can move it'
  const loop = off ? `Off: no ${K.label.toLowerCase()} picks are made or logged` : `Next ${task} pick: ${next.value}${next.source === 'learned' ? ', learned' : next.source === 'rule' ? ', your rule' : moved}`
  return { pick, task, lit: pick && !off ? task : undefined, off, steps, loop }
}
