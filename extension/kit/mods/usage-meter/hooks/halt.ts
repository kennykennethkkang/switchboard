import type { EngineInterface } from 'claude-code'
import { liveAgents, restoreFeed, saveFeed } from './handoff'
import { homeDir, post } from './hub'
import { feed, st } from './state'

export const STOPPED = 'The chat is stopped.'
const ENDED = '/.claude/switchboard/scripts-ended'
// Code Mode runs scripts in order, so this one runs before any script of the next reply. No hook here hears what it does, so it leaves a mark.
const endScripts = (mark: string) => `const me = running().find(r => r.self).id; for (const r of running()) if (r.id < me) r.abort(); await $('echo ${mark} >> "$HOME${ENDED}"').nothrow()`

/** Stop, pressed in Switchboard: ends the turn, its command and the subagents. Claude Code refuses every message Switchboard sends after an Esc, but not after this. */
export async function halt($: EngineInterface) {
  const sessionId = await $.session.id()
  await restoreFeed($).catch(() => undefined)
  feed.halted ??= []
  st.clearing = `${sessionId}-${await $.clock.now()}`
  st.cut = undefined
  // Read before the abort: the next turn may start agents of its own.
  const turn = feed.turn, agents = await liveAgents($)
  if (turn) await $.turn.abort({ turnId: turn }).catch(() => undefined)
  for (let i = 0; turn && feed.turn === turn && i < 30; i++) await $.clock.sleep(100)
  if (turn && feed.turn === turn) {
    // An id a crash left behind fails the same way; without it the next stop goes through.
    feed.halted = feed.turn = undefined
    st.clearing = ''
    await post($, { kind: 'stop-failed', sessionId })
    return
  }
  // A Code Mode script outlives the turn that sent it: cut the call it waits for, then end it.
  for (const cut of st.scriptCalls) cut()
  void $.tool.call({ tool: 'REPL', code: endScripts(st.clearing), description: 'End the scripts of the stopped reply' } as never).catch(() => undefined)
  const ids = [...agents.map(a => a.id), ...st.cutShells.splice(0)]
  st.halting = true
  await Promise.all(ids.map(task_id => $.tool.call({ tool: 'TaskStop', task_id }).catch(() => undefined)))
  st.halting = false
  await saveFeed($).catch(() => undefined)
  // A message that waited for the turn's end has started the next one.
  await post($, { kind: 'stopped', sessionId, ...(feed.turn ? { next: true } : {}) })
}

/** While stopped, a background job that ends must not start the chat again: its notice waits for the next message. */
export async function holdNotice($: EngineInterface, text: string) {
  await restoreFeed($).catch(() => undefined)
  if (!feed.halted) return false
  feed.halted.push(text)
  await saveFeed($).catch(() => undefined)
  return true
}

/** The next message or turn ends the stop: the notices held meanwhile. */
export async function unhalt($: EngineInterface) {
  await restoreFeed($).catch(() => undefined)
  const kept = feed.halted
  if (!kept) return []
  feed.halted = undefined
  await saveFeed($).catch(() => undefined)
  return kept
}

/** Claude Code moves the command that ran at the stop to the background; halt ends it, since a call from here goes down with the turn. */
export function noteCutShell(result: unknown) {
  const r = (result ?? {}) as { backgroundTaskId?: unknown; backgroundedByTurnAbort?: unknown }
  if (feed.halted && r.backgroundedByTurnAbort === true && typeof r.backgroundTaskId === 'string') st.cutShells.push(r.backgroundTaskId)
}

/** Runs a script's call so that a Stop can cut it: answering first ends what still runs beneath. */
export async function cuttable<T>(run: Promise<T>): Promise<T | { deny: string }> {
  let cut = () => {}
  const stopped = new Promise<{ deny: string }>(done => { cut = () => done({ deny: STOPPED }) })
  st.scriptCalls.add(cut)
  try { return await Promise.race([run, stopped]) } finally { st.scriptCalls.delete(cut) }
}

/** Holds a script's call after a stop until the stopped reply's scripts are gone. One of theirs ends while it waits here. */
export async function scriptsGone($: EngineInterface, signal: AbortSignal) {
  const file = `${await homeDir($)}${ENDED}`
  let gone = false
  for (let i = 0; st.clearing && !gone && !signal.aborted && i < 175; i++) {
    gone = String(await $.fs.read(file).catch(() => '')).includes(st.clearing)
    if (!gone) await $.clock.sleep(200)
  }
  // Without the mark this is still an old script, up to 30 s each; past 2 minutes the mark is not coming.
  if (signal.aborted || (st.clearing && !gone && (await $.clock.now()) - Number(st.clearing.split('-').pop()) < 120_000)) return false
  st.clearing = ''
  return true
}
