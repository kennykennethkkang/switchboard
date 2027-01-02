/** How a Plan item runs: New chat's options as a form, as the item's saved opts, as what Start sends, and as the row's short line. */
import type { When } from './plan-when'
import type { AiId, TodoOpts } from './hub-types'
import { loopText, pickOf, type AutoLoop, type Every, type LoopChoice, type LoopPick } from './loop'
import { AI_NAME } from './main-ai'
import { EFFORTS, MODELS, runFields, type RunPicks } from './model-effort'
import { isNemotron, nemotronLabel, type NemotronRef } from './nemotron'

/** hours: '' runs until stopped; unset takes the time the message names. */
export type LoopForm = { loop: LoopChoice; doneWhen: string; every: string; repeat: string; hours?: string }
/** ai, picks and own unset: the main AI, the gear's Auto pick and the extension's own rule. box: in a container. */
export type PlanForm = LoopForm & { ai?: AiId; picks?: RunPicks; own?: boolean; box?: boolean; research?: boolean; /** The item's own checks, as typed: not the goal loop's doneWhen. */ checks?: string }
export const BLANK: PlanForm = { loop: 'auto', doneWhen: '', every: '30', repeat: '' }

type PlanDraft = { project: string; f: PlanForm; picked?: When; keep?: boolean; took?: string }
export function planDraft(raw: string): PlanDraft | undefined {
  try {
    const d: PlanDraft = JSON.parse(raw), { f, picked: w } = d
    if (typeof d.project !== 'string' || !['auto', 'turn', 'goal', 'timer', 'autopilot'].includes(f.loop)) return
    if (f.ai !== undefined && !['claude', 'codex', 'nemotron'].includes(f.ai)) return
    if ([f.doneWhen, f.every, f.repeat].some(x => typeof x !== 'string')) return
    if ([f.checks, f.hours, d.took, f.picks?.model, f.picks?.advisor, f.picks?.effort].some(x => x !== undefined && typeof x !== 'string')) return
    if ([f.own, f.box, f.research, d.keep, f.picks?.ultracode].some(x => x !== undefined && typeof x !== 'boolean')) return
    if (f.picks !== undefined && typeof f.picks.auto !== 'boolean') return
    if (w !== undefined && !(w.kind === 'queue' || w.kind === 'next' || (w.kind === 'after' && typeof w.id === 'string') ||
      (w.kind === 'time' && Number.isFinite(w.at)) || (w.kind === 'parked' && (w.at === undefined || Number.isFinite(w.at))))) return
    return d
  } catch { return undefined }
}

export const MAX_CHECKS = 5, MAX_CHECK = 200
/** One check per line, cut the way the store cuts them (the extension's todo.ts todoOpts). */
export const checkLines = (s = '') => s.split('\n').map(l => l.replace(/\s+/g, ' ').trim().slice(0, MAX_CHECK).trim()).filter(Boolean).slice(0, MAX_CHECKS)
export const checksText = (n: number) => `${n} ${n === 1 ? 'check' : 'checks'}`

/** The loop picked by hand; none for Auto and a single turn. */
export function handLoop(f: LoopForm, goal: string): LoopPick | undefined {
  if (f.loop === 'goal') return { mode: 'goal', ...(f.doneWhen.trim() ? { doneWhen: f.doneWhen.trim() } : {}) }
  if (f.loop === 'timer') return { mode: 'timer', everyMin: Number(f.every) as Every, text: (f.repeat.trim() || goal).slice(0, 500) }
  if (f.loop === 'autopilot') return { mode: 'autopilot', ...(f.hours ? { hours: Number(f.hours) } : {}) }
  return undefined
}

/** Auto's read for an item; a routine needs its own chat, so it stays one turn here. */
export const itemLoop = (read: AutoLoop): AutoLoop => read.mode === 'proactive' ? { ...read, mode: 'turn', why: 'a schedule is set up from New chat' } : read
export const loopFor = (f: LoopForm, read: AutoLoop, goal: string) => f.loop === 'auto' ? pickOf(itemLoop(read), goal) : handLoop(f, goal)

