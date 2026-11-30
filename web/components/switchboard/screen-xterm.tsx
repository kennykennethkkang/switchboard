'use client'
// The Screen tab's terminal: the ANSI screen drawn by xterm.js. Loaded on demand, so xterm stays out of the page
// until someone opens a screen. fit (phones) scales the width into the pane; else it draws at 12px. With onInput,
// a click on it takes the keyboard (keys and pastes go to onInput) until F6 or a click elsewhere.
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { fitScale, readable, type Screen } from '@/lib/screen'

export default function ScreenXterm({ screen, fit, onInput }: { screen: Screen; fit: boolean; onInput?: (data: string) => void }) {
  const holder = useRef<HTMLDivElement>(null), pane = useRef<HTMLDivElement>(null), term = useRef<Terminal | null>(null)
  const input = useRef(onInput)
  input.current = onInput
  const [typing, setTyping] = useState(false)
  const [size, setSize] = useState<{ w: number; h: number; k: number }>()
  useEffect(() => {
    const el = holder.current
    if (!el) return
    const css = getComputedStyle(el)
    const t = new Terminal({
      cols: screen.cols, rows: screen.rows, scrollback: 0, disableStdin: true, cursorBlink: false, cursorInactiveStyle: 'none', screenReaderMode: false,
      fontSize: 12, lineHeight: 1.15, fontFamily: css.fontFamily, minimumContrastRatio: 4.5,
      theme: { background: css.backgroundColor, foreground: css.color },
    })
    t.open(el)
    // xterm's input box is a tab stop even with stdin off; the pane is the one stop here
    const box = el.querySelector('textarea')
    box?.setAttribute('tabindex', '-1')
    box?.setAttribute('aria-hidden', 'true')
    // F6 hands the keyboard back, since every other key, Tab and Esc included, belongs to the terminal here.
    t.attachCustomKeyEventHandler(e => {
      if (e.key !== 'F6') return true
      if (e.type === 'keydown') { e.preventDefault(); t.blur(); pane.current?.focus() }
      return false
    })
    const data = t.onData(d => input.current?.(d))
    box?.addEventListener('focus', () => setTyping(true))
    box?.addEventListener('blur', () => setTyping(false))
    term.current = t
    return () => { data.dispose(); t.dispose(); term.current = null }
    // One terminal per mount; the screen itself goes in below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    const t = term.current
    if (!t) return
    if (t.cols !== screen.cols || t.rows !== screen.rows) t.resize(screen.cols, screen.rows)
    // Rows overwrite in place and clear to their end, so a frame never flashes empty.
    t.write(`\x1b[?25l\x1b[H${(screen.ansi ?? screen.text).split('\n').map(l => `${l}\x1b[K`).join('\r\n')}\x1b[J`)
  }, [screen.at, screen.ansi, screen.text, screen.cols, screen.rows])
  useEffect(() => {
    const t = term.current
    if (!t) return
    t.options.disableStdin = !onInput
    if (!onInput) t.blur()
  }, [onInput])
  // Fit: scale what xterm drew into the pane's width; past the 11px floor the pane scrolls sideways.
  useLayoutEffect(() => {
    if (!fit) return setSize(undefined)
    const measure = () => {
      const screenEl = holder.current?.querySelector<HTMLElement>('.xterm-screen'), p = pane.current
      if (!screenEl?.offsetWidth || !p) return
      const css = getComputedStyle(p), room = p.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)
      const next = { w: screenEl.offsetWidth, h: screenEl.offsetHeight, k: fitScale(room, screenEl.offsetWidth) }
      setSize(o => o && o.w === next.w && o.h === next.h && o.k === next.k ? o : next)
    }
    measure()
    const ro = new ResizeObserver(measure)
    for (const el of [pane.current, holder.current]) if (el) ro.observe(el)
    return () => ro.disconnect()
  }, [fit, screen.cols, screen.rows])
  return (
    <div ref={pane} className="cv-xt" role="region" tabIndex={0} data-typing={typing || undefined}
      aria-label={`Terminal screen, ${screen.cols} by ${screen.rows}${onInput ? '. Enter or a click types into it; F6 leaves.' : ''}`}
      onClick={() => { if (onInput) term.current?.focus() }}
      onKeyDown={e => { if (onInput && e.key === 'Enter' && e.target === e.currentTarget) { e.preventDefault(); term.current?.focus() } }}>
      {/* What a screen reader reads: xterm's own rows are drawn for the eye only. */}
      <pre className="sr-only">{readable(screen.text)}</pre>
      <div className="cv-xt-size" aria-hidden style={size ? { width: size.w * size.k, height: size.h * size.k } : undefined}>
        <div className="cv-xt-box" style={size ? { transform: `scale(${size.k})` } : undefined}>
          <div ref={holder} className="cv-xt-term" />
        </div>
      </div>
    </div>
  )
}
