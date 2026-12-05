'use client'
import type { CSSProperties, ReactNode } from 'react'
import './flow-steps.css'

/** done: passed; now: where the run is; next: still to come; skip: not taken this time; bad: stopped or failed here. */
export type FlowState = 'done' | 'now' | 'next' | 'skip' | 'bad'
export type FlowStep = { id: string; title: string; detail?: ReactNode; state?: FlowState; note?: string }

const SAY: Record<FlowState, string> = { done: 'done', now: 'current step', next: 'not reached yet', skip: 'skipped this time', bad: 'stopped here' }

/** A process as numbered steps joined by arrows; one column when narrow. loop: the label of the arrow back to the start. rail: one strip of small steps for a run row. stack: always one column. */
export function FlowSteps({ label, steps, loop, compact, rail, stack }: { label: string; steps: FlowStep[]; loop?: string; compact?: boolean; rail?: boolean; stack?: boolean }) {
  // Wide: up to 5 in a row, longer flows split into two even rows; the last step of a row drops its arrow.
  const cols = steps.length <= 5 ? steps.length : Math.ceil(steps.length / 2)
  return (
    <figure className="fl" data-compact={compact || undefined} data-rail={rail || undefined} data-stack={stack || undefined} data-cols={cols} style={{ '--fl-cols': cols } as CSSProperties} aria-label={label}>
      <ol className="fl-steps">
        {steps.map((s, i) => (
          <li key={s.id} className="fl-step" data-state={s.state ?? 'next'} data-end={(i + 1) % cols === 0 || undefined} aria-current={s.state === 'now' ? 'step' : undefined}>
            <span className="fl-n" aria-hidden>{i + 1}</span>
            <strong className="fl-t">{s.title}{s.state === 'skip' && <span className="fl-skip" aria-hidden>skipped</span>}<span className="sr-only">, {SAY[s.state ?? 'next']}</span></strong>
            {s.detail && <span className="fl-d">{s.detail}</span>}
            {s.note && <span className="fl-note">{s.note}</span>}
          </li>
        ))}
      </ol>
      {loop && <figcaption className="fl-loop"><span aria-hidden>↺ </span>{loop}</figcaption>}
    </figure>
  )
}
