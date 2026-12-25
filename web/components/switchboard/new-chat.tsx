'use client'
import { useDialog } from '@/hooks/use-dialog'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AiId, ChatProfile, ChatRow, HubState } from '@/lib/hub-types'
import type { HubCommand } from '@/lib/vscode-bridge'
import { caps } from './look'
import { ToolChips } from './tool-chips'
import { MAX_MESSAGE, withAttached, type Upload } from '@/lib/attach'
import { AttachButton, AttachChips, dropStyle, useAttach } from './attach'
import { useDraft } from '@/hooks/use-draft'
import { CLONE_REPO, NEW_REPO, repoAsk } from '@/lib/new-repo'
import { repeatAsSent, startTargets, startsAfter, toggleId } from '@/lib/start-wait'
import { WaitOnChips } from './start-wait'
import { looksMulti, mergeBack, newGroupId, splitNote } from '@/lib/split-plan'
import { freshRun } from '@/lib/budget-ui'
import { relatedChat } from '@/lib/related-chat'
import { ModelEffort } from './model-effort'
import { AiSelect } from './ai-pick'
import { MODELS, fiveHourUse, runFields, startPicks, type RunPicks } from '@/lib/model-effort'
import { AI_NAME, loopOn, nemotronModels, nemotronPick, onThisMac, startAi } from '@/lib/main-ai'
import { onCodex } from '@/lib/nemotron'
import { autoLoop, codeTask, everyOf, loopText, mayLoop, pickOf, scheduleText, statsOf, taskLabel, type AutoLoop, type Every, type LoopChoice, type LoopMode, type LoopPick, type SmartLoop } from '@/lib/loop'
import { EVERY_OPTIONS, LoopSeg, MODES, PROACTIVE_NOTE, runFor, runFors, saidFor } from './chat-loop'
import { Pick } from './gear'
import { InfoTip } from './info-tip'
import { withTime, type Minutes } from '@/lib/research-draft'
import { TimeChips } from './research-live'
import { LOOP_WAIT_MS, useTidy, type Tidy } from './tidy-button'

/** Asks the editor to split one message into separate asks; resolves [text] on failure. */
export type SplitAsks = (path: string, text: string) => Promise<string[]>
/** What one chat starts with: its loop, and the pick Smart select learns from. */
type Run = { mode: LoopMode; loopPick?: LoopPick; smartLoop?: SmartLoop }

// Settles 400ms after typing stops, so the match does not flicker per key.
function useRelated(text: string, chats: ChatRow[], project: string, texts: Record<string, string>) {
  const [hit, setHit] = useState<ReturnType<typeof relatedChat>>()
  useEffect(() => {
    const t = setTimeout(() => setHit(text.trim() ? relatedChat(text, chats, project, texts) : undefined), 400)
    return () => clearTimeout(t)
  }, [text, chats, project, texts])
  return hit
}

function Related({ text, chats, project, texts, onSend }: { text: string; chats: ChatRow[]; project: string; texts: Record<string, string>; onSend: (sessionId: string) => void }) {
  const hit = useRelated(text, chats, project, texts)
  if (!hit) return null
  return <p className="hub-related"><span>Related: <b>{hit.name}</b></span>
    <button type="button" className="hub-btn" onClick={() => onSend(hit.sessionId)} title={`Send this to ${hit.name} instead of starting a new chat`}>Send there</button></p>
}

