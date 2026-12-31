'use client'
import type { ReactNode } from 'react'
import type { KeepEntry, TodoList } from '@/lib/hub-types'
import { ago } from '@/lib/look'
import { canUndo, KEPT, keptLine } from '@/lib/plan-line'
import type { Ops } from './todo-ops'

/** What Auto organize changed: one line, with every change in a fold. */
export function KeptFold({ folder, list, ops, order }: { folder: string; list: TodoList; ops: Ops; order?: ReactNode }) {
  const now = Date.now(), line = keptLine(list.keep, now), entries = list.keep?.entries ?? []
  if (!line) return null
  if (!entries.length && !order) return <p className="pln-sorted" role="status">{line}</p>
  const undo = (e: KeepEntry, btn: HTMLElement) => {
    ops.unorganize(folder, e.id)
    // Its row goes; the next Undo must not get a second Enter.
    const keep = entries.length > 1 || order ? btn.closest('details')?.querySelector('summary') : btn.closest('.pln')?.querySelector('.pln-smart')
    ;(keep as HTMLElement | null | undefined)?.focus()
  }
  return <details className="pln-kept">
    <summary><span role="status">{line}</span></summary>
    <ul role="list">
      {entries.map(e => { const a = ago(e.at, now); return <li key={e.id}>
        <span className="pln-kept-t">
          <b>{e.title}</b>
          <span className="pln-why">{KEPT[e.k]} {a === 'now' ? 'just now' : `${a} ago`}: {e.why}</span>
          {e.proof && <span className="pln-proof">{e.proof}</span>}
        </span>
        {canUndo(e, list) && <button type="button" className="hub-btn sm" aria-label={`Undo: ${e.title}`} onClick={ev => undo(e, ev.currentTarget)}>Undo</button>}
      </li> })}
      {order && <li><span className="pln-kept-t"><b>New order for the queue</b></span>{order}</li>}
    </ul>
  </details>
}
