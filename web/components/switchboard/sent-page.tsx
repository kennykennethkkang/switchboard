'use client'
// What leaves this computer as a page of Settings: who gets it first, and what stays here in the same list.
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { KIND_TO, kindName, kindRows, receivers, SENT_SCOPE, sentAt, shortName, type Receiver } from '@/lib/sent'
import { demoSentTextAsk } from '@/lib/hub-demo'
import { vscodeBridge } from '@/lib/vscode-bridge'
import type { SentKind, SentRow, SentTo } from '../../../extension/src/hub/sent-kinds'
import { Chevron, ClearList, KindSwitch, ListProblem, Older, SentLine, TextBox, useSent, type Sent, type SentProps } from './sent-parts'

const FIRST = 3
const NEVER: Array<[string, string]> = [
  ['Your voice', 'This computer turns it into words. Only the words of a question you ask go on, to Claude.'],
  ['What looks like a key', 'It is cut out before a text leaves, and Tidy and Split skip the whole message. Sync and a shared Plan go out as you wrote them. Passwords and rare kinds of key are not spotted.'],
  ['This list', 'It is kept here for 7 days. What looks like a key is cut out of it.'],
]

/** The newest text on one line; a press opens it in full right below. */
function Newest({ row, demo, open, onOpen }: { row: SentRow; demo?: boolean; open: boolean; onOpen: () => void }) {
  const id = useId(), [text, setText] = useState('')
  useEffect(() => {
    let here = true
    void (async () => { const t = await (demo ? demoSentTextAsk(row.id, location.search) : vscodeBridge?.sentText(row.id)); if (here && typeof t === 'object') setText((t.text ?? '').slice(0, 300).replace(/\s+/g, ' ')) })()
    return () => { here = false }
  }, [row.id, demo])
  return (
    <>
      <button type="button" className="snt-newest" aria-expanded={open} aria-controls={open ? id : undefined} onClick={onOpen}><span className="sr-only">Newest text, </span><b>{kindName(row.kind)}</b> {text}</button>
      {open && <div className="snt-in"><TextBox row={row} id={id} demo={demo} /></div>}
    </>
  )
}

function Kind({ k, to, open, setOpen, landed, ...p }: SentProps & { k: Receiver['kinds'][number]; to: SentTo; open?: string; setOpen: (id?: string) => void; landed?: RefObject<HTMLSpanElement | null> }) {
  const [all, setAll] = useState(false)
  const shown = all ? k.rows : k.rows.slice(0, FIRST)
  return (
    <li className="snt-kindbox">
      <div className="snt-kindhead">
        <span className="snt-kind" ref={landed} tabIndex={landed && -1}><b>{k.name}</b><span>{k.on === false && 'Off, not sent. '}{k.what}</span></span>
        <KindSwitch kind={k.kind} {...p} />
      </div>
      {shown.length > 0 && <ul role="list" className="snt-list" aria-label={`${k.name}, sent to ${shortName(to)}`}>
        {shown.map(r => <SentLine key={r.id} row={r} open={open === r.id} onOpen={() => setOpen(open === r.id ? undefined : r.id)} hub={p.hub} demo={p.demo} />)}
      </ul>}
      {shown.length < k.rows.length && <button type="button" className="hub-btn sm snt-older" onClick={() => setAll(true)}>Show {k.rows.length - shown.length} more</button>}
    </li>
  )
}

