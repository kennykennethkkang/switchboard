/**
 * Finished research read from hook payloads, so a run is kept whichever window or view is open.
 * A run is real when its turn runs the deep-research skill or a researcher subagent. Its report is the
 * lead's reply at Stop (last_assistant_message, else the transcript's last assistant text).
 */
import * as fs from 'fs'
import * as path from 'path'
import { askedText, RUN_PROMPT, stripWrapped } from './progress'
import { isResearch, researchProject, RESEARCH_ROOT } from './research'
import { readDraft } from './research-drafts'
import { checkReport, sourcesOf } from './research-check'
import { addToResearch, researchAskTarget, saveResearch } from './research-library'
import { minutesIn, researchTarget, stripResearchInstructions } from './research-question'

type Payload = Record<string, unknown>
export type Captured = { sessionId: string; question: string; answer: string; cwd?: string; addsTo?: string; minutes?: number; again?: true }
// The turn's state: real once its own research starts, titled by its own prompt.
type Run = { real: boolean; prompt?: string; args?: string; addsTo?: string; minutes?: number; kept?: { whole: boolean; length: number; findings: number; sources: number } }

// Same rule as web/lib/research.ts (ANSWER_DONE and looksLikeAnswer): keep them in step.
const ANSWER_DONE = /\*\*Answer:?\*\*|^#+\s*Sources\b/im
export const looksLikeAnswer = (text: string) => ANSWER_DONE.test(text) || /^#+\s*(Findings|Answer)\b/im.test(text)
const NOT_YET = /^[^\p{L}\p{N}]*(?:(?:still )?(?:to come|tbd|tba|to be (?:done|decided|added|written)|pending|in progress|coming(?: soon)?|wip|todo|nothing(?: yet)?)[^\p{L}\p{N}]*(?:\(.*\)[^\p{L}\p{N}]*)?)?$/iu
/** A finished report: its answer is written and its Sources list holds a link. A live draft starts as bare headings. */
export const wholeReport = (text: string) => {
  const answer = /(?:\*\*Answer:?\*\*:?|^#{1,6}[ \t]+Answer:?[ \t]*$)\s*(?!\s|#{1,6}\s|\*\*Confidence)(\S.*)/im.exec(text)?.[1]
  return !!answer && !NOT_YET.test(answer) && sourcesOf(text).length > 0
}

// The research note's closing question (actions.ts): the report is done once it is asked, though the turn waits on Kenneth.
export const RESEARCH_DONE = 'Research is done. Ask more, or Approve this chat as finished?'

const TAIL = 1 << 20
const WEB = new Set(['WebSearch', 'WebFetch'])
const RESEARCHER = (t: unknown) => typeof t === 'string' && t.split(':').pop() === 'researcher'

/** The last assistant text in a transcript (JSONL), read from its tail. Empty when none or not a regular file. */
export function transcriptReply(file: unknown): string {
  if (typeof file !== 'string' || !file) return ''
  let text = ''
  try {
    if (!fs.lstatSync(file).isFile()) return ''
    const fd = fs.openSync(file, 'r')
    try {
      if (!fs.fstatSync(fd).isFile()) return ''
      const size = fs.fstatSync(fd).size, n = Math.min(size, TAIL), buf = Buffer.alloc(n)
      fs.readSync(fd, buf, 0, n, size - n)
      for (const line of buf.toString('utf8').split('\n').reverse()) {
        let e: { type?: string; message?: { content?: unknown } }
        try { e = JSON.parse(line) } catch { continue }
        if (e.type !== 'assistant' || !Array.isArray(e.message?.content)) continue
        text = (e.message.content as Array<{ type?: string; text?: unknown }>).filter(p => p.type === 'text' && typeof p.text === 'string').map(p => p.text as string).join('\n').trim()
        if (text) break
      }
    } finally { fs.closeSync(fd) }
  } catch { return '' }
  return text
}

/** Per-session research state, folded from every hook payload Switchboard sees. */
export class ResearchCapture {
  private runs = new Map<string, Run>()
  private addsTo = new Map<string, string>()

  /** The report an Ask more chat adds to, while it runs. */
  reportOf(sessionId: string): string | undefined { return this.addsTo.get(sessionId) }

  /** The finished report this payload ends, or undefined. */
  hook(p: Payload, reply: (file: unknown) => string = transcriptReply, draft: (sessionId: string) => string = id => readDraft(path.join(RESEARCH_ROOT, '.drafts'), id)?.text ?? ''): Captured | undefined {
    const id = typeof p.session_id === 'string' ? p.session_id : undefined
    if (!id) return undefined
    const event = p.hook_event_name
    if (event === 'SessionEnd') {
      this.runs.delete(id)
      this.addsTo.delete(id)
      return undefined
    }
    if (event === 'UserPromptSubmit') {
      const rawPrompt = String(p.prompt ?? '')
      const prompt = stripWrapped(rawPrompt)
      if (!prompt && rawPrompt.trim()) return undefined
      // A background researcher's return and a usage limit resume arrive as prompts too: the same run goes on.
      if (prompt && !askedText(prompt) && !prompt.startsWith(RUN_PROMPT)) return undefined
      // A new turn starts clean: only its own research makes it real.
      const turn: Run = { real: false, addsTo: this.addsTo.get(id) }
      if (prompt) {
        turn.minutes = minutesIn(rawPrompt)
        turn.addsTo = researchTarget(rawPrompt) ?? turn.addsTo
        if (turn.addsTo) this.addsTo.set(id, turn.addsTo)
        turn.prompt = stripResearchInstructions(prompt)
        const slash = prompt.match(/^\/(?:[\w-]+:)?deep-research\b\s*([\s\S]*)$/)
        if (slash) { turn.real = true; turn.args = stripResearchInstructions(slash[1]) || undefined }
      }
      this.runs.set(id, turn)
      return undefined
    }
    const run = this.runs.get(id) ?? { real: false }
    if (event === 'PreToolUse') {
      const input = (p.tool_input ?? {}) as Record<string, unknown>
      if (p.tool_name === 'Skill' && String(input.skill ?? '').split(':').pop() === 'deep-research') {
        run.real = true
        if (typeof input.args === 'string' && input.args.trim()) { run.addsTo ??= researchTarget(input.args); run.args = stripResearchInstructions(input.args) }
      }
      // A web call in a Research-space chat is research too (isResearch in research.ts).
      if (WEB.has(String(p.tool_name)) && isResearch(p.cwd)) run.real = true
    } else if (event === 'SubagentStart' && RESEARCHER(p.agent_type)) {
      run.real = true
    }
    // AskUserQuestion, or a Code Mode REPL script that calls it.
    const closing = event === 'PreToolUse' && (p.tool_name === 'AskUserQuestion' || (p.tool_name === 'REPL' && String((p.tool_input as Payload | undefined)?.code ?? '').includes('AskUserQuestion('))) && JSON.stringify(p.tool_input ?? {}).includes(RESEARCH_DONE)
    if (event === 'Stop' || closing) {
      if (!run.real) return undefined
      let last = typeof p.last_assistant_message === 'string' ? p.last_assistant_message : reply(p.transcript_path)
      // A Code Mode chat can write the report only into its live draft, never as reply text.
      if (!wholeReport(last)) { const d = draft(id); if (wholeReport(d)) last = d }
      // The run goes on until the next prompt: a turn can end before the last researcher is back, and Send back can bring a follow-up report.
      // A later report replaces this one (saveResearch, addToResearch), unless it holds less.
      this.runs.set(id, run)
      const now = { whole: wholeReport(last), length: last.length, findings: checkReport(last).findings, sources: sourcesOf(last).length }, was = run.kept
      const less = was && (was.whole ? !now.whole || (now.findings < was.findings && now.length < was.length * 1.5) || now.sources < was.sources || now.length < was.length / 2 : !now.whole && now.length <= was.length)
      if (!looksLikeAnswer(last) || less) return undefined
      run.kept = now
      return { sessionId: id, question: run.args ?? run.prompt ?? 'Research run', answer: last, cwd: typeof p.cwd === 'string' ? p.cwd : undefined, ...(run.addsTo ? { addsTo: run.addsTo } : {}), ...(run.minutes ? { minutes: run.minutes } : {}), ...(was ? { again: true as const } : {}) }
    }
    this.runs.set(id, run)
    return undefined
  }
}

/** The notice, the filing and the memory note of a run wait for its finished report, or for the chat's end, and run once. */
export class HalfReports {
  private halves = new Map<string, Captured>()

  /** True when they run now. created: this window saved the run first. */
  ready(c: Captured, created: boolean): boolean {
    const key = `${c.sessionId}\n${c.question}`
    if (wholeReport(c.answer)) return this.halves.delete(key) || created
    if (created) this.halves.set(key, c)
    return false
  }

  /** The half reports an ended chat leaves. */
  ended(sessionId: string): Captured[] {
    const left = [...this.halves].filter(([, c]) => c.sessionId === sessionId)
    for (const [key] of left) this.halves.delete(key)
    return left.map(([, c]) => c)
  }
}

export type CaptureDeps = { root: string; projects: string[]; chat: string; now?: number; scrub?: (s: string) => string }

/** Saves a captured run to the library file (once per session and question, see saveResearch). Project memory is the event fold's job. */
export function captureSaved(c: Captured, d: CaptureDeps): ReturnType<typeof saveResearch> {
  const scrub = d.scrub ?? (s => s)
  // en-CA prints the local day as YYYY-MM-DD
  const date = new Date(d.now ?? Date.now()).toLocaleDateString('en-CA')
  const project = c.cwd ? researchProject(c.cwd, d.projects, RESEARCH_ROOT) : undefined
  const run = { question: c.question, answer: c.answer, chat: d.chat, sessionId: c.sessionId, project, date, at: d.now ?? Date.now(), minutes: c.minutes, again: c.again }
  if (c.addsTo) {
    try { return addToResearch(d.root, c.addsTo, run, scrub) } catch {
      // Moved to another folder meanwhile: the bound ask has its new id. Trashed: keep it as a new report.
      const moved = researchAskTarget(d.root, c.sessionId)
      if (moved && moved !== c.addsTo) { try { c.addsTo = moved; return addToResearch(d.root, moved, run, scrub) } catch {} }
    }
  }
  return saveResearch(d.root, run, scrub)
}
