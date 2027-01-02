'use client'
import { useEffect, useState } from 'react'
import { canReply, isYesNo, replyFor } from '@/lib/reply-ask'

/** docked: the page's message box takes the typed answer, so only Yes and No stay here. */
export function PlainReply({ question, revision, onSend, docked }: { question: string; revision?: number; onSend: (text: string) => void; docked?: boolean }) {
  const [text, setText] = useState('')
  const [sent, setSent] = useState(false)
  useEffect(() => { setText(''); setSent(false) }, [question, revision])
  const submit = (value = text) => {
    const answer = value.trim()
    if (!answer || sent) return
    onSend(answer)
    setSent(true)
  }
  if (sent || !canReply(question) || docked && !isYesNo(question)) return null
  return <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, width: '100%' }}>
    {isYesNo(question) && <div style={{ display: 'flex', gap: 8 }}>
      <button type="button" className="hub-btn sm" style={{ minWidth: 44, minHeight: 44 }} onClick={() => submit(replyFor('yes'))}>Yes</button>
      <button type="button" className="hub-btn sm" style={{ minWidth: 44, minHeight: 44 }} onClick={() => submit(replyFor('no'))}>No</button>
    </div>}
    {!docked && <div style={{ display: 'flex', gap: 8 }}>
      <input aria-label="Reply to question" placeholder="Type your answer" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); submit() } }}
        style={{ boxSizing: 'border-box', flex: '1 1 auto', minWidth: 0, minHeight: 44, font: '400 16px/1.4 var(--hub-sans)', padding: '8px 10px', borderRadius: 8, background: 'var(--hub-canvas)', color: 'var(--hub-ink)', border: '1px solid var(--hub-hair)' }} />
      <button type="button" className="hub-btn primary sm" style={{ minHeight: 44 }} disabled={!text.trim()} onClick={() => submit()}>Send</button>
    </div>}
  </div>
}
