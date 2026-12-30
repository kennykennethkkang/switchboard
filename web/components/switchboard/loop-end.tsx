'use client'
import { useId, useState } from 'react'
import type { LoopEnd } from '@/lib/hub-types'
import { endCounts, endFacts, endTitle, NO_LIST } from '@/lib/loop-end'
import './loop-end.css'

type Props = { ends: LoopEnd[]; onOpen: (id: string) => void; onSeen: (id: string) => void }

function Items({ e }: { e: LoopEnd }) {
  const lists = [['Kept', e.items.filter(i => i.kept)], ['Taken back', e.items.filter(i => !i.kept)]] as const
  return <>
    {lists.map(([title, items]) => items.length > 0 && <div key={title} className="le-part" data-part={title === 'Kept' ? 'kept' : 'back'}>
      <h3>{title} <span>{items.length}</span></h3>
      <ul>{items.map((i, n) => <li key={n}><span>{i.text}</span>{i.check && <small>{i.check}</small>}</li>)}</ul>
    </div>)}
    {e.checks && <div className="le-part" data-part="checks"><h3>Checks</h3><p>{e.checks}</p></div>}
  </>
}

const Waits = ({ e }: { e: LoopEnd }) => e.you.length > 0 && <div className="le-part" data-part="you">
  <h3>Waits for you <span>{e.you.length}</span></h3>
  <ul>{e.you.map((t, n) => <li key={n}><span>{t}</span></li>)}</ul>
</div>

function End({ e, onOpen, onSeen }: { e: LoopEnd } & Omit<Props, 'ends'>) {
  const [open, setOpen] = useState(false)
  const more = useId()
  const { done, you } = endCounts(e)
  return <section className="loop-end" aria-label={`${endTitle(e)}: ${e.name}`}>
    <header className="le-head">
      <div className="le-line">
        <h2>{endTitle(e)}</h2>
        <span className="le-name">{e.name}</span>
        <span className="le-sum">{done}{done && you && ', '}{you && <b className="le-you">{you}</b>}{!done && !you && NO_LIST}</span>
      </div>
      <div className="le-acts">
        <button type="button" className="hub-btn sm" aria-expanded={open} aria-controls={open ? more : undefined} aria-label={`${open ? 'Hide' : 'Show'} details: ${e.name}`} onClick={() => setOpen(o => !o)}>{open ? 'Hide' : 'Show'}</button>
        <button type="button" className="hub-btn sm" aria-label={`Open chat: ${e.name}`} onClick={() => onOpen(e.sessionId)}>Open chat</button>
        <button type="button" className="hub-btn sm primary" aria-label={`Got it: ${e.name}`} onClick={() => onSeen(e.id)}>Got it</button>
      </div>
    </header>
    {open && <div id={more} className="le-more">
      <p className="le-facts">{endFacts(e).join(' · ')}</p>
      <Waits e={e} />
      {(e.items.length > 0 || e.checks) && <div className="le-body"><Items e={e} /></div>}
    </div>}
  </section>
}

/** One folded line each: the counts, and what waits for you. */
export function LoopEnds({ ends, ...on }: Props) {
  return <>{ends.map(e => <End key={e.id} e={e} {...on} />)}</>
}
