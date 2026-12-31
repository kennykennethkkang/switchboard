import type { EngineInterface } from 'claude-code'
import { readCompany } from './company'
import { poll, start } from './feed'
import { OWN, restoreFeed } from './handoff'
import { post, tellDropped } from './hub'
import { company, feed, held, st } from './state'

// Usage hold: owned here, so a chat pauses near the limit and resumes after the reset with no Switchboard window open.
export type Window = { kind: string; percentUsed: number; resetsAt?: string | number }
export type Hold = { kind: string; percent: number; resetsAt: number; mid?: boolean }
export type HubPause = { kind?: unknown; percent?: unknown; resumeAt?: unknown }
// Digits under 1e12 are seconds (Codex rollouts write resets_at so), as in Switchboard's resetMs.
export const msOf = (r?: string | number) => (typeof r === 'number' ? r : !r ? NaN : /^\d+(\.\d+)?$/.test(r.trim()) ? (Number(r) < 1e12 ? Number(r) * 1000 : Number(r)) : Date.parse(r))
export const kindText = (k: string) => k.replace(/_/g, '-')
/** The fullest window at its % or over: five (95 by default) for the 5-hour one, pauseAt (99, null off) for the rest; a lower pauseAt with no five holds both. One past its reset, or resumed by hand up to a time, counts as empty. */
export function overLimit(windows: Window[], pauseAt: number | null | undefined, now: number, resumed: Record<string, number> = {}, five?: number): Hold | undefined {
  if (pauseAt === null) return undefined
  const rest = pauseAt ?? 99, hours = five ?? Math.min(95, rest)
  const w = windows.filter(l => l.percentUsed >= (l.kind === 'five_hour' ? hours : rest) && msOf(l.resetsAt) > Math.max(now, resumed[l.kind] ?? -Infinity)).sort((a, b) => b.percentUsed - a.percentUsed)[0]
  return w && { kind: w.kind, percent: Math.floor(w.percentUsed), resetsAt: msOf(w.resetsAt) }
}
/** The fullest five_hour window not yet past its reset, in percent; 0 with none, so the gate fails open. */
export const fiveHour = (windows: Window[], now: number) => Math.max(0, ...windows.filter(w => w.kind === 'five_hour' && !(msOf(w.resetsAt) <= now)).map(w => w.percentUsed))
/** The hub's pause from limits.json, until its resumeAt: a window that closed never lifts it, so the time does. */
export const hubHold = (p: HubPause | undefined, now: number): Hold | undefined => {
  if (!p) return undefined
  const resetsAt = typeof p.resumeAt === 'number' ? p.resumeAt : Number.MAX_SAFE_INTEGER
  return resetsAt > now ? { kind: typeof p.kind === 'string' ? p.kind : 'usage', percent: typeof p.percent === 'number' ? p.percent : 99, resetsAt } : undefined
}
export function untilText(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  return h ? `${h}h ${m}m` : m ? `${m}m` : `${s}s`
}
export const holdLine = (h: Hold, now: number) => `Paused: ${kindText(h.kind)} limit at ${h.percent}%, resumes in ${untilText(h.resetsAt - now)}`
export const holdDenial = (h: Hold, now: number) => `Paused by usage-meter: ${kindText(h.kind)} usage at ${h.percent}%. Stop here; this chat resumes by itself when the limit resets, in ${untilText(h.resetsAt - now)}.`
// Switchboard's two resume prompts: after a pause, and after a chat ran into the limit itself.
const HUB_RESUME = /^(?:Usage limit reset\. Continue where you stopped|Switchboard: the usage limit reset\. Continue where you left off)/
const RESUME_DEDUP_MS = 30 * 60_000
const STALE_HOLD_MS = 24 * 3_600_000
// A hold that starts this soon after a tool call, prompt or turn end cut work off, even with no call denied.
export const RECENT_MS = 10 * 60_000
export async function noteActive($: EngineInterface) {
  st.activeAt = await Promise.resolve().then(() => $.clock.now()).catch(() => st.activeAt)
  st.quietTicks = 0
}
export async function loadHold($: EngineInterface) {
  const id = await $.session.id()
  if (held.id === id) return
  const kept = (await Promise.resolve().then(() => $.store.get(holdKey(id))).catch(() => undefined)) as Hold | undefined
  // A chat reopened long after its reset is new work, not a pause to carry on from.
  const hold = kept && (await $.clock.now()) - kept.resetsAt < STALE_HOLD_MS ? kept : undefined
  // A denied call and the tick can both load it: the second must not undo what the first changed.
  if (held.id === id) return
  Object.assign(held, { id, hold, resumedAt: undefined })
  if (kept && !hold) await saveHold($)
}
/** One key per chat: every chat shares the store, and one key for all kept only the last chat's hold over a restart. */
const holdKey = (id: string) => `hold:${id}`
export function saveHold($: EngineInterface) {
  const key = holdKey(held.id ?? ''), hold = held.hold
  return Promise.resolve().then(() => (hold ? $.store.set(key, hold) : $.store.delete(key))).catch(() => undefined)
}
export async function postHold($: EngineInterface) { return post($, { kind: 'hold', sessionId: held.id, hold: held.hold ?? null }).catch(() => undefined) }
export async function liftHold($: EngineInterface, now: number) {
  held.hold = undefined
  held.resumedAt = now
  // The cached limits.json may still hold the pause just lifted; reread it next tick.
  company.at = -Infinity
  await saveHold($)
  await $.ui.status(undefined)
  await postHold($)
}
/** Switchboard's resume prompt starts the turn, so the hold owes none. False when this chat sent its own just before: one turn, not two. */
export async function takeResume($: EngineInterface, text: string) {
  if (!HUB_RESUME.test(text)) return true
  await loadHold($)
  const now = await $.clock.now()
  if (held.resumedAt !== undefined && now - held.resumedAt < RESUME_DEDUP_MS) return false
  if (held.hold) await liftHold($, now)
  return true
}
/** The limit cut this chat off after its last resume: Switchboard's next resume prompt is no double. */
export function cutAgain() { held.resumedAt = undefined }
/** A resume prompt that never went in is no double either, so Send again gets through. */
export function resumeDropped(text: string) { if (HUB_RESUME.test(text)) cutAgain() }
export const resumeText = (step?: string) => `${OWN}usage limit reset. Carry on from where you stopped${step ? `: ${step}` : ''}. Resume any subagents cut off with SendMessage.`
/** Every poll, idle or not: starts the hold, keeps its status line, and after the reset lifts it with one prompt if it cut work off. */
export async function holdTick($: EngineInterface) {
  if (st.holdBusy) return
  st.holdBusy = true
  try {
    await loadHold($)
    const now = await $.clock.now()
    const c = await readCompany($)
    const due = overLimit([...st.measured, ...c.windows], c.pauseAt, now, c.resumed, c.pauseAtFiveHour) ?? hubHold(c.limit, now)
    if (due) await restoreFeed($).catch(() => undefined)
    // Read after the last wait: a call denied meanwhile set mid.
    const was = held.hold
    if (due) {
      const busy = was ? was.mid : now - st.activeAt < RECENT_MS || feed.shells.size > 0 || [...feed.tasks.values()].some(t => t.status === 'in_progress')
      held.hold = was && was.resetsAt >= due.resetsAt && was.resetsAt > (c.resumed[was.kind] ?? -Infinity) ? was : { ...due, ...(busy ? { mid: true } : {}) }
      if (held.hold !== was) { await saveHold($); await postHold($) }
      await $.ui.status(holdLine(held.hold, now))
      return
    }
    if (!was) return
    await liftHold($, now)
    await restoreFeed($).catch(() => undefined)
    // A stopped chat waits for its next message, not for the reset.
    if (!was.mid || feed.halted) {
      // Nothing sent, so Switchboard's own resume prompt is not a second one.
      held.resumedAt = undefined
      return void (await $.ui.toast('Usage limit reset: unpaused'))
    }
    const step = [...feed.tasks.values()].find(t => t.status === 'in_progress')?.subject ?? feed.prompt
    const text = resumeText(step)
    const { drop } = await $.prompt.submit({ text })
    await $.ui.toast(drop === undefined ? 'Resumed: limit reset' : `Limit reset, not resumed: ${await tellDropped($, text, drop)}`)
  } finally { st.holdBusy = false }
}
/** The denial while held; a denied call means the chat was mid-work, so it gets the resume prompt. */
export async function heldNow($: EngineInterface) {
  await loadHold($)
  const now = await $.clock.now()
  const h = held.hold
  if (!h || h.resetsAt <= now) return undefined
  if (!h.mid) { held.hold = { ...h, mid: true }; await saveHold($) }
  return holdDenial(h, now)
}
/** Held and not past the reset: nothing here may start a turn, since the hold denies its every call. */
export async function holding($: EngineInterface) {
  await loadHold($)
  return held.hold !== undefined && held.hold.resetsAt > (await $.clock.now())
}
