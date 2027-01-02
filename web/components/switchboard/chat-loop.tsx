'use client'

// A chat's loop (Turn, Goal, Autopilot, Timer, Proactive), its time and cost line, and Save lessons, under its title.
import { useEffect, useId, useRef, useState, type PointerEvent } from 'react'
import type { ChatProfile, ChatRow } from '@/lib/hub-types'
import { projectName, splitVersion } from '@/lib/archive'
import { vscodeBridge, type HubCommand } from '@/lib/vscode-bridge'
import { budgetFill, budgetForm, budgetLine, budgetMsg, checkBackCount } from '@/lib/budget-ui'
import { indefiniteHint, loopRunning } from '@/lib/indefinite'
import { AUTOPILOT_DEFAULT, AUTOPILOT_HOURS, EVERY, ROUTINES_URL, everyText, hoursText, loopOf, loopText, pickOf, runTime, scheduleText, wanted, type AutoLoop, type Every, type LoopChoice, type LoopMode } from '@/lib/loop'
import type { LoopForm } from '@/lib/plan-opts'
import { Pick } from './gear'
import { LoopSwitch, LoopWhat, loopOffText, TaskBar, useLoopOff } from './chat-cards'
import { label } from './look'
import { worktreeOf } from './worktree-merge'
import { useEscape } from './use-popover'
import './chat-view.css'

const field = { font: 'inherit', padding: '7px 10px', borderRadius: 8, minWidth: 0, background: 'var(--hub-canvas)', color: 'var(--hub-ink)', border: '1px solid var(--hub-hair)' } as const
const mute = { margin: 0, fontSize: 13, color: 'var(--hub-mute)' } as const

export const MODES: Array<[LoopMode, string, string]> = [
  ['turn', 'Turn', 'Does the task, then waits for you'],
  ['goal', 'Goal', 'Keeps going until the goal is met'],
  ['autopilot', 'Autopilot', 'Improves the app on its own until time is up or you stop it'],
  ['timer', 'Timer', 'Sends a prompt on an interval while the chat is open'],
  ['proactive', 'Cloud routine', 'A cloud routine: runs on a schedule or a GitHub event, even with this Mac off'],
]
const AUTO: [LoopChoice, string, string] = ['auto', 'Auto', 'Picks one of these from your message']
/** The hover card per loop: what it is for, when it stops, and an example. */
export const LOOP_INFO: Record<LoopChoice, { use: string; stops: string; example: string }> = {
  auto: { use: 'Any message. It reads what you ask for: Turn, unless the chat should keep going (Goal), work on its own (Autopilot), check back (Timer) or, in Claude, run on a schedule (Cloud routine). Writing about autopilot does not start it.', stops: 'Like the mode it picks, shown below before you start. Click a mode to pick it yourself; each mode you change and each chat you approve teaches it.', example: 'Fix the login bug until all tests pass: Goal' },
  turn: { use: 'Questions, fixes and steps you want to look at before the next one.', stops: 'When it answers. You send the next message.', example: 'Why does the build fail on Windows?' },
  goal: { use: 'Long jobs with a clear finish: tests to pass, a score to reach, a list to clear.', stops: "When the goal file's check passes, the gate command exits 0, or a time or cost limit is hit.", example: 'Get Lighthouse to 90 or more on every page' },
  autopilot: { use: 'Leaving the app to get better while you are away: it fixes bugs and adds small features in rounds and never asks you anything.', stops: 'When the time you picked is up or you switch it off: it finishes the item it is on and what belongs to it, runs the checks and releases once. End now stops it at its current reply.', example: 'Run autopilot for 5 hours, or until I stop it' },
  timer: { use: 'Watching something while the chat is open: CI, a deploy, an inbox.', stops: 'After 12 sends or when the chat ends. Needs this Mac and the chat open.', example: 'Every 30 min, check CI and fix what fails' },
  proactive: { use: "Jobs on a schedule or a GitHub event that run in Anthropic's cloud, even with this Mac off.", stops: 'When you pause or delete it on claude.ai routines. Hourly at most, so use Timer for less than an hour; it uses your plan.', example: 'Every weekday at 9am, triage new issues' },
}
export const EVERY_OPTIONS: Array<[string, string]> = EVERY.map(m => [String(m), everyText(m)])
/** Autopilot's Run for pick, with a time the message named among the presets; the empty value runs until stopped. */
export const runFors = (value: string): Array<[string, string]> => [...[...new Set([...AUTOPILOT_HOURS, ...(value ? [Number(value)] : [])])].sort((a, b) => a - b).map((h): [string, string] => [String(h), hoursText(h)]), ['', 'Until I stop']]
/** The Run for value the message asks for, else the default. */
export const saidFor = (text: string) => { const run = runTime(wanted(text)); return run ? String(run.hours ?? '') : String(AUTOPILOT_DEFAULT) }
export const runFor = (v: string) => (v ? { hours: Number(v) } : {})
export const PROACTIVE_NOTE = "Made with /schedule in a new Claude chat. It runs in Anthropic's cloud, hourly at most or on GitHub events, and uses your plan."

