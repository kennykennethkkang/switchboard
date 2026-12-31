import type { Result, Shell } from './handoff'
import type { Summary, Task } from './handoff-note'
import type { Target } from './hub'
import type { Hold, HubPause, Window } from './limits'
import type { Run } from './model'

export const agentCache = new Map<string, { mtimeMs: number; model?: string }>()
// This chat's subagent runs, in the order they ended. ponytail: in memory, so a mod reload forgets the chain.
export const runs: Run[] = []
export const live = new Map<string, { role: string; brief: string; model: string; files: Set<string>; appended: Set<string>; smartKey?: string }>()
export const company: { at: number; paused: boolean; budgets: Record<string, number>; smart: boolean; codexFirst: boolean; advanced: Record<string, boolean>; limit?: HubPause; windows: Window[]; codexWindows: Window[]; pauseAt?: number | null; pauseAtFiveHour?: number; resumed: Record<string, number> } = { at: -Infinity, paused: false, budgets: {}, smart: true, codexFirst: true, advanced: {}, windows: [], codexWindows: [], resumed: {} }
export const held: { id?: string; hold?: Hold; resumedAt?: number } = {}
export const feed: {
  targets: Target[]; foundAt: number; lastLive: number; compactAt?: number; handedOff?: string; prompt?: string; ask?: string; requests: string[]; errors: string[]
  file?: string; plan?: string; brief?: string; tasks: Map<string, Task>; shells: Map<string, Shell>; results: Result[]; summary?: Summary
  // Subagents TaskStop cut off since the last request.
  stopped: string[]
  // The closing Approve question is on screen, or closed with no answer.
  approval?: boolean
  // The user picked Approve and no new work has started since.
  approved?: boolean
  // Stopped from Switchboard: the notices of background jobs that ended since, until the next turn starts.
  halted?: string[]
  // The main chat's running turn.
  turn?: string
  restored?: string; pausing?: number; freshNote?: string; nudge?: { n: number; tasks: string }
} = { targets: [], foundAt: -Infinity, lastLive: -Infinity, tasks: new Map(), requests: [], errors: [], shells: new Map(), results: [], stopped: [] }
export const ind: { at: number; flags: Record<string, unknown> } = { at: -Infinity, flags: {} }
// onAt of the rounds already stopped, and of flags this chat ended itself (the file can lag the hub).
export const indStopped = new Map<string, number>()
export const indDone = new Map<string, number>()

// Reassigned values live here so every file reads and writes the same one.
export const st = {
  measured: [] as Window[],
  holdBusy: false,
  activeAt: -Infinity,
  quietTicks: 0,
  lastAnswer: '',
  polling: false,
  // A Stop is ending what ran; a waiting message may have started the next turn already.
  halting: false,
  // The commands a Stop cut, to end once the turn is over.
  cutShells: [] as string[],
  // Cuts off each call a Code Mode script waits for.
  scriptCalls: new Set<() => void>(),
  // Set from a Stop until the stopped reply's scripts are gone: the mark that says so.
  clearing: '',
  // A command or an image alone starts its turn with no text, as a script's end does.
  bare: false,
  // How many message-box prompts Claude Code holds until the turn ends.
  boxed: 0,
  handingOff: undefined as Promise<void> | undefined,
  handoffFailedAt: undefined as number | undefined,
  // A turn an API error cut off while a loop runs: when to try again.
  cut: undefined as { tries: number; due: number; rest?: true; /** The run is stopping: what to say in place of "the loop is still on", unless a new time was set since. */ wrap?: string; setAt?: number } | undefined,
  // Loop rounds in a row that ended within seconds, and when the last one went out.
  spin: { at: 0, n: 0, rests: 0 },
  // Stop notices from the inbox, shown on the lead's next tool call (feed.ts midTurnNote).
  notes: [] as string[],
  // When a Codex job in this chat last stopped on Codex's usage limit.
  codexLimitAt: undefined as number | undefined,
}
