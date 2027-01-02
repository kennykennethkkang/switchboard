'use client'
// Row pieces of the to-do panel: an item and a shipped one.
import { useEffect, useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent, type ReactNode } from 'react'
import type { ChatRow, TickedItem, TodoItem, TodoWhy } from '@/lib/hub-types'
import { aiPath, canWaitFor, rowCues, type Cue } from '@/lib/todo'
import { isLong, shippedOf, shortSha, titleOf } from '@/lib/todo-view'
import { checksOf, metText, unproven, waitText, yours, type Row } from '@/lib/todo-layout'
import { ago } from '@/lib/look'
import { baseName } from '@/lib/path'
import { Check } from './chat-cards'
import { formOf, optsLine, splitAttached } from '@/lib/plan-opts'
import { QUEUE, whenOf, whenWords } from '@/lib/plan-when'
import { aboutOf, dueOf, fromWords, kindWord, noteOf, sizeWord } from '@/lib/item-words'
import { startPicks } from '@/lib/model-effort'
import { askCount, rowAsks } from '@/lib/plan-asks'
import { Asks } from './plan-asks'
import { PlanBox } from './plan-box'
import { PlanText, optsKey, usePlanForm } from './plan-form'
import { WhenButton } from './plan-when'
import type { Ops } from './todo-ops'
import { Start } from './todo-start'
import { StopChat } from './stop-chat'
import './todo-rows.css'

export const when = (at: number) => { const a = ago(at); return a === 'now' ? 'just now' : `${a} ago` }

