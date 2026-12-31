'use client'
import { useEffect, type MouseEvent } from 'react'
import { useFlash } from '@/hooks/use-flash'
import type { ChatState } from '@/lib/hub-types'
import type { HubCommand } from '@/lib/vscode-bridge'
import './stop-chat.css'

// A stop shows within seconds; one still out past this did not land.
const STOP_SHOWS_MS = 10e3

/** Stop while the chat works; once it rests, the way to put its Plan item back. held: it has one. */
export function StopChat({ sessionId, name, state, held, sm, send }: { sessionId: string; name: string; state?: ChatState; held?: boolean; sm?: boolean; send: (c: HubCommand) => void }) {
  const [stopping, setStopping] = useFlash(false, STOP_SHOWS_MS), works = state === 'working'
  useEffect(() => { if (!works) setStopping(false) }, [works, setStopping])
  if (!works && !(held && state === 'idle')) return null
  // One button for both, so focus stays on it; the second click of a double press on Stop does not put the item back.
  const press = (e: MouseEvent) => {
    if (works && stopping) return
    if (works) { setStopping(true); send({ type: 'hub-stop', sessionId }) }
    else if (e.detail < 2) send({ type: 'hub-stop', sessionId, back: true })
  }
  return <button type="button" className={`hub-btn stp${sm ? ' sm' : ''}`} aria-disabled={works && stopping} onClick={press}
    aria-label={!works ? `Put item back: ${name}` : stopping ? `Stopping: ${name}` : `Stop: ${name}`}
    title={works ? 'Ends this reply. The chat stays open for your next message' : 'Takes the item off this chat. It waits on Plan, under Stopped, until you press Start again'}>
    {works && <svg aria-hidden width="10" height="10" viewBox="0 0 10 10"><rect x="1" y="1" width="8" height="8" rx="1.5" fill="currentColor" /></svg>}{!works ? 'Put item back' : stopping ? 'Stopping' : 'Stop'}
  </button>
}
