/** Tidy's word memory: names and terms Kenneth uses and what they mean, so Tidy spells them right and Claude reads them right. */
import * as os from 'os'
import * as path from 'path'
import { readJsonOr, writeJsonAtomic } from '../fs-utils'

export const VOCAB_FILE = path.join(os.homedir(), '.claude', 'switchboard', 'vocab.json')
/** words: what each taught word means. skip: words Kenneth chose not to explain, never asked again. */
export type Vocab = { words: Record<string, string>; skip: string[] }
export const WORD_MAX = 40
export const MEANS_MAX = 200
const CAP = 400

/** Switchboard's own words, known before Kenneth teaches any. Tidy keeps their spelling; only taught words go to Claude with the message. */
export const SEED: Record<string, string> = {
  Switchboard: 'the VS Code extension and app that runs these chats',
  Ship: "Switchboard's page that merges worktrees after their checks",
  Lab: "Switchboard's page for profiles, models and tests",
  Jev: 'cheap decision model for bulk labels and checks',
  MiroFish: 'multi-agent simulation run on design options',
  'crowd-ab': 'A/B vote by 1000 synthetic users',
  aar: 'after action review skill',
  Tidy: 'cleans a message before Claude reads it',
  Autopilot: 'loop that improves the app on its own for a set time',
  Goal: 'loop that keeps going until a goal is met',
  Timer: 'loop that resends a prompt on an interval',
  Turn: 'loop that answers once and waits',
  Proactive: 'cloud routine on a schedule',
  'To-do': "Switchboard's shared to-do list",
  Ideas: "Switchboard's board of parked feature ideas",
  Learn: "Switchboard's scheduled self-improvement run",
  Workbench: 'chat that changes this Mac outside projects',
  Codex: "OpenAI's coding agent",
  worktree: 'git worktree a chat works in',
  standup: 'end-of-chat summary',
  ponytail: 'lazy senior dev mode: smallest complete change',
  ultrathink: 'Claude Code switch for more thinking',
  qa: 'review and test role',
}

/** The newest CAP words. */
const capped = (w: Record<string, string>) => Object.fromEntries(Object.entries(w).slice(-CAP))
const clip = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '')

export function readVocab(file = VOCAB_FILE): Vocab {
  const raw = readJsonOr(file, {}) as Partial<Vocab> | null
  const words: Record<string, string> = {}
  if (raw?.words && typeof raw.words === 'object') for (const [k, v] of Object.entries(raw.words)) { const w = clip(k, WORD_MAX), m = clip(v, MEANS_MAX); if (w && m) words[w] = m }
  const skip = Array.isArray(raw?.skip) ? raw.skip.map(s => clip(s, WORD_MAX)).filter(Boolean).slice(-CAP) : []
  return { words: capped(words), skip }
}

const sameWord = (a: string) => (b: string) => a.toLowerCase() === b.toLowerCase()

/** Saves what word means; an empty meaning marks it skipped. The oldest words go past the cap. */
export function learnWord(word: string, means: string, file = VOCAB_FILE): Vocab {
  const w = clip(word, WORD_MAX), m = clip(means, MEANS_MAX)
  const v = readVocab(file)
  if (!w) return v
  for (const k of Object.keys(v.words)) if (sameWord(w)(k)) delete v.words[k]
  v.skip = v.skip.filter(s => !sameWord(w)(s))
  if (m) v.words[w] = m
  else v.skip.push(w)
  const out = { words: capped(v.words), skip: v.skip.slice(-CAP) }
  writeJsonAtomic(file, out)
  return out
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** word appears in text as a whole word, any case. */
export const usesWord = (text: string, word: string) => new RegExp(`(^|[^\\w])${esc(word)}(?![\\w])`, 'i').test(text)

/** The word list for Tidy's prompt: every known spelling, and meanings for the ones this draft uses. */
export function vocabNote(text: string, v: Vocab, names: string[] = []): string {
  const all: Record<string, string> = { ...SEED, ...v.words }
  const spell = [...new Set([...names, ...Object.keys(all)])].slice(0, 300)
  const means = Object.entries(all).filter(([w]) => usesWord(text, w)).map(([w, m]) => `${w}: ${m}`)
  return `Words the writer uses (keep these spellings and fix near-misses to them): ${spell.join(', ')}` + (means.length ? `\nWhat the draft's ones mean: ${means.join('; ')}` : '')
}

/** Up to two words from the model's <unknown> list that are in the draft and that nobody has taught or skipped. */
export function unknownWords(answer: string, draft: string, v: Vocab, names: string[] = []): string[] {
  const list = /<unknown>([\s\S]*?)<\/unknown>/.exec(answer)?.[1] ?? ''
  const known = [...Object.keys(SEED), ...Object.keys(v.words), ...v.skip, ...names]
  return [...new Set(list.split(/[,\n]/).map(s => s.trim().replace(/^["'`]|["'`.]$/g, '')))]
    .filter(w => /^[\w][\w.' -]{0,28}[\w]$/.test(w) && usesWord(draft, w) && !known.some(sameWord(w)))
    .slice(0, 2)
}

/** Up to two "term: meaning" lines from the model's <defined> tags whose term is in the draft. */
export function definedWords(answer: string, draft: string): Array<{ word: string; means: string }> {
  const body = /<defined>([\s\S]*?)<\/defined>/.exec(answer)?.[1] ?? ''
  return body.split('\n').map(l => /^\s*[-*]?\s*([^:]{1,40}):\s*(.+)$/.exec(l)).filter(m => !!m)
    .map(m => ({ word: clip(m![1].replace(/^["'`]|["'`]$/g, ''), WORD_MAX), means: clip(m![2], MEANS_MAX) }))
    .filter(d => d.word && d.means && usesWord(draft, d.word)).slice(0, 2)
}

/** The line that tells Claude what Kenneth's own taught words mean, for the ones the message uses. */
export function glossaryLine(text: string, v: Vocab): string {
  if (/\(My words: /.test(text)) return ''
  const used = Object.entries(v.words).filter(([w]) => usesWord(text, w))
  return used.length ? `\n\n(My words: ${used.map(([w, m]) => `${w} means ${m}`).join('; ')}.)` : ''
}