/** The Turn / Goal / Autopilot / Timer / Cloud routine buttons (Auto first with auto); hover or keyboard focus shows the mode's card. */
export function LoopSeg<M extends LoopChoice>({ value, on, onPick, label: name, only, auto }: { value: M; /** The loop that runs now, while another one's form is open. */ on?: LoopMode; onPick: (m: M) => void; label: string; only?: LoopMode[]; auto?: boolean }) {
  const [tip, setTip] = useState<LoopChoice>()
  const trigger = useRef<HTMLButtonElement>(null)
  const close = () => { trigger.current?.focus({ preventScroll: true }); setTip(undefined) }
  useEscape(!!tip, close)
  const id = useId()
  const list = [...(auto ? [AUTO] : []), ...MODES.filter(([m]) => !only || only.includes(m))]
  const shown = tip && list.find(([m]) => m === tip)
  // A pick changes the form's height, so its button can slide back under a still mouse: no card for it until another is pointed at.
  const picked = useRef<LoopChoice>(undefined)
  const mouse = (m?: LoopChoice) => (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    if (m && m !== picked.current) picked.current = undefined
    setTip(m && m === picked.current ? undefined : m)
  }
  return (
    <span className="hub-tip-at" style={{ width: 'fit-content' }} onPointerLeave={mouse(undefined)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setTip(undefined) }}>
      <span style={{ ...label, display: 'block' }}>{name}</span>
      <div role="group" aria-label={name} className="cv-seg">
        {list.map(([m, text]) => <button key={m} ref={tip === m ? trigger : undefined} type="button" title={`${text}: ${LOOP_INFO[m].use}`} aria-pressed={value === m} aria-describedby={tip === m ? id : undefined} onClick={() => { setTip(undefined); picked.current = m; onPick(m as M) }} data-on={on === m || undefined}
          onPointerEnter={mouse(m)} onFocus={e => { if (e.currentTarget.matches(':focus-visible')) setTip(m) }}>{text}{on === m && <span className="sr-only"> (on now)</span>}</button>)}
      </div>
      {shown && <div id={id} role="group" aria-label={`${shown[1]} help`} className="hub-tip" style={{ width: 'min(360px, calc(100vw - 32px))' }}>
        <div style={{ display: 'grid', gap: 6, padding: 12, borderRadius: 10, fontSize: 13, color: 'var(--hub-body)', background: 'var(--hub-elev)', border: '1px solid var(--hub-hair-strong)', boxShadow: 'var(--hub-shadow-pop)' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'start' }}>
            <b style={{ fontWeight: 500, color: 'var(--hub-ink)' }}>{shown[1]}: {shown[2]}</b>
            <button type="button" className="hub-btn sm" onClick={close}>Close</button>
          </div>
          <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 10px', margin: 0 }}>
            {([['For', 'use'], ['Stops', 'stops'], ['Example', 'example']] as const).map(([t, k]) => <div key={k} style={{ display: 'contents' }}>
              <dt style={{ ...label, lineHeight: '19px' }}>{t}</dt><dd style={{ margin: 0, color: k === 'example' ? 'var(--hub-mute)' : undefined }}>{LOOP_INFO[shown[0]][k]}</dd>
            </div>)}
          </dl>
        </div>
      </div>}
    </span>
  )
}

