'use client'
// Start as a split button: the main press starts with the last pick (at first the gear's Auto pick per task), the arrow opens AI, model and effort.
import { useEffect, useId, useRef, useState } from 'react'
import { runFields, type RunPicks as Picks } from '@/lib/model-effort'
import { ModelEffort, lab } from './model-effort'
import { useDismiss } from './use-popover'
import type { RunPicks } from './todo-ops'

const key = (folder: string) => `switchboard.todo.start.${folder}`
type Saved = Picks & { ai?: 'codex' }
const AUTO: Saved = { auto: true }
// Every row of the project follows a pick saved on one of them.
const SAVED = 'tdx-start-saved'
// The last pick per project; none stored (or blocked storage) leaves it to the gear.
const read = (folder: string): Saved | undefined => {
  try { const v = JSON.parse(localStorage.getItem(key(folder)) ?? 'null'); return v && typeof v.auto === 'boolean' ? v : undefined } catch { return undefined }
}
const Caret = () => <svg aria-hidden width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 4l2.5 2.5L7.5 4" /></svg>

export function Start({ folder, codex, label, title, primary, onStart }: { folder: string; codex: boolean; label: string; title: string; primary?: boolean; onStart: (p: RunPicks) => void }) {
  const [open, setOpen] = useState(false), [v, setV] = useState<Saved>(AUTO), [mine, setMine] = useState(false)
  const wrap = useRef<HTMLSpanElement>(null), caret = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null), id = useId()
  const load = () => { const r = read(folder); setV(r ?? AUTO); setMine(!!r) }
  useEffect(() => { load(); addEventListener(SAVED, load); return () => removeEventListener(SAVED, load) }, [folder]) // eslint-disable-line react-hooks/exhaustive-deps
  // Closed without Start: the pick goes back to the saved one.
  const close = () => { setOpen(false); load() }
  useDismiss(open, wrap, close)
  // Escape or Cancel hand focus back to the arrow; a press outside leaves it where it went.
  const shut = () => { close(); caret.current?.focus() }
  useEffect(() => { if (open) pop.current?.querySelector<HTMLElement>('select, input, button')?.focus() }, [open])
  // With no pick of its own, auto stays off the command so the extension reads the gear's switch.
  const ai = codex && v.ai === 'codex' ? 'codex' : 'claude', f = runFields(v, ai)
  const go = (own = mine) => { const { auto, ...rest } = f; onStart({ ...(own ? { auto } : {}), ...rest, ...(ai === 'codex' ? { ai } : {}) }) }
  const begin = () => {
    try { localStorage.setItem(key(folder), JSON.stringify(v)); dispatchEvent(new Event(SAVED)) } catch { /* nothing stored */ }
    setMine(true); setOpen(false); go(true)
  }
  const how = [ai === 'codex' ? 'Codex' : '', f.auto ? 'Auto' : [f.model, f.effort, f.ultracode ? 'ultracode' : ''].filter(Boolean).join(' '), f.advisor ? `${f.advisor} advisor` : ''].filter(Boolean).join(', ')
  return <span ref={wrap} className="tdx-start" onKeyDown={e => { if (open && e.key === 'Escape') { e.stopPropagation(); shut() } }}>
    <button type="button" className={`hub-btn sm tdx-go${primary ? ' primary' : ''}`} aria-label={`${label}: ${title}`} onClick={() => go()}>{label}</button>
    <button ref={caret} type="button" className={`hub-btn sm tdx-arrow${primary ? ' primary' : ''}`} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      aria-label={`Choose ${codex ? 'AI, model' : 'model'} and effort for ${title}. Now ${how}`} title={`${codex ? 'AI, model' : 'Model'} and effort: ${how}`} onClick={() => (open ? close() : setOpen(true))}><Caret /></button>
    {open && <div ref={pop} id={id} role="dialog" aria-label="Start options" className="tdx-pop">
      {codex && <label style={{ ...lab, display: 'grid', gridTemplateColumns: '52px 1fr' }}>AI
        <select className="hub-select" value={ai} onChange={e => setV({ ...v, ai: e.target.value === 'codex' ? 'codex' : undefined })}>
          <option value="claude">Claude</option>
          <option value="codex">Codex</option>
        </select>
      </label>}
      <ModelEffort ai={ai} value={v} onChange={setV} compact task={title} />
      <span className="tdx-pop-acts">
        <button type="button" className="hub-btn sm primary" onClick={begin}>{label}</button>
        <button type="button" className="hub-btn sm" onClick={shut}>Cancel</button>
      </span>
    </div>}
  </span>
}
