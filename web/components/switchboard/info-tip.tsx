'use client'
import { INFO_ROWS, NEW_CHAT_INFO, type InfoKey } from '@/lib/new-chat-info'
import { useEscape, usePopover } from './use-popover'

/** Keeps an open card inside the dialog around it: shifted sideways, and above its button when there is no room below. */
const keepInside = (card: HTMLElement | null) => {
  const dialog = card?.closest('dialog')
  if (!card || !dialog) return
  card.style.translate = 'none'
  card.classList.remove('nc-info-up')
  const r = card.getBoundingClientRect(), d = dialog.getBoundingClientRect(), top = card.parentElement!.getBoundingClientRect().top
  card.style.translate = `${Math.max(d.left + 12 - r.left, Math.min(0, d.left + dialog.clientWidth - 12 - r.right))}px`
  if (r.bottom > d.bottom - 12 && top - r.height > d.top) card.classList.add('nc-info-up')
}

/** The small i beside a New chat option: hover, focus or tap shows its card. end: the card opens leftward, for options near the right edge. */
export function InfoTip({ k, end }: { k: InfoKey; end?: boolean }) {
  const p = usePopover()
  const info = NEW_CHAT_INFO[k]
  useEscape(p.open, p.close)
  return (
    <span {...p.wrap} className="hub-tip-at nc-info">
      <button type="button" className="nc-info-btn" aria-label={`About ${info.title}`} {...p.button}>i</button>
      {p.open && <div ref={keepInside} id={p.id} role="tooltip" className={end ? 'hub-tip nc-info-end' : 'hub-tip'}>
        <div className="nc-info-card">
          <b>{info.title}</b>
          <dl>{INFO_ROWS.map(([t, row]) => info[row] && <div key={row}><dt>{t}</dt><dd>{info[row]}</dd></div>)}</dl>
        </div>
      </div>}
    </span>
  )
}
