'use client'
// To-do: the add box, the smart bar, what needs you, then each project's line, and what is done.
import { useContext, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { clearDraft, getDraft, setDraft } from '@/lib/drafts'
import { BLANK, planDraft } from '@/lib/plan-opts'
import { useDraft } from '@/hooks/use-draft'
import type { ArchivedChat, ChatRow, TodoList, WindowInfo } from '@/lib/hub-types'
import type { HubCommand } from '@/lib/vscode-bridge'
import { autopilot, canWaitFor } from '@/lib/todo'
import { whenWords, type When } from '@/lib/plan-when'
import { closedOf, decides, splitA, splitKnown, rowsOf, toggled, type Row } from '@/lib/todo-layout'
import { shownProjects, titleOf } from '@/lib/todo-view'
import { baseName } from '@/lib/path'
import { panel, caps } from './look'
import { ItemRow, Shipped } from './todo-rows'
import { ForceOpen, TabCtx } from './plan-page'
import { refocus, useTodoOps, type FormCtx, type Ops } from './todo-ops'
import { PlanBox, Word } from './plan-box'
import { PlanText, usePlanForm } from './plan-form'
import { PlanLine } from './plan-line'
import { SmartBar, useSmart } from './plan-bar'
import './todo-panel.css'

type Props = FormCtx & {
  onSeen: (seen: boolean) => void
  folder: string; todos: Record<string, TodoList>; chats: ChatRow[]; windows?: WindowInfo[]; archive?: ArchivedChat[]
  /** The global Auto-start, which a project's own Auto-run overrides. */
  autoStart?: boolean
  /** HubState's starting. */
  starting?: string[]
  /** Project folders the app lists; a to-do list outside them shows under Other folders. */
  known?: string[]
  send: (c: HubCommand) => void
}
const SYNC = { synced: 'Synced across your devices', local: 'Only on this Mac', failing: 'Sync failing' } as const
const CLOSED_KEY = 'switchboard.todo.closed'
type Data = ReturnType<typeof rowsOf>
type Fold = { open: boolean; set: (open: boolean) => void }
type Ctx = { ops: Ops; todos: Record<string, TodoList>; data: (f: string) => Data; autoStart: boolean; many: boolean; fold: Fold }

/** Whether Needs you is folded, kept on this device. */
function useFold(): Fold {
  const [closed, setClosed] = useState<string[]>([]), open = !closed.includes('decide')
  useEffect(() => { try { setClosed(closedOf(localStorage.getItem(CLOSED_KEY))) } catch { /* storage blocked: open */ } }, [])
  return {
    open,
    set: to => {
      if (to === open) return
      const next = toggled(closed, 'decide')
      setClosed(next)
      try { localStorage.setItem(CLOSED_KEY, JSON.stringify(next)) } catch { /* holds until reload */ }
    },
  }
}

export function TodoPanel({ onSeen, folder, todos, chats, windows, archive, autoStart = false, starting, known, send, hub, upload, onSignIns }: Props) {
  const ops = useTodoOps({ todos, chats, archive, windows, starting, send, hub, upload, onSignIns })
  const now = Date.now(), uid = useId(), fold = useFold()
  const shown = shownProjects(todos, folder, now)
  const { main, other } = splitKnown(shown, known)
  const data = (f: string): Data => {
    const r = rowsOf(todos[f] ?? { todo: [] }, ops.live, now, ops.isSnoozed), keep = (x: Row) => !ops.hidden.has(x.t.id)
    return { ...r, open: r.open.filter(keep), inbox: r.inbox.filter(keep) }
  }
  const ctx: Ctx = { ops, todos, data, autoStart, many: shown.length > 1, fold }
  const none = main.every(f => { const d = data(f); return !d.open.length && !d.inbox.length })
  const smart = useSmart(main, ops, autoStart, !!hub.pause || Object.values(todos).some(l => l.plan?.hold?.kind === 'limit')), many = main.length > 1
  return <section aria-labelledby={`${uid}-h`} className="tdo tdx" style={panel}>
    <h3 id={`${uid}-h`} style={{ ...caps, flex: 'none' }} title="Work for later, shared by every chat in the project">To-do</h3>
    {none && <p className="tdx-tally">Nothing waiting on you</p>}
    <AddBox onSeen={onSeen} ops={ops} folders={shown} folder={folder} />
    {ops.snoozedCount > 0 && <button type="button" className="hub-link tdx-wake" onClick={ops.wake}>{ops.snoozedCount} snoozed. Show {ops.snoozedCount === 1 ? 'it' : 'them'} again</button>}
    {none && <p className="tdx-empty">Nothing here yet. Add something above, or chats will leave work here when they finish.</p>}
    {/* The last item taken off still has its Undo here. */}
    {(!none || !!smart.gone) && <SmartBar s={smart} many={many} />}
    <InboxView folders={main} ctx={ctx} />
    {other.length > 0 && <details className="tdx-other">
      <summary>Other folders<span className="hub-todo-n">{other.length}</span></summary>
      <p className="tdx-meta">Lists for folders that are not one of your projects.</p>
      <InboxView folders={other} ctx={{ ...ctx, fold: { open: true, set: () => {} } }} />
    </details>}
    <SyncFold folders={shown} todos={todos} ops={ops} />
    <Note ops={ops} />
  </section>
}

/** What the last press did. In the body: the list is a size container, which would hold a fixed box at its own end. */
function Note({ ops }: { ops: Ops }) {
  const undo = () => { const id = ops.undoable[0]?.ids[0]; ops.undoAll(); refocus(`[data-item="${id}"] .tdx-title`) }
  return typeof document === 'undefined' ? null : createPortal(<div role="status" className="hub-said-host">
    {(ops.toast || ops.said) && <div className="hub-said">
      <span>{ops.toast || ops.said}</span>
      {ops.toast && <button type="button" className="hub-btn sm" onClick={undo}>{ops.undoable.length > 1 ? 'Undo all' : 'Undo'}</button>}
    </div>}
  </div>, document.getElementById('notes') ?? document.body)
}

const PICKS = 'todo:new:picks'

/** One box for every project: the project picker sits beside it. */
function AddBox({ ops, folders, folder, onSeen }: { onSeen: Props['onSeen']; ops: Ops; folders: string[]; folder: string }) {
  const box = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const el = box.current!
    let visible = false
    const update = () => onSeen(visible || el.matches(':focus-within'))
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update() })
    observer.observe(el)
    el.addEventListener('focusin', update)
    el.addEventListener('focusout', update)
    return () => { observer.disconnect(); el.removeEventListener('focusin', update); el.removeEventListener('focusout', update); onSeen(false) }
  }, [onSeen])
  const [project, setProject] = useState(folder)
  const [added, setAdded] = useState<{ kind: When['kind']; words: string }>()
  useEffect(() => setProject(folder), [folder])
  const tab = useContext(TabCtx)
  useEffect(() => setAdded(undefined), [tab])
  const [text, setText, clearText] = useDraft('todo:new'), [used, setUsed] = useState(false)
  const projects = folders.includes(folder) ? folders : [folder, ...folders]
  const form = usePlanForm({ hub: ops.hub, upload: ops.upload, folder: project, text, setText: v => { setAdded(undefined); setText(v) } })
  const others = canWaitFor('', ops.todos[project]?.todo ?? []).filter(t => !ops.hidden.has(t.id)).map(t => ({ id: t.id, title: titleOf(t) }))
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    const saved = planDraft(getDraft(PICKS))
    if (saved) {
      if (projects.includes(saved.project)) setProject(saved.project)
      form.set(saved.f)
      if (saved.picked?.kind !== 'after' || projects.includes(saved.project)) form.setWhen(saved.picked)
      if (saved.keep) form.keepWords()
      form.setTook(saved.took)
    }
    setLoaded(true)
  }, [])
  const { f, picked, keep, took } = form, hasText = !!text
  useEffect(() => {
    if (!loaded) return
    if (hasText || f !== BLANK || picked) setDraft(PICKS, JSON.stringify({ project, f, picked, keep, took }))
    else clearDraft(PICKS)
  }, [loaded, hasText, project, f, picked, keep, took])
  const go = () => { if (ops.add(project, form.msg, form.opts, form.when) === 'ok') { setUsed(false); clearText(); form.clear(); setAdded({ kind: form.when.kind, words: whenWords(form.when, Date.now(), id => others.find(o => o.id === id)?.title) }); if (!matchMedia('(pointer: coarse)').matches) refocus('[data-add]') } }
  const waits = !!added && added.kind !== 'queue' && added.kind !== 'next'
  const view = () => {
    window.dispatchEvent(new Event('switchboard:plan-add-queue'))
    if (waits) requestAnimationFrame(() => document.querySelector(`.pln[data-proj=${JSON.stringify(baseName(project))}] [data-sec="waiting"]`)?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }))
    setAdded(undefined)
  }
  return <form ref={box} className="tdx-add" data-small={(!used && !text) || undefined} onFocus={() => setUsed(true)} onSubmit={e => { e.preventDefault(); if (form.ready) go(); else if (!form.msg) refocus('[data-add]') }}>
    <PlanBox form={form} onSignIns={ops.onSignIns} text={<PlanText form={form} label="New to-do item" />} others={others} project={{ list: projects, value: project, onPick: p => { setProject(p); if (form.when.kind === 'after') form.setWhen(undefined) } }}
      acts={<button type="submit" className={`hub-btn sm${form.ready ? ' primary' : ''}`}>Add</button>} />
    {added && <span role="status" className="tdx-added">{waits ? `Added, ${added.words}` : added.kind === 'next' ? 'Added on top of the queue' : 'Added to Queue'} <button type="button" className="hub-link" onClick={view}>{waits ? 'View it' : 'View Queue'}</button></span>}
  </form>
}

