'use client'
import { INFO_ROWS, NEW_CHAT_INFO, type InfoKey } from '@/lib/new-chat-info'
import { usePopover } from './use-popover'

/** The small i beside a New chat option: hover, focus or tap shows its card. end: the card opens leftward, for options near the right edge. */
export function InfoTip({ k, end }: { k: InfoKey; end?: boolean }) {
  const p = usePopover()
  const info = NEW_CHAT_INFO[k]
  return (
    // Escape closes the card first, not the whole New chat panel.
    <span {...p.wrap} className="hub-tip-at nc-info" onKeyDown={e => { if (e.key === 'Escape' && p.open) { e.stopPropagation(); (document.activeElement as HTMLElement | null)?.blur() } }}>
      <button type="button" className="nc-info-btn" aria-label={`About ${info.title}`} {...p.button}>i</button>
      {p.open && <div id={p.id} role="tooltip" className={end ? 'hub-tip nc-info-end' : 'hub-tip'}>
        <div className="nc-info-card">
          <b>{info.title}</b>
          <dl>{INFO_ROWS.map(([t, row]) => info[row] && <div key={row}><dt>{t}</dt><dd>{info[row]}</dd></div>)}</dl>
        </div>
      </div>}
    </span>
  )
}
