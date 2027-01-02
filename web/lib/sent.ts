/** What leaves this computer, in words: the kinds, who gets them, the list by day, and the switch each kind has. */
import { ALL_SENT, offKinds, SENT_KINDS, type SentKind, type SentPage, type SentRow, type SentTo } from '../../extension/src/hub/sent-kinds'
import type { HubState } from './hub-types'
import type { HubCommand } from './vscode-bridge'

/** Above the list, so nobody takes it for everything. */
export const SENT_SCOPE = 'This is what Switchboard sends by itself. What your chats send is not here: Claude Code and Codex send that from the terminal. Your own pushes and the checks for updates are not here either.'

export const KIND_WORDS: Record<SentKind, { name: string; what: string }> = {
  title: { name: 'Chat names', what: 'The start of your first message, to give the chat a name.' },
  tidy: { name: 'Tidy', what: 'What you type in a message box, to fix typos and take out filler.' },
  split: { name: 'Split', what: 'A message with several asks in it, to cut it into one chat each.' },
  route: { name: 'Right project', what: 'The first message of a chat and your project names, to spot one typed in the wrong window.' },
  pick: { name: 'Model and tools for a new chat', what: 'The start of your first message and the names of your tools, to pick what the chat needs.' },
  plan: { name: 'Plan', what: 'Items on your Plan, commit messages and what chats say they finished, to sort the list and tick what is done.' },
  ideas: { name: 'Ideas', what: 'Your open ideas and commit messages, to spot the ones that are done.' },
  asked: { name: 'Done check', what: 'What you asked a chat for and what it says is done, to spot what it missed.' },
  translate: { name: 'Translation', what: 'Posts and reports of a MiroFish run that are not in English.' },
  models: { name: 'New model check', what: 'Only the words "Reply OK", after Claude Code updates. Nothing of yours.' },
  learn: { name: 'Learn', what: 'The task for a run that reads your chats and notes by itself. What it reads goes to Claude too, and is not shown here. Pairs of notes go to Jev, to find two that disagree.' },
  push: { name: 'Phone alerts', what: 'The title and text of an alert. It is locked so only your phone can read it, not Apple or Google.' },
  research: { name: 'Research folders', what: 'The question and the first lines of a report, to put it in a folder.' },
  sync: { name: 'Sync', what: 'Your notes and settings. The list shows the names of the files. Files made for keys stay here, but a key written in a note goes with the note.' },
  todo: { name: 'Shared Plan', what: 'New and changed items of a Plan you share, as you wrote them. A key in an item goes too. Each project has its own switch on Plan.' },
  jarvis: { name: 'Ask and Jarvis', what: 'The question, and what the chats of that project work on.' },
  summary: { name: 'Summary', what: 'Parts of the chat you want a summary of.' },
  commit: { name: 'Commit message', what: 'The names and changed lines of the files to commit. Files that look like they hold keys go by name only.' },
  discuss: { name: 'Discuss', what: 'The question and the talk so far. Both AIs can also read files in the project, and those are not shown here.' },
  call: { name: 'Phone calls', what: 'What the call says or asks. Only when Phone mode is on.' },
  lab: { name: 'Lab tests', what: 'The goal and the options of a test you start on Live, once for the whole crowd.' },
}

export const TO_WORDS: Record<SentTo, string> = {
  claude: 'Claude', codex: 'Codex', jev: 'Jev, through OpenRouter', phone: 'your phone, through Apple or Google', bland: 'Bland',
  notes: 'GitHub, your private notes repo', repo: "the project's own repo online", router: 'a model on OpenRouter',
}
/** Who each kind goes to, so one that sent nothing yet still has its place. */
export const KIND_TO: Record<SentKind, SentTo[]> = {
  title: ['claude'], tidy: ['claude'], split: ['claude'], route: ['claude'], pick: ['jev'], plan: ['claude'], ideas: ['claude'], asked: ['jev'],
  translate: ['claude'], models: ['claude'], learn: ['claude', 'jev'], push: ['phone'], research: ['claude'], sync: ['notes'], todo: ['repo'],
  jarvis: ['claude'], summary: ['claude'], commit: ['claude'], discuss: ['claude', 'codex'], call: ['bland'], lab: ['claude', 'jev', 'router'],
}
const SHORT: Partial<Record<SentTo, string>> = { jev: 'Jev', phone: 'your phone', notes: 'GitHub', repo: "the project's repo", router: 'OpenRouter' }

// An older page can meet a kind or receiver from a newer extension.
export const kindName = (k: SentKind) => KIND_WORDS[k]?.name ?? 'Something new'
export const toName = (t: SentTo) => TO_WORDS[t] ?? 'someone this page does not know'

