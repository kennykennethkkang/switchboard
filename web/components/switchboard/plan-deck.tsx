'use client'
// The questions one at a time. The card holds the focus, so 1, 2, 3 and Enter answer it.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { backCard, cardAfter, deckSum, keyAnswer, nextCard, startHeld, type DeckCard } from '@/lib/plan-deck'
import { OwnWords } from './plan-asks'
import './plan-deck.css'

/** A second tap meant for the card that just left. */
const SETTLE = 350
/** Left to the chat, kept while the page is open so Escape does not forget it. */
const left = new Set<string>()

export function AskDeck({ cards: listed, says, starts, onAnswer, go, cancel }: { cards: DeckCard[]; says: string; starts: number; onAnswer: (c: DeckCard, a?: string) => void; go: { words: string; off: boolean; press: () => void }; cancel: () => void }) {
  const uid = useId(), [sent, setSent] = useState<Record<string, { a?: string }>>({})
  const cards = listed.map(c => (sent[c.key] ? { ...c, a: sent[c.key].a } : c))
  const [passed, setPassed] = useState<ReadonlySet<string>>(() => new Set(left))
  const [held, setCur] = useState(() => nextCard(cards, undefined, passed)), [typing, setTyping] = useState(false)
  const cur = held === null || cards.some(c => c.key === held) ? held : nextCard(cards, undefined, passed)
  const at = cards.findIndex(c => c.key === cur), done = cur === null
  const box = useRef<HTMLDivElement>(null), card = useRef<HTMLDivElement>(null), start = useRef<HTMLButtonElement>(null), since = useRef(0), was = useRef<string | null | undefined>(undefined)

  useEffect(() => { since.current = performance.now(); box.current?.scrollIntoView({ block: 'start' }) }, [])
  useEffect(() => { (cur === null ? start : card).current?.focus({ preventScroll: true }) }, [cur])

  const show = (key: string | null) => { since.current = performance.now(); setTyping(false); setCur(key) }
  const early = (e: MouseEvent) => e.detail > 0 && performance.now() - since.current < SETTLE
  const save = (c: DeckCard, a?: string) => {
    if (a === c.a) return
    const mine = { a }
    setSent(s => ({ ...s, [c.key]: mine }))
    // The list has it by then, or it was refused and the old answer comes back.
    setTimeout(() => setSent(s => { if (s[c.key] !== mine) return s; const { [c.key]: _, ...rest } = s; return rest }), 4000)
    onAnswer(c, a)
  }
  const pass = (keys: string[]) => { for (const k of keys) left.add(k); const p = new Set([...passed, ...keys]); setPassed(p); return p }
  const move = (c: DeckCard) => { const to = cardAfter(cards, c.key, pass([c.key]), was.current); was.current = undefined; show(to) }
  const visit = (key: string) => { if (was.current === undefined) was.current = cur; show(key) }
  const choose = (c: DeckCard, a?: string) => { save(c, a); move(c) }
  const back = backCard(cards, cur)
  const keys = (e: KeyboardEvent) => {
    const c = cards[at], el = e.target as HTMLElement
    if (!c || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return
    if (el.tagName === 'INPUT') { if (e.key === 'Enter') { e.preventDefault(); if ((el as HTMLInputElement).value.trim()) move(c) } return }
    const a = keyAnswer(e.key, c, el === card.current)
    if (a === undefined) return
    e.preventDefault(); choose(c, a)
  }

  return <>
    <div ref={box} className="paq-deck">
      <p>{says}</p>
      <div className="paq-stack" onKeyDown={keys}>
        {cards.map((c, i) => {
          const on = c.key === cur, mine = c.a !== undefined && !c.options.includes(c.a), own = mine || (on && typing)
          return <div key={c.key} ref={on ? card : undefined} className="paq-card" data-on={on || undefined} role="group" tabIndex={-1} aria-labelledby={`${uid}-${i}t ${uid}-${i}q`}>
            <p className="paq-top"><span id={`${uid}-${i}t`}>{c.title}</span><span>{i + 1} of {cards.length}</span></p>
            <p id={`${uid}-${i}q`} className="paq-ask">{c.q}</p>
            <div className="paq-opts">
              {c.options.map((o, n) => <button key={o} type="button" className="paq-opt" data-best={o === c.best || undefined} aria-pressed={!own && c.a === o} aria-keyshortcuts={String(n + 1)} onClick={e => { if (!early(e)) choose(c, o) }}>
                <kbd aria-hidden>{n + 1}</kbd>
                <span className="paq-label">{o}</span>
                {o === c.best && <span className="paq-hint">Suggested<kbd aria-hidden>↵</kbd></span>}
              </button>)}
            </div>
            <div className="paq-other">
              {on && own
                ? <><OwnWords q={c.q} was={mine ? c.a : undefined} onPick={a => { if (!a) setTyping(true); save(c, a) }} /><button type="button" className="hub-btn sm" onClick={() => move(c)}>Next</button></>
                : <>
                  <button type="button" className="paq-alt" aria-pressed={!own && c.a === undefined} onClick={e => { if (!early(e)) choose(c) }}>You decide</button>
                  <button type="button" className="paq-alt" aria-pressed={own} onClick={e => { if (!early(e)) setTyping(true) }}>Something else</button>
                </>}
            </div>
          </div>
        })}
        <div className="paq-card paq-end" data-on={done || undefined}>
          <p className="paq-ask">That is all.</p>
          <p id={`${uid}-sum`} className="paq-sum">{deckSum(cards, starts)}</p>
        </div>
      </div>
      <div className="paq-foot">
        <button type="button" className="paq-nav" aria-disabled={!back} onClick={e => { if (back && !early(e)) visit(back) }}>Back</button>
        <span className="paq-dots" aria-hidden>{cards.map(c => <i key={c.key} data-state={c.key === cur ? 'now' : c.a !== undefined || passed.has(c.key) ? 'done' : undefined} />)}</span>
        <button type="button" className="paq-nav" aria-disabled={done} onClick={e => { if (done || early(e)) return; pass(cards.map(c => c.key)); was.current = undefined; show(null) }}>You decide the rest</button>
      </div>
      <div className="psb-acts">
        <button ref={start} type="button" className={`hub-btn sm${done ? ' primary' : ''}`} disabled={go.off} aria-describedby={done ? `${uid}-sum` : undefined} onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && (e.repeat || (done && startHeld(false, performance.now() - since.current)))) e.preventDefault() }} onClick={() => { if (!done || !startHeld(false, performance.now() - since.current)) go.press() }}>{go.words}</button>
        <button type="button" className="hub-btn sm" onClick={cancel}>Cancel</button>
      </div>
    </div>
    {cards.some(c => c.key !== cur && (c.a !== undefined || passed.has(c.key))) && <ul role="list" className="paq-said" aria-label="Your answers">
      {cards.filter(c => c.key !== cur && (c.a !== undefined || passed.has(c.key))).map(c => <li key={c.key}>
        <button type="button" onClick={() => visit(c.key)}><span>{c.q}</span><b>{c.a ?? 'You decide'}</b></button>
      </li>)}
    </ul>}
  </>
}
