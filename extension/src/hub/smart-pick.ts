/** Smart select's pure parts (the learned override and the task label), so the web UI can show the same pick (loop.ts). */
import { MARGIN, MIN_N } from './smart-tune'
export type Stats = Record<string, Record<string, Record<string, { n: number; useful: number }>>>

// Switchboard's own text around a prompt (To-do run header and footer, Run indefinitely and goal lines, system notes): not the user's ask.
const WRAPPERS = [
  /<system-reminder>[\s\S]*?<\/system-reminder>/g,
  /Run indefinitely is on[\s\S]*?`Run indefinitely: done`\.?/g,
  /Use the goal skill to pin this chat to this goal:/g,
  /Switchboard to-do, in this order:/g,
  /\(id [0-9a-f-]{4,}[^)]*\)/g,
  /Do prerequisites first\.[\s\S]*$/,
  /\(filed by [^)]*\)/g,
  /Brief file: \S+/g,
  /\(Ask \d+ of \d+, split from one message\.[\s\S]*?Do only this ask\.\)/g,
  /^\s*\d+[.)]\s+/gm,
]
/** The user's own words: the prompt without Switchboard's wrapper text. */
export const ownWords = (text: string) => WRAPPERS.reduce((s, re) => s.replace(re, ' '), text).trim()

