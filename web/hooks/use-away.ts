import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { awayRead, awayView, gotIt, keepRows, NONE, step, unsent, type Away, type AwayView, type Seen, type Sent } from '@/lib/away'
import type { HubState } from '@/lib/hub-types'
import { readStore, writeStore } from '@/lib/store'
import type { HubCommand } from '@/lib/vscode-bridge'

const PRESS_KEY = 'switchboard.lastPress', KEY = 'switchboard.away'
// Not scroll: a page scrolls by itself while a chat writes.
const PRESSES = ['click', 'keydown', 'wheel', 'touchmove'] as const

/** What happened while he was away, until Got it. The sample data was left alone for 2 h 10 min. */
export function useAway(hub: HubState, send: (c: HubCommand) => void, demo: boolean): { view?: AwayView; done: () => void } {
  const [away, setAway] = useState<Away>(NONE)
  const save = (a: Away) => { setAway(a); writeStore(KEY, JSON.stringify(a)) }
  const pressed = useRef<{ el: Element; top: number }>(undefined), sent = useRef<Sent>(undefined)
  useEffect(() => {
    let noted = 0
    const take = (what: 'press' | 'shown', el?: EventTarget | null) => {
      const was: Seen = { last: Number(readStore(PRESS_KEY)) || undefined, away: awayRead(readStore(KEY)) }, next = step(was, what, Date.now(), document.hidden)
      if (next.last !== was.last) writeStore(PRESS_KEY, String(next.last))
      if (next.away !== was.away) {
        if (el instanceof Element) pressed.current = { el, top: el.getBoundingClientRect().top }
        save(next.away)
      } else if (what === 'shown') setAway(was.away)
    }
    const press = (e: Event) => {
      if (Math.abs(Date.now() - noted) < 60_000) return
      noted = Date.now()
      take('press', e.target)
    }
    const shown = () => take('shown')
    const other = (e: StorageEvent) => { if (e.key === KEY) setAway(awayRead(e.newValue)) }
    shown()
    for (const t of PRESSES) addEventListener(t, press, { capture: true, passive: true })
    document.addEventListener('visibilitychange', shown)
    addEventListener('storage', other)
    return () => {
      for (const t of PRESSES) removeEventListener(t, press, { capture: true })
      document.removeEventListener('visibilitychange', shown)
      removeEventListener('storage', other)
    }
  }, [])
  // Not on every change of away: two tabs with different news would undo each other's list without end.
  useEffect(() => {
    const now = unsent(hub, sent.current, Date.now()), next = keepRows(away, now)
    if (now.news?.length === hub.news?.length) sent.current = undefined
    if (next !== away) save(next)
  }, [away.spans.at(-1)?.[1], hub.news])
  // The card can open above what he just pressed, so that stays under his finger.
  useLayoutEffect(() => {
    const p = pressed.current
    pressed.current = undefined
    if (p?.el.isConnected) scrollBy(0, p.el.getBoundingClientRect().top - p.top)
  }, [away])
  const [opened] = useState(Date.now)
  const view = useMemo(() => awayView(demo ? { spans: [[opened - 130 * 60_000, opened]], kept: [] } : away, unsent(hub, sent.current, Date.now())), [away, demo, hub, opened])
  const done = () => {
    if (!view) return
    sent.current = { at: Date.now(), rows: (hub.news ?? []).filter(n => view.ids.includes(n.id)) }
    save(gotIt(away))
    if (view.ids.length) send({ type: 'hub-news-read', ids: view.ids, upTo: view.upTo })
  }
  return { view, done }
}
