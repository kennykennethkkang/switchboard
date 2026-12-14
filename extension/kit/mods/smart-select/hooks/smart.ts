import type { EngineInterface } from 'claude-code'

// Smart select: a rule pick per task, nudged by what past picks taught (smart-learned.json).
// Ledger and learned table shapes are the Switchboard contract; usage-meter/hooks/smart.ts keeps its own copy of the pick rule.

export const TASKS = ['tiny', 'fix', 'feature', 'ui', 'research', 'review', 'audit', 'other'] as const
export type Task = (typeof TASKS)[number]
export const LEVELS = ['off', 'lite', 'full', 'ultra']

// copied from Switchboard extension/src/hub/smart-pick.ts taskLabel, keep in step.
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
export function classify(text: string): Task {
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

export const RULE: Record<Task, { level: string; why: string }> = {
  tiny: { level: 'ultra', why: 'tiny change: smallest diff wins' },
  fix: { level: 'full', why: 'bug fix: root cause, short diff' },
  feature: { level: 'full', why: 'new code: reuse before writing' },
  ui: { level: 'lite', why: 'UI work needs room to design' },
  research: { level: 'off', why: 'reading, nothing to build' },
  review: { level: 'lite', why: 'review judges code, it does not shrink it' },
  audit: { level: 'lite', why: 'audit reads wide and reports' },
  other: { level: 'full', why: 'no clear task type: the default level' },
}

export type Stat = { n: number; useful: number }
export type Learned = { updatedAt?: number; stats?: Record<string, Record<string, Record<string, Stat>>>; settings?: SmartSettings }
// keep in step with extension/src/hub/smart-tune.ts
const TUNED = ['ponytail', 'model', 'effort', 'loop', 'question'] as const
const MODES = ['learn', 'fixed', 'off'] as const
const TUNE_TASKS = ['tiny', 'fix', 'feature', 'ui', 'research', 'review', 'audit', 'other'] as const
const VALUES: Record<string, readonly string[]> = { ponytail: LEVELS, model: ['haiku', 'sonnet', 'opus', 'fable'], effort: ['low', 'medium', 'high', 'xhigh', 'max'], loop: ['turn', 'goal', 'timer', 'proactive'], question: [] }
export type SmartSettings = { kinds?: Record<string, { mode?: 'learn' | 'fixed' | 'off'; rules?: Record<string, string> }>; minN?: number; margin?: number }
export type SmartTune = { mode: 'learn' | 'fixed' | 'off'; rules: Record<string, string>; minN: number; margin: number }
export function cleanSettings(raw: unknown): SmartSettings {
  const r = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}, out: SmartSettings = {}
  if (typeof r.minN === 'number' && Number.isInteger(r.minN) && r.minN >= 1 && r.minN <= 50) out.minN = r.minN
  if (typeof r.margin === 'number' && Number.isFinite(r.margin) && r.margin >= 0 && r.margin <= 0.5) out.margin = r.margin
  const kinds = r.kinds && typeof r.kinds === 'object' ? r.kinds as Record<string, unknown> : {}
  for (const kind of TUNED) {
    const k = kinds[kind] && typeof kinds[kind] === 'object' ? kinds[kind] as Record<string, unknown> : undefined
    if (!k) continue
    const mode = MODES.includes(k.mode as typeof MODES[number]) ? k.mode as SmartTune['mode'] : undefined
    const rawRules = k.rules && typeof k.rules === 'object' ? k.rules as Record<string, unknown> : {}
    const rules = Object.fromEntries(TUNE_TASKS.flatMap(task => typeof rawRules[task] === 'string' && VALUES[kind].includes(rawRules[task] as string) ? [[task, rawRules[task] as string]] : []))
    if (mode || Object.keys(rules).length) (out.kinds ??= {})[kind] = { ...(mode ? { mode } : {}), ...(Object.keys(rules).length ? { rules } : {}) }
  }
  return out
}
export async function readSettings($: EngineInterface): Promise<SmartSettings> {
  try { return cleanSettings(JSON.parse(String(await $.fs.read(`${await homeDir($)}/.claude/switchboard/smart-settings.json`)))) } catch { return {} }
}
export const tuneOf = (s: SmartSettings, kind: string): SmartTune => ({ mode: s.kinds?.[kind]?.mode ?? 'learn', rules: s.kinds?.[kind]?.rules ?? {}, minN: s.minN ?? 5, margin: s.margin ?? 0.15 })
/** Laplace rate: an unseen pick sits at one half. */
export const rate = (s?: Stat) => ((s?.useful ?? 0) + 1) / ((s?.n ?? 0) + 2)

/** Both picks need enough samples before comparing rates. */
export function smartPick(kind: string, task: string, rulePick: string, why: string, options: readonly string[], learned?: Learned, tune = { minN: 5, margin: 0.15 }) {
  const seen = learned?.stats?.[kind]?.[task] ?? {}
  if ((seen[rulePick]?.n ?? 0) < tune.minN) return { pick: rulePick, why }
  const base = rate(seen[rulePick])
  let best: { o: string; r: number; s: Stat } | undefined
  for (const o of options) {
    const s = seen[o]
    if (o === rulePick || !s || s.n < tune.minN) continue
    const r = rate(s)
    if (r - base >= tune.margin - 1e-9 && (!best || r > best.r)) best = { o, r, s }
  }
  if (!best) return { pick: rulePick, why }
  return { pick: best.o, why: `learned: ${best.o} kept ${Math.round((best.s.useful / best.s.n) * 100)}% of ${best.s.n}` }
}

