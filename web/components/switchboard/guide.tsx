'use client'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { isMap, type Page } from '@/lib/route'
import { GUIDE, PAGE, guideGroups, type GuideStep } from '@/lib/guide'
import './guide.css'

const OPEN = 'gd-open'
const DONE = 'gd-done'
const PAD = 6
/** Rings for a step whose own part is not there; a click in one uses no feature. */
const WHOLE = [PAGE, '.hub-set-panel']

/** Opens the guide, showing a step when given one (Help's Show me). */
export const showGuide = (id?: string) => window.dispatchEvent(new CustomEvent(OPEN, { detail: id }))

const read = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const keep = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* private mode */ } }
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const phone = () => matchMedia('(max-width: 760px), (max-height: 520px) and (pointer: coarse)').matches
const parts = (target: string) => target.split(',').map(s => s.trim())
const meets = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
const guideBox = () => document.querySelector('.gd-panel')?.getBoundingClientRect()

type Box = { x: number; y: number; w: number; h: number; cut: boolean }
type Band = { top: number; bottom: number }

/** The strip a ring can use: below a pinned header, above the phone's pinned bars; with span, only bars over that column count. */
function band(span?: { left: number; right: number }): Band {
  let top = 0, bottom = innerHeight
  for (const el of document.querySelectorAll('.hub-top, .nav, .sb')) {
    const pos = getComputedStyle(el).position
    const r = el.getBoundingClientRect()
    if ((pos !== 'fixed' && pos !== 'sticky') || !r.height) continue
    if (span && (r.right <= span.left || r.left >= span.right)) continue
    if (r.top > innerHeight / 2) bottom = Math.min(bottom, r.top)
    else if (r.bottom < innerHeight / 2) top = Math.max(top, r.bottom)
  }
  return { top, bottom }
}

/** Top of the slim guide bar when it sits low on a phone. */
const slimTop = () => { const g = guideBox(); return g && g.left < innerWidth / 2 && g.top > innerHeight / 2 ? g.top : Infinity }

function pinned(el: Element) {
  for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) if (getComputedStyle(e).position === 'fixed') return true
  return false
}

/** Shown now or after scrolling: has a size, is visible, fits the window sideways; a pinned one must already sit clear of the bars and the guide. */
function showable(el: Element, b: Band) {
  const r = el.getBoundingClientRect()
  if (!r.width || !r.height || r.left < -1 || r.right > innerWidth + 1) return false
  if (el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) return false
  if (!pinned(el)) return true
  const g = guideBox()
  return r.top >= b.top - 8 && r.bottom <= b.bottom + 8 && !(g && meets(r, g))
}

/** Scrolls a target into the band: centred when it fits, else its top near the top. */
function bring(el: Element, b: Band) {
  if (pinned(el)) return
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  const r = el.getBoundingClientRect()
  const room = Math.min(b.bottom, slimTop()) - b.top - 24
  const want = b.top + 12 + (r.height > room * 0.6 ? 0 : (room - r.height) / 2)
  scrollTo({ top: scrollY + r.top - want, behavior: calm() ? 'auto' : 'smooth' })
}

