'use client'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { isMap, type Page } from '@/lib/route'
import { phoneNav } from '@/lib/phone-nav'
import { useResearchUnseen } from './research-library'
import { pending, useWorkbench } from '@/lib/workbench-store'
import { Account } from './account'
import { Help } from './help'
import './nav.css'

const Ic = ({ d }: { d: string }) => <svg className="hub-ic" aria-hidden width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
const ICON = {
  find: 'M7 12.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11ZM11 11l3.5 3.5',
  now: 'M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM8 4.5V8l2.5 1.5',
  chats: 'M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z',
  plan: 'M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01',
  ideas: 'M6 12.5h4M6.5 14.5h3M8 1.5a4.5 4.5 0 0 0-2.6 8.2c.4.3.6.7.6 1.2v.6h4v-.6c0-.5.2-.9.6-1.2A4.5 4.5 0 0 0 8 1.5Z',
  live: 'M1.5 8h3l2-4.5 3 9 2-4.5h3',
  research: 'M3 2.5h7.5a2 2 0 0 1 2 2v9H5a2 2 0 0 1-2-2zM3 11.5a2 2 0 0 1 2-2h7.5M6 5.5h4',
  workbench: 'M3 4.5h10v8H3zM6 4.5V3h4v1.5M3 8h10',
  files: 'M4 1.5h5l3 3v10H4zM9 1.5v3h3M6.5 8 5.5 9.5l1 1.5M9.5 8l1 1.5-1 1.5',
  ship: 'M8 10.5V2.5M4.5 6 8 2.5 11.5 6M3 13.5h10',
  map: 'M8 2v3M8 5 4 9M8 5l4 4M4 9v2.5M12 9v2.5M2.5 13.5h3M10.5 13.5h3',
  usage: 'M2.5 13.5h11M4.5 11V8M8 11V3M11.5 11V6',
  lab: 'M6 1.5h4M6.5 1.5v4.2L2.8 12.4a1.2 1.2 0 0 0 1 1.8h8.4a1.2 1.2 0 0 0 1-1.8L9.5 5.7V1.5M4.6 9.5h6.8',
  help: 'M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM6.3 6.2a1.8 1.8 0 0 1 3.5.6c0 1.2-1.8 1.5-1.8 2.7M8 11.5h.01',
  settings: 'M6.84 3.34L7.08 1.46L8.92 1.46L9.16 3.34A4.8 4.8 0 0 1 11.45 4.67L13.2 3.94L14.12 5.53L12.61 6.68A4.8 4.8 0 0 1 12.61 9.32L14.12 10.47L13.2 12.06L11.45 11.33A4.8 4.8 0 0 1 9.16 12.66L8.92 14.54L7.08 14.54L6.84 12.66A4.8 4.8 0 0 1 4.55 11.33L2.8 12.06L1.88 10.47L3.39 9.32A4.8 4.8 0 0 1 3.39 6.68L1.88 5.53L2.8 3.94L4.55 4.67A4.8 4.8 0 0 1 6.84 3.34ZM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
}

type Counts = { needs: number; chats: number; plan: number; live?: number; ship: number }

function CoderSwitch({ simple, onCoder, className = '' }: { simple?: boolean; onCoder: (on: boolean) => void; className?: string }) {
  return <button type="button" role="switch" aria-checked={!simple} className={`nav-coder ${className}`} onClick={() => onCoder(!!simple)} title="Every page and setting: Live, Ship, Map, models and more">
    <span>Coder view</span><i aria-hidden />
  </button>
}

/** Left rail of labelled pages; a fixed bottom tab bar at 760px or less. Map holds its three modes.
 *  simple: the Simple view's six pages, Now named Home; onCoder: the Coder view switch at the foot of the rail. */