export type Row = Record<string, unknown>
export const pickRow = (r: { at: number; session: string; cwd: string; kind: string; task: string; pick: string; why: string; options: readonly string[] }): Row =>
  ({ t: 'pick', at: r.at, session: r.session, cwd: r.cwd, kind: r.kind, task: r.task, pick: r.pick, why: r.why, options: r.options, key: `${r.kind}:${r.at}` })
export const finalRow = (r: { at: number; session: string; kind: string; key: string; final: string }): Row =>
  ({ t: 'final', at: r.at, session: r.session, kind: r.kind, key: r.key, final: r.final })

export const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/(.)\/+$/, '$1')

export async function sha256Hex(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('')
}

/** Where ponytail keeps its level: the per-project file (sha256 of the project dir) and the shared flag. */
export async function modeFiles(claudeDir: string, project: string) {
  const dir = norm(claudeDir)
  return { project: project ? `${dir}/ponytail-modes/${await sha256Hex(norm(project))}` : undefined, shared: `${dir}/.ponytail-active` }
}

export async function homeDir($: EngineInterface) { return norm((await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE')) ?? '') }
export async function claudeDir($: EngineInterface) { return (await $.env.get('CLAUDE_CONFIG_DIR')) ?? `${await homeDir($)}/.claude` }
export async function projectDir($: EngineInterface) {
  return (await $.env.get('CLAUDE_PROJECT_DIR')) ?? (await Promise.resolve().then(() => $.session.root()).catch(() => $.session.cwd()))
}

/** What ponytail's readMode returns: the project file first, else the shared flag; null when neither exists. */
export async function readLevel($: EngineInterface) {
  const f = await modeFiles(await claudeDir($), await projectDir($))
  for (const p of [f.project, f.shared]) {
    if (!p) continue
    const v = String(await $.fs.read(p).catch(() => '')).trim()
    if (v) return v
  }
  return null
}

const FRESH_MS = 10 * 60_000
export type Stamp = { session: string; at: number }

/** The owner stamp next to a mode file: which chat wrote it last, and when. */
export async function readStamp($: EngineInterface): Promise<Stamp | undefined> {
  const f = await modeFiles(await claudeDir($), await projectDir($))
  try { const t = JSON.parse(String(await $.fs.read(`${f.project ?? f.shared}.smart`))); return typeof t?.session === 'string' && typeof t.at === 'number' ? t : undefined } catch { return undefined }
}

/** Another live chat wrote this project's level within the last 10 minutes. */
export async function otherOwns($: EngineInterface) {
  const st = await readStamp($)
  return !!st && st.session !== (await $.session.id()) && (await $.clock.now()) - st.at < FRESH_MS
}

/**
 * ponytail-runtime.js setMode: per-project file and shared flag, so SubagentStart picks it up.
 * Writes only when no other live chat owns the file and it still holds what this chat last wrote
 * (or nothing); `force` is the user's own /smart. Returns false when it left the files alone.
 */
export async function writeLevel($: EngineInterface, level: string, wrote?: string, force = false) {
  const f = await modeFiles(await claudeDir($), await projectDir($))
  if (!force) {
    if (await otherOwns($)) return false
    const now = String(await $.fs.read(f.project ?? f.shared).catch(() => '')).trim()
    if (wrote !== undefined && now && now !== wrote) return false
  }
  for (const p of [f.project, f.shared]) if (p) await $.fs.write(p, level)
  await $.fs.write(`${f.project ?? f.shared}.smart`, JSON.stringify({ session: await $.session.id(), at: await $.clock.now() }))
  return true
}

export async function learnedPath($: EngineInterface) { return `${await homeDir($)}/.claude/switchboard/smart-learned.json` }

export async function readLearned($: EngineInterface): Promise<Learned> {
  try { const l = JSON.parse(String(await $.fs.read(await learnedPath($)))); return l && typeof l === 'object' ? l : {} } catch { return {} }
}

async function ledgerDir($: EngineInterface) { return `${await homeDir($)}/.claude/switchboard` }
const safe = (id: string) => id.replace(/[^\w.-]/g, '_')

/** This chat's own file for this mod: one writer per file, so rewrite-and-verify cannot erase anyone else's rows. */
export async function appendRows($: EngineInterface, rows: Row[], mod = 'select') {
  if (!rows.length) return
  const path = `${await ledgerDir($)}/smart-picks.d/${safe(await $.session.id())}-${mod}.jsonl`
  const add = rows.map(r => JSON.stringify(r)).join('\n') + '\n'
  for (let i = 0; i < 4; i++) {
    const old = String(await $.fs.read(path).catch(() => ''))
    await $.fs.write(path, old + (old && !old.endsWith('\n') ? '\n' : '') + add)
    if (String(await $.fs.read(path).catch(() => '')).includes(add)) return
  }
}

/** The shared ledger plus every per-chat file of this session, as one text. */
export async function readSession($: EngineInterface) {
  const dir = await ledgerDir($)
  const id = safe(await $.session.id())
  let text = String(await $.fs.read(`${dir}/smart-picks.jsonl`).catch(() => ''))
  for (const f of await $.fs.list(`${dir}/smart-picks.d`).catch(() => [])) {
    if (f.kind === 'file' && f.name.startsWith(`${id}-`) && f.name.endsWith('.jsonl')) text += `\n${String(await $.fs.read(`${dir}/smart-picks.d/${f.name}`).catch(() => ''))}`
  }
  return text
}

/** This session's last rows of a kind, newest wins per key; used by the band. */
export function tail(text: string, session: string, kinds: readonly string[], max = 400) {
  const out = new Map<string, Row>()
  for (const line of text.split('\n').slice(-max)) {
    let r: Row
    try { r = JSON.parse(line) } catch { continue }
    if (r.session !== session || !kinds.includes(String(r.kind))) continue
    const prev = out.get(String(r.key))
    out.set(String(r.key), r.t === 'final' ? { ...(prev ?? r), final: r.final, t: 'pick' } : { ...r, ...(prev?.final !== undefined ? { final: prev.final } : {}) })
  }
  return [...out.values()]
}

// Copied from Switchboard extension/src/hub/smart-select.ts: keep in step.
export const RECOMMENDED = /\s*\(Recommended\)\s*$/i
export const stripRecommended = (s: string) => s.replace(RECOMMENDED, '').trim()
export const bare = stripRecommended
export const QUESTION_BUCKETS = ['finish', 'design', 'scope', 'approach', 'setup', 'naming', 'priority', 'other'] as const
// First match wins. Question rows use the bucket as their task so rates pool across free-text headers.
const BUCKETS: Array<[string, RegExp]> = [
  ['finish', /\b(approve|finished?|send back|sign.?off|on close|on finish|ship it|commit|done)\b/],
  ['naming', /\b(names?|rename|titles?|label|wording|copy|words|stamp|codes?)\b/],
  ['priority', /\b(next|first|order|priority|now|later|meanwhile|phase|timing|start|v1)\b/],
  ['setup', /\b(setup|set up|install|keys?|tokens?|accounts?|aws|auth0?|sign.?in|log.?in|deploy|hosts?|hosting|cloudflare|cf|domain|vsix|reload|quit|access|env|plugins?|servers?|database|rds|ses|s3|https|network|tailscale|release|updates?|migration|provider|firewall|credit|spend|quota|paid|ebay|gemini|perplexity|resend|expo|admins?|owners?|retention|telemetry|backups?|sync|export|download|save|upload|worktree|repos?|git|branches|cloudtrail|analytics|ecc|codex|stack)\b/],
  ['design', /\b(design|ui|ux|look|layout|hero|panel|page|pages|screen|view|colors?|theme|icons?|logo|style|styles|board|cards?|map|mocks?|visual|visuals|animation|anim|button|btn|font|header|picker|strip|pause|rope|realm|realms|frost|sprite|reel|photos?|videos?|phone|size|title bar|depth|borders|disclosure|placement|location|spot|shows?|click|characters|outfits|dresses|404)\b/],
  ['scope', /\b(scope|include|includes|what ships|only|rules?|limits?|cap|policy|filters?|rows|items|tasks|allow|allowlist|enforce|guard|checks?|gate|visibility|defaults?|who|where|which|features|everything|sources|suggestions|removals|duplicates|dead code|old|overhaul|revamp|rework)\b/],
  ['approach', /\b(approach|how|path|method|strategy|direction|model|models|fix|fixes|build|plan|flow|route|routing|implement|test|testing|merge|rollout|structure|architecture|arch|split|execute|intake|learning|auto|smart|pick|effort|kit|edit|edits|engineer|designer|qa|review|audit|research|growth|discussion|downgrade|mode|redeploy|regen)\b/],
]
/** A question's bucket from its header and text; 'other' when no keyword fits. Copy this function into the claude-mods mod. */
export function questionBucket(header: string | undefined, question = ''): string {
  const h = (header ?? '').toLowerCase().trim(), q = question.toLowerCase()
  if ((QUESTION_BUCKETS as readonly string[]).includes(h)) return h
  return (BUCKETS.find(([, re]) => re.test(h)) ?? BUCKETS.find(([, re]) => re.test(q)) ?? ['other'])[0]
}

export type Q = { question?: string; header?: string; options?: Array<{ label?: string; description?: string }> }
/** The "(Recommended)" option, else the first; undefined for a question with no options (text, number). */
export function questionPick(q: Q) {
  const labels = (q.options ?? []).map(o => String(o.label ?? '')).filter(Boolean)
  if (!labels.length) return undefined
  const rec = labels.find(l => RECOMMENDED.test(l))
  return { pick: bare(rec ?? labels[0]), options: labels.map(bare), recommended: !!rec }
}
