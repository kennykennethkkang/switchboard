'use client'
import { useState } from 'react'
import type { ReactNode } from 'react'
import type { CrowdLive, HubState, LocalModel, MacLoad, MirofishReport, MirofishState, Project, SwitchboardControls, TestLab, TestLiveRun } from '@/lib/hub-types'
import { brief, crowdRunSteps, crowdSettings, crowdSteps, labProfile, localSteps, mirofishRunSteps, mirofishSettings, mirofishSteps, runSteps, sourceSteps, type Step } from '@/lib/live-flow'
import { crowdStory, localModelStory, mfRunning, mirofishStory, type Story } from '@/lib/live-story'
import { runningChecks } from '@/lib/source-check'
import type { SmartState } from '@/lib/smart'
import type { HubCommand } from '@/lib/vscode-bridge'
import { SmartTab } from './smart-select'
import { PageStats, Seg } from './page-kit'
import { SourceCheckCard } from './source-check-card'
import { FlowSteps } from './flow-steps'
import { LabPage } from './lab-page'
import { MacLoadPanel } from './mac-load'
import { runningJobs } from '@/lib/mac-load'
import './live-page.css'

type Send = (m: HubCommand) => void

/** Runs still moving: a chat's test, check, build or browser, a MiroFish sim in its rounds or report, a crowd-ab run not ended, a source check still being written. */
export const liveCount = (h: Pick<HubState, 'mirofish' | 'crowdAb'> & Partial<Pick<HubState, 'sourceChecks' | 'localModels' | 'macLoad'>>) =>
  runningJobs(h.macLoad) + (h.mirofish && mfRunning(h.mirofish) ? 1 : 0) + (h.crowdAb && !h.crowdAb.ended && !h.crowdAb.stopped ? 1 : 0) + (h.localModels?.length ?? 0) + runningChecks(h.sourceChecks)

const tone = (s: Story) => s.tone === 'bad' ? 'bad' : s.tone === 'done' ? 'done' : 'run'
const when = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) }
const notEnglish = (t: string) => /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(t)
const pct = (n: number, of: number) => of ? Math.round(n / of * 100) : 0