const inset = { ...field, flex: '1 1 220px' } as const
/** The loop buttons and what the picked loop asks for, in New chat and a Plan item. auto: what Auto reads from goal. */
export function LoopFields({ value: v, set, auto, goal, only }: { value: LoopForm & { hours: string }; set: (p: Partial<LoopForm>) => void; auto: AutoLoop; goal: string; only?: LoopMode[] }) {
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <LoopSeg only={only} value={v.loop} onPick={loop => set({ loop })} label="Loop" auto />
      {v.loop === 'auto' && <p role="status" style={mute}>{goal
        ? <>Auto: <b style={{ fontWeight: 500, color: 'var(--hub-ink)' }}>{MODES.find(([m]) => m === auto.mode)?.[1]}{loopText(pickOf(auto, goal))}</b>, {auto.why}.{auto.mode === 'proactive' ? ` ${PROACTIVE_NOTE}` : ''}</>
        : 'Auto picks the loop from your message. Hover a mode to see what it does.'}</p>}
      {v.loop === 'goal' && <input aria-label="Done when (optional)" value={v.doneWhen} maxLength={2000} placeholder="Done when (optional): all tests pass and Lighthouse scores 90 or more" onChange={e => set({ doneWhen: e.target.value })} style={field} />}
      {v.loop === 'timer' && <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <Pick label="How often" options={EVERY_OPTIONS} value={v.every} onChange={every => set({ every })} />
        <input aria-label="Prompt to repeat" value={v.repeat} maxLength={500} placeholder="Prompt to repeat (default: the message above)" onChange={e => set({ repeat: e.target.value })} style={inset} />
      </span>}
      {v.loop === 'autopilot' && <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <span style={mute}>Run for</span>
        <Pick label="Run for" options={runFors(v.hours)} value={v.hours} onChange={hours => set({ hours })} />
        <span style={{ ...mute, flex: '1 1 220px' }}>It never asks you anything. Stop it from the chat page.</span>
      </span>}
      {v.loop === 'proactive' && <p style={mute}>{PROACTIVE_NOTE} Say what it does and when above.</p>}
    </div>
  )
}

const openUrl = (url: string, send: (c: HubCommand) => void) => (vscodeBridge?.isVSCode ? send({ type: 'hub-open-url', url }) : window.open(url, '_blank', 'noopener'))

const onBranch = (branch?: string) => `Works right on ${branch ?? 'the project\'s branch'}, not on its own branch.`

/** Under the loop buttons while the chat runs on its own: what runs, how to turn it off, and what that does. */
function LoopBar({ chat, profile, branch, send }: { chat: ChatRow; profile?: ChatProfile; branch?: string; send: (c: HubCommand) => void }) {
  const run = loopRunning(chat, profile, Date.now()), auto = run?.kind === 'autopilot'
  const loop = (l: Extract<HubCommand, { type: 'hub-loop' }>['loop']) => send({ type: 'hub-loop', sessionId: chat.sessionId, loop: l })
  const { box, pending, off, turnOff } = useLoopOff<HTMLDivElement>(run?.name, () => loop({ mode: 'turn' }), el => el.parentElement?.querySelector<HTMLElement>('.cv-seg button'))
  const id = useId(), name = splitVersion(chat.name).origin || projectName(chat)
  const max = profile?.budget?.maxHours, left = max === undefined ? undefined : Math.round((max - (Date.now() - (profile?.indefinite ?? 0)) / 3_600_000) * 100) / 100
  if (!run && !off) return null
  return (
    <div ref={box} className="hub-loop-bar">
      <div className="hub-loop-line">
        {run && <LoopSwitch run={run} chat={name} pending={pending} turnOff={turnOff} describedBy={id} />}
        <LoopWhat id={id} run={run} off={off} />
        {run?.stopping && <span className="hub-loop-acts">
          {(left === undefined || left >= 0.25) && <button type="button" className="hub-btn" aria-label={`Keep going: Autopilot in ${name}`} title="Takes the stop back and keeps the time limit. It still ends the wrap-up it was told to do" onClick={() => loop({ mode: 'autopilot', ...(left === undefined ? {} : { hours: left }) })}>Keep going</button>}
          <button type="button" className="hub-btn" aria-label={`End now: Autopilot in ${name}`} title="Stops at its current reply; its item may stay half done" onClick={() => loop({ mode: 'turn', now: true })}>End now</button>
        </span>}
      </div>
      {run && <p style={mute}>{run.stopping ? 'It finishes the item it is on and what belongs to it, runs the checks, then stops. End now leaves the item as it is.' : loopOffText(run.kind)}{auto && !worktreeOf(chat.cwd) && ` ${onBranch(branch)}`}</p>}
    </div>
  )
}

