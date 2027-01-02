'use client'
// Home: what happened while he was away.
import { useEffect, useRef, useState } from 'react'
import { clockOf, type AwayView, type Line } from '@/lib/away'
import { formatDuration } from '@/lib/duration'
import { Mark } from './notices'
import './notices.css'
import './away-card.css'

const MOST = 5
const SAY = { stopped: 'Stopped', finished: 'Finished', other: '' }

type Props = {
  view: AwayView
  /** How many things wait in the queue. */
  needs: number
  /** What a press on the line does; none when there is nowhere to go. */
  word: (l: Line) => string | undefined
  onOpen: (l: Line) => void
  onNeeds: () => void
  onDone: () => void
  /** On screen or not: the phone's floating New chat would lie over the lines. */
  onSeen: (on: boolean) => void
}

/** One event: the whole line opens it. */
function Row({ l, now, word, onOpen }: { l: Line; now: number; word?: string; onOpen: () => void }) {
  const body = <>
    <Mark n={l} />
    <span className="aw-body">
      <span className="aw-name"><b>{SAY[l.what] && <span className="sr-only">{SAY[l.what]}: </span>}{l.title}</b> <small>{[l.project !== l.title && l.project, clockOf(l.when, now)].filter(Boolean).join(' · ')}</small></span>
      <span className="aw-text" title={[l.text, l.fact].filter(Boolean).join(' · ')}>{l.text}{l.fact && <em> · {l.fact}</em>}</span>
    </span>
    {word && <><span className="sr-only">{word}</span><i className="aw-go" aria-hidden>›</i></>}
  </>
  return word ? <button type="button" className="aw-row" onClick={onOpen}>{body}</button> : <div className="aw-row">{body}</div>
}

export function AwayCard({ view, needs, word, onOpen, onNeeds, onDone, onSeen }: Props) {
  const [all, setAll] = useState(false), card = useRef<HTMLElement>(null)
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => onSeen(e.isIntersecting))
    o.observe(card.current!)
    return () => { o.disconnect(); onSeen(false) }
  }, [onSeen])
  const more = view.lines.length - MOST, now = Date.now()
  return (
    <section ref={card} className="aw" aria-labelledby="aw-title">
      <header className="aw-head">
        <h2 id="aw-title">While you were away, <span>{formatDuration(view.gone, 'gone')}</span> <small>since {clockOf(view.from, now)}</small></h2>
        <button type="button" className="hub-btn sm" onClick={() => { document.getElementById('hub-main')?.focus({ preventScroll: true }); onDone() }}>Got it</button>
      </header>
      <ul role="list" className="aw-rows">{view.lines.slice(0, all ? undefined : MOST).map(l => <li key={l.id} data-what={l.what}><Row l={l} now={now} word={word(l)} onOpen={() => onOpen(l)} /></li>)}</ul>
      {(needs > 0 || more > 0) && <footer className="aw-foot">
        {needs > 0 && <button type="button" className="aw-link" data-need onClick={onNeeds}><b>{needs}</b> {needs === 1 ? 'needs' : 'need'} you <span aria-hidden>›</span></button>}
        {more > 0 && <button type="button" className="aw-link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show less' : `and ${more} more`}</button>}
      </footer>}
    </section>
  )
}
