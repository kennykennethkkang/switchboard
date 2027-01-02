'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useFlash } from '@/hooks/use-flash'
import type { Ask, ChatLink, ChatRow, Choice, DoneCheck, LearnReady, StuckItem } from '@/lib/hub-types'
import { ApprovalPlan } from './approval-plan'
import { CheckStamp } from './approve'
import { WhyLine } from './later'
import { isClosing, sendBackChoice } from '@/lib/approve'
import type { HubCommand } from '@/lib/vscode-bridge'
import { heldId, heldText } from './look'
import { PlainReply } from './plain-reply'
import { diagnosis, forHow, plainStuck, stuckReason, stuckTone, usage } from '@/lib/stuck'

/** A chat waiting on you. ask: the terminal prompt, answered here when it is one plain pick. check: the done-check stamp, sent only for the closing question. */
export type NeedRow = { sessionId: string; question?: string; ask?: Ask; /** The plan its answer approves. */ plan?: string; at?: number; check?: DoneCheck; /** Why the extension would refuse an Approve now (approveBlock). */ block?: string }
/** A red check on the shown repo: failed CI or tests. */
export type FailRow = { sessionId: string; what: string; url?: string }

/** The buttons a row answers with in place: a permission's options, or a lone single-select question's; [] sends you to the chat. */
export const oneClick = (a?: Ask): string[] => !a ? [] : a.kind !== 'question' ? a.options
  : a.questions?.length === 1 && !a.questions[0].multiSelect ? a.questions[0].options : []

/** The answers in place, then children. Send back on the closing question takes a reason along. */
function Options({ r, simple, onAnswer, children }: { r: NeedRow; simple?: boolean; onAnswer: (choice: Choice) => void; children: ReactNode }) {
  const [why, setWhy] = useState(''), closing = !!r.ask?.questions?.some(isClosing), sendBack = () => onAnswer(sendBackChoice(why))
  const held = (o: string) => o === 'Approve' && r.block
  return <>
    {oneClick(r.ask).map((o, i) => <button key={i} type="button" className="hub-btn sm hub-stuck-opt" disabled={!!held(o)} title={held(o) ? heldText(r.block!, simple) : undefined} aria-describedby={held(o) ? heldId(r.sessionId) : undefined} onClick={() => closing && i === 1 ? sendBack() : onAnswer([i])}>{o}</button>)}
    {children}
    {closing && oneClick(r.ask).length > 0 && <WhyLine value={why} onChange={setWhy} onEnter={sendBack} />}
  </>
}

/**
 * Needs you: chats asking, stuck work and red checks in one strip. Every row answers in place or jumps to its chat. bare: no heading, the Now lane has its own.
 * simple: Simple view, stuck rows in plain words without pids, commands or Stop process.
 * tint: the chat's project color, a left rule on its row. diff: the changes under a Your OK row, rendered once its Changes fold opens; onDiff says which one is open.
 */
