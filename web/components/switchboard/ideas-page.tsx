'use client'
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import type { HubState, Idea, IdeaStatus } from '@/lib/hub-types'
import type { HubCommand } from '@/lib/vscode-bridge'
import { baseName } from '@/lib/path'
import { fromWords, kindWord, sizeWord } from '@/lib/item-words'
import { bestFirst, ideaNote, ideaOffers, ideaText, ideaTitle, newestFirst, onPlan, planText, type IdeaOffer } from '@/lib/idea-list'
import { OFFER } from '@/lib/plan-smart'
import { saysItself } from '@/lib/said'
import { Seg } from './page-kit'
import './ideas-page.css'

type Send = (m: HubCommand) => void
type Proj = { name: string; path: string }
const STATUSES: [IdeaStatus, string][] = [['new', 'New'], ['soon', 'Soon'], ['someday', 'Someday'], ['done', 'Done']]
const LAST_PROJECT = 'switchboard.ideas.project', ORDER = 'switchboard.ideas.order'
type Order = 'best' | 'new'

const domainOf = (link: string) => { try { return new URL(link).hostname.replace(/^www\./, '') } catch { return link } }
const hrefOf = (link: string) => /^https?:\/\//i.test(link) ? link : 'https://' + link

function useNarrow() {
  const [narrow, set] = useState(false)
  useEffect(() => { const m = matchMedia('(max-width: 760px)'), f = () => set(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [])
  return narrow
}

/** Ideas: things to add to a project later, and ideas for new projects, on a board by status. onStart opens New chat with the text, onShow the Plan at that item. */
export function IdeasPage({ hub, send, onStart, onShow }: { hub: HubState; send: Send; onStart: (text: string) => void; onShow: (item: string) => void }) {
  const ideas = hub.ideas ?? []
  // Projects plus any path an idea still points at, so an edit keeps it.
  const projects = useMemo(() => {
    const list: Proj[] = hub.projects.map(p => ({ name: p.name, path: p.path }))
    for (const i of ideas) if (i.project && !list.some(p => p.path === i.project)) list.push({ name: baseName(i.project), path: i.project })
    return list
  }, [hub.projects, ideas])
  const nameOf = (path?: string) => path ? projects.find(p => p.path === path)?.name ?? baseName(path) : 'New project'
  const [q, setQ] = useState(''), [note, setNote] = useState<Note>(), [order, setOrder] = useState<Order>('best')
  useEffect(() => { try { if (localStorage.getItem(ORDER) === 'new') setOrder('new') } catch { /* storage blocked */ } }, [])
  const sortBy = (o: Order) => { setOrder(o); try { localStorage.setItem(ORDER, o) } catch { /* holds until reload */ } }
  const say = (text: string, undo?: () => void, planned?: Idea) => setNote({ text, undo, planned })
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(undefined), note.undo || note.planned ? 8000 : 4000); return () => clearTimeout(t) }, [note])
  const addRef = useRef<HTMLInputElement>(null), shown = note?.planned && onPlan(note.planned, hub.todos)?.id
  const needle = q.trim().toLowerCase()
  const found = needle ? ideas.filter(i => [i.title, i.card?.title, i.card?.about, i.note, i.link, nameOf(i.project)].some(s => s?.toLowerCase().includes(needle))) : ideas
  const refocusId = useRef<string>(undefined)
  useEffect(() => {
    const id = refocusId.current
    if (!id) return
    refocusId.current = undefined
    // On a phone the card may now sit under another tab: fall back to the add box.
    requestAnimationFrame(() => (document.querySelector<HTMLElement>(`.idp-card[data-id="${CSS.escape(id)}"]`) ?? addRef.current)?.focus())
  }, [hub.ideas])
  const ctx: CardCtx = { projects, nameOf, send, say, order, onStart, onShow, listed: p => hub.projects.some(x => x.path === p), planned: i => onPlan(i, hub.todos)?.id, addRef, refocus: id => { refocusId.current = id } }

  return <div className="idp">
    <AddBar projects={projects} send={send} say={say} inputRef={addRef} />
    <div className="idp-find">
      <label className="sr-only" htmlFor="idp-q">Search ideas</label>
      <input id="idp-q" className="idp-input idp-search" type="search" placeholder="Search ideas" value={q} onChange={e => setQ(e.target.value)} />
      {ideas.length > 1 && <Seg label="Order" value={order} onChange={sortBy} options={[['best', 'Best first'], ['new', 'Newest']]} />}
      {ideas.length > 0 && <Check hub={hub} ctx={ctx} />}
    </div>
    <div className="idp-said" role="status">{note && <><span>{note.text}</span>{note.undo && <button type="button" className="hub-btn sm" onClick={() => { note.undo!(); setNote(undefined) }}>Undo</button>}{shown && <button type="button" className="hub-btn sm" onClick={() => onShow(shown)}>Show it</button>}</>}</div>
    {!ideas.length
      ? <div className="idp-empty"><p className="idp-empty-t">No ideas yet</p><p>Add something to build into a project later, or an idea for a new project. Type it above and press Enter.</p></div>
      : <Board ideas={found} ctx={ctx} />}
  </div>
}

