'use client'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { HubState } from '@/lib/hub-types'
import type { Page } from '@/lib/route'
import type { HubCommand } from '@/lib/vscode-bridge'
import { Chip, FolderActions, Ico, NewFolder, Note, OrganizeBar, Report, Row, useArrows, useDrop } from './research-parts'
import { ALL, ARCHIVED, announced, baseName, filtered, folderOf, keyOf, names, pick, projectsOf, set, setSender, st, UNFILED, unseen, useLib, type St } from './research-state'
import { liveDrafts } from '@/lib/research-draft'
import { DraftReader, DraftRow } from './research-live'
import { budgetOf } from '@/lib/research-budget'
import './research-library.css'
import './research-parts.css'

export type { ResearchItem } from './research-state'

// Reports newer than this page load toast; older unseen ones only wait in the list.
const LOADED = Date.now()
const TOAST_MS = 6000
const isAdded = (r: NonNullable<HubState['research']>[number]) => !!r.added && r.added.at > r.at

export const useResearchUnseen = () => { const s = useLib(); return s.items.filter(r => !r.archived && unseen(s, r)).length }

/** Feeds the store and shows the toast for a new report, or for one that Ask more added to. Mount once in the shell. */
export function ResearchSignal({ items, folders, send, demo, go, page }: { items: HubState['research']; folders: HubState['researchFolders']; send?: (c: HubCommand) => void; demo?: boolean; go: (p: Page) => void; page: Page }) {
  const s = useLib()
  const [hovered, setHovered] = useState(false), [focused, setFocused] = useState(false)
  const timer = useRef<{ id?: string; remaining: number }>({ remaining: TOAST_MS })
  setSender(send)
  useEffect(() => {
    const list = items ?? []
    const fresh = list.find(r => !r.seen && !announced.has(keyOf(r)) && (demo || Math.max(r.at, r.added?.at ?? 0) > LOADED))
    if (fresh) announced.add(keyOf(fresh))
    // A report moved to another folder comes back under a new id.
    const was = st.items.find(r => r.id === st.sel), moved = was && list.find(r => r.sessionId === was.sessionId && r.at === was.at)?.id
    set({ items: list, folders, sel: st.sel && list.some(r => r.id === st.sel) ? st.sel : moved ?? (st.items.length ? undefined : list.find(r => !r.archived)?.id), ready: true, toast: fresh ? fresh.id : st.toast })
  }, [items, folders, demo])
  const toast = s.toast
  useEffect(() => {
    // a closed toast unmounts its buttons without blur or mouseleave, so the next one starts unpaused
    if (!toast) { timer.current = { remaining: TOAST_MS }; setHovered(false); setFocused(false); return }
    if (timer.current.id !== toast) timer.current = { id: toast, remaining: TOAST_MS }
    if (hovered || focused) return
    const started = Date.now()
    const t = setTimeout(() => set({ toast: undefined }), timer.current.remaining)
    return () => {
      clearTimeout(t)
      if (timer.current.id === toast) timer.current.remaining = Math.max(0, timer.current.remaining - (Date.now() - started))
    }
  }, [toast, hovered, focused])
  // opening Research counts as seeing it, so the toast does not come back on the next page
  useEffect(() => { if (page === 'research' && toast) set({ toast: undefined }) }, [page, toast])
  const r = s.items.find(x => x.id === s.toast)
  const view = () => {
    if (!r) return
    pick(r.id)
    set({ toast: undefined })
    go('research')
  }
  return (
    <div className="rl-toast-host" role="status" aria-live="polite" onPointerEnter={e => { if (e.pointerType === 'mouse') setHovered(true) }} onPointerLeave={() => setHovered(false)} onFocusCapture={() => setFocused(true)} onBlurCapture={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false) }}>
      {r && page !== 'research' && <div className="rl-toast" key={keyOf(r)}>
        <span className="rl-toast-mark" aria-hidden><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8.5 6.5 12 13 4.5" /></svg></span>
        <div className="rl-toast-text">
          <strong>{isAdded(r) ? 'Added to your report' : 'Research finished'}</strong>
          <span>{r.question}</span>
          <small><Chip project={r.project} />{r.sources} sources</small>
        </div>
        <div className="rl-toast-acts">
          <button type="button" className="rl-btn is-primary" onClick={view}>View</button>
          <button type="button" className="rl-btn is-ghost" aria-label="Dismiss" onClick={() => set({ toast: undefined })}>
            <svg aria-hidden width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg>
          </button>
        </div>
      </div>}
    </div>
  )
}

function RailItem({ id, name, count, fresh, on, onPick, real, s }: { id: string; name: string; count: number; fresh: number; on: boolean; onPick: () => void; real: boolean; s: St }) {
  const [drop, over] = useDrop(real ? name : undefined)
  const droppable = real || id === UNFILED
  return (
    <li className="rl-rail-item" data-over={over || undefined} data-drag={s.drag && droppable ? '' : undefined} {...(droppable ? drop : {})}>
      <button type="button" className="rl-rail-btn" aria-current={on ? 'true' : undefined} onClick={onPick}>
        {real ? Ico.folder : id === ARCHIVED ? Ico.archive : Ico.tray}<span className="rl-rail-name" title={name}>{name}</span>
        {fresh > 0 && <span className="rl-new"><span className="sr-only">{fresh} new</span></span>}
        <span className="rl-count">{count}</span>
      </button>
      {real && <FolderActions name={name} count={count} />}
    </li>
  )
}

