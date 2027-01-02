'use client'
// Smart start, Smart remove and Smart sort: one bar over every project. Start and remove show what they will do before they do it.
import { useContext, useEffect, useId, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { TodoItem } from '@/lib/hub-types'
import { autopilot } from '@/lib/todo'
import { checkable, checkedAt, checkState, goOf, goWords, OFFER, offerRows, offerWords, sortable, sortedIn, sortedMoves, sortedWords, startRows, type StartRow } from '@/lib/plan-smart'
import { beforeWords, laterWords, reviewAsks } from '@/lib/plan-asks'
import { canUndo } from '@/lib/plan-line'
import { baseName } from '@/lib/path'
import { titleOf } from '@/lib/todo-view'
import { deckCards } from '@/lib/plan-deck'
import { Asks } from './plan-asks'
import { AskDeck } from './plan-deck'
import { TabCtx } from './plan-page'
import { refocus, type Ops } from './todo-ops'
import './plan-bar.css'

const SHOW = 3, LATE_MS = 180_000
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const flip = (s: ReadonlySet<string>, id: string) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n }
const NONE: ReadonlySet<string> = new Set()

/** Where Smart sort was pressed last; kept while you look at another page. */
let pressed: string[] | undefined
type Asked = { was: Record<string, number>; late?: true }
/** What the three buttons know and do. */
export function useSmart(folders: string[], ops: Ops, autoStart: boolean, limited: boolean) {
  const { todos } = ops, now = Date.now()
  const [off, setOff] = useState(NONE), [queue, setQueue] = useState(true), [turned, setTurned] = useState(NONE)
  const [asked, setAsked] = useState<Asked>(), [took, setTook] = useState<{ had: string[]; folders: string[] }>()
  const rows = startRows(todos, folders, ops.live, now, limited, ops.hidden), go = goOf(rows, off, queue), adds = rows.next.filter(r => !r.queued)
  const offers = offerRows(todos, folders, ops.hidden), picked = offers.filter(o => !!o.sure !== turned.has(o.id))
  const state = asked && checkState(todos, asked.was), checking = !!state?.left && !asked?.late
  useEffect(() => { if (!checking) return; const t = setTimeout(() => setAsked(a => a && { ...a, late: true }), LATE_MS); return () => clearTimeout(t) }, [checking])
  const entries = (fs: string[]) => fs.flatMap(folder => (todos[folder]?.keep?.entries ?? []).flatMap(e => (e.k === 'off' ? [{ folder, e, key: `${e.id} ${e.at}` }] : [])))
  const gone = took && entries(took.folders).filter(x => !took.had.includes(x.key))
  const sorted = sortedWords(todos, sortedIn(todos, folders, pressed), now), sorts = sortable(todos, folders, ops.live)
  return {
    moves: sorted?.back.length ? sortedMoves(todos, sorted.back) : [],
    sortedAt: Math.max(0, ...(sorted?.back ?? []).map(b => todos[b.folder].sort!.at)),
    rows, adds, asks: reviewAsks(rows, todos, off), answer: ops.answer, waits: rows.next.length - adds.length, off, queue, go, offers, picked, checking, late: asked?.late ? state?.left ?? 0 : 0, notes: state?.notes ?? [], asked: !!asked, sorted, sorts, gone,
    /** Projects whose queue waits for a press. */
    manual: [...new Set(adds.map(r => r.folder))].filter(f => !autopilot(todos[f], autoStart, ops.live).on),
    toggle: (id: string) => setOff(s => flip(s, id)), setQueue, turn: (id: string) => setTurned(s => flip(s, id)),
    start: () => { ops.start(go); setOff(NONE) },
    check: () => { const fs = checkable(todos, folders); setAsked({ was: checkedAt(todos, fs) }); setTurned(NONE); setTook(undefined); ops.check(fs) },
    clean: () => { const fs = [...new Set(picked.map(o => o.folder))]; setTook({ had: entries(fs).map(x => x.key), folders: fs }); setTurned(NONE); ops.clean(picked.map(o => ({ folder: o.folder, id: o.t.id }))) },
    putBack: () => { for (const { folder, e } of gone ?? []) if (canUndo(e, todos[folder])) ops.unorganize(folder, e.id); setTook(undefined) },
    sort: () => { pressed = sorts; setTook(undefined); ops.sort(sorts) },
    unsort: () => { for (const b of sorted?.back ?? []) ops.unsort(b.folder, b.ids) },
  }
}
export type Smart = ReturnType<typeof useSmart>