// Enough Markdown for MiroFish reports: headings, rules, quotes, lists, bold, paragraphs.
const inline = (t: string): ReactNode[] => t.split(/(\*\*[^*]+\*\*)/g).map((p, i) => p.startsWith('**') && p.endsWith('**') ? <strong key={i} style={{ color: 'var(--hub-ink)' }}>{p.slice(2, -2)}</strong> : p)
function ReportText({ markdown }: { markdown: string }) {
  const blocks = markdown.replace(/\r/g, '').split(/\n{2,}/).map(b => b.trim()).filter(Boolean)
  return <div style={{ display: 'grid', gap: 12, fontSize: 14, lineHeight: 1.65, color: 'var(--hub-body)' }}>
    {blocks.map((b, i) => {
      if (/^(-{3,}|\*{3,})$/.test(b)) return <hr key={i} style={{ border: 0, borderTop: '1px solid var(--hub-hair)', margin: '4px 0', width: '100%' }} />
      if (/^\d+\.\s/.test(b)) return <ol key={i} style={{ margin: 0, paddingLeft: 20, listStyle: 'decimal' }}>{b.split('\n').map((l, j) => <li key={j}>{inline(l.replace(/^\d+\.\s+/, ''))}</li>)}</ol>
      const h = b.match(/^(#{1,6})\s+(.*)$/)
      if (h) return <strong key={i} style={{ color: 'var(--hub-ink)', fontSize: h[1].length <= 2 ? 16 : 14, marginTop: 8 }}>{inline(h[2])}</strong>
      if (b.startsWith('>')) return <blockquote key={i} style={{ margin: 0, paddingLeft: 12, borderLeft: '2px solid var(--hub-hair-strong)', color: 'var(--hub-mute)' }}>{inline(b.replace(/^>\s?/gm, ''))}</blockquote>
      if (/^[-*]\s/.test(b)) return <ul key={i} style={{ margin: 0, paddingLeft: 18, listStyle: 'disc' }}>{b.split('\n').map((l, j) => <li key={j}>{inline(l.replace(/^[-*]\s+/, ''))}</li>)}</ul>
      return <p key={i} style={{ margin: 0 }}>{inline(b)}</p>
    })}
  </div>
}

/** One line a person can read before opening a report: the summary, else the quote or first paragraph. */
function takeaway(r: MirofishReport): string {
  if (r.summary) return r.summary
  const body = (r.markdown ?? '').replace(/^#\s+.*\n+/, '').split(/\n{2,}/).map(b => b.trim()).find(b => b && !/^#{1,6}\s/.test(b) && !/^(-{3,}|\*{3,})$/.test(b))
  return (body ?? '').replace(/^>\s?/gm, '').replace(/\*\*/g, '').replace(/\n/g, ' ')
}

// One report: takeaway on one line, the full text on demand.
function ReportRow({ r, send }: { r: MirofishReport; send: Send }) {
  return (
    <li className="lv-rep">
      <details>
        <summary>
          <span className="lv-r-title">{r.title}</span>
          <span className="lv-r-meta">{when(r.at)}</span>
          <span className="lv-r-take">{takeaway(r)}</span>
        </summary>
        <div className="lv-r-body">
          {r.requirement && <p className="lv-r-q"><b>The question:</b> {r.requirement}</p>}
          {!r.translated && notEnglish(`${r.title} ${r.markdown ?? ''}`) && <p className="lv-r-q" role="status">MiroFish wrote this one in Chinese. The English version is on the way and replaces it here in a minute or two.</p>}
          {r.markdown ? <ReportText markdown={r.markdown.replace(/^#\s+.*\n+/, '')} /> : r.summary && <p>{r.summary}</p>}
          <button type="button" className="hub-btn" onClick={() => send({ type: 'hub-mirofish-report', simId: r.simId })}>Open in VS Code</button>
        </div>
      </details>
    </li>
  )
}

function ReportList({ reports, send, max }: { reports: MirofishReport[]; send: Send; max?: number }) {
  const [all, setAll] = useState(false)
  const shown = max && !all ? reports.slice(0, max) : reports
  return (
    <>
      <ul className="lv-reps" aria-label="MiroFish reports">{shown.map(r => <ReportRow key={r.simId} r={r} send={send} />)}</ul>
      {shown.length < reports.length && <button type="button" className="hub-btn lv-more" onClick={() => setAll(true)}>Show all {reports.length} reports</button>}
    </>
  )
}

const mfPct = (m: MirofishState) => m.step === 'rounds' ? m.percent : m.step === 'report' ? m.reportPercent ?? 0 : 100
const crowdLive = (c?: CrowdLive) => !!c && !c.ended && !c.stopped

type Tab = 'run' | 'res' | 'rep' | 'smart' | 'setup' | 'how'
type Props = { smart?: SmartState; mirofish?: MirofishState; localModels?: LocalModel[]; crowd?: CrowdLive; reports?: MirofishReport[]; sourceChecks?: HubState['sourceChecks']; lab?: TestLab; projects?: Project[]; testRuns?: TestLiveRun[]; macLoad?: MacLoad; /** Switchboard's version in the window behind the page. */ version?: string; onChat: (id: string) => void; tab?: Tab; controls?: SwitchboardControls; send: Send }

const mins = (ms: number) => ms < 60e3 ? `${Math.max(1, Math.round(ms / 1000))} s` : ms < 90 * 60e3 ? `${Math.round(ms / 60e3)} min` : `${(ms / 3600e3).toFixed(1)} h`
const ago = (at: number) => `${mins(Date.now() - at)} ago`
// a run's steps in one strip, current step lit
const Rail = ({ label, steps }: { label: string; steps: Step[] }) => <FlowSteps rail label={label} steps={brief(steps)} />

// What the sim is doing: where it is, how long it ran, and the newest posts its agents wrote.
function MfDetail({ m }: { m: MirofishState }) {
  const facts = [
    m.step === 'rounds' ? `Round ${m.round} of ${m.rounds}` : m.step === 'report' ? `Report ${m.reportPercent ?? 0}%${m.reportSections ? `, ${m.reportSections} sections` : ''}` : 'Report written',
    m.elapsedMs !== undefined && `running ${mins(m.elapsedMs)}`,
    m.etaMs !== undefined && m.step === 'rounds' && `about ${mins(m.etaMs)} left`,
    m.feed?.length && `${new Set(m.feed.map(p => p.who)).size} agents posting`,
    m.simId,
  ].filter(Boolean)
  return (
    <div className="lv-det">
      <p className="lv-facts">{facts.join(' · ')}</p>
      {m.reportError && <p className="lv-err">{m.reportError}</p>}
      {!!m.feed?.length && <ul className="lv-feed" aria-label="Newest MiroFish posts">{m.feed.slice(0, 4).map((p, i) => (
        <li key={i}><b>{p.who}</b> <span>{p.action.toLowerCase().replace(/_/g, ' ')} on {p.platform}</span>{p.text && <q>{p.text}</q>}</li>
      ))}</ul>}
    </div>
  )
}

// Vote share per option and the newest ratings with their reasons.
function CrowdDetail({ c }: { c: CrowdLive }) {
  const total = c.votes.reduce((s, v) => s + v.n, 0) + c.noPreference
  return (
    <div className="lv-det">
      <ul className="lv-votes" aria-label="Votes so far">
        {c.votes.map(v => <li key={v.label}><span>{v.label}</span><i aria-hidden><s style={{ width: `${pct(v.n, total)}%` }} /></i><b>{v.n} · {pct(v.n, total)}%</b></li>)}
        {c.noPreference > 0 && <li data-none><span>No preference</span><i aria-hidden><s style={{ width: `${pct(c.noPreference, total)}%` }} /></i><b>{c.noPreference} · {pct(c.noPreference, total)}%</b></li>}
      </ul>
      <p className="lv-facts">{c.done} of {c.items} ratings · started {ago(c.startedAt)} · last rating {ago(c.lastAt)} · run {c.run}</p>
      {!!c.feed.length && <ul className="lv-feed" aria-label="Newest ratings">{c.feed.slice(0, 4).map((v, i) => (
        <li key={i}><b>{v.who}</b> <span>picked {v.option}{v.appeal !== undefined ? `, appeal ${v.appeal}/5` : ''}</span>{(v.why || v.reason) && <q>{v.why || v.reason}</q>}</li>
      ))}</ul>}
    </div>
  )
}

const RUN_PILL: Record<TestLiveRun['state'], string> = { running: 'Running', done: 'Finished', failed: 'Failed', stopped: 'Stopped', lost: 'Ended' }
const runTone = (r: TestLiveRun) => r.state === 'running' ? 'run' : r.state === 'done' ? 'done' : 'bad'
const runName = (r: TestLiveRun) => r.tool === 'crowd' ? 'Crowd test you started' : 'MiroFish run you started'

// A run started from Live: its goal, options and the last lines its program printed.
function YourRun({ r, send }: { r: TestLiveRun; send: Send }) {
  const end = r.state === 'failed' && r.code !== undefined ? ` (exit ${r.code})` : r.state === 'lost' ? ', no exit code (the Mac may have restarted)' : ''
  return (
    <RunRow name={runName(r)} pill={RUN_PILL[r.state]} tn={runTone(r)} line={`${r.goal} · ${r.labels.join(' vs ')} · ${r.project === '*' ? 'Default' : r.project} profile · ${ago(r.at)}${end}`} live={r.state === 'running'}>
      <Rail label={`${runName(r)}: steps`} steps={r.tool === 'crowd' ? crowdRunSteps(r) : mirofishRunSteps(r)} />
      {r.tail.length ? <pre className="lv-log" aria-label={`${runName(r)} output`}>{r.tail.join('\n')}</pre> : <p className="lv-facts">No output yet.</p>}
      {r.state === 'running' && <div className="lv-acts"><button type="button" className="hub-btn" onClick={() => send({ type: 'hub-test-stop', id: r.id })}>Stop</button></div>}
    </RunRow>
  )
}

type Opt = { label: string; text: string }
// Start a test from here; crowd-ab and sb-pilot take the rest from the project's profile in Setup.
function RunForm({ lab, send, onStarted }: { lab?: TestLab; send: Send; onStarted: () => void }) {
  const [tool, setTool] = useState<'crowd' | 'mirofish'>('crowd')
  const [project, setProject] = useState('*')
  const [goal, setGoal] = useState('')
  const [opts, setOpts] = useState<Opt[]>([{ label: 'A', text: '' }, { label: 'B', text: '' }])
  const min = tool === 'crowd' ? 2 : 1
  const shown = opts
  const prof = labProfile(lab, project)
  const ready = goal.trim() && shown.length >= min && shown.every(o => o.label.trim() && o.text.trim())
  const set = (i: number, o: Partial<Opt>) => setOpts(opts.map((x, j) => j === i ? { ...x, ...o } : x))
  const uses = prof && (tool === 'crowd'
    ? `${prof.crowd.personas.toLocaleString('en-US')} personas, cap $${prof.crowd.cap}, ${prof.crowd.device.phone}% phone${prof.crowd.on ? '' : ' (crowd tests are off for chats)'}`
    : `${prof.mirofish.agents} agents, ${prof.mirofish.rounds} rounds, ${prof.mirofish.tier} model${prof.mirofish.on ? '' : ' (MiroFish is off for chats)'}`)
  const go = () => {
    if (!ready) return
    send({ type: 'hub-test-run', tool, project, goal: goal.trim(), options: shown.map(o => ({ label: o.label.trim(), text: o.text })) })
    onStarted()
  }
  return (
    <section className="lv-form" aria-labelledby="lv-run-h">
      <h3 id="lv-run-h" className="lv-h3">Run a test</h3>
      <div className="lv-form-row">
        <Seg label="Test" value={tool} onChange={setTool} options={[['crowd', 'Crowd A/B'], ['mirofish', 'MiroFish']]} />
        {!!lab?.profiles.length && <select className="hub-select" aria-label="Profile" value={project} onChange={e => setProject(e.target.value)}>
          {lab.profiles.map(p => <option key={p.project} value={p.project}>{p.project === '*' ? 'Default profile' : p.project}</option>)}
        </select>}
      </div>
      <label className="lv-field"><span>Goal</span><input className="lab-text" value={goal} placeholder={tool === 'crowd' ? 'What the user is trying to do, for example "see what is running"' : 'What the simulation should answer'} onChange={e => setGoal(e.target.value)} /></label>
      {shown.map((o, i) => (
        <div key={i} className="lv-opt">
          <input className="lab-text" aria-label={`${tool === 'crowd' ? 'Option' : 'Seed'} ${i + 1} name`} value={o.label} onChange={e => set(i, { label: e.target.value })} />
          <textarea className="lab-text" rows={3} aria-label={`${tool === 'crowd' ? 'Option' : 'Seed'} ${i + 1} text`} placeholder={tool === 'crowd' ? 'Describe this option: layout, main text, buttons, colors' : 'Seed text: the design, the people, the question'} value={o.text} onChange={e => set(i, { text: e.target.value })} />
          {shown.length > min && <button type="button" className="hub-btn" aria-label={`Remove ${o.label || `option ${i + 1}`}`} onClick={() => setOpts(opts.filter((_, j) => j !== i))}>Remove</button>}
        </div>
      ))}
      <div className="lv-acts">
        {shown.length < 4 && <button type="button" className="hub-btn" onClick={() => setOpts([...opts, { label: String.fromCharCode(65 + opts.length), text: '' }])}>Add {tool === 'crowd' ? 'option' : 'seed'}</button>}
        <button type="button" className="hub-btn primary" disabled={!ready} onClick={go}>Run</button>
      </div>
      {uses && <p className="lv-facts">Uses {uses}. Change these under Testing style below.</p>}
    </section>
  )
}

const mfPill = (m: MirofishState, s: Story) => m.stalled && m.step === 'rounds' ? 'Stalled' : s.tone === 'bad' ? 'Needs a look' : m.step === 'done' ? 'Finished' : m.step === 'report' ? 'Writing' : 'Live'

function MfActs({ mirofish, send }: { mirofish: MirofishState; send: Send }) {
  return (
    <div className="lv-acts">
      <button type="button" className="hub-btn" onClick={() => send({ type: 'hub-mirofish-open', simId: mirofish.simId })}>Open in MiroFish</button>
      {mirofish.stalled && mirofish.step === 'rounds' && <button type="button" className="hub-btn" onClick={() => send({ type: 'hub-live-dismiss', kind: 'mirofish', id: mirofish.simId })}>Dismiss</button>}
    </div>
  )
}

// Dense row for the tabbed layout: name, state, progress bar, one line of detail.
function RunRow({ name, pill, tn, pct: p, line, live, children }: { name: string; pill: string; tn: string; pct?: number; line: string; live?: boolean; children?: ReactNode }) {
  return (
    <li className="lv-run" data-tone={tn} data-live={live}>
      <div className="lv-run-top"><span className="lv-k"><i className="lv-dot" aria-hidden />{name}</span><span className="lv-pill">{pill}</span></div>
      {p !== undefined && <div className="lv-prog" role="progressbar" aria-label={`${name} progress`} aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${p}%` }} /></div>}
      <p className="lv-run-line">{line}</p>
      {children}
    </li>
  )
}

function RunningRows({ mirofish, localModels, crowd, sourceChecks, testRuns, send, onTab }: Pick<Props, 'mirofish' | 'localModels' | 'crowd' | 'sourceChecks' | 'testRuns' | 'send'> & { onTab: (t: Tab) => void }) {
  const mine = (testRuns ?? []).filter(r => r.state === 'running')
  const cs = crowd && crowdStory(crowd), ms = mirofish && mirofishStory(mirofish)
  const checks = (sourceChecks ?? []).filter(r => !r.done)
  const showCrowd = crowd && cs && crowdLive(crowd), showMf = mirofish && ms && mfRunning(mirofish)
  // a run started here that already shows as the crowd or MiroFish row: one card, with the run's Stop on it
  const shared = (r: TestLiveRun) => r.tool === 'crowd' ? !!showCrowd : !!showMf
  const stop = (tool: TestLiveRun['tool']) => mine.filter(r => r.tool === tool && shared(r)).map(r => <div key={r.id} className="lv-acts"><button type="button" className="hub-btn" onClick={() => send({ type: 'hub-test-stop', id: r.id })}>Stop the run you started</button></div>)
  const any = !!showCrowd || !!showMf || !!localModels?.length || checks.length > 0 || mine.length > 0
  if (!any) return (
    <div className="lv-empty">
      <p className="lv-idle">No crowd test, simulation or source check is running.</p>
      <div className="lv-acts">
        <button type="button" className="hub-btn" onClick={() => onTab('setup')}>Run a test in Setup</button>
        <button type="button" className="hub-btn" onClick={() => onTab('how')}>How each test works</button>
      </div>
    </div>
  )
  return (
    <ul className="lv-runs" aria-label="Running now">
      {crowd && cs && showCrowd && <RunRow name="Crowd test" pill="Live" tn={tone(cs)} pct={pct(crowd.done, crowd.items)} line={cs.line} live><Rail label="Crowd test: steps" steps={crowdSteps(crowd)} /><CrowdDetail c={crowd} />{stop('crowd')}</RunRow>}
      {mirofish && ms && showMf && <RunRow name="MiroFish simulation" pill={mfPill(mirofish, ms)} tn={tone(ms)} pct={mfPct(mirofish)} line={ms.line} live={mfRunning(mirofish)}><Rail label="MiroFish simulation: steps" steps={mirofishSteps(mirofish)} /><MfDetail m={mirofish} /><MfActs mirofish={mirofish} send={send} />{stop('mirofish')}</RunRow>}
      {mine.filter(r => !shared(r)).map(r => <YourRun key={r.id} r={r} send={send} />)}
      {localModels?.map(model => <RunRow key={model.name} name="Local model" pill="Loaded" tn="run" line={localModelStory(model)} live><Rail label="Local model: steps" steps={localSteps(model)} /></RunRow>)}
      {checks.map(r => <RunRow key={r.id} name="Source check" pill="Running" tn="run" live line={`${r.question} · ${r.sources.length} source${r.sources.length === 1 ? '' : 's'} scored so far`}><Rail label="Source check: steps" steps={sourceSteps(r)} /></RunRow>)}
    </ul>
  )
}

// What finished: the crowd verdict, if over, then the newest MiroFish takeaways.
function CrowdResult({ crowd, send }: { crowd?: CrowdLive; send: Send }) {
  if (!crowd || crowdLive(crowd)) return null
  const s = crowdStory(crowd)
  return (
    <div className="lv-res" data-tone={tone(s)}>
      <span className="lv-k">Crowd test</span>
      <strong>{s.head}</strong>
      <span className="lv-sub">{s.line}</span>
      <Rail label="Crowd test: steps" steps={crowdSteps(crowd)} />
      {crowd.stopped && !crowd.ended && <button type="button" className="hub-btn" onClick={() => send({ type: 'hub-live-dismiss', kind: 'crowd', id: crowd.run })}>Dismiss</button>}
    </div>
  )
}

// A sim that stopped, failed or saved its report is not running, so it is listed here with a way to clear it.
const mfOver = (m?: MirofishState) => !!m && !mfRunning(m)
function MfResult({ mirofish, send }: { mirofish?: MirofishState; send: Send }) {
  if (!mirofish || !mfOver(mirofish)) return null
  const s = mirofishStory(mirofish)
  return (
    <div className="lv-res" data-tone={tone(s)}>
      <span className="lv-k">MiroFish simulation</span>
      <strong>{s.head}</strong>
      <span className="lv-sub">{s.line}</span>
      <Rail label="MiroFish simulation: steps" steps={mirofishSteps(mirofish)} />
      <div className="lv-acts">
        <button type="button" className="hub-btn" onClick={() => send({ type: 'hub-mirofish-open', simId: mirofish.simId })}>Open in MiroFish</button>
        <button type="button" className="hub-btn" onClick={() => send({ type: 'hub-live-dismiss', kind: 'mirofish', id: mirofish.simId })}>Dismiss</button>
      </div>
    </div>
  )
}

const checkCards = (runs: NonNullable<HubState['sourceChecks']>, send: Send) => <div className="sc-list">{runs.map(r => <div key={r.id} className="lv-scx"><Rail label="Source check: steps" steps={sourceSteps(r)} /><SourceCheckCard run={r} send={send} compact /></div>)}</div>

// One process in depth: what it answers, every step (lit when a run is live) and the settings that steer it.
function Process({ id, title, why, live, steps, settings, onSetup }: { id: string; title: string; why: string; live?: boolean; steps: Step[]; settings?: [string, string][]; onSetup?: () => void }) {
  return (
    <section className="lv-how" aria-labelledby={`lv-how-${id}`}>
      <div className="lv-run-top">
        <h3 id={`lv-how-${id}`} className="lv-h3">{title}</h3>
        {live && <span className="lv-pill" data-tone="run">Live now</span>}
      </div>
      <p className="lv-how-why">{why}</p>
      <FlowSteps label={`${title}: steps`} steps={steps} />
      {!!settings?.length && <dl className="lv-set" aria-label={`${title} settings`}>{settings.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {onSetup && <div className="lv-acts"><button type="button" className="hub-btn" onClick={onSetup}>Change in Setup</button></div>}
    </section>
  )
}

function HowView({ lab, mirofish, crowd, localModels = [], sourceChecks = [], testRuns = [], onSetup }: Pick<Props, 'lab' | 'mirofish' | 'crowd' | 'localModels' | 'sourceChecks' | 'testRuns'> & { onSetup: () => void }) {
  const [project, setProject] = useState('*')
  const prof = labProfile(lab, project)
  // live state first, else the newest run started here, so a lit step is always real
  const cRun = testRuns.find(r => r.tool === 'crowd' && r.state === 'running'), mRun = testRuns.find(r => r.tool === 'mirofish' && r.state === 'running')
  const check = sourceChecks.find(r => !r.done) ?? sourceChecks[0], model = localModels[0], run = testRuns[0]
  return (
    <div className="lv-hows">
      <div className="lv-how-head">
        <p className="lv-how-why">Each test runs these steps in order. A lit step is where a live run is now; the settings come from the testing profile.</p>
        {(lab?.profiles.length ?? 0) > 1 && <select className="hub-select" aria-label="Profile" value={project} onChange={e => setProject(e.target.value)}>
          {lab!.profiles.map(p => <option key={p.project} value={p.project}>{p.project === '*' ? 'Default profile' : p.project}</option>)}
        </select>}
      </div>
      <Process id="crowd" title="Crowd test" why="Which option people would pick. Synthetic users rate each option alone; a quick read on preference, not proof real users agree."
        live={crowdLive(crowd) || !!cRun} steps={crowd ? crowdSteps(crowd, prof?.crowd) : cRun ? crowdRunSteps(cRun, prof?.crowd) : crowdSteps(undefined, prof?.crowd)} settings={prof && crowdSettings(prof)} onSetup={onSetup} />
      <Process id="mf" title="MiroFish simulation" why="What doubts come up when simulated people talk a design over. Free-text doubts only, never the verdict."
        live={(!!mirofish && mfRunning(mirofish)) || !!mRun} steps={mirofish ? mirofishSteps(mirofish, prof?.mirofish) : mRun ? mirofishRunSteps(mRun, prof?.mirofish) : mirofishSteps(undefined, prof?.mirofish)} settings={prof && mirofishSettings(prof)} onSetup={onSetup} />
      <Process id="runs" title="Tests started here" why="Run a test in Setup starts crowd-ab or sb-pilot in the background with the profile you pick. The newest run is lit."
        live={run?.state === 'running'} steps={runSteps(run)} settings={run ? [['Newest run', `${run.goal} (${RUN_PILL[run.state].toLowerCase()})`]] : undefined} onSetup={onSetup} />
      <Process id="sc" title="Source check" why="How far to trust the links behind an answer. Every link gets a score and a band with its reasons."
        live={!!check && !check.done} steps={sourceSteps(check)} settings={[['Sources', 'Up to 12 per check'], ['Kept here', 'Checks from the last 7 days']]} />
      <Process id="local" title="Local model" why="A model in this Mac's RAM, for $0 runs. MiroFish uses it on the local tier, and Jev while Local models only is on."
        live={!!model} steps={localSteps(model)} settings={prof ? [['MiroFish tier', prof.mirofish.tier === 'local' ? 'Local: always this model' : prof.mirofish.tier === 'auto' ? 'Auto: local when past runs did best with it and RAM allows' : 'Free: not used']] : undefined} onSetup={onSetup} />
    </div>
  )
}

export function LivePage({ mirofish, localModels, crowd, reports = [], sourceChecks = [], smart, lab, projects = [], testRuns = [], macLoad, version, onChat, tab: first = 'run', controls, send }: Props) {
  const [tab, setTab] = useState<Tab>(first)
  // a run started here is also the crowd or MiroFish row once its program writes progress; count it once
  const mine = testRuns.filter(r => r.state === 'running' && !(r.tool === 'crowd' ? crowdLive(crowd) : mirofish && mfRunning(mirofish))).length
  const ended = testRuns.filter(r => r.state !== 'running')
  const running = liveCount({ mirofish, localModels, crowdAb: crowd, sourceChecks, macLoad }) + mine
  const rates = smart?.rates ?? []
  const nAll = rates.reduce((s, r) => s + r.n, 0), kept = nAll ? Math.round(100 * rates.reduce((s, r) => s + r.useful, 0) / nAll) : undefined
  const done = (sourceChecks ?? []).filter(r => r.done)
  const resN = (mfOver(mirofish) ? 1 : 0) + (crowd && !crowdLive(crowd) ? 1 : 0) + Math.min(reports.length, 3) + done.length + ended.length
  const stats = <PageStats label="Live summary" items={[
    { label: 'Running now', value: running, tone: running ? 'blue' : undefined, hint: running ? undefined : 'all quiet', onClick: () => setTab('run') },
    { label: 'MiroFish reports', value: reports.length, hint: 'How simulated users reacted to a design', onClick: () => setTab('rep') },
    { label: 'Source checks', value: sourceChecks?.length ?? 0 },
    { label: 'Choices you kept', value: kept !== undefined ? `${kept}%` : 'none yet', tone: kept !== undefined && kept >= 80 ? 'green' : undefined, hint: nAll ? `Of ${nAll.toLocaleString('en-US')} automatic choices` : 'Choices made for you', onClick: () => setTab('smart') },
  ]} />

  return (
    <div className="lv lv-b pk-page">
      {stats}
      <Seg label="Live view" value={tab} onChange={setTab} options={[['run', 'Running', running], ['res', 'Results', resN], ['rep', 'Reports', reports.length], ['smart', 'Smart', smart?.picks.length ?? 0], ['setup', 'Setup'], ['how', 'How it works']]} />
      {tab === 'run' && <MacLoadPanel load={macLoad} version={version} onChat={onChat} send={send} />}
      {tab === 'run' && <RunningRows mirofish={mirofish} localModels={localModels} crowd={crowd} sourceChecks={sourceChecks} testRuns={testRuns} send={send} onTab={setTab} />}
      {tab === 'res' && <>
        <MfResult mirofish={mirofish} send={send} />
        <CrowdResult crowd={crowd} send={send} />
        {crowd && !crowdLive(crowd) && <CrowdDetail c={crowd} />}
        {!!ended.length && <ul className="lv-runs" aria-label="Tests you started">{ended.map(r => <YourRun key={r.id} r={r} send={send} />)}</ul>}
        {reports.slice(0, 3).map(r => <p key={r.simId} className="lv-line"><b>{r.title}</b><span>{takeaway(r)}</span></p>)}
        {resN === 0 && <p className="lv-idle">No results yet.</p>}
        {!!done.length && checkCards(done, send)}
      </>}
      {tab === 'rep' && (reports.length ? <ReportList reports={reports} send={send} /> : <p className="lv-idle">No reports saved yet.</p>)}
      {tab === 'smart' && <SmartTab smart={smart} controls={controls} send={send} />}
      {tab === 'setup' && <>
        <RunForm lab={lab} send={send} onStarted={() => setTab('run')} />
        <LabPage lab={lab} projects={projects} send={send} />
      </>}
      {tab === 'how' && <HowView lab={lab} mirofish={mirofish} crowd={crowd} localModels={localModels} sourceChecks={sourceChecks} testRuns={testRuns} onSetup={() => setTab('setup')} />}
    </div>
  )
}
