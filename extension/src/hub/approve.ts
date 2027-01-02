/**
 * Approve: a done chat waits for Kenneth's OK, then closes and moves to History.
 * The done-check mod (claude-mods) writes ~/.claude/switchboard/done-check/<session>.json.
 */
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { closeChatTerminal } from './ais'
import { askedText, RUN_PROMPT } from './progress'
import { isResearch } from './research'
import { CHAT_PREFIX } from './terminal-tags'
import type { Ask, ChatProgress, ChatRow, DoneCheck } from './types'

const DONE_CHECK = path.join(os.homedir(), '.claude', 'switchboard', 'done-check')

/** The done-check verdict for a chat; undefined when the mod wrote none or it does not parse. */
export function readDoneCheck(sessionId: string, dir = DONE_CHECK): DoneCheck | undefined {
  if (!/^[\w-]{1,80}$/.test(sessionId)) return undefined
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, `${sessionId}.json`), 'utf8')) as Record<string, unknown>
    if (typeof raw?.verified !== 'boolean') return undefined
    const missing = Array.isArray(raw.missing) ? raw.missing.filter((m): m is string => typeof m === 'string').map(m => m.slice(0, 200)).slice(0, 20) : []
    return { verified: raw.verified, ...(missing.length ? { missing } : {}) }
  } catch { return undefined }
}

/** History's approve fields. Read from the file: a chat approved through the closing question is needs-you, then working, never done. */
export function approvedFields(sessionId: string, commit?: string, now = Date.now(), dir = DONE_CHECK): { approvedAt: number; commit?: string; doneCheck?: DoneCheck } {
  const doneCheck = readDoneCheck(sessionId, dir)
  return { approvedAt: now, ...(commit ? { commit } : {}), ...(doneCheck ? { doneCheck } : {}) }
}

/** The kit rule's closing question (claude-mods kit/rules.md); any other Approve answer is not this. */
export const APPROVE_QUESTION = 'Approve this chat as finished'
export const APPROVE_OPTIONS = ['Approve', 'Send back'] as const

// A subagent killed without SubagentStop (a 429) stays in running up to RUNNING_CAP_MS; past this it no longer holds approval.
export const LIVE_SUB_MS = 10 * 60 * 1000

/** Why a finished-looking chat still cannot be approved; undefined: it can. */
export function approvalBlock(chat: ChatProgress | undefined, now = Date.now()): string | undefined {
  if (!chat) return undefined
  if (chat.state === 'working') return 'the chat is still working'
  const live = (chat.running ?? []).filter(id => { const r = chat.roles.find(r => r.id === id); return !!r && now - (r.at ?? r.startedAt) <= LIVE_SUB_MS })
  if (live.length) return `subagents still running: ${live.join(', ')}`
  const open = chat.tasks.filter(t => t.status !== 'completed').length
  return open ? `${open} open task${open === 1 ? '' : 's'}` : undefined
}

// Claude's ask tool and Codex's (hook payload tool_name, as claude-mods codex-hooks.mjs reads it).
const ASK_TOOLS = new Set(['AskUserQuestion', 'request_user_input'])

// Switchboard's own ask tool, as Claude (mcp__switchboard__ask) or Codex may name it.
const SB_ASK = /^(mcp__)?switchboard(__|\.|\/)ask$/

/** The ask tool's reply is text: one `"question": picked` line per question. */
function replyText(r: unknown): string {
  if (typeof r === 'string') return r
  if (Array.isArray(r)) return r.map(replyText).join('\n')
  if (r && typeof r === 'object') { const o = r as { text?: unknown; content?: unknown }; return typeof o.text === 'string' ? o.text : o.content ? replyText(o.content) : '' }
  return ''
}

type Pick = (typeof APPROVE_OPTIONS)[number]
/** His pick; Send back can carry a reason after a colon (sendBackChoice in web/lib/approve.ts). */
const pickOf = (said: string): Pick | undefined => /^Send back: \S/.test(said) ? 'Send back' : APPROVE_OPTIONS.find(o => o === said)

