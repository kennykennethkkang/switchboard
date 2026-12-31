'use client'
import { useEffect, useRef, useState } from 'react'
import type { Did } from '@/hooks/use-hub'
import type { HubCommand } from '@/lib/vscode-bridge'
import { ago } from '@/lib/look'
import './said-note.css'

const SHOW_MS = 6000, UNDO_MS = 10_000
const Cross = () => <svg aria-hidden width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M3 3l8 8M11 3l-8 8" /></svg>

type Props = { did: Did | null; send: (c: HubCommand) => void; /** Shows where it landed. */ onSee: (d: Did) => void; /** What its button says; none when that is on screen already. */ seeWord: (d: Did) => string | undefined }

function Acts({ d, send, onSee, seeWord, after }: Omit<Props, 'did'> & { d: Did; after: () => void }) {
  const see = seeWord(d)
  return <>
    {see && <button type="button" className="hub-btn sm" onClick={() => { onSee(d); after() }}>{see}</button>}
    {d.undo && <button type="button" className="hub-btn sm" onClick={() => { send(d.undo!); after() }}>Undo</button>}
  </>
}

/** What the last press did, for a few seconds. */
export function SaidNote({ did, ...p }: Props) {
  const [shut, setShut] = useState(0)
  // By note: one that takes the place of a held one gets no leave or blur for it.
  const [heldAt, setHeldAt] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const d = did && did.at > shut ? did : null, held = heldAt === d?.at
  useEffect(() => {
    if (!d || held) return
    const t = setTimeout(() => setShut(d.at), d.undo ? UNDO_MS : SHOW_MS)
    return () => clearTimeout(t)
  }, [d, held])
  const hold = (on: boolean) => setHeldAt(on && d ? d.at : 0)
  const close = () => {
    if (box.current?.contains(document.activeElement)) document.getElementById('hub-main')?.focus({ preventScroll: true })
    setShut(did!.at)
  }
  return (
    <div role="status" className="hub-said-host">
      {d && <div ref={box} key={d.at} className="hub-said" onPointerEnter={e => { if (e.pointerType === 'mouse') hold(true) }} onPointerLeave={() => hold(false)} onFocus={() => hold(true)} onBlur={() => hold(false)}>
        <span><b>{d.text}</b>{d.detail && <q>{d.detail}</q>}</span>
        <Acts d={d} {...p} after={close} />
        <button type="button" className="hub-btn icon sm" aria-label="Close" onClick={close}><Cross /></button>
      </div>}
    </div>
  )
}

/** The last ten, behind a button in the status bar: to check where a press went, or take it back, once its note is gone. */
export function SaidList({ did, canUndo, ...p }: Props & { canUndo: (d: Did) => boolean }) {
  const [all, setAll] = useState<Did[]>([]), [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (did) setAll(a => [did, ...a].slice(0, 10)) }, [did])
  if (!all.length) return null
  const when = (d: Did) => { const a = ago(d.at, Date.now()); return a === 'now' ? 'just now' : `${a} ago` }
  return <>
    <button type="button" className="sb-btn sb-did" popoverTarget="said-list" aria-label={`Recent: what you did, the last ${all.length}`} title="What you did"><i aria-hidden>✓</i><span>Recent</span>{all.length}</button>
    <div ref={box} id="said-list" popover="auto" role="dialog" aria-label="What you did" className="said-list" onToggle={e => setOpen(e.newState === 'open')}>
      {open && <ul role="list">{all.map(d => <li key={d.at}>
        <span><b>{d.text}</b>{d.detail && <q>{d.detail}</q>}<small>{when(d)}</small></span>
        <Acts d={canUndo(d) ? d : { ...d, undo: undefined }} {...p} after={() => box.current?.hidePopover()} />
      </li>)}</ul>}
    </div>
  </>
}
