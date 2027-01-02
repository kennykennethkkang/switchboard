/**
 * Split on New chat: one message cut into its separate asks by one quick model call, and the group
 * each split chat belongs to, kept in ~/.claude/switchboard/groups.json by session id.
 * Any doubt, error or slow answer keeps the message whole.
 */
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { writeJsonAtomic } from '../fs-utils'
import { withDeadline } from './deadline'
import { redact } from './redact'

// A quick call takes 5 to 10 s while many chats run; past this the message starts whole.
export const SPLIT_MS = 20000
const MAX_ASKS = 8
const MAX_PIECES = 60
const GROUPS = path.join(os.homedir(), '.claude', 'switchboard', 'groups.json')
const GROUPS_MAX = 500

// Cut points: after a sentence end (not e.g., vs. or a list marker), after a line break, before an inline "2." after a colon, before "2)".
const CUT = /(?<=(?<!\b(?:e\.g|i\.e|vs)|(?:^|[.!?:;]\s+)\(?\d+)[.!?]+\s+|\n)(?=\S)|(?<=[:;]\s+)(?=\(?\d+\.\s)|(?<=\s)(?=\(?\d+\)\s)/
const MARKER = /^\s*(?:\(?\d+[.)]|[-*\u2022])\s+/
// For a model that gives a rule its own group: a whole sentence on how to work, about nothing else. "Never publish drafts" is a task.
const WORK = '(?:push|commit|merg|deploy|releas|publish|install)(?:e|es|ing|s|ting)?\\b'
const HOW = `(?:${[
  `(?:do not|don['’]?t|never|no)\\s+(?:ever\\s+)?${WORK}(?:(?:\\s*,\\s*|\\s+)(?:(?:or|and)\\s+)?${WORK})*(?:\\s+(?:anything|it|this))?`,
  `(?:always\\s+)?ask(?:\\s+me)?\\s+(?:first|before\\s+(?:you\\s+|u\\s+)?${WORK}(?:\\s+(?:anything|it|this))?)`,
  "(?:no|(?:do not|don['’]?t|never)\\s+use(?:\\s+any)?)\\s+em[- ]dash(?:es)?",
  '(?:only\\s+)?(?:work|stay)\\s+(?:only\\s+)?(?:in|inside|within)\\s+(?:\\S+/|(?:\\S+\\s+){1,3}(?:folder|repo|project|branch))',
].join('|')})`
const HOW_TO_WORK = new RegExp(`^\\W*(?:please\\s+)?${HOW}(?:(?:\\s*,\\s*|\\s+)(?:(?:and|but)\\s+)?${HOW})*(?:\\s+(?:yet|please|for now|anywhere|until i say(?: so)?))*\\W*$`, 'i')
// "In this order:" is about the list as a whole, so no single ask needs it, unless it carries a rule.
const IN_ORDER = (p: string) => /\border\b[^.!?]*:\s*$/i.test(p) && !/\b(?:only|not|don['’]?t|never|always)\b/i.test(p)

/** text cut into sentences, lines and list items; joined back they are text. */
export const pieces = (text: string) => text.split(CUT).filter(Boolean)

/** The asks in text, or [text] when it should stay one. */
export async function splitAsks(text: string, ask: (prompt: string, ms: number) => Promise<string>, ms = SPLIT_MS): Promise<string[]> {
  const whole = [text]
  const body = text.trim()
  // A secret in the text stays off the model; the message just starts as one.
  if (!body || redact(body) !== body) return whole
  const parts = pieces(body)
  if (parts.length < 2 || parts.length > MAX_PIECES) return whole
  // The model answers with piece numbers only: a short reply comes back in time, and each ask is the message's own words.
  const q = `Below is a message to a coding assistant, cut into numbered pieces. Group the pieces into the message's separate, unrelated asks. Keep related sub-steps of one task in one group. If it is one task, put every piece in one group.\n`
    + 'A rule for all of the work ("Do not push", "No commits please", "Use plain words everywhere") goes in every group. A piece that is a job of its own gets its own group, also when it opens like a rule ("Always run the importer at 2 am", "Only show 5 rows in the table").\n'
    + 'Example: [1] Fix the login. [2] Add a csv export. [3] Do not push. Answer: [[1,3],[2,3]]\n'
    + 'Example: [1] Never delete rows in the cleanup job. [2] Add a csv export. Answer: [[1],[2]]\n'
    + `Answer with a JSON array of arrays of piece numbers only.\n\n${parts.map((x, i) => `[${i + 1}] ${x.trim()}`).join('\n')}`
  const answer = await withDeadline(() => ask(q, ms), ms)
  const json = answer?.slice(answer.indexOf('['), answer.lastIndexOf(']') + 1)
  let groups: unknown
  try { groups = JSON.parse(json || 'null') } catch { return whole }
  if (!Array.isArray(groups) || groups.length < 2 || groups.length > MAX_ASKS) return whole
  const owners: number[][] = parts.map(() => []), all = groups.map((_, g) => g)
  for (const [g, nums] of groups.entries()) {
    if (!Array.isArray(nums) || !nums.length) return whole
    for (const n of nums) {
      if (!Number.isInteger(n) || n < 1 || n > parts.length) return whole
      owners[n - 1].push(g)
    }
  }
  for (const nums of groups as number[][]) if (nums.every(n => HOW_TO_WORK.test(parts[n - 1].replace(MARKER, '')))) for (const n of nums) owners[n - 1] = all
  const shared = (i: number) => all.every(g => owners[i].includes(g))
  // A piece in no group goes with the ask before it, or with all when none came before or it says how to work.
  let before = all
  parts.forEach((p, i) => {
    if (!owners[i].length) owners[i] = HOW_TO_WORK.test(p.replace(MARKER, '')) ? all : i || !IN_ORDER(p) ? before : owners.find(o => o.length) ?? all
    else if (!shared(i)) before = owners[i]
  })
  // Asks keep the message's order, whatever order the model listed them in. One with only rules is no ask.
  const firsts = all.map(g => owners.findIndex((o, i) => o.includes(g) && !shared(i)))
  const asks = all.filter(g => firsts[g] >= 0).sort((a, b) => firsts[a] - firsts[b]).map(g => parts.reduce((out, p, i) => {
    if (!owners[i].includes(g)) return out
    if (!MARKER.test(p) || (i !== firsts[g] && !shared(i))) return out + p
    // A rule off its list gets a line of its own.
    return shared(i) ? `${out && !/\n\s*$/.test(out) ? `${out.trimEnd()}\n` : out}${p.replace(MARKER, '').trim()}\n` : out + p.replace(MARKER, '')
  }, '').trim()).filter(Boolean)
  return asks.length < 2 ? whole : asks
}

export function readGroups(file = GROUPS): Record<string, string> {
  try {
    const g = JSON.parse(fs.readFileSync(file, 'utf8'))
    return g && typeof g === 'object' && !Array.isArray(g) ? Object.fromEntries(Object.entries(g).filter(([, v]) => typeof v === 'string')) as Record<string, string> : {}
  } catch { return {} }
}

export function saveGroup(sessionId: string, group: string, file = GROUPS): void {
  // ponytail: oldest entries drop past GROUPS_MAX; a group outlives the map view long before that.
  const all = Object.entries({ ...readGroups(file), [sessionId]: group }).slice(-GROUPS_MAX)
  writeJsonAtomic(file, Object.fromEntries(all))
}
