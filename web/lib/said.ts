import type { Ask, Choice, HubState } from './hub-types'
import type { HubCommand } from './vscode-bridge'
import type { Page } from './route'
import { projectName } from './archive'
import { editorName } from './editor'
import { isClosing } from './approve'
import { clock } from './plan-when'
import { needNotices } from './notices'

/** What a press did, shown once Switchboard has taken it. chat, page or item: where to see it. */
export type Said = { text: string; detail?: string; chat?: string; page?: Page; item?: string; undo?: HubCommand }

const quiet = new WeakSet<HubCommand>()
/** For a button that says it in its own place. */
export const saysItself = <C extends HubCommand>(c: C): C => { quiet.add(c); return c }

const gist = (s: string) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > 120 ? `${t.slice(0, 120)}…` : t }
const baseName = (p: string) => p.split(/[\\/]/).pop() || p

/** The picked options and typed text of an answer. */
function picked(ask: Ask, choice: Choice): string {
  return choice.flatMap((c, i) => {
    const options = ask.questions?.[i]?.options ?? ask.options
    const at = (n: number) => options[n] ?? []
    return typeof c === 'number' ? at(c) : Array.isArray(c) ? c.flatMap(at) : [...(c.picks ?? []).flatMap(at), c.other]
  }).join(', ')
}

type Say = { [K in HubCommand['type']]?: (c: Extract<HubCommand, { type: K }>, h: HubState, name: (id: string) => string) => Said | undefined }
// Only what leaves no trace where it was pressed: the row goes, or the effect is somewhere else.
const SAY: Say = {
  'hub-approve': (c, _, name) => ({ text: `Approved ${name(c.sessionId)}`, chat: c.sessionId }),
  'hub-answer': (c, h, name) => {
    const ask = h.progress.find(p => p.sessionId === c.sessionId)?.ask, said = ask?.id === c.askId ? picked(ask, c.choice) : ''
    if ((said === 'Approve' || said === 'Send back') && ask?.questions?.some(isClosing)) return { text: `${said === 'Approve' ? 'Approved' : 'Sent back'} ${name(c.sessionId)}`, chat: c.sessionId }
    const why = said.match(/^Send back: (.+)/)?.[1]
    if (why && ask?.questions?.some(isClosing)) return { text: `Sent back ${name(c.sessionId)}`, detail: gist(why), chat: c.sessionId }
    return { text: `Answered ${name(c.sessionId)}`, ...(said ? { detail: gist(said) } : {}), chat: c.sessionId }
  },
  'hub-send': (c, _, name) => ({ text: `Sent to ${name(c.sessionId)}`, detail: gist(c.text), chat: c.sessionId }),
  'hub-stop': (c, h, name) => {
    const items = Object.values(h.todos ?? {}).flatMap(l => l.todo).filter(t => t.chat === c.sessionId), back = c.back && items.length ? { detail: 'On Plan, under Stopped', item: items[0].id } : undefined
    if (back && h.progress.find(p => p.sessionId === c.sessionId)?.state === 'idle') return { text: `Put back ${items.length > 1 ? `${items.length} items` : `"${gist(items[0].short ?? items[0].text)}"`}`, ...back }
    return { text: `Stopped ${name(c.sessionId)}`, chat: c.sessionId, ...(back ? { detail: 'Its item is on Plan, under Stopped' } : { detail: 'It waits for your next message' }) }
  },
  'hub-refine': (c, _, name) => ({ text: `Asked ${name(c.sessionId)} to review its own work`, chat: c.sessionId }),
  'hub-archive': (c, _, name) => ({ text: `Archived ${name(c.sessionId)}`, undo: { type: 'hub-unarchive', sessionId: c.sessionId } }),
  'hub-unarchive': (c, _, name) => ({ text: `${name(c.sessionId)} is back in the list`, chat: c.sessionId }),
  'hub-resume': (c, _, name) => ({ text: `${name(c.sessionId)} is opening again`, chat: c.sessionId }),
  'hub-stuck-fix': (c, _, name) => ({ text: `Asked ${name(c.sessionId)} to look into it`, chat: c.sessionId }),
  'hub-stuck-stop': (c, _, name) => ({ text: `Stopped it for ${name(c.sessionId)}`, chat: c.sessionId }),
  'hub-stuck-dismiss': () => ({ text: 'Hidden for 30 minutes' }),
  'hub-unlink': (c, _, name) => ({ text: `${name(c.from)} no longer waits for ${name(c.to)}`, chat: c.from }),
  'hub-learn': (c, h) => {
    const l = h.learnReady?.find(x => x.id === c.id)
    return { text: `${c.ok ? 'Applied' : 'Discarded'} the change${l ? ` to ${l.target}` : ''}` }
  },
  'hub-news-read': c => c.unread ? { text: 'Unread again' } : { text: `Marked ${c.ids.length} as read`, undo: { ...c, unread: true } },
  'hub-news-clear': (c, h) => c.back ? { text: 'Put back in Notifications' }
    : { text: c.ids.length > 1 ? `Cleared ${c.ids.length} notifications` : `Cleared ${h.news?.find(n => n.id === c.ids[0])?.title ?? 'it'}`, undo: { ...c, back: true } },
  'hub-news-later': (c, h) => {
    const row = needNotices({ ...h, later: [] }).find(r => r.id === c.id), title = row?.title ?? 'It', more = row?.also
    return c.until ? { text: `${title} ${more ? `and ${more} more ${more === 1 ? 'thing' : 'things'} come` : 'comes'} back ${clock(c.until, Date.now())}`, undo: { type: 'hub-news-later', id: c.id } } : { text: `${title} is back under Needs you` }
  },
  'hub-device': c => ({ text: c.allow ? 'That device may open Switchboard' : 'That device is kept out' }),
  'hub-devices-out': () => ({ text: 'Every phone and laptop is signed out' }),
  'hub-todo-add': c => ({ text: 'Added to Plan', detail: gist(c.text), page: 'plan' }),
  'hub-todo-organize-undo': (c, h) => {
    const e = h.todos?.[c.path]?.keep?.entries.find(x => x.id === c.id)
    if (!e) return undefined
    return e.k === 'add' ? { text: 'Taken off the list again', detail: e.title } : { text: e.k === 'off' ? 'Put back on the list' : 'Put back in the queue', detail: e.title, item: e.id }
  },
}
// These open on the Mac, out of sight from a phone or a browser.
const OPENS: Say = {
  'hub-focus-chat': (c, h, name) => ({ text: `Opened ${name(c.sessionId)} in ${editorName(h)}` }),
  'hub-open-note': (_, h) => ({ text: `Opened the note in ${editorName(h)}` }),
  'hub-open-file': (c, h) => ({ text: `Opened ${baseName(c.file)} in ${editorName(h)}` }),
  'hub-open-diff': (c, h) => ({ text: `Opened ${baseName(c.file)} in ${editorName(h)}` }),
}

/** The words for a command that went through; h is the state it was pressed in. away: not inside the editor. */
export function saidFor(c: HubCommand, h: HubState, away: boolean): Said | undefined {
  if (quiet.has(c)) return undefined
  const name = (id: string) => { const x = h.chats.find(r => r.sessionId === id) ?? h.archive?.find(r => r.sessionId === id); return x ? x.name || projectName(x) : 'the chat' }
  const say = (SAY[c.type] ?? (away ? OPENS[c.type] : undefined)) as ((c: HubCommand, h: HubState, name: (id: string) => string) => Said | undefined) | undefined
  return say?.(c, h, name)
}
