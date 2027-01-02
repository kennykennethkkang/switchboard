'use client'
// Start as a split button: the main press runs the item as it is saved, a plain one with the project's last pick; the arrow opens every option for this run.
import { useEffect, useId, useRef, useState } from 'react'
import type { AiId, TodoItem } from '@/lib/hub-types'
import { aiChoices } from '@/lib/main-ai'
import { startPicks, type RunPicks as Picks } from '@/lib/model-effort'
import { BLANK, formOf, optsLine, optsOf, splitAttached } from '@/lib/plan-opts'
import { PlanOptions, showPop, usePlanRun } from './plan-form'
import { useDismiss } from './use-popover'
import type { FormCtx, RunPicks } from './todo-ops'

const key = (folder: string) => `switchboard.todo.start.${folder}`
type Saved = Picks & { ai?: AiId }
// Every plain row of the project follows a pick saved on one of them.
const SAVED = 'tdx-start-saved'
// The last pick per project; none stored (or blocked storage) leaves it to the gear.
const read = (folder: string): Saved | undefined => {
  try { const v = JSON.parse(localStorage.getItem(key(folder)) ?? 'null'); return v && typeof v.auto === 'boolean' ? v : undefined } catch { return undefined }
}
const Caret = () => <svg aria-hidden width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 4l2.5 2.5L7.5 4" /></svg>

type Props = { folder: string; t: TodoItem; ctx: FormCtx; label: string; title: string; primary?: boolean; onStart: (p: RunPicks) => void }

export function Start({ folder, t, ctx, label, title, primary, onStart }: Props) {
  const [open, setOpen] = useState(false), [stored, setStored] = useState<Saved>()
  const wrap = useRef<HTMLSpanElement>(null), caret = useRef<HTMLButtonElement>(null), id = useId()
  useEffect(() => { const load = () => setStored(read(folder)); load(); addEventListener(SAVED, load); return () => removeEventListener(SAVED, load) }, [folder])
  const close = () => setOpen(false)
  useDismiss(open, wrap, close)
  // Escape or Cancel hand focus back to the arrow; a press outside leaves it where it went.
  const shut = () => { close(); caret.current?.focus() }
  const gear = startPicks(ctx.hub).auto
  const last = !t.opts && stored ? { ...stored, ai: aiChoices(ctx.hub).find(a => a.id === stored.ai && !a.step)?.id ?? 'claude' as const } : undefined
  const saved = t.opts ?? (last && optsOf({ ...BLANK, loop: 'turn' }, { ai: last.ai, picks: last, gear })) ?? {}
  const how = optsLine(saved) || (gear ? 'Auto' : 'default model')
  return <span ref={wrap} className="tdx-start" onKeyDown={e => { if (open && e.key === 'Escape') { e.stopPropagation(); shut() } }}>
    <button type="button" className={`hub-btn sm tdx-go${primary ? ' primary' : ''}`} aria-label={`${label}: ${title}`} title={how} onClick={() => onStart(saved)}>{label}</button>
    <button ref={caret} type="button" className={`hub-btn sm tdx-arrow${primary ? ' primary' : ''}`} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      aria-label={`Choose how to start ${title}. Now ${how}`} title={`Start options: ${how}`} onClick={() => setOpen(!open)}><Caret /></button>
    {open && <StartPop id={id} folder={folder} t={t} ctx={ctx} last={last} label={label} title={title} onCancel={shut} onStart={p => { close(); onStart(p) }} />}
  </span>
}

/** Every option for this run, opened on what the item (or the project's last pick) has. */
function StartPop({ id, folder, t, ctx, last, label, title, onCancel, onStart }: { id: string; last?: Saved; onCancel: () => void } & Pick<Props, 'folder' | 't' | 'ctx' | 'label' | 'title' | 'onStart'>) {
  const pop = useRef<HTMLDivElement>(null)
  useEffect(() => showPop(pop.current), [])
  const goal = splitAttached(t.body ?? t.text).text.trim()
  const [from] = useState(() => {
    const f = formOf(t.opts, goal, startPicks(ctx.hub).auto)
    if (!last) return f
    const { ai, ...picks } = last
    return { ...f, ai, picks }
  })
  const run = usePlanRun(ctx.hub, folder, goal, from)
  const begin = () => {
    // A plain item's pick becomes the project's; one with its own options keeps them to itself.
    if (!t.opts) try { localStorage.setItem(key(folder), JSON.stringify({ ai: run.ai, ...run.picks })); dispatchEvent(new Event(SAVED)) } catch { /* nothing stored */ }
    onStart({ ai: run.ai, ...run.opts })
  }
  return <div ref={pop} id={id} role="dialog" aria-label={`Start options: ${title}`} tabIndex={-1} className="tdx-pop plf-pop">
    <h4 className="tdx-pop-t">{title}</h4>
    <PlanOptions run={run} onSignIns={ctx.onSignIns} once />
    <span className="tdx-pop-acts">
      <button type="button" className="hub-btn sm" onClick={onCancel}>Cancel</button>
      <button type="button" className="hub-btn sm primary" onClick={begin}>{label}</button>
    </span>
  </div>
}