/** Folder rail, report list and reader, like a mail app. Narrow containers show one pane at a time. */
export function ResearchLibrary({ onChat, hub }: { onChat?: (sessionId: string) => void; hub?: HubState }) {
  const s = useLib()
  const at = s.at
  const drafts = useMemo(() => (hub ? liveDrafts(hub) : []), [hub])
  // The newest draft is open until a report is picked (null); a picked draft stays open while it runs.
  const pinned = s.live
  const setPinned = (live: string | null) => set({ live })
  const liveId = pinned === undefined ? drafts[0]?.sessionId : drafts.find(d => d.sessionId === pinned)?.sessionId
  const live = drafts.find(d => d.sessionId === liveId)
  const wasLive = useRef<string | undefined>(undefined)
  useEffect(() => {
    // A draft that just ended hands over to its saved report.
    const ended = wasLive.current && !liveId ? s.items.find(r => r.sessionId === wasLive.current) : undefined
    wasLive.current = liveId
    if (ended) { setPinned(null); pick(ended.id) }
  }, [liveId, s.items])
  const [step, setStep] = useState<'rail' | 'list' | 'reader'>('list')
  const [railRef, railKeys] = useArrows('.rl-rail-btn')
  const [listRef, listKeys] = useArrows('button.rl-row')
  // One pane at a time scrolls the document: a report opens at its top, and Back returns to the same place in the list.
  const listY = useRef(0), main = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    main.current?.scrollTo(0, 0)
    window.scrollTo(0, step === 'list' ? listY.current : 0)
  }, [step, s.sel])
  if (!s.ready) return null
  const flat = !s.folders
  const kept = filtered(s)
  const shown = kept.filter(r => !r.archived), archived = kept.filter(r => r.archived)
  const real = names(s)
  const inAt = (k: string) => k === ARCHIVED ? archived : k === ALL ? shown : k === UNFILED ? shown.filter(r => !folderOf(s, r)) : shown.filter(r => folderOf(s, r) === k)
  const view = at === UNFILED || at === ARCHIVED || real.includes(at) ? at : ALL
  const list = flat ? shown : inAt(view)
  const sel = s.items.find(r => r.id === s.sel)
  const title = flat || view === ALL ? 'All reports' : view === UNFILED ? 'Unfiled' : view === ARCHIVED ? 'Archived' : view
  const rails = [{ id: ALL, name: 'All reports', real: false }, ...real.map(n => ({ id: n, name: n, real: true })), { id: UNFILED, name: 'Unfiled', real: false }, ...(archived.length || view === ARCHIVED ? [{ id: ARCHIVED, name: 'Archived', real: false }] : [])]
  const projects = projectsOf(s)
  return (
    <div className="rl" data-step={step} data-flat={flat || undefined}>
      {!flat && <nav className="rl-rail" aria-label="Folders">
        <div className="rl-rail-scroll" ref={railRef as React.RefObject<HTMLDivElement>} onKeyDown={railKeys}>
          <ul>
            {rails.map(x => <RailItem key={x.id} id={x.id} name={x.name} real={x.real} s={s} count={inAt(x.id).length} fresh={inAt(x.id).filter(r => unseen(s, r)).length} on={view === x.id} onPick={() => { set({ at: x.id }); setStep('list') }} />)}
          </ul>
          {!real.length && <p className="rl-rail-empty">No folders yet. Make one, or let Smart organize sort your reports.</p>}
        </div>
        <div className="rl-rail-foot">
          <p className="rl-rail-path">{Ico.folder}<span>Saved as Markdown in <code>~/Documents/Research</code></span></p>
          <NewFolder className="rl-newf" />
          <OrganizeBar />
        </div>
      </nav>}
      <div className="rl-pane" ref={listRef as React.RefObject<HTMLDivElement>} onKeyDown={listKeys}>
        {!flat && <button type="button" className="rl-back" onClick={() => setStep('rail')}>{Ico.back}Folders</button>}
        <div className="rl-pane-head">
          <h2 title={title}>{title}</h2><span>{list.length}</span>
          <label className="rl-proj"><span className="sr-only">Project</span>
            <select value={s.filter} onChange={e => set({ filter: e.target.value })}>
              <option value="all">All projects</option>
              {projects.map(p => <option key={p} value={p}>{baseName(p)}</option>)}
              <option value="general">General</option>
            </select>
          </label>
        </div>
        <Note s={s} />
        <ul className="rl-list">
          {drafts.map(d => <DraftRow key={d.sessionId} d={d} on={d.sessionId === liveId} onPick={() => { listY.current = window.scrollY; setPinned(d.sessionId); setStep('reader') }} />)}
          {list.map(r => <Row key={r.id} r={r} s={s} current={live ? false : undefined} showFolder={!flat && view === ALL} onPick={() => { listY.current = window.scrollY; setPinned(null); pick(r.id); setStep('reader') }} />)}
        </ul>
        {!list.length && !drafts.length && <p className="rl-empty">{view === ARCHIVED ? 'Nothing archived.' : shown.length ? 'Nothing in this folder yet. Drag a report onto it or use Move.' : 'No research here yet. Ask a chat to research something and the report lands here.'}</p>}
      </div>
      <div className="rl-main" ref={main}>
        {live ? <DraftReader key={live.sessionId} d={live} hub={hub} budget={hub ? budgetOf(hub, live.sessionId) : undefined} onChat={onChat} onBack={() => setStep('list')} backLabel={title} />
          : sel ? <Report key={sel.id} r={sel} onChat={onChat} onBack={() => setStep('list')} backLabel={title} siblings={list.map(r => r.id)} /> : <p className="rl-empty">Pick a report.</p>}
      </div>
    </div>
  )
}

/** The Research page, in the left rail (Coder and Simple views). */
export function ResearchPage({ onChat, hub }: { onChat?: (sessionId: string) => void; hub?: HubState }) {
  return <div className="rl-page"><ResearchLibrary onChat={onChat} hub={hub} /></div>
}
