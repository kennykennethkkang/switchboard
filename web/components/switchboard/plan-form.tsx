'use client'
// What a Plan item is made of: its text, its files and how it runs. The add box, Edit and Start all use this one form.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { HubState, TodoOpts } from '@/lib/hub-types'
import { MAX_MESSAGE, withAttached, type Upload } from '@/lib/attach'
import { nemotronModels, nemotronPick, startAi } from '@/lib/main-ai'
import { fiveHourUse, startPicks } from '@/lib/model-effort'
import { onCodex } from '@/lib/nemotron'
import { autoLoop, codeTask, statsOf, taskLabel, type LoopMode } from '@/lib/loop'
import { baseName } from '@/lib/path'
import { BLANK, checkLines, itemLoop, loopFor, MAX_CHECK, MAX_CHECKS, optsOf, type PlanForm } from '@/lib/plan-opts'
import { QUEUE, readWhen, type When } from '@/lib/plan-when'
import { ownBranchText } from '@/lib/ship-list'
import { AiSelect } from './ai-pick'
import { useAttach } from './attach'
import { LoopFields, saidFor } from './chat-loop'
import { InfoTip } from './info-tip'
import { ModelEffort } from './model-effort'
import './plan-form.css'

const LOOPS: LoopMode[] = ['turn', 'goal', 'autopilot', 'timer']

/** How it runs. goal: the item's text, which Auto reads; from: a saved item's picks. */
export function usePlanRun(hub: HubState, folder: string, goal: string, from: PlanForm = BLANK) {
  const [f, setF] = useState(from)
  const set = (p: Partial<PlanForm>) => setF(x => ({ ...x, ...p }))
  // Nemotron has no web search, so Research skips it.
  const ai = f.research && (!f.ai || f.ai === 'nemotron') ? 'claude' : f.ai ?? startAi(hub)
  const gear = startPicks(hub), picks = f.picks ?? gear
  const loops = (ai === 'claude' || onCodex(ai)) && !f.research
  const rates = hub.smart?.rates, smart = hub.smart?.settings
  const auto = useMemo(() => itemLoop(autoLoop(goal, taskLabel(goal), statsOf(rates), smart)), [goal, rates, smart])
  const hours = f.hours ?? saidFor(goal)
  const loop = loops ? loopFor({ ...f, hours }, auto, goal) : undefined
  // Unset, the extension gives code work and Autopilot their own branch.
  const own = f.own ?? (hub.controls.switchboard.codeWorktrees !== false && (loop?.mode === 'autopilot' || codeTask(goal)))
  const opts = optsOf(f, { ai, picks, gear: gear.auto, loop })
  return { hub, folder, goal, f, set, ai, picks, usage: fiveHourUse(hub, ai), loops, auto, hours, loop, own, main: hub.ship?.find(r => r.id === folder), opts, clear: () => setF(BLANK) }
}
export type PlanRun = ReturnType<typeof usePlanRun>