/** Full text: long rows fold to three lines with Show all, nothing is cut mid-word. */
function Text({ text }: { text: string }) {
  const [open, setOpen] = useState(false), long = isLong(text)
  // Show all only when the fold hides something at this width.
  const ref = useRef<HTMLSpanElement>(null), [over, setOver] = useState(false)
  useLayoutEffect(() => { const e = ref.current; if (e && long && !open) setOver(e.scrollHeight > e.clientHeight + 1) }, [text, long, open])
  return <span className="tdo-text">
    <span ref={ref} data-fold={long && !open || undefined}>{text}</span>
    {long && (over || open) && <button type="button" className="hub-link tdo-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show all'}</button>}
  </span>
}

const STATE = { met: 'Met', unmet: 'Not met', unknown: 'Not shown' }
/** The item's checks: a tick, a cross or a question mark once a chat answered for them, with what it showed. */
function Checks({ t }: { t: Pick<TodoItem, 'opts' | 'proof'> }) {
  return <ul role="list" aria-label="Checks before closing" className="tdx-checks">{checksOf(t).map((c, i) => <li key={i} data-state={c.state}>
    <span className="tdx-mark" role={c.state && 'img'} aria-label={c.state && STATE[c.state]}>{c.state === 'met' ? <Check size={10} />
      : c.state === 'unmet' ? <svg aria-hidden width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M2.5 2.5l5 5M7.5 2.5l-5 5" /></svg> : c.state && '?'}</span>
    <span>{c.check}{c.how && <span className="tdx-proofhow">{c.how}</span>}</span>
  </li>)}</ul>
}

export function Shipped({ t, onBack }: { t: TickedItem; onBack: () => void }) {
  const s = shippedOf(t), met = metText(t)
  return <li className="tdo-row" data-k="done">
    <span className="tdo-tick" aria-hidden><Check size={10} /></span>
    <div className="tdo-body">
      <Text text={t.text} />
      <span className="tdo-meta">{s
        ? <>Shipped in <code className="tdo-sha">{shortSha(s)}</code> <span className="tdo-subj">{s.subject}</span> · {when(t.at)}</>
        : <>{t.by === 'organize' ? 'Taken off by Auto organize' : `Ticked by ${t.by ? 'a chat' : 'you'}`} · {when(t.at)}</>}</span>
      {met && <details className="tdx-proof"><summary>{met}</summary><Checks t={t} /></details>}
    </div>
    <button type="button" className="hub-btn sm tdo-act" aria-label={`Undo, put back ${t.text}`} onClick={onBack}>Undo</button>
  </li>
}

const WHY: Record<TodoWhy, string> = { blocked: 'Blocked', you: 'Your step', scope: 'Out of scope', later: 'For later', missed: 'Asked, not covered' }
const day = (at: number) => new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const cap = (s: string) => s && s[0].toUpperCase() + s.slice(1)
const Chevron = () => <svg aria-hidden className="tdx-chev" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 4l2.5 2.5L7.5 4" /></svg>

/** The row of a pressed button is about to go: the next one takes the focus, so the keyboard keeps its place. */
const passOn = (from: HTMLElement) => {
  const li = from.closest('li'), to = li?.nextElementSibling ?? li?.previousElementSibling
  requestAnimationFrame(() => {
    const row = to?.isConnected ? to.matches('[data-decide]') ? to as HTMLElement : to.querySelector<HTMLElement>('.tdx-title') : null
    ;(row ?? document.querySelector<HTMLElement>('[data-add]'))?.focus({ preventScroll: true })
  })
}

/** One line on what kind of work it is, its last day and where it came from. */
function Facts({ t, state, asks, from }: { t: TodoItem; state?: string; /** Questions with no answer. */ asks: number; from: string }) {
  const due = dueOf(t, Date.now()), c = t.card
  return <span className="tdx-facts">
    {due && <span className="tdx-due" data-tone={due.tone}>{due.text}</span>}
    {state && <span className="tdx-state">{state}</span>}
    {asks > 0 && <span className="tdx-asks" title="Open the item to answer, or leave it and the chat decides">{askCount(asks)}</span>}
    {c && <span title={sizeWord(c).tip}>{kindWord(c)}, {sizeWord(c).word.toLowerCase()}</span>}
    <span className="tdx-src">{from}</span>
  </span>
}

type RowProps = {
  folder: string; row: Row; ops: Ops
  /** Name the project on the row (lists that mix projects). */
  project?: boolean
  /** The one auto-run starts first. */
  next?: boolean
  /** Why it stands where it does (the smart sort's reason). */
  note?: string
  /** Suggestions: 1 accepts, 2 declines, H snoozes, arrows move between rows. */
  keys?: boolean
  /** Running chats in the project that the row can be sent to. */
  targets?: ChatRow[]
  onTop?: () => void
  /** Rows on the line: the stop and the drag handle, Move up and down for touch, and the li's own attributes. */
  drag?: { grip: ReactNode; moves?: ReactNode; li: HTMLAttributes<HTMLLIElement> }
}

/** Scrolls to an item's row and puts the focus on it. frames: how long to wait for it, on a page that just opened. */
export function showRow(id: string, frames = 0, was?: HTMLElement | null): void {
  const el = document.querySelector<HTMLElement>(`[data-item="${CSS.escape(id)}"]`)
  // A phone draws the page twice as it opens: only a row that is still there a frame later counts.
  if (!el?.offsetParent || (frames && el !== was)) { if (frames) requestAnimationFrame(() => showRow(id, frames - 1, el)); return }
  el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  el.querySelector<HTMLElement>('.tdx-title')?.focus({ preventScroll: true })
}

/** Cues on a row: a waits-on link jumps to the prerequisite row, the other opens the chat the row came from. */
function Cues({ cues, ops }: { cues: Cue[]; ops: Ops }) {
  const go = (c: Cue) => {
    if (c.k !== 'waits') return ops.jump(c.to!)
    showRow(c.to!)
  }
  return <span className="tdx-cues">
    {cues.map((c, i) => {
      return <span key={`${c.k}${i}`} className="tdx-cue" data-k={c.k}>
        {c.to ? <button type="button" className="tdx-cue-go" onClick={() => go(c)}>{c.k === 'from' ? 'Open the chat it came from' : c.text}</button> : c.text}
      </span>
    })}
  </span>
}

/** What was typed into an edit, by item (Put back adds -u to its id), until the item says the same: Auto organize or another window can move the row or take it off meanwhile. start: the text it began from. */
const drafts = new Map<string, { start: string; text: string }>()
const draftKey = (folder: string, t: TodoItem) => folder + '\n' + t.id.replace(/(-u)+$/, '')

/** The add box again, filled from the item. */
function EditItem({ folder, t, title, ops }: { folder: string; t: TodoItem; title: string; ops: Ops }) {
  const [full] = useState(t.body ?? t.text), [key] = useState(draftKey(folder, t)), [was] = useState(() => splitAttached(full)), [draft] = useState(drafts.get(key)), [text, setText] = useState(draft?.start === full ? draft.text : was.text), uid = useId()
  const [from] = useState(() => formOf(t.opts, was.text, startPicks(ops.hub).auto))
  const form = usePlanForm({ hub: ops.hub, upload: ops.upload, folder, text, setText: v => { drafts.set(key, { start: full, text: v }); setText(v) }, from, paths: was.paths })
  const [first] = useState(() => optsKey(form.opts))
  const shut = () => { drafts.delete(key); ops.setEditing(null) }
  return <form className="tdx-edit" onSubmit={e => { e.preventDefault(); if (form.ready) ops.save(folder, t, form.msg, optsKey(form.opts) === first ? undefined : form.opts ?? null); else if (!form.msg) shut() }}
    onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.stopPropagation(); shut() } }}>
    <PlanBox form={form} onSignIns={ops.onSignIns} text={<PlanText form={form} label={`Edit ${title}`} edit />} acts={<>
      <button type="button" className="hub-btn sm" onClick={shut}>Cancel</button>
      <button type="submit" className="hub-btn sm primary" aria-describedby={`${uid}-k`}>Save</button>
    </>} />
    <span id={`${uid}-k`} className="tdx-hint">Cmd or Ctrl Enter saves, Esc cancels</span>
  </form>
}