type Note = { text: string; undo?: () => void; /** The idea just put on the Plan. */ planned?: Idea }

/** Smart remove: what is built already, doubled or out of date moves to Done, once you tick it. Nothing is deleted. */
function Check({ hub, ctx }: { hub: HubState; ctx: CardCtx }) {
  const [open, setOpen] = useState(false), [turned, setTurned] = useState<string[]>([]), id = useId(), btn = useRef<HTMLButtonElement>(null)
  const state = hub.ideaOffers, rows = ideaOffers(hub.ideas ?? [], state), on = (o: IdeaOffer) => !!o.sure !== turned.includes(o.id), picked = rows.filter(on)
  // Pressed here: until the answer after it, whatever the list holds is from before.
  const [was, setWas] = useState<number>(), busy = !!state?.busy || (was !== undefined && (state?.at ?? 0) === was)
  useEffect(() => { if (was === undefined || !busy) return; const t = setTimeout(() => setWas(undefined), 180_000); return () => clearTimeout(t) }, [was, busy])
  const check = () => { setTurned([]); setWas(state?.at ?? 0); ctx.send({ type: 'hub-ideas-check' }) }
  const shut = () => { setOpen(false); btn.current?.focus() }
  const move = () => {
    const back = picked.map(o => ({ id: o.id, status: o.idea.status }))
    for (const b of back) ctx.send({ type: 'hub-idea', op: 'edit', id: b.id, status: 'done' })
    ctx.say(`Moved ${back.length} to Done`, () => { for (const b of back) ctx.send({ type: 'hub-idea', op: 'edit', ...b }) })
    setTurned([]); shut()
  }
  return <>
    <button type="button" ref={btn} className="hub-btn" aria-expanded={open} aria-controls={id} title="Finds ideas that are built, doubled or out of date" onClick={() => { if (!open && !busy) check(); setOpen(!open) }}>Smart remove{rows.length > 0 && <span className="pk-n">{rows.length}</span>}</button>
    {open && <div id={id} className="idp-check" role="group" aria-label="Smart remove" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); shut() } }}>
      <p role="status" className={busy ? 'hub-checking' : undefined}>{busy ? <><i aria-hidden />Looking at the last commits and the change notes of each project...</> : rows.length ? `${rows.length} ${rows.length === 1 ? 'idea' : 'ideas'} can move to Done. The ticked ones have proof.` : state?.note ?? 'Every open idea still has something to build.'}</p>
      {rows.length > 0 && <ul role="list">{rows.map(o => <li key={o.id}><label><input type="checkbox" checked={on(o)} onChange={() => setTurned(t => (t.includes(o.id) ? t.filter(x => x !== o.id) : [...t, o.id]))} />
        <span><b>{ideaTitle(o.idea)}</b><span>{OFFER[o.k]}. {o.why}</span>{o.proof && <span>{o.proof}</span>}</span></label></li>)}</ul>}
      <div className="idp-acts">
        {rows.length > 0 && <button type="button" className="hub-btn sm primary" disabled={!picked.length} onClick={move}>{picked.length ? `Move ${picked.length} to Done` : 'Nothing picked'}</button>}
        {!busy && <button type="button" className="hub-btn sm" onClick={check}>Check again</button>}
        <button type="button" className="hub-btn sm" onClick={shut}>{rows.length ? 'Cancel' : 'Close'}</button>
      </div>
    </div>}
  </>
}