export function StuckStrip({ stuck = [], needs = [], fails = [], approvals = [], review = [], learning = [], links = [], chats = [], approve, name, send, onJump, onCopy, onAnswer, bare, simple, tint, diff, onDiff }: {
  stuck?: StuckItem[]; needs?: NeedRow[]; fails?: FailRow[]; links?: ChatLink[]; chats?: ChatRow[]; /** Done chats waiting for approval, and their Approve bar. */ approvals?: string[]; /** Chats waiting on review, oldest first (reviewQueue): their rows go on top. */ review?: string[]; approve?: (sessionId: string) => ReactNode; /** Self-improve wins waiting on Approve. */ learning?: LearnReady[]; name: (sessionId: string) => string; send: (c: HubCommand) => void
  onJump: (sessionId: string) => void; onCopy: (text: string) => Promise<boolean>; onAnswer: (sessionId: string, askId: string, choice: Choice) => void; bare?: boolean; simple?: boolean
  tint?: (sessionId: string) => string | undefined; diff?: (sessionId: string) => ReactNode; onDiff?: (sessionId?: string) => void
}) {
  const [confirm, setConfirm] = useState<string>()
  const [peek, setPeek] = useState<string>()
  const fold = (id: string, open: boolean) => { if (open === (peek === id)) return; const next = open ? id : undefined; setPeek(next); onDiff?.(next) }
  // Hand the shell's changes back to its chat when the open fold leaves: its row went, or the strip did.
  const last = useRef({ peek, onDiff })
  last.current = { peek, onDiff }
  useEffect(() => () => { if (last.current.peek) last.current.onDiff?.() }, [])
  useEffect(() => { if (peek && !approvals.includes(peek)) { setPeek(undefined); onDiff?.() } }, [peek, approvals, onDiff])
  const rule = (id: string) => { const c = tint?.(id); return c ? { borderLeftColor: c, ['--tint' as string]: c } : undefined }
  const [copied, setCopied] = useFlash<string | undefined>(undefined, 1400)
  const n = stuck.length + needs.length + fails.length + learning.length + (approve ? approvals.length : 0)
  if (!n) return null
  const now = Date.now()
  const jump = (id: string, label = 'Open chat') => <button type="button" className="hub-btn sm" aria-label={`${label}: ${name(id)}`} onClick={() => onJump(id)}>{label}</button>
  const askRow = (r: NeedRow) => { const reply = jump(r.sessionId, oneClick(r.ask).length ? (simple ? 'Reply in chat' : 'Other answer in chat') : 'Answer in chat'); return (
    <li key={`ask-${r.sessionId}`} data-tone="red" style={rule(r.sessionId)}>
      <i aria-hidden />
      <span className="hub-stuck-text">
        <span className="hub-stuck-who">{r.ask?.sub ? 'A subagent in ' : ''}<b>{name(r.sessionId)}</b> {r.ask?.kind === 'permission' ? 'asks to run' : 'asks'}</span>
        <span className="hub-stuck-q">{r.question || r.ask?.questions?.[0]?.question || r.ask?.tool || 'Waiting for you'}{(r.ask?.questions?.length ?? 0) > 1 && <span className="hub-stuck-meta"> · and {r.ask!.questions!.length - 1} more</span>}</span>
        {r.plan && <ApprovalPlan text={r.plan} />}
        <CheckStamp check={r.check} wrap simple={simple} />
        {r.block && oneClick(r.ask).includes('Approve') && <span className={simple ? 'hub-stuck-who' : 'hub-stuck-meta'} id={heldId(r.sessionId)} role="status" style={{ color: 'var(--hub-red)' }}>{heldText(r.block, simple)}</span>}
        {r.ask?.preview && r.ask.preview !== r.question && <span className="hub-stuck-meta"><code>{r.ask.preview}</code></span>}
      </span>
      <span className="hub-stuck-acts">
        {r.ask && <Options key={r.ask.id} r={r} simple={simple} onAnswer={choice => onAnswer(r.sessionId, r.ask!.id, choice)}>{reply}</Options>}
        {!r.ask && r.question && <PlainReply question={r.question} revision={r.at} onSend={text => send({ type: 'hub-send', sessionId: r.sessionId, text })} />}
        {!r.ask && reply}
      </span>
    </li>
  ) }
  const okRow = (id: string) => (
    <li key={`ok-${id}`} data-tone="yellow" style={rule(id)}>
      <i aria-hidden />
      <span className="hub-stuck-text">
        <span className="hub-stuck-who"><b>{name(id)}</b> finished</span>
        <span className="hub-stuck-q">{simple ? 'Finished. Check it, then approve.' : 'Ready for your OK'}</span>
        {diff && <details className="hub-stuck-diff" open={peek === id} onToggle={e => fold(id, e.currentTarget.open)}>
          <summary aria-label={`Changes in ${name(id)}`}>Changes</summary>
          {peek === id && diff(id)}
        </details>}
      </span>
      <span className="hub-stuck-acts">{approve?.(id)}{jump(id, 'Open chat')}</span>
    </li>
  )
  // Review queue first, oldest wait on top; asks and Done chats outside it keep their place below.
  const queue = review.flatMap(id => { const r = needs.find(x => x.sessionId === id); return r ? [askRow(r)] : approve && approvals.includes(id) ? [okRow(id)] : [] })
  return (
    <section className="hub-stuck" aria-label="Needs you">
      {!bare && <h2>Needs you <span>{n}</span></h2>}
      <ul role="list">
        {queue}
        {needs.filter(r => !review.includes(r.sessionId)).map(askRow)}
        {approve && approvals.filter(id => !review.includes(id)).map(okRow)}
        {learning.map(l => (
          <li key={`learn-${l.id}`} data-tone="yellow">
            <i aria-hidden />
            <span className="hub-stuck-text">
              <span><b>Learning ready</b> · {l.target} · held-out {Math.round(l.before * 100)}% to {Math.round(l.after * 100)}%</span>
              <details className="hub-stuck-meta"><summary>Diff</summary><pre style={{ whiteSpace: 'pre-wrap', margin: 0, maxHeight: 320, overflow: 'auto' }}>{l.diff}</pre></details>
            </span>
            <span className="hub-stuck-acts">
              <button type="button" className="hub-btn primary sm" onClick={() => send({ type: 'hub-learn', id: l.id, ok: true })}>Approve</button>
              <button type="button" className="hub-btn sm" onClick={() => send({ type: 'hub-learn', id: l.id, ok: false })}>Discard</button>
            </span>
          </li>
        ))}
        {fails.map(f => (
          <li key={`fail-${f.what}`} data-tone="red" style={rule(f.sessionId)}>
            <i aria-hidden />
            <span className="hub-stuck-text"><span><b>{name(f.sessionId)}</b> · {f.what}</span></span>
            <span className="hub-stuck-acts">
              <button type="button" className="hub-btn sm" onClick={() => send({ type: 'hub-send', sessionId: f.sessionId, text: `${f.what}${f.url ? ` (${f.url})` : ''}. Find the cause and fix it.` })}>Send to chat</button>
              {f.url && <a className="hub-btn sm" href={f.url} target="_blank" rel="noreferrer">Open run</a>}
              {jump(f.sessionId)}
            </span>
          </li>
        ))}
        {stuck.map(i => {
          const tone = stuckTone([i], i.sessionId)
          const reason = stuckReason(i, links, fails, chats)
          const meta = [`for ${forHow(i, now)}`, usage(i), i.pid && `pid ${i.pid}`].filter(Boolean).join(' · ')
          const copy = async () => { if (await onCopy(diagnosis(i, name(i.sessionId), now))) setCopied(i.id) }
          return (
            <li key={i.id} data-tone={tone} style={rule(i.sessionId)}>
              <i aria-hidden />
              <span className="hub-stuck-text">
                <span><b>{name(i.sessionId)}</b> · {simple ? 'Seems stuck' : i.what}</span>
                {simple ? <span className="hub-stuck-who">{reason ? reason.waitingOn
                  ? <button type="button" className="hub-link" style={{ padding: 0, font: 'inherit', color: 'inherit' }} onClick={() => onJump(reason.waitingOn!)}>{reason.text}</button>
                  : reason.text : plainStuck(i, now)}</span>
                  : <span className="hub-stuck-meta">{meta}{i.command && <> · <code>{i.command}</code></>}</span>}
              </span>
              <span className="hub-stuck-acts">
                {confirm === i.id ? <>
                  <span role="alert" style={{ fontSize: 12 }}>Stop pid {i.pid} and what it started?</span>
                  <button type="button" className="hub-btn sm danger" onClick={() => { setConfirm(undefined); send({ type: 'hub-stuck-stop', sessionId: i.sessionId, id: i.id }) }}>Stop it</button>
                  <button type="button" className="hub-btn sm" onClick={() => setConfirm(undefined)}>Cancel</button>
                </> : <>
                  <button type="button" className="hub-btn sm" title={i.kind === 'agent' ? 'Tell the chat to check on this subagent' : i.pid ? 'Stop it and tell the chat to rerun it if needed' : 'Tell the chat to stop and rerun it'} onClick={() => send({ type: 'hub-stuck-fix', sessionId: i.sessionId, id: i.id })}>{simple ? 'Ask it to retry' : 'Fix'}</button>
                  {!simple && i.pid && <button type="button" className="hub-btn sm" onClick={() => setConfirm(i.id)}>Stop process</button>}
                  {!simple && <button type="button" className="hub-btn sm" aria-live="polite" onClick={() => void copy()}>{copied === i.id ? 'Copied' : 'Copy diagnosis'}</button>}
                  {jump(i.sessionId)}
                  <button type="button" className="hub-link" style={{ padding: '6px 4px', fontSize: 12 }} title="Hide it for 30 min" onClick={() => send({ type: 'hub-stuck-dismiss', sessionId: i.sessionId, id: i.id })}>Dismiss</button>
                </>}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