/** Finds, scrolls to and follows a step's target; missing once nothing can be shown for 1.2 s. */
function useRing(step: GuideStep | undefined, key: unknown) {
  const [box, setBox] = useState<Box | null>(null)
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    setBox(null)
    setMissing(false)
    if (!step) return
    const t0 = Date.now()
    const sels = parts(step.target)
    let el: Element | null = null
    let rank = sels.length
    let opened = !step.open
    const measure = () => {
      const b = band()
      if (!opened && step.open) {
        const [sel, word] = step.open
        if (document.querySelector(sels[0])) opened = true
        else {
          const btn = [...document.querySelectorAll<HTMLElement>(sel)].find(e => e.textContent?.trim().startsWith(word))
          if (btn) { btn.click(); opened = true }
          if (Date.now() - t0 < 1000) return
          opened = true
        }
      }
      if (!el?.isConnected || !showable(el, b)) { el = null; rank = sels.length }
      // an earlier selector may mount late (a tab's content): it still wins over a fallback already shown
      for (let i = 0; i < rank; i++) {
        const hit = [...document.querySelectorAll(sels[i])].find(e => showable(e, b))
        if (hit) { el = hit; rank = i; bring(hit, b); break }
      }
      if (!el) { setBox(null); setMissing(Date.now() - t0 > 1200); return }
      setMissing(false)
      const r = el.getBoundingClientRect()
      const g = guideBox()
      const left = Math.max(r.left - PAD, 2), right = Math.min(r.right + PAD, innerWidth - 2)
      const under = g && left < g.right && g.left < right ? slimTop() : Infinity
      const own = band({ left, right })
      const top = Math.max(r.top - PAD, own.top + 2), bottom = Math.min(r.bottom + PAD, own.bottom - 2, under - 4)
      const n = bottom - top < 8 ? null : { x: Math.round(left), y: Math.round(top), w: Math.round(right - left), h: Math.round(bottom - top), cut: top > r.top - PAD || bottom < r.bottom + PAD }
      setBox(o => (o && n && o.x === n.x && o.y === n.y && o.w === n.w && o.h === n.h) || o === n ? o : n)
    }
    measure()
    // shortcut: polls every 200 ms instead of observing layout; fine while one step is shown
    const t = setInterval(measure, 200)
    addEventListener('resize', measure)
    addEventListener('scroll', measure, true)
    return () => { clearInterval(t); removeEventListener('resize', measure); removeEventListener('scroll', measure, true) }
  }, [step, key])
  return { box, missing }
}

/** The open modal dialog (a map view), else body: anything outside a modal dialog is inert. */
function useHost() {
  const [host, setHost] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const find = () => setHost([...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].find(d => d.matches(':modal')) ?? document.body)
    const mo = new MutationObserver(find)
    mo.observe(document.body, { subtree: true, attributeFilter: ['open'] })
    find()
    return () => mo.disconnect()
  }, [])
  return host
}

const Check = () => <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M2 5.2 4.1 7.2 8 3" /></svg>

/** The guide checklist panel. Opens only when asked, from Help and the first-run card.
 *  On a phone, Show me shrinks it to a slim bar so the ringed part stays in view. */
