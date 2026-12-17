'use client'
// Tidy in the message boxes: one model call cleans the typed text; Undo puts back the exact original.
import { useEffect, useRef, useState } from 'react'

export type Tidy = (text: string) => Promise<{ text: string; note?: string }>

/** at: the box text the message belongs to, so typing again clears it. undo: the text before Tidy. */
type Said = { at: string; say: string; undo?: string }

export function useTidy(text: string, setText: (v: string) => void, tidy?: Tidy) {
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<Said>()
  // tidy is undefined on the server (no bridge there), so the button waits for mount to avoid a hydration mismatch.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const now = useRef(text)
  now.current = text
  // Bumped on every change, so typing away and back to the same text still counts as an edit.
  const edits = useRef(0)
  useEffect(() => { edits.current++ }, [text])
  const run = async () => {
    const before = text, at = edits.current
    if (!tidy || busy || !before.trim()) return
    setBusy(true)
    setSaid(undefined)
    const got = await tidy(before).catch(() => undefined)
    setBusy(false)
    if (edits.current !== at) return setSaid({ at: now.current, say: 'Tidy skipped: the text changed while it ran.' })
    if (!got) return setSaid({ at: before, say: 'Tidy failed, your text is kept.' })
    const changed = got.text !== before
    if (changed) setText(got.text)
    setSaid({ at: got.text, say: got.note ?? (changed ? 'Tidied.' : 'Already tidy.'), undo: changed ? before : undefined })
  }
  const shown = said && said.at === text ? said : undefined
  const button = mounted && tidy && (
    <button type="button" className="hub-btn hub-tidy" disabled={busy || !text.trim()} onClick={run} aria-label="Tidy this message for Claude"
      title="Fixes typos, filler and repetition. Keeps paths, code and links as written.">{busy ? 'Tidying…' : 'Tidy'}</button>
  )
  const undo = shown?.undo
  const undoButton = undo !== undefined && <button type="button" className="hub-btn sm" onClick={e => { e.currentTarget.closest('form')?.querySelector('textarea')?.focus(); setText(undo); setSaid(undefined) }}>Undo</button>
  // The boxes with no status line of their own show this one under the text.
  const line = shown && <p role="status" style={{ margin: 0, display: 'flex', flexWrap: 'wrap', gap: '4px 10px', alignItems: 'center', fontSize: 13, color: 'var(--hub-ash)' }}>{shown.say}{undoButton}</p>
  return { button, say: shown?.say, undoButton, line }
}
