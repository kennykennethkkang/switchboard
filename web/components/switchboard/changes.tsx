'use client'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { ChangedFile, Changes, RepoView } from '@/lib/hub-types'
import { caps, panel } from './look'
import { baseName } from '@/lib/path'
import { CopyCommit } from './chat-cards'
import { reviewNote } from '@/lib/diff-line'
import { matchingChangeFiles, visibleChangeFiles } from '@/lib/plan-view'
import { langOf } from '@/lib/code-view'
import { tokens, type Token } from '@/lib/syntax'
import { readStore, writeStore, removeStore } from '@/lib/store'
import { MARKS, diffHash, markKey, nextUnread, noteMessage, reviewDiff, savedMarks, savedNotes, setMark, type ReviewLine } from '@/lib/review'
import './review.css'

const Counts = ({ a, r }: { a: number; r: number }) => <span className="rv-counts"><span>+{a}</span> <span>-{r}</span></span>
const TAG = { modified: '', added: 'new', deleted: 'deleted', untracked: 'new' } as const
const SPLIT = 'hub.review.split'
const fingerprint = (f: ChangedFile) => diffHash(f.diff || JSON.stringify([f.status, f.added, f.removed, f.note, f.rev]))
const keyHelp = <span className="rv-keys"><kbd>n</kbd> next <kbd>p</kbd> previous <kbd>v</kbd> read <kbd>Esc</kbd> close</span>

function highlight(line: ReviewLine, parts: Token[]) {
  const { ranges } = line
  let pos = 0, i = 0
  return parts.map(({ t, s }, j) => {
    const start = pos
    pos += s.length
    const bits = []
    let from = start
    while (ranges && i < ranges.length && ranges[i][0] < pos) {
      const [a, b] = ranges[i]
      if (a > from) bits.push(line.text.slice(from, a))
      bits.push(<mark key={i}>{line.text.slice(Math.max(from, a), Math.min(pos, b))}</mark>)
      from = b
      if (b > pos) break
      i++
    }
    if (from < pos) bits.push(line.text.slice(from, pos))
    return t === 'plain' ? bits : <span key={j} className={`fs-t-${t}`}>{bits}</span>
  })
}

// Keep distant rows out of the first paint on large diffs.
function Batch({ rows }: { rows: React.ReactNode[] }) {
  const box = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting) { setShown(true); observer.disconnect() }
    }, { rootMargin: '600px' })
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])
  return <div ref={box} style={shown ? undefined : { height: `${rows.length}lh` }}>{shown && rows}</div>
}

function Diff({ file, split, gather, onNote }: {
  file: ChangedFile; split: boolean; gather: boolean; onNote?: (message: string) => void
}) {
  const [note, setNote] = useState<ReviewLine>()
  const [text, setText] = useState('')
  const origin = useRef<HTMLButtonElement>(null)
  const { diff, path } = file
  const { source, lines, pairs } = useMemo(() => reviewDiff(diff ?? ''), [diff])
  const canNote = !!onNote
  const panes = useMemo(() => {
    const lang = langOf(path)
    let old = '', next = ''
    const code = new Map<ReviewLine, React.ReactNode>()
    for (const l of lines) {
      if (l.old == null && l.next == null) {
        if (l.text.startsWith('@@')) old = next = ''
        continue
      }
      const parsed = tokens(l.text, lang, l.next == null ? old : next)
      if (l.old != null) old = l.next != null && old !== next ? tokens(l.text, lang, old).state : parsed.state
      if (l.next != null) next = parsed.state
      code.set(l, highlight(l, parsed.tokens))
    }
    const row = (l: ReviewLine | undefined, index: number, side?: number) => {
      if (!l) return <div className="rv-blank" key={index} />
      if (!code.has(l)) return <div key={index} className="rv-hunk">{l.text}</div>
      const sign = l.old == null ? '+' : l.next == null ? '-' : ' '
      const body = <><span className="rv-numbers" aria-hidden>
        {side !== 1 && <span>{l.old}</span>}{side !== 0 && <span>{l.next}</span>}<b>{sign}</b>
      </span><code>{code.get(l)}</code></>
      return canNote
        ? <button key={index} type="button" className="rv-line" data-sign={sign} title="Add a review note on this line"
            aria-label={`Add a review note on ${sign === '-' ? 'removed ' : ''}line ${l.next ?? l.old}: ${l.text}`}
            onClick={e => { origin.current = e.currentTarget; setNote(l); setText('') }}>{body}</button>
        : <div key={index} className="rv-line" data-sign={sign}>{body}</div>
    }
    return split ? [0, 1].map(side => pairs.map((pair, i) => row(pair[side], i, side))) : [lines.map((l, i) => row(l, i))]
  }, [lines, pairs, path, split, canNote])
  const cancel = () => { setNote(undefined); origin.current?.focus() }
  if (!diff) return <p className="rv-empty">{file.note ?? 'No text diff.'}</p>
  return <div className="rv-diff" role="region" aria-label={`Diff of ${path}`}>
    <div className="rv-panes">
      {panes.map((rows, i) => <div key={i} className="rv-pane" aria-label={split ? i ? 'New' : 'Old' : undefined}
        onScroll={split ? e => {
          const pane = e.currentTarget
          const other = pane.parentElement?.children[1 - i]
          if (other && other.scrollTop !== pane.scrollTop) other.scrollTop = pane.scrollTop
        } : undefined}>
        <div className="rv-rows">{rows.slice(0, 100)}
          {Array.from({ length: Math.ceil(rows.length / 100) - 1 }, (_, n) =>
            <Batch key={n} rows={rows.slice((n + 1) * 100, (n + 2) * 100)} />)}
        </div>
      </div>)}
    </div>
    {note && onNote && <form key={note.at} className="hub-diff-note rv-form" onSubmit={e => {
      e.preventDefault()
      const msg = reviewNote(path, source, note.at, text)
      if (msg) { onNote(msg); cancel() }
    }}>
      <label>{note.next == null ? 'Removed line' : 'Line'} {note.next ?? note.old}
        <textarea autoFocus rows={2} aria-label="Review note" placeholder="What should the chat change here?" value={text}
          onChange={e => setText(e.target.value)} onKeyDown={e => {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel() }
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit()
          }} />
      </label>
      <span>
        <button type="submit" className="hub-btn sm primary" disabled={!text.trim()}>{gather ? 'Add note' : 'Send to chat'}</button>
        <button type="button" className="hub-btn sm" onClick={cancel}>Cancel</button>
      </span>
    </form>}
  </div>
}