/** A row of a review list. tick: undefined for one that is only shown. */
function Line({ t, folder, many, why, proof, tick, children }: { t: TodoItem; folder: string; many: boolean; why: ReactNode; proof?: string; tick?: { on: boolean; set: () => void }; children?: ReactNode }) {
  const body = <><span className="psb-t"><b>{titleOf(t)}</b><span>{why}</span>{proof && <span className="psb-proof">{proof}</span>}</span>{many && <span className="tdx-proj">{baseName(folder)}</span>}</>
  return <li>{tick ? <label className="psb-row"><input type="checkbox" checked={tick.on} onChange={tick.set} />{body}</label> : <div className="psb-row">{body}</div>}{children}</li>
}

function Few({ rows, children }: { rows: StartRow[]; children: (r: StartRow) => ReactNode }) {
  const [all, setAll] = useState(false)
  return <>
    <ul role="list">{(all ? rows : rows.slice(0, SHOW)).map(children)}</ul>
    {!all && rows.length > SHOW && <button type="button" className="hub-link psb-all" onClick={() => setAll(true)}>Show {rows.length - SHOW} more</button>}
  </>
}

export function StartReview({ s, many, id, done }: { s: Smart; many: boolean; id: string; done: () => void }) {
  const { now, out } = s.rows, { adds, waits, asks } = s
  const start = () => { s.start(); done() }
  return <div id={id} className="psb-panel" role="group" aria-label="Smart start">
    {asks.now.size > 0 ? <AskDeck cards={deckCards(now, asks.now)} says={beforeWords(asks.open, asks.starts)} starts={asks.starts} onAnswer={(c, a) => s.answer(c.folder, c.id, c.q, a)} go={{ words: goWords(s.go), off: !s.go.length, press: start }} cancel={done} /> : <div className="psb-acts">
      <button type="button" className="hub-btn sm primary" disabled={!s.go.length} onClick={start}>{goWords(s.go)}</button>
      <button type="button" className="hub-btn sm" onClick={done}>Cancel</button>
    </div>}
    {now.length > 0 ? <section><h4>Starts now, each in its own chat</h4><ul role="list">{now.map(r => <Line key={r.t.id} {...r} many={many} tick={{ on: !s.off.has(r.t.id), set: () => s.toggle(r.t.id) }} />)}</ul></section>
      : <p>{adds.length ? 'Nothing can start this moment. These can wait in the queue.' : waits ? 'Nothing new can start this moment.' : 'Nothing on the list can start now.'}</p>}
    {adds.length > 0 && <section>
      <label className="psb-row psb-head"><input type="checkbox" checked={s.queue} onChange={() => s.setQueue(!s.queue)} /><b>Queue {adds.length === 1 ? 'one more' : `${adds.length} more`}, to start one after another</b></label>
      <Few rows={adds}>{r => <Line key={r.t.id} {...r} many={many} />}</Few>
      {s.manual.length > 0 && <p>Auto-run is off in {s.manual.map(baseName).join(', ')}, so what is queued there waits for you to press Start.</p>}
    </section>}
    {asks.next.length > 0 && <details><summary>{laterWords(asks.later)}</summary><ul role="list">{asks.next.map(r => <Line key={r.t.id} {...r} many={many}><Asks t={r.t} onPick={(q, a) => s.answer(r.folder, r.t.id, q, a)} /></Line>)}</ul></details>}
    {waits > 0 && <p>{waits === 1 ? 'One is' : `${waits} are`} in the queue already.</p>}
    {out.length > 0 && <details open={!now.length && !s.rows.next.length}><summary>{count(out.length, 'item')} {out.length === 1 ? 'stays' : 'stay'} where {out.length === 1 ? 'it is' : 'they are'}</summary><ul role="list">{out.map(r => <Line key={r.t.id} {...r} many={many} />)}</ul></details>}
  </div>
}

export function CleanReview({ s, many, id, done }: { s: Smart; many: boolean; id: string; done: () => void }) {
  const n = s.offers.length
  const says = s.checking ? 'Reading the lists, the last commits and the change notes...' : n ? offerWords(s.offers) : s.late ? '' : 'Nothing to take off. Everything on the list still has work in it.'
  return <div id={id} className="psb-panel" role="group" aria-label="Smart remove">
    <p role="status" className={s.checking ? 'hub-checking' : undefined}>{s.checking && <i aria-hidden />}{says}</p>
    {s.late > 0 && <p className="psb-bad">{count(s.late, 'project')} did not answer. Try again in a moment.</p>}
    {s.notes.map(x => <p key={x} className="psb-bad">{x}</p>)}
    <div className="psb-acts">
      {n > 0 && <button type="button" className="hub-btn sm primary" disabled={!s.picked.length} onClick={() => { s.clean(); done() }}>{s.picked.length ? `Take off ${s.picked.length}` : 'Nothing picked'}</button>}
      {!s.checking && <button type="button" className="hub-btn sm" onClick={s.check}>Check again</button>}
      <button type="button" className="hub-btn sm" onClick={done}>{n ? 'Cancel' : 'Close'}</button>
    </div>
    {n > 0 && <ul role="list">{s.offers.map(o => <Line key={o.id} t={o.t} folder={o.folder} many={many} why={<><i>{OFFER[o.k]}.</i> {o.why}</>} proof={o.proof} tick={{ on: s.picked.includes(o), set: () => s.turn(o.id) }} />)}</ul>}
  </div>
}