function sbAskPick(payload: Record<string, unknown>): Pick | undefined {
  const qs = (payload.tool_input as { questions?: unknown } | undefined)?.questions
  if (!Array.isArray(qs)) return undefined
  const lines = replyText(payload.tool_response).split('\n')
  for (const q of qs) {
    const { question, options } = (q ?? {}) as { question?: unknown; options?: unknown }
    if (!Array.isArray(options) || !isClosing(question, options.map(o => (o as { label?: unknown })?.label))) continue
    const start = `"${question}": `, hit = lines.filter(l => l.startsWith(start)).map(l => pickOf(l.slice(start.length))).find(Boolean)
    if (hit) return hit
  }
  return undefined
}

/** The answer to the kit's closing AskUserQuestion, Approve or Send back; undefined for any other question or answer. */
export function closingPick(payload: Record<string, unknown>): Pick | undefined {
  if (payload.hook_event_name !== 'PostToolUse') return undefined
  if (SB_ASK.test(String(payload.tool_name))) return sbAskPick(payload)
  if (!ASK_TOOLS.has(String(payload.tool_name))) return undefined
  const answers = (payload.tool_response as { answers?: Record<string, unknown> } | undefined)?.answers
  const qs = (payload.tool_input as { questions?: unknown } | undefined)?.questions
  if (!answers || typeof answers !== 'object' || !Array.isArray(qs)) return undefined
  for (const q of qs) {
    const { question, options } = (q ?? {}) as { question?: unknown; options?: unknown }
    if (!Array.isArray(options) || !isClosing(question, options.map(o => (o as { label?: unknown })?.label))) continue
    const a = answers[question as string] ?? answers[(q as { id?: string }).id ?? '']
    // Codex wraps an answer as { answers: [label] }.
    const picked = String((typeof a === 'object' && a ? (a as { answers?: unknown[] }).answers?.[0] : a) ?? '').trim()
    const hit = pickOf(picked)
    if (hit) return hit
  }
  return undefined
}

/** The kit's closing AskUserQuestion answered Approve, whatever state the chat is in. */
export const closingApprove = (payload: Record<string, unknown>) => closingPick(payload) === 'Approve'

const isClosing = (question: unknown, labels: unknown[]) => typeof question === 'string' && question.includes(APPROVE_QUESTION)
  && labels.length === APPROVE_OPTIONS.length && APPROVE_OPTIONS.every((l, i) => labels[i] === l)

const closingAsk = (a?: Ask) => a?.kind === 'question' && !a.sub && !!a.questions?.some(q => isClosing(q.question, q.options))

/** Why a chat cannot be approved now: approvalBlock, or a prompt other than its closing question. */
export function approveRefusal(p?: ChatProgress): string | undefined {
  if (!p) return
  const asks = p.asks?.length ? p.asks : p.ask ? [p.ask] : []
  const closing = asks.length > 0 && asks.every(a => closingAsk(a) && a.questions?.length === 1)
  return approvalBlock(p) ?? ((p.state === 'needs-you' || asks.length) && !closing ? 'answer the pending prompt before approving this chat' : undefined)
}

/** Chats that show the done-check stamp: done ones, and ones whose open prompt is the closing question. */
export const stampedChats = (progress: ChatProgress[]) => progress.filter(p => p.state === 'done' || (p.state === 'needs-you' && closingAsk(p.ask))).map(p => p.sessionId)

/** By name, for callers without the owner map (terminals.ts): actions.ts names chat terminals `Claude Code: ...` or `Codex: ...`. */
export const ourTerminal = (t: { name: string }) => CHAT_PREFIX.test(t.name)

type Term = { name: string; processId: Thenable<number | undefined>; dispose(): void }
/** Disposes the Switchboard terminal of each approved chat process once it exits; how many closed. isOurs: hub-panel passes the owner map. */
export async function closeApproved<T extends Term>(pids: number[], terminals: readonly T[], o?: Parameters<typeof closeChatTerminal>[2], isOurs: (t: T) => boolean = ourTerminal): Promise<number> {
  const ours = terminals.filter(isOurs)
  const done = await Promise.all(pids.map(pid => closeChatTerminal(pid, ours, o)))
  return done.filter(Boolean).length
}