const NONE = 'Nothing sent today'
/** "12 texts today to Claude, 2 to your phone", most first. */
export function todayWords(today: Partial<Record<SentTo, number>> = {}): string {
  const all = (Object.entries(today) as [SentTo, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
  if (!all.length) return NONE
  return all.map(([to, n], i) => `${n}${i ? '' : ` text${n === 1 ? '' : 's'} today`} to ${SHORT[to] ?? toName(to)}`).join(', ')
}

/** The receiver in a few words, for a row. */
export const shortName = (t: SentTo) => SHORT[t] ?? toName(t)

const dayOf = (ms: number) => new Date(ms).toDateString()
function dayName(ms: number, now: number): string {
  const yesterday = new Date(now); yesterday.setDate(yesterday.getDate() - 1)
  const key = dayOf(ms)
  return key === dayOf(now) ? 'Today' : key === yesterday.toDateString() ? 'Yesterday' : new Date(ms).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
}
export const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ')
export const sentAt = (ms: number, now = Date.now()) => (dayOf(ms) === dayOf(now) ? clock(ms) : `${dayName(ms, now)}, ${clock(ms)}`)

/** Today in one line. Cleared today: a bare count would say that nothing left before it. */
export function headline({ today, cleared }: Pick<SentPage, 'today' | 'cleared'>, now = Date.now()): { line: string; note?: string; none: boolean } {
  const line = todayWords(today), none = line === NONE
  if (!cleared || dayOf(cleared) !== dayOf(now)) return { line, none }
  return none ? { line: `Nothing sent since you cleared the list at ${clock(cleared)}`, none: false } : { line, none, note: `You cleared the list at ${clock(cleared)}, so the count starts there.` }
}

/** Under a text with [removed] in it. */
export const removedWords = (kind: SentKind): string => `[removed] stands for something that looked like a key. ${kind === 'todo' || kind === 'sync' ? 'This list does not keep it, but it did leave: this goes out as you wrote it.' : 'It was cut out before the text left.'}`

/** gaps: days as 2026-12-31. */
export function gapWords(gaps: string[] | undefined, now = Date.now()): string | undefined {
  if (!gaps?.length) return undefined
  const names = gaps.map(d => dayName(new Date(`${d}T12:00`).getTime(), now).replace(/^(Today|Yesterday)$/, w => w.toLowerCase()))
  return `More may have left ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]} than you see here. The list got full, or could not be read.`
}

/** The chat a text was about, else its project. */
export const sentFrom = (r: SentRow, h: Pick<HubState, 'chats' | 'archive'>): string | undefined =>
  (r.chat ? h.chats.find(c => c.sessionId === r.chat)?.name ?? h.archive?.find(c => c.sessionId === r.chat)?.name : undefined) ?? r.project

type Has = Pick<HubState, 'controls' | 'researchFolders' | 'sync'>
/** Whether the kind is on; undefined when it has no switch here: he starts it himself, or Plan has one per project. */
export function kindOn(kind: SentKind, h: Has): boolean | undefined {
  const sb = h.controls.switchboard
  switch (SENT_KINDS[kind]) {
    case 'own': return !offKinds(sb.sentOff).includes(kind)
    case 'learn': return sb.learn !== false
    case 'phoneWhen': return sb.phoneWhen !== 'never'
    case 'research': return h.researchFolders?.auto === true
    case 'sync': return h.sync?.on === true
    default: return undefined
  }
}

/** What to send to turn a kind on or off. Sync on opens the GitHub sign-in in the editor. */
export function switchFor(kind: SentKind, on: boolean): HubCommand | undefined {
  switch (SENT_KINDS[kind]) {
    case 'own': return { type: 'hub-sent-switch', kind, on }
    case 'learn': return { type: 'hub-switchboard', key: 'learn', value: on }
    case 'phoneWhen': return { type: 'hub-switchboard', key: 'phoneWhen', value: on ? 'away' : 'never' }
    case 'research': return { type: 'hub-research-organize', op: on ? 'auto-on' : 'auto-off' }
    case 'sync': return { type: on ? 'hub-sync-sign-in' : 'hub-sync-off' }
    default: return undefined
  }
}

/** The kinds with a switch here first, then the ones without. */
export const kindRows = (h: Has) => ALL_SENT.map(kind => ({ kind, ...KIND_WORDS[kind], on: kindOn(kind, h) })).sort((a, b) => Number(a.on === undefined) - Number(b.on === undefined))

/** Why a kind has no switch here, in a few words. */
export const noSwitch = (kind: SentKind): string => (kind === 'call' ? 'Switch: Phone mode' : kind === 'todo' ? 'Switch: Plan' : SENT_KINDS[kind] === 'none' ? 'You start it' : 'No switch here')

export type KindRow = { kind: SentKind; name: string; what: string; on?: boolean; rows: SentRow[] }
export type Receiver = { to: SentTo; who: string; via?: string; today: number; last?: SentRow; kinds: KindRow[] }
/** Everyone who can get a text, most today first, then the latest. rows come newest first. */
export function receivers(rows: SentRow[], today: Partial<Record<SentTo, number>> = {}, h: Has): Receiver[] {
  const known = kindRows(h), all = new Set([...Object.keys(TO_WORDS), ...rows.map(r => r.to), ...Object.keys(today)] as SentTo[])
  return [...all].map((to): Receiver => {
    const mine = rows.filter(r => r.to === to), [who, via] = toName(to).split(', ')
    const later = [...new Set(mine.map(r => r.kind))].filter(k => !KIND_WORDS[k]).map(kind => ({ kind, name: kindName(kind), what: 'A newer version of Switchboard sends this.', on: undefined }))
    const kinds = [...known.filter(k => KIND_TO[k.kind].includes(to) || mine.some(r => r.kind === k.kind)), ...later]
      .map(k => ({ ...k, rows: mine.filter(r => r.kind === k.kind) })).sort((a, b) => (b.rows[0]?.at ?? 0) - (a.rows[0]?.at ?? 0))
    return { to, who: who[0].toUpperCase() + who.slice(1), via, today: today[to] ?? 0, last: mine[0], kinds }
  }).sort((a, b) => b.today - a.today || (b.last?.at ?? 0) - (a.last?.at ?? 0))
}
