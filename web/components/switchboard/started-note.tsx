'use client'
import { useEffect, useRef, useState } from 'react'
import type { HubState } from '@/lib/hub-types'
import type { HubCommand } from '@/lib/vscode-bridge'
import { arrived, startText, type Start } from '@/lib/started'
import './started-note.css'

const DONE_MS = 15_000, WAIT_MS = 90_000

/** What takes focus on the new chat's card, once it is on screen. */
export function freshCard(): HTMLElement | undefined {
  const card = [...document.querySelectorAll<HTMLElement>('[data-fresh]')].find(c => c.offsetParent)
  return card?.querySelector<HTMLElement>('.nb-open') ?? card
}

/** Watches the chats Kenneth starts. fresh: the ones that just came, for the mark on their cards. */
export function useStarted(hub: HubState, send: (c: HubCommand) => void) {
  const [start, setStart] = useState<Start>()
  const chats = useRef(hub.chats)
  chats.current = hub.chats
  const watched = (c: HubCommand) => {
    // Research and Workbench open their own page, with their own note.
    if (c.type === 'hub-new-chat' && !c.research && !c.workbench) {
      const at = Date.now()
      // A split sends its chats in one go: one note counts them all.
      setStart(s => s && at - s.at < 200 ? { ...s, n: s.n + 1 } : { at, n: 1, known: chats.current.map(x => x.sessionId), path: c.repo ? '' : c.path })
    }
    send(c)
  }
  return { start, send: watched, fresh: start ? arrived(start, hub.chats) : [], clear: () => setStart(undefined) }
}

export function StartedNote({ start, fresh, problem, onShow, onClose }: { start: Start; fresh: HubState['chats']; problem?: string; onShow: (id: string) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState(start.at)
  const all = fresh.length >= start.n
  const doneAt = useRef<number>(undefined)
  if (all) doneAt.current ??= Date.now()
  // The page keeps one problem, and the next failed read replaces it.
  const why = useRef(problem)
  if (problem) why.current = problem
  const close = () => {
    if (box.current?.contains(document.activeElement)) (freshCard() ?? document.getElementById('hub-main'))?.focus({ preventScroll: true })
    onClose()
  }
  // The Start button is gone or off by now; a text box in use keeps the focus.
  useEffect(() => {
    const t = requestAnimationFrame(() => { if (!document.activeElement?.matches('input, textarea, select')) box.current?.focus({ preventScroll: true }) })
    return () => cancelAnimationFrame(t)
  }, [start.at])
  useEffect(() => {
    const t = setInterval(() => {
      const at = Date.now()
      setNow(at)
      const over = doneAt.current ? at - doneAt.current > DONE_MS : at - start.at > WAIT_MS
      // The note takes focus itself, so only focus on one of its buttons keeps it up.
      if (over && !box.current?.matches(':hover') && !box.current?.querySelector(':focus')) close()
    }, 1000)
    return () => clearInterval(t)
  }, [start.at]) // eslint-disable-line react-hooks/exhaustive-deps
  const names = fresh.map(c => c.name || 'New chat')
  return (
    <div ref={box} className="hub-started" role="group" aria-label="New chat" tabIndex={-1} data-ok={all || undefined}>
      <span role="status">{startText(start, names, now, why.current)}</span>
      {fresh[0] && <button type="button" className="hub-btn sm" onClick={() => onShow(fresh[0].sessionId)}>Show it</button>}
      <button type="button" className="hub-btn icon sm" aria-label="Close" onClick={close}>
        <svg aria-hidden width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M3 3l8 8M11 3l-8 8" /></svg>
      </button>
    </div>
  )
}