function To({ r, s, open, onOpen, text, setText, land, landed, ...p }: SentProps & { r: Receiver; s: Sent; open: boolean; onOpen: () => void; text?: string; setText: (id?: string) => void; land?: SentKind; landed: RefObject<HTMLSpanElement | null> }) {
  const id = useId(), local = r.to === 'jev' && p.hub.testLab && p.hub.testLab.localOnly !== false
  // With older pages left to read, the last one is not known.
  const none = !s.page || s.page.more || s.page.gaps ? '' : s.page.rows.length ? 'nothing in the last 7 days' : ''
  // Open, its first line is the newest.
  const newest = r.today > 0 && !open ? r.last : undefined
  return (
    <li>
      <button type="button" className="snt-to" data-newest={!!newest || undefined} aria-expanded={open} aria-controls={open ? id : undefined} onClick={onOpen}>
        <span className="snt-n" data-none={!r.today || undefined}>{s.page ? r.today : s.problem ? '?' : ''}<span className="sr-only"> today: </span></span>
        <span className="snt-name"><b>{r.who}</b>{r.via && <span>{r.via}</span>}{r.last ? <time dateTime={new Date(r.last.at).toISOString()}>{r.today ? '' : 'last: '}{sentAt(r.last.at).replace(/^Yesterday/, d => (r.today ? d : d.toLowerCase()))}</time> : <time>{none}</time>}</span>
        <Chevron />
      </button>
      {newest && <Newest row={newest} demo={p.demo} open={text === newest.id} onOpen={() => setText(text === newest.id ? undefined : newest.id)} />}
      {local && <p className="snt-sub snt-in">Local models only is on in Lab, so new texts for Jev stay on this computer.</p>}
      {open && <ul role="list" id={id} className="snt-kinds">{r.kinds.map(k => <Kind key={k.kind} k={k} to={r.to} open={text} setOpen={setText} landed={land === k.kind ? landed : undefined} {...p} />)}</ul>}
    </li>
  )
}

/** land: the kind a search came for; its receiver is open. */
export function WhatLeaves({ land, ...p }: SentProps & { land?: SentKind }) {
  const s = useSent(p.demo), ready = !!s.page || !!s.problem
  const first = land && KIND_TO[land][0]
  const [at, setAt] = useState<SentTo | undefined>(first)
  const landed = useRef<HTMLSpanElement>(null), went = useRef(false)
  // Once more when the list is in, which moves the rows, unless he went on.
  useEffect(() => {
    const f = requestAnimationFrame(() => {
      const e = landed.current
      if (!e || (went.current && document.activeElement !== e)) return
      went.current = true
      e.focus({ preventScroll: true })
      e.scrollIntoView({ block: 'center' })
    })
    return () => cancelAnimationFrame(f)
  }, [ready])
  const [text, setText] = useState<string>()
  const list = receivers(s.page?.rows ?? [], s.page?.today, p.hub)
  const last = s.page?.rows[0], off = kindRows(p.hub).filter(k => k.on === false)
  return (
    <div className="snt">
      <h3>What leaves this computer</h3>
      {s.problem ? <ListProblem s={s} />
        : !s.page ? <p className="snt-today hub-checking" role="status"><i aria-hidden />Reading the list</p>
        : !s.head!.none || s.gap ? <p className="snt-today" role="status">{s.head!.none ? 'No text on the list for today' : s.head!.line}</p>
        : <div className="snt-calm">
            <svg aria-hidden width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="m4.5 10.5 3.5 3.5 7.5-8" /></svg>
            <p><b>Switchboard itself sent nothing today</b>{last ? `The last text went to ${shortName(last.to)} ${sentAt(last.at).replace(/^Yesterday|^/, d => (d ? 'yesterday' : 'on '))}, for ${kindName(last.kind)}.` : 'The list is empty. Texts show here once Switchboard sends one.'}</p>
          </div>}
      {s.head?.note && <p className="snt-sub">{s.head.note}</p>}
      {s.gap && <p className="snt-note">{s.gap}</p>}
      <p className="snt-sub">{SENT_SCOPE}</p>
      <div className="snt-head"><h4>Texts today, by who got them</h4><ClearList s={s} /></div>
      <ul role="list" className="snt-tos" aria-busy={s.busy}>
        {list.map(r => <To key={r.to} r={r} s={s} open={at === r.to} onOpen={() => { setAt(at === r.to ? undefined : r.to); setText(undefined) }} text={text} setText={setText} land={r.to === first ? land : undefined} landed={landed} {...p} />)}
      </ul>
      <Older s={s} />
      <div className="snt-head"><h4>What stays here</h4></div>
      <ul role="list" className="snt-tos">
        {off.length > 0 && <li className="snt-to"><span className="snt-n" data-word>Off</span><span className="snt-name"><b>Kinds that are off</b></span><span className="snt-say">{off.map(k => k.name).join(', ')}</span></li>}
        {NEVER.map(([name, why]) => <li key={name} className="snt-to"><span className="snt-n" data-word>Never</span><span className="snt-name"><b>{name}</b></span><span className="snt-say">{why}</span></li>)}
      </ul>
    </div>
  )
}