/** Auto-run for one project: the switch, Pause while it is on, and what it does in one line. */
function PilotCtl({ folder, ops, todos, autoStart }: { folder: string; ops: Ops; todos: Record<string, TodoList>; autoStart: boolean }) {
  const uid = useId(), pilot = autopilot(todos[folder] ?? { todo: [] }, autoStart, ops.live), max = todos[folder]?.pilot?.max ?? 1
  return <>
    <span className="tdx-pilot">
      <button type="button" role="switch" className="hub-switch" aria-checked={pilot.on} aria-describedby={`${uid}-h`} onClick={() => ops.setPilot(folder, { on: !pilot.on })}><span aria-hidden />Auto-run</button>
      {pilot.on && <button type="button" className="hub-btn sm" aria-pressed={pilot.paused} onClick={() => ops.setPilot(folder, { paused: !pilot.paused })}>{pilot.paused ? 'Resume' : 'Pause'}</button>}
      <span className="tdx-max"><Word label={`How many items of ${baseName(folder)} run at once`} value={String(max)} options={[1, 2, 3, 4].map(n => ({ v: String(n), text: `${n} at a time` }))} onPick={v => ops.setMax(folder, +v)} set={max > 1} /></span>
    </span>
    <span id={`${uid}-h`} className="tdx-meta tdx-note">{max > 1 ? `Auto-run keeps up to ${max} items of this queue running at once.` : 'Auto-run starts the next item in this queue when nothing here is running.'}</span>
    {pilot.hold && <p className="hub-hold tdx-note" data-kind={pilot.hold.kind}>{pilot.hold.text}</p>}
  </>
}
function Done({ folder, rows, ops, older }: { folder: string; rows: Data['done']; ops: Ops; older: Data['done'] }) {
  const list = (xs: Data['done'], name: string) => <ul role="list" aria-label={`${baseName(folder)}: ${name}`} className="tdo-list">{xs.map(t => <Shipped key={t.id} t={t} onBack={() => ops.restore(folder, t.id)} />)}</ul>
  if (!rows.length) return older.length ? <details className="tdo-fold" data-sec="done" data-proj={baseName(folder)}><summary>{baseName(folder)}: {older.length} done earlier</summary>{list(older, 'done earlier')}</details> : null
  return <details className="tdo-fold" data-sec="done" data-proj={baseName(folder)}>
    <summary>{baseName(folder)}: {rows.length} done this week{rows.some(t => t.shipped) ? ', some by commit' : ''}{rows.some(t => t.by === 'organize') ? ', some by Auto organize' : ''}</summary>
    {list(rows, 'done')}
    {older.length > 0 && <details className="tdo-fold"><summary>{older.length} older done {older.length === 1 ? 'item' : 'items'}</summary>{list(older, 'done earlier')}</details>}
  </details>
}
const olderOf = (l: TodoList | undefined, shown: Data['done']) => (l?.ticked ?? []).filter(t => !shown.some(x => x.id === t.id))

