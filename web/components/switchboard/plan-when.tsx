'use client'
// When a Plan item starts: five choices in one menu. A time or another item is picked on a second step in the same box.
// Rows after Raycast's command list, the step after Linear's property menus.
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { WHEN_NAME, clock, fieldOf, fromField, quickTimes, whenWords, type When } from '@/lib/plan-when'
import { Check } from './chat-cards'
import { showPop } from './plan-form'
import { useDismiss, useEscape } from './use-popover'
import './plan-when.css'

type Other = { id: string; title: string }
type Kind = When['kind']
type Step = 'time' | 'after' | 'parked'
const KINDS: Kind[] = ['queue', 'next', 'time', 'after', 'parked']
const HINT: Record<Kind, string> = {
  queue: 'Starts when its turn comes', next: 'Goes to the top of the queue', time: 'Starts then, ahead of the queue',
  after: 'Starts when that one is done, in its own chat', parked: 'Stays on the list until you queue it',
}
const isStep = (k: Kind): k is Step => k === 'time' || k === 'after' || k === 'parked'
const cap = (s: string) => s && s[0].toUpperCase() + s.slice(1)
const Chev = () => <svg aria-hidden className="pwn-chev" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 2l3 3-3 3" /></svg>

/** One line of the menu; on: the pick it has now. */
function Line({ on, text, hint, end, step, ...b }: { on: boolean; text: string; hint?: string; end?: ReactNode; step?: Step; disabled?: boolean; onClick: () => void }) {
  return <button type="button" className="pwn-row" aria-pressed={on} data-autofocus={on || undefined} data-step={step} {...b}>
    <span className="pwn-tick" aria-hidden>{on && <Check size={10} />}</span>
    <span className="pwn-say">{text}{hint && <span className="pwn-hint">{hint}</span>}</span>
    {end}
  </button>
}

/** The five choices with quick times and a date field; calls onPick once per choice. others: open items it can wait for (never itself or one that waits for it). hideNext: it is the next one already, so Next is off and says so. */
export function WhenPicker({ value, others, onPick, hideNext }: { value: When; others: Other[]; onPick: (w: When) => void; hideNext?: boolean }) {
  const [step, setStep] = useState<Step>(), box = useRef<HTMLDivElement>(null)
  const now = Date.now(), name = (id: string) => others.find(o => o.id === id)?.title
  // The step swaps the buttons, so focus moves with it: into the step, and back on the choice it came from.
  const go = (to?: Step) => {
    const from = step
    setStep(to)
    requestAnimationFrame(() => (box.current?.querySelector<HTMLElement>(to ? '.pwn-row[aria-pressed="true"]' : `[data-step="${from}"]`) ?? box.current?.querySelector<HTMLElement>('.pwn-row'))?.focus())
  }
  const key = (e: KeyboardEvent) => {
    const dir = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!dir || (e.target as HTMLElement).tagName === 'INPUT') return
    e.preventDefault(); e.stopPropagation()
    const all = [...box.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')], i = all.indexOf(document.activeElement as HTMLElement)
    all[(i + dir + all.length) % all.length]?.focus()
  }
  return <div ref={box} className="pwn-menu" role="group" aria-label={step ? WHEN_NAME[step] : 'When it starts'} onKeyDown={key}>
    {step && <button type="button" className="pwn-back" aria-label={`Back from ${WHEN_NAME[step]}`} onClick={() => go()}><Chev />{WHEN_NAME[step]}</button>}
    {step === 'after' ? <AfterStep value={value} others={others} onPick={onPick} /> : step ? <TimeStep step={step} value={value} now={now} onPick={onPick} /> : KINDS.map(k => {
      const on = value.kind === k, none = k === 'after' && !others.length, off = none || (k === 'next' && hideNext)
      const hint = none ? 'No other item it can wait for' : off ? 'It is next already' : on && isStep(k) ? cap(whenWords(value, now, name)) : HINT[k]
      return <Line key={k} on={on} text={WHEN_NAME[k]} hint={hint} disabled={off} step={isStep(k) ? k : undefined} end={isStep(k) && <Chev />}
        onClick={() => (isStep(k) ? go(k) : onPick({ kind: k } as When))} />
    })}
  </div>
}

