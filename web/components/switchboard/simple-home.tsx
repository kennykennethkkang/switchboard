'use client'
// Home's ask box and first-run card, and the view choice banner.
import { useMemo, useRef, useState } from 'react'
import type { HubState } from '@/lib/hub-types'
import type { HubCommand } from '@/lib/vscode-bridge'
import { Pick } from './gear'
import { showGuide } from './guide'
import { LOOP_WAIT_MS, useTidy, type Tidy } from './tidy-button'
import { autoLoop, loopText, mayLoop, pickOf, scheduleText, statsOf, taskLabel } from '@/lib/loop'
import { MODES } from './chat-loop'
import { AI_NAME, loopOn, nemotronNote, nemotronPick, onThisMac, startAi } from '@/lib/main-ai'
import './simple-home.css'

type FirstRun = NonNullable<HubState['firstRun']>
export type Step = Exclude<keyof FirstRun, 'dismissed'>
const STEPS: [Step, string, string][] = [
  ['github', 'Connect GitHub', 'Show how'],
  ['claude', 'Sign in to Claude', 'Sign in'],
  ['project', 'Pick a project folder', 'Choose'],
  ['chat', 'Start your first chat', 'Start'],
  ['approved', 'Approve a finished change', ''],
]
// What a ticked step was found from, so a tick nobody did by hand still makes sense.
const FOUND: Partial<Record<Step, string>> = { github: 'Found: the gh tool is signed in on this Mac' }

/** Shown while Coder view is unset: a small banner, neither option picked. */
export function ViewChoice({ onPick }: { onPick: (coder: boolean) => void }) {
  return (
    <section className="sh-choice" aria-labelledby="sh-choice-h">
      <div>
        <h2 id="sh-choice-h">How much should Switchboard show?</h2>
        <p>Simple is Home, Chats, Plan and Settings. Everything adds Live, Ship, Map and more. Change it any time in Settings.</p>
      </div>
      <div className="sh-choice-opts">
        <button type="button" className="hub-btn sm" onClick={() => onPick(false)}>Keep it simple</button>
        <button type="button" className="hub-btn sm" onClick={() => onPick(true)}>Show everything</button>
      </div>
    </section>
  )
}

/** compact: one line with the next step; full: every step with its button. All done reads as one line either way.
 *  ready: a chat waiting for its OK; the approve step opens it, and with none it says what it waits for. */
