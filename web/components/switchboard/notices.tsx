'use client'
import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import type { HubState, News } from '@/lib/hub-types'
import { canUndoDid, clearedNotices, didAdd, didRead, filterNotices, groupNotices, inPlace, laterNotices, listCount, needCount, TOPICS, unreadCount, when, type Did, type Group, type Notice, type Topic } from '@/lib/notices'
import { saysItself } from '@/lib/said'
import { readStore, writeStore } from '@/lib/store'
import type { HubCommand } from '@/lib/vscode-bridge'
import { LaterPick, LaterRows } from './later'
import { NoticeOpen, opensHere, useAnswers, type OpenProps } from './notice-open'
import { Seg } from './page-kit'
import './notices.css'

const DID_KEY = 'switchboard.did'

export type NoticesProps = {
  hub: HubState; send: (c: HubCommand) => void; rows: Notice[]
  /** Ship is not in Simple view, so a merge row there only marks itself read. */
  coder: boolean
  /** Does the row's next step. */
  onNext: (n: Notice) => void
  did: Did[]; onSee: (d: Did) => void; seeWord: (d: Did) => string | undefined
  /** What he cleared, or why it did not load. */
  cleared: () => Promise<News[] | string>
}

/** What your presses did, across reloads. */
export function useDidList(did: Did | null): Did[] {
  const [all, setAll] = useState<Did[]>([])
  useEffect(() => setAll(didRead(readStore(DID_KEY))), [])
  useEffect(() => {
    if (!did) return
    setAll(a => {
      const kept = readStore(DID_KEY), next = didAdd(kept === null ? a : didRead(kept), did)
      writeStore(DID_KEY, JSON.stringify(next))
      return next
    })
  }, [did])
  return all
}

const PATH: Record<Topic | 'bell' | 'close', string> = {
  bell: 'M8 2a4 4 0 0 0-4 4c0 4-1.5 5-1.5 5h11S12 10 12 6a4 4 0 0 0-4-4ZM6.6 13.5a1.6 1.6 0 0 0 2.8 0',
  close: 'M3.5 3.5l9 9M12.5 3.5l-9 9',
  ask: 'M5.6 6a2.4 2.4 0 0 1 4.7.7c0 1.6-2.3 2-2.3 3.6M8 13h.01',
  done: 'M3 8.5l3.2 3.2L13 5',
  stuck: 'M8 3v6.5M8 12.8h.01',
  signin: 'M10.5 8.5a3 3 0 1 0-2.6-1.5L3 12v1.5h2V12h1.5v-1.5L8.4 8.6c.6.2 1.3.1 2.1-.1Z',
  report: 'M4 2h5.5L12.5 5v9H4zM6.5 8h3.5M6.5 10.8h3.5',
}
const Ic = ({ d, size = 16 }: { d: keyof typeof PATH; size?: number }) => <svg aria-hidden width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={PATH[d]} /></svg>
export const Mark = ({ n }: { n: Notice }) => <i className="nt-mark" data-topic={n.topic} data-need={n.group === 'needs' || undefined} aria-hidden><Ic d={n.topic} size={14} /></i>

export function NoticeBell({ rows, open, onOpen, ref }: { rows: Notice[]; open: boolean; onOpen: () => void; ref?: Ref<HTMLButtonElement> }) {
  const needs = needCount(rows), fresh = unreadCount(rows)
  const name = ['Notifications', needs && `${needs} ${needs === 1 ? 'needs' : 'need'} you`, fresh && `${fresh} new`].filter(Boolean).join(', ')
  return (
    <button ref={ref} type="button" className="hub-btn nt-bell" aria-label={name} title={name} aria-haspopup="dialog" aria-expanded={open} onClick={onOpen}>
      <span className="nt-bell-ic"><Ic d="bell" />{fresh > 0 && <i aria-hidden />}</span>
      {needs > 0 && <b aria-hidden>{needs > 99 ? '99+' : needs}</b>}
    </button>
  )
}

