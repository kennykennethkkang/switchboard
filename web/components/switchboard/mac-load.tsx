'use client'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react'
import { bySeries, chatHour, chatLayers, chatLoads, cores, headline, HEAT, HOUR, KIND, lanesOf, leftOver, noLoadLine, OLD_MS, progressOf, resultOf, SERIES, seriesOf, stretches, tookOf, workLayers, type Block, type ChatLoad, type Layer } from '@/lib/mac-load'
import type { JobKind, LoadJob, MacLoad, PastJob } from '@/lib/hub-types'
import { useFlash } from '@/hooks/use-flash'
import { ago } from '@/lib/look'
import type { HubCommand } from '@/lib/vscode-bridge'
import { Sec, Seg } from './page-kit'
import './mac-load.css'

type OnChat = (id: string) => void
type Send = (c: HubCommand) => void
const color = (slot: number) => (slot ? `var(--ld-${slot})` : 'var(--ld-0)')
const slotOf = (k: JobKind) => SERIES.findIndex(s => s.id === seriesOf(k)) + 1
const paint = (slot: number) => ({ '--ld-c': color(slot) }) as CSSProperties
/** "now" or "11 min ago". */
const past = (at: number, now: number) => { const t = ago(at, now); return /\d/.test(t) && !/ago/.test(t) ? `${t} ago` : t }
const pct = (n: number) => `${Math.max(0, Math.min(100, n * 100))}%`
const Kind = ({ kind }: { kind: JobKind }) => <span className="ld-kind" style={paint(slotOf(kind))}><i aria-hidden />{KIND[kind]}</span>

function Gauges({ l }: { l: MacLoad }) {
  const used = l.memFree === undefined ? undefined : 100 - l.memFree, heat = l.heat === undefined ? undefined : HEAT[l.heat]
  const share = l.busy / l.cores
  return (
    <dl className="ld-gauges" aria-label="This computer now">
      <div data-tone={share >= 0.9 ? 'hot' : share >= 0.6 ? 'warm' : 'ok'}>
        <dt>Processor</dt><dd>{cores(l.busy)}<small> of {l.cores} cores</small></dd>
        <span className="ld-meter" aria-hidden><i style={{ width: pct(share) }} /></span>
      </div>
      {used !== undefined && <div data-tone={used >= 90 ? 'hot' : used >= 75 ? 'warm' : 'ok'}>
        <dt>Memory</dt><dd>{used}<small>% used</small></dd>
        <span className="ld-meter" aria-hidden><i style={{ width: pct(used / 100) }} /></span>
      </div>}
      {heat && <div data-tone={heat.tone}>
        <dt>Heat</dt><dd title={heat.hint}>{heat.word}</dd>
        <span className="ld-meter ld-steps" aria-hidden>{HEAT.map((h, i) => <i key={h.word} data-on={i <= l.heat! || undefined} />)}</span>
      </div>}
    </dl>
  )
}

/** The processor as one bar: what uses it, and what is free. */
function CoreBar({ l }: { l: MacLoad }) {
  const s = bySeries(l.by), shown = SERIES.map((x, i) => ({ ...x, slot: x.id === 'rest' ? 0 : i + 1, n: s[x.id] })).filter(x => x.n >= 0.05), all = Math.max(l.cores, shown.reduce((n, x) => n + x.n, 0))
  return (
    <div className="ld-cores">
      <div className="ld-bar" role="img" aria-label={`${cores(l.busy)} of ${l.cores} cores in use: ${shown.map(x => `${x.label} ${cores(x.n)}`).join(', ')}`}>
        {shown.map(x => <i key={x.id} title={`${x.label}: ${cores(x.n)} cores`} style={{ width: pct(x.n / all), ...paint(x.slot) }} />)}
      </div>
      <ul className="ld-legend">{[...shown].sort((a, b) => b.n - a.n).map(x => <li key={x.id} style={paint(x.slot)}><i aria-hidden />{x.label}<b>{cores(x.n)}</b></li>)}</ul>
    </div>
  )
}

