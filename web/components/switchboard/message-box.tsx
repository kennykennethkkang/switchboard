'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { ChatRow, DroppedPrompt } from '@/lib/hub-types'
import type { HubCommand } from '@/lib/vscode-bridge'
import { boxNote, dropOf, newestDrop, effortCommand, EFFORTS, OPTS_KEY, readOpts, sendFailure, sendKeywords, withKeywords, writeOpts, type ChatOpts, type Effort, type Keywords } from '@/lib/message-box'
import { MAX_MESSAGE as MAX, withAttached, type Upload } from '@/lib/attach'
import { WAITS } from '@/lib/dock'
import { saysItself } from '@/lib/said'
import { readStore, writeStore } from '@/lib/store'
import { AttachButton, AttachChips, dropStyle, useAttach, type Attached } from './attach'
import { chip } from './tool-chips'
import { useDraft } from '@/hooks/use-draft'
import { useDismiss } from './use-popover'
import { useTidy, type Tidy } from './tidy-button'
import { loopText, namedPick } from '@/lib/loop'
import { MODES } from './chat-loop'
import { chatAi } from '@/lib/main-ai'
import { isLocal } from '@/lib/nemotron'
import './dock.css'

const OFF: Keywords = { ultrathink: false, ultracode: false }
// Both only append the word to this one send; withKeywords in lib/message-box.
const KW = {
  ultrathink: { label: 'Ultrathink', hint: 'Adds ultrathink to this message, so Claude thinks longer before answering' },
  ultracode: { label: 'Ultracode', hint: 'Claude uses a team of agents for this message' },
} as const

/** The chat's own effort and sticky Ultracode, on the message row. */
function ChatPicks({ opts, onEffort, onUltracode }: { opts: ChatOpts; onEffort: (e: Effort) => void; onUltracode: (on: boolean) => void }) {
  return (
    <span className="cp-picks">
      <label className="cp-effort">
        <span>Effort</span>
        <select className="hub-select" aria-describedby="cp-effort-hint" value={opts.effort ?? 'default'} onChange={e => onEffort(e.target.value as Effort)} style={opts.effort ? undefined : { color: 'var(--hub-mute)' }}>
          <option value="default">Default</option>
          {EFFORTS.map(e => <option key={e} value={e}>{e}</option>)}
        </select>
      </label>
      <span id="cp-effort-hint" className="sr-only">Sends /effort to this chat now. New chats start from the effort in Settings.</span>
      <button type="button" role="switch" className="hub-switch" aria-checked={!!opts.ultracode} aria-describedby="cp-uc-hint" onClick={() => onUltracode(!opts.ultracode)}>
        <span aria-hidden />Ultracode
      </button>
      <span id="cp-uc-hint" className="cp-hint">Claude uses a team of agents for every message.</span>
    </span>
  )
}

/** The Tools button in the message row and its popover: this send's keywords, then the chat's tools (from ChatPicture). */
function ToolsPop({ kw, setKw, codex, children }: { kw: Keywords; setKw: (k: Keywords) => void; codex: boolean; children?: ReactNode }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLSpanElement>(null), btn = useRef<HTMLButtonElement>(null)
  useDismiss(open, wrap, () => { setOpen(false); if (wrap.current?.contains(document.activeElement)) btn.current?.focus() })
  const on = (Object.keys(KW) as Array<keyof Keywords>).filter(k => kw[k])
  return (
    <span ref={wrap} className="cp-tools">
      <button ref={btn} type="button" className="hub-btn" aria-expanded={open} aria-controls={open ? 'cp-pop' : undefined} onClick={() => setOpen(!open)}>
        Tools{on.length > 0 && <span className="cp-role">: {on.map(k => KW[k].label).join(', ')}</span>}
      </button>
      {open && (
        // Enter in the popover's search must not send the message.
        <div id="cp-pop" role="group" aria-label="Tools" className="cp-pop" onKeyDown={e => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault() }}>
          {!codex && <div className="cp-kw" role="group" aria-label="For this message only">
            <span className="cp-label" style={{ gridColumn: '1 / -1' }}>For this message only</span>
            {(Object.keys(KW) as Array<keyof Keywords>).map(k => <div key={k} style={{ display: 'contents' }}>
              <button type="button" aria-pressed={kw[k]} aria-describedby={`cp-kw-${k}`} style={chip(kw[k])} onClick={() => setKw({ ...kw, [k]: !kw[k] })}>{KW[k].label}</button>
              <span id={`cp-kw-${k}`} className="cp-hint">{KW[k].hint}</span>
            </div>)}
          </div>}
          {children}
        </div>
      )}
    </span>
  )
}