function AddBar({ projects, send, say, inputRef }: { projects: Proj[]; send: Send; say: (s: string) => void; inputRef: React.RefObject<HTMLInputElement | null> }) {
  const [title, setTitle] = useState(''), [note, setNote] = useState(''), [link, setLink] = useState(''), [project, setProject] = useState(''), [more, setMore] = useState(false)
  useEffect(() => { try { setProject(localStorage.getItem(LAST_PROJECT) ?? '') } catch { /* storage blocked */ } }, [])
  const pick = (p: string) => { setProject(p); try { localStorage.setItem(LAST_PROJECT, p) } catch { /* storage blocked */ } }
  const id = useId()
  const add = (e: FormEvent) => {
    e.preventDefault()
    const t = title.trim()
    if (!t) return
    // A remembered project that is gone falls back to New project.
    const p = projects.some(x => x.path === project) ? project : undefined
    send({ type: 'hub-idea', op: 'add', title: t, ...(more && note.trim() && { note }), ...(more && link.trim() && { link }), ...(p && { project: p }) })
    setTitle(''); setNote(''); setLink('')
    say(`Added to New, ${p ? `for ${projects.find(x => x.path === p)!.name}` : 'for a new project'}`)
    inputRef.current?.focus()
  }
  return <form className="idp-add" onSubmit={add} aria-label="Add an idea">
    <div className="idp-add-row">
      <label className="sr-only" htmlFor={id + 't'}>Idea</label>
      <input id={id + 't'} ref={inputRef} className="idp-input idp-add-t" value={title} onChange={e => setTitle(e.target.value)} placeholder="Add an idea" maxLength={200} autoComplete="off" />
      <label className="idp-for"><span>For</span><ProjectSelect projects={projects} value={project} onChange={pick} /></label>
      <button type="button" className="hub-btn idp-more" aria-expanded={more} aria-controls={id + 'd'} onClick={() => setMore(m => !m)}>Details</button>
      <button type="submit" className="hub-btn primary" disabled={!title.trim()}>Add</button>
    </div>
    {more && <div className="idp-add-more" id={id + 'd'}>
      <label className="idp-field idp-field-wide"><span>Note</span><textarea className="idp-input" rows={2} value={note} onChange={e => setNote(e.target.value)} maxLength={4000} /></label>
      <label className="idp-field"><span>Link</span><input className="idp-input" type="text" inputMode="url" placeholder="https://" value={link} onChange={e => setLink(e.target.value)} /></label>
    </div>}
  </form>
}

function ProjectSelect({ projects, value, onChange }: { projects: Proj[]; value: string; onChange: (p: string) => void }) {
  return <select className="hub-select" value={projects.some(p => p.path === value) ? value : ''} onChange={e => onChange(e.target.value)}>
    <option value="">New project</option>
    {projects.map(p => <option key={p.path} value={p.path}>{p.name}</option>)}
  </select>
}

/** refocus: the card to focus once the list updates, since a status change remounts it in another column. */
type CardCtx = { projects: Proj[]; nameOf: (p?: string) => string; send: Send; say: (s: string, undo?: () => void, planned?: Idea) => void; order: Order; onStart: (text: string) => void; onShow: (item: string) => void; /** A project Plan can take work for. */ listed: (path?: string) => boolean; /** Its item on the Plan. */ planned: (i: Idea) => string | undefined; addRef: React.RefObject<HTMLInputElement | null>; refocus: (id: string) => void }