const W = 1000, H = 100
/** The last hour as stacked areas, with the values under the pointer. */
function HourChart({ l, layers, short }: { l: MacLoad; layers: Layer[]; short?: boolean }) {
  const [at, setAt] = useState<number>()
  const top = Math.max(l.cores, ...l.hour.map(p => layers.reduce((n, x) => n + x.of(p), 0))), start = l.at - HOUR
  const x = (t: number) => Math.max(0, Math.min(W, ((t - start) / HOUR) * W)), y = (n: number) => H - (n / top) * H
  const paths = layers.map((layer, i) => ({ layer, d: stretches(l.hour).map(run => {
    const base = (p: MacLoad['hour'][number]) => layers.slice(0, i).reduce((n, o) => n + o.of(p), 0)
    // A stretch of one look still shows as 30 s.
    const pts = run.length > 1 ? run : [run[0], { ...run[0], at: run[0].at + 30e3 }]
    return 'M' + pts.map(p => `${x(p.at).toFixed(1)},${y(base(p) + layer.of(p)).toFixed(2)}`).join('L') + 'L' + [...pts].reverse().map(p => `${x(p.at).toFixed(1)},${y(base(p)).toFixed(2)}`).join('L') + 'Z'
  }).join('') }))
  const i = at === undefined ? undefined : Math.min(at, l.hour.length - 1), p = i === undefined ? undefined : l.hour[i]
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), t = start + ((e.clientX - box.left) / box.width) * HOUR
    setAt(l.hour.reduce((best, q, n) => (Math.abs(q.at - t) < Math.abs(l.hour[best].at - t) ? n : best), 0))
  }
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && p) { e.stopPropagation(); setAt(undefined) }
    const step = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity }[e.key]
    if (step === undefined) return
    e.preventDefault()
    setAt(n => Math.max(0, Math.min(l.hour.length - 1, (n ?? l.hour.length - 1) + step)))
  }
  if (!l.hour.length) return null
  const left = p ? x(p.at) / W : 0
  return (
    <div className="ld-chart" data-short={short || undefined}>
      <span className="ld-y" aria-hidden><b style={{ top: pct(1 - l.cores / top) }}>{l.cores}</b><b style={{ top: pct(1 - l.cores / 2 / top) }}>{cores(l.cores / 2)}</b><b style={{ top: '100%' }}>0</b></span>
      <div className="ld-plot" tabIndex={0} role="img" aria-label={`Cores in use over the last hour. Arrow keys read each half minute.` } onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(undefined)} onKeyDown={key} onBlur={() => setAt(undefined)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
          <line x1="0" x2={W} y1={y(l.cores / 2)} y2={y(l.cores / 2)} className="ld-grid" />
          {paths.map(({ layer, d }) => <path key={layer.id} d={d} style={paint(layer.slot)} />)}
          <line x1="0" x2={W} y1={y(l.cores)} y2={y(l.cores)} className="ld-max" />
        </svg>
        {p && <><span className="ld-cross" style={{ left: pct(left) }} aria-hidden />
          <div className="ld-tip" data-flip={left > 0.5 || undefined} style={{ '--at': pct(left) } as CSSProperties} role="status">
            <b>{cores(p.busy)} cores</b><small>{past(p.at, l.at)}</small>
            <ul>{layers.filter(q => q.of(p) >= 0.05).reverse().map(q => <li key={q.id} style={paint(q.slot)}><i aria-hidden /><b>{cores(q.of(p))}</b><span>{q.label}</span></li>)}</ul>
          </div></>}
      </div>
      <span className="ld-x" aria-hidden><b>1 hour ago</b><b>30 min</b><b>Now</b></span>
    </div>
  )
}

function Hour({ l, onChat }: { l: MacLoad; onChat: OnChat }) {
  const [by, setBy] = useState<'work' | 'chat' | 'runs'>('work')
  if (l.hour.length < 2) return null
  const layers = by === 'chat' ? chatLayers(l) : workLayers(l.hour), all = l.hour.reduce((n, p) => n + p.busy, 0) || 1
  const sum = (x: Layer) => l.hour.reduce((n, p) => n + x.of(p), 0)
  return (
    <Sec id="ld-hour" title="The last hour" note={{ work: 'What used the processor.', chat: 'Which chat used it.', runs: 'Each block is one run. Pick one to read it.' }[by]}
      actions={<Seg label="Show the hour" value={by} onChange={setBy} options={[['work', 'By work'], ['chat', 'By chat'], ['runs', 'Runs']]} />}>
      {by === 'runs' ? <Lanes l={l} onChat={onChat} /> : <>
        <HourChart l={l} layers={layers} />
        <table className="ld-sums"><thead><tr><th>{by === 'work' ? 'Work' : 'Chat'}</th><th>Average cores</th><th>Share</th></tr></thead>
          <tbody>{layers.map(x => ({ x, n: sum(x) })).filter(r => r.n / all >= 0.005).sort((a, b) => b.n - a.n).map(({ x, n }) => <tr key={x.id} style={paint(x.slot)}><td><i aria-hidden />{x.label}</td><td>{cores(n / l.hour.length)}</td><td>{Math.round((n / all) * 100)}%</td></tr>)}</tbody></table>
      </>}
    </Sec>
  )
}

