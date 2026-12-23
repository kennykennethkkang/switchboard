'use strict'
const FX = window.FIXTURES
const $ = s => document.querySelector(s)
const list = $('#list'), note = $('#note'), search = $('#search'), ticketEl = $('.ticket'), dialog = $('#dialog')
const FILTERS = [['all', 'All'], ['open', 'Open'], ['pending', 'Pending'], ['solved', 'Solved']]
const STATUS = Object.fromEntries(FILTERS)
const wide = matchMedia('(min-width: 900px)')
const num = n => n.toLocaleString('en-US')
const count = n => `${num(n)} ticket${n === 1 ? '' : 's'}`
const rowCount = () => visible().length ? count(visible().length) : 'No tickets'
const fold = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const age = t => {
  const min = Math.floor((new Date(FX.now) - new Date(t.updated)) / 6e4)
  return min < 60 ? `${min} min` : min < 1440 ? `${Math.floor(min / 60)} h` : `${Math.round(min / 1440)} d`
}

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
    else if (v != null) e.setAttribute(k, v)
  }
  e.append(...kids.filter(k => k != null))
  return e
}
const btn = (text, onclick, cls = '', props = {}) => el('button', { type: 'button', class: `btn ${cls}`, onclick, ...props }, text)

// data
const order = [...FX.tickets].sort((a, b) => b.updated.localeCompare(a.updated)).map(t => t.id)
const rank = new Map(order.map((id, i) => [id, i]))
const tickets = new Map(FX.tickets.map(t => [t.id, { ...t }]))
const totals = { ...FX.totals }

const S = { mode: 'ready', filter: 'all', q: '', sel: new Set(), tab: null, open: null, run: null }
const visible = () => S.mode !== 'ready' ? [] : order.filter(id => {
  const t = tickets.get(id)
  return t && (S.filter === 'all' || t.status === S.filter) && [t.subject, t.customer, t.id].some(x => fold(x).includes(S.q.trim().toLowerCase()))
})
const say = text => { $('#status').replaceChildren(text) }

// render
const rows = new Map()
function row(t) {
  let r = rows.get(t.id)
  if (!r) {
    r = el('div', { role: 'option', 'data-id': t.id })
    r.innerHTML = '<div class="check" data-testid="check"><i><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5"/></svg></i></div>'
    const prio = t.priority === 'normal' ? null : el('span', { class: 'prio ' + t.priority }, t.priority === 'urgent' ? 'Urgent' : 'High')
    r.status = el('span')
    r.who = el('span', { dir: 'auto' })
    r.append(
      el('div', { class: 'row-main' },
        el('div', { class: 'subject', dir: 'auto' }, t.subject),
        el('div', { class: 'customer', dir: 'auto' }, t.customer),
        el('div', { class: 'meta' }, el('span', {}, t.id), prio, r.status, r.who)),
      el('div', { class: 'row-side' }, el('span', {}, age(t)),
        t.unread ? el('span', { class: 'count' }, num(t.unread), el('span', { class: 'sr' }, ' unread')) : null))
    rows.set(t.id, r)
  }
  r.status.textContent = STATUS[t.status]
  r.who.textContent = t.assignee || 'Unassigned'
  r.setAttribute('aria-selected', S.sel.has(t.id))
  if (S.open === t.id) r.setAttribute('aria-current', 'true'); else r.removeAttribute('aria-current')
  return r
}
const ghosts = () => Array.from({ length: 8 }, () => {
  const g = el('div', { class: 'ghost', 'aria-hidden': 'true' })
  g.innerHTML = '<div class="check"><i></i></div><div class="row-main"><span></span><span></span><span></span></div>'
  return g
})

const filterButtons = FILTERS.map(([id, label]) => {
  const b = el('button', { type: 'button', onclick: () => { S.filter = id; S.run = null; update(); say(rowCount()) } }, label + ' ', el('b'))
  $('.filters').append(b)
  return b
})

