'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { answerBlocks, citations } from '@/lib/research'
import { DEPTHS, sectionsOf, type Depth, type LiveDraft } from '@/lib/research-draft'
import { Ico, Prose } from './research-parts'
import './research-live.css'

/** Types out text that arrived since the last render at a steady pace; reduced motion, a rewrite or the first paint show it at once. */
export function useReveal(text: string) {
  const [n, setN] = useState(text.length)
  const shown = useRef(text.length)
  const prev = useRef(text)
  useEffect(() => {
    const grew = text.startsWith(prev.current.slice(0, shown.current))
    prev.current = text
    if (!grew || text.length <= shown.current || matchMedia('(prefers-reduced-motion: reduce)').matches) { shown.current = text.length; setN(text.length); return }
    const from = shown.current, gap = text.length - from, t0 = performance.now()
    // About 120 characters a second, never longer than 1.6 s, so it keeps up with the next section.
    const dur = Math.min(1600, gap * 8)
    let raf = 0
    const step = (t: number) => {
      const v = from + Math.round(gap * Math.min(1, (t - t0) / dur))
      shown.current = v
      setN(v)
      if (v < text.length) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [text])
  return text.slice(0, n)
}

const ago = (at: number) => { const s = Math.max(0, Math.round((Date.now() - at) / 1000)); return s < 60 ? 'just now' : `${Math.round(s / 60)} min ago` }
const stats = (d: LiveDraft) => d.now ? `${d.now.searches} ${d.now.searches === 1 ? 'search' : 'searches'}, ${d.now.sources} ${d.now.sources === 1 ? 'page' : 'pages'} read` : undefined

/** Screen readers hear a new section, not every character. */
function Heard({ text }: { text: string }) {
  const n = sectionsOf(text)
  return <span className="sr-only" role="status" aria-live="polite">{n ? `Writing, ${n} ${n === 1 ? 'section' : 'sections'} so far` : 'Writing'}</span>
}

// Half-typed markdown would flash as stray marks: hold back an open **, a half citation and a line that is only a list or heading mark.
const settled = (s: string) => {
  const cut = (s.match(/\*\*/g) ?? []).length % 2 ? s.slice(0, s.lastIndexOf('**')) : s
  return cut.replace(/\s*\[\d*$/, '').replace(/\n\s*(#+|[-*]|\d+\.)?\s*$/, '')
}

/** The draft in report type, newest text typed in, with a caret after the last word. */
export function DraftBody({ text }: { text: string }) {
  const shown = settled(useReveal(text))
  const blocks = useMemo(() => answerBlocks(shown), [shown])
  const cites = useMemo(() => citations(text), [text])
  return <div className="rl-body rl-live-body" aria-busy="true"><Prose blocks={blocks} cites={cites} /></div>
}

/** The draft's row, pinned at the top of the report list. */
export function DraftRow({ d, on, onPick }: { d: LiveDraft; on: boolean; onPick: () => void }) {
  return (
    <li className="rl-li-row rl-live-li">
      <button type="button" className="rl-row rl-live-row" aria-current={on ? 'true' : undefined} onClick={onPick}>
        <span className="rl-row-q">{d.title}</span>
        <span className="rl-row-meta"><span className="rl-live-tag is-inline"><span className="rl-live-dot" aria-hidden />Writing</span><span>{d.now ? `${d.now.sources} pages read` : ago(d.at)}</span></span>
      </button>
    </li>
  )
}

/** The draft in the reader pane, where saved reports are read. */
export function DraftReader({ d, onChat, onBack, backLabel }: { d: LiveDraft; onChat?: (sessionId: string) => void; onBack?: () => void; backLabel: string }) {
  const s = stats(d)
  return (
    <article className="rl-report rl-live-report" aria-labelledby={`rl-live-q-${d.sessionId}`}>
      {onBack && <button type="button" className="rl-back" onClick={onBack}>{Ico.back}{backLabel}</button>}
      <Heard text={d.text} />
      <header className="rl-report-head">
        <p className="rl-kicker"><span className="rl-live-tag is-inline"><span className="rl-live-dot" aria-hidden />Writing now</span><span>{d.chat}</span></p>
        <h2 id={`rl-live-q-${d.sessionId}`}>{d.title}</h2>
        <div className="rl-stats">
          {s && <span className="rl-stat">{s}</span>}
          {onChat && <span className="rl-stats-acts"><button type="button" className="rl-btn" onClick={() => onChat(d.sessionId)}>Open chat</button></span>}
        </div>
        {d.now?.live && <p className="rl-live-doing"><i className="rl-spin" aria-hidden />{d.now.doing}</p>}
      </header>
      <DraftBody text={d.text} />
      <p className="rl-live-note">The finished report takes this place when the chat is done.</p>
    </article>
  )
}

/** New research: how far the research goes. */
export function DepthChips({ value, onChange }: { value: Depth; onChange: (d: Depth) => void }) {
  const hint = DEPTHS.find(([k]) => k === value)?.[2]
  const keys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const i = DEPTHS.findIndex(([k]) => k === value)
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? i - 1 : NaN
    if (Number.isNaN(to)) return
    e.preventDefault()
    const next = DEPTHS[(to + DEPTHS.length) % DEPTHS.length][0]
    onChange(next)
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-depth="${next}"]`)?.focus()
  }
  return (
    <div className="rl-depth">
      <span className="rl-depth-label" id="rl-depth-label">Depth</span>
      <div className="rl-depth-chips" role="radiogroup" aria-labelledby="rl-depth-label" onKeyDown={keys}>
        {DEPTHS.map(([k, name]) => <button key={k} type="button" role="radio" data-depth={k} aria-checked={value === k} tabIndex={value === k ? 0 : -1} onClick={() => onChange(k)}>{name}</button>)}
      </div>
      <span className="rl-depth-hint">{hint}</span>
    </div>
  )
}