type Filter = { project?: string; topic?: Topic }
function Filters({ rows, value, onChange }: { rows: Notice[]; value: Filter; onChange: (f: Filter) => void }) {
  const projects = [...new Set(rows.flatMap(r => r.project ? [r.project] : []))].sort((a, b) => a.localeCompare(b))
  const kinds = TOPICS.filter(([t]) => value.topic === t || rows.some(r => r.topic === t))
  return <>
    {projects.length > 1 && <select className="nt-pick" aria-label="Project" value={value.project ?? ''} data-on={!!value.project || undefined} onChange={e => onChange({ ...value, project: e.target.value || undefined })}>
      <option value="">All projects</option>{projects.map(p => <option key={p}>{p}</option>)}
    </select>}
    {kinds.length > 1 && <select className="nt-pick" aria-label="Kind" value={value.topic ?? ''} data-on={!!value.topic || undefined} onChange={e => onChange({ ...value, topic: (e.target.value || undefined) as Topic | undefined })}>
      <option value="">Every kind</option>{kinds.map(([t, word]) => <option key={t} value={t}>{word}</option>)}
    </select>}
  </>
}

/** The group's own button: New is marked read, Earlier is cleared. */
function groupAct(group: Group, rows: Notice[], send: (c: HubCommand) => void): { word: string; label: string; run: () => void } | undefined {
  const of = (r: Notice[]) => ({ ids: r.map(x => x.id), upTo: Math.max(...r.map(x => x.at ?? 0)) })
  const fresh = rows.filter(r => !r.read), read = rows.filter(r => r.read)
  if (group === 'new' && fresh.length) return { word: 'Mark all read', label: `Mark all read, ${fresh.length} new`, run: () => send({ type: 'hub-news-read', ...of(fresh) }) }
  if (group === 'earlier' && read.length) return { word: 'Clear all', label: `Clear all ${read.length} read`, run: () => send({ type: 'hub-news-clear', ...of(read) }) }
}
export const markRead = (n: Notice, upTo = n.at ?? 0): HubCommand => saysItself({ type: 'hub-news-read', ids: [n.id], upTo })
const clearOne = (n: Notice): HubCommand => ({ type: 'hub-news-clear', ids: [n.id], upTo: n.at ?? 0 })
export const nextWord = (n: Notice, coder: boolean) => n.next === 'Open Ship' && !coder ? undefined : n.next

function Empty({ filtered, onAll }: { filtered: boolean; onAll: () => void }) {
  return <div className="nt-empty">
    <h3>{filtered ? 'Nothing here' : 'You are all caught up'}</h3>
    <p>{filtered ? 'No notification fits this filter.' : 'Questions, finished work, reports and sign-ins show up here.'}</p>
    {filtered && <button type="button" className="hub-btn" onClick={onAll}>Show all</button>}
  </div>
}

function ClearedRows({ hub, send, cleared, now, onPut }: Pick<NoticesProps, 'hub' | 'send' | 'cleared'> & { now: number; /** The row goes, so the focus moves first. */ onPut: () => void }) {
  const [got, setGot] = useState<News[] | string>(), ask = useRef(cleared)
  ask.current = cleared
  // Asked again when a row is cleared or put back, here or in another window.
  useEffect(() => { let on = true; void ask.current().then(r => { if (on) setGot(r) }); return () => { on = false } }, [hub.news])
  if (got === undefined) return <p className="nt-wait" role="status">Loading</p>
  if (typeof got === 'string') return <div className="nt-empty"><h3>Could not load these</h3><p>{got}</p></div>
  if (!got.length) return <div className="nt-empty"><h3>Nothing cleared</h3><p>What you clear stays here for 14 days.</p></div>
  return <ul role="list" className="nt-did">{clearedNotices(got, hub).map(n => <li key={n.id}>
    <span><b>{n.title}</b><q>{n.text}</q><small>{[n.project !== n.title && n.project, when(n.at!, now)].filter(Boolean).join(' · ')}</small></span>
    <button type="button" className="hub-btn sm" aria-label={`Put back: ${n.title}`} onClick={() => { onPut(); send({ type: 'hub-news-clear', ids: [n.id], upTo: n.at!, back: true }) }}>Put back</button>
  </li>)}</ul>
}

function DidRows({ did, hub, send, onSee, seeWord, now, onLeave }: Pick<NoticesProps, 'did' | 'hub' | 'send' | 'onSee' | 'seeWord'> & { now: number; onLeave?: () => void }) {
  if (!did.length) return <div className="nt-empty"><h3>Nothing yet</h3><p>What you press in Switchboard is kept here: the last 30, with Undo while it still works.</p></div>
  return <ul role="list" className="nt-did">{did.map(d => {
    const see = seeWord(d)
    return <li key={d.at}>
      <span><b>{d.text}</b>{d.detail && <q>{d.detail}</q>}<small>{when(d.at, now)}</small></span>
      {see && <button type="button" className="hub-btn sm" aria-label={`${see}: ${d.text}`} onClick={() => { onLeave?.(); onSee(d) }}>{see}</button>}
      {canUndoDid(d, hub) && <button type="button" className="hub-btn sm" aria-label={`Undo: ${d.text}`} onClick={() => send(d.undo!)}>Undo</button>}
    </li>
  })}</ul>
}

