'use client'
import { useEffect, useRef, useState } from 'react'
import type { DroppedPrompt } from '@/lib/hub-types'
import type { HubCommand } from '@/lib/vscode-bridge'
import { readStore, writeStore } from '@/lib/store'
import { Cross } from './notes'

const told = new WeakSet<HubCommand>()
/** Marks a command whose refusal is told on whatever page is open by then. */
export const tellRefusal = (c: HubCommand): HubCommand => { told.add(c); return c }
export const isTold = (c?: HubCommand) => !!c && told.has(c)

type Problem = { text: string; for?: HubCommand; /** A turned down message's own time. */ at?: number }
// Turned down messages closed here, so a reload does not bring them back while the hub still lists them.
const CLOSED_KEY = 'switchboard-dropped-closed'
const closedDrops = (): number[] => { try { const a: unknown = JSON.parse(readStore(CLOSED_KEY) ?? '[]'); return Array.isArray(a) ? a : [] } catch { return [] } }
// The next row moves up under the mouse: the second half of a double click is not meant for it.
const once = (act: () => void) => (e: { detail: number }) => { if (e.detail < 2) act() }
/** The note without the quoted code: what was asked, for which lines. */
const gist = (text: string) => text.split('\n```')[0].replace(/\s+/g, ' ').replace(/:$/, '').slice(0, 140)

/** Marked commands the hub refused and messages a chat turned down, each until it is closed. A note to a chat or a new one can go again or be copied. */
export function RefusedNotes({ problem, dropped, name, send, onCopy }: { problem: Problem | null; dropped?: DroppedPrompt[]; name: (id: string) => string; send: (c: HubCommand) => void; onCopy: (text: string) => Promise<boolean> }) {
  const [all, setAll] = useState<Problem[]>([])
  const [copied, setCopied] = useState<{ of: Problem; ok: boolean }>()
  useEffect(() => { if (problem && isTold(problem.for)) setAll(a => [...a.filter(p => p !== problem), problem]) }, [problem])
  const seen = useRef(0)
  useEffect(() => {
    const sent = (dropped ?? []).filter(d => d.sent).map(d => d.at)
    if (sent.length) setAll(a => a.some(p => p.at && sent.includes(p.at)) ? a.filter(p => !p.at || !sent.includes(p.at)) : a)
    const closed = closedDrops(), fresh = (dropped ?? []).filter(d => d.at > seen.current && !d.sent && !closed.includes(d.at))
    if (!fresh.length) return
    seen.current = Math.max(...fresh.map(d => d.at))
    const again = (p: Problem) => p.for?.type === 'hub-send' && fresh.some(d => p.for?.type === 'hub-send' && d.sessionId === p.for.sessionId && d.text === p.for.text)
    setAll(a => [...a.filter(p => !again(p)), ...fresh.map(d => ({ text: d.why, at: d.at, for: tellRefusal({ type: 'hub-send', sessionId: d.sessionId, text: d.text }) }))])
  }, [dropped])
  if (!all.length) return null
  const drop = (p: Problem) => {
    if (p.at) writeStore(CLOSED_KEY, JSON.stringify([...closedDrops(), p.at].slice(-50)))
    setAll(a => a.filter(x => x !== p))
  }
  return (
    <ul className="nts-bad" role="alert">
      {all.map((p, i) => {
        const by = p.for!, note = by.type === 'hub-send' || by.type === 'hub-new-chat' ? by : undefined, text = note?.text ?? ''
        const what = by.type === 'hub-send' ? `Not sent to ${name(by.sessionId)}` : note ? 'New chat not started' : `Could not open ${by.type === 'hub-open-file' ? by.file : 'the file'}`
        return (
          <li key={i} className="nts-note" data-tone="bad">
            <span>{what}: {p.text.replace(/^\S+ failed: /, '')}{note && <q title={text}>{gist(text)}</q>}</span>
            {note && <>
              <button type="button" className="hub-btn sm" onClick={once(() => { drop(p); send(note) })}>Send again</button>
              <button type="button" className="hub-btn sm" onClick={() => void onCopy(text).then(ok => setCopied({ of: p, ok }))}>{copied?.of !== p ? 'Copy note' : copied.ok ? 'Copied' : 'Could not copy'}</button>
            </>}
            <button type="button" className="hub-btn icon sm" aria-label="Close" onClick={once(() => drop(p))}><Cross /></button>
          </li>
        )
      })}
    </ul>
  )
}