const HINT: Partial<Record<IdeaStatus, string>> = { soon: 'Auto organize can put these on Plan. Turn it on there, in the Starts menu beside the project.' }

function Board({ ideas, ctx }: { ideas: Idea[]; ctx: CardCtx }) {
  const narrow = useNarrow()
  const [tab, setTab] = useState<IdeaStatus>('new')
  const cols = STATUSES.filter(([s]) => !narrow || s === tab)
  return <>
    {narrow && <Seg label="Status" value={tab} onChange={setTab} options={STATUSES.map(([s, w]) => [s, w, ideas.filter(i => i.status === s).length])} />}
    <div className="idp-board">
      {cols.map(([s, w]) => {
        const list = ideas.filter(i => i.status === s).sort(ctx.order === 'best' && s !== 'done' ? bestFirst : newestFirst)
        return <section key={s} className="idp-col" data-s={s} aria-labelledby={'idp-c-' + s}>
          <h2 id={'idp-c-' + s} className="idp-col-h"><i aria-hidden />{w}<span className="pk-n">{list.length}</span></h2>
          {HINT[s] && list.length > 0 && <p className="idp-hint">{HINT[s]}</p>}
          {list.length ? <ul className="idp-list">{list.map(i => <li key={i.id}><Card idea={i} ctx={ctx} /></li>)}</ul> : <p className="idp-none">None</p>}
        </section>
      })}
    </div>
  </>
}

