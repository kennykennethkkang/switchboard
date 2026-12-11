/** VS Code side of terminal-tags.ts: chat terminals get our icon and this window's color, and the panel lists every terminal by owner. */
import * as vscode from 'vscode'
import { hub } from './hub-service'
import { chatTerminal } from './ais'
import { execFile } from 'child_process'
import { readProcessTable } from './reap'
import { ANSI, quietProgress, restoredOurs, revivedNoScreen, TerminalTags, type TermMemo } from './terminal-tags'
import type { ChatRow } from './types'
import { editor } from '../editor'
import { hasScreen, saveScreens, watchScreens } from './screen-watch'
import { postWindow, readWindows } from './dev'

const ICON = 'radio-tower'
export const tags = new TerminalTags<vscode.Terminal>()
// Chat terminals by shell pid, so a reload keeps their chat and age and Approve still closes them.
const MEMO = 'switchboard.terminalMemo'
let store: vscode.Memento | undefined
let restored: Record<string, TermMemo> = {}
let saved = ''
// Saves wait for the revived terminals, or an early sync would write a memo without them.
let ready: Promise<unknown> = Promise.resolve()

// Restored chat terminals stay ours; instanceof ThemeIcon failed for them, so Approve left them open.
const ours = (t: vscode.Terminal) => restoredOurs((t.creationOptions as vscode.TerminalOptions).iconPath, t.name, ICON)

/** createTerminal for a chat, tagged switchboard. prefix: the AI's name in front of the chat's. */
export function openChatTerminal(o: vscode.TerminalOptions, prefix: string, sessionId?: string): vscode.Terminal {
  const s = hub.get()
  const color = s.windows?.find(w => w.workspace === s.thisWindow)?.color
  const t = vscode.window.createTerminal({ ...o, iconPath: new vscode.ThemeIcon(ICON), ...(color ? { color: new vscode.ThemeColor(ANSI[color]) } : {}) })
  tags.own(t, prefix, sessionId)
  return t
}

function post(): void {
  const chats = hub.get().chats
  hub.set({
    terminals: tags.rows(vscode.window.terminals, chats),
    noTerminal: tags.missing(chats, hub.get().thisWindow).map(c => ({ sessionId: c.sessionId, name: c.name, ai: c.ai })),
  })
}

async function see(t: vscode.Terminal): Promise<void> {
  const mine = ours(t)
  const pid = mine ? await t.processId : undefined
  tags.seen(t, mine, pid ? restored[pid] : undefined)
}

async function saveMemo(): Promise<void> {
  if (!store) return
  await ready
  const all = await Promise.all(tags.memo().map(async ([t, m]) => [await t.processId, m] as const))
  const json = JSON.stringify(Object.fromEntries(all.filter(([pid]) => pid)))
  if (json === saved) return
  saved = json
  await store.update(MEMO, JSON.parse(json))
}

export function watchTerminals(state?: vscode.Memento): vscode.Disposable {
  store = state
  restored = state?.get<Record<string, TermMemo>>(MEMO) ?? {}
  ready = Promise.all(vscode.window.terminals.map(see)).then(post)
  return vscode.Disposable.from(
    vscode.window.onDidOpenTerminal(t => { void see(t).then(post) }),
    vscode.window.onDidCloseTerminal(t => { tags.gone(t); post() }),
    vscode.window.onDidChangeActiveTerminal(t => { noteActive(); void renameActive(t).then(post) }),
    hub.onOpened(showChat),
    watchScreens(id => tags.of(id)),
  )
}

/** The chat open here, told to every window; show: the one holding its terminal brings it up, focus stays where it is. */
export function openChat(sessionId: string, show: boolean): void {
  const at = Date.now(), news = hub.open(sessionId, at)
  if (show) showChat(sessionId)
  else if (!news) return
  for (const w of readWindows()) if (w.pid !== process.pid) void postWindow(w, { kind: 'open-chat', sessionId, show, at })
}

function showChat(sessionId: string): void {
  const t = tags.of(sessionId)
  if (t && t !== vscode.window.activeTerminal) t.show(true)
}

