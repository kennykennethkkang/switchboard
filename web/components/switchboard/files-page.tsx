'use client'
// Files, the version with a folder rail.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKey, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import type { HubState } from '@/lib/hub-types'
import { vscodeBridge, type HubCommand } from '@/lib/vscode-bridge'
import { demoCode } from '@/lib/hub-demo'
import { copyText } from '@/lib/copy'
import { langOf, loadFile, loadFiles, noteForLines, quickOpen, searchCode, treeOf, type CodeList, type CodeOpts, type CodeSearch, type CodeText } from '@/lib/code-view'
import { tokens, type SyntaxState } from '@/lib/syntax'
import { isTypingTarget } from '@/lib/shortcuts'
import { changeMarks, changeStarts, chatsFor, codeRoots, diffRows, fileLines, foldersOf, groupHits, hitRange, inView, keptTabs, lineNow, parseFind, rowOffsets, sizeText, treeRows } from '@/lib/files-page'
import { Seg } from './page-kit'
import { tellRefusal } from './refused-note'
import { saysItself } from '@/lib/said'
import './files-page.css'

/** demo: read the sample project through demoCode. onPhone: no editor to open files in. onChat: opens a chat. here: the project to start with. */
export type FilesProps = { hub: HubState; send: (c: HubCommand) => void; /** The last command the hub refused. */ problem?: { for?: HubCommand } | null; demo?: boolean; onPhone?: boolean; onChat: (id: string) => void; here?: string }

/** One pane at a time, as in files-page.css. */
const ONE_PANE = '(max-width: 760px), (max-height: 520px)'
const STORE = 'fs-root', WRAP = 'fs-wrap', TABS = 'fs-tabs'
// 24px: the smallest target a line number may be.
const ROW_H = 24
// How often an open project is read again while a chat works in it.
const FRESH_MS = 5000
const stored = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const store = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* private window */ } }
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
/** Brings a box into view as it opens; notes above the page can push it under the bars. */
const inSight = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' })
const covered = () => !!document.querySelector('[aria-modal="true"], dialog[open]')
const MARK: Record<string, string> = { modified: 'Edited', added: 'New', untracked: 'New', deleted: 'Deleted', renamed: 'Renamed', conflict: 'Conflict' }

const Lock = () => <svg className="fs-lock" viewBox="0 0 16 16" width="12" height="12" aria-label="secret" role="img"><path fill="currentColor" d="M5 7V5a3 3 0 0 1 6 0v2h.5A1.5 1.5 0 0 1 13 8.5v4a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 12.5v-4A1.5 1.5 0 0 1 4.5 7H5Zm1.5 0h3V5a1.5 1.5 0 0 0-3 0v2Z" /></svg>

/** Arrows and j, k move between the rows of a list. */
function rowKeys(e: ReactKey<HTMLElement>) {
  if (e.altKey || e.ctrlKey || e.metaKey || isTypingTarget(e.target)) return
  const step = e.key === 'ArrowDown' || e.key === 'j' ? 1 : e.key === 'ArrowUp' || e.key === 'k' ? -1 : 0
  if (!step) return
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-row]')]
  const at = rows.indexOf(document.activeElement as HTMLElement)
  e.preventDefault()
  rows[Math.min(rows.length - 1, Math.max(0, at + step))]?.focus()
}

function marked(text: string, ranges: [number, number][], offset = 0): ReactNode[] {
  const out: ReactNode[] = []
  let at = 0
  for (const [a, b] of ranges) {
    const from = Math.max(0, a - offset), to = Math.min(text.length, b - offset)
    if (to <= from) continue
    out.push(text.slice(at, from), <mark key={from}>{text.slice(from, to)}</mark>)
    at = to
  }
  out.push(text.slice(at))
  return out
}

type Jump = { path: string; line?: number; at: number }
type Sel = { from: number; to: number; anchor: number }

