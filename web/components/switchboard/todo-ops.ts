'use client'
// What the to-do panel does with an item, across every project: undo, wait, snooze and edit.
import { useEffect, useReducer, useRef, useState } from 'react'
import { useFlash } from '@/hooks/use-flash'
import type { ArchivedChat, ChatRow, HubState, TodoItem, TodoList, TodoOpts, WindowInfo } from '@/lib/hub-types'
import type { HubCommand } from '@/lib/vscode-bridge'
import type { Upload } from '@/lib/attach'
import { saysItself } from '@/lib/said'
import { runLanded } from '@/lib/todo'
import type { Go } from '@/lib/plan-smart'
import { liveSnoozes, snoozeTo, snoozed } from '@/lib/todo-layout'
import { holdsItem, titleOf } from '@/lib/todo-view'
import { QUEUE, startOf, whenWords, type When } from '@/lib/plan-when'
import { asShown, listKey } from '@/lib/plan-line'

const UNDO_MS = 5000
const SNOOZE_KEY = 'switchboard.todo.snoozed'
// After a row goes away, focus lands somewhere useful instead of the page.
export const refocus = (sel: string) => requestAnimationFrame(() => document.querySelector<HTMLElement>(sel)?.focus())
export const same = (a: string, b: string) => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase()

// sent: when it went out; the row stays hidden until the list drops it, so it never flickers back.
type Pend = { key: string; ids: string[]; verb: 'done' | 'dismissed'; msg: string; cmd: HubCommand; sent?: number }
type Wait = { msg: string; ids: string[]; ok: (all: Record<string, TodoList>) => boolean }
/** What Start picks: the option fields hub-todo-run carries. */
export type RunPicks = TodoOpts
/** What the option controls need: the hub, where files go and the way to Sign-ins. */
export type FormCtx = { hub: HubState; upload: Upload; onSignIns: () => void }

function readSnoozes(): Record<string, number> {
  try { return liveSnoozes(JSON.parse(localStorage.getItem(SNOOZE_KEY) ?? '{}'), Date.now()) } catch { return {} }
}

