'use client'
// An Autopilot run on its chat page: what it does now, what it has done, and after the end a review of each kept change.
import { useId, useRef, useState } from 'react'
import type { LoopEnd, LoopItem } from '@/lib/hub-types'
import { endCounts, endFacts, endTitle } from '@/lib/loop-end'
import { onMac } from '@/lib/mac-only'
import { vscodeBridge } from '@/lib/vscode-bridge'
import { changeText, type Report } from '@/lib/run-report'
import './loop-end.css'
import './run-report.css'

type Review = NonNullable<LoopItem['review']>
const SAID: Record<Review, string> = { good: 'You said it looks good', change: 'You asked for a change' }

function Item({ item, onReview, onSend, sendText }: { item: LoopItem; onReview?: (r: Review) => void; onSend?: (text: string) => void; sendText: string }) {
  const [text, setText] = useState<string>()
  const ask = useRef<HTMLButtonElement>(null), id = useId()
  const close = () => { setText(undefined); requestAnimationFrame(() => ask.current?.focus()) }
  const send = () => { if (!text?.trim()) return; onSend?.(changeText(item, text)); onReview?.('change'); close() }
  return <li>
    <span>{item.text}</span>
    {item.check && <small>{item.check}</small>}
    {item.see && <small>See: {/^https?:\/\//.test(item.see) && (vscodeBridge?.isVSCode || onMac() || !/\/\/(localhost|127\.)/.test(item.see)) ? <a href={item.see} target="_blank" rel="noreferrer">{item.see}</a> : `${item.see}${/^https?:/.test(item.see) ? ' (on the Mac)' : ''}`}</small>}
    {onReview && item.kept && <div className="rr-acts">
      {item.review && <small role="status">{SAID[item.review]}</small>}
      {!item.review && <button type="button" className="hub-btn sm" aria-label={`Looks good: ${item.text}`} onClick={() => { onReview('good'); ask.current?.focus() }}>Looks good</button>}
      {onSend && <button ref={ask} type="button" className="hub-btn sm" aria-expanded={text !== undefined} aria-label={`Ask for a change: ${item.text}`} onClick={() => setText(text === undefined ? '' : undefined)}>Ask for a change</button>}
    </div>}
    {text !== undefined && <form className="rr-ask" onSubmit={e => { e.preventDefault(); send() }} onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); close() } }}>
      <label htmlFor={id}>What should change?</label>
      <textarea id={id} rows={2} autoFocus value={text} maxLength={2000} onChange={e => setText(e.target.value)} />
      <span className="rr-acts"><button type="submit" className="hub-btn sm primary" disabled={!text.trim()}>{sendText}</button><button type="button" className="hub-btn sm" onClick={close}>Cancel</button></span>
    </form>}
  </li>
}

/** agents: "3 agents running". sendText: what sending a change does, since a closed chat gets a new one. */
export function RunReport({ run, left, late, end, agents, title, onReview, onSend, sendText = 'Send to chat' }: Report & { agents?: string; /** Over a past run: its chat. */ title?: string; onReview?: (n: number, review: Review) => void; onSend?: (text: string) => void; sendText?: string }) {
  const id = useId(), of = end ?? run
  const rows = (of?.items ?? []).map((item, n) => ({ item, n }))
  // The newest first while it runs.
  if (!end) rows.reverse()
  const kept = rows.filter(r => r.item.kept), back = rows.filter(r => !r.item.kept)
  const open = kept.filter(r => !r.item.review).length
  const list = (part: string, name: string, of: typeof rows) => of.length > 0 && <div className="le-part" data-part={part}>
    <h4>{name} <span>{of.length}</span></h4>
    <ul>{of.map(({ item, n }) => <Item key={n} item={item} sendText={sendText} onSend={onSend} onReview={end && onReview && (r => onReview(n, r))} />)}</ul>
  </div>
  return <section className="cp-panel rr" aria-labelledby={id}>
    <h3 id={id} className="cp-h"><span>{end ? endTitle(end) : 'Autopilot at work'}</span><small>{end ? endFacts(end).join(' · ') : [run?.rounds && `round ${run.rounds}`, left].filter(Boolean).join(' · ')}</small></h3>
    {title && <p className="rr-sum">{title}</p>}
    {!end && <div className="rr-now"><b>Now</b><p><span role="status">{run?.now ?? (late ? 'It has not said what it works on. The agents and tool calls below show it.' : 'Picking its first item.')}</span>{agents && <small>{agents}</small>}</p></div>}
    {of && <p className="rr-sum">{rows.length ? Object.values(endCounts(of)).filter(Boolean).join(', ') : 'No finished item yet'}.{end && onReview && open > 0 ? ` ${open} to look at.` : ''}</p>}
    {of && of.you.length > 0 && <div className="le-part" data-part="you"><h4>Waits for you <span>{of.you.length}</span></h4><ul>{of.you.map((t, n) => <li key={n}><span>{t}</span></li>)}</ul></div>}
    {list('kept', end ? 'Kept' : 'Done so far', kept)}
    {list('back', 'Taken back', back)}
    {of?.checks && <div className="le-part"><h4>Checks</h4><p>{of.checks}</p></div>}
  </section>
}

/** Under History: every ended run still kept, closed chats too. */
export function PastRuns({ ends, live, onReview, onSend }: { ends: LoopEnd[]; live: (id: string) => boolean; onReview: (id: string, n: number, review: Review) => void; onSend: (e: LoopEnd, text: string) => void }) {
  if (!ends.length) return null
  return <details className="cp-fold rr-past">
    <summary>Past runs ({ends.length})</summary>
    {ends.map(e => <RunReport key={e.id} end={e} title={e.name} sendText={live(e.sessionId) ? undefined : 'Send to a new chat'} onReview={(n, r) => onReview(e.id, n, r)} onSend={t => onSend(e, t)} />)}
  </details>
}
