/**
 * A chat's progress from its own hook events, no model call: the roles it delegated to,
 * its task list, and whether it is working, done, waiting on Kenneth or idle.
 * Pure, so the tests drive it with recorded payloads; hub-service.ts keeps the results.
 */
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { foldPathCase } from '../fs-utils'
import { redact } from './redact'
import { describeJob } from './mac-load'
import { displayPath, insidePath } from './windows'
import { questionBucket, readLearned, readSettings, RECOMMENDED, smartPick, stripRecommended, type Stats } from './smart-select'
import type { SmartSettings } from './types'
import { tuneOf } from './smart-tune'
import type { Ask, AskQuestion, BgJob, Choice, ChatProgress, DailyTrend, Helper, LoopEnd, OtherPick, Report, RoleStep, TaskRow, TestRun, ToolCall, TrendValue } from './types'

type Payload = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const RULES_MAX = 20
const STATUS = new Set(['pending', 'in_progress', 'completed'])
const RESET = new Set(['startup', 'clear'])
const ASKS = new Set(['permission_prompt', 'elicitation_dialog'])
// Tools with a dialog of their own: no Yes/No buttons, answer in the terminal.
const OWN_DIALOG = new Set(['AskUserQuestion', 'ExitPlanMode'])
const PREVIEW_MAX = 300
// A background subagent that never sends SubagentStop counts as gone an hour after its last call, at the lead's next Stop;
// a real one running longer shows done early. Raise it if that happens. Background shells and monitors share the cap.
export const RUNNING_CAP_MS = 60 * 60 * 1000
const BG_TOOLS = new Set(['Monitor'])
const ENDED = /<status>(completed|failed|killed|stopped)<\/status>/

/** The tool_use_ids a transcript's task-notifications report as ended. Monitor events carry no status, so they never count. */
export function finishedJobs(transcript: string): string[] {
  const ids = transcript.split('<task-notification>').slice(1).flatMap(n => {
    const body = n.split('</task-notification>')[0]
    const id = /<tool-use-id>([^<]+)<\/tool-use-id>/.exec(body)?.[1]
    return id && ENDED.test(body) ? [id] : []
  })
  return [...new Set(ids)]
}

/** A call that keeps running after it returns: a Monitor, or a Bash sent to the background. */
function bgJob(tool: string, payload: Payload, now: number): BgJob | undefined {
  const id = str(payload.tool_use_id)
  const input = (payload.tool_input ?? {}) as Payload
  const res = payload.tool_response as Payload | undefined
  if (!id || !(BG_TOOLS.has(tool) || (tool === 'Bash' && (str(res?.backgroundTaskId) || input.run_in_background === true)))) return undefined
  const label = cut(input.description, 60), task = str(res?.backgroundTaskId), command = cut(input.command, 120), agent = str(payload.agent_id)
  return { id, ...(label ? { label } : {}), ...(task ? { task } : {}), ...(command ? { command } : {}), ...(agent ? { agent } : {}), startedAt: now }
}