/** Approve leaves the chat running: it works mid-turn, or a question or permission prompt still waits, which a stale click must not kill. */
export const staysOpenOnApprove = (p: ChatProgress | undefined) =>
  !!p && ((p.state === 'working' && !p.waiting) || (p.state === 'needs-you' && (!!p.ask || !!p.asks?.length)))

// A research chat sits this long idle for a follow-up, then closes as approved; a new prompt restarts the clock.
export const RESEARCH_IDLE_MS = 10 * 60 * 1000

/** Live chats idle past RESEARCH_IDLE_MS, not waiting on Kenneth, with nothing still running, background jobs included. */
const leftIdle = (chats: ChatRow[], progress: ChatProgress[], now: number) =>
  chats.filter(c => c.live && c.status === 'idle' && c.updatedAt !== undefined && now - Math.max(c.updatedAt, c.openedAt ?? 0) >= RESEARCH_IDLE_MS)
    .filter(c => { const p = progress.find(x => x.sessionId === c.sessionId); return !staysOpenOnApprove(p) && !approvalBlock(p, now) && p?.state !== 'needs-you' && !p?.ask && !p?.asks?.length && !p?.jobs?.length && !p?.subJobs?.length })

/** The research chats left idle. Pure. */
export const idleResearch = (chats: ChatRow[], progress: ChatProgress[], now = Date.now()): string[] =>
  leftIdle(chats, progress, now).filter(c => isResearch(c.cwd)).map(c => c.sessionId)

/** Approved Claude chats still open that long after the approval: the close at their last Stop was missed. One opened again since then stays, someone is reading it. ours: this window runs its terminal. typed: Kenneth wrote in it since then. */
export function idleApproved(chats: ChatRow[], progress: ChatProgress[], archive: { sessionId: string; approvedAt?: number }[], d: { ours: (id: string) => boolean; typed: (c: ChatRow, since: number) => boolean }, now = Date.now()): string[] {
  const approved = new Map(archive.map(a => [a.sessionId, a.approvedAt]))
  return leftIdle(chats, progress, now).filter(c => {
    const at = approved.get(c.sessionId)
    return c.ai !== 'codex' && !!at && now - at >= RESEARCH_IDLE_MS && !((c.openedAt ?? 0) > at) && d.ours(c.sessionId) && !d.typed(c, at)
  }).map(c => c.sessionId)
}

/** closeApproved again while a chat is still running, up to tries; true once every chat's terminal closed. */
export async function closeApprovedRetry<T extends Term>(pids: number[], terminals: readonly T[], o?: Parameters<typeof closeChatTerminal>[2], isOurs: (t: T) => boolean = ourTerminal, tries = 3): Promise<boolean> {
  for (let i = 0; i < tries; i++) if (await closeApproved(pids, terminals, o, isOurs) >= pids.length) return true
  return false
}

export const CLOSING_DENY = 'Run the aar skill and print the standup (done, for you, left, risks) before the Approve question.'
// Enough for a long closing turn; older entries only matter for the no-edits skip.
const GATE_TAIL = 4 * 1024 * 1024
const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])

type Origin = { kind?: string; asUser?: boolean }
type Entry = { type?: string; uuid?: string; isMeta?: boolean; isCompactSummary?: boolean; isSidechain?: boolean; timestamp?: string; origin?: Origin; attachment?: { type?: string; origin?: Origin; prompt?: unknown }; message?: { content?: unknown }; toolUseResult?: unknown }
type Block = { type?: string; text?: string; name?: string; input?: unknown; id?: string; tool_use_id?: string }

