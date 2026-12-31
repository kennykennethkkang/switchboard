'use client'

// The other synced computers and what this one lacks: under Settings' Sync row and in the account menu.
import { useEffect, useState } from 'react'
import type { AiStatus, ApiKey, HubState, SyncDevice } from '@/lib/hub-types'
import type { HubCommand } from '@/lib/vscode-bridge'
import { bringLine, bringNote, countLine, dayLabel, keysLine, leftHere, missingParts, osLabel, progressOf, size } from '@/lib/sync-devices'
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

const AWAY = 'Do this on the computer'

function Keys({ sync, send, saved, away }: { sync: Sync; send: Send; saved: boolean; away: boolean }) {
  const act = (type: 'hub-keys-send' | 'hub-keys-take' | 'hub-keys-cancel', text: string) =>
    <button type="button" className="hub-btn" onClick={e => { hold(e); send({ type }) }}>{text}</button>
  const box = sync.keys
  return (
    <div className="sd-keys">
      <p role="status">{keysLine(box)}</p>
      {away ? box && <p className="sd-hint">{AWAY}</p>
        : box ? <div className="sd-acts">{box.mine ? <>{act('hub-keys-send', 'New code')}{act('hub-keys-cancel', 'Take back')}</> : act('hub-keys-take', 'Enter the code')}</div>
        : saved && <div className="sd-acts">{act('hub-keys-send', 'Move keys to another computer')}</div>}
      {!away && (box || saved) && <p className="sd-hint">The next step opens in the editor window.</p>}
    </div>
  )
}

function Left({ left, send, away }: { left: NonNullable<ReturnType<typeof leftHere>>; send: Send; away: boolean }) {
  return (
    <div className="sd-left">
      <p className="sd-lead">Left for you here</p>
      <ul role="list" className="sd-list">
        {left.signIns.map(a => (
          <li key={a.id}><b>{a.name}: signed out</b>{away ? <span>{AWAY}</span>
            : <button type="button" className="hub-btn" title={`Opens ${a.name} sign in in a terminal`} onClick={() => send({ type: 'hub-ai-login', ai: a.id })}>Sign in</button>}</li>
        ))}
        {left.keysFrom && <li><b>API keys: none here yet</b><span>Press Move keys on {left.keysFrom}</span></li>}
      </ul>
    </div>
  )
}

/** Under the Local models row: what is missing first, then what is here. */
export function LocalModels({ setup: { here, missing } }: { setup: NonNullable<HubState['localSetup']> }) {
  if (!here.length && !missing.length) return null
  return (
    <div className="sd local-models">
      <ul role="list" className="sd-list" aria-label="Local models">
        {missing.map(m => <li key={m.name}><b>{m.why}: missing</b><span>{m.name}, about {size(m.bytes)}</span></li>)}
        {here.map(m => <li key={m.name}><b>{m.name}</b><span>{size(m.bytes)}</span></li>)}
      </ul>
    </div>
  )
}

/** Under the Sync row. Nothing when signed out; only the note from an older extension. away: on a phone or another computer, where these commands are refused. */
export function SyncDevices({ sync, send, ais, keys, away }: { sync?: Sync; send: Send; ais?: AiStatus[]; keys?: ApiKey[]; away: boolean }) {
  if (!sync?.on) return null
  const left = leftHere(sync, ais, keys)
  return (
    <div className="sd" role="group" aria-label="Synced computers" tabIndex={-1}>
      {sync.note && <p className="sd-note" role="alert">{sync.note}</p>}
      {sync.devices && <Computers sync={sync} send={send} devices={sync.devices} />}
      {!!sync.skipped && <Skipped n={sync.skipped} send={send} />}
      <Step step={sync.bringing} done={doneLine(sync)} />
      <Keys sync={sync} send={send} saved={!!keys?.some(k => k.saved)} away={away} />
      {left && <Left left={left} send={send} away={away} />}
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
