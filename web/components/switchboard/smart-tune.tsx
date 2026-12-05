'use client'
import { useState, type ReactNode } from 'react'
import type { SmartSettings, SmartState, SmartTunedKind, SwitchboardControls, SwitchboardKey } from '@/lib/hub-types'
import { KINDS, MARGIN_RANGE, MIN_N_RANGE, MODE_TEXT, REACH, taskName, SMART_TASKS, SMART_TUNED, TUNE_OPTIONS, applySmartSet, builtInShort, rulesLine, settingsLine, shownSettings, effectivePick, pts, smartFlow, thresholdText, tuneOf, type SmartSet } from '@/lib/smart-flow'
import type { HubCommand } from '@/lib/vscode-bridge'
import { FlowSteps, type FlowStep } from './flow-steps'
import { Pick, Switch } from './gear'
import { Sec, Seg } from './page-kit'
import './smart-tune.css'

type Send = (m: HubCommand) => void
type Tune = { smart: SmartState; settings: SmartSettings; set: (c: SmartSet) => void }

const SWITCHES: Array<[SwitchboardKey, string, string]> = [
  ['autoPick', 'Auto pick per task', 'New chats and To-do runs get model and effort from the task'],
  ['smartModelSwitch', 'Smart model switch', 'Roles move up a model when a cheap one misses'],
  ['codexFirst', 'Codex first', 'Engineer and code review jobs go to Codex when it has room'],
]

/** Settings with the last change applied at once; the hub's copy takes over once it is as new. */
function useTune(smart: SmartState, send: Send): Tune {
  const [mine, setMine] = useState<SmartSettings | null>(null)
  const settings = shownSettings(mine, smart.settings)
  return { smart, settings, set: c => { setMine(applySmartSet(settings, c)); send({ type: 'hub-smart-set', ...c }) } }
}

function Switches({ controls, send }: { controls?: SwitchboardControls; send: Send }) {
  return (
    <ul className="st-switches" aria-label="Auto switches">
      {SWITCHES.map(([key, text, hint]) => (
        <li key={key}>
          <Switch label={text} text={text} on={controls?.[key] !== false} onChange={value => send({ type: 'hub-switchboard', key, value })} />
          <span>{hint}</span>
        </li>
      ))}
    </ul>
  )
}

function ModeSeg({ kind, t }: { kind: SmartTunedKind; t: Tune }) {
  return <Seg label={`${KINDS[kind].label} mode`} value={tuneOf(t.settings, kind).mode} onChange={mode => t.set({ kind, mode })} options={[['learn', 'Learn'], ['fixed', 'Fixed'], ['off', 'Off']]} />
}

function RulePick({ kind, task, t }: { kind: SmartTunedKind; task: string; t: Tune }) {
  const k = tuneOf(t.settings, kind)
  const e = effectivePick(t.smart.rates, t.settings, kind, task)
  return (
    <>
      <Pick label={`${KINDS[kind].label} for ${task} tasks`} value={k.rules[task] ?? ''} muted={!k.rules[task]} disabled={k.mode === 'off'}
        onChange={v => t.set({ kind, task, value: v || null })} options={[['', builtInShort(kind, task)], ...TUNE_OPTIONS[kind].map(v => [v, v] as [string, string])]} />
      {e.source === 'learned' && <span className="st-learned">Learning picks {e.value}</span>}
    </>
  )
}

function Stepper({ label, value, text, range: [lo, hi], step, onChange }: { label: string; value: number; text: string; range: readonly [number, number]; step: number; onChange: (v: number) => void }) {
  const to = (v: number) => onChange(Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100)
  return (
    <span className="st-stepper" role="group" aria-label={label}>
      <span className="st-stepper-l">{label}</span>
      {/* aria-disabled, not disabled: a disabled button drops keyboard focus at the limit */}
      <button type="button" className="hub-btn sm" aria-label={`${label}: lower`} aria-disabled={value <= lo} onClick={() => value > lo && to(value - step)}>&minus;</button>
      <output aria-live="polite">{text}</output>
      <button type="button" className="hub-btn sm" aria-label={`${label}: raise`} aria-disabled={value >= hi} onClick={() => value < hi && to(value + step)}>+</button>
    </span>
  )
}

function Thresholds({ t }: { t: Tune }) {
  const k = tuneOf(t.settings, 'ponytail')
  return (
    <span className="st-steppers">
      <Stepper label="Judged picks needed" value={k.minN} text={String(k.minN)} range={MIN_N_RANGE} step={1} onChange={minN => t.set({ minN })} />
      <Stepper label="Must beat the rule by" value={k.margin} text={`${pts(k.margin)} points`} range={MARGIN_RANGE} step={0.05} onChange={margin => t.set({ margin })} />
    </span>
  )
}

const SMOOTH = 'Kept rate: the judged picks the chat kept, smoothed as (kept + 1) / (judged + 2) so a new option needs a real lead.'

function TaskChips({ task, text }: { task?: string; text: string }) {
  const all: readonly string[] = !task || (SMART_TASKS as readonly string[]).includes(task) ? SMART_TASKS : [...SMART_TASKS, task]
  return (
    <span className="st-tasklit">
      <span className="sr-only">{text}. </span>
      <span className="st-chips" aria-hidden>{all.map(x => <span key={x} data-on={x === task || undefined}>{x}</span>)}</span>
    </span>
  )
}