// The hub takes a stopped run off the list after 6 s; one still here past this did not stop.
const STOP_SHOWS_MS = 10e3
function Run({ j, now, send }: { j: LoadJob; now: number; send: Send }) {
  const s = progressOf(j, now), idle = j.cores < 0.02, chat = j.sessionId
  const [asks, setAsks] = useState(false), [stopping, setStopping] = useFlash(false, STOP_SHOWS_MS), button = useRef<HTMLButtonElement>(null)
  const stop = () => { setAsks(false); setStopping(true); button.current?.focus(); send({ type: 'hub-stuck-stop', sessionId: chat!, id: j.id }) }
  return (
    <li className="ld-run" data-idle={idle || undefined} style={paint(slotOf(j.kind))}>
      <Kind kind={j.kind} />
      <span className="ld-name"><b>{j.name}</b>{j.where && <small>{j.where}</small>}</span>
      <span className="ld-use">{leftOver(j, now) || idle ? 'Idle' : `${cores(j.cores)} cores`}</span>
      <span className="ld-time">{s.ran}{s.note && `, ${s.note}`}</span>
      {s.pct !== undefined && <span className="ld-prog" role="progressbar" aria-label={`${j.name}: against its usual time`} aria-valuenow={s.pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${s.pct}%` }} /></span>}
      {chat && <button type="button" ref={button} className="hub-btn sm ld-stop" aria-disabled={stopping} aria-expanded={asks} aria-label={stopping ? `Stopping ${j.name}` : asks ? `Cancel, keep ${j.name} running` : `Stop ${j.name}`} onClick={() => { if (!stopping) setAsks(!asks) }}>{stopping ? 'Stopping' : asks ? 'Cancel' : 'Stop'}</button>}
      {asks && <div className="ld-ask"><span role="alert">Stop {j.name} and everything it started?{j.kind === 'browser' && ' If a tool of the chat opened it, the chat loses that tool.'}</span><button type="button" className="hub-btn sm danger" onClick={stop}>Stop it</button></div>}
    </li>
  )
}

const short = (c: ChatLoad) => (c.id ? c.cores - c.jobs.reduce((n, j) => n + j.cores, 0) : 0)
function Running({ l, onChat, send }: { l: MacLoad; onChat: OnChat; send: Send }) {
  const rows = chatLoads(l).filter(c => c.jobs.length || c.cores >= 0.3)
  return (
    <Sec id="ld-now" title="Running now" count={l.jobs.length} note="Tests, checks, builds, browsers and servers on this computer, by chat.">
      {!rows.length && <p className="lv-idle">No chat runs a command right now.</p>}
      <ul className="ld-chats">{rows.map(c => (
        <li key={c.id ?? 'none'} className="ld-chat">
          <header>{c.id ? <button type="button" onClick={() => onChat(c.id!)} title="Open the chat">{c.name}</button> : <span>{c.name}</span>}<b>{cores(c.cores)} cores</b></header>
          {c.jobs.length > 0 && <ul>{c.jobs.map(j => <Run key={j.id} j={j} now={l.at} send={send} />)}</ul>}
          {short(c) >= 0.3 && <p className="ld-only">The chat itself and its short commands: {cores(short(c))} cores.</p>}
        </li>))}</ul>
    </Sec>
  )
}

const MARK = { ok: '✓', bad: '✕', none: '' }
function Ended({ l, onChat }: { l: MacLoad; onChat: OnChat }) {
  const [all, setAll] = useState(false), ended = [...l.past].sort((a, b) => Number(b.ok === false) - Number(a.ok === false)), rows = all ? ended : ended.slice(0, 8)
  const bad = l.past.filter(p => p.ok === false).length
  if (!l.past.length) return null
  return (
    <Sec id="ld-past" title="Ended in the last hour" count={l.past.length} note={bad ? `${bad} failed, listed first.` : undefined}>
      <ul className="ld-past">{rows.map(p => { const r = resultOf(p); return (
        <li key={p.id} data-tone={r.tone}>
          <span className="ld-mark" aria-hidden>{MARK[r.tone]}</span>
          <span className="ld-name"><b>{p.name}</b>{p.where && <small>{p.where}</small>}</span>
          <span className="ld-res">{r.tone === 'none' ? tookOf(p) : r.text}</span>
          <span className="ld-from"><Kind kind={p.kind} />{p.sessionId ? <button type="button" onClick={() => onChat(p.sessionId!)}>{p.chat ?? 'Open the chat'}</button> : 'No chat'}</span>
          <span className="ld-time">{r.tone === 'none' ? '' : `${tookOf(p)}, `}{p.peak && p.peak >= 1 ? `up to ${cores(p.peak)} cores, ` : ''}{past(p.endedAt, l.at)}</span>
        </li>) })}</ul>
      {l.past.length > rows.length && <button type="button" className="hub-btn lv-more" onClick={() => setAll(true)}>Show all {l.past.length}</button>}
    </Sec>
  )
}

/** One picked block of the timeline in words. */
function Picked({ b, now, onChat }: { b: Block; now: number; onChat: OnChat }) {
  const job = b.live ?? b.past!, r = b.past && resultOf(b.past), s = b.live && progressOf(b.live, now)
  return (
    <div className="ld-picked" role="status" style={paint(slotOf(b.kind))}>
      <Kind kind={b.kind} />
      <span className="ld-name"><b>{b.name}</b>{job.where && <small>{job.where}</small>}</span>
      <span className="ld-res" data-tone={r?.tone}>{r ? r.text : `${cores(b.live!.cores)} cores now`}</span>
      <span className="ld-time">{b.past ? `${tookOf(b.past)}, ended ${past(b.past.endedAt, now)}` : `${s!.ran}${s!.note ? `, ${s!.note}` : ''}`}{job.peak ? `. Up to ${cores(job.peak)} cores` : ''}</span>
      {job.sessionId && <button type="button" className="hub-btn" onClick={() => onChat(job.sessionId!)}>Open the chat</button>}
    </div>
  )
}

/** A lane per chat, a block per run, under the same hour. */
function Lanes({ l, onChat }: { l: MacLoad; onChat: OnChat }) {
  const [id, setId] = useState<string>(), [touch, setTouch] = useState(false)
  useEffect(() => { setTouch(matchMedia('(pointer: coarse)').matches) }, [])
  // The least width of a block, 8 px or 24 px for a finger (mac-load.css --ld-w), as time.
  const lanes = lanesOf(l, touch ? 5 * 60e3 : 60e3), blocks = lanes.flatMap(x => x.rows.flat()), at = (t: number) => (t - (l.at - HOUR)) / HOUR
  const picked = blocks.find(b => b.id === id) ?? blocks.filter(b => b.live).sort((a, b) => b.live!.cores - a.live!.cores)[0]
  return (
    <>
      {picked && <Picked b={picked} now={l.at} onChat={onChat} />}
      <div className="ld-lanes">
        <span className="ld-lane-k">Processor</span>
        <HourChart l={l} layers={workLayers(l.hour)} short />
        {lanes.map(lane => (
          <div key={lane.id ?? 'none'} className="ld-lane">
            <span className="ld-lane-k">{lane.id ? <button type="button" onClick={() => onChat(lane.id!)}>{lane.name}</button> : lane.name}<small>{lane.share ? `${Math.round(lane.share * 100)}% of the work` : ''}</small></span>
            <div className="ld-tracks">{lane.rows.map((row, i) => (
              <div key={i} className="ld-track" data-thin={row.every(b => b.kind === 'server') || undefined}>{row.map(b => { const r = b.past && resultOf(b.past); return (
                <button key={b.id} type="button" className="ld-block" data-kind={b.kind} data-live={!!b.live || undefined} data-tone={r?.tone} aria-pressed={picked?.id === b.id} onClick={() => setId(b.id)}
                  title={b.name} aria-label={`${KIND[b.kind]} ${b.name}, ${b.live ? 'running' : r!.text}`} style={{ '--l': pct(at(b.from)), width: pct(at(b.to) - at(b.from)), ...paint(slotOf(b.kind)) } as CSSProperties}><i aria-hidden />{r?.tone === 'bad' && <em aria-hidden>✕</em>}</button>) })}</div>
            ))}</div>
          </div>
        ))}
      </div>
    </>
  )
}

/** What loads this computer: how hard, by what, for which chat, now and over the last hour. */
export function MacLoadPanel({ load: l, version, onChat, send }: { load?: MacLoad; version?: string; onChat: OnChat; send: Send }) {
  if (!l) return <p className="lv-idle" role="status">{noLoadLine(version)}</p>
  const h = headline(l), old = Date.now() - l.at > OLD_MS
  return (
    <div className="ld" data-old={old || undefined}>
      <section className="ld-head" data-tone={h.tone} aria-label="This computer">
        <div className="ld-say"><h2>{h.word}</h2><p>{h.line}</p>{old && <p className="ld-old">These numbers are from {past(l.at, Date.now())}. No VS Code window with Switchboard looked since.</p>}</div>
        <Gauges l={l} />
        {!l.blind && <CoreBar l={l} />}
      </section>
      {!l.blind && <><Running l={l} onChat={onChat} send={send} /><Hour l={l} onChat={onChat} /></>}
      <Ended l={l} onChat={onChat} />
    </div>
  )
}