// One step of a shell chain, past env assignments.
const RUNNER = /^(?:(?:npm|pnpm|yarn|bun)(?:\s+(?:--dir|-C|--prefix|--cwd|--filter|-F)\s+\S+)*(?:\s+run)?\s+test\b|(?:npx\s+|bunx\s+|pnpm\s+exec\s+)?(?:tsx|node)\s(?:.*\s)?--test\b|(?:npx\s+|bunx\s+|pnpm\s+exec\s+|yarn\s+)?(?:vitest|jest)\b|(?:python3?\s+-m\s+|uv\s+run\s+)?pytest\b|go\s+test\b|cargo\s+test\b|claude\s+plugin\s+test\b)/
/** Whether a Bash command runs tests: a runner as the command word of some step, quoted text dropped first. Not a full shell parse. */
export const isTestCommand = (cmd: string) => cmd.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '""').split(/&&|\|\||[;|(\n]/).some(s => RUNNER.test(s.trim().replace(/^(?:\w+=\S*\s+)+/, '')))

// First failing test name, per runner: tap, node spec, vitest, jest, pytest, go, cargo.
const FIRST = [/^\s*not ok \d+ - (.+?)\s*(?:#.*)?$/m, /^\s*✖ (?!failing tests)(.+?)(?:\s+\([\d.]+m?s\))?$/m, /^\s*[×✕✗] (.+?)(?:\s+\d+(?:\.\d+)?m?s)?$/m,
  /^\s*● (.+)$/m, /^FAILED \S*::(\S+)/m, /^\s*--- FAIL: (\S+)/m, /^test (\S+) \.\.\. FAILED$/m]
const num = (re: RegExp, s: string) => { const m = re.exec(s); return m ? Number(m[1]) : undefined }

/** Counts, the first failing name and the last 8 lines of a test run's output, when it says. */
export function testOutcome(out: string): { failed?: number; total?: number; first?: string; tail: string[] } {
  const failed = num(/^[#ℹ]\s*fail (\d+)/m, out) ?? num(/(\d+) (?:failed|failing)\b/, out)
  const passed = num(/(\d+) (?:passed|passing)\b/, out)
  const total = num(/(\d+) total\b/, out) ?? num(/^[#ℹ]\s*tests (\d+)/m, out) ?? num(/^\s*Tests?\s.*\((\d+)\)/m, out) ?? (passed !== undefined ? passed + (failed ?? 0) : undefined)
  const first = FIRST.map(re => re.exec(out)?.[1]).find(Boolean)
  const tail = out.split('\n').map(l => plainText(l).trimEnd().slice(0, 160)).filter(l => l.trim()).slice(-8)
  return { ...(failed !== undefined ? { failed } : {}), ...(total !== undefined ? { total } : {}), ...(first ? { first: cut(first, 120)! } : {}), tail }
}

/** A finished test command; a pipe into tail exits 0, so a failed count counts too. Background and interrupted runs say nothing yet. */
function testRun(event: string, payload: Payload, now: number): TestRun | undefined {
  const command = str((payload.tool_input as Payload | undefined)?.command)
  if (payload.tool_name !== 'Bash' || !command || !isTestCommand(command)) return undefined
  const raw = payload.tool_response
  const res = raw && typeof raw === 'object' ? raw as Payload : {}
  if (payload.is_interrupt === true || (event === 'PostToolUse' && (res.interrupted === true || str(res.backgroundTaskId)))) return undefined
  const out = event === 'PostToolUse' ? typeof raw === 'string' ? raw : `${res.stdout ?? ''}\n${res.stderr ?? ''}` : String(payload.error ?? '').replace(/^Exit code \d+\n?/, '')
  const { tail, ...o } = testOutcome(out)
  return { command: cut(command, 160)!, ...describeJob('test', { command: `/bin/sh -c ${command}` }, []), ok: event === 'PostToolUse' && !o.failed, at: now, ...o, ...(tail.length ? { tail } : {}) }
}

// Jev verbs that make a model call; setup, status and the like do not.
// Only at a command position (start, or after ; & |), maybe behind python and a path; a grep or echo naming it is not a call.
const JEV = /(?:^|[;&|])\s*(?:python3?\s+)?(?:"[^"]*jev\.py"|'[^']*jev\.py'|[^\s;&|'"]*jev\.py)\s+(ask|route|match|gate|tune|bench|classify|check|score|verify)\b/
// The preset of that one command; quoted prompt text is dropped first, a quoted preset value kept.
const presetOf = (rest: string) => /--preset[ =]([\w.-]+)/.exec(rest.replace(/(--preset[ =])?(['"])(.*?)\2/g, (_m, p: string | undefined, _q, v: string) => p ? p + v : '').split(/[;&|]/)[0])?.[1]
const GEMINI = /gemini\.py['"]?(?:\s+"\$@"'?\s+_)?\s+(\w+)/
// claude at a command position, maybe by path; quoted prompt text is dropped first. Headless only: -p or --print.
const CLAUDE = /(?:^|[;&|])\s*(?:[^\s;&|'"]*\/)?claude\s+([^;&|]*)/
function claudeShell(cmd: string): Pick<Helper, 'ai' | 'role' | 'label'> | undefined {
  const args = CLAUDE.exec(cmd.replace(/(['"]).*?\1/g, '""'))?.[1]
  if (!args || !/(?:^|\s)(?:-p|--print)(?:\s|$)/.test(args)) return undefined
  const role = /--agent[ =]([\w.:-]+)/.exec(args)?.[1]?.split(':').pop()
  return role ? { ai: 'claude', role, label: role } : { ai: 'claude', label: 'claude -p' }
}
/** Work a call hands to another AI, labeled by its verb or tool, never its prompt. */
export function helperCall(tool: string, input: Payload): Pick<Helper, 'ai' | 'role' | 'label'> | undefined {
  const [, server, rest] = /^mcp__([^_]+(?:_[^_]+)*?)__(.+)$/.exec(tool) ?? []
  if (server?.includes('perplexity')) return { ai: 'perplexity', label: rest }
  if (server?.includes('gemini')) return { ai: 'gemini', label: rest }
  const px = /^perplexity_(.+)$/.exec(tool)
  if (px) return { ai: 'perplexity', label: px[1] }
  if (tool === 'Bash') {
    const cmd = str(input.command) ?? ''
    const j = JEV.exec(cmd)
    if (j) { const pre = presetOf(cmd.slice(j.index + j[0].length)); return { ai: 'jev', label: pre ? `${j[1]} ${pre}` : j[1] } }
    const g = GEMINI.exec(cmd)
    if (g) return { ai: 'gemini', label: g[1] }
    const c = claudeShell(cmd)
    if (c) return c
  }
  const role = tool === 'Agent' || tool === 'Task' ? str(input.subagent_type)?.split(':').pop() : undefined
  if (role?.endsWith('-codex')) return { ai: 'codex', role, label: cut(input.description, 60) ?? role }
  return undefined
}
const HELPERS_MAX = 8
const sameHelper = (a: Pick<Helper, 'ai' | 'role'>, b: Pick<Helper, 'ai' | 'role'>) => a.ai === b.ai && a.role === b.role
function helperStart(p: ChatProgress, c: Pick<Helper, 'ai' | 'role' | 'label'>, now: number): Helper[] {
  const was = p.helpers?.find(h => sameHelper(h, c))
  const h: Helper = { ai: c.ai, ...(c.role ? { role: c.role } : {}), label: c.label, state: 'working', since: now, last: now, count: (was?.count ?? 0) + 1 }
  return [...(p.helpers ?? []).filter(x => x !== was), h].slice(-HELPERS_MAX)
}
const helperEnd = (p: ChatProgress, c: Pick<Helper, 'ai' | 'role'>, now: number) =>
  p.helpers?.map(h => sameHelper(h, c) && h.state === 'working' ? { ...h, state: 'done' as const, last: now } : h)
// A helper whose end never came stops counting as working once its chat settles.
const idled = (hs?: Helper[]) => hs?.map(h => h.state === 'working' ? { ...h, state: 'idle' as const } : h)

/** Nothing runs any more: Done if the lead's last turn finished the work, else idle. */
const settled = (p: ChatProgress, now: number): ChatProgress => {
  const q = p.helpers ? { ...p, helpers: idled(p.helpers) } : p
  return q.finishing ? { ...q, state: 'done', finishedAt: now } : { ...q, state: 'idle' }
}

// A "Commit message:" heading, or "Commit message (<repo folder>):" for another repo, then its fenced block.
// Only a plain folder name counts as a repo; "(Other Repo)" or "(a/b)" leaves the block a plain one.
const COMMIT = /commit message(?:\s*\(([^)\s/\\]+)\))?[^\n]*\n+```[^\n]*\n([\s\S]*?)```/gi
const blocks = (text: string) => [...text.matchAll(COMMIT)].map(m => ({ repo: m[1]?.toLowerCase(), body: m[2].trim() })).filter(b => b.body)

/** The last plain "Commit message" block in the chat's last message: the chat's own repo. */
export function commitMessage(text: string): string | undefined {
  return blocks(text).filter(b => !b.repo).pop()?.body
}

/** The "Commit message (<repo folder>)" blocks, by lowercased folder name; a later one for the same folder wins. */
export function commitMessages(text: string): Record<string, string> {
  return Object.fromEntries(blocks(text).flatMap(b => (b.repo ? [[b.repo, b.body]] : [])))
}

/** Which of this window's open repos get which message: each named one to the repo of that folder name (any case),
 * the plain one to the deepest repo holding cwd. */
export function commitTargets(roots: string[], p: { cwd: string; commit?: string; commits?: Record<string, string> }): [string, string][] {
  const out: [string, string][] = []
  const base = (r: string) => path.basename(r).toLowerCase()
  const c = foldPathCase(p.cwd)
  const home = roots.filter(r => insidePath(r, p.cwd) || foldPathCase(r) === c).sort((a, b) => b.length - a.length)[0]
  // A block named for the chat's own repo is its plain one, for that repo only, never a namesake elsewhere.
  for (const [name, msg] of Object.entries(p.commits ?? {})) if (!home || name !== base(home)) for (const r of roots) if (base(r) === name) out.push([r, msg])
  const own = p.commit ?? (home ? p.commits?.[base(home)] : undefined)
  if (home && own) out.push([home, own])
  return out
}

/** Two commit messages as one: the new summary, the new body lines, the old summary as a bullet, then the old lines it lacks
 * (by trimmed text), in order. */
export function mergeCommit(old: string, add: string): string {
  const body = (m: string) => m.split('\n').slice(1).map(l => l.trimEnd()).filter(l => l.trim())
  const summary = add.split('\n')[0].trim(), was = old.split('\n')[0].trim()
  const lines = body(add)
  const have = new Set([summary, ...lines.map(l => l.trim())])
  const keep = (l: string) => { if (!have.has(l.trim())) { lines.push(l); have.add(l.trim()) } }
  if (was && !have.has(was)) keep(`- ${was}`)
  for (const l of body(old)) keep(l)
  return lines.length ? `${summary}\n\n${lines.join('\n')}` : summary
}

/**
 * The question a message ends on: its last paragraph, past any trailing fenced block, when that ends in '?'.
 * claude-mods usage-meter/hooks/register.ts endsAsking is the same rule; both test suites share one table of cases.
 */
export function askedQuestion(text: string): string | undefined {
  const last = text.replace(/\n*```[^\n]*\n(?:(?!```)[\s\S])*```\s*$/, '').trim().split(/\n\s*\n/).pop()?.trim() ?? ''
  if (!last.endsWith('?')) return undefined
  return cut(last.split(/(?<=[.!?])\s+/).pop(), PREVIEW_MAX)
}

const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/
// A whole section that only says so is empty; an item that merely opens with "Nothing" is real.
const NONE = /^\(?(none|nothing|n\/a|no (open |remaining |more )?(items?|tasks?|work))\)?[.!]?$/i
const EMPTY_LEFT = /^(?:none|nothing)(?: left| remaining)?(?: to do)?(?: for this chat| here)?(?:[.,;:]\s*(?:all )?(?:\d+ )?(?:tests|checks) (?:pass(?:ed)?|(?:are )?green))?[.!]?$/i
const REPORT_ITEM = 2000, REPORT_MAX = 12
// The whole label first: "Left (needs you)" and "Left for you" are the user's steps too. Done and Left go by the first word.
const YOU = 'for you|needs you|your steps|left for you|left \\(needs you\\)'
// A short For you line that opens with none or no ("No manual steps.") says it is empty; a longer one is a real step.
const NO_YOU = /^\(?(none|nothing|n\/a|no\b)/i
const emptyYou = (t: string) => NO_YOU.test(t) && t.split(/\s+/).length <= 6
/** inline: a bare "You: x" is a line of dialogue, not a section. */
const sectionOf = (label: string, inline = false): keyof Report | null => {
  if (new RegExp(`^(${YOU}${inline ? '' : '|you'})$`, 'i').test(label)) return 'you'
  const w = label.split(/[\s(:]/)[0]
  return /^done$/i.test(w) ? 'done' : /^(left|remaining|open|todo)$/i.test(w) ? 'left' : null
}

/** A standup's Done, For you and Left items: under a heading line ("**Left (needs you)**", "## Done", "Left:") or after an inline "Left: item". Undefined when the message has none. */
export function standup(text: string): Report | undefined {
  const out = { done: [] as string[], left: [] as string[], you: [] as string[] }
  let at: keyof Report | null = null, found = false, fence = false
  const add = (v: string) => {
    const item = cut(v.replace(/\*\*|__/g, ''), REPORT_ITEM)
    // "Three are new from this chat:" heads the items under it.
    if (item?.endsWith(':')) return
    if (at && item && out[at].length < REPORT_MAX) out[at].push(item)
  }
  for (const line of text.split('\n')) {
    const t = line.trim()
    if (t.startsWith('```')) { fence = !fence; at = null; continue }
    if (fence) continue
    // Heading on its own line: "## Left", "**Left (needs you)**", "**Left for you:**", "Left:".
    const own = /^#{1,6}\s+(.+)$/.exec(t)?.[1] ?? /^(?:\*\*|__)([^*_]+?)(?:\*\*|__):?$/.exec(t)?.[1] ?? new RegExp(`^(${YOU}|\\w+):$`, 'i').exec(t)?.[1]
    if (own !== undefined) {
      at = sectionOf(own.replace(/\*\*|__/g, '').trim().replace(/:$/, ''))
      found ||= !!at
      continue
    }
    // Inline label: "Left: item", "**Left:** item" or "- **Left:** item".
    const bare = t.replace(/^(?:[-*+]|\d+[.)])\s+/, '')
    const inline = new RegExp(`^(?:\\*\\*|__)?(${YOU}|\\w+)(?::(?:\\*\\*|__)|(?:\\*\\*|__)?:)\\s*(.+)$`, 'i').exec(bare)
    const sec = inline && sectionOf(inline[1], true)
    // For you only as a bullet or in bold; "For you: nothing to do" in prose is no standup.
    if (sec && (sec !== 'you' || bare !== t || /^(\*\*|__)/.test(bare))) {
      at = sec; found = true
      add(inline[2])
      continue
    }
    // "- **Risks:** none" next to "- **Left:** ..." is another section, not a Left item.
    if (inline && bare !== t && /^(\*\*|__)/.test(bare)) { at = null; continue }
    const item = ITEM.exec(line)
    if (item) add(item[1])
    else if (t && at && /^\s/.test(line) && out[at].length) out[at][out[at].length - 1] = cut(`${out[at][out[at].length - 1]} ${t}`, REPORT_ITEM)!
    else if (t && !t.endsWith(':')) at = null
  }
  if (out.done.length === 1 && NONE.test(out.done[0])) out.done = []
  out.left = out.left.filter(t => !NONE.test(t) && !EMPTY_LEFT.test(t))
  out.you = out.you.filter(t => !emptyYou(t))
  const { you, ...rest } = out
  return found ? { ...rest, ...(you.length ? { you } : {}) } : undefined
}

function rawTasks(p: ChatProgress, tool: string, input: Payload): TaskRow[] {
  if (tool === 'TodoWrite' && Array.isArray(input.todos)) {
    return input.todos.flatMap((t, i) => {
      const o = t as Payload
      const subject = str(o.content) ?? str(o.subject)
      return subject ? [{ id: String(i + 1), subject, status: STATUS.has(String(o.status)) ? o.status as TaskRow['status'] : 'pending' }] : []
    })
  }
  // Ids are counted here the way Claude Code numbers tasks (1, 2, ...); a chat that
  // deletes tasks can drift. Read the TaskCreate result instead if that ever shows up.
  if (tool === 'TaskCreate') {
    const subject = str(input.subject)
    return subject ? [...p.tasks, { id: String(p.tasks.length + 1), subject, status: 'pending' }] : p.tasks
  }
  if (tool === 'TaskUpdate') {
    const id = str(input.taskId)
    return p.tasks.map(t => t.id !== id ? t : {
      ...t,
      ...(STATUS.has(String(input.status)) ? { status: input.status as TaskRow['status'] } : {}),
      ...(str(input.subject) ? { subject: str(input.subject)! } : {}),
      ...(str(input.owner) ? { role: str(input.owner) } : {}),
    })
  }
  return p.tasks
}

/** The task list after a call, with start and finish times kept (TodoWrite rewrites the list, so rows match by subject). */
function tasksFrom(p: ChatProgress, tool: string, input: Payload, now: number): TaskRow[] {
  const next = rawTasks(p, tool, input)
  if (next === p.tasks) return next
  return next.map(t => {
    const was = p.tasks.find(o => o.id === t.id && o.subject === t.subject) ?? p.tasks.find(o => o.subject === t.subject)
    const startedAt = was?.startedAt ?? (t.status !== 'pending' ? now : undefined)
    const doneAt = t.status === 'completed' ? was?.doneAt ?? now : undefined
    const { startedAt: _s, doneAt: _d, ...rest } = t
    return { ...rest, ...(startedAt ? { startedAt } : {}), ...(doneAt ? { doneAt } : {}) }
  })
}

/** A short, safe label for what a tool call touches; never file contents or prompts (the hub is read over the LAN). Kenneth's own asks ride on ChatProgress.asked, token gated. */
export function toolTarget(tool: string, input: Payload): string | undefined {
  const path = str(input.file_path) ?? str(input.notebook_path) ?? str(input.path)
  let t: string | undefined
  if (tool === 'Bash') t = str(input.command)?.slice(0, 40)
  else if (tool === 'apply_patch') {
    const file = /\*\*\* (?:Update|Add|Delete) File:\s*(.+)/.exec(str(input.command) ?? '')?.[1]
    t = file ? displayPath(file.trim()) : undefined
  }
  else if (tool === 'WebFetch') { try { t = new URL(String(input.url)).host } catch { t = undefined } }
  else if (tool === 'Agent' || tool === 'Task') t = str(input.subagent_type) ?? str(input.description)
  else if (tool === 'WebSearch') t = str(input.query)
  else if (tool === 'Skill') t = str(input.skill)
  else t = str(input.pattern) ?? (path ? displayPath(path) : undefined)
  return t ? plainText(t).slice(0, 48).trim() || undefined : undefined
}

const cut = (v: unknown, n: number) => {
  const t = str(v)
  if (!t) return undefined
  const p = plainText(t)
  // Past n, back up to the last space so a word is never split; one huge word (a path, a hash) still hard cuts.
  const hard = p.slice(0, n), soft = hard.replace(/\s+\S*$/, '')
  return (p.length <= n ? p : soft.length >= n / 2 ? soft : hard).trim() || undefined
}
/** Ties a permission prompt to the tool call it is for, so that call's end clears it. */
const callKey = (tool: string, input: unknown) => createHash('sha1').update(`${tool}\n${JSON.stringify(input ?? {})}`).digest('hex').slice(0, 12)

/** What a permission prompt will run: the command, path or URL, cut short. */
export function askPreview(input: Payload): string | undefined {
  return cut(input.command ?? input.file_path ?? input.notebook_path ?? input.url ?? input.path ?? input.pattern, PREVIEW_MAX)
}

/** The terminal's option 2 is the first suggestion; only rule and folder ones are known to read this way. */
function alwaysLabel(s: Payload | undefined): string | undefined {
  if (s?.type === 'addRules' && Array.isArray(s.rules)) {
    const r = s.rules[0] as Payload | undefined
    const what = cut(r?.ruleContent, 80) ?? cut(r?.toolName, 80)
    return what && `Yes, and don't ask again for: ${what}`
  }
  if (s?.type === 'addDirectories' && Array.isArray(s.directories)) {
    const dir = cut(s.directories[0], 120)?.split(/[\\/]/).filter(Boolean).pop()
    return dir && `Yes, and always allow access to ${dir}/ from this project`
  }
  return undefined
}

/** A PermissionRequest as the terminal shows it: Yes, maybe a don't-ask-again, No. */
export function permissionAsk(payload: Payload, now: number): Ask | undefined {
  const tool = str(payload.tool_name)
  if (!tool || OWN_DIALOG.has(tool)) return undefined
  const input = (payload.tool_input ?? {}) as Payload
  if (typeof payload.turn_id === 'string') {
    const { description: _description, ...callInput } = input
    const preview = askPreview(input)
    return { id: `${payload.turn_id}.${callKey(tool, callInput)}`, kind: 'permission', codex: true, tool: cut(tool, 60)!, ...(preview ? { preview } : {}), options: ['Yes', 'No'] }
  }
  const sugg = Array.isArray(payload.permission_suggestions) ? payload.permission_suggestions[0] as Payload : undefined
  const always = alwaysLabel(sugg)
  const preview = askPreview(input)
  return { id: `${now.toString(36)}.${callKey(tool, payload.tool_input)}`, kind: 'permission', tool: cut(tool, 60)!, ...(preview ? { preview } : {}), options: ['Yes', ...(always ? [always] : []), 'No'] }
}

/** The option marked (Recommended), or the one the learned rates prefer over it, with its learned rate for the question's header. */
function smartOption(header: string | undefined, question: string, options: string[], stats: Stats, settings: SmartSettings): AskQuestion['smart'] {
  const rule = options.findIndex(o => RECOMMENDED.test(o))
  if (rule < 0) return undefined
  const task = questionBucket(header, question)
  const bare = options.map(stripRecommended)
  const tune = tuneOf(settings, 'question')
  if (tune.mode === 'off') return undefined
  const best = tune.mode === 'fixed' ? rule : bare.indexOf(smartPick('question', task, bare[rule], bare, stats, tune).pick)
  // Labels rarely repeat across questions: under 5 of this label, the rate is the bucket's whole record.
  const cells = Object.values(stats.question?.[task] ?? {}), own = stats.question?.[task]?.[bare[best]]
  const c = own && own.n >= 5 ? own : { n: cells.reduce((a, x) => a + x.n, 0), useful: cells.reduce((a, x) => a + x.useful, 0) }
  return { option: best, ...(c.n ? { rate: c.useful / c.n, n: c.n } : {}) }
}

/** An AskUserQuestion's questions, capped; undefined when any is unreadable, since the keys go one per question. */
export function questionAsk(id: string, input: Payload, stats: Stats = readLearned(), settings: SmartSettings = readSettings()): Ask | undefined {
  const raw = Array.isArray(input.questions) ? input.questions.slice(0, 4) : []
  const questions: AskQuestion[] = raw.flatMap(q => {
    const o = (q ?? {}) as Payload
    const question = cut(o.question, PREVIEW_MAX)
    const options = (Array.isArray(o.options) ? o.options : []).slice(0, 8).map(x => cut((x as Payload)?.label, 80) ?? '')
    if (!question || !options.length || options.includes('')) return []
    const header = cut(o.header, 40)
    // Same order as options; only sent when some option has one.
    const details = (o.options as Payload[]).slice(0, 8).map(x => cut(x?.description, 140) ?? '')
    const smart = smartOption(header, question, options, stats, settings)
    return [{ ...(header ? { header } : {}), question, options, ...(details.some(Boolean) ? { details } : {}), ...(o.multiSelect === true ? { multiSelect: true } : {}), ...(smart ? { smart } : {}) }]
  })
  return questions.length && questions.length === raw.length ? { id: cut(id, 80) ?? id, kind: 'question', tool: 'AskUserQuestion', options: [], questions } : undefined
}

export const OTHER_MAX = 200
/** Other text as it may go into a terminal: no control characters (so no escapes or newlines), one line, cut short. */
// Cut by code point, so an emoji at the cut is never halved.
export const otherText = (s: string) => Array.from(s.replace(/[\p{Cc}\u2028\u2029]/gu, ' ').replace(/\s+/g, ' ').trim()).slice(0, OTHER_MAX).join('').trim()

const DOWN = '\x1b[B'
const isOther = (c: Choice[number]): c is OtherPick => typeof c === 'object' && !Array.isArray(c)

/**
 * The keys an answer takes in the terminal, or why it cannot be typed. Checked against claude 2.1.314:
 * a permission dialog takes 1 for Yes and 2 for its first suggestion; No has no fixed number (auto mode's
 * option sits before it), so it goes as Esc, which the dialog reads as No.
 * AskUserQuestion: a single-select question takes the option's number and moves on; its Other (Type something,
 * one past the options) takes the number, the text and Enter. A multiSelect question toggles by number without
 * moving the cursor, which stays on row 1; Down walks to Type something (typing ticks it) and on to Next, then
 * Enter. Several questions, or any multiSelect one, end on a review whose option 1 is Submit.
 */
export function askKeys(ask: Ask, picked: Choice): string[] | string {
  const bad = 'that is not one of the options'
  if (ask.kind === 'select') {
    const i = picked[0]
    return picked.length === 1 && typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < ask.options.length ? [String(i + 1)] : bad
  }
  if (ask.kind === 'permission') {
    const i = picked[0]
    if (picked.length !== 1 || typeof i !== 'number' || !(i >= 0 && i < ask.options.length)) return bad
    if (ask.codex) return [i === 0 ? 'y' : '\x1b']
    return [i === ask.options.length - 1 ? '\x1b' : String(i + 1)]
  }
  const qs = ask.questions ?? []
  if (picked.length !== qs.length) return bad
  const keys: string[] = []
  for (const [n, q] of qs.entries()) {
    const c = picked[n], n1 = q.options.length
    const other = isOther(c) ? otherText(String(c.other ?? '')) : undefined
    if (other === '') return 'type something for Other'
    const picks = isOther(c) ? c.picks ?? [] : [c].flat()
    if (!picks.every(i => Number.isInteger(i) && i >= 0 && i < n1) || new Set(picks).size !== picks.length) return bad
    if (!q.multiSelect) {
      if (Array.isArray(c)) return bad
      if (other !== undefined && !picks.length) keys.push(String(n1 + 1), other, '\r')
      else if (picks.length === 1 && other === undefined) keys.push(String(picks[0] + 1))
      else return bad
      continue
    }
    if (!picks.length && other === undefined) return 'pick at least one'
    keys.push(...picks.map(i => String(i + 1)))
    if (other !== undefined) keys.push(...Array(n1).fill(DOWN), other, DOWN, '\r')
    else keys.push(...Array(n1 + 1).fill(DOWN), '\r')
  }
  return qs.length > 1 || qs.some(q => q.multiSelect) ? [...keys, '1'] : keys
}

// Newest MAX_ASKS kept; more parallel prompts than that lose the oldest until Stop clears them.
const MAX_ASKS = 6
const ASKED_ITEM = 200, ASKED_MAX = 8
/** StopFailure errors that clear up by waiting; hub-service.ts retries these after the reset. */
export const LIMITS = new Set(['rate_limit'])
const LIMIT_TEXT = 'Paused: usage limit. It continues by itself after the limit resets.'
const NO_ASK = { question: undefined, ask: undefined, asks: undefined, plan: undefined, planText: undefined }
const PLAN_READY = 'Plan ready for your approval'
// Every window and phone polls the state, so a plan stops here.
const PLAN_MAX = 8000
/** A plan to read before approving: keys out, a long one cut at a line end with its code block closed. */
function planOf(v: unknown): string | undefined {
  const t = redact(str(v) ?? '')
  if (t.length <= PLAN_MAX) return t || undefined
  const head = t.slice(0, PLAN_MAX), end = head.lastIndexOf('\n')
  const cut = end > PLAN_MAX / 2 ? head.slice(0, end) : head.replace(/\s\S*$/, ''), open = (cut.match(/^\s*```/gm)?.length ?? 0) % 2
  return `${cut}${open ? '\n```' : ''}\n\nThe rest of the plan is in the chat's terminal.`
}
const planOpen = (p: ChatProgress) => !!p.plan && [...(p.tools ?? [])].reverse().find(t => t.role === 'lead')?.tool === 'ExitPlanMode'
export const askText = (a: Ask) => a.kind === 'question' ? a.questions![0].question : a.kind === 'select' ? a.preview ?? a.tool : `${a.codex ? 'Codex' : 'Claude'} needs your permission to use ${a.tool}`
/** The terminal shows waiting prompts one at a time, oldest first; ask is that one. */
function withAsks(p: ChatProgress, asks: Ask[]): ChatProgress {
  const q = asks.slice(-MAX_ASKS)
  return q.length ? { ...p, state: 'needs-you', question: askText(q[0]), ask: q[0], asks: q } : { ...p, state: 'working', ...NO_ASK, waiting: undefined }
}
const pendingAsks = (p: ChatProgress) => p.asks ?? (p.ask ? [p.ask] : [])

/** p with a prompt from the ask tool, once. */
export const addAsk = (p: ChatProgress, ask: Ask): ChatProgress => pendingAsks(p).some(a => a.id === ask.id) ? p : withAsks(p, [...pendingAsks(p), ask])

/** p without the prompt answered from Switchboard; the next one waiting shows. */
export function dropAsk(p: ChatProgress, askId: string): ChatProgress {
  const asks = pendingAsks(p)
  return asks.some(a => a.id === askId) ? withAsks(p, asks.filter(a => a.id !== askId)) : p
}

/** p without the held Code Mode questions in ids; with none left it settles as its turn's Stop would have. */
export function dropHeld(p: ChatProgress, ids: Set<string>, now: number): ChatProgress {
  const asks = pendingAsks(p), left = asks.filter(a => !ids.has(a.id))
  if (left.length === asks.length) return p
  if (left.length) return withAsks(p, left)
  const q = { ...p, ...NO_ASK }
  return q.running || q.jobs ? { ...q, state: 'working', waiting: true } : settled({ ...q, waiting: undefined }, now)
}

/** Running subagents always stay; finished ones only the MAX_DONE that ended last. */
const MAX_DONE = 12
/** Tool calls kept per chat, for the Lanes timeline; each is tool, a 48-char target, role and time (about 90 bytes). */
export const TOOLS_MAX = 200
function trim(roles: RoleStep[]): RoleStep[] {
  const done = roles.filter(r => r.state === 'done')
  if (done.length <= MAX_DONE) return roles
  const gone = new Set(done.sort((a, b) => (a.at ?? a.startedAt) - (b.at ?? b.startedAt)).slice(0, done.length - MAX_DONE))
  return roles.filter(r => !gone.has(r))
}
/** Done, with when it ended: now on its own stop, its last call when a Stop gives up on it. */
const finish = (r: RoleStep, end = r.at ?? r.startedAt): RoleStep => r.state === 'done' ? r : { ...r, state: 'done', at: end }

// A subagent call this soon after its SubagentStop is a late hook, not a new run.
const LATE_MS = 5000
const ENDED_MAX = 24
/** p.ended with id stopped now; only the newest few, since a late hook comes within LATE_MS. */
const endedAt = (p: ChatProgress, id: string, now: number) => Object.fromEntries([...Object.entries(p.ended ?? {}).filter(([k]) => k !== id), [id, now] as const].slice(-ENDED_MAX))
/** A subagent's own call: it runs, even when its SubagentStart was lost (the hook post gives up after a second). A settled chat is busy again. */
function seen(p: ChatProgress, id: string, role: string | undefined, now: number): ChatProgress {
  const r = p.roles.find(x => x.id === id), on = p.running?.includes(id)
  if (!on && now - (p.ended?.[id] ?? -Infinity) < LATE_MS) return p
  const roles = r ? p.roles.map(x => x === r ? { ...x, state: 'active' as const, at: now } : x) : trim([...p.roles, { id, role: role ?? 'subagent', state: 'active', startedAt: now, at: now }])
  if (on) return { ...p, roles }
  const busy = p.state === 'idle' || p.state === 'done' ? { state: 'working' as const, waiting: true } : {}
  return { ...p, roles, running: [...(p.running ?? []), id], ...busy }
}

/** The subagent whose run a call waited for: a foreground Agent, or a SendMessage that resumed one and hands its report
 * back inline. web-fetch sends no SubagentStart or SubagentStop, so this is its only end (claude 2.1.332). */
function agentOver(payload: Payload): string | undefined {
  const tool = str(payload.tool_name), res = payload.tool_response as Payload | undefined
  if (tool === 'Agent' || tool === 'Task') return res?.status === 'completed' ? str(res.agentId) : undefined
  return tool === 'SendMessage' && res?.inlineHandback ? str((res.pin as Payload | undefined)?.id) : undefined
}

/** The next progress for one hook payload; undefined once the chat has ended. */
export function step(prev: ChatProgress | undefined, payload: Payload, now: number): ChatProgress | undefined {
  const sessionId = str(payload.session_id)
  const event = str(payload.hook_event_name)
  if (!sessionId || !event) return prev
  if (payload.codex_run !== undefined) {
    const call = ['PreToolUse', 'PostToolUse', 'PostToolUseFailure'].includes(event)
    if (!call && event !== 'SessionStart') return prev
    const codexRun = str(payload.codex_run), roleRun = str(payload.role_run)
    if (!prev || !codexRun || !roleRun) return prev
    // shortcut: jobs of one role bind in start order (oldest free row at the run's SessionStart); a run whose codex exec starts out of order swaps rows.
    const live = (r: RoleStep) => r.state === 'active' && !!prev.running?.includes(r.id)
    const row = prev.roles.find(r => live(r) && r.codex === codexRun) ?? prev.roles.find(r => live(r) && r.role === roleRun && !r.codex)
    if (!row) return prev
    const before = { ...prev, roles: prev.roles.map(r => r === row ? { ...r, codex: codexRun } : r) }
    if (!call) return before
    const reduced = step(before, { ...payload, agent_id: row.id, agent_type: roleRun, codex_run: undefined }, now)
    return reduced && { ...reduced, state: prev.state, question: prev.question, ask: prev.ask, asks: prev.asks, waiting: prev.waiting, plan: prev.plan, planText: prev.planText }
  }
  if (event === 'SessionEnd') return undefined
  // A score can land after its chat ended; it says nothing runs.
  if (event === 'SwitchboardCovered' && !prev) return undefined
  // Compact and resume send SessionStart on the same chat; only a new one or /clear starts over.
  const base: ChatProgress = prev && !(event === 'SessionStart' && RESET.has(String(payload.source)))
    ? prev
    // A subagent's own hook says nothing about the lead (cache-keeper's fork pings an idle chat); seen() wakes it if one is really busy.
    : { sessionId, cwd: str(payload.cwd) ?? '', state: str(payload.agent_id) ? 'idle' : 'working', roles: [], tasks: [], startedAt: now, at: now }
  // A resumed chat is a new process: the old one's background subagents are gone and send no SubagentStop.
  const p: ChatProgress = event === 'SessionStart' && payload.source === 'resume' ? { ...base, at: now, running: undefined, waiting: undefined, jobs: undefined, subJobs: undefined } : { ...base, at: now }
  const role = str(payload.agent_type)
  // A subagent's own events (a background one runs on after Stop) touch its role and tasks, never the chat's state.
  const sub = !!str(payload.agent_id)
  switch (event) {
    case 'SubagentStart': {
      if (!role) return p
      const id = str(payload.agent_id) ?? role
      return { ...p, ...(sub ? {} : { state: 'working', ...NO_ASK }), roles: trim([...p.roles.filter(r => r.id !== id), { id, role, state: 'active', startedAt: now }]), running: [...(p.running ?? []).filter(x => x !== id), id] }
    }
    case 'SubagentStop': {
      const id = str(payload.agent_id) ?? role
      // No id match (an old payload): the oldest running one of that role.
      const hit = p.roles.find(r => r.id === id) ?? p.roles.find(r => r.role === role && r.state === 'active')
      const { running: was, ...rest } = p
      const running = was?.filter(x => x !== id && x !== hit?.id)
      const q: ChatProgress = running?.length ? { ...rest, running } : rest
      const gone = hit?.id ?? id
      const q2: ChatProgress = gone ? { ...q, ended: endedAt(q, gone, now) } : q
      const r0 = hit ? { ...q2, roles: trim(q2.roles.map(r => r === hit ? finish(r, now) : r)) } : q2
      // hub-service.ts reads its transcript; a job not ended there outlives the agent.
      const over = new Set(Array.isArray(payload.bg_finished) ? payload.bg_finished.map(String) : [])
      const subJobs = r0.subJobs?.filter(j => !over.has(j.id))
      const codex = role?.split(':').pop()
      const r = { ...r0, subJobs: subJobs?.length ? subJobs : undefined, ...(codex?.endsWith('-codex') && r0.helpers ? { helpers: helperEnd(r0, { ai: 'codex', role: codex }, now) } : {}) }
      if (!q.waiting || running?.length || q.jobs?.length) return r
      // A finished subagent always starts another lead turn, so a turn that ended with a block or every task done
      // stays wrapping up until that Stop decides; settle() covers a Stop that never comes. A plain turn goes idle now.
      if (q.finishing) return r
      const { waiting: _, ...after } = r
      return { ...after, state: 'idle' }
    }
    case 'PreToolUse': {
      const tool = str(payload.tool_name) ?? ''
      const input = (payload.tool_input ?? {}) as Payload
      const target = toolTarget(tool, input)
      const call: ToolCall = { tool, ...(target ? { target } : {}), role: sub ? role ?? 'subagent' : 'lead', at: now }
      if (tool !== 'Poll') p.tools = [...(p.tools ?? []), call].slice(-TOOLS_MAX)
      const helper = helperCall(tool, input)
      if (helper) p.helpers = helperStart(p, helper, now)
      // A subagent's own TodoWrite is its private list; only the shared task tools reach the chat's list.
      if (sub) { const q = seen(p, str(payload.agent_id)!, role, now); return tool === 'TodoWrite' ? q : { ...q, tasks: tasksFrom(q, tool, input, now) } }
      delete p.limited
      if (tool === 'AskUserQuestion') {
        const ask = questionAsk(str(payload.tool_use_id) ?? String(now), input)
        if (ask) return withAsks(p, [...pendingAsks(p), ask])
        const q = Array.isArray(input.questions) ? str((input.questions[0] as Payload)?.question) : undefined
        return { ...p, state: 'needs-you', question: q ?? 'A question for you' }
      }
      // Its choices change with the mode, so the card takes them off the screen (hub-service trueUp), never a fixed list.
      if (tool === 'ExitPlanMode') {
        const subs = pendingAsks(p).filter(a => a.sub), plan = str(payload.tool_use_id) ?? String(now)
        const own = { plan, planText: planOf(input.plan) }
        return subs.length ? withAsks({ ...p, ...own }, subs) : { ...p, state: 'needs-you', ...NO_ASK, question: PLAN_READY, ...own }
      }
      // The lead moved on, so its own prompts are done; a subagent's still wait. In Code Mode calls
      // made by code (repl_ ids) and polls keep coming while a question is open; its PostToolUse or the next prompt ends it.
      const inCode = tool === 'Poll' || tool === 'REPL' || str(payload.tool_use_id)?.startsWith('repl_')
      return withAsks({ ...p, waiting: undefined, tasks: tasksFrom(p, tool, input, now) }, inCode ? pendingAsks(p) : pendingAsks(p).filter(a => a.sub))
    }
    case 'UserPromptSubmit': {
      if (sub) return p
      // Kenneth's own asks, for the done receipt; mod prompts, task notifications and bare reminders are not his.
      const said = cut(askedText(String(payload.prompt ?? '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')) ?? '', ASKED_ITEM)
      // covered scores the old asks by index, so a new one drops them.
      const q: ChatProgress = said ? { ...p, asked: [...(p.asked ?? []), said].slice(-ASKED_MAX), covered: undefined } : p
      // While limited the prompt may fail with no hook at all; the warning stays until real progress.
      return q.limited ? q : { ...q, state: 'working', ...NO_ASK, waiting: undefined }
    }
    case 'PostToolUse':
    case 'PostToolUseFailure': {
      const job = event === 'PostToolUse' ? bgJob(str(payload.tool_name) ?? '', payload, now) : undefined
      // A subagent's job never holds the chat: only the stuck check (stuck.ts) watches it.
      if (job && sub) p.subJobs = [...(p.subJobs ?? []).filter(j => j.id !== job.id), job]
      else if (job) p.jobs = [...(p.jobs ?? []).filter(j => j.id !== job.id), job]
      // A codex subagent ends on its SubagentStop; its Agent call returns at once when it runs in the background.
      const helper = helperCall(str(payload.tool_name) ?? '', (payload.tool_input ?? {}) as Payload)
      if (helper && helper.ai !== 'codex') p.helpers = helperEnd(p, helper, now)
      const tests = testRun(event, payload, now)
      if (tests) p.tests = tests
      // A subagent stopped with TaskStop sends no SubagentStop, a stopped shell no notification.
      const stopTask = event === 'PostToolUse' && payload.tool_name === 'TaskStop' ? str((payload.tool_input as Payload | undefined)?.task_id) : undefined
      if (stopTask && p.subJobs) {
        const jobs = p.subJobs.filter(j => j.task !== stopTask)
        p.subJobs = jobs.length ? jobs : undefined
      }
      // A subagent's own TaskStop ends only subagent jobs, never a running agent or the lead's shell.
      const stopped = sub ? undefined : stopTask
      if (stopped && p.jobs) {
        const jobs = p.jobs.filter(j => j.task !== stopped)
        p.jobs = jobs.length ? jobs : undefined
      }
      const over = stopped ?? (event === 'PostToolUse' ? agentOver(payload) : undefined)
      if (over && p.running?.includes(over)) {
        const running = p.running.filter(x => x !== over)
        p.running = running.length ? running : undefined
        p.roles = p.roles.map(r => r.id === over ? finish(r, now) : r)
        p.ended = endedAt(p, over, now)
      }
      // A call ending is the answer to the prompt it raised: same tool_use_id (a question) or same tool and input.
      if (!sub && payload.tool_name === 'ExitPlanMode') { delete p.plan; delete p.planText }
      const asks = pendingAsks(p), id = str(payload.tool_use_id)
      const key = `.${callKey(str(payload.tool_name) ?? '', payload.tool_input)}`
      const i = asks.findIndex(a => a.id === id || a.id.endsWith(key))
      if (i < 0) return sub ? p : asks.length ? p : { ...p, state: 'working', question: undefined, waiting: undefined }
      const left = asks.filter((_, n) => n !== i)
      // The plan dialog was queued behind a subagent's prompt; it shows now.
      if (!left.length && asks[i].sub && planOpen(p)) return { ...p, state: 'needs-you', ...NO_ASK, question: PLAN_READY, plan: p.plan, planText: p.planText }
      return withAsks(p, left)
    }
    case 'PermissionRequest': {
      // Comes just before the dialog; a subagent's counts too.
      const ask = permissionAsk(payload, now)
      return ask ? withAsks(p, [...pendingAsks(p), sub ? { ...ask, sub: true } : ask]) : p
    }
    case 'Notification':
      // A prompt waits on Kenneth whoever raised it, so a subagent's counts too. One with buttons keeps its text, so it notifies once.
      return ASKS.has(String(payload.notification_type)) ? { ...p, state: 'needs-you', question: (p.ask && p.question) || (str(payload.message) ?? 'Permission needed') } : p
    case 'Stop': {
      delete p.limited
      delete p.covered
      // An older block stays for Copy and Source Control, but only this turn's own block counts toward Done.
      const own = commitMessage(String(payload.last_assistant_message ?? ''))
      const named = commitMessages(String(payload.last_assistant_message ?? ''))
      // A block named for a folder the chat sits in is its own plain one; the plain block wins when both are there.
      const mine = String(payload.cwd ?? p.cwd).split(/[\\/]/).reverse().map(x => x.toLowerCase()).find(x => named[x])
      const self = mine ? named[mine] : undefined
      if (mine) delete named[mine]
      const open = p.tasks.some(t => t.status !== 'completed')
      const report = standup(String(payload.last_assistant_message ?? ''))
      // A standup with Done items counts too: a chat with nothing to change has no commit block. In a usage pause it only says where the chat stopped.
      const finishing = !open && (!!(own ?? self) || (!payload.paused && (p.tasks.length > 0 || !!report?.done.length))) ? true as const : undefined
      const fresh = (at: number) => now - at <= RUNNING_CAP_MS
      // Fresh by its last call, so a long busy subagent is not dropped an hour after it started.
      const bg = new Set(p.running?.filter(id => { const r = p.roles.find(r => r.id === id); return !!r && fresh(r.at ?? r.startedAt) }))
      // hub-service.ts reads the ended ones from the transcript; no hook fires when a background shell ends.
      const ended = new Set(Array.isArray(payload.bg_finished) ? payload.bg_finished.map(String) : [])
      const jobs = p.jobs?.filter(j => !ended.has(j.id) && fresh(j.startedAt))
      const subJobs = p.subJobs?.filter(j => !ended.has(j.id) && fresh(j.startedAt))
      const roles = trim(p.roles.map(r => bg.has(r.id) ? r : finish(r)))
      const q: ChatProgress = { ...p, roles, commit: own ?? self ?? p.commit, commits: Object.keys(named).length ? named : p.commits, report, running: bg.size ? [...bg] : undefined, jobs: jobs?.length ? jobs : undefined, subJobs: subJobs?.length ? subJobs : undefined, finishing, ...NO_ASK }
      // A Code Mode question (repl_ id) stays on screen after its script and turn end; its PostToolUse or the next prompt ends it.
      const held = pendingAsks(p).filter(a => a.kind === 'question' && !a.sub && a.id.startsWith('repl_'))
      if (held.length) return withAsks({ ...q, waiting: undefined }, held)
      // Codex ends the turn on its plan and then asks in the terminal whether to build it.
      const planText = planOf(payload.codex_plan)
      if (planText) return { ...q, state: 'needs-you', question: PLAN_READY, planText, finishing: undefined, waiting: undefined }
      // Anything still running keeps the chat working, wrapping up, whatever the message said.
      if (q.running || q.jobs) return { ...q, state: 'working', waiting: true }
      // A turn that ends asking in plain text waits on Kenneth like a prompt does.
      const asked = finishing ? undefined : askedQuestion(String(payload.last_assistant_message ?? ''))
      if (asked) return { ...q, state: 'needs-you', question: asked, waiting: undefined }
      return settled({ ...q, waiting: undefined }, now)
    }
    case 'StopFailure': {
      // A turn killed by an API error sends this instead of Stop. A prompt sent while limited just fails again, so only real progress clears it.
      if (sub) return p
      const error = str(payload.error) ?? 'unknown'
      const question = LIMITS.has(error) ? LIMIT_TEXT : `API error (${error}): ${cut(payload.last_assistant_message, PREVIEW_MAX) ?? str(payload.error_details) ?? 'the turn ended'}`
      const keep = new Set(p.running)
      const roles = trim(p.roles.map(r => keep.has(r.id) ? r : finish(r)))
      return { ...p, ...NO_ASK, roles, finishing: undefined, waiting: undefined, state: 'needs-you', question, limited: LIMITS.has(error) ? { at: now, error } : undefined }
    }
    case 'PostCompact':
      return { ...p, compacted: { at: now, trigger: str(payload.trigger) ?? 'auto' } }
    case 'PermissionDenied': {
      const tool = str(payload.tool_name) ?? 'a tool', target = toolTarget(tool, (payload.tool_input ?? {}) as Payload)
      return { ...p, denied: { at: now, tool, ...(target ? { target } : {}), ...(cut(payload.reason, PREVIEW_MAX) ? { reason: cut(payload.reason, PREVIEW_MAX) } : {}) } }
    }
    case 'InstructionsLoaded': {
      const f = str(payload.file_path)?.split(/[\\/]/).filter(Boolean).slice(-2).join('/')
      return f && !p.rules?.includes(f) ? { ...p, rules: [...(p.rules ?? []), f].slice(-RULES_MAX) } : p
    }
    case 'TaskCompleted': {
      // TaskCreate/TaskUpdate calls already keep the list; this covers a teammate finishing its turn. TaskCreated adds nothing for the same reason.
      const id = str(payload.task_id), subject = str(payload.task_subject)
      const t = p.tasks.find(t => t.status !== 'completed' && (t.id === id || t.subject === subject))
      return t ? { ...p, tasks: p.tasks.map(o => o === t ? { ...o, status: 'completed', doneAt: now, startedAt: o.startedAt ?? now } : o) } : p
    }
    case 'SwitchboardCovered':
      // Sent by the window that ran the check (coverage.ts), to itself and every mirror.
      return p.state === 'done' && Array.isArray(payload.scores) ? { ...p, covered: payload.scores.map(s => typeof s === 'number' ? s : null) } : p
    // true-state.ts made these up from the chat's own status, for a hook this window missed.
    case 'SwitchboardBusy':
      return { ...p, state: 'working', ...NO_ASK, waiting: undefined }
    case 'SwitchboardIdle':
      return { ...p, state: 'idle', ...NO_ASK, finishing: undefined }
    case 'SwitchboardStopped':
      return { ...stopped(p), ...NO_ASK, limited: undefined }
    case 'SwitchboardWaiting': {
      const q: ChatProgress = { ...p, state: 'needs-you', question: str(payload.message), planText: planOf(payload.plan) ?? p.planText }
      return payload.recovered_ask && typeof payload.recovered_ask === 'object' ? addAsk(q, payload.recovered_ask as Ask) : q
    }
    default:
      return p
  }
}

/** A chat waiting on background subagents or jobs that sent nothing for the cap has nothing left running. */
export function settle(p: ChatProgress, now: number): ChatProgress {
  return !p.waiting || now - p.at < RUNNING_CAP_MS ? p : stopped(p)
}

/** Idle, its subagents and jobs counted as ended. */
function stopped(p: ChatProgress): ChatProgress {
  const { waiting: _, running: __, jobs: ___, subJobs: ____, finishing: _____, ...rest } = p
  return { ...rest, state: 'idle', roles: rest.roles.map(r => r.state === 'active' ? { ...r, state: 'done' as const } : r), ...(rest.helpers ? { helpers: idled(rest.helpers) } : {}) }
}

// notify.ts rules, here so the tests reach them without vscode.

/** At or under this Jev score, a request counts as not covered (coverage.ts). */
export const MISSED = 0.2
/** Requests Jev says the Done list does not cover; scores for another set of asks count for nothing. */
export const missed = (p: ChatProgress) => p.covered?.length !== p.asked?.length ? [] : (p.asked ?? []).flatMap((a, i) => { const s = p.covered?.[i]; const t = s !== null && s !== undefined && s <= MISSED ? workText(a, true) : undefined; return t ? [t] : [] })

// Pasted blocks, other chats' messages and harness text arrive wrapped; only these tags, closed or not.
const WRAPPED = /<(pasted_content|cross-session-message|system-reminder|task-notification|command-[\w-]+)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi
export const stripWrapped = (text: string) => text.replace(WRAPPED, ' ').replace(/\s+/g, ' ').trim()
// Harness prompts and nudges to the chat itself, on lowercased words, anchored so a real task that mentions them stays.
const NUDGE = /^your claude ai usage limit has reset\b|^(is there )?anything else( (to do|left|that needs doing|that needs to be done|to work on))?( here| now)?$|^(please )?(do|finish) (what is|what s|whatever is) left$|^is (everything|it all|that all|it) (done|finished)\b|^(it )?(seems|looks) like (the )?\w+ (is|got) stuck( please fix( it)?)?$/
// The standing ask for a full commit message, never a task.
const COMMIT_ASK = /\b(make|write|put|give)( me)?( the| a)? full commit message\b/
/** The to-do run prompt's first line (runMessage in todo.ts). */
export const RUN_PROMPT = 'Switchboard to-do, in this order:'
// Prompts Switchboard sends a chat itself: to-do runs, handoffs and resumes, check-backs, stuck notices, card links.
const MACHINE_START = new RegExp(`^(Switchboard:|<task-notification>|${RUN_PROMPT}|Usage limit reset\\. Continue where you stopped|Continue from \\S+\\.md: read it first|Check back: look at progress on open work|Run the aar skill now on this chat so far|Handoff from (Claude|Codex|Hermes) in |Subagent .+ \\(.+\\) has been quiet \\d+ min\\.)`)
const MACHINE_END = /(rerun it with a timeout if it is still needed\.|run_in_background and a check on its output\.|The chat has repeated .+ six times in a row; break that loop\.)$/
// The pipeline line takes a first prompt's place after the person's own words.
const SEED = /\s*A saved pipeline seeded \.switchboard\/stages\/.*$/
/** Switchboard puts its brief (brain.ts, one block with no blank line) in front of a Codex chat's first message; the person's words are what follows. */
export const withoutBrief = (m: string) => {
  if (!/^Switchboard (brief for |notes: )/.test(m)) return m
  const at = m.indexOf('\n\n')
  return at < 0 ? '' : m.slice(at + 2)
}
/** The words a person typed, or undefined when the whole prompt is Switchboard's own. */
export function askedText(text: string): string | undefined {
  const t = withoutBrief(text).replace(SEED, '').trim()
  return !t || MACHINE_START.test(t) || MACHINE_END.test(t) ? undefined : t
}
/** text without wrapped blocks, or undefined when nothing human is left or it only nudges the chat. ask: a raw request, which must also read like a task. */
export function workText(text: string, ask = false): string | undefined {
  const raw = plainText(text).replace(WRAPPED, ' ').replace(/\s+/g, ' ').trim()
  const t = ask ? askedText(raw) : raw
  if (!t) return undefined
  const w = t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  if (!w || NUDGE.test(w)) return undefined
  // ponytail: keyword rules; a quick model call fits better if they let junk through
  if (ask && (w.split(' ').length < 2 || COMMIT_ASK.test(w))) return undefined
  return t
}
/** Done, but Jev finds a request not covered. Left items are future work; they wait in the to-do's Suggested tray (todo.ts). */
export const almostDone = (p: ChatProgress) => p.state === 'done' && missed(p).length > 0
/** What a notification says; the same key twice in a row for one chat is shown once. Almost done and finished differ, so finishing notifies again. */
export const notifyKey = (p: ChatProgress) => `${almostDone(p) ? `almost ${missed(p).length}` : p.state}\n${(p.state === 'done' ? p.commit : p.question) ?? ''}`
/** A done chat's notification line. */
/** Toast text when Run indefinitely ends: usage and reason from the mod, when it sent them. */
const endCounts = (e: Pick<LoopEnd, 'items' | 'you'>) => {
  const kept = e.items.filter(i => i.kept).length, back = e.items.length - kept
  const said = [kept && `${kept} kept`, back && `${back} taken back`, e.you.length && `${e.you.length} for you`].filter(Boolean).join(', ')
  return said && ` ${said}.`
}
/** end: the run's card, so the notice says what came of it. A goal loop's items come from its standup, which may be a turn behind here. */
export const indefiniteText = (title: string, usage?: string, reason?: string, end?: Pick<LoopEnd, 'kind' | 'items' | 'you'>) =>
  `Switchboard: ${title}: ${!end ? 'Run indefinitely' : end.kind === 'autopilot' ? 'Autopilot' : 'Goal loop'} finished${reason ? `: ${reason}` : ''}.${end?.kind === 'autopilot' ? endCounts(end) : ''}${usage ? ` ${usage[0].toUpperCase()}${usage.slice(1)}.` : ''}`

export const doneText = (p: ChatProgress) => missed(p).length
  ? `almost done, ${missed(p).length} of your requests not covered: ${missed(p)[0]}`
  : `finished${p.tasks.length ? `, all ${p.tasks.length} task${p.tasks.length === 1 ? '' : 's'} done` : ''}${p.report?.left.length ? `, ${p.report.left.length} suggested for the to-do` : ''}${p.report?.you?.length ? `, ${p.report.you.length} for you` : ''}`
export const shouldNotify = (prevKey: string | undefined, p: ChatProgress) => (p.state === 'done' || p.state === 'needs-you') && notifyKey(p) !== prevKey
/** Whether to show p, and the key to keep. Leaving needs-you forgets the question, so the same prompt asked again shows again; a Done key stays. */
export function notifyStep(prevKey: string | undefined, p: ChatProgress): { show: boolean; key?: string } {
  if (shouldNotify(prevKey, p)) return { show: true, key: notifyKey(p) }
  // A prompt sent while limited fails again; the same warning only shows again after real progress.
  return { show: false, key: p.state !== 'needs-you' && !p.limited && prevKey?.startsWith('needs-you\n') ? undefined : prevKey }
}

/** Source Control text is only replaced when empty or still what Switchboard wrote there. */
export const canPrefill = (current: string, lastWritten: string | undefined) => !current.trim() || current === lastWritten

/** A Source Control box Switchboard filled: its text, and each chat's message in it, oldest first. */
export type Box = { text: string; by: [string, string][] }

/** The box after session's message: fresh when a commit emptied it, else every chat's message merged, newest summary on top;
 * a chat that finishes again swaps out its own earlier message. Text Switchboard did not write (Kenneth's, or a box from
 * before a reload) stays as the oldest part. */
export function fillBox(current: string, box: Box | undefined, session: string, message: string): Box {
  const before: [string, string][] = !current.trim() ? [] : canPrefill(current, box?.text) ? box?.by ?? [] : [['box', current]]
  const by: [string, string][] = [...before.filter(([s]) => s !== session), [session, message]]
  return { text: by.map(([, m]) => m).reduce((acc, m) => mergeCommit(acc, m)), by }
}

/** Write commit message's text into root's box under fillBox's rule; it stands for every chat's part, so a later chat merges on top.
 *  typed: Kenneth's text was there; missing: this window has no box for root. */
export function fillDraftBox(repos: { rootUri: { fsPath: string }; inputBox: { value: string } }[], root: string, text: string, boxes: Map<string, Box>): 'filled' | 'typed' | 'missing' {
  const repo = repos.find(r => foldPathCase(r.rootUri.fsPath) === foldPathCase(root))
  if (!repo) return 'missing'
  if (!canPrefill(repo.inputBox.value, boxes.get(repo.rootUri.fsPath)?.text)) return 'typed'
  repo.inputBox.value = text
  boxes.set(repo.rootUri.fsPath, { text, by: [['draft', text]] })
  return 'filled'
}

/** A repo's merged message from every chat that finished since its last commit, whatever the box holds.
 * Each part keeps the HEAD it arrived under, so any window drops what a commit made anywhere already took. last: the newest summary; at: when it last grew. */
export type Pending = { text: string; at: number; last: string }
type Part = { session: string; message: string; head?: string; at: number }
const pending = new Map<string, Part[]>()

/** HEAD's sha from the .git files, so fillRepos stays sync; undefined (stamped at the next read) when it can't tell. */
export function headOf(root: string): string | undefined {
  try {
    let dir = path.join(root, '.git')
    if (fs.statSync(dir).isFile()) dir = path.resolve(root, fs.readFileSync(dir, 'utf8').replace(/^gitdir:\s*/, '').trim())
    const head = fs.readFileSync(path.join(dir, 'HEAD'), 'utf8').trim()
    if (!head.startsWith('ref: ')) return head
    const ref = head.slice(5)
    // A worktree's branches live in the main repo.
    const common = fs.existsSync(path.join(dir, 'commondir')) ? path.resolve(dir, fs.readFileSync(path.join(dir, 'commondir'), 'utf8').trim()) : dir
    for (const d of [dir, common]) { try { return fs.readFileSync(path.join(d, ref), 'utf8').trim() } catch { /* packed */ } }
    return fs.readFileSync(path.join(common, 'packed-refs'), 'utf8').split('\n').find(l => l.endsWith(` ${ref}`))?.split(' ')[0]
  } catch { return undefined }
}

function addPending(root: string, session: string, message: string): void {
  const key = foldPathCase(root)
  pending.set(key, [...(pending.get(key) ?? []).filter(p => p.session !== session), { session, message, head: headOf(root), at: Date.now() }])
}

/** The parts that arrived under this HEAD, merged; older ones are dropped. */
export function pendingAt(root: string, head: string | undefined): Pending | undefined {
  const key = foldPathCase(root)
  const parts = (pending.get(key) ?? []).filter(p => (p.head ??= head) === head)
  if (!parts.length) { pending.delete(key); return undefined }
  pending.set(key, parts)
  const newest = parts[parts.length - 1]
  return { text: parts.map(p => p.message).reduce((acc, m) => mergeCommit(acc, m)), at: newest.at, last: newest.message.split('\n')[0].trim() }
}
export const dropPending = (root: string) => pending.delete(foldPathCase(root))

/** The message plus one bullet for changed files it never names (full path, or a dotted file name), grouped by folder. */
export function leftovers(message: string, files: string[]): string {
  const named = (f: string) => { const b = path.posix.basename(f); return message.includes(f) || (b.includes('.') && message.includes(b)) }
  const dirs = new Map<string, string[]>()
  for (const f of files.filter(f => !named(f))) { const d = path.posix.dirname(f); dirs.set(d, [...dirs.get(d) ?? [], path.posix.basename(f)]) }
  if (!dirs.size) return message
  const line = `- Also changed: ${[...dirs].map(([d, fs]) => (d === '.' ? fs.join(', ') : `${d}: ${fs.join(', ')}`)).join('; ')}`
  return message.includes('\n') ? `${message}\n${line}` : `${message}\n\n${line}`
}

/** What fillBoxes (notify.ts) does with the git extension's repositories, kept free of vscode for tests. boxes and filled live per window. */
export function fillRepos(repos: { rootUri: { fsPath: string }; inputBox: { value: string } }[], p: Pick<ChatProgress, 'sessionId' | 'cwd' | 'state' | 'commit' | 'commits'>,
  boxes: Map<string, Box>, filled: Set<string>): void {
  if (p.state !== 'done' || (!p.commit && !p.commits)) return
  for (const [root, message] of commitTargets(repos.map(r => r.rootUri.fsPath), p)) {
    const key = `${p.sessionId}\n${root}\n${message}`
    if (filled.has(key)) continue
    filled.add(key)
    addPending(root, p.sessionId, message)
    const repo = repos.find(r => r.rootUri.fsPath === root)!
    const box = fillBox(repo.inputBox.value, boxes.get(root), p.sessionId, message)
    repo.inputBox.value = box.text
    boxes.set(root, box)
  }
}

/** Control characters (osascript rejects them) as spaces. */
// eslint-disable-next-line no-control-regex
export const plainText = (s: string) => s.replace(/[\x00-\x1f\x7f]/g, ' ')

/** The end-of-day line: what finished today, what is almost done, what waits on Kenneth. Undefined on a quiet day. */
export function todayText(all: ChatProgress[], name: (p: ChatProgress) => string, now: number): string | undefined {
  const start = new Date(now).setHours(0, 0, 0, 0)
  const today = all.filter(p => (p.finishedAt ?? p.at) >= start)
  const almost = today.filter(almostDone), done = today.filter(p => p.state === 'done' && !almostDone(p)), you = today.filter(p => p.state === 'needs-you')
  if (!almost.length && !done.length && !you.length) return undefined
  const names = (ps: ChatProgress[]) => ps.length ? `: ${ps.slice(0, 3).map(name).join(', ')}${ps.length > 3 ? ` and ${ps.length - 3} more` : ''}` : ''
  return [`${done.length} finished`, `${almost.length} almost done${names(almost)}`, `${you.length} need you${names(you)}`].join('; ')
}

const arrow = (n: number | undefined, vs: string) => (n === undefined ? '' : `${n > 0 ? '\u2191' : n < 0 ? '\u2193' : '='}${n ? Math.abs(Math.round(n * 100) / 100) : ''} vs ${vs}`)
const trendPart = (label: string, v: TrendValue, fmt: (n: number) => string = String) => {
  const d = [arrow(v.vsDay, 'day before'), arrow(v.vsWeek, 'last week')].filter(Boolean).join(', ')
  return `${fmt(v.value)} ${label}${d ? ` (${d})` : ''}`
}
/** Yesterday's numbers with an arrow against the day before and the same weekday last week; empty when nothing ran. */
export function trendText(t: DailyTrend): string {
  if (!t.chats.value && !t.approved.value && !t.sentBack.value) return ''
  const parts = [trendPart('chats', t.chats), t.costUsd.value ? trendPart('spent', t.costUsd, n => `$${n.toFixed(2)}`) : '', trendPart('approved', t.approved), trendPart('sent back', t.sentBack)]
  return `Yesterday: ${parts.filter(Boolean).join('; ')}`
}

/** Whether version a (x.y.z) is past b; claude-runtime.ts reloads a window for it. */export const newerVersion = (a: string, b: string) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}

// Windows PowerShell's own app id, so the toast needs no registered app. The text rides in env, never in the script.
const TOAST = [
  '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null',
  '$x = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)',
  '$t = $x.GetElementsByTagName("text")',
  '$t.Item(0).AppendChild($x.CreateTextNode($env:SWITCHBOARD_TITLE)) > $null',
  '$t.Item(1).AppendChild($x.CreateTextNode($env:SWITCHBOARD_TEXT)) > $null',
  '[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier("{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe").Show([Windows.UI.Notifications.ToastNotification]::new($x))',
].join('; ')

/** The OS notification as a command run with no shell; none on Linux. what: "asks you", under the title. */
export function desktopNotice(title: string, text: string, platform: NodeJS.Platform = process.platform, what = '', sound = 'Glass'): { cmd: string; args: string[]; env?: Record<string, string> } | undefined {
  if (platform === 'darwin') {
    const q = (s: string) => JSON.stringify(plainText(s))
    return { cmd: 'osascript', args: ['-e', `display notification ${q(text)} with title ${q(title)} subtitle ${q(what ? `Switchboard: ${what}` : 'Switchboard')}${sound ? ` sound name ${q(sound)}` : ''}`] }
  }
  if (platform === 'win32') return { cmd: 'powershell', args: ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', TOAST], env: { SWITCHBOARD_TITLE: plainText(`Switchboard: ${title}${what ? ` ${what}` : ''}`), SWITCHBOARD_TEXT: plainText(text) } }
  return undefined
}