// Mentions are not asks: links, code, quotes, paths, file names and slugs (chat and worktree names).
const MENTIONS = [
  /https?:\/\/\S+/g, /`[^`\n]{0,300}`/g, /"[^"\n]{0,300}"/g, /\u201c[^\u201d\n]{0,300}\u201d/g,
  /(?:~|\.{0,2})?(?:\/[\w.@-]+)+\/?|\b[\w-]+\.(?:tsx?|m?js|json|md|py|css|swift|go|rs|html|toml|ya?ml)\b|(?<![\w.])\.(?:tsx?|m?js|json|md|py|css|swift|go|rs|html|toml|ya?ml)\b/g,
  /\b\w+(?:-\w+){2,}\b/g,
  /(?<=[\s(])'[^'\n]{1,120}'(?=[\s),.;:]|$)/g,
  // A check's name: "found by UI qa".
  /\bui (qa|review|tests?|checks?)\b/gi,
]
// A short question; with no question mark only when it starts like one and asks for nothing ("Is this deployed").
// "Looks good, ..." or "Ok, ..." at the start answers the last reply; it is not part of the ask.
const ACK = /^\s*((ok(ay)?|looks good|sounds good|great|nice|thanks?|perfect)\b[,.!]?\s*(but\s+)?)+/i
const LOOKUP = /^\s*(also |and |so |but )?(can you |could you )?((is|are|was|were|has|have|did|does|do)\b[^.!?\n]{0,160}(\?|\.)?|(can i|should i|what|where|which|when|why|how)\b[^.!\n]{0,160}\?)\s*$/i
const lookup = (t: string) => t.length < 200 && LOOKUP.test(t) && (/\?\s*$/.test(t) || !/\b(please|do so|if not|go ahead)\b/i.test(t))
// Only questions (one short one is enough), none of them a request ("Can you add ...?"): a lookup too.
const questions = (t: string) => { const s = t.split(/(?<=[.!?])\s+/).filter(x => x.trim()); return s.length > 0 && (s.length > 1 || t.length < 300) && s.every(x => /\?\s*$/.test(x) && !/^\s*(also |and |so )?(please|(can|could|would|will) you|make|add|fix|build|create)\b/i.test(x)) }
// Close-out talk ("is this finished", "anything else to do", "give me the approve page"): no new task.
const WRAP_UP = /\b(is (this|it|that|everything)\b[^.?!]{0,30}\b(finished|done|complete\w*)|if (this is |you are |it is |everything is )?(finished|done|complete\w*)|anything else (\w+ )?(to do|left|needed|here|if\b)|anything else\s*\?|(are we|is it|is this chat) (still )?waiting on|approv(e|al) page|what('?s| is) left)\b/i
const REVIEW = /(^|[.!?]\s+)(please\s+)?(code[- ])?review\b|\b(code review|review (this|the|my|that|these) (pr|diff|change|changes|code|branch|commit)|look over|(?<!\bthen\b[^.?!]{0,40})check the diff|merge or drop)\b/i
// Audit as an action: "the hero audit" or "security audit by cloudflare" is a name.
const AUDIT = /\b(audit (the|this|my|our|all|every|for|it|of)|(do|run|full|deep) (an? )?(full |deep )?(audit|sweep)|(?<!\b(an?|the|this|that)\s+(\w+\s+)?)sweep (the|for|through|of)|whole (repo|codebase)|codebase-wide|repo-wide|every (file|caller)|security review)\b|(^|[.!?]\s+|\d[.)]\s+)(please\s+)?audit\b/i
// "Do a full check" is an audit unless a bug is named.
const CHECK = /\b(do|run|doing|running) (a |an )?full (systems? )?check\b/i
const TINY = /\b(typo|wording|bump|one[- ]liner|one-line|add one line|tiny|trivial|tweak)\b|(^|[.!?]\s+|\d[.)]\s+)(please\s+)?rename\b/i
const FIX = /\b(fix|fixes|fixed|fixing|fix-?up|bugs?|broken|crash\w*|errors?|regression|fails?|failing|failed|stuck|not working|wrong|messed up|glitch\w*|disappear\w*|goes away|issues? with|lag|lags|lagging|laggy|refus(e|es|ed|ing)|slow|freez\w*|(doesn'?t|don'?t|isn'?t|aren'?t|won'?t|not|never) (seem to )?(be )?(work|show|load|open|clos|sav|updat|sync|appear)\w*|(not|n'?t) (seem to )?(be )?\w+ (correctly|properly))\b/gi
const UI = /\b(ui|ux|css|layout|(re)?design(s|er|ers|ing|ed)?|styl(e|es|ed|ing)|animat\w*|dark mode|responsive|mockups?|theme|aesthetic\w*|visual(s|ly)?|fonts?|colou?rs?|how it looks|(to|make \w+) look (more )?like|looks? (very |a bit |so |too |more |less )?(good|bad|nice|nicer|clean|cleaner|better|off|weird|tacky|ugly|unfinished|cluttered|modern)|sleek|confusing|clearer|messy|cluttered|user[- ]friendly|easier to (use|read|understand|find|navigate))\b/gi
// Screen nouns count half, and only two different ones or beside a design word: "pull up the page" is not UI work.
const UI_NOUN = /\b(pages?|screens?|buttons?|components?|tabs?|popups?|modals?|mobile)\b/gi
const BUILD = /\b(add|adding|build|implement|create|make (it|a|an|the|so|me|this|that)|support|wire|hook up|integrate|set ?up|allow|include|included|(should|to) be able to|should (let|allow|have|show))\b/gi
// Research as an action: "the research tab" is a name.
const RESEARCH = /\b((do|run|start|some|more|deep|in[- ]?depth|indepth) research|research (on|into|online|the|how|what|which|whether|if|options|ways|tools|it|this)|investigate|find out|look into|(?<!\b(the|a) )compare(?!\s*([\d,.;)]|$))|survey|explain|see if(?! (it|they|this|that|everything) (\w+ )?(works?|can be)\b)|check (if|whether|against)(?![^.?!]*\bthen\b)|determine|evaluate|figure out)\b|(^|[.!?]\s+)(what|how|why|which|is|are|does|has)\b[^.!?]*\?/i
// A release job: bump, package, install.
const RELEASE = /\b(release (it|this|that|switchboard|the \w+)|bump,? package,? (and )?install|package and install)\b/i
const CODE_FILE = /\b[\w-]+\.(?:tsx?|m?js|py|css|swift|go|rs|html)\b/
// Research as the opening verb, not the Research tab or page.
const LEAD_RESEARCH = /^\s*(please\s+)?(let'?s\s+|i want to\s+)?(research|investigate|look into|find out|compare|check online|do (some |an? )?(deep |in[- ]?depth )?research)\b(?!\s+(tab|page|panel|chat|report|folder|result|topic|document|area|section|component|view|library)s?\b)/i
const OPS = /\b(deploy\w*|commit message|merge\w*|release|continue from|migrat\w*|reply with|pong)\b/i
const CHANGE = /\b(adjust\w*|update|change|improve|optimi[sz]e|enhance\w*|clean ?up|rework|revamp|overhaul|consolidate|remove|delete|move|make sure|should)\b/i

/**
 * The task kind of a prompt from the user's own words. Short close-out talk is other; a short question, or only questions, is research; review and audit words come next, tiny words in a short ask,
 * an opening research verb;
 * then a stated bug wins unless design words are twice as many or build words three times; else the larger of design
 * and build; then research, ops, and a change verb or a named source file as a feature.
 */
export function taskLabel(text: string): string {
  const own = ownWords(text), t = MENTIONS.reduce((s, re) => s.replace(re, ' '), own).replace(ACK, '')
  if (t.length < 200 && WRAP_UP.test(t)) return 'other'
  if (lookup(t) || questions(t)) return 'research'
  if (REVIEW.test(t)) return 'review'
  if (AUDIT.test(t) || (CHECK.test(t) && !t.match(FIX))) return 'audit'
  if (t.length < 200 && TINY.test(t) && !RELEASE.test(t)) return 'tiny'
  if (LEAD_RESEARCH.test(t)) return 'research'
  if (RELEASE.test(t)) return 'other'
  const n = (re: RegExp) => t.match(re)?.length ?? 0
  const fix = n(FIX), design = n(UI), build = n(BUILD)
  const nouns = new Set(t.match(UI_NOUN)?.map(w => w.toLowerCase().replace(/s$/, ''))).size
  const ui = design + (design || nouns >= 2 ? nouns / 2 : 0)
  if (fix && design < 2 * fix && build < 3 * fix) return 'fix'
  if (ui >= 1 && (ui > build || (ui === build && design >= 2)) && (design || !OPS.test(t))) return 'ui'
  if (build) return 'feature'
  if (RESEARCH.test(t)) return 'research'
  if (OPS.test(t)) return 'other'
  return CHANGE.test(t) || CODE_FILE.test(own) ? 'feature' : 'other'
}

/** Code work by the label; New chat and To-do runs start these in their own worktree (codeWorktrees). */
export const codeTask = (text: string) => ['fix', 'ui', 'tiny', 'feature'].includes(taskLabel(text))

const rate = (c?: { n: number; useful: number }) => ((c?.useful ?? 0) + 1) / ((c?.n ?? 0) + 2)

/** The rule pick, unless another offered option has the configured sample count and rate lead. */
export function smartPick(kind: string, task: string, rulePick: string, options: string[], stats: Stats, tune = { minN: MIN_N, margin: MARGIN }): { pick: string; why?: string } {
  const row = stats[kind]?.[task] ?? {}
  if ((row[rulePick]?.n ?? 0) < tune.minN) return { pick: rulePick }
  let best: string | undefined, top = rate(row[rulePick]) + tune.margin
  for (const o of options) {
    const c = row[o]
    if (o === rulePick || !c || c.n < tune.minN) continue
    if (rate(c) >= top) { best = o; top = rate(c) }
  }
  if (!best) return { pick: rulePick }
  const c = row[best]
  return { pick: best, why: `learned: ${best} kept ${Math.round(100 * c.useful / c.n)}% of ${c.n}` }
}

/** The table from the hub's flat rates (SmartState.rates). */
export function statsOf(rates: Array<{ kind: string; task: string; pick: string; n: number; useful: number }> = []): Stats {
  const s: Stats = {}
  for (const r of rates) ((s[r.kind] ??= {})[r.task] ??= {})[r.pick] = { n: r.n, useful: r.useful }
  return s
}
