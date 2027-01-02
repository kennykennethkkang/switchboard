'use client'
// Home: a queue, one thing that needs you at a time.
import { useEffect, useRef, useState, type ComponentProps, type FocusEvent, type ReactNode, type SyntheticEvent } from 'react'
import { answerState, FREE, guardFor, guardKey, heldClick, keyAction, LATE, markFailed, orderQueue, pickKey, questionKey, sentKey, type Answer, type Guard, type Kind, type QueueItem, type Sent } from '@/lib/home-focus'
import { laterNotices, signedOut } from '@/lib/notices'
import { withoutLater } from '../../../extension/src/hub/later'
import type { ArchivedChat, HubState, TodoList } from '@/lib/hub-types'
import type { HubCommand } from '@/lib/vscode-bridge'
import { ago } from '@/lib/look'
import { loopRunning } from '@/lib/indefinite'
import { hotLine } from '@/lib/mac-load'
import { laneRow } from '@/lib/now'
import { chatMeta, nextRows, nextTag } from '@/lib/now-board'
import { busyLine } from '@/lib/eta'
import { chatShown } from '@/lib/chat-state'
import { chatRun } from '@/lib/stages-ui'
import { track } from '@/lib/stations'
import { holdsItem, titleOf } from '@/lib/todo-view'
import { dueOf } from '@/lib/item-words'
import { LoopRow, type Card } from './chat-cards'
import { LoopEnds } from './loop-end'
import { DidList } from './now-page'
import { ResearchOffers } from './research-offer'
import { SignedOut } from './signed-out'
import { AskBox } from './simple-home'
import type { Tidy } from './tidy-button'
import { LaterPick, LaterRows } from './later'
import { StuckStrip } from './stuck-strip'
import './layout.css'
import './simple-home.css'
import './home-focus.css'

export type HomeFocusProps = {
  coder: boolean
  /** All the Needs you strip takes. Filter its lists to one item to draw that item with StuckStrip. */
  strip: ComponentProps<typeof StuckStrip>
  hub: HubState
  send: (c: HubCommand) => void
  tidy?: Tidy
  onProject: () => void
  /** New chat is open above, so the Simple view's ask box steps aside. */
  asking?: boolean
  jarvis?: ReactNode
  filter?: ReactNode
  working: Card[]
  done: ArchivedChat[]
  /** Chats just started, marked in Working. */
  fresh?: string[]
  onOpen: (id: string) => void
  onDone: (a: ArchivedChat) => void
  tint: (cwd: string) => string | undefined
  loops: ComponentProps<typeof LoopEnds>
  setup?: ReactNode
  /** What happened while he was away. */
  away?: ReactNode
  /** First run not finished: the setup card sits above the queue. */
  guided?: boolean
  /** The last command the hub refused. */
  problem?: { text: string; at: number; for?: HubCommand } | null
  todo?: { folder: string; list?: TodoList }
  onPlan: () => void
  onLive: () => void
  onSignIn: () => void
  now?: number
}

const WORD: Record<Kind, [coder: string, simple: string]> = {
  question: ['Question', 'Question'], approve: ['Approve', 'Check and approve'], stuck: ['Stuck', 'Seems stuck'],
  fail: ['Failed', 'Tests failed'], loop: ['Loop ended', 'Steps for you'], offer: ['Research', 'Looks like research'], learn: ['Learning', 'Learned something'], signin: ['Signed out', 'Signed out'],
}
const SAID: Record<Answer, string> = { sent: 'sent', failed: 'not sent', late: 'not picked up' }
const TYPING = 'input, textarea, select, [contenteditable], [role="dialog"], dialog, [role="menu"], [role="listbox"]'