function tabStop() {
  const ids = visible()
  return ids.includes(S.tab) ? S.tab : ids[0]
}
function update() {
  const ids = visible()
  for (const id of S.sel) if (!ids.includes(id)) S.sel.delete(id)
  const had = document.activeElement
  if (S.mode === 'loading') { list.setAttribute('aria-busy', 'true'); list.replaceChildren(...ghosts()) } else {
    list.removeAttribute('aria-busy')
    const els = ids.map(id => row(tickets.get(id)))
    if (els.length !== list.children.length || els.some((e, i) => e !== list.children[i])) list.replaceChildren(...els)
  }
  const stop = S.tab = tabStop()
  for (const e of list.querySelectorAll('[role=option]')) e.tabIndex = e.dataset.id === stop ? 0 : -1
  if (had !== document.activeElement && had.isConnected) had.focus()

  FILTERS.forEach(([id], i) => {
    filterButtons[i].setAttribute('aria-pressed', S.filter === id)
    filterButtons[i].lastChild.textContent = S.mode === 'ready' ? num(totals[id]) : S.mode === 'empty' ? '0' : ''
  })
  renderNote(ids)
  renderTicket()
  renderBulk()
}

let noteKey
function renderNote(ids) {
  const key = S.mode === 'ready' ? (ids.length ? '' : 'nomatch') : S.mode === 'loading' ? '' : S.mode
  if (key === noteKey) return
  noteKey = key
  note.hidden = !key
  note.removeAttribute('role')
  note.replaceChildren()
  if (key === 'empty') note.append(el('p', {}, 'No tickets waiting'))
  if (key === 'nomatch') note.append(el('p', {}, 'No tickets match'), btn('Clear filters', () => {
    S.filter = 'all'; S.q = search.value = ''
    keepFocus(() => { update(); say(rowCount()) })
  }))
  if (key === 'error') {
    note.setAttribute('role', 'alert')
    note.append(el('p', {}, 'Tickets did not load'), btn('Retry', () => {
      keepFocus(() => { history.replaceState(null, '', location.pathname); readHash() })
    }, 'primary'))
  }
}

let ticketKey
function renderTicket() {
  const t = S.mode === 'ready' ? tickets.get(S.open) : null
  document.body.classList.toggle('has-ticket', !!t)
  const key = t ? [t.id, t.status, t.assignee].join('|') : ''
  if (key === ticketKey) return
  const same = t && ticketKey?.split('|')[0] === t.id
  ticketKey = key
  if (same) {
    ticketEl.querySelector('[data-f=status]').textContent = STATUS[t.status]
    ticketEl.querySelector('[data-f=who]').textContent = t.assignee || 'Unassigned'
    return
  }
  if (!t) { ticketEl.replaceChildren(el('p', { class: 'none' }, 'No ticket open')); return }
  const fact = (k, v, f) => el('div', {}, el('dt', {}, k), el('dd', { dir: 'auto', 'data-f': f }, v))
  const more = btn('More', () => openMenu(more, [
    ...(tickets.get(t.id).status === 'solved' ? [] : [['Solve', () => solve([t.id], false)]]),
    ['Delete', () => askDelete([t.id], false, more)],
  ]), '', { 'aria-haspopup': 'menu', 'aria-expanded': 'false' })
  ticketEl.replaceChildren(
    el('div', { class: 'ticket-bar' }, btn('Back', back, 'back'), more),
    el('h2', { dir: 'auto' }, t.subject), el('p', { class: 'who', dir: 'auto' }, t.customer),
    el('dl', { class: 'facts' }, fact('Ticket', t.id), fact('Status', STATUS[t.status], 'status'), fact('Assigned to', t.assignee || 'Unassigned', 'who')),
    ...t.messages.map(m => el('div', { class: 'message', dir: 'auto' }, m)))
  ticketEl.scrollTop = 0
}