/** simple: Simple view, without Wait on, Pipeline, Own worktree and Tools (a code chat or busy project still gets its own worktree). researchFirst: opened from the Research page, so Research starts on. */
export function NewChat({ hub, send, upload, split, simple, researchFirst, onDone, onSignIns, tidy }: { hub: HubState; onSignIns: () => void; send: (c: HubCommand) => void; upload: Upload; split?: SplitAsks; simple?: boolean; researchFirst?: boolean; onDone: () => void; tidy?: Tidy }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const goalRef = useRef<HTMLTextAreaElement>(null)
  useDialog(dialogRef, dialog => {
    if (matchMedia('(pointer: fine)').matches) goalRef.current?.focus({ preventScroll: true })
    else dialog.focus({ preventScroll: true })
  })
  // Closed by hand: a Start still waiting on Tidy is taken back.
  const quit = useRef(false)
  const cancel = () => { quit.current = true; onDone() }
  const modal = (content: ReactNode) => <dialog ref={dialogRef} className="nc-dialog" tabIndex={-1} aria-label={asForm ? 'New research' : 'New chat'} onCancel={e => { e.preventDefault(); cancel() }}>{content}</dialog>
  const open = hub.projects.find(p => p.isOpen) ?? hub.projects[0]
  const [path, setPath] = useState(open?.path ?? '')
  // Research: starts in ~/Documents/Research with the research note; path stays a listed project for the extension.
  const [research, setResearch] = useState(!!researchFirst)
  // Research gets its own form, with a time budget that leads the message.
  const [minutes, setMinutes] = useState<Minutes>(15)
  // New GitHub repo or Clone: the folder is made on Start, so Tools waits and files go under the open project.
  const making = path === NEW_REPO || path === CLONE_REPO
  // Workbench: the same folder's chat that changes things outside projects instead of looking them up.
  const [workbench, setWorkbench] = useState(false)
  const asForm = research && !workbench
  const toResearch = (on: boolean, bench = false) => { setResearch(on); setWorkbench(on && bench); if (on && making) setPath(open?.path ?? '') }
  const [repoInput, setRepoInput] = useState('')
  const [priv, setPriv] = useState(true)
  const repo = repoAsk(path, repoInput, priv)
  // Kept across a closed dialog, reload or killed tab; dropped on Start.
  const [text, setText, clearText, restored] = useDraft('newchat')
  // The main AI unless another is picked. Research and Workbench start on Claude and skip Nemotron, which has no web search.
  const [aiPick, setAi] = useState<AiId>()
  const ai = startAi(hub, research && (!aiPick || aiPick === 'nemotron') ? 'claude' : aiPick)
  const [picks, setPicks] = useState<RunPicks>(() => startPicks(hub))
  const stays = onThisMac(hub, ai, picks.model)
  const td = useTidy(text, stays ? undefined : tidy, (word, means) => send({ type: 'hub-vocab', word, means }))
  // Advanced projects with saved pipelines get a picker; '' starts a plain chat.
  const advanced = !research && !simple && hub.controls.switchboard.advancedMode?.[path] === true
  const [pipe, setPipe] = useState('')
  useEffect(() => { if (advanced) send({ type: 'hub-pipelines' }) }, [advanced]) // eslint-disable-line react-hooks/exhaustive-deps
  const pipes = advanced ? hub.pipelines ?? [] : []
  const slug = pipes.some(p => p.slug === pipe) ? pipe : ''
  // Tools left closed: everything on at Start. Opened: the folder's all-on set, then Kenneth's toggles, kept while the goal is edited.
  const [toolsFor, setToolsFor] = useState('')
  const [edited, setEdited] = useState<ChatProfile>()
  const goal = text.trim()
  const [choice, setLoop] = useState<LoopChoice>('auto')
  const only: LoopMode[] | undefined = onCodex(ai) ? ['turn', 'goal', 'autopilot', 'timer'] : undefined
  const loop = onCodex(ai) && choice === 'proactive' ? 'auto' : choice
  const [doneWhen, setDoneWhen] = useState('')
  const [every, setEvery] = useState('30')
  const [repeat, setRepeat] = useState('')
  // Unset until picked by hand: then the message's own time counts.
  const [handHours, setRunHours] = useState<string>()
  const runHours = handHours ?? saidFor(goal)
  // The picker shows in the Coder view; Auto still reads the message in the Simple view.
  const autoLoops = (ai === 'claude' || onCodex(ai)) && !research
  const loops = autoLoops && !simple
  const task = taskLabel(goal)
  const rates = hub.smart?.rates
  const stats = useMemo(() => statsOf(rates), [rates])
  const read = useMemo(() => autoLoop(goal, task, stats, hub.smart?.settings, td.loop), [goal, task, stats, hub.smart?.settings, td.loop])
  const auto = loopOn(read, ai)
  const project = making ? '' : hub.projects.find(p => p.path === path)?.name ?? ''
  // What each chat is on, for the related match: its running task, else its first.
  const texts = useMemo(() => Object.fromEntries(hub.progress.map(p => [p.sessionId, (p.tasks.find(t => t.status === 'in_progress') ?? p.tasks[0])?.subject ?? ''])), [hub.progress])
  const targets = startTargets(hub.chats, project)
  const [picked, setPicked] = useState<string[]>([])
  // A code chat, or a second chat in a busy project, gets its own git worktree unless unticked.
  const [own, setOwn] = useState(true)
  const [box, setBox] = useState(false)
  const claudeHere = !making && !research && ai === 'claude'
  const ownOffer = autoLoops && !making && (targets.length > 0 || (hub.controls.switchboard.codeWorktrees !== false && codeTask(goal)))
  const waitOn = picked.filter(id => targets.some(c => c.sessionId === id))
  const after = startsAfter(waitOn.map(id => targets.find(c => c.sessionId === id)?.name || id.slice(0, 8)))
  const waitProps = { targets, progress: hub.progress, project, picked: waitOn, onToggle: (id: string) => setPicked(p => toggleId(p, id)) }
  // Files go under the project picked when they were added; their paths are absolute, so a later switch still works.
  const files = useAttach(upload, making ? open?.path ?? '' : path)
  const msg = withAttached(text, files.paths)
  const over = msg.length - MAX_MESSAGE
  const ready = !!msg && !!path && (!making || !!repo) && !files.busy && over <= 0
  const claudeOnly = !making && !research && !simple && ai !== 'claude'
  const pick = hub.tools?.pick?.folder === path ? hub.tools.pick.profile : undefined
  const tools = toolsFor === path && !research ? edited ?? pick : undefined
  const askPick = () => {
    if (!path || making) return
    setToolsFor(path)
    setEdited(undefined)
    send({ type: 'hub-pick-tools', text: goal, path })
  }
  // Split preview: undefined while editing, [] while the editor checks, else one card per ask.
  const [asks, setAsks] = useState<string[]>()
  const req = useRef(0)
  const splitGot = useRef<string[]>([])
  // A split card's loop picked by hand, by card index; unset cards follow Auto on their own text.
  const [askModes, setAskModes] = useState<Array<LoopMode | undefined>>([])
  /** What Start sends for Auto's pick, or the mode picked by hand. */
  const runOf = (auto: AutoLoop): Run => {
    const mode: LoopMode = !autoLoops ? 'turn' : loop === 'auto' ? auto.mode : loop
    // Timer repeats its own prompt, else the first message; Auto takes the interval from the message.
    const loopPick: LoopPick | undefined = loop === 'auto' ? pickOf({ ...auto, mode }, goal) : mode === 'goal' ? { mode, ...(doneWhen.trim() ? { doneWhen: doneWhen.trim() } : {}) }
      : mode === 'timer' ? { mode, everyMin: Number(every) as Every, text: (repeat.trim() || goal).slice(0, 500) }
      : mode === 'autopilot' ? { mode, ...runFor(runHours) } : undefined
    // Smart select learns from Auto's pick and from a mode chosen by hand over it.
    return { mode, loopPick, smartLoop: autoLoops && goal ? { task, pick: auto.mode, why: auto.why, ...(loop !== 'auto' ? { final: loop } : {}) } : undefined }
  }
  const startOne = (text: string, group?: string, run: Run = runOf(auto)) => {
    // Seeded first: the extension adds the run to this chat's first prompt.
    if (slug && !group) send({ type: 'hub-pipeline-seed', slug, path, run: freshRun(slug) })
    if (run.mode === 'proactive') text = scheduleText(text)
    if (asForm) text = withTime(text, minutes, new Date())
    send({ type: 'hub-new-chat', path: repo ? '' : path, text, ...(run.loopPick ? { loop: run.loopPick } : {}), ...(run.smartLoop ? { smartLoop: run.smartLoop } : {}), ...(repo ? { repo } : {}), remote: hub.rc.atStartup, ...(ai !== 'claude' ? { ai } : tools ? { tools } : {}), ...(waitOn.length ? { waitOn } : {}), ...(group ? { group } : {}), ...(ownOffer && own ? { worktree: true } : {}), ...(claudeHere && box ? { container: true } : {}), ...runFields(picks, ai), ...(research ? { research: true } : {}), ...(workbench ? { workbench: true } : {}) })
  }
  const finish = () => { clearText(); files.clear(); onDone() }
  const launch = useRef<(t: string) => void>(() => undefined)
  const start = async () => {
    if (!ready || asks || td.busy) return
    const t = await td.final(text, autoLoops && loop === 'auto' && mayLoop(goal) ? LOOP_WAIT_MS : undefined)
    // The loop, project and AI stay clickable during the wait, so the latest render starts the chat.
    if (!quit.current) launch.current(t)
  }
  launch.current = t => {
    if (!ready) return
    const one = withAttached(t, files.paths).length > MAX_MESSAGE ? msg : withAttached(t, files.paths)
    const got = runOf(loopOn(autoLoop(goal, task, stats, hub.smart?.settings, td.loopFor(text)), ai))
    const run = { ...got, loopPick: repeatAsSent(got.loopPick, loop === 'timer' ? repeat : '', t) }
    const go = () => { startOne(one, undefined, run); finish() }
    // Autopilot, or a Goal, Timer or Proactive picked by hand, keeps the message whole; Auto splits and each ask gets its own loop.
    if (!split || stays || making || run.mode === 'autopilot' || (loops && loop !== 'auto' && loop !== 'turn') || !looksMulti(goal)) { go(); return }
    const n = ++req.current
    setAsks([])
    split(path, t).then(got => {
      if (n !== req.current) return
      const parts = got.map(a => a.trim()).filter(Boolean)
      if (parts.length >= 2) { splitGot.current = parts; setAskModes([]); setAsks(parts) }
      else { setAsks(undefined); go() }
    }, () => { if (n === req.current) { setAsks(undefined); go() } })
  }
  // Edited asks go back into the box, so Escape or Merge back never drops them.
  const merge = () => { req.current++; if (asks?.length) setText(mergeBack(text, splitGot.current, asks)); setAsks(undefined) }
  const askRun = (a: string, i: number): Run & { auto: AutoLoop; byHand?: LoopMode } => {
    const t = a.trim(), al = loopOn(autoLoop(t, taskLabel(t), stats, hub.smart?.settings), ai)
    const byHand = askModes[i] ?? (loop !== 'auto' ? loop : undefined)
    const m: LoopMode = !autoLoops ? 'turn' : byHand ?? al.mode
    return { auto: al, byHand, mode: m,
      loopPick: m === 'goal' ? { mode: m } : m === 'timer' ? { mode: m, everyMin: al.everyMin ?? everyOf(t), text: t.slice(0, 500) } : m === 'autopilot' ? (byHand ? { mode: m, ...runFor(saidFor(t)) } : pickOf(al, t)) : undefined,
      smartLoop: autoLoops && t ? { task: taskLabel(t), pick: al.mode, why: al.why, ...(byHand ? { final: byHand } : {}) } : undefined }
  }
  const runs = (asks ?? []).map(askRun)
  const dropAsk = (i: number) => { setAsks(asks?.filter((_, j) => j !== i)); setAskModes(askModes.filter((_, j) => j !== i)) }
  const startAll = () => {
    const each = (asks ?? []).map((a, i) => ({ text: a.trim(), run: runs[i] })).filter(e => e.text)
    if (!each.length) return
    const group = each.length > 1 ? newGroupId() : undefined
    const texts = each.map(e => e.text)
    // A routine's prompt is the ask alone; a chat also hears what its siblings took.
    each.forEach((e, i) => startOne(withAttached(each.length > 1 && e.run.mode !== 'proactive' ? `${e.text}\n\n${splitNote(texts, i)}` : e.text, files.paths), group, e.run))
    finish()
  }
  const sendTo = (sessionId: string, text: string) => { send({ type: 'hub-send', sessionId, text }); finish() }
  if (asks) return modal(
    <form onSubmit={e => { e.preventDefault(); startAll() }} onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.preventDefault(); merge() } }} className="hub-split" style={{ padding: 16, border: '1px solid var(--hub-hair)', background: 'var(--hub-elev)', borderRadius: 10 }}>
      {!asks.length
        ? <p role="status" className="hub-checking"><i aria-hidden />Checking for separate asks</p>
        : <>
          <p role="status" className="hub-split-head">{asks.length} separate asks. <span>Each gets its own chat.</span> <InfoTip k="split" /></p>
          <ul className="hub-split-list">{asks.map((a, i) => <li key={i} className="hub-split-card">
            <textarea aria-label={`Ask ${i + 1}`} rows={2} value={a} onChange={e => setAsks(asks.map((x, j) => j === i ? e.target.value : x))} />
            <button type="button" className="hub-btn icon hub-split-x" aria-label={`Remove ask ${i + 1}`} disabled={asks.length < 2} onClick={() => dropAsk(i)}>
              <svg aria-hidden width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M3 3l8 8M11 3l-8 8" /></svg>
            </button>
            {loops && <div className="hub-split-loop">
              <LoopSeg only={only} value={runs[i].mode} onPick={v => setAskModes(Object.assign([...askModes], { [i]: v }))} label={`Loop for ask ${i + 1}`} />
              <p role="status"><b>{MODES.find(([m]) => m === runs[i].mode)?.[1]}{loopText(runs[i].loopPick)}</b>: {MODES.find(([m]) => m === runs[i].mode)?.[2]}. {runs[i].byHand ? 'Picked by hand.' : `Auto: ${runs[i].auto.why}.`}</p>
            </div>}
            <Related text={a} chats={hub.chats} project={project} texts={texts} onSend={id => {
              // One ask goes to the related chat; the rest stay in the preview.
              send({ type: 'hub-send', sessionId: id, text: withAttached(a, files.paths) })
              if (asks.length > 1) dropAsk(i); else finish()
            }} />
          </li>)}</ul>
          {after && <p className="hub-waiton-after"><i aria-hidden />{after}</p>}
        </>}
      <div className="hub-split-acts">
        <button type="button" className="hub-btn" onClick={merge}>{asks.length ? 'Merge back' : 'Cancel'}</button>
        {asks.length > 0 && <button type="button" className="hub-btn" onClick={() => { startOne(withAttached(mergeBack(text, splitGot.current, asks), files.paths)); finish() }}>Start as one</button>}
        {asks.length > 0 && <button type="button" className="hub-btn" onClick={cancel}>Cancel</button>}
        {asks.length > 0 && <button type="submit" className="hub-btn primary">{asks.length > 1 ? 'Start all' : 'Start'}</button>}
      </div>
    </form>
  )
  return modal(
    <form onSubmit={e => { e.preventDefault(); start() }} onKeyDown={e => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) cancel() }} {...files.drop} style={{ display: 'grid', gap: 10, padding: 16, border: '1px solid var(--hub-hair)', background: 'var(--hub-elev)', ...dropStyle(files.over), borderRadius: 10 }}>
      <label htmlFor="goal" style={{ fontWeight: 500, color: 'var(--hub-ink)' }}>{asForm ? 'What should it look into?' : 'What should this chat do?'}</label>
      <textarea id="goal" ref={goalRef} rows={3} value={text} readOnly={td.busy} onChange={e => setText(e.target.value)} onPaste={files.onPaste}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void start() }
        }} style={{ font: 'inherit', padding: 10, borderRadius: 8, resize: 'vertical', background: 'var(--hub-canvas)', color: 'var(--hub-ink)', border: '1px solid var(--hub-hair)' }} />
      <AttachChips items={files.items} onRemove={files.remove} />
      {td.line}
      {asForm && <TimeChips value={minutes} onChange={setMinutes} />}
      {!making && goal && <Related text={text} chats={hub.chats} project={project} texts={texts} onSend={id => void td.final(text).then(t => sendTo(id, withAttached(t, files.paths)))} />}
      {restored && over <= 0 && !files.busy && <p role="status" style={{ ...caps, textTransform: 'none' }}>Draft restored</p>}
      {!loops && autoLoops && goal && (read.mode !== 'turn' || read.about) && <p role="status" style={{ margin: 0, fontSize: 13, color: 'var(--hub-mute)' }}>
        Auto: <b style={{ fontWeight: 500, color: 'var(--hub-ink)' }}>{MODES.find(([m]) => m === auto.mode)?.[1]}{loopText(pickOf(auto, goal))}</b>, {auto.why}.{auto.mode !== 'turn' ? ' Write "turn mode" to get one answer instead.' : auto.about && ' Write "run on autopilot" to start it.'}</p>}
      {loops && <div style={{ display: 'grid', gap: 8 }}>
        <LoopSeg only={only} value={loop} onPick={setLoop} label="Loop" auto />
        {loop === 'auto' && <p role="status" style={{ margin: 0, fontSize: 13, color: 'var(--hub-mute)' }}>{goal
          ? <>Auto: <b style={{ fontWeight: 500, color: 'var(--hub-ink)' }}>{MODES.find(([m]) => m === auto.mode)?.[1]}{loopText(pickOf(auto, goal))}</b>, {auto.why}.{auto.mode === 'proactive' ? ` ${PROACTIVE_NOTE}` : ''}</>
          : 'Auto picks the loop from your message. Hover a mode to see what it does.'}</p>}
        {loop === 'goal' && <input aria-label="Done when (optional)" value={doneWhen} maxLength={2000} placeholder="Done when (optional): all tests pass and Lighthouse scores 90 or more" onChange={e => setDoneWhen(e.target.value)} style={{ font: 'inherit', padding: '7px 10px', borderRadius: 8, minWidth: 0, background: 'var(--hub-canvas)', color: 'var(--hub-ink)', border: '1px solid var(--hub-hair)' }} />}
        {loop === 'timer' && <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <Pick label="How often" options={EVERY_OPTIONS} value={every} onChange={setEvery} />
          <input aria-label="Prompt to repeat" value={repeat} maxLength={500} placeholder="Prompt to repeat (default: the message above)" onChange={e => setRepeat(e.target.value)} style={{ font: 'inherit', padding: '7px 10px', borderRadius: 8, flex: '1 1 220px', minWidth: 0, background: 'var(--hub-canvas)', color: 'var(--hub-ink)', border: '1px solid var(--hub-hair)' }} />
        </span>}
        {loop === 'autopilot' && <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 13, color: 'var(--hub-mute)' }}>Run for</span>
          <Pick label="Run for" options={runFors(runHours)} value={runHours} onChange={setRunHours} />
          <span style={{ flex: '1 1 220px', fontSize: 13, color: 'var(--hub-mute)' }}>It never asks you anything. Stop it from the chat page.</span>
        </span>}
        {loop === 'proactive' && <p style={{ margin: 0, fontSize: 13, color: 'var(--hub-mute)' }}>{PROACTIVE_NOTE} Say what it does and when above.</p>}
      </div>}
      {(over > 0 || files.busy) && <p role="status" style={{ ...caps, textTransform: 'none', color: over > 0 ? 'var(--hub-red)' : undefined }}>{over > 0 ? `${over} characters over the ${MAX_MESSAGE} limit with the file paths` : 'Uploading, Start waits for it'}</p>}
      <div className="nc-foot" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <span className="nc-opt"><button type="button" role="switch" className="hub-switch" aria-checked={research && !workbench} onClick={() => toResearch(!research || workbench)}><span aria-hidden />Research</button><InfoTip k="research" /></span>
        <span className="nc-opt"><button type="button" role="switch" className="hub-switch" aria-checked={workbench} onClick={() => toResearch(!workbench, true)}><span aria-hidden />Workbench</button><InfoTip k="workbench" /></span>
        {research
          ? <span style={{ color: 'var(--hub-mute)', fontSize: 13 }}>Opens in the <b style={{ color: 'var(--hub-ink)', fontWeight: 500 }}>Research window</b>, a tab beside your projects, on {AI_NAME[ai]}</span>
          : <span style={{ display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 }}>
        <label htmlFor="folder" style={{ color: 'var(--hub-mute)', fontSize: 13 }}>Project</label>
        <select id="folder" className="hub-select" style={{ minWidth: 0 }} value={path} onChange={e => setPath(e.target.value)}>
          {hub.projects.map(p => <option key={p.path} value={p.path}>{p.name}</option>)}
          <option disabled>──────────</option>
          <option value={NEW_REPO}>New GitHub repo…</option>
          <option value={CLONE_REPO}>Clone from GitHub…</option>
        </select>
        <InfoTip k="project" />
        </span>}
        <AiSelect hub={hub} value={ai} onPick={setAi} onSignIns={onSignIns} research={research} />
        <span className="nc-opt"><ModelEffort ai={ai} value={picks} onChange={setPicks} usage={fiveHourUse(hub, ai)} task={goal} watch={hub.models} nemotron={{ refs: nemotronModels(hub), value: nemotronPick(hub, picks.model) }} />{MODELS[ai] && <InfoTip k="model" end />}</span>
        <span className="nc-opt"><AttachButton onFiles={files.add} /><InfoTip k="attach" end /></span>
        <button type="button" className="hub-btn" onClick={cancel}>Cancel</button>
        <button type="submit" className="hub-btn primary nc-start" disabled={!ready || td.busy}>{td.busy ? 'Tidying…' : 'Start ⏎'}</button>
      </div>
      {!simple && <details className="nc-more">
        <summary>More options</summary>
        <div className="nc-more-in">
          {!making && <WaitOnChips {...waitProps} />}
          <div className="nc-more-row">
        {pipes.length > 0 && !making && <span style={{ display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 }}>
          <label htmlFor="pipeline" style={{ color: 'var(--hub-mute)', fontSize: 13 }}>Multi-step flow</label>
          <select id="pipeline" value={slug} onChange={e => setPipe(e.target.value)} style={{ font: 'inherit', padding: '7px 10px', borderRadius: 8, minWidth: 0, background: 'var(--hub-canvas)', color: 'var(--hub-ink)', border: '1px solid var(--hub-hair)' }}>
            <option value="">Just a chat</option>
            {pipes.map(p => <option key={p.slug} value={p.slug}>{p.name} ({p.stages} steps)</option>)}
          </select>
          <InfoTip k="pipeline" />
        </span>}
        {ownOffer && !simple && <span className="nc-opt"><label className="nc-own" style={{ display: 'flex', gap: 6, alignItems: 'center', color: 'var(--hub-mute)', fontSize: 13 }}>
          <input type="checkbox" checked={own} onChange={e => setOwn(e.target.checked)} /> Separate copy of the project</label><InfoTip k="worktree" /></span>}
        {!making && !research && !simple && <span className="nc-opt"><label className="nc-own" style={{ display: 'flex', gap: 6, alignItems: 'center', color: 'var(--hub-mute)', fontSize: 13 }}>
          <input type="checkbox" checked={claudeHere && box} disabled={!claudeHere} aria-describedby={claudeOnly ? 'nc-claude-only' : undefined} onChange={e => setBox(e.target.checked)} /> In a container</label><InfoTip k="container" /></span>}
        {!research && !simple && <span className="nc-opt"><button type="button" className="hub-btn nc-tools" disabled={!path || making || ai !== 'claude'} aria-describedby={claudeOnly ? 'nc-claude-only' : undefined} onClick={askPick}>Choose tools</button><InfoTip k="tools" end /></span>}
        {claudeOnly && <p id="nc-claude-only" style={{ flexBasis: '100%', margin: 0, fontSize: 13, color: 'var(--hub-mute)' }}>In a container and Choose tools need Claude: the container has only Claude in it, and tool picks are saved as Claude settings.</p>}
          </div>
      {toolsFor && ai === 'claude' && !research && (toolsFor !== path
        ? <p style={{ ...caps, textTransform: 'none' }}>Project changed. Press Choose tools again, or Start with everything on.</p>
        : tools
          ? <ToolChips profile={tools} flagged={hub.tools?.flagged ?? []} onChange={setEdited} />
          : <p style={{ ...caps, textTransform: 'none' }}>Loading tools…</p>)}
        </div>
      </details>}
      {after && <p role="status" className="hub-waiton-after"><i aria-hidden />{after}</p>}
      {making && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <label htmlFor="repo" style={{ color: 'var(--hub-mute)', fontSize: 13 }}>{path === NEW_REPO ? 'Repo name' : 'owner/repo or GitHub link'}</label>
        <InfoTip k={path === NEW_REPO ? 'newRepo' : 'clone'} />
        <input id="repo" value={repoInput} onChange={e => setRepoInput(e.target.value)} spellCheck={false} autoCapitalize="off" autoCorrect="off"
          placeholder={path === NEW_REPO ? 'my-app' : 'owner/repo'} style={{ font: 'inherit', padding: '7px 10px', borderRadius: 8, flex: '1 1 160px', minWidth: 0, background: 'var(--hub-canvas)', color: 'var(--hub-ink)', border: '1px solid var(--hub-hair)' }} />
        {path === NEW_REPO && <span role="radiogroup" aria-label="Visibility" style={{ display: 'flex', gap: 12, alignItems: 'center', fontSize: 13, color: 'var(--hub-ink)' }}>
          <label><input type="radio" name="vis" checked={priv} onChange={() => setPriv(true)} /> Private</label>
          <label><input type="radio" name="vis" checked={!priv} onChange={() => setPriv(false)} /> Public</label>
        </span>}
      </div>}
    </form>
  )
}
