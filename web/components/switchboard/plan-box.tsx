'use client'
// The Plan box: one sentence under the text says how the item will run. Each underlined part opens its own picker, All options opens the whole list.
// After Todoist's quick add (the details read inside the box you type in) and Linear's quiet property menus.
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { aiChoices, AI_NAME } from '@/lib/main-ai'
import { hoursText, everyText } from '@/lib/loop'
import { baseName } from '@/lib/path'
import { checksText, effortName, modelName } from '@/lib/plan-opts'
import { clock, whenWords } from '@/lib/plan-when'
import { AttachButton, AttachChips } from './attach'
import { BranchPart, ChecksPart, checksOf, ContainerPart, FormNote, LoopPart, ModelPart, PlanOptions, ResearchPart, showPop, type BoxProps, type PlanRun } from './plan-form'
import { WhenPicker } from './plan-when'
import { useDismiss, useEscape } from './use-popover'
import './plan-box.css'

function modelText({ ai, picks: p, hub }: PlanRun): string {
  if (ai === 'nemotron') return p.model ? modelName(p.model) : 'its saved model'
  const by = p.advisor && ai === 'claude' ? `, ${modelName(p.advisor)} advising` : ''
  if (p.auto) return `model picked per task${by}`
  const how = [p.effort && `at ${effortName(p.effort)}`, p.ultracode && ai === 'claude' && 'with ultracode'].filter(Boolean).join(' ')
  return `${p.model ? modelName(p.model) : 'the default model'}${how && ` ${how}`}${by}`
}
function loopWords({ loop }: PlanRun): string {
  if (loop?.mode === 'goal') return loop.doneWhen ? `until ${loop.doneWhen}` : 'until the goal is met'
  if (loop?.mode === 'autopilot') return `on Autopilot ${loop.hours ? `for ${hoursText(loop.hours)}` : 'until you stop it'}`
  return loop?.mode === 'timer' ? `repeating ${everyText(loop.everyMin!)}` : 'as one turn'
}
const whereWords = ({ f, own, ai, main }: PlanRun) => f.research ? 'in the Research window'
  : `${own ? 'on its own branch' : `right on ${main?.branch ?? 'your branch'}`}${f.box && ai === 'claude' ? ', in a container' : ''}`

/** A word that is a native menu: the select lies over it, so its width follows the word. end: what follows it, kept on its line. */
export function Word({ label, value, options, onPick, set, end }: { end?: string; label: string; value: string; options: Array<{ v: string; text: string; off?: boolean }>; onPick: (v: string) => void; set?: boolean }) {
  const text = options.find(o => o.v === value)?.text ?? value
  if (options.length < 2) return <span className="plx-bit"><b className="plx-still">{text}</b>{end}</span>
  return <span className="plx-bit"><span className="plx-part plx-word" data-set={set || undefined}>
    <span aria-hidden>{text}</span>
    <select aria-label={label} value={value} onChange={e => onPick(e.target.value)}>{options.map(o => <option key={o.v} value={o.v} disabled={o.off}>{o.text}{o.off && ' (not set up)'}</option>)}</select>
  </span>{end}</span>
}

/** A phrase that opens a small picker under it, or a sheet on a phone. */
function Phrase({ label, text, set, end, children }: { end?: string; /** What the part is, when its text only says the pick. */ label?: string; text: string; set?: boolean; children: ReactNode | ((shut: () => void) => ReactNode) }) {
  const [open, setOpen] = useState(false), id = useId()
  const wrap = useRef<HTMLSpanElement>(null), btn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<CSSProperties>({})
  const close = () => setOpen(false)
  useDismiss(open, wrap, close)
  const shut = () => { close(); btn.current?.focus() }
  useEscape(open, shut)
  useLayoutEffect(() => {
    const b = btn.current, p = pop.current, box = p?.offsetParent as HTMLElement | null
    if (!open || !b || !p || !box) return
    const r = b.getBoundingClientRect(), o = box.getBoundingClientRect()
    setAt({ '--plx-x': `${Math.max(0, Math.min(r.left - o.left, o.width - p.offsetWidth))}px`, '--plx-y': `${r.bottom - o.top + 10}px` } as CSSProperties)
  }, [open, text])
  useEffect(() => { if (open) showPop(pop.current) }, [open])
  return <span ref={wrap} className="plx-bit" onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close() }}>
    <button ref={btn} type="button" className="plx-part" data-set={set || undefined} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={label && `${label}: ${text}`} onClick={() => setOpen(!open)}>{text}</button>{end}
    {open && <div ref={pop} id={id} role="dialog" aria-label={label ?? text} tabIndex={-1} className="tdx-pop plx-pop" style={at}>{typeof children === 'function' ? children(shut) : children}</div>}
  </span>
}