function TimeStep({ step, value, now, onPick }: { step: 'time' | 'parked'; value: When; now: number; onPick: (w: When) => void }) {
  const quick = quickTimes(now), has = value.kind === step ? value.at : undefined, uid = useId()
  const [v, setV] = useState(() => fieldOf(has ?? quick.at(-1)!.at))
  const at = fromField(v), late = at !== undefined && at <= now
  const pick = (ms?: number) => { if (ms && ms > Date.now()) onPick({ kind: step, at: ms }) }
  return <>
    {step === 'parked' && <>
      <Line on={value.kind === 'parked' && !has} text="Until I queue it" onClick={() => onPick({ kind: 'parked' })} />
      <span className="pwn-head">Or join the queue by itself</span>
    </>}
    {quick.map(q => <Line key={q.label} on={false} text={q.label} end={<span className="pwn-end">{cap(clock(q.at, now))}</span>} onClick={() => pick(q.at)} />)}
    <div className="pwn-date">
      <label htmlFor={uid}>{step === 'time' ? 'Start at' : 'Join at'}</label>
      <input id={uid} type="datetime-local" value={v} min={fieldOf(now)} aria-describedby={late ? `${uid}-l` : undefined} aria-invalid={late || undefined} onChange={e => setV(e.target.value)}
        // The add box is a form: Enter here sets the time and must not add the item.
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); pick(at) } }} />
      <button type="button" className="hub-btn sm" disabled={!at || late} onClick={() => pick(at)}>Set</button>
      {late && <p id={`${uid}-l`} role="status">That time has passed.</p>}
    </div>
  </>
}

function AfterStep({ value, others, onPick }: { value: When; others: Other[]; onPick: (w: When) => void }) {
  const [find, setFind] = useState(''), q = find.trim().toLowerCase(), shown = others.filter(o => o.title.toLowerCase().includes(q))
  return <>
    {others.length > 7 && <input type="search" className="pwn-find" aria-label="Find an item" placeholder="Find an item" value={find} onChange={e => setFind(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (q && shown[0]) onPick({ kind: 'after', id: shown[0].id }) } }} />}
    <div className="pwn-items">
      {shown.map(o => <Line key={o.id} on={value.kind === 'after' && value.id === o.id} text={o.title} onClick={() => onPick({ kind: 'after', id: o.id })} />)}
      {!shown.length && <span className="pwn-head" role="status">No item has those words</span>}
    </div>
  </>
}

/** The quiet text button that says the wait and opens WhenPicker in a popover (a sheet on a phone, showPop in plan-form.tsx). label: what it says; title: the item's name for screen readers. */
export function WhenButton({ value, label, title, others, onPick, className, hideNext }: { value: When; label?: string; title: string; others: Other[]; onPick: (w: When) => void; className?: string; hideNext?: boolean }) {
  const [open, setOpen] = useState(false), id = useId()
  const wrap = useRef<HTMLSpanElement>(null), btn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null)
  const text = label ?? cap(whenWords(value, Date.now(), x => others.find(o => o.id === x)?.title))
  const shut = () => { setOpen(false); btn.current?.focus() }
  useDismiss(open, wrap, () => setOpen(false))
  useEscape(open, shut)
  useLayoutEffect(() => {
    const p = pop.current
    if (!open || !p) return
    if (p.getBoundingClientRect().right > innerWidth - 12) p.dataset.right = ''
    showPop(p)
  }, [open])
  return <span ref={wrap} className={`pwn${className ? ` ${className}` : ''}`} onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
    <button ref={btn} type="button" className="plx-part pwn-btn" data-set={value.kind !== 'queue' || undefined} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      aria-label={`${text}. Change when ${title} starts`} onClick={() => setOpen(!open)}>{text}</button>
    {open && <div ref={pop} id={id} role="dialog" aria-label={`When ${title} starts`} tabIndex={-1} className="tdx-pop pwn-pop">
      <WhenPicker value={value} others={others} hideNext={hideNext} onPick={w => { shut(); onPick(w) }} />
    </div>}
  </span>
}
