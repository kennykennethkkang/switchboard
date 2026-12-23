'use strict'
const FX = window.FIXTURES
const $ = s => document.querySelector(s)
const KINDS = ['rehearsal', 'build', 'show', 'meeting']
const MIN = 30 // smallest box in minutes: 24 px at 48 px an hour
const narrow = matchMedia('(max-width: 767.98px)')
const scroller = $('.scroll'), head = $('.head'), strip = $('.strip'), hours = $('.hours'), heading = $('h1')
const cap = s => s[0].toUpperCase() + s.slice(1)
const pad = n => String(n).padStart(2, '0')

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
    else if (v != null) e.setAttribute(k, v)
  }
  e.append(...kids.filter(k => k != null))
  return e
}

// days are 'YYYY-MM-DD' strings, counted in UTC so no zone can shift them
const addDays = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10)
const monday = day => addDays(day, -((new Date(day).getUTCDay() + 6) % 7))
const fmt = (day, o) => new Date(day).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o })
const longDay = day => `${fmt(day, { weekday: 'long' })} ${fmt(day, { day: 'numeric', month: 'long' })}`
const clock = min => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`

const parts = new Intl.DateTimeFormat('en-CA', { timeZone: FX.zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
function wall(instant) {
  const p = Object.fromEntries(parts.formatToParts(new Date(instant)).map(x => [x.type, x.value]))
  return { day: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute }
}

const events = FX.events.map((e, i) => {
  if (e.allDay) return { ...e, i, bar: true, from: { day: e.start, min: 0 }, to: { day: e.end, min: 1440 } }
  const from = wall(e.start), to = wall(e.end), lasts = Math.round((Date.parse(e.end) - Date.parse(e.start)) / 6e4)
  if (to.min === 0 && lasts < 1440) { to.day = addDays(to.day, -1); to.min = 1440 }
  return { ...e, i, from, to, lasts, bar: lasts >= 1440 }
})
const when = e => e.allDay ? 'all day, ' + longDay(e.start) + (e.end === e.start ? '' : ' to ' + longDay(e.end))
  : e.from.day === e.to.day ? `${clock(e.from.min)} to ${clock(e.to.min)}, ${longDay(e.from.day)}`
    : `${longDay(e.from.day)} ${clock(e.from.min)} to ${longDay(e.to.day)} ${clock(e.to.min)}`
const lastsText = m => 'Lasts ' + [m >= 60 && `${Math.floor(m / 60)} h`, m % 60 && `${m % 60} min`].filter(Boolean).join(' ')

const S = { day: null, now: null, off: new Set(), stop: null }
let stops = [] // [{ id, day, start, el }], bars first, then boxes from the top

// the box of an event in one day, in minutes
function boxOn(e, day) {
  let top = e.from.day === day ? e.from.min : 0
  let end = e.to.day === day ? e.to.min : 1440
  if (e.from.day === e.to.day && end <= top) end = Math.min(1440, top + MIN)
  if (end - top < MIN) end = Math.min(1440, top + MIN)
  return { e, top, end }
}
function columns(boxes) {
  boxes.sort((a, b) => a.top - b.top || a.e.i - b.e.i)
  let group = [], ends = [], reach = -1
  const close = () => { for (const b of group) b.of = ends.length; group = []; ends = [] }
  for (const b of boxes) {
    if (b.top >= reach) { close(); reach = -1 }
    let c = ends.findIndex(x => x < b.top)
    if (c < 0) c = ends.length
    ends[c] = b.end; b.col = c
    reach = Math.max(reach, b.end)
    group.push(b)
  }
  close()
  return boxes
}

const today = () => wall(S.now).day
const daysInView = () => narrow.matches ? [S.day] : week()
const week = () => { const m = monday(S.day); return Array.from({ length: 7 }, (_, i) => addDays(m, i)) }
const at = min => `calc(var(--hour) * ${min / 60})`

function evButton(e, testid, style, lines = 1) {
  const b = el('button', { type: 'button', class: `ev ${e.kind}`, 'data-testid': testid, 'data-id': e.id, 'aria-label': `${e.title}, ${when(e)}`, 'aria-haspopup': 'dialog', tabindex: '-1' },
    el('div', { dir: 'auto', style: `-webkit-line-clamp: ${lines}` }, el('b', {}, e.title), e.bar ? null : el('span', {}, `${clock(e.from.min)} to ${clock(e.to.min)}`)))
  Object.assign(b.style, style)
  return b
}

function render() {
  closePop()
  const days = daysInView(), all = week(), now = wall(S.now), shown = events.filter(e => !S.off.has(e.kind))
  const inView = shown.filter(e => e.from.day <= days.at(-1) && e.to.day >= days[0])
  document.documentElement.style.setProperty('--days', days.length)
  heading.textContent = title(all)

  const name = d => [fmt(d, { weekday: 'short' }) + ' ', el('b', {}, String(+d.slice(8)))]
  $('.names').hidden = narrow.matches
  $('.names').replaceChildren(el('span'), ...all.map(d => el('div', { class: d === now.day ? 'today' : '' }, ...name(d))))
  const picker = $('.picker')
  picker.hidden = !narrow.matches
  if (!picker.children.length) picker.append(...all.map((_, i) => el('button', { type: 'button', onclick: () => go(week()[i]) })))
  all.forEach((d, i) => {
    const b = picker.children[i]
    b.replaceChildren(...name(d)); b.className = d === now.day ? 'today' : ''; b.setAttribute('aria-pressed', d === S.day)
  })

  // strip
  const found = [], lanes = []
  const bars = inView.filter(e => e.bar).sort((a, b) => a.from.day.localeCompare(b.from.day) || a.from.min - b.from.min || b.to.day.localeCompare(a.to.day) || b.to.min - a.to.min || a.i - b.i)
  strip.replaceChildren(...bars.map(e => {
    const a = Math.max(0, days.indexOf(e.from.day)), b = e.to.day > days.at(-1) ? days.length - 1 : days.indexOf(e.to.day)
    let l = lanes.findIndex(end => end < a - 1)
    if (l < 0) l = lanes.length
    lanes[l] = b
    const x = evButton(e, 'bar', { gridColumn: `${a + 2} / ${b + 3}`, gridRow: l + 1 })
    found.push({ id: e.id, day: days[a], start: 0, el: x })
    return x
  }))

  // hours
  const nowIn = days.includes(now.day), gutter = el('div', { class: 'gutter', 'aria-hidden': 'true' }), rules = []
  for (let h = 1; h < 24; h++) {
    const r = el('div', { class: 'rule' }); r.style.top = at(h * 60); rules.push(r)
    if (nowIn && Math.abs(h * 60 - now.min) < 24) continue
    const s = el('span', {}, clock(h * 60)); s.style.top = at(h * 60); gutter.append(s)
  }
  if (nowIn) { const s = el('span', { class: 'now-time' }, clock(now.min)); s.style.top = at(now.min); gutter.append(s) }
  hours.replaceChildren(...rules, gutter, ...days.map(d => {
    const col = el('div', { class: 'day', 'data-testid': 'day', 'data-date': d })
    for (const b of columns(inView.filter(e => !e.bar && e.from.day <= d && e.to.day >= d).map(e => boxOn(e, d)))) {
      const x = evButton(b.e, 'event', { top: at(b.top), height: at(b.end - b.top), left: `${100 * b.col / b.of}%`, width: `calc(${100 / b.of}% - 1px)` }, Math.floor(((b.end - b.top) * 0.8 - 6) / 15))
      col.append(x)
      if (!found.some(f => f.id === b.e.id)) found.push({ id: b.e.id, day: d, start: b.top, el: x })
    }
    if (d === now.day) { const n = el('div', { class: 'now', 'data-testid': 'now' }); n.style.top = at(now.min); col.append(n) }
    return col
  }))
  stops = days.flatMap(d => found.filter(f => f.day === d))
  $('.none').hidden = stops.length > 0
  setStop()
}
function title([a, , , , , , b]) {
  const m = d => fmt(d, { month: 'long' }), y = d => d.slice(0, 4), n = d => +d.slice(8)
  return `${n(a)}${a.slice(0, 7) === b.slice(0, 7) ? '' : ' ' + m(a)}${y(a) === y(b) ? '' : ' ' + y(a)} to ${n(b)} ${m(b)} ${y(b)}`
}
function setStop() {
  const s = stops.find(x => x.id === S.stop) || stops[0]
  for (const x of stops) x.el.tabIndex = x === s ? 0 : -1
}
const say = () => { const n = scroller.querySelectorAll('.ev').length; $('[role=status]').textContent = n ? `${n} event${n === 1 ? '' : 's'}` : 'No events' }

function openingScroll() {
  const line = hours.querySelector('.now'), first = stops.filter(s => s.el.dataset.testid === 'event').map(s => s.el).sort((a, b) => a.offsetTop - b.offsetTop)[0]
  const firstDay = stops.find(s => s.el.dataset.testid === 'event')?.el
  const to = line || firstDay || first
  if (!to) { scroller.scrollTop = 0; return }
  const room = scroller.clientHeight - head.offsetHeight
  scroller.scrollTop = Math.max(0, to.offsetTop - (line ? room / 3 : 16))
}
function reveal(x) {
  if (strip.contains(x)) return
  const top = x.offsetTop, room = scroller.clientHeight, y = scroller.scrollTop
  if (top < y + 4) scroller.scrollTop = top - 4
  else if (top + Math.min(x.offsetHeight, room - 8) > y + room) scroller.scrollTop = top + Math.min(x.offsetHeight, room - 8) - room + 4
}
function focusStop(s) {
  S.stop = s.id
  setStop()
  s.el.focus({ preventScroll: true })
  reveal(s.el)
}
function go(day, announce = true) {
  S.day = day
  render()
  openingScroll()
  if (announce) say()
}

for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => go(+b.dataset.go ? addDays(S.day, 7 * b.dataset.go) : today())
$('.kinds').append(...KINDS.map(k => {
  const b = el('button', { type: 'button', class: k, 'aria-pressed': 'true', onclick: () => {
    if (!S.off.delete(k)) S.off.add(k)
    b.setAttribute('aria-pressed', !S.off.has(k))
    render()
    say()
  } })
  b.innerHTML = '<i><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5"/></svg></i>'
  b.append(cap(k))
  return b
}))
narrow.addEventListener('change', () => { render(); openingScroll() })

scroller.addEventListener('focusin', e => { const x = e.target.closest('.ev'); if (x) { S.stop = x.dataset.id; setStop() } })
scroller.addEventListener('click', e => { const x = e.target.closest('.ev'); if (x) openPop(x) })
scroller.addEventListener('keydown', e => {
  const x = e.target.closest('.ev'), cur = x && (stops.find(s => s.el === x) || stops.find(s => s.id === x.dataset.id))
  if (!cur || e.altKey || e.ctrlKey || e.metaKey) return
  const mine = stops.filter(s => s.day === cur.day), i = mine.indexOf(cur)
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault()
    const to = mine[i + (e.key === 'ArrowDown' ? 1 : -1)]
    if (to) focusStop(to)
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    const step = (e.key === 'ArrowRight') === (document.documentElement.dir !== 'rtl') ? 1 : -1
    const nearest = list => list.reduce((a, b) => Math.abs(b.start - cur.start) <= Math.abs(a.start - cur.start) ? b : a)
    if (narrow.matches) {
      const was = S.day, all = week()
      for (let d = all.indexOf(S.day) + step; all[d]; d += step) {
        S.day = all[d]; render()
        if (stops.length) { focusStop(nearest(stops)); say(); return }
      }
      S.day = was; render(); focusStop(stops.find(s => s.id === cur.id))
      return
    }
    const days = [...new Set(stops.map(s => s.day))], day = days[days.indexOf(cur.day) + step]
    if (day) focusStop(nearest(stops.filter(s => s.day === day)))
  } else if (e.key === 'PageUp' || e.key === 'PageDown') {
    e.preventDefault()
    const from = addDays(S.day, e.key === 'PageDown' ? 7 : -7)
    S.day = from
    if (narrow.matches) for (const d of week()) { S.day = d; render(); if (stops.length) break; S.day = from }
    go(S.day)
    if (stops.length) focusStop(stops[0])
  }
})

// popover
let pop
function openPop(x) {
  closePop()
  const e = events.find(v => v.id === x.dataset.id)
  S.stop = e.id; setStop()
  const line = (text, cls) => text ? el('p', { class: cls, dir: 'auto' }, text) : null
  pop = el('div', { class: 'pop', role: 'dialog', popover: 'manual', 'aria-labelledby': 'pop-title' },
    el('h2', { id: 'pop-title', dir: 'auto' }, e.title), line(when(e)), e.allDay ? null : line(lastsText(e.lasts), 'soft'),
    line(e.place), line(e.people.join(', ')), line(e.note, 'soft'),
    el('button', { type: 'button', class: 'btn', onclick: () => closePop(true) }, 'Close'))
  pop.owner = x
  pop.addEventListener('keydown', k => { if (k.key === 'Escape') { k.preventDefault(); closePop(true) } })
  document.body.append(pop)
  pop.showPopover()
  placePop()
  pop.lastChild.focus()
}
function placePop() {
  const r = pop.owner.getBoundingClientRect(), W = document.documentElement.clientWidth, H = innerHeight, w = pop.offsetWidth, h = pop.offsetHeight
  const x = v => Math.max(8, Math.min(v, W - w - 8)), y = v => Math.max(8, Math.min(v, H - h - 8))
  const after = [r.right + 8, r.right + 8 + w <= W - 8], before = [r.left - 8 - w, r.left - 8 - w >= -w]
  const side = (document.documentElement.dir === 'rtl' ? [before, after] : [after, before]).find(s => s[1])
  const start = document.documentElement.dir === 'rtl' ? r.right - w : r.left
  const [left, top] = narrow.matches ? [x(start), H - h - 8]
    : side ? [side[0], y(r.top)]
      : [x(start), r.bottom + 8 + h <= H - 8 ? r.bottom + 8 : y(r.top - 8 - h)]
  pop.style.left = left + 'px'
  pop.style.top = top + 'px'
}
function closePop(back) {
  if (!pop) return
  const { owner } = pop
  const p = pop
  pop = null
  if (back) owner.focus({ preventScroll: true })
  p.remove()
}
document.addEventListener('pointerdown', e => { if (pop && !pop.contains(e.target) && !e.target.closest('.ev')) closePop() })
scroller.addEventListener('scroll', () => { if (pop) placePop() })
addEventListener('resize', () => { if (pop) placePop() })

// hash
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1)), root = document.documentElement, theme = p.get('theme')
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme; else delete root.dataset.theme
  root.dir = p.get('dir') === 'rtl' ? 'rtl' : 'ltr'
  S.now = Number.isNaN(Date.parse(p.get('now'))) ? FX.now : p.get('now')
  const d = p.get('date')
  go(/^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d)) ? d : today())
}
addEventListener('hashchange', readHash)
readHash()