export function ChatLoop({ chat, profile, branch, send }: { chat: ChatRow; profile?: ChatProfile; /** The branch its folder is on. */ branch?: string; send: (c: HubCommand) => void }) {
  const id = chat.sessionId, codex = chat.ai === 'codex'
  const { budget, checkBack: cb } = profile ?? chat
  const active = loopOf({ indefinite: profile?.indefinite, checkBack: cb, budget })
  const [view, setView] = useState<LoopMode>(active)
  useEffect(() => setView(active), [active])
  const [doneWhen, setDoneWhen] = useState('')
  const [every, setEvery] = useState<string>(String(cb?.everyMin ?? 30))
  const [prompt, setPrompt] = useState(cb?.text ?? '')
  const [hours, setHours] = useState(String(AUTOPILOT_DEFAULT))
  const [what, setWhat] = useState('')
  const [made, setMade] = useState(false)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(() => budgetForm(chat.budget))
  const line = budgetLine(chat), fill = budgetFill(chat)
  // A start puts a strip and a report above this card, which would push it off a phone's screen.
  const box = useRef<HTMLDivElement>(null), started = useRef(false)
  useEffect(() => {
    if (!started.current || active === 'turn') return
    started.current = false
    box.current?.querySelector('.hub-loop-bar')?.scrollIntoView({ block: 'nearest' })
  }, [active])
  const start = (loop: Extract<HubCommand, { type: 'hub-loop' }>['loop']) => { started.current = loop.mode !== active; send({ type: 'hub-loop', sessionId: id, loop }) }
  const pick = (m: LoopMode) => { setView(m); setMade(false); if (m === 'turn' && active !== 'turn') send({ type: 'hub-loop', sessionId: id, loop: { mode: 'turn' } }) }
  const goal = () => { start({ mode: 'goal', ...(doneWhen.trim() ? { doneWhen: doneWhen.trim() } : {}) }); setDoneWhen('') }
  const timer = () => start({ mode: 'timer', everyMin: Number(every) as Every, ...(prompt.trim() ? { text: prompt.trim() } : {}) })
  const autopilot = () => start({ mode: 'autopilot', ...runFor(hours) })
  const routine = () => { if (!what.trim()) return; send({ type: 'hub-new-chat', path: chat.cwd, text: scheduleText(what), remote: false }); setWhat(''); setMade(true) }
  const save = () => { send({ type: 'hub-budget', sessionId: id, ...budgetMsg(form.hours, codex ? '' : form.usd, form.gate) }); setOpen(false) }
  return (
    <div ref={box} className="cp-budget" style={{ display: 'grid', gap: 8, minWidth: 0 }}>
      {(line || fill !== undefined) && <div style={{ display: 'grid', gap: 6 }}>
        {line && <span className="hub-num" style={{ fontSize: 13, color: 'var(--hub-body)' }} title="Time since the chat started and what it has cost">{line}</span>}
        {fill !== undefined && <TaskBar done={Math.round(fill * 100)} total={100} label="Progress toward the time or cost limit" height={3} />}
      </div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <LoopSeg value={view} on={active === 'turn' ? undefined : active} onPick={pick} label="Loop" />
        <button type="button" className="hub-btn" onClick={() => send({ type: 'hub-refine', sessionId: id })} title="The chat notes what it learned for later chats, then carries on">Save lessons</button>
      </div>
      <LoopBar chat={chat} profile={profile} branch={branch} send={send} />
      {view === 'turn' && <p style={mute}>{MODES[0][2]}.</p>}
      {view === 'goal' && <form onSubmit={e => { e.preventDefault(); goal() }} style={{ display: 'grid', gap: 8 }}>
        <p style={mute}>{active === 'goal' ? indefiniteHint(profile, Date.now(), budget) : 'Asks its questions once, then keeps going until the goal is met. The goal file\'s Check command or the gate decides.'}</p>
        <label style={{ display: 'grid', gap: 4 }}><span style={label}>{active === 'goal' ? 'New goal (optional)' : 'Done when (optional)'}</span>
          <input style={field} value={doneWhen} maxLength={2000} placeholder="All tests pass and Lighthouse scores 90 or more" onChange={e => setDoneWhen(e.target.value)} /></label>
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {(active !== 'goal' || doneWhen.trim()) && <button type="submit" className="hub-btn primary">{active === 'goal' ? 'Send goal' : 'Start goal loop'}</button>}
          {(active === 'goal' || !!chat.budget) && <button type="button" className="hub-btn" aria-expanded={open} onClick={() => { setForm(budgetForm(chat.budget)); setOpen(o => !o) }} title="Time and cost caps and a gate command for the goal loop">{chat.budget ? 'Edit limits' : 'Set limits'}</button>}
        </span>
      </form>}
      {view === 'goal' && open && <form onSubmit={e => { e.preventDefault(); save() }} style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', padding: 10, border: '1px solid var(--hub-hair)', borderRadius: 8, background: 'var(--hub-surface)' }}>
        <label style={{ display: 'grid', gap: 4 }}><span style={label}>Max hours</span>
          <input inputMode="decimal" style={field} value={form.hours} placeholder="No limit" onChange={e => setForm({ ...form, hours: e.target.value })} /></label>
        {codex
          ? <span style={{ alignSelf: 'end', fontSize: 12, color: 'var(--hub-mute)' }}>Codex reports no cost; use hours or a gate</span>
          : <label style={{ display: 'grid', gap: 4 }}><span style={label}>Max cost ($)</span>
            <input inputMode="decimal" style={field} value={form.usd} placeholder="No limit" onChange={e => setForm({ ...form, usd: e.target.value })} /></label>}
        <label style={{ display: 'grid', gap: 4, gridColumn: '1 / -1' }}><span style={label}>Gate command</span>
          <input style={{ ...field, font: '400 13px/1.4 var(--hub-mono)' }} value={form.gate} maxLength={500} spellCheck={false} autoCapitalize="off" placeholder="npm test (the chat may stop when it exits 0)" onChange={e => setForm({ ...form, gate: e.target.value })} /></label>
        <span style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="hub-btn" onClick={() => setOpen(false)}>Cancel</button>
          <button type="submit" className="hub-btn primary">Save</button>
        </span>
      </form>}
      {view === 'autopilot' && <form onSubmit={e => { e.preventDefault(); autopilot() }} style={{ display: 'grid', gap: 8 }}>
        {active === 'autopilot'
          ? <p style={mute}>Progress goes to <code style={{ font: '400 12px/1.4 var(--hub-mono)', color: 'var(--hub-body)' }}>.switchboard/autopilot/log.md</code>.</p>
          : <p style={mute}>Works in rounds and never asks you anything: picks the top fix or small feature, builds it, checks it and keeps it only if it passes. Big ideas go to the Ideas board.{!worktreeOf(chat.cwd) && ` ${onBranch(branch)} New chat can start one that is.`}</p>}
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <span style={mute}>{active === 'autopilot' ? 'From now, run for' : 'Run for'}</span>
          <Pick label="Run for" options={runFors(hours)} value={hours} onChange={setHours} />
          <button type="submit" className={active === 'autopilot' ? 'hub-btn' : 'hub-btn primary'}>{active === 'autopilot' ? 'Set time' : 'Start autopilot'}</button>
        </span>
      </form>}
      {view === 'timer' && <form onSubmit={e => { e.preventDefault(); timer() }} style={{ display: 'grid', gap: 8 }}>
        <p style={mute}>Sends the prompt when the chat has been idle that long, up to 12 times. Stops when the chat ends{active === 'timer' && cb ? `. Sent ${checkBackCount(cb)}` : ''}.</p>
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <Pick label="How often" options={EVERY_OPTIONS} value={every} onChange={setEvery} />
          <input aria-label="Prompt" style={{ ...field, flex: '1 1 220px' }} value={prompt} maxLength={500} placeholder="Check back on open work (default)" onChange={e => setPrompt(e.target.value)} />
          <button type="submit" className="hub-btn primary">{active === 'timer' ? 'Save timer' : 'Start timer'}</button>
        </span>
      </form>}
      {view === 'proactive' && <form onSubmit={e => { e.preventDefault(); routine() }} style={{ display: 'grid', gap: 8 }}>
        <p style={mute}>{PROACTIVE_NOTE}</p>
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <input aria-label="What the routine does, and when" style={{ ...field, flex: '1 1 260px' }} value={what} maxLength={2000} placeholder="Every weekday at 9am, triage new GitHub issues and draft replies" onChange={e => { setWhat(e.target.value); setMade(false) }} />
          <button type="submit" className="hub-btn primary" disabled={!what.trim()}>Create routine</button>
          <button type="button" className="hub-btn" onClick={() => openUrl(ROUTINES_URL, send)} title="Your cloud routines on claude.ai, where you pause or delete them">See routines</button>
        </span>
        {made && <p role="status" style={mute}>Started a Claude chat that sets it up with /schedule.</p>}
      </form>}
    </div>
  )
}