export function ItemRow({ folder, row, ops, project, next, note, keys, targets = [], onTop, drag }: RowProps) {
  const { t, status, wait } = row
  const uid = useId(), isOpen = ops.open.includes(t.id), busy = ops.busy.has(t.id), editing = ops.editing === t.id
  const open = ops.todos[folder]?.todo ?? []
  // Saved: the item has the typed text now.
  const mine = draftKey(folder, t), said = splitAttached(t.body ?? t.text).text.trim()
  useEffect(() => { if (drafts.get(mine)?.text.trim() === said) drafts.delete(mine) }, [mine, said])
  const draft = drafts.get(mine), half = draft?.start === (t.body ?? t.text) && draft.text.trim() !== said
  // The waits set on Plan are the button's words. A block, an ended chat, an OK and your own step hold it whatever the start says, so those keep their reason.
  const settable = status === 'ready' || (status === 'waiting' && ['date', 'after', 'parked'].includes(row.wait!.why))
  const start = status === 'ready' ? QUEUE : whenOf(t, Date.now()), behind = start.kind === 'queue' ? wait?.on : undefined
  const cues = rowCues(t, ops.todos[folder] ?? { todo: [] }, ops.chats).filter(c => (c.k === 'from' ? ops.live(c.to) : isOpen || !behind))
  const [snoozing, setSnoozing] = useState(false), [asking, setAsking] = useState<string>()
  const to = targets.find(c => c.sessionId === asking), nameOf = (c: ChatRow) => c.name ?? 'running chat'
  // A running row names its chat's own AI below; Start may have set other options.
  const how = status === 'running' ? '' : optsLine(t.opts)
  const title = titleOf(t), wt = wait && waitText(wait, day)
  const chat = status === 'running' ? ops.chats.find(c => c.sessionId === t.chat) : undefined
  const state = chat && ops.hub.progress.find(p => p.sessionId === chat.sessionId)?.state
  const ai = status === 'running' ? aiPath(t.chat, ops.chats, ops.archive) : undefined
  const ok = wait?.why === 'ok', mineToDo = yours(row), about = isOpen && !t.card ? undefined : aboutOf(t), raw = noteOf(t), now = Date.now()
  const elsewhere = t.card?.who === 'elsewhere' && status !== 'running', asks = rowAsks(row)
  // Every held item can still be started by hand, except a step only you can do.
  const failure = ops.todos[folder]?.plan?.failed?.[t.id]
  const startLabel = failure && status === 'ready' ? 'Try again' : ok ? 'Approve and run' : wait?.why === 'stopped' ? 'Start again' : wait && wait.why !== 'parked' ? 'Start anyway' : elsewhere ? 'Start anyway' : 'Start'
  const canStart = !mineToDo && (status === 'ready' || (status === 'waiting' && wait?.why !== 'you'))
  const parked = !mineToDo && settable && start.kind === 'parked' && !start.at

  const key = (e: KeyboardEvent<HTMLLIElement>) => {
    if ((e.target as HTMLElement).closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return
    const li = e.currentTarget
    const k = e.key.toLowerCase()
    // 1, 2 and H are for suggestions; an approval row in the same list only takes the arrows.
    const sug = status === 'inbox'
    if (sug && k === '1' && !busy) { e.preventDefault(); passOn(li); ops.accept(folder, t) }
    else if (sug && k === '2' && !busy) { e.preventDefault(); passOn(li); ops.decline(folder, t) }
    else if (sug && k === 'h') { e.preventDefault(); setSnoozing(s => !s) }
    else if (k === 'arrowdown' || k === 'arrowup') {
      const to = (k === 'arrowdown' ? li.nextElementSibling : li.previousElementSibling) as HTMLElement | null
      if (to?.hasAttribute('data-decide')) { e.preventDefault(); to.focus() }
    }
  }

  // Closing the snooze choice hands focus back to the Snooze button.
  const shutSnooze = (from: HTMLElement) => { const li = from.closest('li'); setSnoozing(false); requestAnimationFrame(() => li?.querySelector<HTMLElement>('[aria-label^="Snooze:"]')?.focus()) }

  const shutSend = (from: HTMLElement) => { const li = from.closest('li'); setAsking(undefined); requestAnimationFrame(() => li?.querySelector<HTMLElement>('.tdx-send button')?.focus()) }

  const lead = status === 'inbox' ? <span className="tdx-dot" aria-hidden />
    : <button type="button" className="hub-done tdx-check" aria-label={`Mark ${title} done`} onClick={e => { passOn(e.currentTarget); ops.finish(folder, t) }}><span><Check size={10} /></span></button>

  const meta = status === 'inbox' ? (t.why && t.why !== 'later' ? WHY[t.why] : undefined)
    : status === 'running' ? `${state === 'idle' ? 'Stopped' : 'Running'} in "${chat?.name ?? 'a chat'}"${ai ? ` · ${ai}` : ''}`
    : status === 'waiting' && !settable && !mineToDo ? (wait!.why === 'stopped' && unproven(t)) || wt?.detail : undefined

  if (editing) return <li className="tdx-row" data-status={status} data-item={t.id} data-proj={baseName(folder)}>
    <span className="tdx-dot" aria-hidden />
    <EditItem folder={folder} t={t} title={title} ops={ops} />
  </li>

  return <li className="tdx-row" data-status={status} data-wait={wait?.why} data-item={t.id} data-proj={baseName(folder)} data-next={next || undefined} data-open={isOpen || undefined}
    aria-busy={busy || undefined} tabIndex={keys ? 0 : undefined} data-decide={keys ? t.id : undefined} onKeyDown={keys ? key : undefined} {...drag?.li}>
    {drag?.grip}
    {lead}
    <div className="tdx-body">
      <div className="tdx-line">
        {project && <span className="tdx-proj">{baseName(folder)}</span>}
        {mineToDo ? <span className="tdx-tag" data-k="you">Only you</span> : elsewhere ? <span className="tdx-tag">Other computer</span>
          : wt && !settable && wait!.why !== 'stopped' && <span className="tdx-tag" data-k={wait!.why}>{wt.label}</span>}
        <button type="button" className="tdx-title" aria-expanded={isOpen} aria-controls={`${uid}-more`} title={t.text}
          onClick={() => ops.toggle(t.id)} onDoubleClick={() => ops.setEditing(t.id)}><span>{title}</span><Chevron /></button>
      </div>
      {failure && <p className="tdx-step" role="status">Could not start. {failure}</p>}
      {about && <p className="tdx-about">{about}</p>}
      {mineToDo && t.card?.step && <p className="tdx-step"><b>You:</b> {t.card.step}</p>}
      {note && (isOpen || !about) && <span className="tdx-why">{note}</span>}
      {(how || (settable && !mineToDo && (isOpen || start.kind === 'time' || start.kind === 'after' || (start.kind === 'parked' && !!start.at) || !!behind))) && <span className="tdx-how">
        {settable && !mineToDo && <WhenButton value={start} title={title} hideNext={next} others={canWaitFor(t.id, open).map(x => ({ id: x.id, title: titleOf(x) }))} onPick={w => ops.setWhen(folder, t, w)}
          label={behind ? `After ${titleOf(behind)}` : cap(whenWords(start, Date.now(), id => { const x = open.find(y => y.id === id); return x && titleOf(x) }))} />}
        {how && <span>{how}</span>}
      </span>}
      {cues.length > 0 && <Cues cues={cues} ops={ops} />}
      <Facts t={t} state={busy ? 'Starting...' : meta || undefined} asks={asks.filter(x => x.a === undefined).length} from={fromWords({ ...t, name: t.name ?? ops.chats.find(c => c.sessionId === t.from)?.name }, now)} />
      {wait?.noCheck && <span className="tdx-meta"><button type="button" className="hub-link" onClick={() => { ops.send({ type: 'hub-todo-only', path: folder, on: true }); ops.say('Items from your other computers run now. Take it back under Sync.') }}>Only I can push here</button></span>}
      {half && <span className="tdx-meta">Your edit is not saved. <button type="button" className="hub-link" aria-label={`Go on with your edit: ${title}`} onClick={() => ops.setEditing(t.id)}>Go on</button></span>}
      {isOpen && <div id={`${uid}-more`} className="tdx-more">
        {asks.length > 0 && <div><span className="tdx-meta">Answer before it starts, or leave it to the chat</span><Asks t={t} onPick={(q, a) => ops.answer(folder, t.id, q, a)} /></div>}
        {raw && <div>{t.card && <span className="tdx-meta">The note as it was written</span>}<p className="tdx-full">{raw}</p></div>}
        {t.opts?.doneWhen && <div><span className="tdx-meta">Checks before closing</span><Checks t={t} /></div>}
        <div className="tdx-tools">
          {status !== 'inbox' && <button type="button" className="hub-link" aria-label={`Edit ${title}`} onClick={() => ops.setEditing(t.id)}>Edit</button>}
          {onTop && <button type="button" className="hub-link" onClick={onTop}>Move to top</button>}
          {mineToDo && <button type="button" className="hub-link" onClick={() => ops.run(folder, [t.id])}>A chat can do this, start one</button>}
          {canStart && !busy && targets.length > 0 && (to
            ? <span className="tdx-send" role="group" aria-label={`Send to ${nameOf(to)}?`} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); shutSend(e.currentTarget) } }}>Send to {nameOf(to)}?
                <button type="button" className="hub-btn sm primary" autoFocus onClick={() => { setAsking(undefined); ops.run(folder, [t.id], { to: to.sessionId }) }}>Send</button>
                <button type="button" className="hub-btn sm" onClick={e => shutSend(e.currentTarget)}>Cancel</button>
              </span>
            : <span className="tdx-send">Or send to
                {targets.slice(0, 3).map(c => <button key={c.sessionId} type="button" className="hub-btn sm" onClick={() => setAsking(c.sessionId)}>{nameOf(c)}</button>)}
              </span>)}
        </div>
      </div>}
      {snoozing && <span className="tdx-snooze" role="group" aria-label="Snooze until" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); shutSnooze(e.currentTarget) } }}>
        <span className="tdx-meta">Snooze until</span>
        <button type="button" className="hub-btn sm" autoFocus onClick={() => { setSnoozing(false); ops.snooze(t, 'tomorrow') }}>Tomorrow</button>
        <button type="button" className="hub-btn sm" onClick={() => { setSnoozing(false); ops.snooze(t, 'week') }}>Next week</button>
        <button type="button" className="hub-link" onClick={e => shutSnooze(e.currentTarget)}>Cancel</button>
      </span>}
    </div>
    <div className="tdx-acts">
      {drag?.moves}
      {status === 'inbox' && <>
        <button type="button" className="hub-btn sm tdx-accept" disabled={busy} aria-label={`Accept: ${title}`} title="Add it to the queue" onClick={e => { passOn(e.currentTarget); ops.accept(folder, t) }}>Accept{keys && <kbd>1</kbd>}</button>
        <button type="button" className="hub-btn sm" disabled={busy} aria-label={`Decline: ${title}`} title="Drop it" onClick={e => { passOn(e.currentTarget); ops.decline(folder, t) }}>Decline{keys && <kbd>2</kbd>}</button>
        <button type="button" className="hub-btn sm" disabled={busy} aria-label={`Snooze: ${title}`} aria-expanded={snoozing} title="Hide it for a while" onClick={() => setSnoozing(s => !s)}>Snooze{keys && <kbd>H</kbd>}</button>
      </>}
      {chat && <StopChat sm sessionId={chat.sessionId} name={title} state={state} held send={ops.send} />}
      {chat && t.chat && <button type="button" className="hub-btn sm" aria-label={`Open chat: ${title}`} onClick={() => ops.jump(t.chat!)}>Open chat</button>}
      {parked && !busy && <button type="button" className="hub-btn sm" aria-label={`Queue: ${title}`} title="It starts by itself when its turn comes" onClick={() => ops.setWhen(folder, t, QUEUE)}>Queue</button>}
      {mineToDo && <button type="button" className="hub-btn sm" aria-label={`I did it: ${title}`} onClick={e => { passOn(e.currentTarget); ops.finish(folder, t) }}>I did it</button>}
      {canStart && !busy && <Start folder={folder} t={t} ctx={ops} label={startLabel} title={title} primary={ok}
        onStart={picks => (ok ? ops.approve(folder, t, picks) : ops.run(folder, [t.id], { picks }))} />}
    </div>
  </li>
}