/** The pressed button goes away, so the text gets the focus back. */
const typing = (e: MouseEvent<HTMLElement>, act: () => void) => { const box = e.currentTarget.closest('.plx')?.querySelector('textarea'); act(); box?.focus() }

export function PlanBox({ form, text, acts, project, others, onSignIns }: BoxProps) {
  const { f, set, ai, loops, loop, opts } = form
  const ais = aiChoices(form.hub).filter(a => a.id !== 'hermes' && (!f.research || a.id !== 'nemotron'))
  return <>
    <div className="plx" data-over={form.files.over || undefined} {...form.files.drop}>
      {text}
      <AttachChips items={form.files.items} onRemove={form.files.remove} />
      <div className="plx-foot">
        <div className="plx-line" role="group" aria-label="How it runs">
          Runs {project && <>{f.research ? 'for' : 'in'} <Word label="Project for the new item" value={project.value} options={project.list.map(v => ({ v, text: baseName(v) }))} onPick={project.onPick} set /> </>}
          on <Word label="AI" value={ai} options={ais.map(a => ({ v: a.id, text: AI_NAME[a.id], off: !!a.step }))} onPick={v => set({ ai: v as typeof ai })} set={ai !== 'claude'} end="," />{' '}
          <Phrase label="Model and effort" text={modelText(form)} set={!!(opts?.model || opts?.effort || opts?.ultracode || opts?.advisor || opts?.auto === false)} end=","><ModelPart run={form} /></Phrase>{' '}
          {loops && <><Phrase label="Loop" text={loopWords(form)} set={!!loop} end=","><LoopPart run={form} /></Phrase>{' '}</>}
          <Phrase label="Where it works" text={whereWords(form)} set={!!(opts?.research || opts?.container || opts?.worktree !== undefined)} end={others || f.checks !== undefined ? ',' : '.'}>
            <BranchPart run={form} /><ContainerPart run={form} /><ResearchPart run={form} />
          </Phrase>{' '}
          {/* Emptied in its own popover it stays, or the field would go while you type. */}
          {f.checks !== undefined && <><Phrase label="Checks before closing" text={`with ${checksOf(form) ? checksText(checksOf(form)) : 'no checks'}`} set={checksOf(form) > 0} end={others ? ',' : '.'}><ChecksPart run={form} /></Phrase>{' '}</>}
          {others && <><Phrase label="When it starts" text={whenWords(form.when, Date.now(), id => others.find(o => o.id === id)?.title)} set={form.when.kind !== 'queue'} end=".">
            {shut => <WhenPicker value={form.when} others={others} onPick={w => { form.setWhen(w); shut() }} />}
          </Phrase>{' '}</>}
          {others && <span role="status">
            {form.phrase && <>Saved without “{form.phrase}”. <button type="button" className="plx-offer" onClick={e => typing(e, form.keepWords)}>Keep the words</button>{' '}</>}
            {form.offer?.kind === 'time' && <><button type="button" className="plx-offer" onClick={e => typing(e, form.takeOffer)}>Start {clock(form.offer.at, Date.now())}</button>{' '}</>}
          </span>}
          <Phrase text="All options"><PlanOptions run={form} onSignIns={onSignIns} /></Phrase>
        </div>
        <span className="plx-acts"><AttachButton onFiles={form.files.add} />{acts}</span>
      </div>
    </div>
    <FormNote form={form} />
  </>
}
