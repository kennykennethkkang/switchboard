import { useEffect } from 'react'
import { nextRow } from '@/lib/next-focus'

const ROWS = '.hub-stuck > ul > li, .hub-card-li, .nb-ticket, .now-rows > li, .loop-end'
const OPENS = '.hub-card, .now-row, .nb-open'
const HOLD_MS = 15_000

/** A row itself takes focus, not its first button, so a second Enter never approves the next chat. */
function land(el: HTMLElement) {
  if (el.tabIndex < 0) el.tabIndex = -1
  el.focus({ preventScroll: true })
  el.scrollIntoView({ block: 'nearest' })
}
const shown = (el?: HTMLElement | null) => (el?.offsetParent ? el : undefined)

/** When a pressed button leaves the page with the focus on it, focus goes to the next card, the chat's title on a chat page, or the page. */
export function useNextFocus() {
  useEffect(() => {
    let mark: { button: HTMLElement; rows: HTMLElement[]; at: number; chat: boolean; until: number } | undefined
    const press = (e: MouseEvent) => {
      const button = (e.target as Element | null)?.closest?.<HTMLElement>('button')
      const row = button?.closest<HTMLElement>(ROWS)
      const chat = !!button?.closest('.hub-chat-main')
      // An open dialog keeps the focus itself; moving it here would scroll the page behind.
      if (!button || button.closest('dialog[open]') || (!row && !chat)) { mark = undefined; return }
      const rows = row ? [...document.querySelectorAll<HTMLElement>(ROWS)] : []
      mark = { button, rows, at: row ? rows.indexOf(row) : 0, chat, until: Date.now() + HOLD_MS }
    }
    const look = () => {
      if (!mark || mark.button.isConnected) return
      const { rows, at, chat, until } = mark
      mark = undefined
      if (Date.now() > until || (document.activeElement && document.activeElement !== document.body)) return
      const row = nextRow(rows.map(r => ({ r, on: r.isConnected && !!shown(r) })), at)?.r
      const to = row ? row.querySelector<HTMLElement>(OPENS) ?? row : (chat && shown(document.querySelector<HTMLElement>('#pic-name'))) || document.querySelector<HTMLElement>('#hub-main')
      if (to) land(to)
    }
    const seen = new MutationObserver(look)
    seen.observe(document.body, { childList: true, subtree: true })
    document.addEventListener('click', press, true)
    return () => { seen.disconnect(); document.removeEventListener('click', press, true) }
  }, [])
}
