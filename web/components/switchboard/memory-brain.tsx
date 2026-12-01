'use client'

/** Brain panels round the memory map: a stats strip under the bar, a deck under the map (timeline, rules from corrections, vault) and a ticker of the newest changes. */
import { useMemo, useState } from 'react'
import { GROUPS, type GraphNode, type MemoryGraph } from '@/lib/memory-graph'
import { ago } from '@/lib/memory-graph'
import { brainStats, logRows, newestFeedback, perDay, tickerItems, vaultSummary, when } from '@/lib/memory-brain'
import { TONE, shortLabel, toneOf } from './memory-kit'
import { caps, label, panel } from './look'
import './memory-brain.css'

export function BrainStats({ g, home, flagged }: { g: MemoryGraph; home: (n: GraphNode) => string; flagged: number }) {
  const s = useMemo(() => brainStats(g, home), [g, home])
  const cells: [string, string | number, string?][] = [
    ['Notes', s.notes], ['Links', s.links], ['Places', s.places],
    ['Sourced', `${Math.round(s.sourced * 100)}%`, 'Memory notes that name the chat that wrote them'],
    ['Needs a look', flagged], ['Unproven', s.unproven],
  ]
  return (
    <dl className="br-stats" aria-label="What memory holds">
      {cells.map(([k, v, t]) => <div key={k} title={t}><dt style={label}>{k}</dt><dd>{v}</dd></div>)}
    </dl>
  )
}

const day = (d: string) => new Date(`${d}T12:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const stamp = (n: GraphNode) => { const t = when(n); return t === undefined ? '' : ago(t) }

function Timeline({ g }: { g: MemoryGraph }) {
  const days = useMemo(() => perDay(g), [g])
  const total = days.reduce((s, d) => s + d.total, 0), max = Math.max(1, ...days.map(d => d.total))
  const top = days.reduce((a, b) => (b.total > a.total ? b : a))
  const key = GROUPS.map(gr => ({ ...gr, n: days.reduce((s, d) => s + (d.by[gr.id] ?? 0), 0) })).filter(gr => gr.n).sort((a, b) => b.n - a.n).slice(0, 4)
  const W = 10, H = 60
  return (
    <section style={panel} className="br-panel" aria-labelledby="br-time">
      <h3 style={caps} id="br-time"><span>Learning, 30 days</span><span className="br-sum">{total} {total === 1 ? 'change' : 'changes'}</span></h3>
      <div className="br-chart">
        <svg className="br-bars" viewBox={`0 0 ${days.length * W} ${H}`} preserveAspectRatio="none" role="img"
          aria-label={total ? `${total} notes written or changed in 30 days, most on ${day(top.day)} with ${top.total}` : 'No notes written or changed in 30 days'}>
          {days.map((d, i) => {
            let y = H
            return (
              <g key={d.day}>
                <title>{`${day(d.day)}: ${d.total} ${d.total === 1 ? 'note' : 'notes'}`}</title>
                <rect x={i * W} y={0} width={W} height={H} fill="transparent" />
                <rect className="br-base" x={i * W + 1.5} y={H - 1} width={W - 3} height={1} />
                {GROUPS.filter(gr => d.by[gr.id]).map(gr => {
                  const h = (d.by[gr.id]! / max) * (H - 2)
                  y -= h
                  return <rect key={gr.id} x={i * W + 1.5} y={y} width={W - 3} height={h} style={{ fill: TONE[gr.id] }} />
                })}
              </g>
            )
          })}
        </svg>
        <p className="br-axis" aria-hidden><span>{day(days[0]!.day)}</span><span>Today</span></p>
      </div>
      {key.length > 0 && <ul className="br-key">{key.map(gr => <li key={gr.id}><i className="mk-dot" style={{ background: TONE[gr.id] }} aria-hidden />{gr.label}<b>{gr.n}</b></li>)}</ul>}
    </section>
  )
}

export function BrainDeck({ g, onOpen, id, hidden }: { g: MemoryGraph; onOpen: (id: string) => void; id: string; hidden: boolean }) {
  const fb = useMemo(() => newestFeedback(g, 6), [g])
  const all = useMemo(() => g.nodes.filter(n => n.kind === 'memory' && n.type === 'feedback' && !n.superseded).length, [g])
  const v = useMemo(() => vaultSummary(g, 5), [g])
  const log = useMemo(() => logRows(g, 5), [g])
  const row = (n: GraphNode, sub?: string) => (
    <li key={n.id}><button type="button" onClick={() => onOpen(n.id)}>
      <i className="mk-dot" style={{ background: toneOf(n) }} aria-hidden />
      <span className="br-n">{shortLabel(n)}</span>
      {sub && <span className="br-c">{sub}</span>}
      <small>{stamp(n)}</small>
    </button></li>
  )
  return (
    <div className="br-deck" id={id} hidden={hidden}>
      <Timeline g={g} />
      <section style={panel} className="br-panel" aria-labelledby="br-rules">
        <h3 style={caps} id="br-rules"><span>Rules from corrections</span><span className="br-sum">{all}</span></h3>
        {fb.length ? <ul className="br-list">{fb.map(f => row(f.node, f.chat && `from ${f.chat}`))}</ul>
          : <p className="br-empty">No feedback notes yet. They appear when you correct a chat and it saves the rule.</p>}
      </section>
      <section style={panel} className="br-panel" aria-labelledby="br-vault">
        <h3 style={caps} id="br-vault"><span>Vault</span><span className="br-sum">{v.wiki} wiki, {v.raw} sources</span></h3>
        {log.length ? <ul className="br-list" aria-label="Vault log, newest first">{log.map((l, i) => (
          <li key={i}><button type="button" disabled={!l.id} onClick={() => l.id && onOpen(l.id)}>
            <span className="br-n">{l.text}</span><small>{l.day.slice(5)}</small>
          </button></li>
        ))}</ul>
          : v.newest.length ? <ul className="br-list">{v.newest.map(n => row(n))}</ul>
          : <p className="br-empty">No vault pages yet. Wiki pages and sources in ~/Documents/vault show up here.</p>}
      </section>
    </div>
  )
}

export function Ticker({ g, onOpen, deckId, open, onToggle }: { g: MemoryGraph; onOpen: (id: string) => void; deckId: string; open: boolean; onToggle: () => void }) {
  const items = useMemo(() => tickerItems(g), [g])
  const run = () => (
    <ul className="br-run">
      {items.map(it => (
        <li key={it.id}><button type="button" onClick={() => onOpen(it.id)}>
          <span className="br-k" style={{ color: TONE[it.group] }}>{it.kind}</span><span className="br-n">{it.name}</span><small>{it.age}</small>
        </button></li>
      ))}
    </ul>
  )
  return (
    <div className="br-tick">
      <span style={{ ...caps, display: undefined }} className="br-tick-h">Latest</span>
      <div className="br-track" role="region" aria-label="Newest note changes">
        {items.length ? <div className="br-reel">{run()}</div>
          : <p className="br-empty">No dated notes yet.</p>}
      </div>
      <button type="button" className="br-tuck" aria-expanded={open} aria-controls={deckId} onClick={onToggle}>
        <svg aria-hidden width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 7.5L6 4l3.5 3.5" /></svg>
        {open ? 'Hide panels' : 'Show panels'}
      </button>
    </div>
  )
}