export function FirstRunCard({ run, onStep, onHide, compact, ready }: { run: FirstRun; onStep: (s: Step) => void; onHide: () => void; compact?: boolean; ready?: { name: string; open: () => void } }) {
  const [how, setHow] = useState(false)
  const done = STEPS.filter(([k]) => run[k]).length
  const next = STEPS.find(([k]) => !run[k])
  const act = (k: Step) => (k === 'github' ? setHow(h => !h) : k === 'approved' ? ready?.open() : onStep(k))
  const button = (k: Step, verb: string, main?: boolean) => k !== 'approved' ? <button type="button" className="hub-btn sm" data-next={main || undefined} onClick={() => act(k)}>{verb}</button>
    : ready ? <button type="button" className="hub-btn sm fr-ready" data-next={main || undefined} onClick={() => act(k)}>Review {ready.name}</button>
    : <span className="fr-wait">Waits for a chat to finish</span>
  const hint = how && <p className="fr-how">In Terminal, run <code>gh auth login</code> and follow the steps. This list ticks itself.</p>
  const head = (
    <div className="fr-head">
      <h2 id="fr-h">{next ? 'Get set up' : 'You are set up'}</h2>
      <span className="fr-n">{done} of {STEPS.length}</span>
      <span className="fr-bar" aria-hidden><b style={{ transform: `scaleX(${done / STEPS.length})` }} /></span>
      <button type="button" className="hub-link" onClick={() => showGuide()}>Open the guide</button>
      <button type="button" className="hub-btn sm fr-hide" onClick={onHide}>{next ? 'Hide' : 'Done'}</button>
    </div>
  )
  if (compact || !next) return (
    <section className="fr" data-compact aria-labelledby="fr-h">
      {head}
      {next && <p className="fr-next">Next: {next[1]} {button(next[0], next[2])}</p>}
      {hint}
    </section>
  )
  return (
    <section className="fr" aria-labelledby="fr-h">
      {head}
      <ol className="fr-steps">
        {STEPS.map(([k, text, verb]) => (
          <li key={k} data-done={run[k] || undefined}>
            <i aria-hidden>{run[k] && <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2 5.2 4.1 7.2 8 3" /></svg>}</i>
            <span>{text}<span className="sr-only">{run[k] ? ', done' : ', to do'}</span>{run[k] && FOUND[k] && <small className="fr-found">{FOUND[k]}</small>}</span>
            {!run[k] && button(k, verb, k === next[0])}
          </li>
        ))}
      </ol>
      {hint}
    </section>
  )
}

/** Starts a chat in the picked project; with no project yet it sends you to pick one. */
export function AskBox({ hub, send, onProject, tidy }: { hub: HubState; send: (c: HubCommand) => void; onProject: () => void; tidy?: Tidy }) {
  const here = hub.thisWindow ?? hub.lastWindow
  const [path, setPath] = useState('')
  const [text, setText] = useState('')
  const ai = startAi(hub), model = ai === 'nemotron' ? nemotronPick(hub) : undefined
  const td = useTidy(text, onThisMac(hub, ai) ? undefined : tidy, (word, means) => send({ type: 'hub-vocab', word, means }))
  const at = hub.projects.some(p => p.path === path) ? path : hub.projects.find(p => p.path === here)?.path ?? hub.projects[0]?.path ?? ''
  // Auto picks the loop from the words, as in New chat.
  const stats = useMemo(() => statsOf(hub.smart?.rates), [hub.smart?.rates])
  const goal = text.trim(), task = taskLabel(goal)
  const auto = loopOn(useMemo(() => autoLoop(goal, task, stats, hub.smart?.settings, td.loop), [goal, task, stats, hub.smart?.settings, td.loop]), ai)
  // The picker stays open while Start waits on Tidy.
  const atNow = useRef(at)
  atNow.current = at
  const start = async () => {
    if (!goal || !at || td.busy) return
    const t = (await td.final(text, mayLoop(goal) ? LOOP_WAIT_MS : undefined)).trim()
    const auto = loopOn(autoLoop(goal, task, stats, hub.smart?.settings, td.loopFor(text)), ai), loop = pickOf(auto, goal)
    send({ type: 'hub-new-chat', path: atNow.current, text: auto.mode === 'proactive' ? scheduleText(t) : t, remote: false, ...(ai !== 'claude' ? { ai } : {}), ...(loop ? { loop } : {}), smartLoop: { task, pick: auto.mode, why: auto.why } })
    setText('')
  }
  // On a key and never on a press: a page that moves under the mouse selects the wrong text.
  const show = (el: HTMLTextAreaElement) => requestAnimationFrame(() => { if (matchMedia('(pointer: fine)').matches) el.form?.scrollIntoView({ block: 'nearest' }) })
  return (
    <form className="sh-ask" onSubmit={e => { e.preventDefault(); start() }}>
      <label htmlFor="sh-ask">What should we work on?</label>
      <textarea id="sh-ask" rows={3} value={text} readOnly={td.busy} onChange={e => { setText(e.target.value); show(e.currentTarget) }} placeholder="Describe the task in a sentence, like: the login page breaks on phones"
        onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void start() } }} />
      {td.line}
      {goal && (auto.mode !== 'turn' || auto.about) && <p role="status" className="sh-hint">Auto: <b>{MODES.find(([m]) => m === auto.mode)?.[1]}{loopText(pickOf(auto, goal))}</b>, {auto.why}. {auto.mode === 'turn' ? 'Write "run on autopilot" to start it.' : 'Write "turn mode" to get one answer instead.'}</p>}
      {ai !== 'claude' && <p className="sh-hint">Runs on <b>{AI_NAME[ai]}</b>, your main AI. {model && nemotronNote(model)}</p>}
      <div className="sh-ask-row">
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', minWidth: 0 }}>
          {hub.projects.length
            ? <Pick label="Project" value={at} onChange={setPath} options={hub.projects.map(p => [p.path, p.name])} />
            : <button type="button" className="hub-btn" onClick={onProject}>Pick a project folder first</button>}
        </span>
        <button type="submit" className="hub-btn primary" disabled={!text.trim() || !at || td.busy}>{td.busy ? 'Tidying…' : 'Start chat'}</button>
      </div>
    </form>
  )
}