const blocks = (e: Entry): Block[] => Array.isArray(e.message?.content) ? e.message!.content as Block[] : []
// Typed by Kenneth: not a tool result, skill body, compact summary, subagent notice or mod nudge (origin plugin).
const realPrompt = (e: Entry) => e.type === 'user' && !e.isMeta && !e.isCompactSummary && (!e.origin?.kind || e.origin.kind === 'human') && (typeof e.message?.content === 'string'
  ? !e.message.content.startsWith('<task-notification>')
  : blocks(e).some(b => b.type === 'text') && !blocks(e).some(b => b.type === 'tool_result'))

function readTail(file: string): Entry[] {
  let fd: number | undefined
  try {
    fd = fs.openSync(file, 'r')
    const size = fs.fstatSync(fd).size, n = Math.min(size, GATE_TAIL), b = Buffer.alloc(n)
    fs.readSync(fd, b, 0, n, size - n)
    return b.toString('utf8').split('\n').flatMap(l => { try { return [JSON.parse(l) as Entry] } catch { return [] } })
  } catch { return [] } finally { if (fd !== undefined) fs.closeSync(fd) }
}

const aarRan = (b: Block) => b.type === 'tool_use' && ((b.name === 'Skill' && /(^|:)aar$/.test(String((b.input as { skill?: unknown })?.skill ?? '')))
  || /aar\/SKILL\.md|wiki\/aar-[\w.-]+\.md/.test(JSON.stringify(b.input ?? '')))
// Close-out writes after the aar (memory notes, vault, change note, scratch files) are not work edits.
const NOTE_PATH = /^(\/private)?\/tmp\/|\/\.claude\/projects\/[^/]+\/memory\/|\/Documents\/vault\/|\/\.switchboard\/changes\//
const workEdit = (b: Block) => {
  const i = b.input as { file_path?: unknown; notebook_path?: unknown } | undefined
  return b.type === 'tool_use' && EDITS.has(String(b.name)) && !NOTE_PATH.test(String(i?.file_path ?? i?.notebook_path ?? ''))
}

function asksClosing(input: unknown): boolean {
  const qs = (input as { questions?: unknown } | undefined)?.questions
  return Array.isArray(qs) && qs.some(q => isClosing((q as { question?: unknown })?.question, Array.isArray((q as { options?: unknown })?.options) ? (q as { options: { label?: unknown }[] }).options.map(o => o?.label) : []))
}

// Typed while the turn ran: it waits as an attachment, not a user line.
const queuedPrompt = (e: Entry) => e.attachment?.type === 'queued_command' && e.attachment.origin?.kind === 'human'

const textOf = (said: unknown) => typeof said === 'string' ? said : Array.isArray(said) ? (said as Block[]).flatMap(b => b.type === 'text' ? [b.text ?? ''] : []).join('\n') : ''

/** The prompts Kenneth typed in a running chat's terminal. Not the first one: New chat and the to-do pass theirs on the command line, which looks the same. */
export function typedPrompts(file: string): { id: string; text: string; at: number }[] {
  // Twice the tail: opening lines come before the first prompt, so just over one tail can still hold it.
  let answered = (fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0) > 2 * GATE_TAIL
  return readTail(file).flatMap(e => {
    if (e.isSidechain) return []
    if (e.type === 'assistant') answered = true
    const said = realPrompt(e) && e.origin?.kind === 'human' ? e.message?.content : queuedPrompt(e) ? e.attachment?.prompt : undefined
    if (!answered || !said || !e.uuid) return []
    return [{ id: e.uuid, text: textOf(said), at: Date.parse(e.timestamp ?? '') }]
  })
}