function InboxView({ folders, ctx }: { folders: string[]; ctx: Ctx }) {
  const { ops, todos, data, many, fold } = ctx, force = useContext(ForceOpen)
  const per = folders.map(f => ({ f, d: data(f) })), decide = per.flatMap(({ f, d }) => splitA(d).decide.map((r: Row) => ({ f, r })))
  // One that waits for you is in Needs you.
  const onLine = (p: (typeof per)[number]) => p.d.open.some(r => !decides(r)) || !!todos[p.f]?.keep?.entries.length
  return <>
    {/* Forced open (narrow Plan, header hidden): the saved fold stays untouched. */}
    {decide.length > 0 && <details data-sec="decide" className="tdx-block" open={force || fold.open} onToggle={e => { if (!force) fold.set(e.currentTarget.open) }}>
      <summary className="tdx-h">Needs you<span className="hub-todo-n">{decide.length}</span><span className="tdx-keys">Keys, after you pick a suggestion: 1 Accept, 2 Decline, H Snooze</span></summary>
      <ul role="list" aria-label="Needs you" className="tdx-list">{decide.map(({ f, r }) => <ItemRow key={r.t.id} folder={f} row={r} ops={ops} project={many} keys />)}</ul>
    </details>}
    {per.filter(onLine).map(({ f }) => <PlanLine key={f} folder={f} list={todos[f]!} ops={ops} pilot={autopilot(todos[f]!, ctx.autoStart, ops.live)} />)}
    {/* Only older ones and nothing on the list: under Idle. */}
    {per.filter(p => p.d.done.length || onLine(p)).map(({ f, d }) => <Done key={f} folder={f} rows={d.done} ops={ops} older={olderOf(todos[f], d.done)} />)}
    <Idle folders={per.filter(p => !onLine(p)).map(p => p.f)} ctx={ctx} />
  </>
}