let bulk
function renderBulk() {
  if (!S.sel.size) { bulk?.remove(); bulk = null; return }
  if (!bulk) {
    bulk = el('div', { class: 'bulk', role: 'region', 'aria-label': 'Bulk actions' })
    bulk.text = el('p')
    bulk.solve = btn('Solve', () => { if (bulk.solve.getAttribute('aria-disabled') !== 'true') solve(picked(), true) }, 'primary')
    const assign = btn('Assign', () => openMenu(assign, ['Unassigned', ...FX.agents].map((name, i) => [name, () => assignTo(picked(), i ? name : null)])), '', { 'aria-haspopup': 'menu', 'aria-expanded': 'false' })
    const del = btn('Delete', () => askDelete(picked(), true, del), 'danger')
    const clear = btn('Clear', () => keepFocus(() => { select(new Set()) }))
    bulk.append(bulk.text, bulk.solve, assign, del, clear)
    $('.bulk-slot').append(bulk)
  }
  bulk.text.textContent = `${num(S.sel.size)} selected`
  bulk.solve.setAttribute('aria-disabled', picked().every(id => tickets.get(id).status === 'solved'))
}

// selection
const picked = () => order.filter(id => S.sel.has(id))
function select(next) {
  const same = next.size === S.sel.size && [...next].every(id => S.sel.has(id))
  S.sel = next
  update()
  if (!same) say(next.size ? `${num(next.size)} selected` : 'Selection cleared')
}
const toggle = id => { const n = new Set(S.sel); if (!n.delete(id)) n.add(id); select(n) }

// focus
const reveal = () => { const a = document.activeElement; if (a?.getAttribute('role') === 'option') a.scrollIntoView({ block: 'nearest' }) }
function focusRow(id) {
  if (!id) { search.focus(); return }
  S.tab = id
  for (const e of list.querySelectorAll('[role=option]')) e.tabIndex = e.dataset.id === id ? 0 : -1
  rows.get(id).focus({ preventScroll: true })
  reveal()
}
const placeOf = id => { const ids = visible(); return ids.find(x => rank.get(x) >= rank.get(id)) ?? ids[0] }
// runs a change; if it took the focused element away, focus goes to the list
function keepFocus(change, touched) {
  const had = document.activeElement
  change()
  if (had !== document.body && had.isConnected && had.checkVisibility() && document.activeElement === had) { reveal(); return }
  if (document.activeElement !== document.body && document.activeElement !== had) return
  focusRow(touched?.length ? placeOf(touched[0]) : tabStop())
}

list.addEventListener('focusin', e => {
  const r = e.target.closest('[role=option]')
  if (r && S.tab !== r.dataset.id) { S.tab = r.dataset.id; for (const x of list.children) x.tabIndex = x === r ? 0 : -1 }
})
list.addEventListener('click', e => {
  const r = e.target.closest('[role=option]')
  if (!r) return
  S.run = null
  if (e.target.closest('.check')) toggle(r.dataset.id); else openTicket(r.dataset.id)
})
list.addEventListener('mousedown', e => { if (e.shiftKey) e.preventDefault() })
list.addEventListener('keydown', e => {
  const id = e.target.closest('[role=option]')?.dataset.id
  if (!id) return
  const ids = visible(), at = ids.indexOf(id)
  const step = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: ids.length - 1 }[e.key]
  if (step !== undefined) {
    e.preventDefault()
    const to = Math.max(0, Math.min(ids.length - 1, step))
    if (e.shiftKey && e.key.startsWith('Arrow')) {
      S.run ??= { from: id, base: new Set() }
      const a = ids.indexOf(S.run.from)
      focusRow(ids[to])
      select(new Set([...S.run.base, ...ids.slice(Math.min(a, to), Math.max(a, to) + 1)]))
      reveal()
    } else { S.run = null; focusRow(ids[to]) }
    return
  }
  if (e.key === 'Shift') return
  S.run = null
  if (e.key === ' ') { e.preventDefault(); toggle(id); reveal() }
  if (e.key === 'Enter') { e.preventDefault(); openTicket(id) }
  if (e.key === 'Escape' && S.sel.size) select(new Set())
  if (e.key.toLowerCase() === 'a' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); select(new Set(ids)); reveal() }
})
search.addEventListener('input', () => { S.q = search.value; S.run = null; update(); say(rowCount()) })