/** The kind's steps, its per-task values inside Base pick and the thresholds inside Learned check. */
function Diagram({ kind, t }: { kind: SmartTunedKind; t: Tune }) {
  const f = smartFlow(t.smart, t.settings, kind)
  const k = tuneOf(t.settings, kind)
  const detail = (id: string, text: string): ReactNode => {
    if (id === 'task') return <TaskChips task={f.lit} text={text} />
    if (id === 'base') return (
      <span className="st-in">
        <span>{text}</span>
        {TUNE_OPTIONS[kind].length ? (
          <span className="st-rules">
            {SMART_TASKS.map(task => <span key={task} className="st-rule" data-on={task === f.lit || undefined}><span className="st-rule-t">{taskName(task)}</span><RulePick kind={kind} task={task} t={t} /></span>)}
          </span>
        ) : <span>No per-task values: the Recommended option, else the first.</span>}
      </span>
    )
    if (id === 'check') return (
      <span className="st-in">
        <span>{text}</span>
        <Thresholds t={t} />
        <span>{thresholdText(k.minN, k.margin)} {SMOOTH}{k.mode !== 'learn' && ' Thresholds count in Learn mode only.'}</span>
      </span>
    )
    return text
  }
  const steps: FlowStep[] = f.steps.map(s => ({ ...s, detail: detail(s.id, s.detail) }))
  return <FlowSteps label={`How a ${KINDS[kind].label.toLowerCase()} pick is made`} steps={steps} loop={f.loop} stack />
}

function ResetAll({ t }: { t: Tune }) {
  return <button type="button" className="hub-btn sm" onClick={() => t.set({ reset: true })}>Reset all</button>
}

/** Every kind's mode and values on one short list; the picked row is walked through below. */
function Overview({ kind, setKind, t }: { kind?: SmartTunedKind; setKind: (k: SmartTunedKind) => void; t: Tune }) {
  return (
    <Sec id="st-all" title="All settings" note={`${settingsLine(t.settings)} Pick a kind to open its steps and set its values.`}>
      <ul className="st-over" aria-label="Settings per kind">
        {SMART_TUNED.map(kd => (
          <li key={kd} data-on={kd === kind || undefined}>
            <button type="button" className="st-over-k" aria-pressed={kd === kind} onClick={() => setKind(kd)}>
              <strong>{KINDS[kd].label}</strong><span>{KINDS[kd].short}</span>
            </button>
            <ModeSeg kind={kd} t={t} />
            <span className="st-over-v">{rulesLine(t.settings, kd)}</span>
          </li>
        ))}
      </ul>
      <dl className="st-legend">
        <div><dt>Learn</dt><dd>{MODE_TEXT.learn}</dd></div>
        <div><dt>Fixed</dt><dd>{MODE_TEXT.fixed}</dd></div>
        <div><dt>Off</dt><dd>{MODE_TEXT.off}</dd></div>
      </dl>
    </Sec>
  )
}

// on a phone the opened steps sit a screen below the list: bring their heading into view
function showWalk() {
  const el = document.getElementById('st-walk')
  if (el && el.getBoundingClientRect().top > innerHeight - 80) el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}

/** Live > Smart tuning: hit rates first, every kind's mode in one list, then the picked kind's steps (folded until a kind is picked). summary: hit rate per kind; results: best picks and newest picks. */
export function SmartTune({ smart, controls, send, summary, results }: { smart: SmartState; controls?: SwitchboardControls; send: Send; summary: ReactNode; results: ReactNode }) {
  const t = useTune(smart, send)
  const [kind, setKind] = useState<SmartTunedKind>('ponytail')
  const [open, setOpen] = useState(false)
  const mode = tuneOf(t.settings, kind).mode
  return (
    <div className="st">
      <Sec id="st-did" title="How picks did" note="Share of judged picks kept, per kind.">{summary}</Sec>
      <div className="st-bar">
        <Switches controls={controls} send={send} />
        <p className="st-reach">{REACH} Reset all puts every kind back to Learn with the built-in values and thresholds. <ResetAll t={t} /></p>
      </div>
      <Overview kind={open ? kind : undefined} setKind={k => { setKind(k); setOpen(true); requestAnimationFrame(() => showWalk()) }} t={t} />
      <details id="st-walk" className="lv-fold st-walkfold" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
        <summary>{KINDS[kind].label}, step by step: values per task and learning thresholds</summary>
        <p className="st-reach">{KINDS[kind].about}</p>
        <div className="st-moderow">
          <button type="button" className="hub-btn sm" onClick={() => t.set({ kind, reset: true })}>Reset {KINDS[kind].label}</button>
          <span className="st-modeline">{MODE_TEXT[mode]}</span>
        </div>
        <div className="st-walk"><Diagram kind={kind} t={t} /></div>
      </details>
      <details className="lv-fold"><summary>Best pick per task and newest picks</summary>{results}</details>
    </div>
  )
}
