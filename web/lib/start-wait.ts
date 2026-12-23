/** Wait on chat for a chat not started yet: which live chats it can wait on, and the line that says so. */
import type { ChatRow } from './hub-types'
import type { LoopPick } from './loop'
import { projectName } from './archive'
import { insidePath } from '../../extension/src/hub/win-path'

/** project: a folder path (the chat's folder or one under it) or a project name. */
export const inProject = (c: ChatRow, project: string) =>
  /[\\/]/.test(project) ? c.cwd === project || insidePath(project, c.cwd) : projectName(c) === project

/** Live chats in the picked project. */
export const startTargets = (chats: ChatRow[], project: string) =>
  !project ? [] : chats.filter(c => c.live && inProject(c, project))

export const toggleId = (ids: string[], id: string) => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]

/** Starts after Auth finishes / Auth and Billing finish / Auth, Billing and Copy finish. */
export function startsAfter(names: string[]): string {
  if (!names.length) return ''
  if (names.length === 1) return `Starts after ${names[0]} finishes`
  return `Starts after ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} finish`
}

/** A timer with no prompt of its own repeats the message as it went out (after Tidy), not as typed. */
export const repeatAsSent = (pick: LoopPick | undefined, own: string, sent: string): LoopPick | undefined =>
  pick?.mode === 'timer' && !own.trim() ? { ...pick, text: sent.trim().slice(0, 500) } : pick
