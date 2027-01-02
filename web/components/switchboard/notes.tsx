'use client'
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { HubState } from '@/lib/hub-types'
import { pageNotes, type Notice, type PageNote } from '@/lib/notices'
import { headEnd, noteLine, noteSpot, type Spot } from '@/lib/note-line'
import type { HubCommand } from '@/lib/vscode-bridge'
import { Mark, markRead } from './notices'
import './notes.css'

const LOADED = Date.now(), SHOW_MS = 10_000
const ANSWERS = '#hub-main :is(.hf-card, .hub-stuck-acts, .lt-rows, .paq-card, .cdk-page .cp-card) :is(button, a, input, textarea, summary)'
/** What hangs off a note: its margin and the "1 more" button. */
const AROUND = 44

/** One note stands at a time, clear of the answers on screen. more: how many wait behind it. */
function useOneNote(box: RefObject<HTMLDivElement | null>) {
  const [more, setMore] = useState(0), turn = useRef(0), put = useRef(() => {})
  useEffect(() => {
    const nts = box.current!, phone = matchMedia('(max-width: 760px), (max-height: 520px)'), came = new WeakMap<Element, number>()
    let n = 0, y = scrollY
    put.current = () => {
      const on = document.activeElement
      const all = [...nts.querySelectorAll<HTMLElement>('.nts-note, .hub-said')].map(el => {
        const news = el.hasAttribute('data-news')
        if (!came.has(el)) { came.set(el, ++n); if (!news) turn.current = 0 }
        return { el, came: came.get(el)!, news, held: el !== on && el.contains(on) }
      })
      setMore(Math.max(0, all.length - 1))
      if (!all.length) return
      const { el } = noteLine(all)[turn.current % all.length]
      for (const x of all) x.el.hidden = x.el !== el
      // The chat page on a phone has a header and a message box of its own.
      const bars = [...document.querySelectorAll('.hub-top, .cdk-head')].map(x => x.getBoundingClientRect()), dock = document.querySelector('.cdk-slot:not([hidden])')?.getBoundingClientRect()
      const safe = parseFloat(getComputedStyle(nts).getPropertyValue('--nts-safe')) || 0, head = Math.max(safe, headEnd(bars)), foot = (dock?.top ?? 0) - el.offsetHeight - (all.length > 1 ? AROUND : 8) - 8
      const { bottom, right } = nts.getBoundingClientRect(), high = el.offsetHeight + AROUND
      const at = (top: number) => ({ top, bottom: top + high, left: right - el.offsetWidth - 16, right })
      nts.style.setProperty('--nts-h', `${el.offsetHeight}px`)
      nts.style.setProperty('--nts-head', `${head}px`)
      nts.style.setProperty('--nts-foot', `${foot}px`)
      nts.dataset.spot = noteSpot(nts.dataset.spot as Spot | undefined, phone.matches ? { under: at(head), ...(dock ? { foot: { ...at(foot), bottom: dock.top } } : { top: at(safe) }) } : { bottom: at(bottom - high), under: at(head) }, [...document.querySelectorAll<HTMLElement>(ANSWERS)].filter(onScreen).map(a => a.getBoundingClientRect()))
    }
    const o = new MutationObserver(() => put.current())
    o.observe(nts, { childList: true, subtree: true })
    // The card under it also changes with no scroll; a page on the move is left to settle.
    const t = setInterval(() => { if (y === scrollY) put.current(); y = scrollY }, 300)
    put.current()
    return () => { o.disconnect(); clearInterval(t) }
  }, [box])
  return { more, next: () => { turn.current++; put.current() } }
}

export const onScreen = (el: HTMLElement | null) => !!el && (el.checkVisibility?.({ visibilityProperty: true }) ?? true)
/** Calls over once the note stood on screen for ms: behind another one its time waits. of: the note, when one takes the place of another. */
export function useSeenFor(box: RefObject<HTMLElement | null>, ms: number, held: boolean, over: () => void, of?: number) {
  const end = useRef(over)
  end.current = over
  useEffect(() => {
    if (held) return
    let left = ms
    const t = setInterval(() => { if (onScreen(box.current)) left -= 250; if (left <= 0) { clearInterval(t); end.current() } }, 250)
    return () => clearInterval(t)
  }, [box, ms, held, of])
}

/** The one spot for every note in the page. */
export function Notes({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), { more, next } = useOneNote(box)
  return <div ref={box} id="notes" className="nts">{children}{more > 0 && <button type="button" className="nts-more" aria-label={`${more} more, show the next one`} onClick={next}><span>{more} more</span></button>}</div>
}

/** One line that goes away by itself. */
export const Flash = ({ text }: { text?: string | false }) => <div role="status">{text && <div className="nts-note" data-tone="warn"><span>{text}</span></div>}</div>

export const Cross = () => <svg aria-hidden width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M3 3l8 8M11 3l-8 8" /></svg>

function NewsNote({ note: { n }, word, onNext, onClose, onOver }: { note: PageNote; word?: string; onNext: () => void; onClose: () => void; onOver: () => void }) {
  const [held, setHeld] = useState(false), box = useRef<HTMLDivElement>(null)
  useSeenFor(box, SHOW_MS, held, onOver)
  const away = (act: () => void) => () => { document.getElementById('hub-main')?.focus({ preventScroll: true }); act() }
  return (
    <div ref={box} className="nts-note" data-news onPointerEnter={e => { if (e.pointerType === 'mouse') setHeld(true) }} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <Mark n={n} />
      <span><b>{n.title}</b><q>{n.text}</q></span>
      {word && <button type="button" className="hub-btn sm" aria-label={`${word}: ${n.title}`} onClick={away(onNext)}>{word}</button>}
      <button type="button" className="hub-btn icon sm" aria-label={`Close: ${n.title}`} onClick={away(onClose)}><Cross /></button>
    </div>
  )
}

/** Events the hub told on this page. One that times out stays unread in the list; its button or Close marks it read. */
export function NewsNotes({ hub, rows, hide, word, onNext, send, demo }: { hub: HubState; rows: Notice[]; /** On screen already. */ hide: (n: Notice) => boolean; word: (n: Notice) => string | undefined; onNext: (n: Notice) => void; send: (c: HubCommand) => void; demo: boolean }) {
  const [shut, setShut] = useState<string[]>([])
  const notes = pageNotes(hub, rows, demo ? 0 : LOADED).filter(x => !shut.includes(x.key) && !hide(x.n))
  const shutOne = (key: string) => setShut(s => [...s, key].slice(-50))
  return <div role="status">
    {notes.reverse().map(x => {
      const read = () => { shutOne(x.key); send(markRead(x.n, x.at)) }
      return <NewsNote key={x.key} note={x} word={word(x.n)} onNext={() => { read(); onNext(x.n) }} onClose={read} onOver={() => shutOne(x.key)} />
    })}
  </div>
}