export function Guide({ page, go, coder }: { page: Page; go: (p: Page) => void; coder: boolean }) {
  const steps = useMemo(() => GUIDE.filter(s => coder || !s.coder), [coder])
  const [open, setOpen] = useState(false)
  const [slim, setSlim] = useState(false)
  const [req, setReq] = useState<{ id?: string; n: number }>({ n: 0 })
  const [done, setDone] = useState<string[]>([])
  const [ping, setPing] = useState<{ step: GuideStep; n: number }>()
  const [lift, setLift] = useState(0)
  const opener = useRef<HTMLElement | null>(null)
  const root = useRef<HTMLElement>(null)
  const slimBtn = useRef<HTMLButtonElement>(null)
  const host = useHost()
  const { box, missing } = useRing(ping?.step, ping?.n)

  useEffect(() => { try { setDone(JSON.parse(read(DONE) ?? '[]')) } catch { /* bad json: start over */ } }, [])
  useEffect(() => {
    const on = (e: Event) => {
      opener.current = document.activeElement as HTMLElement | null
      setReq(r => ({ id: (e as CustomEvent<string | undefined>).detail, n: r.n + 1 }))
      setOpen(true)
    }
    addEventListener(OPEN, on)
    return () => removeEventListener(OPEN, on)
  }, [])

  const tick = (id: string) => setDone(d => { if (d.includes(id)) return d; const n = [...d, id]; keep(DONE, JSON.stringify(n)); return n })
  useEffect(() => {
    const first = steps.find(s => s.page === page || (isMap(s.page) && isMap(page)))
    if (first) tick(first.id)
  }, [page, steps])
  useEffect(() => {
    const click = (e: MouseEvent) => {
      const t = e.target as Element
      if (t.closest?.('.gd-panel, .gd-note')) return
      for (const s of steps) if (parts(s.target).some(sel => !WHOLE.includes(sel) && t.closest?.(sel))) tick(s.id)
    }
    document.addEventListener('click', click, true)
    return () => document.removeEventListener('click', click, true)
  }, [steps])

  const show = (s: GuideStep) => {
    if (s.page !== page) go(s.page)
    if (phone()) setSlim(true)
    setPing({ step: s, n: Date.now() })
  }
  useEffect(() => { const s = steps.find(x => x.id === req.id); if (s) show(s) }, [req.n]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!box) return
    root.current?.querySelector('[data-on]')?.scrollIntoView({ block: 'nearest' })
    const t = setTimeout(() => setPing(undefined), 2600)
    return () => clearTimeout(t)
  }, [ping, !!box]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    const fit = () => setLift(innerHeight - band().bottom)
    fit()
    document.documentElement.setAttribute('data-gd-dock', '')
    addEventListener('resize', fit)
    return () => { removeEventListener('resize', fit); document.documentElement.removeAttribute('data-gd-dock') }
  }, [open])
  useEffect(() => { if (open) requestAnimationFrame(() => (slim ? slimBtn.current : root.current)?.focus()) }, [open, slim, host])

  const close = () => {
    setOpen(false); setSlim(false); setPing(undefined)
    // Find leaves the body as the opener, and that takes no focus.
    const back = opener.current?.isConnected && opener.current !== document.body ? opener.current : document.getElementById('hub-main')
    back?.focus({ preventScroll: true })
  }
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); if (ping) setPing(undefined); else close(); return }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const f = [...(root.current?.querySelectorAll<HTMLElement>('.gd-show') ?? [])]
    const i = f.indexOf(document.activeElement as HTMLElement)
    e.preventDefault()
    f[Math.min(f.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus()
  }
  if (!open || !host) return null
  const n = steps.filter(s => done.includes(s.id)).length
  const where = ping?.step.where
  return createPortal(
    <>
      <aside ref={root} className="gd-panel" data-slim={slim || undefined} aria-labelledby="gd-p-t" tabIndex={-1} onKeyDown={keys} style={{ '--gd-bottom': `${lift}px` } as CSSProperties}>
        {slim
          ? <button ref={slimBtn} type="button" className="gd-slim" onClick={() => { setSlim(false); setPing(undefined) }}>
              <b id="gd-p-t">Guide</b><span className="gd-p-n">{n} of {steps.length} done</span><span className="gd-slim-go">Back to list</span>
            </button>
          : <>
              <div className="gd-p-head">
                <h2 id="gd-p-t">Guide</h2>
                <span className="gd-p-n">{n} of {steps.length} done</span>
                <button type="button" className="gd-x" aria-label="Close guide" onClick={close}><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden><path d="M4 4l8 8M12 4l-8 8" /></svg></button>
              </div>
              <span className="gd-meter" aria-hidden><b style={{ transform: `scaleX(${n / steps.length})` }} /></span>
              <div className="gd-p-list">
                {guideGroups(steps).map(([label, items]) => (
                  <section key={label} aria-label={label}>
                    <h3>{label}</h3>
                    <ul>{items.map(s => {
                      const ok = done.includes(s.id)
                      return <li key={s.id} className="gd-item" data-done={ok || undefined} data-on={ping?.step.id === s.id || undefined}>
                        <i className="gd-tick" aria-hidden>{ok && <Check />}</i>
                        <span className="gd-item-t"><b>{s.title}{ok && <span className="sr-only"> (done)</span>}</b><span>{s.text}</span></span>
                        <button type="button" className="hub-btn sm gd-show" aria-label={`Show me: ${s.title}`} onClick={() => show(s)}>Show me</button>
                      </li>
                    })}</ul>
                  </section>
                ))}
              </div>
            </>}
      </aside>
      {box && <div className="gd-ping" aria-hidden data-cut={box.cut || undefined} style={{ top: box.y, left: box.x, width: box.w, height: box.h }} />}
      {ping && missing && (
        <div className="gd-note" role="status">
          <b>{ping.step.title}</b>
          <p>{ping.step.text}</p>
          {where && <p className="gd-note-where">{where}</p>}
          <button type="button" className="hub-btn sm" onClick={() => setPing(undefined)}>Got it</button>
        </div>
      )}
    </>,
    host,
  )
}