export function HomeFocus({ coder, strip, hub, send, tidy, onProject, asking, jarvis, filter, working, done, fresh, onOpen, onDone, tint, loops, setup, away, guided, problem, todo, onPlan, onLive, onSignIn, now = Date.now() }: HomeFocusProps) {
  const [sent, setSent] = useState<Record<string, Sent>>({})
  useEffect(() => setSent(all => markFailed(all, problem)), [problem])
  const { needs = [], approvals = [], learning = [], fails = [], stuck = [] } = strip
  const due = withoutLater(hub, now), offers = due.researchOffers ?? [], outs = signedOut(due)
  const items = orderQueue<QueueItem>([
    ...needs.map(n => {
      const answer = answerState(sent[sentKey(n)], now)
      return { answer, sent: answer === 'sent', key: questionKey(n), kind: 'question' as const, id: n.sessionId, sessionId: n.sessionId, at: n.at }
    }),
    ...(strip.approve ? approvals : []).map(id => ({ key: `ok:${id}`, kind: 'approve' as const, id, sessionId: id, at: hub.progress.find(p => p.sessionId === id)?.finishedAt })),
    ...stuck.map(s => ({ key: `stuck:${s.id}`, kind: 'stuck' as const, id: s.id, sessionId: s.sessionId, at: s.since })),
    ...fails.map(f => ({ key: `fail:${f.what}`, kind: 'fail' as const, id: f.what, sessionId: f.sessionId })),
    ...loops.ends.filter(e => e.you.length).map(e => ({ key: `loop:${e.id}`, kind: 'loop' as const, id: e.id, sessionId: e.sessionId, at: e.endedAt })),
    ...outs.map(n => ({ key: `out:${n.id}`, kind: 'signin' as const, id: n.id, at: n.at })),
    ...offers.map(o => ({ key: `offer:${o.sessionId}`, kind: 'offer' as const, id: o.sessionId, sessionId: o.sessionId, at: o.at })),
    ...learning.map(l => ({ key: `learn:${l.id}`, kind: 'learn' as const, id: l.id })),
  ])
  const keys = items.map(i => i.key)
  const [picked, setPicked] = useState<string>()
  const last = useRef(0)
  const key = pickKey(keys, picked, last.current)
  const at = key ? keys.indexOf(key) : 0
  const item = items[at]
  useEffect(() => { last.current = at; if (key !== picked) setPicked(key) }, [at, key, picked])
  // Where the reader moved to, and what they last answered: any other change of card swapped in by itself.
  const moved = useRef<string>(undefined)
  const acted = useRef({ key: '', at: 0 })
  const guard = useRef<Guard>(FREE)
  // near: the card slides in under the finger that picked it.
  const pick = (k: string, near = false) => { if (k !== key) moved.current = k; guard.current = near ? guardFor(true, Date.now()) : FREE; setPicked(k) }
  const go = (step: number) => pick(keys[(at + step + keys.length) % keys.length])

  const [open, setOpen] = useState(false)
  // Scrolls the list alone: the page stays where the reader is.
  useEffect(() => {
    for (const row of document.querySelectorAll('.hf-row[aria-current]')) {
      const ul = row.closest('ul')!, r = row.getBoundingClientRect(), u = ul.getBoundingClientRect()
      ul.scrollTop += Math.min(0, r.top - u.top) + Math.max(0, r.bottom - u.bottom)
    }
  }, [key, open])
  const card = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  // Focus was in the card, so it follows to the next one instead of dropping to body.
  const held = useRef(false)
  const onBlur = (e: FocusEvent) => {
    const from = e.target, box = e.currentTarget
    queueMicrotask(() => { if (from.isConnected && !box.contains(document.activeElement)) held.current = false })
  }
  const shown = useRef<string>(undefined)
  useEffect(() => {
    if (key !== shown.current) {
      const now = Date.now()
      if (key !== moved.current) guard.current = guardFor(acted.current.key === shown.current && now - acted.current.at < 5000, now)
      moved.current = undefined
      shown.current = key
    }
    if (!key) { held.current = false; setOpen(false); return }
    const on = document.activeElement
    if (held.current && !card.current?.contains(on) && !on?.closest(TYPING)) heading.current?.focus()
  }, [key, item?.sent])
  // Clicks count too: Enter and Space on a focused button, and a second tap.
  const hold = (e: SyntheticEvent, byKey: boolean) => {
    if (heldClick(guard.current, Date.now(), byKey)) { e.preventDefault(); e.stopPropagation() }
    else if (item && e.type === 'click' && (e.target as Element).closest('button')) acted.current = { key: item.key, at: Date.now() }
  }

  const answered = (sessionId: string) => {
    const n = needs.find(x => x.sessionId === sessionId)
    if (!n || item?.kind !== 'question' || item.id !== sessionId) return
    acted.current = { key: item.key, at: Date.now() }
    setSent(all => ({ ...all, [sentKey(n)]: { at: Date.now(), sessionId } }))
    setTimeout(() => setSent(all => ({ ...all })), LATE + 100)
    setPicked(keys[(at + 1) % keys.length])
  }
  const act = useRef<(e: KeyboardEvent) => void>(() => {})
  act.current = e => {
    const t = e.target as Element, g = guardKey(guard.current, e.key, Date.now(), !!t.closest('.hf-body'))
    guard.current = g.guard
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.repeat || g.held || !item || t.closest(TYPING) || document.querySelector('[aria-modal="true"], dialog[open]')) return
    const what = keyAction(e.key, keys.length)
    if (!what) return
    if ('step' in what) go(what.step)
    else if ('pick' in what) {
      const all = (s: string) => card.current!.querySelectorAll<HTMLElement>(s), answers = all('.hub-stuck-opt, .hub-approve .hub-btn')
      const b = (answers.length ? answers : all('.hub-stuck-acts .hub-btn, .le-acts .hub-btn'))[what.pick]
      if (!b) return
      b.focus()
      // Nothing to pick there: the Enter meant for it does not open the chat.
      if (document.activeElement !== b) guard.current = { ...FREE, keys: Date.now() + 1000 }
    }
    // Enter on a focused control keeps its own meaning.
    else { if (!item.sessionId || t.closest('button, a, summary')) return; strip.onJump(item.sessionId) }
    e.preventDefault()
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => act.current(e)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  const nameOf = (i: QueueItem) => i.kind === 'learn' ? learning.find(l => l.id === i.id)!.target : i.kind === 'loop' ? loops.ends.find(e => e.id === i.id)!.name : i.kind === 'signin' ? outs.find(n => n.id === i.id)!.title : strip.name(i.sessionId!)
  const tintOf = (i: QueueItem) => (i.sessionId && strip.tint?.(i.sessionId)) || 'var(--hub-mute)'
  const waited = (t?: number) => { if (!t) return ''; const w = ago(t, now); return w === 'now' ? 'just now' : w }
  const word = (k: Kind) => WORD[k][coder ? 0 : 1]

  const one = () => {
    if (!item) return null
    if (item.kind === 'offer') return <ResearchOffers hub={{ ...hub, researchOffers: offers.filter(o => o.sessionId === item.id) }} send={send} />
    if (item.kind === 'signin') return <SignedOut outs={outs.filter(n => n.id === item.id)} onSignIn={onSignIn} />
    if (item.kind === 'loop') return <LoopEnds {...loops} ends={loops.ends.filter(e => e.id === item.id)} />
    return <StuckStrip {...strip} review={[]}
      send={c => { if (c.type === 'hub-send') answered(c.sessionId); strip.send(c) }}
      onAnswer={(sessionId, askId, choice) => { answered(sessionId); strip.onAnswer(sessionId, askId, choice) }}
      needs={item.kind === 'question' ? needs.filter(n => n.sessionId === item.id) : []}
      approvals={item.kind === 'approve' ? [item.id] : []}
      learning={item.kind === 'learn' ? learning.filter(l => l.id === item.id) : []}
      fails={item.kind === 'fail' ? fails.filter(f => f.what === item.id) : []}
      stuck={item.kind === 'stuck' ? stuck.filter(s => s.id === item.id) : []} />
  }
  const refused = item && item.kind !== 'question' && problem?.for && 'sessionId' in problem.for && problem.for.sessionId === item.sessionId && now - problem.at < LATE
  const did = item?.kind === 'approve' ? hub.progress.find(p => p.sessionId === item.id)?.report?.done : undefined

  const ask = coder ? jarvis : !asking && <AskBox hub={hub} send={send} onProject={onProject} tidy={tidy} />
  const rows = nextRows(todo?.list, chat => holdsItem(hub, chat))
  const runs = new Map(todo?.list?.plan?.runs.flatMap(r => r.ids.map(id => [id, r.n] as const)))
  const why = new Map(todo?.list?.plan?.held.map(h => [h.id, h.why] as const))
  const start = (id: string) => send({ type: 'hub-todo-run', path: todo!.folder, ids: [id] })

  const list = (sheet = false) => (
    <ul role="list">
      {items.map(i => (
        <li key={i.key}>
          <button type="button" className="hf-row" aria-current={i.key === key || undefined} data-kind={i.kind} onClick={() => { pick(i.key, sheet); setOpen(false) }}>
            <span className="hf-kind">{word(i.kind)}<small>{i.answer ? SAID[i.answer] : waited(i.at)}</small></span>
            <span className="hf-name"><i aria-hidden style={{ background: tintOf(i) }} />{nameOf(i)}</span>
          </button>
        </li>
      ))}
    </ul>
  )
  const quiet = loops.ends.filter(e => !e.you.length)
  const hot = coder ? undefined : hotLine(hub.macLoad, now)

  return (
    <div className="hf" data-calm={!item || undefined}>
      {filter}
      {guided && setup}
      {item && (
        <nav className="hf-queue" aria-label="Waiting for you">
          <h2>Needs you <span>{items.length}</span></h2>
          {list()}
          <p className="hf-keys"><kbd>j</kbd><kbd>k</kbd> move <kbd>1</kbd>-<kbd>9</kbd> pick, <kbd>Enter</kbd> confirm</p>
        </nav>
      )}
      <div className="hf-main">
        {item ? (
          <section ref={card} className="hf-card" aria-label="Picked item" data-kind={item.kind} onFocus={() => { held.current = true }} onBlur={onBlur}>
            <header className="hf-head">
              <h2 ref={heading} tabIndex={-1} className="hf-what"><b>{word(item.kind)}</b><i aria-hidden style={{ background: tintOf(item) }} />{nameOf(item)}{item.at ? <small>waiting {waited(item.at)}</small> : null}</h2>
              <span className="hf-step">
                <button type="button" className="hub-btn sm" aria-label="Previous item" disabled={items.length < 2} onClick={() => go(-1)}>‹</button>
                <span className="hf-count" aria-live="polite">{at + 1} of {items.length}</span>
                <button type="button" className="hub-btn sm hf-all" aria-expanded={open} aria-label={`${at + 1} of ${items.length}, show the list`} onClick={() => setOpen(o => !o)}>{at + 1} of {items.length}</button>
                <button type="button" className="hub-btn sm" aria-label="Next item" disabled={items.length < 2} onClick={() => go(1)}>›</button>
                <LaterPick id={item.sessionId ? `chat:${item.sessionId}` : item.kind === 'learn' ? `learn:${item.id}` : item.id} title={nameOf(item)} send={send} onPick={() => heading.current?.focus()} />
              </span>
            </header>
            {open && <div className="hf-sheet">{list(true)}</div>}
            <div key={item.key} className="hf-body" onClickCapture={e => hold(e, !e.detail)} onKeyDownCapture={e => { if (e.key === 'Enter') hold(e, true) }}>
              {refused && <p className="hf-fail" role="alert">That did not go through: {problem!.text.replace(/^\S+ failed: /, '')}</p>}
              {item.answer === 'failed' && <p className="hf-fail" role="alert">Your answer did not go through: {sent[sentKey(needs.find(n => n.sessionId === item.id)!)]?.fail}</p>}
              {item.answer === 'late' && <p className="hf-fail" role="alert">The chat has not picked up your answer. Answer again, or open the chat.</p>}
              {item.sent ? <p className="hf-sent" role="status">You answered this. Waiting for the chat to pick it up. <button type="button" className="hub-btn sm" onClick={() => strip.onJump(item.id)}>Open chat</button></p> : one()}
              {did && did.length > 0 && <div className="hf-did"><h3>What it did</h3><ul>{did.map((d, n) => <li key={n}>{d}</li>)}</ul></div>}
            </div>
            {/* Under the answers, so nothing shifts beneath a tap. */}
            {items.filter(i => i.key !== item.key && (i.answer === 'failed' || i.answer === 'late')).map(i => (
              <p key={i.key} className="hf-fail hf-other" role="alert">Your answer to {nameOf(i)} {i.answer === 'late' ? 'was not picked up' : 'did not go through'}. <button type="button" className="hub-btn sm" onClick={() => pick(i.key, true)}>Show</button></p>
            ))}
          </section>
        ) : (
          <div className="hf-calm">
            <h2>Nothing needs you</h2>
            <p>Questions and finished work show up here.</p>
          </div>
        )}
        {hot && <p className="hf-hot"><span>{hot}</span> <button type="button" className="hub-btn sm" onClick={onLive}>See what runs</button></p>}
        <div className="hf-ask">{ask}</div>
        {away}
        <LaterRows rows={laterNotices(hub, now)} send={send} now={now} />
        {quiet.length > 0 && <LoopEnds {...loops} ends={quiet} />}
        {!guided && setup}
      </div>
      <aside className="hf-side" aria-label="Chats and to-dos">
        <section className="now-lane" aria-labelledby="hf-working">
          <h2 id="hf-working" className="now-lane-head"><span className="now-badge" data-tone="blue"><i aria-hidden />Working</span><span className="now-count">{working.length}</span></h2>
          {working.length ? <ul className="now-rows">{working.map(c => {
            const r = laneRow(c)
            const step = coder ? busyLine(c.progress) ?? r.step : undefined
            const meta = coder ? chatMeta(c.chat, c.progress, hub.live, now) : {}
            const t = coder ? track(c.progress, chatRun(hub, r.id)?.run) : undefined
            const bad = chatShown(c.progress, hub.stuck, r.id) === 'stuck' ? 'Stuck' : t?.gate && t.fresh && !t.gate.ok ? 'Gate failed' : undefined
            return (
              <li key={r.id}>
                <button type="button" className="now-row" data-fresh={fresh?.includes(r.id) || undefined} onClick={() => onOpen(r.id)} title={`Open ${r.name}`}>
                  <strong>{r.name}</strong>
                  <span className="now-meta"><i aria-hidden style={{ background: tint(c.chat.cwd) ?? 'var(--hub-mute)' }} />{r.total ? `${r.done} of ${r.total} steps` : r.project}
                    {r.total > 0 && <span className="now-bar" aria-hidden><b style={{ transform: `scaleX(${r.done / r.total})` }} /></span>}</span>
                  {step && <code className="now-step" title={step}>{step}</code>}
                  {(meta.cost || meta.time) && <span className="now-meta">{[meta.cost, meta.time].filter(Boolean).join(' · ')}</span>}
                  {bad && <span className="hf-bad">{bad}</span>}
                </button>
                <LoopRow run={loopRunning(c.chat, hub.tools?.chats?.[r.id], now)} chat={r.name} onOff={() => send({ type: 'hub-loop', sessionId: r.id, loop: { mode: 'turn' } })} />
              </li>) })}</ul> : <p className="now-empty">No chat is working.</p>}
        </section>
        <section className="now-lane" aria-labelledby="hf-next">
          <h2 id="hf-next" className="now-lane-head"><span className="now-badge"><i aria-hidden />Up next</span></h2>
          {rows.length ? <ul className="now-rows">{rows.slice(0, 4).map(r => {
            const { tag, kind } = nextTag(r, runs.get(r.t.id), why.get(r.t.id))
            return (
              <li key={r.t.id} className="hf-next">
                <button type="button" className="now-row" onClick={onPlan} title={`Open Plan: ${titleOf(r.t)}`}>
                  <strong>{titleOf(r.t)}</strong>
                  {r.t.card?.about && <span className="hf-about">{r.t.card.about}</span>}
                  <span className="now-meta">{[tag, dueOf(r.t, now)?.text].filter(Boolean).join(' · ')}</span>
                </button>
                {!r.you && todo && <button type="button" className="hub-btn sm" aria-label={`${kind === 'stopped' ? 'Start again' : 'Start'}: ${titleOf(r.t)}`} onClick={() => start(r.t.id)}>Start</button>}
              </li>) })}</ul> : <p className="now-empty">Nothing queued.</p>}
          {rows.length > 4 && <button type="button" className="hub-link hf-more" onClick={onPlan}>All {rows.length} in Plan</button>}
        </section>
        <section className="now-lane" aria-labelledby="hf-done">
          <h2 id="hf-done" className="now-lane-head"><span className="now-badge" data-tone="green"><i aria-hidden />Done today</span><span className="now-count">{done.length}</span></h2>
          {done.length ? <ul className="now-rows">{done.map(a => (
            <li key={a.sessionId}>
              <button type="button" className="now-row" onClick={() => onDone(a)} title={`Show ${a.name} in Chats`}>
                <strong>{a.name}</strong>
                <span className="now-meta"><i aria-hidden style={{ background: tint(a.cwd) ?? 'var(--hub-mute)' }} />approved {waited(a.approvedAt)}</span>
              </button>
              <DidList a={a} />
            </li>))}</ul> : <p className="now-empty">Nothing approved yet today.</p>}
        </section>
      </aside>
    </div>
  )
}
