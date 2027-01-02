'use client'
// The questions of an item, each with its answers as buttons. A pick is kept at once.
import { useEffect, useId, useRef, useState } from 'react'
import type { TodoItem } from '@/lib/hub-types'
import { ANSWER_MAX, asksOf, type AskRow } from '@/lib/plan-asks'
import './plan-asks.css'

type Pick = (a?: string) => void

/** Your own words, kept half a second after the last key and when the box goes: the next press may be Start. */
export function OwnWords({ q, was = '', onPick }: { q: string; was?: string; onPick: Pick }) {
  const [text, setText] = useState(was), kept = useRef(was), now = useRef({ text, onPick })
  now.current = { text, onPick }
  const [keep] = useState(() => () => { const a = now.current.text.trim(); if (a !== kept.current) { kept.current = a; now.current.onPick(a || undefined) } })
  useEffect(() => { const t = setTimeout(keep, 500); return () => clearTimeout(t) }, [text, keep])
  useEffect(() => keep, [keep])
  return <input className="hub-todo-edit paq-own" autoFocus={!was} aria-label={`Your answer: ${q}`} placeholder="Your answer" maxLength={ANSWER_MAX} value={text} onChange={e => setText(e.target.value)} onBlur={keep} />
}

function AskOne({ x, onPick }: { x: AskRow; onPick: Pick }) {
  const id = useId(), [sent, setSent] = useState<{ a?: string }>(), [typing, setTyping] = useState(false)
  const a = sent ? sent.a : x.a, mine = a !== undefined && !x.options.includes(a), own = typing || mine
  // A press shows at once; the list has it a moment later, or never when it was refused.
  useEffect(() => {
    if (!sent) return
    if (sent.a === x.a) return setSent(undefined)
    const t = setTimeout(() => setSent(undefined), 4000); return () => clearTimeout(t)
  }, [sent, x.a])
  const pick: Pick = next => { if (next !== a) { setSent({ a: next }); onPick(next) } }
  const choose: Pick = next => { setTyping(false); pick(next) }
  return <div className="paq" role="group" aria-labelledby={id}>
    <p id={id} className="paq-q">{x.q}</p>
    <div className="paq-picks">
      {x.options.map(o => <button key={o} type="button" className="paq-pick" aria-pressed={!own && a === o} onClick={() => choose(o)}>{o}{o === x.best && <span className="paq-best">Suggested</span>}</button>)}
      <button type="button" className="paq-pick" aria-pressed={!own && a === undefined} onClick={() => choose()}>You decide</button>
      <button type="button" className="paq-pick" aria-pressed={own} onClick={() => setTyping(true)}>Something else</button>
    </div>
    {own && <OwnWords q={x.q} was={mine ? a : undefined} onPick={pick} />}
  </div>
}

export function Asks({ t, onPick }: { t: TodoItem; onPick: (q: string, a?: string) => void }) {
  return <div className="paq-item">
    {asksOf(t).map(x => <AskOne key={x.q} x={x} onPick={a => onPick(x.q, a)} />)}
  </div>
}