function FileName({ file, changed }: { file: ChangedFile; changed: boolean }) {
  const cut = file.path.lastIndexOf('/') + 1
  return <span className="rv-name" title={file.path}>
    <span><span>{file.path.slice(0, cut)}</span><strong>{file.path.slice(cut)}</strong></span>
    {TAG[file.status] && <span className="hub-chip ver">{TAG[file.status]}</span>}
    {changed && <span className="rv-changed">Changed since you read it</span>}
  </span>
}

/** Changed files in the chat folder, each with an inline diff. */
export function ChangesPanel({ changes, repo, sessionId, cwd, commit, onCopy, onOpen, onNote, recipient = sessionId, editor = 'VS Code' }: {
  repo?: RepoView | null
  editor?: string
  recipient?: string
  onNote?: (text: string) => void
  changes: Changes | null; sessionId: string; cwd: string; commit?: string; onCopy: (text: string) => Promise<boolean>; onOpen: (file: string) => void
}) {
  const root = useRef<HTMLElement>(null), dialog = useRef<HTMLDialogElement>(null), launch = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState<string>()
  const [sent, setSent] = useState<string>()
  const [filter, setFilter] = useState(''), [all, setAll] = useState(false)
  const [wide, setWide] = useState(false), [split, setSplit] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const [marks, setMarks] = useState(() => new Map<string, string>())
  const [notes, setNotes] = useState<string[]>([]), [gone, setGone] = useState<string[]>([])
  const noteKey = 'hub.review.notes.' + markKey(cwd, recipient)
  useEffect(() => {
    setSplit(readStore(SPLIT) === 'true')
    const refresh = () => setMarks(savedMarks(readStore(MARKS)))
    refresh()
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])
  useEffect(() => {
    if (!reviewing) return
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= 1200))
    observer.observe(dialog.current!)
    return () => observer.disconnect()
  }, [reviewing])
  useEffect(() => { setNotes(savedNotes(readStore(noteKey, 'session'))) }, [noteKey])
  const mine = changes?.sessionId === sessionId ? changes : null
  const copy = repo?.sessionId === sessionId && repo.worktree ? repo : undefined
  const commits = mine?.since?.commits
  const files = mine?.files ?? []
  const canCopy = !mine || (commits ? !!copy?.files.length : files.length > 0)
  const matching = matchingChangeFiles(files, filter), shown = visibleChangeFiles(files, all, filter)
  const list = reviewing ? files : matching
  const key = (f: ChangedFile) => markKey(cwd, f.path)
  const read = useMemo(() => new Set(files.filter(f => {
    const hash = marks.get(key(f))
    return hash && hash === fingerprint(f)
  })), [marks, files, cwd])
  const progress = `${read.size} of ${files.length} read`
  const done = read.size === files.length
  const selected = list.findIndex(f => f.path === open)
  const active = reviewing && selected < 0 ? files.findIndex(f => !read.has(f)) : selected
  const target = list[active] ?? files[0]
  const focus = (i: number) => requestAnimationFrame(() => {
    if (reviewing) dialog.current?.querySelector<HTMLElement>(`[data-file="${i}"]`)?.scrollIntoView({ block: 'nearest' })
    const heading = reviewing ? dialog.current?.querySelector<HTMLElement>('.rv-heading') : root.current?.querySelector<HTMLElement>(`[data-file="${i}"] .rv-file`)
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView({ block: 'nearest' })
  })
  const select = (i: number) => {
    if (!list[i]) return
    if (!reviewing && i >= shown.length) setAll(true)
    setOpen(list[i].path)
    focus(i)
  }
  const toggle = (i: number) => {
    const file = list[i], was = read.has(file)
    const stored = readStore(MARKS)
    const updated = setMark(stored ? savedMarks(stored) : marks, key(file), was ? undefined : fingerprint(file))
    setMarks(updated)
    writeStore(MARKS, JSON.stringify([...updated]))
    if (was) return
    const next = nextUnread(list.map(f => f === file || read.has(f)), i)
    if (next >= 0) select(next)
    else { setOpen(undefined); focus(i) }
  }
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Tab' && reviewing && dialog.current) {
      const controls = Array.from(dialog.current.querySelectorAll<HTMLElement>('button:enabled, input:enabled, textarea, summary'))
      const first = controls[0], last = controls.reverse().find(el => el.getClientRects().length)
      const to = e.shiftKey ? last : first
      if (to && e.target === (e.shiftKey ? first : last)) {
        e.preventDefault()
        to.focus()
      }
      return
    }
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).matches('input[type=search],textarea')) return
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-file]')
    const i = row ? Number(row.dataset.file) : active
    if (e.key === 'Escape' && !reviewing && active >= 0) { setOpen(undefined); focus(active) }
    else if (e.key === 'n') select((i + 1) % list.length)
    else if (e.key === 'p') select(i <= 0 ? list.length - 1 : i - 1)
    else if (e.key === 'v' && list[i] && !read.has(list[i]) && !e.repeat) toggle(i)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  const save = (next: string[]) => {
    setNotes(next)
    if (next.length) writeStore(noteKey, JSON.stringify(next), 'session')
    else removeStore(noteKey, 'session')
  }
  const send = (message: string) => { onNote?.(message); setSent(message) }
  const diff = (file: ChangedFile) => <Diff key={markKey(file.path, fingerprint(file))} file={file} split={reviewing && wide && split} gather={reviewing}
    onNote={onNote && (reviewing ? msg => { setSent(undefined); save([...notes, msg]) } : send)} />
  const tick = (file: ChangedFile, i: number) => <label className="rv-tick">
    <input type="checkbox" checked={read.has(file)} aria-label={`Mark ${file.path} as read`} onChange={() => toggle(i)} />
  </label>
  const fileList = <ul role="list" className="rv-list">
    {(reviewing ? files : shown).map((f, i) => {
      const on = i === active
      return <li key={f.path} data-file={i} data-read={read.has(f) || undefined} data-open={on || undefined}>
        <div className="rv-row">
          {tick(f, i)}
          <button type="button" className="hub-link hub-fold rv-file" aria-expanded={reviewing ? undefined : on} aria-current={reviewing && on || undefined}
            onClick={() => on && !reviewing ? setOpen(undefined) : select(i)}>
            {!reviewing && <b aria-hidden>›</b>}
            <FileName file={f} changed={marks.has(key(f)) && !read.has(f)} />
            <Counts a={f.added} r={f.removed} />
          </button>
        </div>
        {!reviewing && on && diff(f)}
      </li>
    })}
  </ul>
  const noteCount = `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}`
  return (
    <section ref={root} aria-label="Changes" style={panel} className="rv-panel" onKeyDown={keys}>
      <h3 style={caps}>
        <span>Changes{mine ? ` · ${files.length} ${files.length === 1 ? 'file' : 'files'}` : ''}</span>
        {files.length > 0 && <><span className="rv-progress" aria-live="polite">{progress}</span>
          <Counts a={files.reduce((n, f) => n + f.added, 0)} r={files.reduce((n, f) => n + f.removed, 0)} /></>}
      </h3>
      {!mine && <p style={{ margin: 0, color: 'var(--hub-ash)', fontSize: 13 }}>Reading the changes in {baseName(cwd)}…</p>}
      {mine?.problem && <p role="alert" style={{ margin: 0, color: 'var(--hub-red)', fontSize: 13 }}>{mine.problem}</p>}
      {mine && !mine.problem && !files.length && <p style={{ margin: 0, color: 'var(--hub-ash)', fontSize: 13 }}>
        {commits ? 'No differences in this folder since the copy was made.' : copy ? 'No changes on this separate copy.' : `No uncommitted changes in ${baseName(cwd)}.`}
      </p>}
      {files.length > 0 && <>
        <p style={{ margin: 0, color: 'var(--hub-ash)', fontSize: 12 }}>
          {commits ? `Showing ${commits} ${commits === 1 ? 'commit' : 'commits'}${copy?.files.length ? ' and uncommitted changes' : ''} on this separate copy.`
            : `Uncommitted in ${baseName(cwd)}: other chats in this folder may have made some of these.`}
        </p>
        {files.length > 20 && <input type="search" className="hub-search" aria-label="Filter changed files" placeholder="Filter files" value={filter} onChange={e => { setFilter(e.target.value); setAll(false) }} />}
        <button type="button" ref={launch} className="hub-btn primary rv-launch" onClick={() => {
          setReviewing(true)
          setOpen(files.find(f => !read.has(f))?.path)
          setSent(undefined)
          dialog.current?.showModal()
        }}>Review {files.length} {files.length === 1 ? 'file' : 'files'}</button>
        <dialog ref={dialog} role="dialog" aria-label="Review changes" className="rv-dialog" onClose={() => {
          setReviewing(false); setOpen(undefined); launch.current?.focus()
        }}>
          <header className="rv-bar">
            <button type="button" className="hub-btn" onClick={() => dialog.current?.close()}><span aria-hidden>‹ </span>Back</button>
            <strong>Review changes</strong>
            <span className="rv-progress" aria-live="polite">{progress}</span>
            {keyHelp}
            {wide && <button type="button" className="hub-switch" role="switch" aria-checked={split}
              onClick={() => { setSplit(!split); writeStore(SPLIT, String(!split)) }}><span aria-hidden />Side by side</button>}
          </header>
          {reviewing && <div className="rv-work">
            {fileList}
            <div className="rv-reader">
              {active >= 0 ? <>
                <h3 tabIndex={-1} className="rv-heading">
                  {tick(target, active)}
                  <FileName file={target} changed={marks.has(key(target)) && !read.has(target)} />
                  <Counts a={target.added} r={target.removed} />
                </h3>
                {diff(target)}
              </> : <h3 tabIndex={-1} className="rv-heading rv-finished">{done ? `All ${files.length} read` : 'Choose a file'}</h3>}
              {notes.length > 0 && <div className="rv-notes">
                <details>
                  <summary>{noteCount}</summary>
                  <ol>{notes.map((note, i) => <li key={i}>{note} <button type="button" className="hub-link"
                    aria-label={`Remove note ${i + 1}`} onClick={() => { save(notes.filter((_, j) => j !== i)); focus(active) }}>Remove</button></li>)}</ol>
                </details>
                <button type="button" className="hub-btn primary" disabled={!onNote} onClick={() => { send(noteMessage(notes)); setGone(notes); save([]); focus(active) }}>Send {noteCount} to the chat</button>
              </div>}
              {sent && <div className="rv-sent" role="status">Sent to the chat. <button type="button" className="hub-link" onClick={() => { save([...gone, ...notes]); setSent(undefined); focus(active) }}>Put the notes back</button></div>}
              <footer className="rv-nav">
                <button type="button" className="hub-btn" disabled={active === 0} onClick={() => select(active < 0 ? files.length - 1 : active - 1)}>Previous</button>
                {active >= 0 && <span>{active + 1} of {files.length}</span>}
                <button type="button" className="hub-btn" disabled={active === files.length - 1} onClick={() => select(active + 1)}>Next</button>
              </footer>
            </div>
          </div>}
        </dialog>
        {!reviewing && fileList}
        {matching.length > 20 && !all && <button type="button" className="hub-btn sm" onClick={() => setAll(true)}>Show all {matching.length}</button>}
        {all && shown.length > 20 && <button type="button" className="hub-btn sm" onClick={() => setAll(false)}>Show fewer</button>}
      </>}
      {sent && !reviewing && <p role="status" style={{ margin: 0, color: 'var(--hub-ash)', fontSize: 12 }}>Sent to the chat: {sent}</p>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {commit && canCopy && <CopyCommit small text={commit} onCopy={onCopy} />}
        {target && <button type="button" className="hub-btn sm" onClick={() => onOpen(target.path)}
          title={`Opens ${target.path} against ${commits ? 'the start of this copy' : 'the last commit'}`}>Open in {editor} diff</button>}
      </div>
    </section>
  )
}
