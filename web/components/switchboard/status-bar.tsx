'use client'
import type { ReactNode } from 'react'
import type { limitMeters } from '@/lib/limits'
import { plural } from './chat-cards'
import './layout.css'

/** "No dev servers", "Armasu :3000", "3 dev servers". */
const devText = (dev: { running: number; label: string }[]) => {
  const on = dev.filter(d => d.running > 0)
  const n = on.reduce((a, d) => a + d.running, 0)
  return !n ? 'No dev servers' : n === 1 ? on[0].label : plural(n, 'dev server')
}

/** Bottom bar. narrow: one line of meters and the Awake and Calls chips; the rest hides (also under 760px). */
export function StatusBar({ meters, dev, onDev, awake, onAwake, calls, onCalls, phone, ship, recent, narrow, simple }: {
  meters: ReturnType<typeof limitMeters>; dev: { running: number; label: string }[]; onDev: () => void
  awake?: boolean; onAwake: (on: boolean) => void; calls: boolean; onCalls: (on: boolean) => void
  phone?: ReactNode; ship?: ReactNode; recent?: ReactNode; narrow?: boolean; simple?: boolean
}) {
  const on = dev.some(d => d.running > 0)
  return (
    <footer className="sb" data-narrow={narrow || undefined} aria-label="Status">
      <a href="#usage" className="sb-meters" title="How much of your plan limits you have used: open Usage">
        {meters.map(m => <span key={m.kind} className="hub-limit" data-level={m.level} data-codex={m.kind.startsWith('codex_') || undefined} role="img" title={`${m.percent === undefined ? m.level === 'out' ? 'Limit reached' : 'No usage data' : `${m.percent}% of the ${m.label.toLowerCase().includes('week') ? 'weekly' : '5 hour'} limit used`}${m.reset ? `, ${m.reset}` : ''}`} aria-label={`${m.percent === undefined ? m.level === 'out' ? 'Limit reached' : 'No usage data' : `${m.percent}% of the ${m.label.toLowerCase().includes('week') ? 'weekly' : '5 hour'} limit used`}${m.reset ? `, ${m.reset}` : ''}`}>
          <i aria-hidden><b style={{ transform: `scaleX(${Math.min(100, m.percent ?? 0) / 100})` }} /></i>
          {m.label} {m.level === 'out' ? 'out' : m.percent === undefined ? 'no data' : `${m.percent}%`}
          {m.reset && <span className="sr-only">, {m.reset}</span>}
        </span>)}
      </a>
      {!simple && <button type="button" className="sb-btn sb-dev" data-on={on || undefined} onClick={onDev} title="Dev servers: open Ship">
        <i aria-hidden />{devText(dev)}
      </button>}
      <span className="sb-end">
        {recent}
        {ship && <span className="sb-slot">{ship}</span>}
        {awake !== undefined && <button type="button" className="sb-btn sb-toggle" aria-pressed={awake} onClick={() => onAwake(!awake)}
          title="Keeps this Mac awake so Switchboard and dev servers answer from anywhere. With the lid closed, only while on power. Autopilot and goals do this by themselves while on power.">
          Keep awake</button>}
        <button type="button" className="sb-btn sb-toggle" aria-pressed={calls} onClick={() => onCalls(!calls)} title="Phone mode: Switchboard phones you instead of asking in chats">
          Call me</button>
        {phone && <span className="sb-slot">{phone}</span>}
      </span>
    </footer>
  )
}
