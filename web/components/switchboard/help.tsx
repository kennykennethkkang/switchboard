'use client'
import { useRef, useState } from 'react'
import { useDialog } from '@/hooks/use-dialog'
import { GUIDE, guideGroups } from '@/lib/guide'
import { showGuide } from './guide'

/** How it works plus every feature, from the rail's Help and the account menu. simple: Coder-only features get a tag, not Show me. */
export function Help({ onClose, findKey, simple }: { onClose: () => void; findKey: string; simple?: boolean }) {
  const dlg = useRef<HTMLDialogElement>(null)
  useDialog(dlg)
  const [q, setQ] = useState('')
  const words = q.trim().toLowerCase()
  const groups = guideGroups(GUIDE.filter(s => !words || `${s.title} ${s.text}`.toLowerCase().includes(words)))
  // Close first so the dialog hands focus back before the guide takes it.
  const guide = (id?: string) => { onClose(); setTimeout(() => showGuide(id)) }
  return (
    <dialog ref={dlg} className="hub help gd-help" aria-labelledby="help-t" onClose={() => { if (!dlg.current?.open) onClose() }} onClick={e => { if (e.target === dlg.current) dlg.current?.close() }}>
      <h2 id="help-t">How Switchboard works</h2>
      <p className="help-lead">Give Claude a job, then come back when it needs you. {findKey} finds any chat or command.</p>
      <ol>
        <li><b>Start a chat.</b> Press New chat and say what you want done.</li>
        <li><b>It works on its own.</b> Now shows what is running.</li>
        <li><b>It asks when it needs you.</b> Questions and finished work wait under Needs you.</li>
        <li><b>You approve.</b> Look over the change, then Approve. Nothing is committed until you press Commit.</li>
      </ol>
      <div className="gd-h-bar">
        <h3>Every feature</h3>
        <button type="button" className="hub-btn primary sm" onClick={() => guide()}>Open the guide</button>
      </div>
      <input type="search" className="gd-h-q" placeholder="Filter features" aria-label="Filter features" value={q} onChange={e => setQ(e.target.value)} />
      <div className="gd-h-list">
        {groups.map(([label, items]) => (
          <section key={label} aria-label={label}>
            <h4>{label}</h4>
            <ul>{items.map(s => (
              <li key={s.id} className="gd-h-row">
                <span><b>{s.title}</b>{s.text}</span>
                {s.coder && simple
                  ? <span className="gd-tag">Coder view</span>
                  : <button type="button" className="hub-btn sm" aria-label={`Show me: ${s.title}`} onClick={() => guide(s.id)}>Show me</button>}
              </li>
            ))}</ul>
          </section>
        ))}
        {!groups.length && <p className="help-lead">Nothing matches.</p>}
      </div>
      <div className="help-acts"><button type="button" className="hub-btn" autoFocus onClick={() => dlg.current?.close()}>Close</button></div>
    </dialog>
  )
}
