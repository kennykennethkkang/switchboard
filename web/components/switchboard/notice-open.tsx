'use client'
// What a pressed row in the Notifications panel opens under it: the answers, Approve or the fix, without leaving the page.
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { answerState, LATE, markFailed, sentKey, type Sent } from '@/lib/home-focus'
import type { HubState } from '@/lib/hub-types'
import { when, type Notice } from '@/lib/notices'
import type { HubCommand } from '@/lib/vscode-bridge'
import { LoopEnds } from './loop-end'
import { ResearchOffers } from './research-offer'
import { StuckStrip } from './stuck-strip'
import './home-focus.css'

export type OpenProps = {
  /** All the Needs you strip takes, for every project. */
  strip: ComponentProps<typeof StuckStrip>
  loops: ComponentProps<typeof LoopEnds>
  problem: Parameters<typeof markFailed>[1]
}

/** A sign-in has its own page; every other need is settled here. */
export const opensHere = (n: Notice) => n.group === 'needs' && n.need !== 'signin'

/** The answers given here, until each chat has its own. */
export function useAnswers(strip: OpenProps['strip'], problem: OpenProps['problem']) {
  const [sent, setSent] = useState<Record<string, Sent>>({})
  useEffect(() => { setSent(all => markFailed(all, problem)) }, [problem])
  const keyOf = (n: Notice) => { const q = strip.needs?.find(x => n.need === 'question' && x.sessionId === n.chat); return q && sentKey(q) }
  return {
    of: (n: Notice) => { const k = keyOf(n), s = k ? sent[k] : undefined; return { state: k && answerState(s, Date.now()), fail: s?.fail } },
    add: (sessionId: string) => {
      const q = strip.needs?.find(x => x.sessionId === sessionId)
      if (!q) return
      setSent(all => ({ ...all, [sentKey(q)]: { at: Date.now(), sessionId } }))
      setTimeout(() => setSent(all => ({ ...all })), LATE + 100)
    },
  }
}

export function NoticeOpen({ n, hub, send, strip, loops, answer, onAnswered, onChat, now }: Omit<OpenProps, 'problem'> & {
  n: Notice; hub: HubState; send: (c: HubCommand) => void; answer: ReturnType<ReturnType<typeof useAnswers>['of']>
  onAnswered: () => void; onChat: () => void; now: number
}) {
  const mine = <T extends { sessionId: string }>(all: T[] = []) => all.filter(x => x.sessionId === n.chat)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest' }) }, [])
  const { state, fail } = answer, done = n.need === 'approve' ? hub.progress.find(x => x.sessionId === n.chat)?.report?.done : undefined
  const was = n.was?.slice(0, 5) ?? []
  return <div ref={box} className="nt-open hf-card" id={`nt-open-${n.id}`}>
    {!!done?.length && <div className="hf-did"><h3>What it did</h3><ul>{done.map((d, i) => <li key={i}>{d}</li>)}</ul></div>}
    {(state === 'failed' || state === 'late') && <p className="hf-fail" role="alert">{state === 'failed' ? `Your answer did not go through: ${fail}` : 'The chat has not picked up your answer. Answer again, or open the chat.'}</p>}
    {state === 'sent' ? <p className="hf-sent" role="status">You answered this. Waiting for the chat to pick it up. {n.chat && <button type="button" className="hub-btn sm" onClick={onChat}>Open chat</button>}</p> : <>
      <StuckStrip {...strip} review={[]} needs={mine(strip.needs)} approvals={strip.approvals?.filter(id => id === n.chat)} fails={mine(strip.fails)} stuck={mine(strip.stuck)}
        learning={strip.learning?.filter(l => n.id === `learn:${l.id}`)}
        send={c => { if (c.type === 'hub-send') onAnswered(); strip.send(c) }}
        onAnswer={(id, ask, choice) => { onAnswered(); strip.onAnswer(id, ask, choice) }} />
      {n.chat && <LoopEnds {...loops} ends={loops.ends.filter(e => e.sessionId === n.chat && e.you.length)} />}
      {n.chat && <ResearchOffers hub={{ ...hub, researchOffers: mine(hub.researchOffers) }} send={send} />}
    </>}
    {was.length > 0 && <div className="hf-did nt-was"><h3>Before that</h3><ol>{was.map((w, i) => <li key={i}><span>{w.text}</span><time>{when(w.at, now)}</time></li>)}</ol></div>}
  </div>
}