function openTicket(id) {
  S.open = id
  S.tab = id
  update()
  if (!wide.matches) ticketEl.querySelector('.back').focus()
}
function back() {
  const id = S.open
  S.open = null
  update()
  focusRow(visible().length ? placeOf(id) : null)
}

// actions: each keeps [id, field, before, after] so Undo leaves later changes alone
const move = (t, status) => { totals[t.status]--; totals[status]++; t.status = status }
function act(ids, bulkAction, text, change, revert) {
  keepFocus(() => {
    change()
    if (bulkAction) S.sel = new Set()
    S.run = null
    update()
    say(text)
    toast(text, () => {
      revert()
      update()
      say('Undone')
      if (bulkAction) select(new Set(ids))
    }, ids)
  }, ids)
}
function solve(all, bulkAction) {
  const done = all.map(id => tickets.get(id)).filter(t => t.status !== 'solved').map(t => [t, t.status])
  act(done.map(([t]) => t.id), bulkAction, `${count(done.length)} solved`,
    () => done.forEach(([t]) => move(t, 'solved')),
    () => done.forEach(([t, was]) => { if (t.status === 'solved' && tickets.has(t.id)) move(t, was) }))
}
function assignTo(all, name) {
  const done = all.map(id => tickets.get(id)).filter(t => t.assignee !== name).map(t => [t, t.assignee])
  if (!done.length) return
  act(done.map(([t]) => t.id), true, name ? `${count(done.length)} assigned to ${name}` : `${count(done.length)} unassigned`,
    () => done.forEach(([t]) => { t.assignee = name }),
    () => done.forEach(([t, was]) => { t.assignee = was }))
}
function remove(ids, bulkAction) {
  const gone = ids.map(id => tickets.get(id)), wasOpen = S.open
  act(ids, bulkAction, `${count(ids.length)} deleted`,
    () => gone.forEach(t => { tickets.delete(t.id); totals.all--; totals[t.status]--; if (S.open === t.id) S.open = null }),
    () => {
      gone.forEach(t => { tickets.set(t.id, t); totals.all++; totals[t.status]++ })
      if (wide.matches && !S.open && ids.includes(wasOpen)) S.open = wasOpen
    })
}

// toasts
const toasts = []
function toast(text, undo, ids) {
  let timer
  const start = () => { clearTimeout(timer); timer = setTimeout(() => close(), 6000) }
  const idle = () => { if (!box.matches(':hover') && !box.contains(document.activeElement)) start() }
  const hold = () => clearTimeout(timer)
  const close = (first, touched) => keepFocus(() => {
    clearTimeout(timer)
    toasts.splice(toasts.indexOf(box), 1)
    box.remove()
    first?.()
  }, touched)
  const box = el('div', { class: 'toast', 'data-testid': 'toast', onmouseenter: hold, onmouseleave: () => start(), onfocusin: hold, onfocusout: () => setTimeout(idle) },
    el('p', { dir: 'auto' }, text), btn('Undo', () => close(undo, ids)), btn('Dismiss', () => close()))
  box.close = close
  $('.toasts').append(box)
  toasts.push(box)
  if (toasts.length > 3) toasts[0].close()
  start()
}