export function FilesPage({ hub, send, problem, demo, onPhone, onChat, here }: FilesProps) {
  const roots = useMemo(() => codeRoots(hub.projects, hub.ship), [hub.projects, hub.ship])
  const [picked, setPicked] = useState<string>()
  const [list, setList] = useState<CodeList | string | null>()
  const [tab, setTab] = useState<'files' | 'search'>('files')
  const [find, setFind] = useState('')
  const [findAt, setFindAt] = useState(0)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [tabs, setTabs] = useState<string[]>([])
  const [jump, setJump] = useState<Jump>()
  const [q, setQ] = useState('')
  const [opts, setOpts] = useState<CodeOpts>({})
  const [found, setFound] = useState<CodeSearch | string | null>()
  const [busy, setBusy] = useState(false)
  const [again, setAgain] = useState(0)
  const [fresh, setFresh] = useState(0)
  // When the last read of the list ended; 0 while one runs.
  const [readAt, setReadAt] = useState(0)
  const findBox = useRef<HTMLInputElement>(null), searchBox = useRef<HTMLInputElement>(null), page = useRef<HTMLDivElement>(null)
  const hubRef = useRef(hub)
  hubRef.current = hub

  // A link first, then the last pick on this device, then where the page was opened from.
  useEffect(() => {
    if (picked !== undefined || !roots.length) return
    const link = new URLSearchParams(location.search)
    const linked = roots.find(r => r.key === link.get('fs'))
    const last = stored(STORE)
    const start = linked ?? roots.find(r => r.path === last) ?? roots.find(r => r.path === here)
      ?? roots.find(r => demo && r.key === 'switchboard') ?? roots[0]
    setPicked(start.path)
    if (linked) store(STORE, linked.path)
    const path = link.get('path'), kept = keptTabs(stored(TABS), start.path)
    if (kept) { setTabs(kept.tabs); if (kept.path) show(kept.path) }
    if (linked && path) show(path, Number(link.get('line')) || undefined)
  }, [roots, picked, here, demo])
  // Used once: coming back to Files later opens what was read last, not the link.
  useEffect(() => {
    const u = new URL(location.href)
    if (picked === undefined || !u.searchParams.has('fs')) return
    for (const k of ['fs', 'path', 'line']) u.searchParams.delete(k)
    history.replaceState(history.state, '', u)
  }, [picked])

  // Leaving the page drops its state; the open files wait here.
  useEffect(() => { if (picked) store(TABS, JSON.stringify({ root: picked, tabs, path: jump?.path })) }, [picked, tabs, jump?.path])

  const root = roots.find(r => r.path === picked) ?? roots.find(r => r.path === here)
  const rootPath = picked ?? ''

  const seen = (id: string) => hub.progress.find(p => p.sessionId === id)?.at ?? 0
  const chats = chatsFor(hub.chats, roots, rootPath, seen)
  // Also changes when a chat closes, so its last edit is read.
  const moved = chats.map(c => `${c.sessionId}:${seen(c.sessionId)}`).join()
  const readFor = useRef(''), wasFresh = useRef(0)
  useEffect(() => {
    if (!readAt || moved === readFor.current) return
    const t = setTimeout(() => setFresh(n => n + 1), Math.max(0, readAt + FRESH_MS - Date.now()))
    return () => clearTimeout(t)
  }, [moved, readAt])

  useEffect(() => {
    if (!rootPath) return
    let on = true
    const got = demo ? Promise.resolve(demoCode(hubRef.current, rootPath, 'files')).then(a => a.problem ?? a.files ?? null) : loadFiles(rootPath)
    // A read nobody asked for keeps the list it has when it fails.
    const quiet = fresh !== wasFresh.current
    wasFresh.current = fresh
    readFor.current = moved
    setReadAt(0)
    void got.then(v => {
      if (!on) return
      setReadAt(Date.now())
      setList(old => (quiet && old && typeof old === 'object' && (!v || typeof v === 'string') ? old : v))
    })
    return () => { on = false }
  }, [rootPath, demo, again, fresh])

  const pickRoot = (path: string) => {
    setPicked(path); store(STORE, path)
    setList(undefined); setTabs([]); setJump(undefined); setOpen(new Set()); setFind(''); setFound(undefined)
  }

  function show(path: string, line?: number) {
    setTabs(t => (t.includes(path) ? t : [...t, path].slice(-5)))
    setJump(j => ({ path, line, at: (j?.at ?? 0) + 1 }))
    setOpen(o => new Set([...o, ...foldersOf(path)]))
  }
  const close = (path: string) => {
    const rest = tabs.filter(t => t !== path)
    setTabs(rest)
    if (jump?.path === path) setJump(rest.length ? { path: rest[rest.length - 1], at: jump.at + 1 } : undefined)
  }

  useEffect(() => {
    if (!rootPath || !q) { setFound(undefined); setBusy(false); return }
    let on = true
    setBusy(true)
    const t = setTimeout(() => {
      const got = demo ? Promise.resolve(demoCode(hubRef.current, rootPath, 'search', { q, ...opts })).then(a => a.problem ?? a.search ?? null) : searchCode(rootPath, q, opts)
      void got.then(v => { if (on) { setFound(v); setBusy(false) } })
    }, 250)
    return () => { on = false; clearTimeout(t) }
  }, [rootPath, q, opts, demo, again])

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target) || e.altKey || e.ctrlKey || e.metaKey || covered()) return
      const to = e.key === '/' ? findBox : e.key === 'F' && e.shiftKey ? searchBox : undefined
      if (to) {
        e.preventDefault()
        setTab(to === findBox ? 'files' : 'search')
        setJump(j => (matchMedia(ONE_PANE).matches ? undefined : j))
        requestAnimationFrame(() => to.current?.focus())
      } else if (e.key === 'j' || e.key === 'k') {
        // A list with focus took the key already (rowKeys); this starts one.
        const row = page.current?.querySelector<HTMLElement>('.fs-rail [aria-current]') ?? page.current?.querySelector<HTMLElement>('.fs-rail [data-row]')
        if (row) { e.preventDefault(); row.focus() }
      } else if (e.key === 'Escape' && jump) {
        e.preventDefault()
        if (matchMedia(ONE_PANE).matches) setJump(undefined)
        page.current?.querySelector<HTMLElement>('.fs-rail [data-row]')?.focus()
      }
    }
    document.addEventListener('keydown', down)
    return () => document.removeEventListener('keydown', down)
  }, [jump])

  const files = typeof list === 'object' && list ? list : undefined
  const changes = useMemo(() => new Map(files?.changes.map(c => [c.path, c.status]) ?? []), [files])
  const tree = useMemo(() => treeOf(files?.files ?? []), [files])
  const secrets = useMemo(() => new Set(files?.files.filter(f => f.secret).map(f => f.path)), [files])
  const rows = useMemo(() => treeRows(tree, open), [tree, open])
  const asked = parseFind(find)
  const openPath = jump?.path
  const matches = useMemo(() => {
    if (!find || !files) return []
    if (asked.name) return quickOpen(files.files, asked.name)
    return openPath ? [{ path: openPath, score: 0, ranges: [] as [number, number][] }] : []
  }, [files, find, openPath])

  const findKey = (e: ReactKey<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = Math.min(matches.length - 1, Math.max(0, findAt + (e.key === 'ArrowDown' ? 1 : -1)))
      setFindAt(next)
      document.getElementById(`fs-match-${next}`)?.scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter' && matches[findAt]) { e.preventDefault(); show(matches[findAt].path, asked.line); e.currentTarget.blur() }
    else if (e.key === 'Escape') { e.preventDefault(); if (find) setFind(''); else e.currentTarget.blur() }
  }

  const fileRow = (path: string, key: string, label: ReactNode, depth = 0) => (
    <button key={key} type="button" data-row className="fs-row" style={{ paddingLeft: 10 + depth * 12 }} aria-current={jump?.path === path || undefined} title={path} onClick={() => show(path)}>
      {label}{secrets.has(path) && <Lock />}
      {changes.has(path) && <i className="fs-mark" data-status={changes.get(path)} title={changes.get(path)}>{MARK[changes.get(path)!] ?? 'Edited'}</i>}
    </button>
  )

  if (!roots.length) return <p className="fs-empty">No project yet. Open a folder in Switchboard and it shows here.</p>

  const groups = typeof found === 'object' && found ? groupHits(found.hits) : []
  return (
    <div className="fs-page" data-pane={jump ? 'reader' : 'list'} ref={page}>
      <div className="fs-rail">
        <div className="fs-project">
          <select aria-label="Project or separate copy" value={rootPath} onChange={e => pickRoot(e.target.value)}>
            {roots.map(r => <option key={r.path} value={r.path}>{r.group ? `\u00a0\u00a0${r.group} / ${r.name}` : r.name}</option>)}
          </select>
          <button type="button" className="hub-btn sm" aria-label="Read the files again" title="Read again" onClick={() => setAgain(a => a + 1)}>↻</button>
        </div>
        {(files?.branch ?? root?.branch) && <p className="fs-branch" title="Branch">⎇ {files?.branch ?? root?.branch}</p>}
        <Seg label="Find by name or search text" value={tab} onChange={v => {
          // Focus inside the tap, or a phone keeps its keyboard shut.
          flushSync(() => setTab(v))
          if (v === 'search') searchBox.current?.focus()
        }} options={[['files', 'Files'], ['search', 'Search']]} />

        {tab === 'files' ? <>
          <label className="fs-box">
            <input ref={findBox} className="hub-search" type="search" placeholder="Find a file" aria-label="Find a file by name" aria-keyshortcuts="/" autoComplete="off" spellCheck={false}
              role="combobox" aria-expanded={!!find} aria-controls="fs-matches" aria-activedescendant={find && matches[findAt] ? `fs-match-${findAt}` : undefined}
              value={find} onChange={e => { setFind(e.target.value); setFindAt(0) }} onKeyDown={findKey} />
            <kbd aria-hidden>/</kbd>
          </label>
          <div className="fs-scroll" onKeyDown={rowKeys}>
            {list === undefined ? <p className="fs-empty" role="status">Reading files…</p>
              : list === null ? <p className="fs-empty" role="alert">This version of Switchboard cannot read files yet.</p>
              : typeof list === 'string' ? <p className="fs-empty" role="alert">{list}</p>
              : !list.files.length ? <p className="fs-empty">This project has no files.</p>
              : find ? <div id="fs-matches" role="listbox" aria-label="Matching files">
                {!matches.length && <p className="fs-empty">{asked.name ? 'No file name matches.' : 'Open a file first, then :24 goes to that line.'}</p>}
                {asked.line !== undefined && matches.length > 0 && <p className="fs-empty">Enter opens line {asked.line}.</p>}
                {matches.map((m, i) => {
                  const cut = m.path.lastIndexOf('/') + 1
                  return <button key={m.path} id={`fs-match-${i}`} type="button" role="option" aria-selected={i === findAt} tabIndex={-1} className="fs-match" onClick={() => show(m.path, asked.line)}>
                    <b>{marked(m.path.slice(cut), m.ranges, cut)}{secrets.has(m.path) && <Lock />}</b>
                    <span>{marked(m.path.slice(0, Math.max(0, cut - 1)), m.ranges)}</span>
                  </button>
                })}
              </div>
              : <>
                {list.noStatus ? <p className="fs-warn">Changes were not read: {list.noStatus}.</p>
                  : !!list.changes.length && <section aria-label="Changed files">
                    <h2>Changed <span>{list.changes.length}</span></h2>
                    {list.changes.map(c => fileRow(c.path, `c:${c.path}`, <span className="fs-name">{nameOf(c.path)} <small>{c.path.slice(0, Math.max(0, c.path.lastIndexOf('/')))}</small></span>))}
                  </section>}
                <section aria-label="All files">
                  <h2>Files <span>{list.files.length}</span></h2>
                  {rows.map(({ node, depth }) => node.children
                    ? <button key={node.path} type="button" data-row className="fs-row fs-dir" style={{ paddingLeft: 10 + depth * 12 }} aria-expanded={open.has(node.path)}
                      onClick={() => setOpen(o => { const n = new Set(o); if (!n.delete(node.path)) n.add(node.path); return n })}
                      onKeyDown={e => { if ((e.key === 'ArrowRight' && !open.has(node.path)) || (e.key === 'ArrowLeft' && open.has(node.path))) { e.preventDefault(); e.currentTarget.click() } }}>
                      <span className="fs-twist" aria-hidden>▸</span><span className="fs-name">{node.name}</span>
                    </button>
                    : fileRow(node.path, node.path, <span className="fs-name">{node.name}</span>, depth + 1))}
                </section>
              </>}
            {files?.cut && <p className="fs-warn">The list was cut: this project has more files than are shown.</p>}
          </div>
        </> : <>
          <label className="fs-box">
            <input ref={searchBox} className="hub-search" type="search" placeholder="Search in all files" aria-label="Search text in all files" aria-keyshortcuts="Shift+F" autoComplete="off" spellCheck={false}
              value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => {
                if (e.key === 'Escape') { e.preventDefault(); if (q) setQ(''); else e.currentTarget.blur() }
                if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); page.current?.querySelector<HTMLElement>('.fs-hits [data-row]')?.focus() }
              }} />
            <kbd aria-hidden>⇧F</kbd>
          </label>
          <div className="fs-opts" role="group" aria-label="Search options">
            {([['caseSensitive', 'Aa', 'Match case'], ['word', 'W', 'Whole word'], ['regex', '.*', 'Regular expression']] as const).map(([k, sign, label]) =>
              <button key={k} type="button" aria-pressed={!!opts[k]} aria-label={label} title={label} onClick={() => setOpts(o => ({ ...o, [k]: !o[k] }))}>{sign}</button>)}
            <span role="status">{busy ? 'Searching…' : typeof found === 'object' && found && !found.problem ? `${found.hits.length} in ${groups.length} ${groups.length === 1 ? 'file' : 'files'}` : ''}</span>
          </div>
          <div className="fs-scroll fs-hits" onKeyDown={rowKeys}>
            {!q ? <p className="fs-empty">Type to search every file of this project.</p>
              : typeof found === 'string' ? <p className="fs-empty" role="alert">{found}</p>
              : found?.problem ? <p className="fs-empty" role="alert">{found.problem}</p>
              : found === null && !busy ? <p className="fs-empty" role="alert">This version of Switchboard cannot search files yet.</p>
              : found && !found.hits.length && !busy ? <p className="fs-empty">No match.</p>
              : groups.map(([path, hits]) => <section key={path} aria-label={path}>
                <h3 title={path}>{nameOf(path)} <small>{path.slice(0, Math.max(0, path.lastIndexOf('/')))}</small> <span>{hits.length}</span></h3>
                {hits.map(h => {
                  const r = hitRange(h, q, opts)
                  // Keep the match in sight in a narrow rail.
                  const skip = r && r[0] > 24 ? r[0] - 16 : h.text.length - h.text.trimStart().length
                  return <button key={`${h.line}:${h.col}`} type="button" data-row className="fs-row fs-hit" onClick={() => show(path, h.line)}>
                    <i>{h.line}</i><code>{skip > h.text.length - h.text.trimStart().length && '…'}{marked(h.text.slice(skip), r ? [r] : [], skip)}</code>
                  </button>
                })}
              </section>)}
            {typeof found === 'object' && found?.cut && <p className="fs-warn">The results were cut: narrow the search to see the rest.</p>}
          </div>
        </>}
      </div>

      <section className="fs-reader" aria-label="File">
        {tabs.length > 0 && <div className="fs-tabs">
          {tabs.map(t => <span key={t} data-on={jump?.path === t || undefined}>
            <button type="button" aria-current={jump?.path === t || undefined} title={t} onClick={() => show(t)}>{nameOf(t)}{changes.has(t) && <i className="fs-dot" aria-label="changed" />}</button>
            <button type="button" aria-label={`Close ${nameOf(t)}`} onClick={() => close(t)}>×</button>
          </span>)}
        </div>}
        {jump && root ? <Reader key={`${rootPath}:${jump.path}`} rootPath={rootPath} rootKey={root.key} jump={jump} secret={secrets.has(jump.path)} status={changes.get(jump.path)}
          again={again + fresh} hub={hub} send={send} demo={demo} onPhone={onPhone} onChat={onChat} chats={chats}
          problem={problem} back={() => setJump(undefined)} />
          : <div className="fs-blank">
            <p>Pick a file to read it.</p>
            <dl><dt><kbd>/</kbd></dt><dd>Find a file</dd><dt><kbd>⇧F</kbd></dt><dd>Search all files</dd><dt><kbd>j</kbd> <kbd>k</kbd></dt><dd>Move in a list</dd><dt><kbd>]</kbd> <kbd>[</kbd></dt><dd>Next, previous change</dd><dt><kbd>:24</kbd></dt><dd>Go to a line, in Find</dd><dt><kbd>Esc</kbd></dt><dd>Back one level</dd></dl>
          </div>}
      </section>
    </div>
  )
}

