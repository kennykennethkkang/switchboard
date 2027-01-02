'use client'
// Tidy runs on its own: once typing pauses it cleans the text in the background, and Send takes that version.
// The box is never rewritten; the line under it shows what will go, with Send as typed to keep your words, or Use the tidy version when Tidy held one back.
import { useEffect, useId, useRef, useState } from 'react'
import type { Tidied } from '../../../extension/src/hub/tidy'
import type { LoopMode } from '@/lib/loop'
import { offOnce, tidyLine, tidyWorth } from '@/lib/tidy-auto'

export type Tidy = (text: string) => Promise<Tidied>
/** Saves what a word means; an empty meaning means never ask again. */
export type Learn = (word: string, means: string) => void

// Undefined in a private window that keeps nothing.
const kept = () => { try { return window.localStorage } catch { return undefined } }
const PAUSE_MS = 1500
// Send waits this long for a Tidy still running, then goes as typed. Tests showed Tidy reads clearer but no better plans, so a long wait is not worth it.
const WAIT_MS = 3000
/** New chat waits this long when the words may ask for a loop: a wrong one runs for hours. */
export const LOOP_WAIT_MS = 12_000

const lineStyle = { margin: 0, display: 'flex', flexWrap: 'wrap', gap: '4px 10px', alignItems: 'center', fontSize: 13, color: 'var(--hub-ash)' } as const
const field = { font: 'inherit', padding: '4px 8px', borderRadius: 6, minWidth: 0, flex: '1 1 160px', background: 'var(--hub-canvas)', color: 'var(--hub-ink)', border: '1px solid var(--hub-hair)' } as const

export function useTidy(text: string, tidy?: Tidy, learn?: Learn) {
  const [ready, setReady] = useState<Tidied & { for: string }>()
  // What Kenneth pressed for a text: send it as typed, or take the version Tidy held back.
  const [pick, setPick] = useState<{ for: string; as: 'typed' | 'tidy' }>()
  const [busy, setBusy] = useState(false)
  // Words Tidy could not place, asked until answered or skipped; they outlive the message that raised them.
  const [asks, setAsks] = useState<string[]>([])
  const [means, setMeans] = useState('')
  const id = useId()
  // Kept outside state too: Start reads it right after final, before a render.
  const seen = useRef<{ for: string; loop?: LoopMode }>(undefined)
  const pending = useRef<{ for: string; p: Promise<Tidied | undefined> }>(undefined)
  const on = !!tidy
  const start = (t: string) => {
    if (pending.current?.for === t) return pending.current.p
    const p = tidy!(t).catch(() => undefined).then(got => {
      const r = got && offOnce(got, kept())
      if (r) {
        seen.current = { for: t, loop: r.loop }
        setReady({ ...r, for: t })
        if (r.unknown?.length) setAsks(a => [...new Set([...a, ...r.unknown!])].slice(0, 3))
      }
      return r
    })
    pending.current = { for: t, p }
    return p
  }
  useEffect(() => {
    if (!on || !tidyWorth(text) || ready?.for === text) return
    const id = setTimeout(() => void start(text), PAUSE_MS)
    return () => clearTimeout(id)
  }, [text, on]) // eslint-disable-line react-hooks/exhaustive-deps
  /** The text to send: Tidy's version of t, or t itself when Tidy is off, kept, slow or failed. */
  const final = async (t: string, ms = WAIT_MS): Promise<string> => {
    const as = pick?.for === t ? pick.as : undefined
    if (!on || !tidyWorth(t) || as === 'typed') return t
    if (ready?.for === t) return tidyLine(t, ready, as).send
    setBusy(true)
    const r = await Promise.race([start(t), new Promise<undefined>(done => setTimeout(done, ms))])
    setBusy(false)
    return r?.text ?? t
  }
  const now = ready?.for === text ? ready : undefined
  const does = on && text.trim() ? tidyLine(text, now, pick?.for === text ? pick.as : undefined) : undefined
  const say = does && (busy ? 'Tidying, then sending' : does.say)
  const act = does?.act && !busy && (does.act === 'again'
    ? <button type="button" className="hub-btn sm hub-tidy" onClick={() => setPick(undefined)}>Tidy it</button>
    : does.act === 'tidy' ? <button type="button" className="hub-btn sm hub-tidy" onClick={() => setPick({ for: text, as: 'tidy' })} title={now?.offer}>Use the tidy version</button>
    : <button type="button" className="hub-btn sm hub-tidy" onClick={() => setPick({ for: text, as: 'typed' })} title="Sends your words exactly as you typed them">Send as typed</button>)
  const word = asks[0]
  const answer = (m: string) => { learn?.(word, m); setAsks(a => a.slice(1)); setMeans('') }
  const ask = on && learn && word && (
    // A group, not a form: it sits inside the message box's own form.
    <div role="group" aria-label="Teach Tidy a word" className="hub-tidy-ask" style={lineStyle}>
      <label htmlFor={id} style={{ color: 'var(--hub-body)' }}>What does <b style={{ fontWeight: 500, color: 'var(--hub-ink)' }}>{word}</b> mean? Tidy and Claude will remember.</label>
      <input id={id} style={field} value={means} maxLength={200} placeholder="A few words"
        onChange={e => setMeans(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); if (means.trim()) answer(means.trim()) } }} />
      <button type="button" className="hub-btn sm" disabled={!means.trim()} onClick={() => answer(means.trim())}>Save</button>
      <button type="button" className="hub-btn sm" onClick={() => answer('')}>Skip</button>
    </div>
  )
  // The boxes with no status line of their own show this one under the text.
  const line = (say || ask) && <>
    {say && <p role="status" className="hub-tidy-line" title={say} style={{ ...lineStyle, minWidth: 0 }}>
      <span style={{ minWidth: 0, flex: '0 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{say}</span>{act}</p>}
    {ask}
  </>
  /** How Tidy read t: the loop it asks for, undefined until the answer is in. */
  const loopFor = (t: string) => (seen.current?.for === t ? seen.current.loop : undefined)
  return { say, act, ask, line, busy, final, loop: now?.loop, loopFor }
}