// menus
let menu
function openMenu(trigger, items) {
  if (menu) { const again = menu.trigger === trigger; closeMenu(true); if (again) return }
  menu = el('div', { class: 'menu', role: 'menu', popover: 'manual', 'aria-label': trigger.textContent })
  menu.trigger = trigger
  for (const [label, run] of items) menu.append(el('div', { role: 'menuitem', tabindex: '-1', onclick: () => { closeMenu(true); run() } }, label))
  menu.addEventListener('keydown', menuKey)
  trigger.after(menu)
  menu.showPopover()
  trigger.setAttribute('aria-expanded', 'true')
  const r = trigger.getBoundingClientRect(), W = document.documentElement.clientWidth, H = innerHeight
  const below = H - r.bottom - 12, above = r.top - 12, h = menu.scrollHeight + 2
  const down = h <= below || below >= above
  menu.style.maxHeight = Math.max(down ? below : above, 0) + 'px'
  const m = menu.getBoundingClientRect()
  const x = document.dir === 'rtl' ? r.right - m.width : r.left
  menu.style.left = Math.max(8, Math.min(x, W - m.width - 8)) + 'px'
  menu.style.top = (down ? r.bottom + 4 : r.top - 4 - m.height) + 'px'
  menu.firstChild.focus()
}
function closeMenu(toTrigger) {
  if (!menu) return
  const m = menu
  menu = null
  m.trigger.setAttribute('aria-expanded', 'false')
  if (toTrigger) m.trigger.focus()
  m.remove()
}
function menuKey(e) {
  const items = [...menu.children], at = items.indexOf(document.activeElement), n = items.length
  const to = { ArrowDown: (at + 1) % n, ArrowUp: (at - 1 + n) % n, Home: 0, End: n - 1 }[e.key]
  if (e.key === 'Tab') { closeMenu(true); return }
  e.stopPropagation()
  if (to !== undefined) { e.preventDefault(); items[to].focus() }
  else if (e.key === 'Escape') { e.preventDefault(); closeMenu(true) }
  else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); items[at].click() }
  else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
    const hit = [...items.slice(at + 1), ...items.slice(0, at + 1)].find(i => fold(i.textContent).startsWith(fold(e.key)))
    hit?.focus()
  }
}
document.addEventListener('pointerdown', e => { if (menu && !menu.contains(e.target) && !menu.trigger.contains(e.target)) closeMenu(menu.contains(document.activeElement)) }, true)
document.addEventListener('keydown', e => {
  const t = e.target.closest?.('[aria-haspopup=menu]')
  if (t && e.key === 'ArrowDown' && !menu) { e.preventDefault(); t.click() }
})
addEventListener('resize', () => { closeMenu(true); reveal() })

// dialog
const REASONS = ['Spam', 'Duplicate', 'Customer asked']
const [reasonBtn, cancelBtn, deleteBtn] = ['reason', 'cancel', 'delete'].map(a => dialog.querySelector(`[data-act=${a}]`))
let ask
function setReason(r) {
  ask.reason = r
  reasonBtn.textContent = r ? `Reason: ${r}` : 'Reason'
  deleteBtn.setAttribute('aria-disabled', !r)
}
function askDelete(ids, bulkAction, from) {
  const reason = ask?.reason
  ask = { ids, bulkAction, from }
  setReason(reason)
  $('#dialog-title').textContent = `Delete ${count(ids.length)}?`
  dialog.showModal()
  cancelBtn.focus()
}
reasonBtn.onclick = () => openMenu(reasonBtn, REASONS.map(r => [r, () => setReason(r)]))
cancelBtn.onclick = () => { dialog.close(); ask.from.focus() }
deleteBtn.onclick = () => {
  if (!ask.reason) return
  dialog.close()
  ask.from.focus()
  remove(ask.ids, ask.bulkAction)
}
dialog.addEventListener('cancel', e => { e.preventDefault(); if (menu) closeMenu(true); else cancelBtn.click() })
dialog.addEventListener('keydown', e => {
  if (e.key !== 'Tab') return
  const stops = [reasonBtn, cancelBtn, deleteBtn], i = stops.indexOf(document.activeElement)
  e.preventDefault()
  stops[(i + (e.shiftKey ? 2 : 1) + (i < 0 && e.shiftKey ? 1 : 0)) % 3].focus()
})

// hash
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1)), was = S.mode
  const root = document.documentElement
  const theme = p.get('theme')
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme; else delete root.dataset.theme
  root.dir = p.get('dir') === 'rtl' ? 'rtl' : 'ltr'
  S.mode = ['loading', 'empty', 'error'].includes(p.get('state')) ? p.get('state') : 'ready'
  S.open = tickets.has(p.get('ticket')) ? p.get('ticket') : null
  closeMenu()
  keepFocusOnHash(() => update())
  if (S.mode === 'ready' && was !== 'ready') say(rowCount())
}
function keepFocusOnHash(change) { if (document.activeElement === document.body) change(); else keepFocus(change) }
addEventListener('hashchange', readHash)
readHash()