/** The whole form. paths: files a saved item already has. A new item's text is read for a start: one set off by itself is taken out, one that may be ordinary words is only offered. */
export function usePlanForm({ hub, upload, folder, text, setText, from, paths = [] }: { hub: HubState; upload: Upload; folder: string; text: string; setText: (v: string) => void; from?: PlanForm; paths?: string[] }) {
  // keep: the words stay in this text; took: the offer that was pressed. An empty box reads again. A start picked by hand leaves the text alone.
  const [picked, setWhen] = useState<When>(), [keep, setKeep] = useState(false), [took, setTook] = useState<string>()
  const found = from || picked || keep ? undefined : readWhen(text, Date.now()), read = found && (found.sure || found.phrase === took) ? found : undefined, body = read?.text ?? text
  useEffect(() => { if (!text.trim()) { setKeep(false); setTook(undefined) } }, [text])
  const run = usePlanRun(hub, folder, body.trim(), from), files = useAttach(upload, folder)
  useEffect(() => { if (paths.length) files.restore(paths.map((path, i) => ({ key: -1 - i, name: baseName(path), size: 0, progress: 1, path }))) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const msg = withAttached(body, files.paths), over = msg.length - MAX_MESSAGE
  return { ...run, picked, keep, took, setTook, text, setText, files, msg, over, ready: !!msg && !files.busy && over <= 0, when: picked ?? read?.when ?? QUEUE, setWhen, phrase: read?.phrase, keepWords: () => setKeep(true), offer: read ? undefined : found?.when, takeOffer: () => setTook(found?.phrase), clear: () => { run.clear(); files.clear(); setWhen(undefined) } }
}
export type Form = ReturnType<typeof usePlanForm>

/** text: the PlanText; acts: Add, or Save and Cancel; project: the picker, on a new item only. */
export type BoxProps = { onSignIns: () => void; form: Form; text: ReactNode; acts: ReactNode; /** A new item: the open ones it can wait for. Set, the sentence says when it starts. */ others?: Array<{ id: string; title: string }>; project?: { list: string[]; value: string; onPick: (f: string) => void } }

/** Grows with its text. Enter adds and Shift Enter breaks the line; in an edit Enter breaks it and Cmd or Ctrl Enter saves. */
export function PlanText({ form, label, edit }: { form: Form; label: string; edit?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const e = ref.current
    if (!e) return
    e.style.height = 'auto'
    e.style.height = `${e.scrollHeight + e.offsetHeight - e.clientHeight}px`
  }, [form.text])
  useEffect(() => { if (edit) { ref.current?.setSelectionRange(0, 0); ref.current?.focus({ preventScroll: true }) } }, [edit])
  return <textarea ref={ref} rows={1} className="hub-todo-edit plf-text" data-add={edit ? undefined : ''} aria-label={label} placeholder="Add something to do later"
    value={form.text} onChange={e => form.setText(e.target.value)} onPaste={form.files.onPaste} enterKeyHint={edit ? undefined : 'done'}
    onKeyDown={e => {
      if (e.key !== 'Enter' || e.nativeEvent.isComposing || (edit ? !e.metaKey && !e.ctrlKey : e.shiftKey)) return
      e.preventDefault(); e.currentTarget.form?.requestSubmit()
    }} />
}

export function FormNote({ form }: { form: Form }) {
  if (form.over <= 0 && !form.files.busy) return null
  return <p role="status" className="plf-note" data-bad={form.over > 0 || undefined}>{form.over > 0 ? `${form.over} characters over the ${MAX_MESSAGE} limit${form.files.paths.length ? ' with the file paths' : ''}` : 'Uploading. You can add it when the files are in.'}</p>
}

export const LoopPart = ({ run }: { run: PlanRun }) => run.loops && <LoopFields only={LOOPS} value={{ ...run.f, hours: run.hours }} set={run.set} auto={run.auto} goal={run.goal} />

export const ModelPart = ({ run }: { run: PlanRun }) =>
  <ModelEffort ai={run.ai} value={run.picks} onChange={picks => run.set({ picks })} compact usage={run.usage} task={run.goal} watch={run.hub.models} nemotron={{ refs: nemotronModels(run.hub), value: nemotronPick(run.hub, run.picks.model) }} />

export function BranchPart({ run }: { run: PlanRun }) {
  const id = useId()
  if (run.f.research) return null
  return <div className="nc-branch">
    <button type="button" role="switch" className="hub-switch" aria-checked={run.own} aria-describedby={id} onClick={() => run.set({ own: !run.own })}><span aria-hidden />Own branch</button>
    <span id={id}>{ownBranchText(run.own, run.main)}</span>
  </div>
}

export const ResearchPart = ({ run }: { run: PlanRun }) =>
  <span className="nc-opt"><button type="button" role="switch" className="hub-switch" aria-checked={!!run.f.research} onClick={() => run.set({ research: !run.f.research })}><span aria-hidden />Research</button><InfoTip k="research" /></span>

export const ContainerPart = ({ run }: { run: PlanRun }) => run.ai === 'claude' && !run.f.research &&
  <span className="nc-opt"><button type="button" role="switch" className="hub-switch" aria-checked={!!run.f.box} onClick={() => run.set({ box: !run.f.box })}><span aria-hidden />In a container</button><InfoTip k="container" /></span>

/** What a chat must show before it closes the item. */
export function ChecksPart({ run }: { run: PlanRun }) {
  const id = useId(), v = run.f.checks ?? '', lines = v.split('\n').map(l => l.trim()).filter(Boolean), over = lines.length > MAX_CHECKS || lines.some(l => l.length > MAX_CHECK)
  return <div className="plf-checks">
    <label htmlFor={id}>Checks before closing</label>
    <textarea id={id} rows={Math.min(Math.max(v.split('\n').length, 2), 6)} className="hub-todo-edit plf-text" placeholder="All tests pass" aria-describedby={`${id}-h`} value={v} onChange={e => run.set({ checks: e.target.value })} />
    <span id={`${id}-h`} className="plf-note" data-bad={over || undefined} role={over ? 'status' : undefined}>{over ? `Only the first ${MAX_CHECKS} lines are kept, ${MAX_CHECK} characters each.` : 'One check per line. A chat closes it only with proof for each line.'}</span>
  </div>
}
export const checksOf = (run: PlanRun) => checkLines(run.f.checks).length

/** Every option stacked in New chat's order, then the item's checks. once: Start's popover, where a pick is for one run and the checks stay the item's. */
export function PlanOptions({ run, onSignIns, once }: { run: PlanRun; onSignIns: () => void; once?: boolean }) {
  return <div className="plf-opts">
    <LoopPart run={run} />
    <BranchPart run={run} />
    <div className="plf-row">
      <ResearchPart run={run} />
      <AiSelect hub={run.hub} value={run.ai} onPick={ai => run.set({ ai })} onSignIns={onSignIns} research={run.f.research} item />
      <ModelPart run={run} />
      <ContainerPart run={run} />
    </div>
    {!once && <ChecksPart run={run} />}
  </div>
}

/** Focuses an opened popover. On a phone it is a sheet in the top layer, as the panel's container would hold a fixed one; else it opens where it fits: under its button, above it, or after a scroll. */
export const showPop = (el: HTMLElement | null) => {
  if (!el) return
  if (matchMedia('(max-width: 720px), (max-height: 520px)').matches) { if (el.showPopover) { el.popover = 'manual'; el.showPopover() } }
  else {
    const { bottom, height } = el.getBoundingClientRect(), above = el.parentElement!.getBoundingClientRect().top
    if (bottom > innerHeight - 60 && above > height + 20) el.dataset.up = ''
    else el.scrollIntoView({ block: 'nearest' })
  }
  (el.querySelector<HTMLElement>('[data-autofocus]') ?? el).focus({ preventScroll: true })
}

/** Saved opts as they compare: an edit that changed none sends none. */
export const optsKey = (o?: TodoOpts) => JSON.stringify(o ?? null)