/** Projects with nothing queued fold into one line; each keeps its Auto-run switch inside. */
function Idle({ folders, ctx }: { folders: string[]; ctx: Ctx }) {
  if (!folders.length) return null
  return <details className="tdo-fold" data-sec="queue">
    <summary>{folders.length} {folders.length === 1 ? 'project' : 'projects'} with nothing on the list: {folders.map(baseName).join(', ')}</summary>
    {folders.map(f => <div key={f} className="tdx-lanehead" data-quiet><span className="tdx-pname">{baseName(f)}</span><PilotCtl folder={f} ops={ctx.ops} todos={ctx.todos} autoStart={ctx.autoStart} />
      {!ctx.data(f).done.length && <Done folder={f} rows={[]} ops={ctx.ops} older={olderOf(ctx.todos[f], [])} />}</div>)}
  </details>
}

/** How each project's list syncs, folded away until it matters. */
function SyncFold({ folders, todos, ops }: { folders: string[]; todos: Record<string, TodoList>; ops: Ops }) {
  const [replacing, setReplacing] = useState<string | null>(null)
  const rows = folders.filter(f => todos[f]?.sync)
  if (!rows.length) return null
  const bad = rows.some(f => todos[f]!.sync!.state === 'failing' || todos[f]!.sync!.remote)
  return <details className="tdo-fold" open={bad || undefined}>
    <summary>Sync{bad ? ': needs a look' : ''}</summary>
    {rows.map(f => {
      const sync = todos[f]!.sync!
      return <div key={f} className="tdx-sync">
        <div className="hub-todo-sync" style={{ color: sync.state === 'failing' ? 'var(--hub-red)' : 'var(--hub-ash)' }}>
          <span title={sync.why} style={{ flex: '1 1 auto', minWidth: 0 }}>{baseName(f)}: {SYNC[sync.state]}{sync.why ? `: ${sync.why}` : ''}</span>
          {sync.canSync && (sync.optIn || sync.state === 'local') && <label className="hub-check" style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', color: 'var(--hub-ash)' }}
            title="Keeps this list on origin, off every branch, so your other devices see it. Private repos sync by themselves.">
            <input type="checkbox" checked={!!sync.optIn} onChange={() => ops.send({ type: 'hub-todo-sync', path: f, on: !sync.optIn })} />
            Sync this project
          </label>}
        </div>
        {!sync.canSync && sync.state === 'local' && <p className="hub-todo-sync" style={{ color: 'var(--hub-ash)' }}>Sync this project needs a git repo with an origin remote.</p>}
        {sync.only !== undefined && <div className="hub-todo-sync" style={{ color: 'var(--hub-ash)' }}>
          <span style={{ flex: '1 1 200px' }}>This repo is not on GitHub, so Switchboard cannot check who can push to it.{sync.only ? '' : ' Items from elsewhere wait for your OK.'}</span>
          <label className="hub-check" style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input type="checkbox" checked={sync.only} onChange={() => ops.send({ type: 'hub-todo-only', path: f, on: !sync.only })} />
            Only I can push here
          </label>
        </div>}
        {sync.remote && <p className="hub-todo-sync">
          <span style={{ flex: '1 1 200px' }}>The list on origin cannot be read, so sync is stopped. Replacing it pushes only this list.</span>
          <button type="button" className="hub-btn sm" onClick={() => { if (replacing === f) { setReplacing(null); ops.send({ type: 'hub-todo-replace', path: f, remote: sync.remote! }) } else setReplacing(f) }}>
            {replacing === f ? 'Press again to overwrite origin\'s copy' : 'Replace the remote list with this one'}
          </button>
        </p>}
      </div>
    })}
  </details>
}