/** The opts an item keeps, defaults left out; none for a plain one. gear: the gear's Auto pick per task. */
export function optsOf(f: PlanForm, { ai, picks, gear, loop }: { ai: AiId; picks: RunPicks; gear: boolean; loop?: LoopPick }): TodoOpts | undefined {
  const { auto, ...run } = runFields(picks.auto && ai !== 'nemotron' ? { auto: true, advisor: picks.advisor } : picks, ai)
  const byHand = auto === false && !!(run.model || run.effort || run.ultracode)
  const opts: TodoOpts = {
    ...(ai !== 'claude' ? { ai } : {}), ...run,
    ...(auto !== undefined && (auto !== gear || byHand) ? { auto } : {}),
    ...(f.research ? { research: true } : {
      ...(f.own !== undefined ? { worktree: f.own } : {}),
      ...(f.box && ai === 'claude' ? { container: true } : {}),
      ...(loop ? { loop } : {}),
    }),
    ...(checkLines(f.checks).length ? { doneWhen: checkLines(f.checks).join('\n') } : {}),
  }
  return Object.keys(opts).length ? opts : undefined
}

/** A saved item in the form. No loop saved means one turn, so Auto does not read the text again. */
export function formOf(opts: TodoOpts = {}, text: string, gear: boolean): PlanForm {
  const { ai = 'claude', model, effort, ultracode, advisor, auto, loop } = opts, byHand = !!(model || effort || ultracode)
  return {
    ai, loop: loop?.mode ?? 'turn', doneWhen: loop?.doneWhen ?? '', every: String(loop?.everyMin ?? 30),
    repeat: loop?.text && loop.text !== text.trim().slice(0, 500) ? loop.text : '',
    ...(loop?.mode === 'autopilot' ? { hours: String(loop.hours ?? '') } : {}),
    ...(byHand || advisor || auto !== undefined ? { picks: { auto: auto ?? (byHand ? false : gear), model, effort, ultracode, advisor } } : {}),
    own: opts.worktree, box: opts.container, research: opts.research, checks: opts.doneWhen,
  }
}

export const modelName = (id: string) => [...MODELS.claude!, ...MODELS.codex!].find(([m]) => m === id)?.[1] ?? (isNemotron(id) ? nemotronLabel(id as NemotronRef) : id)
export const effortName = (e: string) => `${EFFORTS.find(([k]) => k === e)?.[1].toLowerCase()} effort`
const LOOP_NAME = { goal: 'Goal', autopilot: 'Autopilot', timer: 'Timer', turn: '' } as const
export const loopName = (p: LoopPick) => LOOP_NAME[p.mode] + loopText(p).replace(/^,/, '')

/** "Codex, high effort, Autopilot for 3 h, own branch"; empty for a plain item. */
export function optsLine(o: TodoOpts = {}): string {
  const line = [
    o.ai && o.ai !== 'claude' && AI_NAME[o.ai],
    o.model && modelName(o.model), o.effort && effortName(o.effort), o.ultracode && 'ultracode',
    o.auto === false && !o.model && !o.effort && !o.ultracode && 'default model',
    o.advisor && `${modelName(o.advisor)} advisor`,
    o.research && 'research', o.loop && loopName(o.loop),
    o.worktree === true && 'own branch', o.worktree === false && 'no own branch', o.container && 'in a container',
    o.doneWhen && checksText(checkLines(o.doneWhen).length),
  ].filter(Boolean).join(', ')
  return line && line[0].toUpperCase() + line.slice(1)
}

/** withAttached undone, so an edit shows the files as chips again. */
export function splitAttached(msg: string): { text: string; paths: string[] } {
  const m = /^(?:([\s\S]*?)\n\n)?Attached files:\n((?:- .+(?:\n|$))+)$/.exec(msg)
  return m ? { text: m[1] ?? '', paths: m[2].trim().split('\n').map(l => l.slice(2)) } : { text: msg, paths: [] }
}
