/** New chat's "Related: X. Send there instead?": the live chat whose name and task read most like the new text. */
import type { ChatRow } from './hub-types'
import { inProject } from './start-wait'
import { similarity, words } from '../../extension/src/hub/topic'

export { words }

const MIN = 0.2

/** texts: a chat's task or first prompt by sessionId, read with its name. */
export function relatedChat(text: string, chats: ChatRow[], project?: string, texts: Record<string, string> = {}): { sessionId: string; name: string; score: number } | undefined {
  const pool = chats.filter(c => c.live && c.takes && (!project || inProject(c, project)))
  const own = new Set(words((project ?? '').split('/').pop() ?? ''))
  const q = words(text).filter(w => !own.has(w))
  if (!q.length || !pool.length) return
  const scores = similarity(q, pool.map(c => words(`${c.name ?? ''} ${texts[c.sessionId] ?? ''}`).filter(w => !own.has(w))))
  let best: { sessionId: string; name: string; score: number } | undefined
  scores.forEach((s, i) => {
    if (s >= MIN && (!best || s > best.score)) best = { sessionId: pool[i].sessionId, name: pool[i].name ?? pool[i].sessionId.slice(0, 8), score: s }
  })
  return best
}
