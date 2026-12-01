/** A typed prompt that shares almost no words with its chat's name and first prompt: a hint to file it as its own chat. */
import * as fs from 'fs'
import { askedText } from './progress'
import { similarity, words } from './topic'

// Replay of 366 typed follow-ups (2026-11-30): at 8+ words and under 0.05 most were new tasks; shorter ones were mostly "approve", "fix risks", "continue".
const MIN_WORDS = 8
const MAX_SCORE = 0.05
// Close-out and resume prompts are about the chat itself, whatever words they use.
const SKIP = /\b(approve|approval|risks?|commit|finished|worktree|merge|deploy|cut off|reloaded|left off|where you left|wrong chat)\b|^\s*(continue|resume|pause|nevermind)\b/i

/** The score when prompt reads off-topic for a chat with this name and first prompt, else undefined. */
export function offTopic(prompt: string, name: string, first: string, project = ''): number | undefined {
  const said = askedText(prompt.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, ''))
  if (!said || SKIP.test(said) || said.trim() === first.trim()) return
  const own = new Set(words(project.split('/').pop() ?? ''))
  const q = words(said).filter(w => !own.has(w))
  const topic = words(`${name} ${first}`).filter(w => !own.has(w))
  if (q.length < MIN_WORDS || !topic.length) return
  const s = similarity(q, [topic])[0]
  return s < MAX_SCORE ? s : undefined
}

export const offTopicHint = (name: string, first: string) =>
  `Switchboard: this prompt shares almost no words with this chat's topic (${(name || first).replace(/\s+/g, ' ').slice(0, 80)}). If it is a separate task, file it with mcp__switchboard__todo_add so it opens in its own chat, say so in one line, and keep working here. If it belongs here, carry on.`

const firsts = new Map<string, string>()

/** The first prompt in a transcript, read from its head once per chat. */
export function firstPrompt(sessionId: string, transcript?: string): string {
  const hit = firsts.get(sessionId)
  if (hit !== undefined || !transcript) return hit ?? ''
  let text = ''
  try {
    const fd = fs.openSync(transcript, 'r')
    const buf = Buffer.alloc(512 * 1024)
    const n = fs.readSync(fd, buf, 0, buf.length, 0)
    fs.closeSync(fd)
    for (const line of buf.subarray(0, n).toString('utf8').split('\n')) {
      if (!line.includes('"type":"user"')) continue
      let e: { type?: string; isMeta?: boolean; message?: { content?: unknown } }
      try { e = JSON.parse(line) } catch { continue }
      const c = e.message?.content
      const t = typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b?.type === 'text').map(b => String(b.text)).join('\n') : ''
      const clean = t.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim()
      if (e.type === 'user' && !e.isMeta && clean && !clean.startsWith('<')) { text = clean; break }
    }
  } catch { return '' }
  // Not cached while empty: the first prompt may not be written yet.
  if (text) firsts.set(sessionId, text)
  return text
}
