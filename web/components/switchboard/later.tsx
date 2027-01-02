'use client'
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { laterTimes } from '@/lib/later-times'
import { REASON_MAX } from '@/lib/approve'
import type { laterNotices } from '@/lib/notices'
import { clock } from '@/lib/plan-when'
import type { HubCommand } from '@/lib/vscode-bridge'
import { useDismiss, useEscape } from './use-popover'
import './plan-when.css'
import './later.css'

/** Puts one Needs you row off, until a time from a small list. onPick runs first, so the focus can move on before the row goes. */
export function LaterPick({ id, title, send, onPick }: { id: string; title: string; send: (c: HubCommand) => void; onPick?: () => void }) {
  const wrap = useRef<HTMLSpanElement>(null), btn = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<{ times: ReturnType<typeof laterTimes>; byKey: boolean }>()
  const open = !!menu
  const close = () => { if (list.current?.contains(document.activeElement)) btn.current?.focus({ preventScroll: true }); setMenu(undefined) }
  useDismiss(open, wrap, close)
  useEscape(open, close)
  useLayoutEffect(() => {
    const el = list.current
    if (!open || !el) return
    el.showPopover?.()
    const b = btn.current!.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, up = b.bottom + h + 12 > innerHeight && b.top > h + 12
    const left = Math.max(8, Math.min(b.right - w, innerWidth - w - 8))
    el.style.left = `${left}px`
    el.style.top = `${up ? b.top - h - 4 : Math.max(8, Math.min(b.bottom + 4, innerHeight - h - 8))}px`
    el.style.transformOrigin = `${b.left + b.width / 2 - left}px ${up ? '100%' : '0'}`
    el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
    // It stands still, so it goes once its button has moved away.
    const moved = () => { if (Math.abs(btn.current!.getBoundingClientRect().top - b.top) > 4) close() }
    document.addEventListener('scroll', moved, true)
    window.addEventListener('resize', close)
    return () => { document.removeEventListener('scroll', moved, true); window.removeEventListener('resize', close) }
  }, [open])
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Tab') return close()
    const all = [...list.current!.querySelectorAll<HTMLElement>('button')], i = all.indexOf(document.activeElement as HTMLElement)
    const to = e.key === 'ArrowDown' ? (i + 1) % all.length : e.key === 'ArrowUp' ? (i - 1 + all.length) % all.length : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : -1
    if (to < 0) return
    e.preventDefault()
    e.stopPropagation()
    all[to].focus()
  }
  const pick = (i: number) => {
    const until = i === 0 ? laterTimes(Date.now())[0].until : menu!.times[i].until
    close()
    onPick?.()
    send({ type: 'hub-news-later', id, until })
  }
  return <span ref={wrap} className="lt-at">
    <button ref={btn} type="button" className="lt-btn" aria-label={`Later: ${title}`} aria-haspopup="menu" aria-expanded={open} onClick={e => menu ? close() : setMenu({ times: laterTimes(Date.now()), byKey: !e.detail })}>
      Later<svg aria-hidden width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 4l2.5 2.5L7.5 4" /></svg>
    </button>
    {menu && <div ref={list} popover="manual" role="menu" aria-label={`Later: ${title}`} className="lt-times" data-still={menu.byKey || undefined} onKeyDown={keys}>
      {menu.times.map((t, i) => <button key={t.word} type="button" role="menuitem" tabIndex={-1} className="pwn-row" onClick={() => pick(i)}><span className="pwn-say">{t.word}</span><span className="pwn-end">{t.time}</span></button>)}
    </div>}
  </span>
}

/** "2 for later": opens the rows he put off. */
export function LaterRows({ rows, send, now }: { rows: ReturnType<typeof laterNotices>; send: (c: HubCommand) => void; now: number }) {
  if (!rows.length) return null
  return <details className="lt-rows">
    <summary>{rows.length} for later</summary>
    <ul role="list">{rows.map(r => <li key={r.id}>
      <span><b>{r.title}</b><q>{r.text}</q><small>Comes back {clock(r.until, now)}</small></span>
      <button type="button" className="hub-btn sm" aria-label={`Bring back: ${r.title}`} onClick={e => {
        // The row goes, so the focus moves first.
        const li = e.currentTarget.closest('li')
        ;((li?.nextElementSibling ?? li?.previousElementSibling)?.querySelector('button') ?? document.getElementById('hub-main'))?.focus({ preventScroll: true })
        send({ type: 'hub-news-later', id: r.id })
      }}>Bring back</button>
    </li>)}</ul>
  </details>
}

/** The reason that goes with Send back: a quiet line that opens a field. */
export function WhyLine({ value, onChange, onEnter }: { value: string; onChange: (v: string) => void; onEnter: () => void }) {
  const [open, setOpen] = useState(false), btn = useRef<HTMLButtonElement>(null)
  if (!open) return <button ref={btn} type="button" className="lt-say" onClick={() => setOpen(true)}>Say what is missing</button>
  return <input type="text" autoFocus className="lt-why" aria-label="What is missing? Goes with Send back" placeholder="Goes with Send back" maxLength={REASON_MAX} value={value}
    onChange={e => onChange(e.target.value)} onKeyDown={e => {
      if (e.nativeEvent.isComposing) return
      if (e.key === 'Enter' && value.trim()) { e.preventDefault(); onEnter() }
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onChange('')
      flushSync(() => setOpen(false))
      btn.current?.focus()
    }} />
}
