'use client'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useFlash } from '@/hooks/use-flash'
import type { Project, TestApp, TestKind, TestLab, TestLabRun, TestPlan, TestProfile, TestTool } from '@/lib/hub-types'
import type { HubCommand } from '@/lib/vscode-bridge'
import { Switch, Pick } from './gear'
import { rebalance } from '@/lib/lab'
import './lab-page.css'

const KINDS: Array<[TestKind, string]> = [['layout', 'Layout'], ['visual', 'Visual'], ['copy', 'Copy'], ['flow', 'Flow'], ['skill', 'Skill']]
const APPS: Array<[TestApp, string]> = [['desktop', 'Desktop'], ['web', 'Web'], ['phone', 'Phone'], ['game', 'Game'], ['copy', 'Copy'], ['skill', 'Skill']]
// phone / desktop / tablet
const MIX: Record<TestApp, [number, number, number]> = { desktop: [10, 80, 10], web: [55, 35, 10], phone: [85, 5, 10], game: [40, 50, 10], copy: [55, 35, 10], skill: [5, 90, 5] }
const PERSONAS = [500, 1000, 2000, 5000, 10000, 20000, 50000]
const TOOL: Record<TestTool, string> = { jev: 'Jev crowd', panel: 'Haiku panel', mirofish: 'MiroFish sim' }
const DEV: Array<['phone' | 'desktop' | 'tablet', string]> = [['phone', 'Phone'], ['desktop', 'Desktop'], ['tablet', 'Tablet']]
const short = (n: number) => (n >= 1000 ? `${n / 1000}k` : String(n))
const usd = (n: number) => (n < 1 ? `$${n.toFixed(2)}` : `$${+n.toFixed(2)}`)
const name = (p: string) => (p === '*' ? 'Default' : p)
const ago = (at: number) => { const m = Math.max(1, Math.round((Date.now() - at) / 60e3)); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago` }
const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); return true } catch { return false } }

/** One segmented choice as a radio group. */
// A saved value off the preset list (an older or hand-edited profile) still shows as picked.
const withValue = <T extends string | number>(options: Array<[T, string]>, value: T): Array<[T, string]> =>
  options.some(o => o[0] === value) ? options : [...options, [value, typeof value === 'number' ? short(value) : value]]

function Seg<T extends string | number>({ label, options: given, value, onChange }: { label: string; options: Array<[T, string]>; value: T; onChange: (v: T) => void }) {
  const options = withValue(given, value)
  const move = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!d) return
    e.preventDefault()
    const next = options[(i + d + options.length) % options.length][0]
    onChange(next)
    ;(e.currentTarget.parentElement?.querySelector(`[data-v="${next}"]`) as HTMLElement | null)?.focus()
  }
  return (
    <div className="lab-seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text], i) => (
        <button key={String(v)} type="button" role="radio" data-v={String(v)} aria-checked={v === value} tabIndex={v === value ? 0 : -1} onClick={() => onChange(v)} onKeyDown={e => move(e, i)}>{text}</button>
      ))}
    </div>
  )
}

/** Segments from 520px up, a select below it so the choice stays on one line. */
function Choice<T extends string | number>({ label, options: given, value, onChange }: { label: string; options: Array<[T, string]>; value: T; onChange: (v: T) => void }) {
  const options = withValue(given, value)
  return (
    <>
      <span className="lab-wide"><Seg label={label} options={options} value={value} onChange={onChange} /></span>
      <span className="lab-narrow"><Pick label={label} options={options.map(([v, t]) => [String(v), t] as [string, string])} value={String(value)} onChange={s => onChange((options.find(o => String(o[0]) === s) as [T, string])[0])} /></span>
    </>
  )
}

function Row({ label, hint, children, stack }: { label: string; hint?: string; children: ReactNode; stack?: boolean }) {
  return (
    <div className="lab-row" data-stack={stack || undefined}>
      <div className="lab-row-l"><span>{label}</span>{hint && <small>{hint}</small>}</div>
      <div className="lab-row-c">{children}</div>
    </div>
  )
}

function Card({ title, aside, children, id }: { title: string; aside?: ReactNode; children: ReactNode; id: string }) {
  return (
    <section className="lab-card" aria-labelledby={id}>
      <header><h3 id={id}>{title}</h3>{aside}</header>
      {children}
    </section>
  )
}


function Plan({ plan, project }: { plan?: TestPlan; project: string }) {
  const [copied, setCopied] = useFlash(false, 1800)
  if (!plan) return <p className="lab-empty">No plan for this kind yet.</p>
  const q = (s: string) => (/^[\w.-]+$/.test(s) ? s : `'${s.replace(/'/g, "'\\''")}'`)
  // Default has no --project: crowd-ab falls back to the '*' profile
  const cmd = `node ~/.claude/skills/crowd-ab/scripts/crowd-ab.mjs --plan${project === '*' ? '' : ` --project ${q(project)}`} --kind ${plan.kind}`
  return (
    <>
      <ol className="lab-steps">
        {plan.steps.map((s, i) => (
          <li key={i} data-advisory={s.advisory || undefined}>
            <span className="lab-step-n" aria-hidden>{i + 1}</span>
            <div>
              <p><b>{TOOL[s.tool]}</b><span className="lab-n">{s.n.toLocaleString('en-US')}</span>{s.advisory && <em className="lab-tag">Advises only</em>}</p>
              <p className="lab-detail">{s.detail}</p>
              <p className="lab-why">{s.why}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="lab-total">
        <span><b>{usd(plan.cost)}</b> total</span><span><b>{plan.minutes}</b> min</span>
        <button type="button" className="lab-btn" onClick={async () => setCopied(await copy(cmd))}>{copied ? 'Copied' : 'Copy command'}</button>
      </div>
    </>
  )
}

function Agreement({ lab }: { lab: TestLab }) {
  const kinds = KINDS.filter(([k]) => lab.agreement.some(a => a.kind === k))
  const tools = (['jev', 'panel', 'mirofish'] as TestTool[]).filter(t => lab.agreement.some(a => a.tool === t))
  if (!tools.length) return <p className="lab-empty">Pick a winner on a few runs and the tools get scored here.</p>
  return (
    <div className="lab-matrix" role="table" aria-label="How often each tool matched your pick">
      <div role="row" className="lab-mx-h"><span role="columnheader">Tool</span>{kinds.map(([k, t]) => <span role="columnheader" key={k}>{t}</span>)}</div>
      {tools.map(t => (
        <div role="row" key={t}>
          <span role="rowheader">{TOOL[t]}</span>
          {kinds.map(([k]) => {
            const a = lab.agreement.find(x => x.tool === t && x.kind === k)
            return (
              <span role="cell" key={k} className="lab-cell">
                {a ? <><i aria-hidden style={{ ['--p' as string]: `${Math.round((100 * a.agreed) / a.total)}%` }} data-low={a.agreed / a.total < 0.5 || undefined} /><small>{a.agreed} of {a.total}</small></> : <small aria-label="no runs">none</small>}
              </span>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function RunRow({ run, send }: { run: TestLabRun; send: (c: HubCommand) => void }) {
  const opts = run.winner ? [...new Set([run.winner, ...run.labels])] : run.labels
  return (
    <li className="lab-run">
      <div className="lab-run-main">
        <p><b>{TOOL[run.tool]}</b>{run.kind && <span className="lab-tag">{run.kind}</span>}<span className="lab-mute">{run.project} · {ago(run.at)}</span></p>
        <p className="lab-detail">{run.goal || 'No goal recorded'}</p>
        <p className="lab-mute">{run.winner ? <><b className="lab-win">{run.winner}</b>{run.rate !== undefined && ` ${Math.round(run.rate * 1000) / 10}%`} · </> : 'No winner · '}{run.n.toLocaleString('en-US')} {run.tool === 'jev' ? 'personas' : run.tool === 'panel' ? 'voters' : 'agents'}{run.cost !== undefined && ` · ${usd(run.cost)}`}</p>
      </div>
      {opts.length > 0 && (
        <label className="lab-pick"><span>Your pick</span>
          <select className="hub-select" aria-label={`Your pick for ${run.goal || run.id}`} value={run.picked ?? ''} onChange={e => e.target.value && send({ type: 'hub-test-pick', run: run.id, picked: e.target.value })}>
            {!run.picked && <option value="">Choose</option>}
            {opts.map(o => <option key={o} value={o}>{o}{o === run.winner ? ' (winner)' : ''}</option>)}
          </select>
        </label>
      )}
    </li>
  )
}

/** Test Lab: per-project testing styles, the recommended test per kind of change, and what past runs taught. */
export function LabPage({ lab, projects, send }: { lab?: TestLab; projects: Project[]; send: (c: HubCommand) => void }) {
  const [sel, setSel] = useState('*')
  const [kind, setKind] = useState<TestKind>('layout')
  const [saved, flashSaved] = useFlash(false, 1600)
  const [draft, setDraft] = useState<TestProfile | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const profiles = lab?.profiles ?? []
  const screens = lab?.screens ?? []
  const star = profiles.find(p => p.project === '*')
  const own = profiles.find(p => p.project === sel)
  // A project with screens and no profile of its own runs on the default; editing it saves its own.
  const base = own ?? (star && screens.includes(sel) ? { ...star, project: sel } : star)
  const p = draft && draft.project === base?.project ? draft : base
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => { setDraft(null) }, [sel])
  const listed = useMemo(() => [...profiles.map(x => x.project), ...screens.filter(s => !profiles.some(q => q.project === s))], [profiles, screens])
  const free = useMemo(() => projects.filter(x => !listed.includes(x.name)), [projects, listed])
  if (!lab || !base || !p) return <div className="lab"><p className="lab-empty">No test profiles yet.</p></div>

  // a pending text save is replaced by the next change, which carries the draft, so both edits land
  const save = (next: TestProfile, wait = 0) => {
    setDraft(next)
    clearTimeout(timer.current)
    const go = () => { send({ type: 'hub-test-profile', profile: { ...next, updatedAt: Date.now() } }); flashSaved(true) }
    if (wait) timer.current = setTimeout(go, wait); else go()
  }
  const crowd = (o: Partial<TestProfile['crowd']>, wait?: number) => save({ ...p, crowd: { ...p.crowd, ...o } }, wait)
  const mf = (o: Partial<TestProfile['mirofish']>, wait?: number) => save({ ...p, mirofish: { ...p.mirofish, ...o } }, wait)
  const react = (o: Partial<TestProfile['react']>) => save({ ...p, react: { ...p.react, ...o } })
  const setApp = (app: TestApp) => { const [ph, de, ta] = MIX[app]; save({ ...p, app, crowd: { ...p.crowd, device: { phone: ph, desktop: de, tablet: ta } } }) }
  const add = (project: string) => {
    const d = profiles.find(x => x.project === '*') ?? base
    send({ type: 'hub-test-profile', profile: { ...d, project, updatedAt: Date.now() } })
    setSel(project)
  }
  const plans = (lab.plans.find(x => x.project === p.project) ?? lab.plans.find(x => x.project === '*'))?.plans ?? []
  const dev = p.crowd.device
  const ab = p.crowd.on || p.mirofish.on
  const local = lab.localOnly !== false
  const abHint = p.project === '*' ? 'Default for projects with screens' : screens.includes(p.project) ? 'Suggested: on, it has screens' : 'Suggested: off, no screens found'
  const missing = [['Crowd test', lab.missing?.crowd], ['MiroFish', lab.missing?.mirofish]].filter((m): m is [string, string] => !!m[1])
  const runs = lab.runs.filter(r => sel === '*' || r.project === sel || !r.project)

  return (
    <div className="lab pk-page" key={p.project}>
      <div className="lab-projects">
        <div className="lab-seg" role="radiogroup" aria-label="Project">
          {listed.map(x => <button key={x} type="button" role="radio" aria-checked={x === sel} onClick={() => setSel(x)}>{name(x)}</button>)}
        </div>
        {free.length > 0 && (
          <select className="hub-select lab-add" aria-label="Add project" value="" onChange={e => e.target.value && add(e.target.value)}>
            <option value="">Add project</option>
            {free.map(x => <option key={x.path} value={x.name}>{x.name}</option>)}
          </select>
        )}
        <span className="lab-saved" role="status" aria-live="polite" data-on={saved || undefined}>{saved ? 'Saved' : ''}</span>
      </div>

      <div className="lab-cols">
        <div className="lab-col">
          <Card id="lab-h-plan" title="Recommended test" aside={<Pick label="Kind of change" options={KINDS} value={kind} onChange={v => setKind(v as TestKind)} />}>
            <div className="lab-kinds"><Seg label="Kind of change" options={KINDS} value={kind} onChange={setKind} /></div>
            <Plan plan={plans.find(x => x.kind === kind)} project={p.project} />
          </Card>
          <Card id="lab-h-learn" title="What it learned">
            <Agreement lab={lab} />
            {lab.lessons.length > 0 && (
              <ul className="lab-lessons">{lab.lessons.map((l, i) => <li key={i}><p>{l.text}</p><small>{ago(l.at)}</small></li>)}</ul>
            )}
          </Card>
        </div>

        <div className="lab-col">
          <Card id="lab-h-local" title="Every project">
            <Row label="Local models only" hint="Jev and MiroFish run on Ollama; no chat can reach OpenRouter">
              <button type="button" role="switch" className="hub-switch lab-local" aria-checked={local} aria-label="Local models only" onClick={() => { send({ type: 'hub-test-local', on: !local }); flashSaved(true) }}><span aria-hidden /></button>
            </Row>
          </Card>
          <Card id="lab-h-style" title={`Testing style: ${name(p.project)}`} aside={own && p.project !== '*' ? <button type="button" className="lab-link" onClick={() => { send({ type: 'hub-test-profile-delete', project: p.project }); setSel('*') }}>Remove</button> : undefined}>
            <Row label="A/B testing" hint={abHint}>
              <button type="button" role="switch" className="hub-switch lab-ab" aria-checked={ab} aria-label="A/B testing" onClick={() => save({ ...p, crowd: { ...p.crowd, on: !ab }, mirofish: { ...p.mirofish, on: !ab } })}><span aria-hidden /></button>
            </Row>
            {missing.length > 0 && <p className="lab-ab-warn">{missing.map(([t, why]) => <span key={t}><b>{t} cannot run yet.</b> {why}</span>)}</p>}
            <Row label="App type" hint="Sets the device mix"><Choice label="App type" options={APPS} value={p.app} onChange={setApp} /></Row>
            <Row label="Audience" stack>
              <textarea className="lab-text" aria-label="Audience" rows={2} defaultValue={p.audience} onChange={e => save({ ...p, audience: e.target.value }, 600)} />
            </Row>

            <h4 className="lab-sub">Crowd</h4>
            <Row label="Crowd test" hint="Simulated users vote on options"><Switch label="Crowd test" on={p.crowd.on} onChange={v => crowd({ on: v })} /></Row>
            <div className="lab-group" data-off={!p.crowd.on || undefined}>
              <Row label="Personas"><Choice label="Personas" options={PERSONAS.map(n => [n, short(n)] as [number, string])} value={p.crowd.personas} onChange={v => crowd({ personas: v })} /></Row>
              <Row label="Option order" hint="Swapping order cancels position bias"><Seg label="Option order" options={[['one', 'One way'], ['both', 'Both ways'], ['rotate', 'Rotate']]} value={p.crowd.orders} onChange={v => crowd({ orders: v })} /></Row>
              <Row label="Haiku panel" hint="A small second opinion"><span className="lab-inline">
                <Switch label="Haiku panel" on={p.crowd.panel} onChange={v => crowd({ panel: v })} />
                <input className="lab-num" type="number" inputMode="numeric" min={10} max={200} step={10} aria-label="Panel size" disabled={!p.crowd.panel} value={p.crowd.panelSize} onChange={e => crowd({ panelSize: Math.max(10, Math.min(200, +e.target.value || 10)) }, 500)} />
              </span></Row>
              <Row label="Device mix" hint="Shares always add to 100" stack>
                <div className="lab-mix" role="img" aria-label={`Phone ${dev.phone}, desktop ${dev.desktop}, tablet ${dev.tablet} percent`}>
                  {DEV.map(([k, t]) => <span key={k} data-k={k} style={{ flexGrow: dev[k] }}>{dev[k] >= 24 ? `${t} ${dev[k]}` : ''}</span>)}
                </div>
                <div className="lab-sliders">
                  {DEV.map(([k, t]) => (
                    <label key={k}><span>{t} <b>{dev[k]}%</b></span>
                      <input type="range" min={0} max={100} value={dev[k]} aria-label={`${t} share`} onChange={e => crowd({ device: rebalance(dev, k, +e.target.value) }, 400)} />
                    </label>
                  ))}
                </div>
              </Row>
              <Row label="Cost cap" hint="A run stops here">
                <span className="lab-inline"><span aria-hidden>$</span><input className="lab-num" type="number" inputMode="decimal" min={0} step={0.5} aria-label="Cost cap in dollars" value={p.crowd.cap} onChange={e => crowd({ cap: Math.max(0, +e.target.value || 0) }, 500)} /></span>
              </Row>
              <Row label="Verdict" hint="When a winner counts"><Seg label="Verdict rule" options={[['all-agree', 'All agree'], ['majority', 'Majority']]} value={p.crowd.verdict} onChange={v => crowd({ verdict: v })} /></Row>
            </div>

            <h4 className="lab-sub">MiroFish</h4>
            <Row label="MiroFish sim" hint="Agents talk it through over rounds"><Switch label="MiroFish sim" on={p.mirofish.on} onChange={v => mf({ on: v })} /></Row>
            <div className="lab-group" data-off={!p.mirofish.on || undefined}>
              <Row label="Agents"><Seg label="Agents" options={[10, 20, 30, 40, 50, 100].map(n => [n, String(n)] as [number, string])} value={p.mirofish.agents} onChange={v => mf({ agents: v })} /></Row>
              <Row label="Rounds"><Seg label="Rounds" options={[4, 8, 10, 12, 20, 30].map(n => [n, String(n)] as [number, string])} value={p.mirofish.rounds} onChange={v => mf({ rounds: v })} /></Row>
              <Row label="Model" hint="Auto picks a free one"><Seg label="Model tier" options={[['auto', 'Auto'], ['free', 'Free'], ['local', 'Local']]} value={p.mirofish.tier} onChange={v => mf({ tier: v })} /></Row>
              <Row label="People" hint="One per line" stack>
                <textarea className="lab-text" aria-label="People seed" rows={3} defaultValue={p.mirofish.people} onChange={e => mf({ people: e.target.value }, 600)} />
              </Row>
            </div>

            <h4 className="lab-sub">When a test ends</h4>
            <Row label="No winner"><Seg label="No winner" options={[['report', 'Report it'], ['rerun-bigger', 'Run bigger'], ['split-changes', 'Split it']]} value={p.react.noWinner} onChange={v => react({ noWinner: v })} /></Row>
            <Row label="Regression"><Seg label="Regression" options={[['flag', 'Flag it'], ['revert', 'Revert']]} value={p.react.regression} onChange={v => react({ regression: v })} /></Row>
            <Row label="Repeat reason" hint="Flag a complaint seen this many times"><Seg label="Repeat reason threshold" options={[2, 3, 4, 5, 8].map(n => [n, `${n}x`] as [number, string])} value={p.react.reasonRepeat} onChange={v => react({ reasonRepeat: v })} /></Row>
            <Row label="Show me the top two"><Switch label="Show me the top two" on={p.react.showTop2} onChange={v => react({ showTop2: v })} /></Row>
          </Card>
        </div>
      </div>

      <Card id="lab-h-runs" title="Recent runs">
        {runs.length ? <ul className="lab-runs">{runs.map(r => <RunRow key={r.id} run={r} send={send} />)}</ul> : <p className="lab-empty">No runs for this project yet.</p>}
      </Card>
    </div>
  )
}
