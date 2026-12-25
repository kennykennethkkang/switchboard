'use client'
import { useState } from 'react'
import type { LoopEnd } from '@/lib/hub-types'
import { endFacts, endSum, endTitle } from '@/lib/loop-end'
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

const Acts = ({ e, onOpen, onSeen }: { e: LoopEnd } & Omit<Props, 'ends'>) => <div className="le-acts">
  <button type="button" className="hub-btn sm" aria-label={`Open chat: ${e.name}`} onClick={() => onOpen(e.sessionId)}>Open chat</button>
  <button type="button" className="hub-btn sm primary" aria-label={`Got it: ${e.name}`} onClick={() => onSeen(e.id)}>Got it</button>
</div>

/** One line with the counts and what waits for you; the changes are open on a wide screen and folded on a phone. */
export function LoopEnds({ ends, ...on }: Props) {
  const [open] = useState(() => typeof matchMedia !== 'undefined' && !matchMedia('(max-width: 760px)').matches)
  return <>{ends.map(e => <section key={e.id} className="loop-end" aria-label={`${endTitle(e)}: ${e.name}`}>
    <header className="le-head"><div><h2>{endTitle(e)}</h2><p>{e.name} · {endFacts(e).join(' · ')}</p></div><Acts e={e} {...on} /></header>
    <p className="le-sum">{endSum(e)}</p>
    <Waits e={e} />
    {(e.items.length > 0 || e.checks) && <details open={open}><summary>What it changed</summary><div className="le-body"><Items e={e} /></div></details>}
  </section>)}</>
}
