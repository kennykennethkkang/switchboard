import type { ChatProgress, ChatRow } from './hub-types'
import { chatAi } from './main-ai'
import { boxNote } from './message-box'
import { canReply } from './reply-ask'

/** Where the chat page's message box docks: phone width, or a phone on its side. */
export const DOCK_AT = '(max-width: 760px), (max-height: 520px) and (pointer: coarse)'

export const WAITS = 'Waits until you answer'
/** What a text typed in the dock does. line: in the shut box; more: under it once it opens. None for a chat that takes no messages. */
export function dockWord(chat: ChatRow, p?: ChatProgress): { line: string; more?: string } | undefined {
  if (boxNote(chat)) return undefined
  const plain = { line: 'Message this chat' }, shut = chat.status === 'waiting'
  if (p?.state !== 'needs-you' || p.limited) return plain
  // The hub turns these two down: sendToCodex and sendToContainer in extension/src/hub/actions.ts.
  if (p.ask?.codex || chat.container && shut) return { line: 'Answer the question first', more: 'Not sent while the question is open. Answer it first; your text stays here.' }
  if (p.ask?.sub) return { ...plain, more: 'Does not answer the question above: a subagent asked it.' }
  if (p.ask || shut) return { line: WAITS, more: `Does not answer the question. ${chatAi(chat)} reads it after you answer and its turn ends.` }
  return canReply(p.question ?? '') ? { line: 'Your answer', more: 'Goes in as your answer to the question above.' } : plain
}

/** Pixels of the page's foot under the phone's keyboard. A pinch zoom shrinks the visual viewport too, with no keyboard up. */
export function keyboardGap(page: number, v?: Pick<VisualViewport, 'height' | 'offsetTop' | 'scale'> | null): number {
  return v && v.scale <= 1.01 ? Math.max(0, Math.round(page - v.height - v.offsetTop)) : 0
}

/** What the chat does now: its open task, else its last tool call while it works. */
export function doingLine(p?: ChatProgress, task?: string): string | undefined {
  if (p?.state !== 'working' && p?.state !== 'needs-you') return undefined
  const call = p.state === 'working' ? p.tools?.at(-1) : undefined
  return task ?? (call && [call.tool, call.target].filter(Boolean).join(' '))
}
