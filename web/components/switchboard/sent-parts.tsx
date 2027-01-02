'use client'
// Parts of What leaves this computer: the list, one text, a kind's switch and Clear list.
import { useEffect, useId, useRef, useState } from 'react'
import { useFlash } from '@/hooks/use-flash'
import { copyText } from '@/lib/copy'
import { demoSentAsk, demoSentTextAsk } from '@/lib/hub-demo'
import type { HubState } from '@/lib/hub-types'
import { gapWords, headline, kindName, kindOn, noSwitch, removedWords, sentAt, sentFrom, switchFor } from '@/lib/sent'
import { vscodeBridge, type HubCommand } from '@/lib/vscode-bridge'
import type { SentKind, SentPage, SentRow, SentText } from '../../../extension/src/hub/sent-kinds'
import { Switch } from './gear'
import './sent.css'

export type SentProps = { hub: HubState; send: (c: HubCommand) => void; demo?: boolean }

const NO_EDITOR = 'The editor did not answer'

/** The list, newest first. page stays up while the next one loads. */
export function useSent(demo?: boolean) {
  const [page, setPage] = useState<SentPage>()
  const [problem, setProblem] = useState<string>()
  const [busy, setBusy] = useState(true)
  // The demo has no host to keep the cleared page.
  const turn = useRef(0), wiped = useRef<SentPage>(undefined)
  const load = async (before?: string) => {
    const my = ++turn.current, ask = before ? { before } : {}
    setBusy(true)
    setProblem(undefined)
    const got = wiped.current ?? await (demo ? demoSentAsk({}, location.search) : vscodeBridge?.sentList(ask) ?? NO_EDITOR)
    if (my !== turn.current) return
    setBusy(false)
    if (typeof got === 'string') return setProblem(got)
    setPage(p => (before && p ? { ...got, today: p.today, cleared: p.cleared, rows: [...p.rows, ...got.rows], gaps: [...new Set([...p.gaps ?? [], ...got.gaps ?? []])] } : got))
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- load reads demo
  useEffect(() => { void load() }, [demo])
  const clear = async () => {
    turn.current++
    setBusy(true)
    setProblem(undefined)
    const got = demo ? { rows: [], today: {}, cleared: Date.now() } : await (vscodeBridge?.sentClear() ?? NO_EDITOR)
    setBusy(false)
    if (typeof got === 'string') return setProblem(got)
    if (demo) wiped.current = got
    setPage(got)
  }
  return { page, problem, busy, load, clear, head: page && headline(page), gap: gapWords(page?.gaps) }
}
export type Sent = ReturnType<typeof useSent>

export const Chevron = () => <svg className="snt-chev" aria-hidden width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 2.5 8 6l-3.5 3.5" /></svg>

/** A kind's switch, or why it has none. */
export function KindSwitch({ kind, hub, send }: SentProps & { kind: SentKind }) {
  const on = kindOn(kind, hub)
  if (on === undefined) return <span className="snt-why">{noSwitch(kind)}</span>
  return <Switch label={`Send ${kindName(kind)}`} on={on} onChange={next => { const c = switchFor(kind, next); if (c) send(c) }} />
}

/** One text in its own scrolling box. */
export function TextBox({ row, id, demo }: { row: SentRow; id: string; demo?: boolean }) {
  const [got, setGot] = useState<SentText | string>()
  const [said, setSaid] = useFlash('', 2000)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let here = true
    void (async () => { const t = await (demo ? demoSentTextAsk(row.id, location.search) : vscodeBridge?.sentText(row.id) ?? NO_EDITOR); if (here) setGot(t) })()
    return () => { here = false }
  }, [row.id, demo])
  // A line low on the screen would open its text below the edge.
  useEffect(() => { if (got) box.current?.scrollIntoView({ block: 'nearest' }) }, [got])
  const text = typeof got === 'object' ? got.text : undefined
  return (
    <div id={id} ref={box} className="snt-box">
      {got === undefined ? <p className="hub-checking" role="status"><i aria-hidden />Opening the text</p>
        : typeof got === 'string' ? <p role="alert" className="snt-bad">{got}.</p>
        : text === undefined ? <p>Only this line was kept. The list for that day was almost full.</p>
        : <pre className="snt-text" role="region" tabIndex={0} aria-label={`Text sent: ${kindName(row.kind)}`}>{text}</pre>}
      {text?.includes('[removed]') && <p>{removedWords(row.kind)}</p>}
      {row.ok === false && <p className="snt-bad">No answer came back. The text may have left all the same.</p>}
      <div className="snt-foot">
        <span>{row.length.toLocaleString('en-US')} characters{typeof got === 'object' && got.cut ? `, the first ${got.text?.length.toLocaleString('en-US')} kept` : ''}</span>
        {text !== undefined && <><span role="status">{said}</span><button type="button" className="hub-btn sm" onClick={async () => setSaid(await copyText(text) ? 'Copied' : 'Could not copy')}>Copy text</button></>}
      </div>
    </div>
  )
}

/** A sent text as a row that opens, under the name of its kind. */
export function SentLine({ row, open, onOpen, hub, demo }: Omit<SentProps, 'send'> & { row: SentRow; open: boolean; onOpen: () => void }) {
  const id = useId()
  return (
    <li>
      <button type="button" className="snt-line" aria-expanded={open} aria-controls={open ? id : undefined} onClick={onOpen}>
        <time dateTime={new Date(row.at).toISOString()}>{sentAt(row.at)}</time>
        <span className="snt-what">
          <span>{sentFrom(row, hub) ?? `${row.length.toLocaleString('en-US')} characters`}</span>
          {row.ok === false && <span className="snt-bad">No answer</span>}
        </span>
        <Chevron />
      </button>
      {open && <TextBox row={row} id={id} demo={demo} />}
    </li>
  )
}

/** Asks with a second press. The second click of a double click does not count. */
export function ClearList({ s }: { s: Sent }) {
  const [armed, setArmed] = useFlash(false, 4000)
  return (
    <>
      <span role="status" className="sr-only">{armed ? 'Press the button again to clear the list' : ''}</span>
      <button type="button" className="hub-btn sm" aria-disabled={!s.page?.rows.length || s.busy}
        onClick={e => { if (!s.page?.rows.length || s.busy) return; if (!armed) setArmed(true); else if (e.detail < 2) { setArmed(false); void s.clear() } }}>
        {armed ? 'Press again to clear' : 'Clear list'}
      </button>
    </>
  )
}

/** Why there is no list, with a way on. */
export const ListProblem = ({ s }: { s: Sent }) => (
  <div role="alert" className="snt-note">
    <p>{s.problem![0].toUpperCase() + s.problem!.slice(1).replace(/\.$/, '')}. The switches still work.</p>
    <button type="button" className="hub-btn sm" onClick={() => void s.load()}>Try again</button>
  </div>
)

export const Older = ({ s }: { s: Sent }) => (s.page?.more ? <button type="button" className="hub-btn sm snt-older" disabled={s.busy} onClick={() => void s.load(s.page!.rows[s.page!.rows.length - 1]?.id)}>{s.busy ? 'Reading' : 'Show older'}</button> : null)