/** Types a message into the shown chat as if typed there. Keyed by chat, so each chat keeps its own unsent text. */
/** tools: the chat's Tools popover body, from ChatPicture. dock: on a phone, one line until pressed, with these words (lib/dock.ts). */
export function MessageBox({ chat, dropped, send, upload, problem, tools, tidy, dock }: { chat: ChatRow; dock?: { line: string; more?: string }; dropped?: DroppedPrompt[]; send: (c: HubCommand) => void; upload: Upload; problem: { text: string; at: number; for?: HubCommand } | null; tools?: ReactNode; tidy?: Tidy }) {
  // Saved as typed, so a refresh, switch or reload keeps it; dropped on send, put back from memory if it fails.
  const [text, setText, clearText, restoredDraft] = useDraft(`msg:${chat.sessionId}`)
  const [kept, setKept] = useState(false)
  const td = useTidy(text, isLocal(chat.nemotron) ? undefined : tidy, (word, means) => send({ type: 'hub-vocab', word, means }))
  // Claude's prompt keywords, for the next send only.
  const [kw, setKw] = useState(OFF)
  // raw and items: what was in the box, put back if the send fails.
  const [sent, setSent] = useState<{ text: string; at: number; raw: string; items: Attached[]; kw: typeof OFF; cmd: HubCommand; since: number }>()
  const files = useAttach(upload, chat.cwd, chat.sessionId)
  const note = boxNote(chat)
  const failed = sendFailure(sent?.cmd, problem)
  const restored = useRef(0)
  useEffect(() => {
    if (!failed || !sent || restored.current === sent.at) return
    restored.current = sent.at
    // Only into an empty box, so nothing typed since is lost.
    if (!text && !files.items.length) { setText(sent.raw); files.restore(sent.items); setKw(sent.kw); setKept(true) }
  }, [failed])
  // Touch keyboards have no Shift+Enter, so the key hint is for fine pointers only.
  const [touch, setTouch] = useState(false)
  useEffect(() => { setTouch(matchMedia('(pointer: coarse)').matches) }, [])
  // Effort and sticky Ultracode, kept per chat in localStorage.
  const [opts, setOpts] = useState<ChatOpts>({})
  useEffect(() => { setOpts(readOpts(readStore(OPTS_KEY), chat.sessionId)) }, [chat.sessionId])
  const keep = (next: { effort?: Effort; ultracode?: boolean }) => {
    const raw = writeOpts(readStore(OPTS_KEY), chat.sessionId, next)
    writeStore(OPTS_KEY, raw)
    setOpts(readOpts(raw, chat.sessionId))
  }
  // was: the pick before, put back if the /effort send fails.
  const [effortSent, setEffortSent] = useState<{ cmd: Extract<HubCommand, { type: 'hub-send' }>; at: number; was: Effort; since: number }>()
  const effortFailed = sendFailure(effortSent?.cmd, problem) ?? dropOf(dropped, effortSent?.cmd, effortSent?.since)
  useEffect(() => { if (effortFailed && effortSent) keep({ effort: effortSent.was, ultracode: opts.ultracode }) }, [effortFailed])
  // Shown only while the /effort send is the newest, so a later good send clears it.
  const effortNewest = !!effortSent && (!sent || effortSent.at > sent.at)
  const effortErr = effortNewest ? effortFailed : undefined
  // Its text is in the page's Not sent note, with Send again.
  const turnedDown = effortNewest ? undefined : dropOf(dropped, sent?.cmd, sent?.since)
  const pickEffort = (e: Effort) => {
    const cmd = saysItself({ type: 'hub-send', sessionId: chat.sessionId, text: effortCommand(e) } as const)
    send(cmd)
    setEffortSent({ cmd, at: Date.now(), was: opts.effort ?? 'default', since: newestDrop(dropped) })
    keep({ effort: e, ultracode: opts.ultracode })
  }
  const codex = chat.ai === 'codex'
  const keywords = codex ? OFF : sendKeywords(kw, opts.ultracode)
  const message = (body: string) => withKeywords(withAttached(body, files.paths), keywords)
  const msg = message(text)
  const over = msg.length - MAX
  // "timer mode", "switch to goal" and the like also switch this chat's loop.
  const active = chat.budget?.autopilot ? 'autopilot' : chat.checkBack ? 'timer' : undefined
  const named = namedPick(text, active)
  const loopNote = named && (named.stop ? 'Also stops Autopilot once its item is finished' : `Also ${active === named.mode ? 'sets' : 'switches'} this chat to ${MODES.find(([m]) => m === named.mode)?.[1]}${loopText(named)}`)
  const [open, setOpen] = useState(false), form = useRef<HTMLFormElement>(null), docked = !!dock
  useEffect(() => {
    if (!docked || !open) return
    // pointerup, not pointerdown: a scroll to reread the question keeps the box open.
    const out = (e: Event) => { if (!e.composedPath().includes(form.current!)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !form.current?.querySelector('#cp-pop')) setOpen(false) }
    document.addEventListener('pointerup', out); document.addEventListener('focusin', out); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerup', out); document.removeEventListener('focusin', out); document.removeEventListener('keydown', esc) }
  }, [docked, open])
  const go = async () => {
    if (!msg || note || files.busy || over > 0 || td.busy) return
    const tidied = await td.final(text)
    const out = message(tidied)
    const cmd: HubCommand = saysItself({ type: 'hub-send', sessionId: chat.sessionId, text: out.length > MAX ? msg : out })
    if (named) send({ type: 'hub-loop', sessionId: chat.sessionId, loop: named })
    send(cmd)
    const n = files.paths.length
    setSent({ text: tidied.trim() || `${n} file${n === 1 ? '' : 's'}`, at: Date.now(), raw: text, items: files.items, kw, cmd, since: newestDrop(dropped) })
    clearText()
    setKept(false)
    setKw(OFF)
    files.clear()
    setOpen(false)
  }
  const hint = over > 0 ? `${over} characters over the ${MAX} limit with the file paths` : files.busy ? 'Uploading, Send waits for it' : undefined
  return (
    <form ref={form} onSubmit={e => { e.preventDefault(); go() }} {...(note ? {} : files.drop)} {...(dock
      ? { className: 'cdk', 'aria-label': 'Message this chat', 'data-open': open || undefined, 'data-told': !!(failed || turnedDown || effortErr || sent || effortSent) || undefined, style: dropStyle(files.over) }
      : { className: 'cp-msg', style: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, padding: '0 20px 16px', ...dropStyle(files.over) } })}>
      <label htmlFor="say" className="sr-only">Message this chat</label>
      {note
        ? <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <p role="status" style={{ margin: 0, flex: 1, minWidth: 0, fontSize: 13, color: 'var(--hub-ash)' }}>{note}</p>
            <ToolsPop kw={kw} setKw={setKw} codex>{tools}</ToolsPop>
          </div>
        : <>
            <textarea id="say" aria-label={`Message to ${chatAi(chat)}${dock?.more ? `. ${dock.line}` : ''}`} rows={dock ? 1 : 2} maxLength={MAX} value={text} readOnly={td.busy} onChange={e => { setText(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onPaste={files.onPaste}
              placeholder={dock && (!open || dock.more) ? dock.line : `Message this chat. Sent to ${chatAi(chat)} as if you typed it`}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go() } }}
              className="cp-say" />
            <AttachChips items={files.items} onRemove={files.remove} />
            <div className={dock && 'cdk-row'} style={dock ? undefined : { display: 'flex', flexWrap: 'wrap', gap: '6px 10px', alignItems: 'center' }}>
              <span role="status" className="hub-say-hint" title={td.say} style={{ minWidth: 0, flex: td.act ? '0 1 auto' : '1 1 150px', fontSize: 13, color: failed || turnedDown || effortErr || over > 0 ? 'var(--hub-red)' : 'var(--hub-ash)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: loopNote || turnedDown || dock?.more ? 'normal' : 'nowrap' }}>
                {(failed ? (kept ? `Not sent, your text is kept: ${failed}` : failed) : undefined) ?? (turnedDown ? `Not sent: ${turnedDown}` : undefined) ?? (effortErr ? `Effort not changed: ${effortErr}` : undefined) ?? hint ?? loopNote ?? td.say
                  ?? (effortNewest ? `Queued ${effortSent.cmd.text}, also the default for new chats` : undefined)
                  ?? (restoredDraft && !dock?.more ? 'Draft restored' : undefined) ?? (sent ? `${codex ? 'Typed into its terminal' : dock?.line === WAITS ? 'Queued until you answer' : 'Queued, picked up within seconds'}: ${sent.text}` : dock?.more ?? (touch ? '' : 'Shift+Enter for a new line'))}
              </span>
              {td.say && !failed && !effortErr && !hint && !loopNote && td.act}
              {!codex && <ChatPicks opts={opts} onEffort={pickEffort} onUltracode={on => keep({ effort: opts.effort, ultracode: on })} />}
              {/* one group, so on a narrow box the buttons drop below the hint together */}
              <span className="cdk-acts" style={{ display: 'flex', gap: 10, alignItems: 'center', marginLeft: 'auto' }}>
                <ToolsPop kw={kw} setKw={setKw} codex={codex}>{tools}</ToolsPop>
                <AttachButton onFiles={files.add} />
                <button type="submit" className="hub-btn primary" disabled={!msg || files.busy || over > 0 || td.busy}>{td.busy ? 'Tidying…' : dock ? 'Send' : 'Send ⏎'}</button>
              </span>
            </div>
            {td.ask}
          </>}
    </form>
  )
}
