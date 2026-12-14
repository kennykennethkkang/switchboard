'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { answerBlocks, citations } from '@/lib/research'
import { sectionsOf, TIMES, type LiveDraft, type Minutes } from '@/lib/research-draft'
import type { Budget } from '@/lib/research-budget'
import type { HubState } from '@/lib/hub-types'
import { Ico, Prose } from './research-parts'
import { ResearchFeed } from './research-panel'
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
        <span className="rl-row-meta"><span className="rl-live-tag is-inline"><span className="rl-live-dot" aria-hidden />{d.text ? 'Writing' : 'Researching'}</span><span>{d.now ? `${d.now.sources} pages read` : ago(d.at)}</span></span>
      </button>
    </li>
  )
}

/** Elapsed time against the budget, and when it should finish. */
function BudgetBar({ b }: { b: Budget }) {
  const now = useNow(15_000)
  const total = b.minutes * 60_000, used = Math.min(total, Math.max(0, total - (b.by - now)))
  const over = now > b.by
  const min = Math.floor(used / 60_000)
  return (
    <div className="rl-budget" data-over={over || undefined}>
      <div className="rl-budget-bar" role="progressbar" aria-label="Time budget" aria-valuemin={0} aria-valuemax={b.minutes} aria-valuenow={min} aria-valuetext={`${min} of ${b.minutes} minutes used`}><i style={{ width: `${(used / total) * 100}%` }} /></div>
      <p><span><b>{min}</b> of {b.minutes} min</span><span>{over ? 'Wrapping up' : <>Finishes by <b>{hhmm(b.by)}</b></>}</span></p>
    </div>
  )
}

/** A live run in the reader pane, where saved reports are read: its searches and pages, then the draft as it is written. */
export function DraftReader({ d, hub, onChat, onBack, backLabel, budget }: { d: LiveDraft; hub?: HubState; onChat?: (sessionId: string) => void; onBack?: () => void; backLabel: string; budget?: Budget }) {
  const s = stats(d)
  const writing = !!d.text
  return (
    <article className="rl-report rl-live-report" aria-labelledby={`rl-live-q-${d.sessionId}`}>
      {onBack && <button type="button" className="rl-back" onClick={onBack}>{Ico.back}{backLabel}</button>}
      {writing && <Heard text={d.text} />}
      <header className="rl-report-head">
        <p className="rl-kicker"><span className="rl-live-tag is-inline"><span className="rl-live-dot" aria-hidden />{writing ? 'Writing now' : 'Researching'}</span><span>{d.chat}</span></p>
        <h2 id={`rl-live-q-${d.sessionId}`}>{d.title}</h2>
        <div className="rl-stats">
          {s && <span className="rl-stat">{s}</span>}
          {onChat && <span className="rl-stats-acts"><button type="button" className="rl-btn" onClick={() => onChat(d.sessionId)}>Open chat</button></span>}
        </div>
        {budget && <BudgetBar b={budget} />}
        {d.now?.live && <p className="rl-live-doing"><i className="rl-spin" aria-hidden />{d.now.doing}</p>}
      </header>
      <ResearchFeed sessionId={d.sessionId} hub={hub} text={d.text} />
      {writing ? <DraftBody text={d.text} /> : <p className="rl-live-wait">Nothing written yet. The report types in here once the chat starts writing.</p>}
      <p className="rl-live-note">The finished report takes this place when the chat is done.</p>
    </article>
  )
}

const HINTS: Record<Minutes, string> = {
  5: 'A short answer from a few sources.',
  15: 'A full report from about a dozen sources.',
  30: 'Several researchers, about 25 sources.',
  60: 'The widest survey, with a second pass to fill gaps.',
}
const hhmm = (ms: number) => new Date(ms).toTimeString().slice(0, 5)

/** Re-renders every half minute so a clock line stays true. */
function useNow(every = 30_000) {
  const [now, set] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => set(Date.now()), every); return () => clearInterval(t) }, [every])
  return now
}

/** New research: how long the research may run. */
export function TimeChips({ value, onChange }: { value: Minutes; onChange: (m: Minutes) => void }) {
  const now = useNow()
  const keys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const i = TIMES.indexOf(value)
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? i - 1 : NaN
    if (Number.isNaN(to)) return
    e.preventDefault()
    const next = TIMES[(to + TIMES.length) % TIMES.length]
    onChange(next)
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-min="${next}"]`)?.focus()
  }
  return (
    <div className="rl-time">
      <span className="rl-time-label" id="rl-time-label">Research time</span>
      <div className="rl-time-chips" role="radiogroup" aria-labelledby="rl-time-label" onKeyDown={keys}>
        {TIMES.map(m => <button key={m} type="button" role="radio" data-min={m} aria-checked={value === m} tabIndex={value === m ? 0 : -1} onClick={() => onChange(m)}>{m} min</button>)}
      </div>
      <span className="rl-time-hint">{HINTS[value]}</span>
      <span className="rl-time-by" aria-live="polite">Finishes by <b>{hhmm(now + value * 60_000)}</b></span>
    </div>
  )
}
