/** Approve: a done chat waits for Kenneth's OK before it closes and moves to History. */
import type { AskQuestion, ChatProgress, Choice, DoneCheck } from './hub-types'

/** The done-check verdict beside the button; undefined when the mod wrote none. */
export const checkLine = (c?: DoneCheck) => !c ? undefined : c.verified ? 'Verified' : `Unverified${c.missing?.length ? `: ${c.missing.join(', ')}` : ''}`

const SAYS: [RegExp, string][] = [[/standup/, 'a short summary of what it did'], [/tests? after last edit/, 'tests run after the last change'], [/review after last edit/, 'a review after the last change']]
/** Simple view: the same verdict as what to do, in plain words. */
export const plainCheck = (c?: DoneCheck) => !c ? undefined : c.verified ? 'Checked and ready'
  : c.missing?.length ? `Not checked yet. Still needed: ${c.missing.map(m => SAYS.find(([re]) => re.test(m))?.[1] ?? m).join(', ')}` : 'Not checked yet'

/** Simple view: approveBlock's reason as a plain sentence part. */
export const plainBlock = (b: string) => b === 'the chat is still working' ? 'it is still working'
  : b.startsWith('subagents still running') ? 'its helpers are still running'
  : b.replace(/^(\d+) open tasks?$/, (_, n) => `${n} ${n === '1' ? 'task is' : 'tasks are'} not finished`)

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()
// The answer to a question is cut at 200 characters (OTHER_MAX in extension/src/hub/progress.ts), "Send back: " counted in.
export const REASON_MAX = 180
/** The prompt Send back gives the chat. why: his own line, if he wrote one. */
export function sendBackText(c?: DoneCheck, why = ''): string {
  const said = oneLine(why), missing = c?.missing?.length ? ` Still missing: ${c.missing.join('; ')}.` : ''
  return said ? `Not approved yet: ${said}${/[.!?]$/.test(said) ? '' : '.'}${missing} Fix ${missing ? 'these, check them' : 'this, check it'}, then ask for approval again.` : plainSendBack(c)
}
/** Send back as the answer to the chat's own closing question; the hub counts both forms (closingPick in extension/src/hub/approve.ts). */
export const sendBackChoice = (why: string): Choice => oneLine(why) ? [{ other: `Send back: ${oneLine(why)}` }] : [1]
const plainSendBack = (c?: DoneCheck) => c?.missing?.length
  ? `Not approved yet. Still missing: ${c.missing.join('; ')}. Fix these, check them, then ask for approval again.`
  : 'Not approved yet. Check your work against what I asked, fix what is missing, then ask for approval again.'

const LIVE_SUB_MS = 10 * 60 * 1000

/** Why the extension would refuse this Approve; mirrors approvalBlock in extension/src/hub/approve.ts. undefined: it goes through. */
export function approveBlock(chat: ChatProgress | undefined, now = Date.now()): string | undefined {
  if (!chat) return undefined
  if (chat.state === 'working') return 'the chat is still working'
  const live = (chat.running ?? []).filter(id => { const r = chat.roles.find(r => r.id === id); return !!r && now - (r.at ?? r.startedAt) <= LIVE_SUB_MS })
  if (live.length) return `subagents still running: ${live.join(', ')}`
  const open = chat.tasks.filter(t => t.status !== 'completed').length
  return open ? `${open} open task${open === 1 ? '' : 's'}` : undefined
}

/** The kit's closing question; isClosing in extension/src/hub/approve.ts. */
export const isClosing = (q: AskQuestion) => q.question.includes('Approve this chat as finished') && q.options.join('|') === 'Approve|Send back'
/** Chats waiting on Kenneth's review, oldest wait first: done ones and ones asking the closing question (stampedChats in extension/src/hub/approve.ts). */
export const reviewQueue = (progress: ChatProgress[]) => progress
  .filter(p => p.state === 'done' || (p.state === 'needs-you' && p.ask?.kind === 'question' && !p.ask.sub
    && !!p.ask.questions?.some(isClosing)))
  // shortcut: an ask has no start time, so a closing-question chat sorts by its last hook (at); add Ask.at if late hooks reorder it.
  .map(p => ({ id: p.sessionId, since: (p.state === 'done' && p.finishedAt) || p.at }))
  .sort((a, b) => a.since - b.since).map(r => r.id)