type ReaderProps = { rootPath: string; rootKey: string; jump: Jump; secret: boolean; status?: string; again: number; hub: HubState; send: FilesProps['send']; demo?: boolean; onPhone?: boolean; onChat: (id: string) => void; chats: HubState['chats']; problem: FilesProps['problem']; back: () => void }

function Reader({ rootPath, rootKey, jump, secret, status, again, hub, send, demo, onPhone, onChat, chats, problem, back }: ReaderProps) {
  const path = jump.path
  const [file, setFile] = useState<CodeText | string | null>()
  const [wrap, setWrap] = useState(() => stored(WRAP) === '1')
  const [sel, setSel] = useState<Sel>()
  const [note, setNote] = useState('')
  const [to, setTo] = useState('')
  const [said, setSaid] = useState<{ text: string; chat?: string; cmd?: HubCommand }>()
  const [view, setView] = useState({ top: 0, height: 600, width: 600, charW: 7.3 })
  const code = useRef<HTMLDivElement>(null), probe = useRef<HTMLSpanElement>(null)
  const dragging = useRef(false), pointer = useRef(''), jumped = useRef(0), change = useRef({ i: -1, top: -1 })
  const hubRef = useRef(hub), picking = useRef(false)
  hubRef.current = hub
  // The jump the shown text was read for: a hit counts lines in the file as it is now, so its line waits for that read.
  const [landed, setLanded] = useState(0)
  // Read while lines were picked: shown once they are sent or dropped, so a note never quotes other lines.
  const [newer, setNewer] = useState<CodeText>()
  useEffect(() => { if (!sel && newer) { setFile(newer); setNewer(undefined) } }, [sel, newer])

  useEffect(() => {
    if (secret) return
    let on = true
    const got = demo ? Promise.resolve(demoCode(hubRef.current, rootPath, 'file', { path })).then(a => a.problem ?? a.file ?? null) : loadFile(rootPath, path)
    void got.then(v => {
      if (!on) return
      setLanded(jump.at)
      if (!v || typeof v === 'string') setFile(old => (old && typeof old === 'object' ? old : v))
      else if (picking.current && (!jump.line || jumped.current === jump.at)) setNewer(v)
      else { setFile(v); setNewer(undefined) }
    })
    return () => { on = false }
  }, [rootPath, path, secret, demo, again, jump])

  const text = !secret && typeof file === 'object' && file && !file.note ? file.text : undefined
  picking.current = !!sel && text !== undefined
  const lines = useMemo(() => (text === undefined ? [] : fileLines(text)), [text])
  const diff = status === 'untracked' ? lines.map(l => `+${l}`).join('\n') : typeof file === 'object' ? file?.diff : undefined
  const rows = useMemo(() => diffRows(lines, diff), [lines, diff])
  const lang = langOf(path)
  // What is still open above each row, so any slice of the file colors right.
  const states = useMemo(() => {
    let s: SyntaxState = ''
    return rows.map(r => { if (r.kind === 'r') return ''; const was = s; s = tokens(r.text, lang, s).state; return was })
  }, [rows, lang])
  const added = rows.filter(r => r.kind === 'a').length, removed = rows.filter(r => r.kind === 'r').length
  const starts = useMemo(() => changeStarts(rows), [rows])
  const longest = useMemo(() => rows.reduce((n, r) => Math.max(n, r.text.length), 0), [rows])
  const gutter = Math.max(44, String(lines.length).length * view.charW + 20)
  const cols = wrap ? Math.max(20, Math.floor((view.width - gutter - 24) / view.charW)) : 0
  const at = useMemo(() => rowOffsets(rows, ROW_H, cols), [rows, cols])
  const [start, end] = inView(at, view.top, view.height)
  const shown = text !== undefined

  useLayoutEffect(() => {
    const el = code.current
    if (!el) return
    const measure = () => setView({ top: el.scrollTop, height: el.clientHeight, width: el.clientWidth, charW: (probe.current?.getBoundingClientRect().width ?? 73) / 10 })
    measure()
    const seen = new ResizeObserver(measure)
    seen.observe(el)
    void document.fonts?.ready.then(measure)
    return () => seen.disconnect()
  }, [shown])

  // A chat added or took lines above: what was being read stays in place.
  const laid = useRef({ lines, rows, at })
  useLayoutEffect(() => {
    const el = code.current, was = laid.current
    laid.current = { lines, rows, at }
    if (!el || was.rows === rows || !view.top) return
    // A removed line has no number: count back from the next one that does.
    const i = inView(was.at, view.top, 0, 0)[0], back = was.rows.slice(i).findIndex(r => r.n)
    if (back < 0) return
    const next = rows.findIndex(r => r.n === lineNow(was.lines, lines, was.rows[i + back].n!))
    const row = rows.slice(Math.max(0, next - back), next).some(r => r.n) ? next : Math.max(0, next - back)
    el.scrollTop = at[row] + view.top - was.at[i]
  }, [rows, at])

  const scrollTo = (i: number) => { const el = code.current; if (el) el.scrollTop = Math.max(0, at[i] - el.clientHeight / 3) }
  useLayoutEffect(() => {
    if (!rows.length || jumped.current === jump.at || (jump.line && landed !== jump.at)) return
    jumped.current = jump.at
    if (!jump.line) return
    const line = Math.min(jump.line, lines.length)
    const i = rows.findIndex(r => r.n === line)
    if (i < 0) return
    setSel({ from: line, to: line, anchor: line })
    scrollTo(i)
  }, [rows, jump, landed])

  // The send panel takes height from the code: keep the picked lines above it.
  useLayoutEffect(() => {
    const el = code.current
    if (!el || !sel || dragging.current) return
    const first = rows.findIndex(r => r.n === sel.from), last = rows.findIndex(r => r.n === sel.to)
    if (first < 0 || last < 0) return
    const top = at[first], bottom = at[last + 1], room = el.clientHeight
    if (bottom > el.scrollTop + room) el.scrollTop = Math.min(top, bottom - room)
    else if (top < el.scrollTop) el.scrollTop = top
  }, [sel?.from, sel?.to, view.height])

  useEffect(() => {
    const up = () => { dragging.current = false }
    window.addEventListener('pointerup', up)
    return () => window.removeEventListener('pointerup', up)
  }, [])
  // Before the page's own Escape: the picked lines go first.
  useEffect(() => {
    if (!sel) return
    const down = (e: KeyboardEvent) => { if (e.key === 'Escape' && !covered()) { e.preventDefault(); e.stopPropagation(); (document.activeElement as HTMLElement | null)?.blur(); setSel(undefined) } }
    window.addEventListener('keydown', down, true)
    return () => window.removeEventListener('keydown', down, true)
  }, [!sel])

  // Refused after all: the notice on top says so.
  useEffect(() => { if (problem?.for) setSaid(s => (s?.cmd === problem.for ? undefined : s)) }, [problem])

  const range = (anchor: number, n: number): Sel => ({ from: Math.min(anchor, n), to: Math.max(anchor, n), anchor })
  const pick = (n: number, extend: boolean) => { setSaid(undefined); setSel(s => (s && extend ? range(s.anchor, n) : s && s.from === n && s.to === n ? undefined : range(n, n))) }

  const copy = (what: string, value: string) => {
    void copyText(value).then(ok => setSaid({ text: ok ? `${what} copied` : 'Could not copy' }))
  }
  const link = () => {
    if (vscodeBridge?.isVSCode) return copy('Path and line', sel ? `${path}:${sel.from}` : path)
    const u = new URL(location.href)
    u.searchParams.set('fs', rootKey); u.searchParams.set('path', path)
    if (sel) u.searchParams.set('line', String(sel.from)); else u.searchParams.delete('line')
    u.hash = 'files'
    copy('Link', u.toString())
  }
  const picked = sel ? lines.slice(sel.from - 1, sel.to).join('\n') : ''
  const chat = chats.find(c => c.sessionId === to) ?? chats[0]
  const sendLines = () => {
    if (!chat || !sel) return
    const cmd = saysItself(tellRefusal({ type: 'hub-send', sessionId: chat.sessionId, text: noteForLines(path, sel.from, sel.to, picked, note) }))
    send(cmd)
    setSaid({ text: `Sent to ${chat.name || 'the chat'}`, chat: chat.sessionId, cmd })
    setSel(undefined); setNote('')
  }
  const editor = !onPhone && <button type="button" className="hub-btn sm" onClick={() => send(tellRefusal({ type: 'hub-open-file', root: rootPath, file: path, line: sel?.from ?? jump.line }))}>Open in editor</button>
  const atRef = useRef(at)
  atRef.current = at
  const flipWrap = () => {
    const el = code.current, top = el ? inView(at, el.scrollTop, 0, 0)[0] : 0
    store(WRAP, wrap ? '0' : '1')
    flushSync(() => setWrap(!wrap))
    if (el) el.scrollTop = atRef.current[top]
  }
  const goChange = (step: 1 | -1) => {
    const el = code.current, n = starts.length
    if (!el || !n) return
    const to = (i: number) => Math.round(Math.min(el.scrollHeight - el.clientHeight, Math.max(0, at[starts[i]] - el.clientHeight / 3)))
    let i: number
    // Still where the last jump left it: count on, since changes near an end share a position.
    if (Math.abs(el.scrollTop - change.current.top) < 2) i = (change.current.i + step + n) % n
    else {
      const ahead = starts.map((_, k) => k).filter(k => (to(k) - el.scrollTop) * step > 2)
      i = (step > 0 ? ahead[0] : ahead.at(-1)) ?? (step > 0 ? 0 : n - 1)
    }
    scrollTo(starts[i])
    change.current = { i, top: el.scrollTop }
  }
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.key !== ']' && e.key !== '[') || e.defaultPrevented || covered() || e.ctrlKey || e.metaKey || isTypingTarget(e.target)) return
      e.preventDefault()
      goChange(e.key === ']' ? 1 : -1)
    }
    document.addEventListener('keydown', down)
    return () => document.removeEventListener('keydown', down)
  })
  const marks = useMemo(() => changeMarks(rows, at, view.height), [rows, at, view.height])
  const toMark = (y: number) => {
    const near = marks.reduce((a, b) => (Math.abs(b.y + b.h / 2 - y) < Math.abs(a.y + a.h / 2 - y) ? b : a))
    scrollTo(near.row)
  }

  return <>
    <header className="fs-head">
      <button type="button" className="hub-btn sm fs-back" onClick={back}>‹ Files</button>
      <h2 title={path}><span>{path.slice(0, path.lastIndexOf('/') + 1)}</span>{nameOf(path)}</h2>
      <button type="button" className="hub-btn sm" aria-label="Copy path" onClick={() => copy('Path', path)}>Copy path</button>
      <p>
        {typeof file === 'object' && file?.size !== undefined && <span>{sizeText(file.size)}</span>}
        {shown && <span>{lines.length} {lines.length === 1 ? 'line' : 'lines'}</span>}
        {status && <span data-status={status}>{status === 'untracked' ? 'new file' : status}{shown && diff === undefined && ', lines not marked'}</span>}
        {(added > 0 || removed > 0) && <span><em className="fs-plus">+{added}</em> <em className="fs-minus">-{removed}</em></span>}
      </p>
      <span className="fs-acts">
        {starts.length > 0 && <button type="button" className="hub-btn sm" aria-keyshortcuts="] [" title="] next change, [ previous" onClick={() => goChange(1)}>Next change <kbd aria-hidden>]</kbd></button>}
        <button type="button" className="hub-btn sm" aria-pressed={wrap} onClick={flipWrap}>Wrap</button>
        <button type="button" className="hub-btn sm" onClick={link}>{sel ? 'Link to line' : 'Copy link'}</button>
        {editor}
      </span>
    </header>

    {secret ? <p className="fs-blank"><Lock /> This looks like a secret file, so it is never shown here.</p>
      : file === undefined ? <p className="fs-blank" role="status">Reading the file…</p>
      : file === null ? <p className="fs-blank" role="alert">This version of Switchboard cannot read files yet.</p>
      : typeof file === 'string' ? <p className="fs-blank" role="alert">{file}</p>
      : file.note || text === undefined ? <p className="fs-blank">{file.note ?? (status === 'deleted' ? 'This file was deleted.' : 'This file is gone.')}</p>
      : !text ? <p className="fs-blank">This file is empty.</p>
      : <div className="fs-view">
      <div className="fs-code" data-wrap={wrap || undefined} ref={code} tabIndex={0} role="region" aria-label={`Code of ${path}`} onScroll={e => { const top = e.currentTarget.scrollTop; setView(v => ({ ...v, top })) }}>
        <span ref={probe} className="fs-probe" aria-hidden>0000000000</span>
        <div style={{ paddingTop: at[start], paddingBottom: at[rows.length] - at[end], minWidth: wrap ? undefined : `calc(${gutter + 32}px + ${longest}ch)`, ['--fs-gutter' as string]: `${gutter}px` }}>
          {rows.slice(start, end).map((r, k) => {
            const i = start + k, on = r.n !== undefined && !!sel && r.n >= sel.from && r.n <= sel.to
            return <div key={i} className="fs-line" data-kind={r.kind} data-on={on || undefined} style={{ minHeight: ROW_H, lineHeight: `${ROW_H}px` }}>
              {r.n === undefined ? <span className="fs-num" aria-label="removed line">-</span>
                : <button type="button" className="fs-num" aria-pressed={on} aria-label={`Line ${r.n}`}
                  onPointerDown={e => { pointer.current = e.pointerType; if (e.pointerType === 'mouse' && e.button === 0) { e.preventDefault(); dragging.current = true; pick(r.n!, e.shiftKey) } }}
                  onPointerEnter={() => { if (dragging.current) setSel(s => (s ? range(s.anchor, r.n!) : s)) }}
                  // Keys and touch come in as clicks; a second tap stretches the range. WebKit calls a tap's click a mouse one, so go by pointerdown.
                  onClick={e => { const t = e.detail ? pointer.current : ''; if (t !== 'mouse') pick(r.n!, e.shiftKey || (t === 'touch' && !!sel && sel.from === sel.to && sel.from !== r.n)) }}>{r.n}</button>}
              <code>{tokens(r.text, lang, states[i]).tokens.map((t, j) => (t.t === 'plain' ? t.s : <span key={j} className={`fs-t-${t.t}`}>{t.s}</span>))}</code>
            </div>
          })}
        </div>
      </div>
      {/* Pointer only: ] and [ and Next change do the same from the keyboard. */}
      {marks.length > 0 && <div className="fs-marks" aria-hidden onClick={e => toMark(e.clientY - e.currentTarget.getBoundingClientRect().top)}>
        {marks.map(m => <i key={`${m.kind}${m.y}`} data-kind={m.kind} style={{ top: m.y, height: m.h }} />)}
      </div>}
      </div>}

    <p className="fs-said" role="status">{said && <>{said.text}{said.chat && <button type="button" className="hub-link" onClick={() => onChat(said.chat!)}>Open chat</button>}</>}</p>

    {sel && shown && <form ref={inSight} className="fs-send" aria-label="Send lines to a chat" onSubmit={e => { e.preventDefault(); sendLines() }}>
      <div className="fs-send-top">
        <b>{sel.from === sel.to ? `Line ${sel.from}` : `Lines ${sel.from}-${sel.to}`}</b>
        {chats.length > 0
          ? <select aria-label="Chat to send to" value={chat?.sessionId} onChange={e => setTo(e.target.value)}>{chats.map(c => <option key={c.sessionId} value={c.sessionId}>{c.name || c.sessionId.slice(0, 8)}</option>)}</select>
          : <span>No running chat in this project.</span>}
        <button type="button" className="hub-btn sm" onClick={() => copy(sel.from === sel.to ? 'Line' : 'Lines', picked)}>Copy</button>
        {editor}
        <button type="button" className="hub-btn sm" aria-label="Clear picked lines" onClick={() => setSel(undefined)}>×</button>
      </div>
      {newer && newer.text !== text && <p className="fs-old" role="status">The file changed since you picked. Your note quotes the lines as shown.</p>}
      {chats.length > 0 && <div className="fs-send-note">
        <textarea rows={2} aria-label="What to change" placeholder="What should change here?" value={note} onChange={e => setNote(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); sendLines() } }} />
        <button type="submit" className="hub-btn primary">Send to chat</button>
      </div>}
    </form>}
  </>
}
