'use client'
import { useState } from 'react'
import type { DoneCheck } from '@/lib/hub-types'
import type { HubCommand } from '@/lib/vscode-bridge'
import { checkLine, plainCheck, sendBackText } from '@/lib/approve'
import { WhyLine } from './later'
import { heldId, heldText } from './look'

/** Warning triangle, for a check or request that did not pass. */
export const Warn = ({ size = 12 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" style={{ flex: 'none' }}>
    <path d="M8 2 15 14H1Z" /><path d="M8 6.5v3.5M8 12v.01" strokeLinecap="round" />
  </svg>
)

/** The done-check verdict: green Verified, or red Unverified with what is missing. wrap: long lists wrap instead of cutting off. */
export function CheckStamp({ check, wrap, simple }: { check?: DoneCheck; wrap?: boolean; simple?: boolean }) {
  const line = (simple ? plainCheck : checkLine)(check)
  if (!line) return null
  return <span className="hub-stamp" title={line} style={{ display: 'inline-flex', alignItems: wrap ? 'flex-start' : 'center', gap: 5, color: check?.verified ? 'var(--hub-green)' : 'var(--hub-red)', minWidth: 0, fontSize: 13 }}>
    {!check?.verified && <span style={{ display: 'inline-flex', height: '1.4em', alignItems: 'center' }}><Warn /></span>}
    <span style={wrap ? { overflowWrap: 'anywhere' } : { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{line}</span>
  </span>
}

/** Ready for your OK: the done-check verdict, Approve and Send back. why: with a line for the reason. */
export function ApproveBar({ sessionId, check, block, send, small, noLabel, simple, why }: { sessionId: string; check?: DoneCheck; block?: string; send: (c: HubCommand) => void; small?: boolean; noLabel?: boolean; simple?: boolean; why?: boolean }) {
  const sm = small ? ' sm' : '', [reason, setReason] = useState('')
  const sendBack = () => send({ type: 'hub-send', sessionId, text: sendBackText(check, reason) })
  return (
    <div className="hub-approve" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
      {!noLabel && <span style={{ color: 'var(--hub-yellow)' }}>Ready for your OK</span>}
      <CheckStamp check={check} />
      {block && <span id={heldId(sessionId)} role="status" style={{ color: 'var(--hub-red)', flexBasis: '100%' }}>{heldText(block, simple)}</span>}
      <span style={{ display: 'flex', gap: 6, ...(why ? { flexBasis: '100%' } : { marginLeft: 'auto' }) }}>
        <button type="button" className={`hub-btn primary${sm}`} disabled={!!block} title={block ? heldText(block, simple) : undefined} aria-describedby={block ? heldId(sessionId) : undefined} onClick={() => send({ type: 'hub-approve', sessionId })}>Approve</button>
        <button type="button" className={`hub-btn${sm}`} onClick={sendBack}>Send back</button>
      </span>
      {why && <WhyLine value={reason} onChange={setReason} onEnter={sendBack} />}
    </div>
  )
}
