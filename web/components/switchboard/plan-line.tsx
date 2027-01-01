'use client'
// One project's Plan as a line in time: Now, Next up in the order they start, Later at their times, Stopped, and a tray for what is not queued.
// After a train line's stops, Things (Today above Someday) and Linear's queue.
import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import type { TodoItem, TodoList } from '@/lib/hub-types'
import { runTargets, type Pilot } from '@/lib/todo'
import { rowsOf, type Row } from '@/lib/todo-layout'
import { titleOf } from '@/lib/todo-view'
import { whenOf } from '@/lib/plan-when'
import { asShown, dropAt, dropWords, keptLine, keptNote, lineOf, moveIds, nth, sortLine, stepIds, together, type Drop, type Stop, type Zone } from '@/lib/plan-line'
import { baseName } from '@/lib/path'
import { organizes } from '../../../extension/src/hub/organize'
import { KeptFold } from './plan-kept'
import { Seg } from './page-kit'
import { ItemRow } from './todo-rows'
import { refocus, type Ops } from './todo-ops'
import './plan-line.css'

const HEAD: Record<Zone, string> = { now: 'Now', next: 'Next up', later: 'Later', held: 'Stopped', tray: 'Not queued' }
// The Plan page's numbers jump to these.
const SEC: Record<Zone, string> = { now: 'running', next: 'queue', later: 'waiting', held: 'stopped', tray: 'waiting' }
const MAX: Array<['1' | '2' | '3' | '4', string]> = [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']]
const NO_DRAG = '.tdx-acts, .tdx-more, .tdx-check, .tdx-cues, .tdx-edit, .pwn, input, textarea, select'
/** How far right a row is pulled before it goes under the one above. */
const PULL = 40

type Cell = { r: Row; kind: 'pre' | 'stop' | 'then'; depth: number; n?: number; more?: boolean }
const cells = (stops: Stop[], depth = 0): Cell[] => stops.flatMap((s, i): Cell[] => [
  ...s.pre.map((r): Cell => ({ r, kind: 'pre', depth })),
  { r: s.r, kind: depth ? 'then' : 'stop', depth, n: i + 1, more: !!depth && i < stops.length - 1 },
  ...cells(s.then, depth + 1),
])
const scroller = (el: HTMLElement | null): Element => {
  for (let e = el; e; e = e.parentElement) if (e.scrollHeight > e.clientHeight && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e
  return document.scrollingElement!
}
const Up = ({ down }: { down?: boolean }) => <svg aria-hidden width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={down ? { transform: 'rotate(180deg)' } : undefined}><path d="M3 7.5 6 4.5l3 3" /></svg>

export function PlanLine({ folder, list: saved, pilot, ops }: { folder: string; list: TodoList; pilot: Pilot; ops: Ops }) {
  const now = Date.now(), ahead = ops.ahead[folder]?.todo, todo = asShown(ahead ?? saved.todo, now).todo
  const list = { ...saved, todo, ...(ahead ? { plan: undefined } : {}) }
  const line = lineOf(list, rowsOf(list, ops.live, now, () => false).open.filter(r => !ops.hidden.has(r.t.id)), now)
  const max = Math.min(4, Math.max(1, list.pilot?.max ?? 1)), joined = together(line, max), name = baseName(folder), uid = useId(), smart = organizes(list.pilot), sorted = sortLine(list.sort, ahead ?? saved.todo, now), busy = !!(list.keep?.busy || list.sort?.busy), kept = keptLine(list.keep, now), targets = runTargets(ops.chats, folder)

  const root = useRef<HTMLDivElement>(null), ghost = useRef<HTMLDivElement>(null)
  const press = useRef<{ id: string; x: number; y: number; px: number; py: number } | null>(null)
  const [drag, setDrag] = useState<{ id: string; d?: Drop; mark?: number } | null>(null), [sets, setSets] = useState(false)

  const place = () => {
    const p = press.current, el = root.current
    if (!p || !el) return
    const box = el.getBoundingClientRect(), band = (k: string) => el.querySelector(`[data-band="${k}"]`)?.getBoundingClientRect()
    const spots = [...el.querySelectorAll<HTMLElement>('li[data-item]')].map(li => { const r = li.getBoundingClientRect(); return { id: li.dataset.item!, top: r.top, bottom: r.bottom } })
    const next = band('next'), d = dropAt(line, todo, p.id, spots, { next, tray: band('tray') }, p.py, p.px - p.x >= PULL)
    const spot = (id?: string) => spots.find(s => s.id === id)
    let y: number | undefined
    if (d?.k === 'after') y = spot(d.id)!.bottom
    if (d?.k === 'order') {
      const rest = line.next.filter(s => s.r.t.id !== p.id), to = rest[d.at], end = rest.at(-1)
      y = to ? spot((to.pre[0] ?? to.r).t.id)?.top : end ? spot(cells([end]).at(-1)!.r.t.id)?.bottom : next!.bottom - 8
    }
    if (ghost.current) ghost.current.style.transform = `translate(${Math.min(p.px - box.left + 14, box.width - ghost.current.offsetWidth)}px, ${p.py - box.top + 14}px)`
    const mark = y === undefined ? undefined : Math.round(y - box.top)
    setDrag(o => (o && o.id === p.id && o.mark === mark && JSON.stringify(o.d) === JSON.stringify(d) ? o : { id: p.id, d, mark }))
  }
  const live = useRef(place); live.current = place
  const stop = () => { press.current = null; setDrag(null) }
  const down = (e: PointerEvent) => {
    const el = e.target as HTMLElement, li = el.closest<HTMLElement>('li[data-mv]')
    // Touch uses Move up, Move down and When; a finger here scrolls.
    if (li && e.pointerType === 'mouse' && !e.button && !el.closest(NO_DRAG)) press.current = { id: li.dataset.item!, x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY }
  }
  const move = (e: PointerEvent) => {
    const p = press.current
    if (!p) return
    if (!e.buttons) return stop()
    p.px = e.clientX; p.py = e.clientY
    if (!drag) {
      if (Math.hypot(p.px - p.x, p.py - p.y) < 5) return
      // Captured here, the click that ends the drag misses the title under it.
      root.current?.setPointerCapture(e.pointerId)
    }
    place()
  }
  const land = (t: TodoItem, d: Drop) => {
    if (d.k === 'after') ops.setWhen(folder, t, { kind: 'after', id: d.id })
    else if (d.k === 'park') ops.setWhen(folder, t, { kind: 'parked' })
    else if (d.k === 'order') { ops.order(folder, moveIds(line, todo, t.id, d.at), whenOf(t, now).kind === 'queue' ? [] : [t.id]); ops.say(`${dropWords(line, todo, t.id, d, now)}.`) }
    else ops.say(`${dropWords(line, todo, t.id, d, now)}.`)
  }
  const drop = () => {
    const d = drag?.d, t = todo.find(x => x.id === drag?.id)
    stop()
    if (d && t) land(t, d)
  }
  const step = (id: string, dir: -1 | 1) => {
    const ids = stepIds(line, todo, id, dir)
    if (!ids) return
    ops.order(folder, ids)
    ops.say(`Number ${line.next.findIndex(s => s.r.t.id === id) + dir + 1} in the queue.`)
  }

  const dragging = !!drag
  useEffect(() => {
    if (!dragging) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop() } }
    document.addEventListener('keydown', esc, true)
    const box = scroller(root.current)
    let raf = 0
    const tick = () => {
      const y = press.current?.py ?? innerHeight / 2, by = y < 90 ? -10 : y > innerHeight - 90 ? 10 : 0, was = box.scrollTop
      if (by) { box.scrollTop += by; if (box.scrollTop !== was) live.current() }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    live.current()
    return () => { document.removeEventListener('keydown', esc, true); cancelAnimationFrame(raf) }
  }, [dragging])

  // A row that moved slides from where it was.
  const order = Object.values(line).map(z => cells(z).map(c => `${c.r.t.id}${c.depth}`).join()).join('|'), tops = useRef(new Map<string, number>()), last = useRef(order)
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const base = el.getBoundingClientRect().top, was = tops.current, slide = last.current !== order && !matchMedia('(prefers-reduced-motion: reduce)').matches
    tops.current = new Map([...el.querySelectorAll<HTMLElement>('li[data-item]')].map(li => {
      const id = li.dataset.item!, y = li.getBoundingClientRect().top - base, dy = (was.get(id) ?? y) - y
      if (slide && dy) li.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 170, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' })
      return [id, y]
    }))
    last.current = order
  })

  const row = (zone: Zone, c: Cell, join?: string) => {
    const { r, kind, depth } = c, t = r.t, title = titleOf(t).trim().replace(/[\s.]+$/, '')
    const queued = zone === 'next' && kind === 'stop', why = r.wait?.why
    // A stopped or blocked one stays held wherever it is dropped, and one behind its prerequisite moves with that.
    const mv = kind !== 'pre' && !t.chat && !t.stopped && (r.status === 'ready' || ((why === 'date' || why === 'after' || why === 'parked') && whenOf(t, now).kind !== 'queue'))
    const on = r.wait?.on && titleOf(r.wait.on)
    const says = kind === 'pre' ? 'Runs first, in the same chat.' : kind === 'then' ? `Starts after ${on ?? 'the one above'} is done.` : queued ? `${nth(c.n!)} to start.` : ''
    const steps = (dir: -1 | 1) => <button type="button" className="hub-btn sm" data-dir={dir} disabled={!stepIds(line, todo, t.id, dir)} aria-label={`Move ${dir < 0 ? 'up' : 'down'}: ${title}`} title={`Move ${dir < 0 ? 'up' : 'down'}`}
      onClick={() => {
        step(t.id, dir)
        const q = `[data-moves="${t.id}"] `
        requestAnimationFrame(() => (document.querySelector<HTMLElement>(`${q}[data-dir="${dir}"]:not(:disabled)`) ?? document.querySelector<HTMLElement>(`${q}button:not(:disabled)`))?.focus())
      }}><Up down={dir > 0} /></button>
    return <ItemRow key={t.id} folder={folder} row={r} ops={ops} next={queued && c.n === 1} note={keptNote(list, t.id) ?? (zone === 'next' ? list.sort?.why[t.id] : undefined)} targets={targets} onTop={queued && c.n! > 1 ? () => { land(t, { k: 'order', at: 0 }); refocus(`[data-item="${t.id}"] .tdx-title`) } : undefined}
      drag={{
        grip: <>
          <span className="pln-node" aria-hidden>{queued && c.n}</span>
          {says && <span className="pln-sr">{says}</span>}
          {mv && <button type="button" className="tdx-grip pln-grip" data-grip={t.id} title="Drag to move" tabIndex={queued ? undefined : -1} aria-hidden={!queued || undefined} aria-label={`Move ${title}. Arrow keys move it up or down.`}
            onKeyDown={e => { const dir = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0; if (dir && queued) { e.preventDefault(); step(t.id, dir); refocus(`[data-grip="${t.id}"]`) } }}>
            <svg aria-hidden width="10" height="14" viewBox="0 0 10 14" fill="currentColor">{[2, 7, 12].flatMap(y => [2, 8].map(x => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.3" />))}</svg>
          </button>}
        </>,
        moves: queued && line.next.length > 1 && <span className="tdx-moves" data-moves={t.id}>{steps(-1)}{steps(1)}</span>,
        li: { 'data-kind': kind, 'data-mv': mv || undefined, 'data-drag': drag?.id === t.id || undefined, 'data-more': c.more || undefined, 'data-join': join, 'data-to': (drag?.d?.k === 'after' && drag.d.id === t.id) || undefined, style: { '--pln-d': depth } } as never,
      }} />
  }
  const rows = (zone: Zone) => {
    const all = cells(line[zone]), end = zone === 'next' && joined ? all.findIndex(c => c.kind === 'stop' && c.n === joined) : zone === 'now' && line.now.length > 1 ? all.length - 1 : -1
    return all.length > 0 && <ul role="list" className="tdx-list pln-list" aria-label={`${name}: ${HEAD[zone]}`}>{all.map((c, i) => row(zone, c, i > end ? undefined : i === 0 ? 'first' : i === end ? 'last' : 'mid'))}</ul>
  }
  const sec = (zone: Zone, hint?: ReactNode, act?: ReactNode) => <div className="pln-sec" data-zone={zone} data-sec={SEC[zone]} data-band={zone === 'next' || zone === 'tray' ? zone : undefined} data-empty={!line[zone].length || undefined}>
    <h4>{zone === 'held' && line.held.some(s => s.r.wait?.why !== 'stopped') ? 'Held up' : HEAD[zone]}{hint && <span>{hint}</span>}{act}</h4>
    {rows(zone)}
  </div>

  const back = sorted?.back
  const tray = line.tray.map(s => s.r.t.id), tally = [[line.now.length, 'running'], [line.next.length, 'queued'], [line.later.length, 'later'], [line.held.length, 'stopped'], [tray.length, 'not queued']].filter(([n]) => n).map(([n, w]) => `${n} ${w}`).join(', ')
  const orderUndo = back && <button type="button" className="hub-btn sm" aria-label="Undo the new order" onClick={() => ops.unsort(folder, back)}>Undo</button>

  return <div ref={root} className="pln" role="group" aria-label={`${name}: plan`} data-proj={name} data-sec="queue" data-off={!pilot.on || pilot.paused || undefined} data-dragging={dragging || undefined}
    onPointerDown={down} onPointerMove={move} onPointerUp={drop} onPointerCancel={stop}>
    <div className="pln-head">
      <span className="tdx-pname">{name}<span className="pln-tally">{tally}</span>{pilot.paused && <span className="tdx-tag" data-k="paused">Paused</span>}</span>
      {pilot.paused && <button type="button" className="hub-btn sm" onClick={() => ops.setPilot(folder, { paused: false })}>Resume</button>}
      <button type="button" className="hub-btn sm pln-set" aria-expanded={sets} aria-controls={`${uid}-sets`} onClick={() => setSets(!sets)}>{!pilot.on ? 'Starts when you press Start' : max > 1 ? `Starts by itself, ${max} at once` : 'Starts by itself'}<Up down={!sets} /></button>
      {sets && <div className="pln-sets" id={`${uid}-sets`} role="group" aria-label={`How ${name} runs`}>
      <span className="pln-max"><span>Run at once</span><Seg label="How many run at once" value={String(max) as '1'} options={MAX} onChange={n => ops.setMax(folder, +n)} /></span>
      <span className="tdx-pilot">
        <button type="button" role="switch" className="hub-switch" aria-checked={pilot.on} title="Starts the items here by itself, top to bottom" onClick={() => ops.setPilot(folder, { on: !pilot.on })}><span aria-hidden />Auto-run</button>
        {pilot.on && <button type="button" className="hub-btn sm" aria-pressed={pilot.paused} onClick={() => ops.setPilot(folder, { paused: !pilot.paused })}>{pilot.paused ? 'Resume' : 'Pause'}</button>}
      </span>
      <span className="tdx-pilot">
        <button type="button" role="switch" className="hub-switch pln-smart" aria-checked={smart} aria-describedby={`${uid}-s`} onClick={() => { ops.setPilot(folder, { smart: !smart }); if (!smart) ops.organize(folder) }}><span aria-hidden />Auto organize</button>
        <button type="button" className="hub-btn sm" aria-disabled={busy} aria-busy={busy} onClick={() => busy || ops.organize(folder)}>{busy ? 'Organizing...' : 'Organize now'}</button>
      </span>
      <p className="pln-hint" id={`${uid}-s`}>Auto organize lets Claude sort the queue, take off what is done, add what is missing and give each item a clear title.</p>
      </div>}
    </div>
    <KeptFold folder={folder} list={list} ops={ops} order={kept ? orderUndo : undefined} />
    <div className="pln-track">
      {line.now.length > 0 && sec('now')}
      {sec('next', !line.next.length ? <>Nothing queued<span className="pln-fine">. Drag a row here, or press Queue on one</span></> : !pilot.on ? 'Auto-run is off, so press Start on one' : pilot.hold?.text ?? (joined ? `The first ${joined} start together` : undefined))}
      {line.later.length > 0 && sec('later')}
    </div>
    {line.held.length > 0 && sec('held')}
    {(tray.length > 0 || dragging) && <div className="pln-tray" data-over={drag?.d?.k === 'park' || undefined}>{sec('tray', tray.length ? 'These wait until you queue or start them' : 'Drop it here to keep it out of the queue',
      tray.length > 1 && <button type="button" className="hub-btn sm" onClick={() => ops.start([{ folder, now: [], next: [...line.next.map(s => s.r.t.id), ...tray] }])}>Queue all {tray.length}</button>)}</div>}
    {drag && <>
      {drag.mark !== undefined && <div className="pln-mark" data-set={drag.d?.k === 'after' || undefined} style={{ top: drag.mark }} aria-hidden />}
      <div ref={ghost} className="pln-ghost" aria-hidden><b>{titleOf(todo.find(t => t.id === drag.id) ?? { text: '' })}</b><span data-no={!drag.d || undefined}>{dropWords(line, todo, drag.id, drag.d, now)}</span></div>
    </>}
  </div>
}
