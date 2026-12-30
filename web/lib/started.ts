/** Whether a chat Kenneth just started has reached the list yet. */
import type { ChatRow } from './hub-types'

/** What was asked for: known holds the chats that were there before, path the folder ('' when a repo is still being made). */
export type Start = { at: number; n: number; known: string[]; path: string }

// A chat asked for in a worktree starts in the project once that worktree is gone.
const project = (path: string) => path.replace(/[\\/]\.claude[\\/]worktrees[\\/].*$/, '')
const under = (cwd: string, path: string) => !path || cwd === path || (cwd.startsWith(path) && /[\\/]/.test(cwd[path.length]))

/** The chats that came since, at most as many as were started. Autopilot can start a to-do chat in the same folder at the same time. */
export const arrived = <C extends Pick<ChatRow, 'sessionId' | 'cwd' | 'name'>>(s: Start, chats: C[]) =>
  chats.filter(c => !s.known.includes(c.sessionId) && under(c.cwd, project(s.path)) && !/^To-do \d+:/.test(c.name ?? '')).slice(0, s.n)

export const SLOW_MS = 20_000
export function startText(s: Start, names: string[], now: number, problem?: string): string {
  if (names.length >= s.n) return s.n === 1 ? `Started: ${names[0]}` : `Started ${s.n} chats`
  if (problem) return `Not started: ${problem}`
  if (names.length) return `Started ${names.length} of ${s.n} chats`
  if (now - s.at >= SLOW_MS) return 'Still starting. It shows in Chats when it is ready.'
  return s.n === 1 ? 'Starting your chat' : `Starting ${s.n} chats`
}