// The focused window's active terminal, when it holds a chat and is not the one seen last.
let activeChat: string | undefined
function noteActive(): void {
  const t = vscode.window.activeTerminal, id = t && tags.chatOf(t)
  if (!vscode.window.state.focused || id === activeChat) return
  activeChat = id
  if (id) openChat(id, false)
}

// The API cannot rename a terminal and the command renames the active one, so only that one, never shown for it.
async function renameActive(t: vscode.Terminal | undefined, chats: ChatRow[] = hub.get().chats): Promise<void> {
  for (const [term, name] of tags.renamesFor(chats, t)) {
    if (vscode.window.activeTerminal !== term) return
    try { await vscode.commands.executeCommand('workbench.action.terminal.renameWithArg', { name }) } catch { /* marked anyway, no retry loop */ }
    tags.renamed(term, name)
  }
}

/** With each fresh chat list: tie live chats to terminals by pid, follow renames, post the rows. */
export async function syncTerminals(chats: ChatRow[]): Promise<void> {
  await Promise.all(vscode.window.terminals.filter(t => tags.ownerOf(t) === 'user' && ours(t)).map(async t => {
    const pid = await t.processId
    tags.claim(t, pid ? restored[pid] : undefined)
  }))
  const procs = new Map((await readProcessTable()).map(p => [p.pid, p]))
  const parent = (pid: number) => {
    const row = procs.get(pid)
    if (row?.start) {
      try { process.kill(pid, 0); return Promise.resolve(row.ppid) } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EPERM') return Promise.resolve(row.ppid)
        return Promise.resolve(0)
      }
    }
    return new Promise<number>(resolve => execFile('ps', ['-o', 'ppid=', '-p', String(pid)], (err, out) => resolve(err ? 0 : Number(String(out).trim()) || 0)))
  }
  await tags.bindLive(chats, pid => chatTerminal(pid, vscode.window.terminals, parent))
  tags.closeEnded(chats, new Map(hub.get().archive.flatMap(a => a.approvedAt ? [[a.sessionId, a.approvedAt] as const] : [])))
  noteActive()
  await renameActive(vscode.window.activeTerminal, chats)
  post()
  await saveMemo().catch(() => {})
}

// Chats handed back to the caller for a restart since this window loaded, so each goes once.
const restarted = new Set<string>()

/** Live chats whose terminal this window revived after a reload with no screen copy; the caller restarts each in place. */
export async function revivedChats(chats: ChatRow[]): Promise<[vscode.Terminal, ChatRow][]> {
  const quiet = new Set(hub.get().progress.filter(quietProgress).map(p => p.sessionId))
  const out: [vscode.Terminal, ChatRow][] = []
  for (const c of chats) {
    const t = tags.ourOf(c.sessionId), pid = t && await t.processId
    if (!t || !pid || !revivedNoScreen(c, restored[pid]?.sessionId, hasScreen(t), quiet, restarted)) continue
    restarted.add(c.sessionId)
    out.push([t, c])
  }
  return out
}

/** Every live chat's screen in this window, for the next window after a reload. */
export const saveChatScreens = async (): Promise<void> =>
  saveScreens(hub.get().chats.flatMap(c => { const t = c.live ? tags.of(c.sessionId) : undefined; return t ? [[t, c.sessionId] as [vscode.Terminal, string]] : [] }))

/** A row's terminal, shown with focus (only a click lands here). close: ours only, never the user's. */
export function terminalAction(id: number, act: 'show' | 'close'): string | undefined {
  const t = tags.find(id)
  if (!t) return 'that terminal is gone'
  if (act === 'show') { t.show(); return undefined }
  if (tags.ownerOf(t) !== 'switchboard') return `that terminal is yours; close it in ${editor.name}`
  t.dispose()
  return undefined
}

/** Disposes this window's Switchboard terminals for the chat (the approve flow); user terminals are never touched. False when none. */
export const closeChatTerminal = (sessionId: string): boolean => tags.closeChat(sessionId) > 0