export function useTodoOps({ todos, chats, archive = [], windows, starting, send, ...ctx }: FormCtx & { starting?: string[]; todos: Record<string, TodoList>; chats: ChatRow[]; archive?: ArchivedChat[]; windows?: WindowInfo[]; send: (c: HubCommand) => void }) {
  const [said, say] = useFlash('', 3000)
  const [open, setOpen] = useState<string[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  useEffect(() => {
    if (!editing || Object.values(todos).some(l => l.todo.some(t => t.id === editing))) return
    say('That item went off the list. Put it back, and Edit still has your text.'); setEditing(null)
  }, [todos, editing])
  const [wait, setWait] = useState<Wait | null>(null)
  const [snoozes, setSnoozes] = useState<Record<string, number>>({})
  useEffect(() => setSnoozes(readSnoozes()), [])
  // Rows the page waits on show as busy until the list reflects the change; never longer than 15 s.
  useEffect(() => { if (wait?.ok(todos)) { say(wait.msg); setWait(null) } }, [todos, wait])
  useEffect(() => { if (!wait) return; const t = setTimeout(() => setWait(null), 15_000); return () => clearTimeout(t) }, [wait])

  // A new start moves the row to another section and drops focus; it goes along, unless you are somewhere else by then.
  const follow = useRef<{ id: string; at: number } | null>(null)
  useEffect(() => {
    const f = follow.current, el = f && document.activeElement === document.body && document.querySelector<HTMLElement>(`[data-item="${CSS.escape(f.id)}"] .pwn-btn`)
    if (f && (el || Date.now() - f.at > 5000)) { follow.current = null; if (el && Date.now() - f.at <= 5000) el.focus({ preventScroll: true }) }
  }, [todos])

  // Each list as last sent, until the hub answers with it: a moved row stays put and the next move builds on it.
  const [ahead, setAhead] = useState<Record<string, { todo: TodoItem[]; at: number }>>({})
  useEffect(() => {
    const all = Object.entries(ahead), left = all.filter(([f, l]) => listKey(l.todo) !== listKey(todos[f]?.todo ?? []) && Date.now() - l.at < 4000)
    if (left.length !== all.length) { setAhead(Object.fromEntries(left)); return }
    if (!left.length) return
    const t = setTimeout(() => setAhead({}), 4000 - (Date.now() - Math.min(...left.map(([, l]) => l.at)))); return () => clearTimeout(t)
  }, [todos, ahead])
  const listOf = (folder: string) => ahead[folder]?.todo ?? todos[folder]?.todo ?? []
  const put = (folder: string, todo: TodoItem[]) => setAhead(a => ({ ...a, [folder]: { todo, at: Date.now() } }))

  // Done and Decline wait UNDO_MS before they go out; leaving or hiding the page sends them at once.
  const pend = useRef<Pend[]>([]), timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const sendRef = useRef(send); sendRef.current = send
  const [, bump] = useReducer((n: number) => n + 1, 0)
  const go = (key: string) => {
    const p = pend.current.find(x => x.key === key)
    if (!p || p.sent) return
    clearTimeout(timers.current.get(key)); timers.current.delete(key)
    p.sent = Date.now(); sendRef.current(p.cmd); bump()
  }
  const undoAll = () => {
    for (const p of pend.current) if (!p.sent) { clearTimeout(timers.current.get(p.key)); timers.current.delete(p.key) }
    pend.current = pend.current.filter(p => p.sent); bump()
  }
  const later = (ids: string[], verb: Pend['verb'], msg: string, cmd: HubCommand) => {
    const key = `${ids.join()}:${Date.now()}`
    pend.current = [...pend.current, { key, ids, verb, msg, cmd }]
    timers.current.set(key, setTimeout(() => go(key), UNDO_MS)); bump()
  }
  // A sent one lets its row go once no list has it, or after 15 s if the change never lands.
  useEffect(() => {
    if (!pend.current.length) return
    const has = (id: string) => Object.values(todos).some(l => [...l.todo, ...l.suggested ?? []].some(t => t.id === id))
    const keep = pend.current.filter(p => !p.sent || (Date.now() - p.sent < 15_000 && p.ids.some(has)))
    if (keep.length !== pend.current.length) { pend.current = keep; bump() }
    if (!pend.current.some(p => p.sent)) return
    const t = setTimeout(bump, 15_000); return () => clearTimeout(t)
  })
  useEffect(() => {
    // A VS Code webview that is closed or hidden may never fire pagehide; visibilitychange comes first.
    const flush = () => { for (const p of pend.current) go(p.key) }
    const hide = () => { if (document.visibilityState === 'hidden') flush() }
    addEventListener('pagehide', flush); document.addEventListener('visibilitychange', hide)
    return () => { removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', hide); flush() }
  }, [])
  const hidden = new Set(pend.current.flatMap(p => p.ids))
  const undoable = pend.current.filter(p => !p.sent)
  // One toast for everything still undoable; Undo takes them all back.
  const toast = undoable.length === 1 ? undoable[0].msg : undoable.length
    ? (['done', 'dismissed'] as const).map(v => [undoable.filter(p => p.verb === v).length, v] as const).filter(([n]) => n).map(([n, v]) => `${n} ${v}`).join(', ')
    : ''

  const live = (id?: string) => holdsItem({ chats, starting }, id)
  const busy = new Set(wait?.ids ?? [])
  const toggle = (id: string) => setOpen(o => (o.includes(id) ? o.filter(x => x !== id) : [...o, id]))

  const run = (folder: string, ids: string[], opts: { to?: string; picks?: RunPicks } = {}) => {
    const list = todos[folder], was = new Map((list?.todo ?? []).map(t => [t.id, t.chat]))
    send({ type: 'hub-todo-run', path: folder, ids, ...(opts.to ? { to: opts.to } : {}), ...opts.picks })
    setWait({ ids, msg: opts.to ? 'Sent to the chat.' : 'Started a chat on it.', ok: all => !!all[folder] && runLanded(all[folder].todo, ids, was, opts.to) })
  }
  /** Smart start: each project's queue in its new order, and a chat for each of now. */
  const start = (parts: Array<Omit<Go, 'adds'>>) => {
    const now = parts.flatMap(p => p.now), was = new Map(parts.flatMap(p => (todos[p.folder]?.todo ?? []).map(t => [t.id, t.chat] as const)))
    for (const p of parts) send(saysItself({ type: 'hub-todo-go', path: p.folder, now: p.now, next: p.next }))
    if (now.length) setWait({ ids: now, msg: `${now.length === 1 ? 'Started a chat.' : `Started ${now.length} chats.`} Open ${now.length === 1 ? 'it' : 'them'} under Now.`, ok: all => parts.every(p => !!all[p.folder] && runLanded(all[p.folder].todo, p.now, was)) })
    else say('In the queue.')
  }
  const check = (folders: string[]) => { for (const path of folders) send(saysItself({ type: 'hub-todo-check', path })) }
  /** The rows stay hidden until the lists drop them. */
  const clean = (rows: Array<{ folder: string; id: string }>) => {
    const at = Date.now()
    for (const path of new Set(rows.map(r => r.folder))) {
      const ids = rows.filter(r => r.folder === path).map(r => r.id), cmd: HubCommand = { type: 'hub-todo-clean', path, ids }
      pend.current = [...pend.current, { key: `${path}:${at}`, ids, verb: 'dismissed', msg: '', cmd, sent: at }]
      send(saysItself(cmd))
    }
    bump()
  }
  const sort = (folders: string[]) => { for (const path of folders) send(saysItself({ type: 'hub-todo-sort', path })) }
  // Approving is Start for an item that needs OK; the store clears the gate when the run claims it (claimItems).
  const approve = (folder: string, t: TodoItem, picks?: RunPicks) => run(folder, [t.id], { picks })
  const accept = (folder: string, t: TodoItem) => {
    send({ type: 'hub-todo-accept', path: folder, id: t.id })
    setWait({ ids: [t.id], msg: 'Added to the list.', ok: all => !!all[folder] && !all[folder].suggested?.some(x => x.id === t.id) })
  }
  const decline = (folder: string, t: TodoItem) => later([t.id], 'dismissed', `Declined: ${t.short ?? t.text}`, { type: 'hub-todo-dismiss', path: folder, id: t.id })
  const finish = (folder: string, t: TodoItem) => later([t.id], 'done', `Done: ${t.short ?? t.text}`, { type: 'hub-todo-remove', path: folder, id: t.id })
  const snooze = (t: TodoItem, kind: 'tomorrow' | 'week') => {
    const next = { ...readSnoozes(), [t.id]: snoozeTo(Date.now(), kind) }
    try { localStorage.setItem(SNOOZE_KEY, JSON.stringify(next)) } catch { /* private window: it holds until reload */ }
    setSnoozes(next); say(kind === 'week' ? 'Snoozed for a week.' : 'Snoozed until tomorrow.')
  }
  const wake = () => { try { localStorage.removeItem(SNOOZE_KEY) } catch { /* nothing stored */ } setSnoozes({}) }
  const isSnoozed = (id: string) => snoozed(snoozes, id, Date.now())
  /** opts: only when the edit changed them; null for back to plain. */
  const save = (folder: string, t: TodoItem, text: string, opts?: TodoOpts | null) => {
    if (text && (text !== (t.body ?? t.text) || opts !== undefined)) send({ type: 'hub-todo-edit', path: folder, id: t.id, text, ...(opts !== undefined ? { opts } : {}) })
    setEditing(null)
  }
  /** a: none hands the question to the chat. */
  const answer = (folder: string, id: string, q: string, a?: string) => send(saysItself({ type: 'hub-todo-answer', path: folder, id, q, a: a ?? null }))
  const restore = (folder: string, id: string) => { send({ type: 'hub-todo-restore', path: folder, id }); say('Put back on the list.') }
  const add = (folder: string, text: string, opts?: TodoOpts, w: When = QUEUE): 'dup' | 'ok' | 'empty' => {
    const t = text.trim()
    if (!t) return 'empty'
    if ((todos[folder]?.todo ?? []).some(x => !hidden.has(x.id) && same(x.body ?? x.text, t))) { say('Already on the list.'); return 'dup' }
    const start = startOf(w), top = asShown(listOf(folder), Date.now())
    if (w.kind === 'next' && top.due.length) sendOrder(folder, top.todo.map(x => x.id), top.due)
    send(saysItself({ type: 'hub-todo-add', path: folder, text: t, ...(opts ? { opts } : {}), ...(start ? { when: start } : {}), ...(w.kind === 'next' ? { next: true as const } : {}) }))
    return 'ok'
  }
  const jump = (id: string) => {
    const c = chats.find(x => x.sessionId === id)
    send(c?.live ? { type: 'hub-focus-chat', sessionId: id } : { type: 'hub-resume', sessionId: id, ai: c?.ai ?? 'claude' })
  }
  const setPilot = (folder: string, c: { on?: boolean; paused?: boolean; smart?: boolean }) => send({ type: 'hub-todo-pilot', path: folder, ...c })
  /** How many of the project's items run at once, 1 to 4. */
  const setMax = (folder: string, max: number) => send({ type: 'hub-todo-pilot', path: folder, max })
  const organize = (folder: string) => send({ type: 'hub-todo-organize', path: folder })
  const unorganize = (folder: string, id: string) => { send({ type: 'hub-todo-organize-undo', path: folder, id }) }
  function sendOrder(folder: string, ids: string[], free: string[] = []) {
    if (free.length) send({ type: 'hub-todo-when', path: folder, ids: free, when: null })
    send({ type: 'hub-todo-move', path: folder, ids })
  }
  /** An order set by hand. Auto-run puts start times that passed on top whatever the order says, so those go. ids: the list as asShown gives it, with the row moved; free: rows that stop waiting. */
  const order = (folder: string, ids: string[], free: string[] = []) => {
    const list = listOf(folder), clear = [...new Set([...asShown(list, Date.now()).due, ...free])]
    sendOrder(folder, ids, clear)
    put(folder, ids.flatMap(id => list.filter(t => t.id === id)).map(t => (clear.includes(t.id) ? { ...t, when: undefined, notBefore: undefined } : t)))
  }
  /** The order before a sort, as it was. */
  const unsort = (folder: string, ids: string[]) => { sendOrder(folder, ids); say('The order from before the sort is back.') }
  /** When an item starts. Next has no wait of its own: it clears one, then tops the list. */
  const setWhen = (folder: string, item: TodoItem, w: When) => {
    const list = listOf(folder), title = (id: string) => { const t = list.find(x => x.id === id); return t && titleOf(t) }
    if (w.kind === 'next') order(folder, [item.id, ...asShown(list, Date.now()).todo.filter(t => t.id !== item.id).map(t => t.id)], item.when || item.notBefore ? [item.id] : [])
    else {
      const start = startOf(w), { notBefore, ...when } = start ?? {}
      send({ type: 'hub-todo-when', path: folder, ids: [item.id], when: start })
      put(folder, list.map(t => (t.id === item.id ? { ...t, notBefore, when: when.parked || when.after ? when : undefined } : t)))
    }
    follow.current = { id: item.id, at: Date.now() }
    const words = whenWords(w, Date.now(), title)
    say(w.kind === 'next' ? 'On top of the queue.' : w.kind === 'queue' ? 'Back in the queue.' : `${words[0].toUpperCase()}${words.slice(1)}.`)
  }

  return { ...ctx, todos, chats, archive, windows, said, say, open, toggle, editing, setEditing, save, answer, busy, hidden, toast, undoable, undoAll, live, run, approve, accept, decline, finish, snooze, wake, isSnoozed, snoozedCount: Object.keys(snoozes).length, restore, start, check, clean, sort, add, jump, setPilot, setMax, setWhen, ahead, order, unsort, organize, unorganize, send }
}
export type Ops = ReturnType<typeof useTodoOps>