function Card({ idea, ctx }: { idea: Idea; ctx: CardCtx }) {
  const [open, setOpen] = useState(false), [editing, setEditing] = useState(false), [confirm, setConfirm] = useState(false)
  const ref = useRef<HTMLElement>(null), editBtn = useRef<HTMLButtonElement>(null)
  const id = useId()
  const title = ideaTitle(idea), note = ideaNote(idea), about = idea.card?.about, long = (note?.length ?? 0) > 120 || !!note?.includes('\n'), item = ctx.planned(idea)
  const edit = (c: Omit<Extract<HubCommand, { type: 'hub-idea' }>, 'type' | 'op' | 'id'>) => ctx.send({ type: 'hub-idea', op: 'edit', id: idea.id, ...c })
  const del = () => {
    // Focus the next card, else the one before, else the add box.
    const li = ref.current?.closest('li'), next = (li?.nextElementSibling ?? li?.previousElementSibling)?.querySelector<HTMLElement>('.idp-card')
    ctx.send({ type: 'hub-idea', op: 'delete', id: idea.id })
    ctx.say('Deleted')
    if (next) next.focus(); else ctx.addRef.current?.focus()
  }
  const toPlan = () => {
    ctx.send(saysItself({ type: 'hub-todo-add', path: idea.project!, text: planText(idea), ...(idea.local ? { local: true } : {}) }))
    ctx.refocus(idea.id)
    edit({ status: 'done' })
    ctx.say(`"${title}" is on the Plan of ${ctx.nameOf(idea.project)}`, undefined, idea)
  }
  if (editing) return <EditForm idea={idea} ctx={ctx} onDone={() => { setEditing(false); requestAnimationFrame(() => editBtn.current?.focus()) }} />
  return <article ref={ref} className="idp-card" data-id={idea.id} data-s={idea.status} tabIndex={-1} aria-labelledby={id}>
    <h3 id={id} className="idp-title">{title}</h3>
    {about && <p className="idp-about">{about}</p>}
    {note && (about ? <button type="button" className="hub-link idp-raw" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'Hide the note' : 'Read the note'}</button>
      : long ? <button type="button" className="idp-note" data-open={open || undefined} aria-expanded={open} onClick={() => setOpen(o => !o)}><span>{note}</span><span className="sr-only">{open ? ', show less' : ', show all'}</span></button>
      : <p className="idp-note">{note}</p>)}
    {note && about && open && <p className="idp-note" data-open>{note}</p>}
    <div className="idp-meta">
      <span className="idp-chip" data-new={!idea.project || undefined}>{ctx.nameOf(idea.project)}</span>
      {idea.link && <a className="idp-link" href={hrefOf(idea.link)} target="_blank" rel="noreferrer noopener" title={idea.link}>{domainOf(idea.link)}<span className="sr-only"> (opens in a new tab)</span></a>}
      {idea.card && <span title={sizeWord(idea.card).tip}>{kindWord(idea.card)}, {sizeWord(idea.card).word.toLowerCase()}</span>}
      <span className="idp-age">{fromWords({ at: idea.at, from: idea.from, name: idea.from }, Date.now())}</span>
    </div>
    {confirm
      ? <div className="idp-acts idp-confirm" role="group" aria-label="Confirm delete">
          <span>Delete this idea?</span>
          <button type="button" className="hub-btn sm danger" onClick={del}>Delete</button>
          <button type="button" className="hub-btn sm" autoFocus onClick={() => setConfirm(false)}>Keep</button>
        </div>
      : <div className="idp-acts">
          {idea.status === 'done' ? item && <button type="button" className="hub-btn sm" onClick={() => ctx.onShow(item)}>Show on the Plan</button>
            : ctx.listed(idea.project) ? <button type="button" className="hub-btn sm" onClick={toPlan} title={`Puts it in the queue of ${ctx.nameOf(idea.project)} and moves it to Done here`}>Add to Plan</button>
            : !idea.project && <button type="button" className="hub-btn sm" onClick={() => ctx.onStart(ideaText(idea))} title="Opens New chat with this idea in the box">Start a project</button>}
          <label className="idp-status"><span className="sr-only">Status of {title}</span><i aria-hidden />
            <select className="hub-select" value={idea.status} onChange={e => { ctx.refocus(idea.id); edit({ status: e.target.value as IdeaStatus }); ctx.say('Moved to ' + STATUSES.find(([s]) => s === e.target.value)?.[1]) }}>
              {STATUSES.map(([s, w]) => <option key={s} value={s}>{w}</option>)}
            </select>
          </label>
          <button type="button" ref={editBtn} className="hub-link" onClick={() => setEditing(true)}>Edit</button>
          <button type="button" className="hub-link idp-del" onClick={() => setConfirm(true)}>Delete</button>
        </div>}
  </article>
}

function EditForm({ idea, ctx, onDone }: { idea: Idea; ctx: CardCtx; onDone: () => void }) {
  const [title, setTitle] = useState(idea.title), [note, setNote] = useState(idea.note ?? ''), [link, setLink] = useState(idea.link ?? ''), [project, setProject] = useState(idea.project ?? '')
  const id = useId()
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    ctx.send({ type: 'hub-idea', op: 'edit', id: idea.id, title, note, link, project: project || null })
    ctx.say('Saved')
    onDone()
  }
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onDone() } }
  return <form className="idp-card idp-edit" onSubmit={save} onKeyDown={esc} aria-label={'Edit ' + idea.title}>
    <label className="idp-field idp-field-wide"><span>Title</span><input className="idp-input" autoFocus required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} id={id} /></label>
    <label className="idp-field idp-field-wide"><span>Note</span><textarea className="idp-input" rows={3} maxLength={4000} value={note} onChange={e => setNote(e.target.value)} /></label>
    <label className="idp-field"><span>Link</span><input className="idp-input" type="text" inputMode="url" value={link} onChange={e => setLink(e.target.value)} /></label>
    <label className="idp-field"><span>For</span><ProjectSelect projects={ctx.projects} value={project} onChange={setProject} /></label>
    <div className="idp-acts idp-field-wide">
      <button type="submit" className="hub-btn sm primary" disabled={!title.trim()}>Save</button>
      <button type="button" className="hub-btn sm" onClick={onDone}>Cancel</button>
    </div>
  </form>
}
