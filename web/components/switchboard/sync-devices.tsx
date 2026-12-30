'use client'

// The other synced computers and what this one lacks: under Settings' Sync row and in the account menu.
import { useEffect, useState } from 'react'
import type { HubState, SyncDevice } from '@/lib/hub-types'
import type { HubCommand } from '@/lib/vscode-bridge'
import { bringLine, bringNote, countLine, dayLabel, missingParts, osLabel, progressOf } from '@/lib/sync-devices'
import './sync-devices.css'

type Sync = NonNullable<HubState['sync']>
type Send = (c: HubCommand) => void

/** Always mounted, so the step is read out when it starts, and done when it ends. */
function Step({ step, done }: { step?: string; done?: string }) {
  const p = step ? progressOf(step) : undefined
  return (
    <div className="sd-step">
      <p role="status">{step ?? done}</p>
      {step && <progress aria-label="Bring over progress" {...p} />}
    </div>
  )
}

/** The pressed button goes away with the list: focus stays in the block. */
const hold = (e: { currentTarget: HTMLElement }) => e.currentTarget.closest<HTMLElement>('.sd, .sd-short')?.focus()

function Acts({ sync, send, sm, skip = true }: { sync: Sync; send: Send; sm?: boolean; skip?: boolean }) {
  // aria-disabled: another window can start it while this button has focus
  const off = !!sync.bringing
  const cls = sm ? 'hub-btn sm' : 'hub-btn'
  return (
    <div className="sd-acts">
      <button type="button" className={`${cls} primary`} aria-disabled={off} onClick={e => { if (!off) { hold(e); send({ type: 'hub-sync-bring' }) } }}>{off ? 'Bringing over' : 'Bring over'}</button>
      {skip && <button type="button" className={cls} aria-disabled={off} onClick={e => { if (!off) { hold(e); send({ type: 'hub-sync-skip' }) } }}>Leave these off</button>}
    </div>
  )
}

const meta = (d: SyncDevice) => `${osLabel(d.os)}, ${d.me ? 'this computer' : `synced ${dayLabel(d.day)}`}`
const ALONE = 'Only this computer so far. On the other one, install Switchboard, sign in with the same GitHub account, then open Settings, Installed, Sync (or the account button).'
const SAME = 'This computer has everything the others have.'
const REST = 'Nothing else is missing here.'
const doneLine = (s: Sync) => (s.devices && s.devices.length > 1 && !s.missing ? (s.skipped ? REST : SAME) : undefined)

function Computers({ sync, send, devices }: { sync: Sync; send: Send; devices: SyncDevice[] }) {
  const m = sync.missing
  return (
    <>
      <ul role="list" className="sd-list">
        {devices.map(d => <li key={d.id}><b>{d.name}</b><span>{meta(d)}</span></li>)}
      </ul>
      {devices.length < 2 ? <p className="sd-hint">{ALONE}</p> : m && <>
        <p className="sd-lead">{bringLine(m)}</p>
        <div>
          {missingParts(m).map(p => (
            <details key={p.kind} className="hub-fold-list">
              <summary><b aria-hidden>›</b><span className="sd-kind">{p.word}</span><span className="sd-n">{p.n}</span></summary>
              <ul role="list" className="hub-names">{p.names.map((n, i) => <li key={i} title={n}>{n}</li>)}</ul>
            </details>
          ))}
        </div>
        <Acts sync={sync} send={send} />
        <p className="sd-hint">{bringNote(m)}</p>
      </>}
    </>
  )
}

function Skipped({ n, send }: { n: number; send: Send }) {
  return (
    <p className="sd-skipped">
      <span>{n} left off this computer</span>
      <button type="button" className="hub-link" onClick={e => { hold(e); send({ type: 'hub-sync-skip', undo: true }) }}>Show again</button>
    </p>
  )
}

/** Under the Sync row. Nothing when signed out; only the note from an older extension. */
export function SyncDevices({ sync, send }: { sync?: Sync; send: Send }) {
  if (!sync?.on) return null
  return (
    <div className="sd" role="group" aria-label="Synced computers" tabIndex={-1}>
      {sync.note && <p className="sd-note" role="alert">{sync.note}</p>}
      {sync.devices && <Computers sync={sync} send={send} devices={sync.devices} />}
      {!!sync.skipped && <Skipped n={sync.skipped} send={send} />}
      <Step step={sync.bringing} done={doneLine(sync)} />
    </div>
  )
}

/** The account menu's short form. */
export function SyncShort({ sync, send }: { sync?: Sync; send: Send }) {
  // The menu stays short: it says so only right after a run.
  const [ran, setRan] = useState(false)
  useEffect(() => { if (sync?.bringing) setRan(true) }, [sync?.bringing])
  if (!sync?.on) return null
  const m = sync.missing
  return (
    <div className="sd-short" role="group" aria-label="Synced computers" tabIndex={-1}>
      {m && <>
        <p className="sd-hint">Missing here: {countLine(m)}</p>
        <Acts sync={sync} send={send} sm skip={false} />
        <p className="sd-hint">{bringNote(m)}</p>
      </>}
      {!!sync.skipped && <Skipped n={sync.skipped} send={send} />}
      <Step step={sync.bringing} done={ran ? doneLine(sync) : undefined} />
    </div>
  )
}
