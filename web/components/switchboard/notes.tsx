'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { HubState } from '@/lib/hub-types'
import { pageNotes, type Notice, type PageNote } from '@/lib/notices'
import type { HubCommand } from '@/lib/vscode-bridge'
import { Mark, markRead } from './notices'
import './notes.css'

const LOADED = Date.now(), SHOW_MS = 10_000, MOST = 2

/** The one spot for every note in the page, above the status bar. */
export function Notes({ children }: { children: ReactNode }) {
  // The floating New chat button moves up by it.
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = document.documentElement, o = new ResizeObserver(() => root.style.setProperty('--notes-h', `${box.current?.offsetHeight ?? 0}px`))
    o.observe(box.current!)
    return () => { o.disconnect(); root.style.removeProperty('--notes-h') }
  }, [])
  return <div ref={box} id="notes" className="nts">{children}</div>
}

/** One line that goes away by itself. */
export const Flash = ({ text }: { text?: string | false }) => <div role="status">{text && <div className="nts-note" data-tone="warn"><span>{text}</span></div>}</div>

export const Cross = () => <svg aria-hidden width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M3 3l8 8M11 3l-8 8" /></svg>

function NewsNote({ note: { n }, word, onNext, onClose, onOver }: { note: PageNote; word?: string; onNext: () => void; onClose: () => void; onOver: () => void }) {
  const [held, setHeld] = useState(false)
  const over = useRef(onOver)
  over.current = onOver
  useEffect(() => {
    if (held) return
    const t = setTimeout(() => over.current(), SHOW_MS)
    return () => clearTimeout(t)
  }, [held])
  const away = (act: () => void) => () => { document.getElementById('hub-main')?.focus({ preventScroll: true }); act() }
  return (
    <div className="nts-note" onPointerEnter={e => { if (e.pointerType === 'mouse') setHeld(true) }} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <Mark n={n} />
      <span><b>{n.title}</b><q>{n.text}</q></span>
      {word && <button type="button" className="hub-btn sm" aria-label={`${word}: ${n.title}`} onClick={away(onNext)}>{word}</button>}
      <button type="button" className="hub-btn icon sm" aria-label={`Close: ${n.title}`} onClick={away(onClose)}><Cross /></button>
    </div>
  )
}

/** Events the hub told on this page. One that times out stays unread in the list; its button or Close marks it read. */
export function NewsNotes({ hub, rows, hide, word, onNext, onAll, send, demo }: { hub: HubState; rows: Notice[]; /** On screen already. */ hide: (n: Notice) => boolean; word: (n: Notice) => string | undefined; onNext: (n: Notice) => void; onAll: () => void; send: (c: HubCommand) => void; demo: boolean }) {
  const [shut, setShut] = useState<string[]>([])
  const notes = pageNotes(hub, rows, demo ? 0 : LOADED).filter(x => !shut.includes(x.key) && !hide(x.n))
  const shutOne = (key: string) => setShut(s => [...s, key].slice(-50))
  return <div role="status">
    {notes.length > MOST && <button type="button" className="hub-btn sm nts-more" onClick={() => { setShut(s => [...s, ...notes.map(x => x.key)].slice(-50)); onAll() }}>{notes.length - MOST} more in Notifications</button>}
    {notes.slice(0, MOST).reverse().map(x => {
      const read = () => { shutOne(x.key); send(markRead(x.n, x.at)) }
      return <NewsNote key={x.key} note={x} word={word(x.n)} onNext={() => { read(); onNext(x.n) }} onClose={read} onOver={() => shutOne(x.key)} />
    })}
  </div>
}
