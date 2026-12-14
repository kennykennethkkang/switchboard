/** The tests, CI and usage-limit cards' words, from hub data alone. */
import type { ChatProgress, CiRun, Limit, TestRun } from './hub-types'
import { resetAt, resetText } from './limits'

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
export const FAILED = new Set(['failure', 'timed_out', 'startup_failure'])

export function testsLine(t: TestRun): string {
  const first = t.first ? `, first: ${t.first}` : ''
  if (t.failed && t.total) return `The last test run failed ${t.failed} of ${t.total}${first}.`
  if (t.failed) return `The last test run had ${plural(t.failed, 'failure')}${first}.`
  return `The last test run failed${first}.`
}

/** What Send to chat sends. */
export const testsPrompt = (t: TestRun) => [`The last test run failed: ${t.command}`, ...(t.tail?.length ? [t.tail.join('\n')] : []), 'Fix the failing tests and run them again.'].join('\n\n')

export const ciState = (c: CiRun) => c.status !== 'completed' ? 'running' : FAILED.has(c.conclusion ?? '') ? 'failed' : c.conclusion === 'success' ? 'passed' : 'other'

export function ciLine(c: CiRun): string {
  const on = (verb: string) => `${c.workflow} ${verb} on ${c.sha}`
  const s = ciState(c)
  if (s === 'running') {
    const done = c.jobs.filter(j => j.status === 'completed').length
    return `${on('is running')}${c.jobs.length ? `: ${done} of ${plural(c.jobs.length, 'job')} done` : ''}.`
  }
  if (s === 'passed') return `${on('passed')}, all ${plural(c.jobs.length, 'job')} green.`
  if (s === 'other') return `${on(`ended ${c.conclusion ?? c.status}`)}.`
  const bad = c.jobs.find(j => FAILED.has(j.conclusion ?? ''))
  return bad ? `${on('failed')}: ${bad.name} broke${bad.step ? ` at "${bad.step}"` : ''}. Re-run the failed jobs, or ask the chat to fix it.` : `${on('failed')}.`
}

/** When the used-up limit resets, and who continues the chat then (hub-service.ts retries when Auto resume is on, unless Claude Code's own auto-continue is). */
export function limitLine(limits: Limit[], autoContinue: boolean, now = Date.now(), autoResume = true, codex = false): string {
  const at = Math.max(...limits.filter(l => l.percentUsed >= 100).map(l => resetAt(l.resetsAt) ?? NaN).filter(Number.isFinite))
  const when = Number.isFinite(at) ? `Resets ${resetText(at, now)}. ` : ''
  // Codex has no auto-continue setting of its own.
  return when + (autoContinue && !codex ? 'Auto-continue is on, so Claude Code picks it up then.'
    : autoResume ? `${codex ? '' : 'Auto-continue is off; '}Switchboard sends it again a minute after${when ? '' : ' the reset'}.`
    : 'Auto resume is off; send the chat a message after the reset to go on.')
}

/** Card note parts from the newer hook events: a compaction, the last auto-mode denial, the rule files loaded. */
export function hookNotes(p: Pick<ChatProgress, 'compacted' | 'denied' | 'rules'>): string[] {
  const d = p.denied
  return [
    p.compacted ? `Context compacted (${p.compacted.trigger})` : '',
    d ? ['Denied:', d.tool, d.target, d.reason && `(${d.reason})`].filter(Boolean).join(' ') : '',
    p.rules?.length ? `${p.rules.length} rule file${p.rules.length > 1 ? 's' : ''} loaded: ${p.rules.join(', ')}` : '',
  ].filter(Boolean)
}