/** The list over the page, at the right; the whole screen on a phone. */
export function NoticePanel({ onClose, at, strip, loops, problem, ...p }: NoticesProps & OpenProps & { /** The row that opens with it. */ at?: string; onClose: () => void }) {
  const { hub, send, rows, coder, onNext, did } = p
  const dlg = useRef<HTMLDialogElement>(null), top = useRef<HTMLHeadingElement>(null)
  const [tab, setTab] = useState<'you' | 'cleared' | 'did'>('you'), [filter, setFilter] = useState<Filter>({})
  const [openedAt] = useState(() => Date.now())
  useEffect(() => {
    dlg.current?.showModal()
    top.current?.focus({ preventScroll: true })
  }, [])
  // From a phone alert the page can open before its list is in.
  const there = !!at && rows.some(r => r.id === at)
  useEffect(() => {
    const row = there ? dlg.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(at)}"]`) : undefined
    row?.scrollIntoView({ block: 'center' })
    row?.focus({ preventScroll: true })
  }, [there, at])
  const now = Date.now()
  const seen = useRef<string[]>([])
  const needs = inPlace(rows.filter(r => r.group === 'needs'), seen.current)
  const shown = filterNotices([...needs, ...rows.filter(r => r.group !== 'needs')], filter), fresh = shown.some(r => r.group === 'needs') ? unreadCount(shown) : 0
  const groups = groupNotices(shown), put = <LaterRows rows={filterNotices(laterNotices(hub, now), filter)} send={send} now={now} />
  const said = did[0]?.at > openedAt ? did[0] : undefined
  const [open, setOpen] = useState<string | undefined>(at), answers = useAnswers(strip, problem)
  const leave = (then: () => void) => { dlg.current?.close(); then(); document.getElementById('hub-main')?.focus({ preventScroll: true }) }
  const press = (n: Notice) => {
    if (opensHere(n)) return setOpen(o => o === n.id ? undefined : n.id)
    if (n.group === 'news' && !n.read) send(markRead(n))
    if (nextWord(n, coder)) leave(() => onNext(n))
  }
  const rowOf = (id: string) => dlg.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)
  // The next row stays closed: a second tap must not answer another chat.
  const answered = (n: Notice) => {
    answers.add(n.chat!)
    setOpen(undefined)
    rowOf(n.id)?.focus({ preventScroll: true })
  }
  // A row that is settled leaves, so the focus goes to the one in its place.
  const last = useRef(0), i = shown.findIndex(n => n.id === (open ?? document.activeElement?.getAttribute('data-id')))
  useEffect(() => {
    if (i >= 0) last.current = i
    else if (dlg.current?.open && !dlg.current.querySelector(':focus')) ((shown[last.current] && rowOf(shown[last.current].id)) ?? top.current)?.focus({ preventScroll: true })
  })
  const keys = (e: KeyboardEvent) => {
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || !(e.target as Element).matches('.nt-row, #nt-title')) return
    const all = [...dlg.current!.querySelectorAll<HTMLElement>('.nt-row')], to = all[all.indexOf(e.target as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)]
    e.preventDefault()
    to?.focus()
  }
  const toNew = () => {
    const head = dlg.current?.querySelector<HTMLElement>('#nt-new')
    head?.scrollIntoView({ block: 'start' })
    head?.focus({ preventScroll: true })
  }
  // Focus moves on first, so it is not lost with the row.
  const moveOn = (li: Element | null | undefined, to: string) => ((li?.nextElementSibling ?? li?.previousElementSibling)?.querySelector<HTMLElement>(to) ?? top.current)?.focus()
  const clear = (n: Notice, li: Element | null) => { moveOn(li, '.nt-x'); send(clearOne(n)) }
  return (
    <dialog ref={dlg} className="nt-panel" aria-labelledby="nt-title" onClose={onClose} onClick={e => { if (e.target === dlg.current) dlg.current?.close() }}>
      <div className="nt-in" onKeyDown={keys}>
        <header className="nt-head">
          <h2 id="nt-title" ref={top} tabIndex={-1}>Notifications</h2>
          <button type="button" className="hub-btn icon nt-close" aria-label="Close notifications" onClick={() => dlg.current?.close()}><Ic d="close" size={14} /></button>
        </header>
        <div className="nt-tools">
          <Seg value={tab} label="Show" onChange={setTab} options={[['you', 'For you', listCount(rows)], ['cleared', 'Cleared'], ['did', 'You did', did.length]]} />
          {tab === 'you' && <span className="nt-picks"><Filters rows={rows} value={filter} onChange={setFilter} /></span>}
          {tab === 'you' && fresh > 0 && <button type="button" className="hub-btn sm nt-jump" aria-label={`Go to the ${fresh} new`} onClick={toNew}>{fresh} new<span aria-hidden> ↓</span></button>}
        </div>
        <div className="nt-scroll">
          {tab === 'did' ? <DidRows {...p} now={now} onLeave={() => dlg.current?.close()} />
            : tab === 'cleared' ? <ClearedRows hub={hub} send={send} cleared={p.cleared} now={now} onPut={() => top.current?.focus()} />
            : <>{!groups.some(g => g.group === 'needs') && put}{!shown.length ? <Empty filtered={rows.length > 0} onAll={() => setFilter({})} />
            : groups.map(g => <Fragment key={g.group}><GroupBox group={g.group} title={g.title} rows={g.rows} send={send} back={top}>
              {g.rows.map(n => {
                const next = nextWord(n, coder), here = opensHere(n), on = here && open === n.id, a = answers.of(n)
                return <li key={n.id} className="nt-item" data-new={g.group === 'new' || undefined} data-on={on || undefined}>
                  <button type="button" className="nt-row" data-id={n.id} {...(here ? { 'aria-expanded': on, 'aria-controls': on ? `nt-open-${n.id}` : undefined } : {})} onClick={() => press(n)}>
                    <Mark n={n} />
                    <span className="nt-body">
                      <span className="nt-title"><b>{n.title}</b> <small>{[n.project !== n.title && n.project, n.at && when(n.at, now), (n.n ?? 0) > 1 && `${n.n} times`].filter(Boolean).join(' · ')}</small></span>
                      <span className="nt-text">{a.state === 'sent' ? 'Answered, waiting for the chat.' : a.state === 'failed' || a.state === 'late' ? 'Your answer did not get there.' : n.text}</span>
                      {n.also ? <span className="nt-also">And {n.also} more {n.also === 1 ? 'thing' : 'things'}.</span> : null}
                    </span>
                    {next && <span className="nt-next">{on ? 'Close' : next}</span>}
                  </button>
                  {n.group === 'needs' && <LaterPick id={n.id} title={n.title} send={send} onPick={() => moveOn(rowOf(n.id)?.closest('li'), '.nt-row')} />}
                  {on && <NoticeOpen n={n} hub={hub} send={send} answer={a} now={now} onAnswered={() => answered(n)} onChat={() => leave(() => onNext(n))}
                    strip={{ ...strip, onJump: id => leave(() => strip.onJump(id)) }} loops={{ ...loops, onOpen: id => leave(() => loops.onOpen(id)) }} />}
                  {n.group === 'news' && <button type="button" className="nt-x" aria-label={`Clear ${n.title}`} title="Clear" onClick={e => clear(n, e.currentTarget.closest('li'))}><Ic d="close" size={12} /></button>}
                </li>
              })}
            </GroupBox>{g.group === 'needs' && put}</Fragment>)}</>}
        </div>
        <div role="status" className="nt-undo">{said && <><span>{said.text}</span>{said.undo?.type !== 'hub-unarchive' && canUndoDid(said, hub) && <button type="button" className="hub-btn sm" onClick={() => { top.current?.focus(); send(said.undo!) }}>Undo</button>}</>}</div>
      </div>
    </dialog>
  )
}

function GroupBox({ group, title, rows, send, back, children }: { group: Group; title: string; rows: Notice[]; send: (c: HubCommand) => void; /** Takes the focus when the button goes. */ back?: { current: HTMLElement | null }; children: ReactNode }) {
  const act = groupAct(group, rows, send)
  return <section className="nt-group" data-group={group} aria-labelledby={`nt-${group}`}>
    <header><h3 id={`nt-${group}`} tabIndex={-1}>{title} <span>{group === 'needs' ? needCount(rows) : rows.length}</span></h3>
      {act && <button type="button" className="nt-all" aria-label={act.label} onClick={() => { back?.current?.focus({ preventScroll: true }); act.run() }}>{act.word}</button>}</header>
    <ul role="list">{children}</ul>
  </section>
}