/** What a start would do, and what the last press did. */
function SmartSays({ s }: { s: Smart }) {
  const a = s.rows.now.length, b = s.adds.length
  const can = [a && `${a} can start now`, b && `${b} can go in the queue`, s.waits && `${s.waits} queued`].filter(Boolean).slice(0, 2).join(', ') || 'Nothing can start now'
  return <p className="psb-says" role="status">
    <span>{can}</span>
    {s.sorted && <span aria-busy={s.sorted.busy}>{s.sorted.text}{s.sorted.back.length > 0 && <button type="button" className="hub-link" aria-label="Undo the new order" onClick={s.unsort}>Undo</button>}</span>}
    {s.gone && <span>{s.gone.length ? `${count(s.gone.length, 'item')} taken off` : 'Taking them off...'}{s.gone.length > 0 && <button type="button" className="hub-link" aria-label="Put back what was taken off" onClick={s.putBack}>Undo</button>}</span>}
  </p>
}

function SortMoves({ moves, many }: { moves: Smart['moves']; many: boolean }) {
  const [view, setView] = useState<'few' | 'all' | 'hidden'>('few')
  if (view === 'hidden') return null
  return <div className="psb-panel">
    <ul role="list" aria-label="Smart sort changes">
      {(view === 'all' ? moves : moves.slice(0, SHOW)).map(({ folder, t, from, to, why }) =>
        <li key={folder + t.id} className="psb-row"><span className="psb-t"><span>{many && baseName(folder) + ' · '}<b>{titleOf(t)}</b> · {from} to {to} · {why || (to > from ? 'Other items moved ahead' : 'Other items moved back')}</span></span></li>)}
    </ul>
    <div className="psb-acts">
      {view === 'few' && moves.length > SHOW && <button type="button" className="hub-link" onClick={() => setView('all')}>Show all</button>}
      <button type="button" className="hub-link" onClick={() => setView('hidden')}>Dismiss</button>
    </div>
  </div>
}

export function SmartBar({ s, many }: { s: Smart; many: boolean }) {
  const [open, setOpen] = useState<'start' | 'clean' | null>(null), uid = useId(), tab = useContext(TabCtx)
  useEffect(() => setOpen(null), [tab])
  const shut = () => { const k = open; setOpen(null); refocus(`[data-smart="${k}"]`) }
  const press = (k: 'start' | 'clean') => { setOpen(o => (o === k ? null : k)); if (k === 'clean' && open !== 'clean' && !s.checking) s.check() }
  const esc = (e: KeyboardEvent) => { if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut() } }
  const has = { start: s.rows.now.length, clean: s.offers.length }
  return <section className="psb" aria-label="Smart actions" onKeyDown={esc}>
    <div className="psb-btns">
      <button type="button" className="hub-btn primary" data-smart="start" aria-expanded={open === 'start'} aria-controls={`${uid}-start`} title="Shows what can start now and what comes after it" onClick={() => press('start')}>Smart start{has.start > 0 && <span className="psb-n">{has.start}</span>}</button>
      <button type="button" className="hub-btn" data-smart="clean" aria-expanded={open === 'clean'} aria-controls={`${uid}-clean`} title="Finds what is done, doubled or out of date, and takes off what you tick" onClick={() => press('clean')}>Smart remove{has.clean > 0 && <span className="psb-n">{has.clean}</span>}</button>
      <button type="button" className="hub-btn" aria-disabled={!s.sorts.length || !!s.sorted?.busy} aria-busy={s.sorted?.busy} title={s.sorts.length ? 'Puts each project in the best order. One Undo takes it back' : 'Needs two items in one project'} onClick={() => { if (s.sorts.length && !s.sorted?.busy) s.sort() }}>{s.sorted?.busy ? 'Sorting...' : 'Smart sort'}</button>
      <SmartSays s={s} />
    </div>
    {s.moves.length > 0 && <SortMoves key={s.sortedAt} moves={s.moves} many={many} />}
    {open === 'start' && <StartReview s={s} many={many} id={`${uid}-start`} done={shut} />}
    {open === 'clean' && <CleanReview s={s} many={many} id={`${uid}-clean`} done={shut} />}
  </section>
}