export function Nav({ page, go, counts, onFind, findKey, simple, onCoder }: { page: Page; go: (p: Page) => void; counts: Counts; onFind: () => void; findKey: string; simple?: boolean; onCoder?: (on: boolean) => void }) {
  const unseen = useResearchUnseen()
  const wbN = pending(useWorkbench()).length
  const [help, setHelp] = useState(false)
  const [more, setMore] = useState(false)
  const moreButton = useRef<HTMLButtonElement>(null)
  const morePanel = useRef<HTMLDivElement>(null)
  // ?acct=b puts the account menu in the page header; a: the rail footer. Phones always use the header.
  const [place, setPlace] = useState<'a' | 'b'>('a')
  const [top, setTop] = useState<HTMLElement | null>(null)
  useEffect(() => { setPlace(new URLSearchParams(location.search).get('acct') === 'b' ? 'b' : 'a') }, [])
  useEffect(() => { setTop(document.querySelector<HTMLElement>('.hub-top-acts')) }, [page])
  const acct = (where: 'rail' | 'top') => <Account where={where} onHelp={() => setHelp(true)} simple={simple} onCoder={onCoder} />
  const all: [Page, string, keyof typeof ICON, number?, boolean?][] = [
    ['now', simple ? 'Home' : 'Now', 'now', counts.needs, true],
    ['chats', 'Chats', 'chats', counts.chats],
    ['research', 'Research', 'research', unseen],
    ['workbench', 'Workbench', 'workbench', wbN],
    ['plan', 'Plan', 'plan', counts.plan],
    ['ideas', 'Ideas', 'ideas'],
    ['live', 'Live', 'live', counts.live],
    ['files', 'Files', 'files'],
    ['ship', 'Ship', 'ship', counts.ship],
    ['map-board', 'Map', 'map'],
    ['usage', 'Usage', 'usage'],
    ['settings', 'Settings', 'settings'],
  ]
  const items = simple ? all.filter(([p]) => p === 'now' || p === 'chats' || p === 'research' || p === 'workbench' || p === 'plan' || p === 'ideas' || p === 'usage' || p === 'settings') : all
  const { primary, hidden, hasHiddenBadge, activeHidden } = phoneNav(items.map(([page, label, , count, hot]) => ({ page, label, count, hot })), page, !!simple)
  const closeMore = () => { setMore(false); requestAnimationFrame(() => moreButton.current?.focus()) }
  useEffect(() => {
    if (!more) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); closeMore() } }
    const outside = (e: PointerEvent) => {
      if (!moreButton.current?.contains(e.target as Node) && !morePanel.current?.contains(e.target as Node)) closeMore()
    }
    document.addEventListener('keydown', key)
    document.addEventListener('pointerdown', outside)
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', outside) }
  }, [more])
  return (
    <nav className="nav" aria-label="Pages">
      <strong className="hub-brand nav-brand"><i aria-hidden />Switchboard</strong>
      <button type="button" className="nav-find" aria-haspopup="dialog" onClick={onFind} title="Find a chat or a command">
        <Ic d={ICON.find} /><span>Find</span><kbd>{findKey}</kbd>
      </button>
      <ul>
        {items.map(([p, label, icon, n, hot]) => {
          const on = p === page || (p === 'map-board' && isMap(page))
          const phoneVisible = primary.some(item => item.page === p)
          return <li key={p} data-page={p} data-phone-hidden={!phoneVisible || undefined}>
            <a href={`#${p}`} className="nav-item" aria-current={on ? 'page' : undefined} onClick={e => { e.preventDefault(); go(p) }}>
              <Ic d={ICON[icon]} /><span>{label}</span>
              {!!n && <span className="nav-n" data-hot={hot || undefined}>{n}<span className="sr-only"> {hot ? 'need you' : p === 'ship' ? 'to ship' : 'open'}</span></span>}
            </a>
          </li>
        })}
        <li className="nav-more">
          <button ref={moreButton} type="button" className="nav-item" aria-haspopup="dialog" aria-expanded={more} aria-controls={more ? 'nav-more-panel' : undefined} aria-current={activeHidden ? 'page' : undefined} onClick={() => setMore(value => !value)}>
            <span className="nav-more-icon" aria-hidden>•••</span><span>More</span>{hasHiddenBadge && <i className="nav-more-dot" aria-label="Hidden page needs attention" />}
          </button>
        </li>
      </ul>
      <div className="nav-foot">
        <button type="button" className="nav-item" aria-haspopup="dialog" onClick={() => setHelp(true)}><Ic d={ICON.help} /><span>Help</span></button>
        {onCoder && <CoderSwitch simple={simple} onCoder={onCoder} />}
        {place === 'a' && acct('rail')}
      </div>
      {top && createPortal(<span className="acct-top" data-place={place}>{acct('top')}</span>, top)}
      {more && createPortal(<><button type="button" className="nav-more-scrim" aria-label="Close more pages" onClick={closeMore} /><div ref={morePanel} id="nav-more-panel" role="dialog" aria-label="More pages" className="nav-more-panel">
        {hidden.map(({ page: p, label, count, hot }) => <a key={p} href={`#${p}`} className="nav-item" aria-current={p === page || (p === 'map-board' && isMap(page)) ? 'page' : undefined} onClick={e => { e.preventDefault(); go(p as Page); closeMore() }}>
          <Ic d={ICON[items.find(item => item[0] === p)?.[2] ?? 'now']} /><span>{label}</span>{!!count && <span className="nav-n" data-hot={hot || undefined}>{count}<span className="sr-only"> {hot ? 'need you' : p === 'ship' ? 'to ship' : 'open'}</span></span>}
        </a>)}
        {onCoder && <CoderSwitch simple={simple} onCoder={onCoder} className="nav-more-coder" />}
      </div></>, document.body)}
      {help && createPortal(<Help findKey={findKey} simple={simple} onClose={() => setHelp(false)} />, document.body)}
    </nav>
  )
}

const MODES: [Page, string, string][] = [['map-board', 'Agents', 'Agents'], ['map-flow', 'Code', 'Code'], ['map-memory', 'Memory', 'Memory']]

/**
 * Back plus the Agents / Code / Memory switch. The map views are modal dialogs, so the bar is portaled
 * into the open one; outside it, it would be inert.
 */
export function MapBar({ page, go, onBack }: { page: Page; go: (p: Page) => void; onBack: () => void }) {
  const label = MODES.find(m => m[0] === page)?.[2]
  const [host, setHost] = useState<HTMLElement | null>(null)
  useEffect(() => {
    setHost(null)
    const find = () => setHost(document.querySelector<HTMLElement>(`dialog[open][aria-label="${label}"]`))
    // The map dialogs open with showModal, which sets open; watching only that skips every other DOM change.
    // Keeps watching: Memory's Map and Notebook each mount their own dialog.
    const mo = new MutationObserver(find)
    mo.observe(document.body, { subtree: true, attributeFilter: ['open'] })
    find()
    return () => mo.disconnect()
  }, [label])
  if (!host) return null
  return createPortal(
    <div className="map-bar">
      <button type="button" className="map-back" onClick={onBack}>
        <svg aria-hidden width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10 3 5 8l5 5" /></svg>Back
      </button>
      <div className="map-modes" role="group" aria-label="Map">
        {MODES.map(([p, word]) => <button key={p} type="button" aria-pressed={p === page} onClick={() => go(p)}>{word}</button>)}
      </div>
    </div>,
    host,
  )
}