// The message box sends as the user, and so do some of Switchboard's own notices (askedText knows those).
const byUser = (o?: Origin) => o?.kind === 'human' || !!o?.asUser
// Claude Code saves a typed built-in such as /compact with no origin; a skill the chat ran by itself has no slash.
const typedCommand = (e: Entry) => !e.origin && !e.isMeta && /^<command-(name|message)>[\s\S]*<command-name>\/|^<command-name>\//.test(textOf(e.message?.content))
/** Kenneth wrote in the chat after since, in its terminal or the message box; true too when its transcript is not there to tell. */
export function typedSince(file: string, since: number): boolean {
  const size = fs.statSync(file, { throwIfNoEntry: false })?.size
  if (size === undefined) return true
  const tail = readTail(file), at = (e: Entry) => Date.parse(e.timestamp ?? '')
  // The tail does not reach back to since: that much work was asked for.
  if (size > GATE_TAIL && !tail.some(e => at(e) <= since)) return true
  return tail.some(e => {
    if (e.isSidechain || !(at(e) > since)) return false
    const said = e.type === 'user' && (byUser(e.origin) || typedCommand(e)) ? e.message?.content : e.attachment?.type === 'queued_command' && byUser(e.attachment.origin) ? e.attachment.prompt : undefined
    // To-do items sent here are new work too.
    return textOf(said).startsWith(RUN_PROMPT) || !!askedText(textOf(said))
  })
}

/** The lead's last closing question, answered, as the PostToolUse it should have sent; undefined when it was asked again unanswered or Kenneth typed since. */
export function closingAnswer(file: string): { id: string; at: number; payload: Record<string, unknown> } | undefined {
  const asked = new Map<string, Block>()
  let hit: ReturnType<typeof closingAnswer>
  for (const e of readTail(file)) {
    if (e.isSidechain) continue
    if (realPrompt(e) || queuedPrompt(e)) hit = undefined
    for (const b of blocks(e)) {
      if (b.type === 'tool_use' && b.id && asksClosing(b.input)) { asked.set(b.id, b); hit = undefined }
      const q = b.type === 'tool_result' && b.tool_use_id ? asked.get(b.tool_use_id) : undefined
      if (!q?.id) continue
      const payload = { hook_event_name: 'PostToolUse', tool_name: q.name, tool_input: q.input, tool_use_id: q.id, tool_response: e.toolUseResult }
      if (closingPick(payload)) hit = { id: q.id, at: Date.parse(e.timestamp ?? ''), payload }
    }
  }
  return hit
}

/** The ids among ids the transcript holds a tool_result for: prompts answered whose PostToolUse was lost. */
export const answeredIds = (file: string, ids: string[]): Set<string> =>
  new Set(readTail(file).flatMap(e => blocks(e).flatMap(b => b.type === 'tool_result' && b.tool_use_id && ids.includes(b.tool_use_id) ? [b.tool_use_id] : [])))

/** PreToolUse deny reason for the closing question asked before the aar and standup; undefined lets it through. */
export function closingGate(payload: { hook_event_name?: string; tool_name?: string; tool_input?: unknown; transcript_path?: string; cwd?: string }): string | undefined {
  if (payload.hook_event_name !== 'PreToolUse' || payload.tool_name !== 'AskUserQuestion' || !payload.transcript_path) return undefined
  // Research chats end on a finding, not a change: no aar to run first.
  if (isResearch(payload.cwd)) return undefined
  if (!asksClosing(payload.tool_input)) return undefined
  const entries = readTail(payload.transcript_path)
  if (!entries.length) return undefined
  // ponytail: Edit/Write tool calls only; a chat that changed files only through Bash skips the gate (close-means-approved).
  if (!entries.some(e => blocks(e).some(b => b.type === 'tool_use' && EDITS.has(String(b.name))))) return undefined
  let start = 0
  entries.forEach((e, i) => { if (realPrompt(e)) start = i + 1 })
  // The turn began before the tail: the aar may sit outside it, so do not guess.
  if (!start) return undefined
  // An aar in an earlier turn counts while no work edit came after it: Kenneth may type "Approve" after the standup.
  let aar = -1, last = -1
  entries.filter(e => e.type === 'assistant').flatMap(blocks).forEach((b, i) => { if (aarRan(b)) aar = i; else if (workEdit(b)) last = i })
  // No standup text check: the transcript drops some assistant text blocks (the standup right before the question among them), so it would deny forever.
  return aar > last ? undefined : CLOSING_DENY
}
