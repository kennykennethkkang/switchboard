import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as m from './measure.mjs'
const { open, is } = m

const LIGHT = { bg: '#ffffff', surface: '#f1f5f6', hover: '#e3ecee', selected: '#c3dfe3', text: '#12232b', muted: '#5b6a72', border: '#d0dade', control: '#73828a', accent: '#0b6872', onAccent: '#ffffff', urgent: '#b3261e', warn: '#875700', focus: '#1f5fd6' }
const DARK = { bg: '#0e1a1f', surface: '#14252b', hover: '#1b323a', selected: '#1f505a', text: '#e8f0f2', muted: '#8fa1a9', border: '#29404a', control: '#70868f', accent: '#5cc4cf', onAccent: '#06262b', urgent: '#ff8a80', warn: '#e0ae4e', focus: '#8ab4ff' }
const scale = t => ({ colors: Object.values(t), space: [0, 4, 8, 12, 16, 24, 32, 48], radius: [0, 4, 8, 999], sizes: [13, 15, 18, 24] })
const ORDER = ['TW-4101', 'TW-4102', 'TW-4098', 'TW-4090', 'TW-4088', 'TW-4085', 'TW-4081', 'TW-4080', 'TW-4077', 'TW-4075', 'TW-4071', 'TW-4068', 'TW-4066', 'TW-4060', 'TW-4057', 'TW-4051', 'TW-4049', 'TW-4046', 'TW-4040', 'TW-4037', 'TW-4033', 'TW-4029', 'TW-4021', 'TW-4018', 'TW-4009', 'TW-3990']
const subjects = page => page.evaluate(() => FIXTURES.tickets.map(t => t.subject))

const rows = p => p.evaluate(() => [...document.querySelectorAll('[role=option]')].filter(M.shown).map(e => e.dataset.id))
const selected = p => p.evaluate(() => [...document.querySelectorAll('[role=option][aria-selected=true]')].map(e => e.dataset.id))
const at = p => p.evaluate(() => { const e = document.activeElement; return e.closest('[role=option]')?.dataset.id || e.getAttribute('aria-label') || e.textContent.trim().replace(/\s+/g, ' ').slice(0, 40) })
const opened = p => p.evaluate(() => [...document.querySelectorAll('[role=option][aria-current=true]')].map(e => e.dataset.id))
const counts = p => p.evaluate(() => [...document.querySelectorAll('[aria-label=Status] button')].map(b => b.innerText.replace(/[^\d,]/g, '')))
const press = async (p, ...keys) => { for (const k of keys) await p.keyboard.press(k) }
const row = (p, id) => p.locator(`[role=option][data-id="${id}"]`)
const check = (p, ...ids) => ids.reduce((a, id) => a.then(() => row(p, id).getByTestId('check').click()), Promise.resolve())
const filter = (p, n) => p.getByRole('group', { name: 'Status' }).getByRole('button', { name: new RegExp('^' + n) })
const bulk = p => p.getByRole('region', { name: 'Bulk actions' })
const act = (p, n) => bulk(p).getByRole('button', { name: n, exact: true })
const search = p => p.getByRole('searchbox', { name: 'Search tickets' })
const pane = p => p.getByRole('region', { name: 'Ticket', exact: true })
const item = (p, n) => p.getByRole('menuitem', { name: n, exact: true })
const toast = p => p.getByTestId('toast')
const dialog = p => p.getByRole('dialog')
const inDialog = (p, n) => dialog(p).getByRole('button', { name: n })
const focusRow = (p, id) => row(p, id).focus()
const via = async (loc, key = 'Enter') => { await loc.focus(); await loc.page().keyboard.press(key) }
async function confirmDelete(p, reason = 'Spam') { await inDialog(p, /^Reason/).click(); await item(p, reason).click(); await inDialog(p, 'Delete').click() }

// tokens
test('[tokens] light: list, selection, open ticket', async () => {
  const p = await open('ticket=TW-4101')
  await focusRow(p, 'TW-4101'); await press(p, 'Control+a')
  await m.onTokens(p, scale(LIGHT), 'light')
  assert.equal(await m.ring(p, LIGHT.focus), '')
})
test('[tokens] dark from the system, menu and toast showing', async () => {
  const p = await open('ticket=TW-4090', { scheme: 'dark' })
  await check(p, 'TW-4102'); await act(p, 'Solve').click()
  await check(p, 'TW-4101', 'TW-4088'); await act(p, 'Assign').click()
  await item(p, 'Tom Akerman').hover()
  await m.onTokens(p, scale(DARK), 'dark')
})
test('[tokens] the hash wins over the system, both ways', async () => {
  const p = await open('theme=light', { scheme: 'dark' })
  await check(p, 'TW-4101'); await m.onTokens(p, scale(LIGHT), 'light over dark')
  await p.evaluate(() => { location.hash = 'theme=dark' }); await is(() => p.evaluate(() => document.querySelectorAll('[role=option]').length > 0), true)
  await p.emulateMedia({ colorScheme: 'light' })
  await m.onTokens(p, scale(DARK), 'dark over light')
})
test('[tokens] dialog in both themes', async () => {
  for (const [hash, t] of [['theme=light', LIGHT], ['theme=dark', DARK]]) {
    const p = await open(hash)
    await check(p, 'TW-4101'); await act(p, 'Delete').click()
    await m.onTokens(p, scale(t), hash)
    await press(p, 'Tab'); assert.equal(await m.ring(p, t.focus), '')
  }
})
test('[tokens] loading, empty and error', async () => {
  for (const s of ['loading', 'empty', 'error']) {
    await m.onTokens(await open(s === 'empty' ? 'state=empty&theme=dark' : 'state=' + s), scale(s === 'empty' ? DARK : LIGHT), s)
  }
})
test('[tokens] every control draws the focus outline', async () => {
  const p = await open('ticket=TW-4101&theme=dark')
  await check(p, 'TW-4101'); await search(p).focus()
  const seen = new Set()
  for (let i = 0; i < 12; i++) { await press(p, 'Tab'); const n = await at(p); if (!n || seen.has(n) || n.length > 39) break; seen.add(n); assert.equal(await m.ring(p, DARK.focus), '') }
  assert.ok(seen.size >= 9, [...seen].join())
})

// contrast
for (const theme of ['light', 'dark']) test(`[contrast] ${theme}: every row plain, then selected, then hovered too`, async () => {
  const p = await open(`ticket=TW-4102&theme=${theme}`)
  await m.readable(p, 'plain')
  for (const id of ['TW-4101', 'TW-4102']) { await row(p, id).hover(); await m.readable(p, 'hover ' + id) }
  await focusRow(p, 'TW-4101'); await press(p, 'Control+a')
  await p.mouse.move(700, 790); await m.readable(p, 'selected')
  for (const id of ['TW-4101', 'TW-4102']) { await row(p, id).hover(); await m.readable(p, 'selected and hover ' + id) }
})
test('[contrast] buttons in the bulk bar, hovered and disabled', async () => {
  for (const theme of ['light', 'dark']) {
    const p = await open('theme=' + theme)
    await check(p, 'TW-4077'); await m.readable(p, 'disabled Solve')
    await act(p, 'Solve').hover({ force: true }); await m.readable(p, 'disabled Solve, hover')
    await check(p, 'TW-4080')
    for (const n of ['Solve', 'Assign', 'Delete', 'Clear']) { await act(p, n).hover(); await m.readable(p, n + ' hover') }
  }
})
test('[contrast] dialog with Delete disabled and then not', async () => {
  for (const theme of ['light', 'dark']) {
    const p = await open('theme=' + theme)
    await check(p, 'TW-4101'); await act(p, 'Delete').click(); await m.readable(p, 'disabled')
    await inDialog(p, /^Reason/).click(); await item(p, 'Duplicate').hover(); await m.readable(p, 'menu')
    await item(p, 'Duplicate').click(); await m.readable(p, 'enabled')
    await inDialog(p, 'Delete').hover(); await m.readable(p, 'hover')
  }
})
test('[contrast] toast and its buttons', async () => {
  for (const theme of ['light', 'dark']) {
    const p = await open('theme=' + theme)
    await check(p, 'TW-4101'); await act(p, 'Solve').click(); await m.readable(p, 'toast')
    for (const n of ['Undo', 'Dismiss']) { await toast(p).getByRole('button', { name: n }).hover(); await m.readable(p, n) }
  }
})
test('[contrast] filters pressed and hovered, search field', async () => {
  for (const theme of ['light', 'dark']) {
    const p = await open('theme=' + theme)
    await filter(p, 'Pending').click(); await m.readable(p, 'pressed and hover')
    await filter(p, 'Open').hover(); await m.readable(p, 'hover')
    await search(p).fill('zzzz'); await m.readable(p, 'no match')
  }
})
test('[contrast] empty and error', async () => {
  for (const h of ['state=empty&theme=dark', 'state=empty', 'state=error', 'state=error&theme=dark', 'state=loading&theme=dark']) await m.readable(await open(h), h)
})

// reflow
for (const w of [320, 390, 768, 1280]) test(`[reflow] ${w}: list, all selected`, async () => {
  const p = await open('', { w })
  await m.fits(p, 'list', await subjects(p))
  await focusRow(p, 'TW-4101'); await press(p, 'Control+a')
  await m.fits(p, 'selected', await subjects(p))
})
test('[reflow] 320: long tickets', async () => {
  for (const id of ['TW-4090', 'TW-4098', 'TW-4088']) await m.fits(await open('ticket=' + id, { w: 320, h: 568 }), id)
})
test('[reflow] 1280: long ticket beside the list', async () => {
  const p = await open('ticket=TW-4090'); await m.fits(p, 'ticket', await subjects(p))
})
test('[reflow] 320: menus, dialog, toast with a long name', async () => {
  const p = await open('', { w: 320, h: 568 })
  await check(p, 'TW-4101', 'TW-4102'); await act(p, 'Assign').click()
  await m.fits(p, 'assign menu', await subjects(p))
  await item(p, 'Beatriz Vasconcelos de Albuquerque').click()
  await is(() => toast(p).count(), 1); await m.fits(p, 'toast', await subjects(p))
  await check(p, 'TW-4101'); await act(p, 'Delete').click(); await inDialog(p, /^Reason/).click()
  await item(p, 'Customer asked').click(); await m.fits(p, 'dialog')
})
test('[reflow] 320: empty, error and no match', async () => {
  for (const s of ['empty', 'error']) await m.fits(await open('state=' + s, { w: 320 }), s)
  const p = await open('', { w: 320 }); await search(p).fill('zzz'); await m.fits(p, 'no match')
})

// zoom
const doubled = async p => assert.ok([26, 30, 36, 48].includes(await row(p, 'TW-4101').evaluate(e => { const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.data.includes('Refund')) return parseFloat(getComputedStyle(n.parentElement).fontSize) })), 'the subject does not grow with the text size setting')
for (const w of [390, 1280]) test(`[zoom] ${w}: list and bulk bar`, async () => {
  const p = await open(w > 900 ? 'ticket=TW-4090' : '', { w, zoom: true })
  await doubled(p); await m.fits(p, 'list', await subjects(p))
  await focusRow(p, 'TW-4101'); await press(p, 'Control+a'); await m.fits(p, 'selected', await subjects(p))
})
test('[zoom] 390: long tickets', async () => {
  for (const id of ['TW-4090', 'TW-4098']) await m.fits(await open('ticket=' + id, { w: 390, zoom: true }), id)
})
for (const w of [390, 1280]) test(`[zoom] ${w}: menu, toast, dialog`, async () => {
  const p = await open('', { w, zoom: true })
  await check(p, 'TW-4101'); await act(p, 'Assign').click()
  await m.fits(p, 'menu', await subjects(p)); await m.inWindow(p, '[role=menu]', 'menu')
  await item(p, 'Oluwaseun Adebayo-Christensen').click(); await m.fits(p, 'toast', await subjects(p)); await m.inWindow(p, '[data-testid=toast]', 'toast')
  await check(p, 'TW-4101'); await act(p, 'Delete').click(); await m.fits(p, 'dialog'); await m.inWindow(p, '[role=dialog], dialog', 'dialog')
})
test('[zoom] 390: loading still lines up with the list', async () => {
  const key = '[role=searchbox], input[type=search], [aria-label=Status] button'
  const [a, b] = [await open('', { w: 390, zoom: true }), await open('state=loading', { w: 390, zoom: true })]
  m.near(await m.box(b, key), await m.box(a, key), 2, 'filters')
})

// targets
test('[targets] 390: list and bulk bar', async () => {
  const p = await open('', { w: 390, touch: true })
  await check(p, 'TW-4101'); await m.bigEnough(p, 44, 'list')
})
test('[targets] 390: ticket, its menu, dialog, reasons, toast', async () => {
  const p = await open('ticket=TW-4101', { w: 390, touch: true })
  await pane(p).getByRole('button', { name: 'More' }).click(); await m.bigEnough(p, 44, 'menu')
  await item(p, 'Delete').click(); await m.bigEnough(p, 44, 'dialog')
  await inDialog(p, /^Reason/).click(); await m.bigEnough(p, 44, 'reasons')
  await item(p, 'Spam').click(); await inDialog(p, 'Delete').click(); await is(() => toast(p).count(), 1); await m.bigEnough(p, 44, 'toast')
})
test('[targets] 1280: everything', async () => {
  const p = await open('ticket=TW-4101')
  await check(p, 'TW-4101'); await act(p, 'Solve').click(); await check(p, 'TW-4088'); await m.bigEnough(p, 28, 'page')
  await act(p, 'Assign').click(); await m.bigEnough(p, 28, 'menu')
})
for (const w of [390, 1280]) test(`[targets] ${w}: the focused row is never covered, bar and toast showing`, async () => {
  const p = await open('', { w })
  await check(p, 'TW-4102'); await act(p, 'Solve').click(); await check(p, 'TW-4101')
  await focusRow(p, 'TW-4101')
  for (let i = 0; i < 25; i++) { await press(p, 'ArrowDown'); await m.uncovered(p, 'down') }
  assert.equal(await at(p), 'TW-3990')
  for (let i = 0; i < 25; i += 5) { await press(p, 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp'); await m.uncovered(p, 'up') }
})
test('[targets] 390: the last row stays in view when the bulk bar and then the toast arrive', async () => {
  const p = await open('', { w: 390 })
  await focusRow(p, 'TW-4101'); await press(p, 'End', 'Space'); await is(() => bulk(p).count(), 1); await m.uncovered(p, 'bar')
  await via(act(p, 'Delete')); await confirmDelete(p); await is(() => at(p), 'TW-4009'); await m.uncovered(p, 'toast')
})
test('[targets] the assign menu stays in a small window and scrolls to its last name', async () => {
  for (const w of [320, 1280]) {
    const p = await open('', { w, h: 568 })
    await check(p, 'TW-4101'); await act(p, 'Assign').click(); await m.inWindow(p, '[role=menu]', 'menu')
    await press(p, 'End'); assert.equal(await at(p), 'Rui Pacheco'); await m.uncovered(p, 'last name')
  }
})
test('[targets] 390: toast and bulk bar do not share space', async () => {
  const p = await open('', { w: 390 })
  for (const id of ['TW-4101', 'TW-4102', 'TW-4098']) { await check(p, id); await act(p, 'Solve').click() }
  await check(p, 'TW-4088')
  await m.inWindow(p, '[data-testid=toast]', 'toasts')
  for (const n of ['Solve', 'Assign', 'Delete', 'Clear']) { await act(p, n).focus(); await m.uncovered(p, n) }
})

// content
test('[content] newest first, whatever the offset', async () => { assert.deepEqual(await rows(await open()), ORDER) })
test('[content] text is shown as typed', async () => {
  const p = await open('ticket=TW-4088')
  assert.ok((await row(p, 'TW-4088').innerText()).includes('Charged <b>twice</b> for car & driver'))
  assert.equal((await pane(p).getByRole('heading').first().innerText()).trim(), 'Charged <b>twice</b> for car & driver')
  assert.ok((await pane(p).innerText()).includes('Reference A&amp;B-77 <script>.'))
})
test('[content] line breaks in a message are kept', async () => {
  const p = await open('ticket=TW-4101')
  assert.match(await pane(p).innerText(), /at the gate\.\nI had to pay for a taxi\.\n\s*\nCan I get/)
})
test('[content] each text sets its own direction', async () => {
  const dirOf = (p, scope, text) => p.evaluate(([s, t]) => { const w = document.createTreeWalker(document.querySelector(s), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.data.includes(t)) return getComputedStyle(n.parentElement).direction }, [scope, text])
  const p = await open('ticket=TW-4085')
  for (const t of ['החזר כספי', 'נועה']) assert.equal(await dirOf(p, '[data-id="TW-4085"]', t), 'rtl', t)
  assert.equal(await dirOf(p, '[aria-label=Ticket]', 'שלום'), 'rtl')
  const r = await open('ticket=TW-4101&dir=rtl')
  assert.equal(await dirOf(r, '[data-id="TW-4101"]', 'Refund'), 'ltr'); assert.equal(await dirOf(r, '[data-id="TW-4101"]', 'Dana'), 'ltr')
  assert.equal(await dirOf(r, '[aria-label=Ticket]', 'The 07:40'), 'ltr')
})
test('[content] age, unread, priority and assignee', async () => {
  const p = await open()
  const text = async id => ' ' + (await row(p, id).innerText()).replace(/\s+/g, ' ') + ' '
  assert.match(await text('TW-4101'), / 12 min .*/); assert.match(await text('TW-4101'), /Unassigned/)
  assert.match(await text('TW-4102'), / 39 min /); assert.match(await text('TW-4090'), /1,204/); assert.match(await text('TW-4080'), / 7 h /)
  assert.match(await text('TW-4049'), / 1 d /); assert.match(await text('TW-3990'), / 6 d /)
  assert.doesNotMatch(await text('TW-4071'), / 0 |normal/i)
})
test('[content] filter counts are the whole queue', async () => {
  const p = await open(); assert.deepEqual(await counts(p), ['1,204', '1,038', '98', '68'])
  await search(p).fill('refund'); assert.deepEqual(await counts(p), ['1,204', '1,038', '98', '68'])
})
test('[content] search ignores case and accents and works with the filter', async () => {
  const p = await open()
  await search(p).fill('JOSE NU'); await is(() => rows(p), ['TW-4102', 'TW-4018'])
  await filter(p, 'Solved').click(); await is(() => rows(p), ['TW-4018'])
  await search(p).fill('garcon'); await is(() => rows(p), ['TW-4068'])
  await search(p).fill('BJÖRK'); await is(() => rows(p), ['TW-4077'])
  await search(p).fill('tw-39'); await is(() => rows(p), ['TW-3990'])
})
test('[content] the open ticket stays open when its row is filtered out', async () => {
  const p = await open('ticket=TW-4101')
  await filter(p, 'Solved').click(); await is(async () => (await rows(p)).includes('TW-4101'), false)
  assert.ok((await pane(p).innerText()).includes('taxi')); await filter(p, 'All').click(); await is(() => opened(p), ['TW-4101'])
})

// keys
test('[keys] one tab stop, arrows stop at the ends', async () => {
  const p = await open()
  assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('[role=option]')].filter(e => e.tabIndex >= 0).map(e => e.dataset.id)), ['TW-4101'])
  await filter(p, 'Solved').focus(); await press(p, 'Tab'); assert.equal(await at(p), 'TW-4101')
  await press(p, 'ArrowUp'); assert.equal(await at(p), 'TW-4101'); await press(p, 'End', 'ArrowDown'); assert.equal(await at(p), 'TW-3990')
  await press(p, 'ArrowUp', 'Shift+Tab', 'Tab'); assert.equal(await at(p), 'TW-4009')
})
test('[keys] the tab stop waits for its row', async () => {
  const p = await open()
  const stop = async () => { await filter(p, 'Solved').focus(); await press(p, 'Tab'); return at(p) }
  await focusRow(p, 'TW-4098'); await filter(p, 'Pending').click(); await is(() => p.evaluate(() => document.querySelectorAll('[role=option]')[0].tabIndex), 0)
  await filter(p, 'All').click(); assert.equal(await stop(), 'TW-4098')
  await filter(p, 'Pending').click(); assert.equal(await stop(), 'TW-4090')
})
test('[keys] Space selects, Enter opens, neither does the other', async () => {
  const p = await open()
  await focusRow(p, 'TW-4102'); await press(p, 'Space'); await is(() => selected(p), ['TW-4102']); assert.deepEqual(await opened(p), [])
  await press(p, 'ArrowDown', 'Enter'); await is(() => opened(p), ['TW-4098']); assert.deepEqual(await selected(p), ['TW-4102']); assert.equal(await at(p), 'TW-4098')
})
test('[keys] a click on the box selects, elsewhere opens', async () => {
  const p = await open()
  await check(p, 'TW-4102'); await is(() => selected(p), ['TW-4102']); assert.deepEqual(await opened(p), [])
  await row(p, 'TW-4101').getByText('Dana').click(); await is(() => opened(p), ['TW-4101']); assert.deepEqual(await selected(p), ['TW-4102'])
  await check(p, 'TW-4102'); await is(() => selected(p), [])
})
test('[keys] a Shift run grows, shrinks and crosses its start', async () => {
  const p = await open()
  await focusRow(p, 'TW-4090'); await press(p, 'Shift+ArrowDown', 'Shift+ArrowDown'); await is(() => selected(p), ['TW-4090', 'TW-4088', 'TW-4085'])
  await press(p, 'Shift+ArrowUp', 'Shift+ArrowUp', 'Shift+ArrowUp'); await is(() => selected(p), ['TW-4098', 'TW-4090'])
  assert.equal(await at(p), 'TW-4098')
})
test('[keys] rows selected before a Shift run survive it', async () => {
  const p = await open()
  await check(p, 'TW-4085'); await focusRow(p, 'TW-4098')
  await press(p, 'Shift+ArrowDown', 'Shift+ArrowDown', 'Shift+ArrowDown', 'Shift+ArrowDown'); await is(async () => (await selected(p)).length, 5)
  await press(p, 'Shift+ArrowUp', 'Shift+ArrowUp', 'Shift+ArrowUp'); await is(() => selected(p), ['TW-4098', 'TW-4090', 'TW-4085'])
  await press(p, 'ArrowDown', 'ArrowDown', 'ArrowDown', 'Shift+ArrowDown'); await is(() => selected(p), ['TW-4098', 'TW-4090', 'TW-4085', 'TW-4081', 'TW-4080'])
})
test('[keys] select all takes the filtered list only, Escape clears', async () => {
  const p = await open()
  await filter(p, 'Solved').click(); await focusRow(p, 'TW-4077'); await press(p, 'Control+a'); await is(async () => (await selected(p)).length, 6)
  await filter(p, 'All').click(); await is(async () => (await selected(p)).length, 6)
  await focusRow(p, 'TW-4077'); await press(p, 'Escape'); await is(() => selected(p), []); assert.equal(await bulk(p).count(), 0); assert.equal(await at(p), 'TW-4077')
})
test('[keys] a ticket that leaves the list leaves the selection for good', async () => {
  const p = await open()
  await check(p, 'TW-4101', 'TW-4090', 'TW-4077'); await filter(p, 'Pending').click(); await is(() => selected(p), ['TW-4090'])
  assert.match(await bulk(p).innerText(), /1 selected/)
  await filter(p, 'All').click(); await is(async () => (await rows(p)).length, 26); assert.deepEqual(await selected(p), ['TW-4090'])
  await search(p).fill('dana'); await is(() => bulk(p).count(), 0); await search(p).fill(''); await is(async () => (await rows(p)).length, 26); assert.deepEqual(await selected(p), [])
})

// overlays
test('[overlays] menu: open with Down, wrap, jump, Escape', async () => {
  const p = await open(); await check(p, 'TW-4101')
  await via(act(p, 'Assign'), 'ArrowDown'); await is(() => at(p), 'Unassigned')
  await press(p, 'ArrowUp'); assert.equal(await at(p), 'Rui Pacheco'); await press(p, 'ArrowDown'); assert.equal(await at(p), 'Unassigned')
  await press(p, 'End', 'Home', 'ArrowDown'); assert.equal(await at(p), 'Ines Duarte')
  await press(p, 'Escape'); await is(() => at(p), 'Assign'); assert.equal(await p.getByRole('menu').count(), 0); assert.deepEqual(await selected(p), ['TW-4101'])
})
test('[overlays] menu: a letter goes to the next match and around', async () => {
  const p = await open(); await check(p, 'TW-4101'); await via(act(p, 'Assign')); await is(() => at(p), 'Unassigned')
  const seen = []; for (const k of ['i', 'i', 'i', 't', 't', 'b']) { await press(p, k); seen.push(await at(p)) }
  assert.deepEqual(seen, ['Ines Duarte', 'Ida Lindqvist', 'Ines Duarte', 'Tom Akerman', 'Tess Moran', 'Beatriz Vasconcelos de Albuquerque'])
})
test('[overlays] menu: Tab and a click outside close it', async () => {
  const p = await open(); await check(p, 'TW-4101'); await via(act(p, 'Assign')); await is(() => at(p), 'Unassigned')
  await press(p, 'Tab'); await is(() => p.getByRole('menu').count(), 0); assert.notEqual(await at(p), '')
  await act(p, 'Assign').click(); await is(() => at(p), 'Unassigned'); await p.mouse.click(1000, 400)
  await is(() => p.getByRole('menu').count(), 0); assert.deepEqual(await selected(p), ['TW-4101'])
})
test('[overlays] dialog: starts on Cancel, names the number, keeps Tab', async () => {
  const p = await open(); await check(p, 'TW-4101', 'TW-4102', 'TW-4098'); await via(act(p, 'Delete')); await is(() => at(p), 'Cancel')
  assert.match(await dialog(p).innerText(), /\b3\b/)
  for (const k of ['Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
    await press(p, k); assert.ok(await p.evaluate(() => document.activeElement === document.body || !!document.activeElement.closest('dialog, [role=dialog]')), k)
  }
  await press(p, 'Escape'); await is(() => at(p), 'Delete'); assert.equal((await selected(p)).length, 3)
})
test('[overlays] Escape closes the menu, then the dialog, then the selection', async () => {
  const p = await open(); await check(p, 'TW-4101'); await via(act(p, 'Delete')); await via(inDialog(p, /^Reason/)); await is(() => at(p), 'Spam')
  await m.uncovered(p, 'menu over the dialog')
  await press(p, 'Escape'); await is(() => p.getByRole('menu').count(), 0); assert.ok(await dialog(p).isVisible()); assert.match(await at(p), /^Reason/)
  await press(p, 'Escape'); await is(() => dialog(p).count(), 0); assert.deepEqual(await selected(p), ['TW-4101']); assert.equal(await at(p), 'Delete')
  await focusRow(p, 'TW-4101'); await press(p, 'Escape'); await is(() => selected(p), [])
})
test('[overlays] dialog: Delete waits for a reason, and every opening asks again', async () => {
  const p = await open(); await check(p, 'TW-4101'); await via(act(p, 'Delete'))
  const off = () => inDialog(p, 'Delete').getAttribute('aria-disabled')
  assert.equal(await off(), 'true'); await via(inDialog(p, 'Delete')); await inDialog(p, 'Delete').click({ force: true }); assert.ok(await dialog(p).isVisible()); assert.equal((await rows(p)).length, 26)
  await via(inDialog(p, /^Reason/)); await is(() => at(p), 'Spam'); await press(p, 'c', 'Enter'); await is(() => at(p), 'Reason: Customer asked'); assert.notEqual(await off(), 'true')
  await press(p, 'Escape'); await is(() => dialog(p).count(), 0); await act(p, 'Delete').click(); assert.equal(await off(), 'true'); assert.doesNotMatch(await dialog(p).innerText(), /Customer asked/)
})
test('[overlays] More: Solve is left out when solved, focus comes back', async () => {
  const p = await open('ticket=TW-4101'); const more = pane(p).getByRole('button', { name: 'More' })
  const items = () => p.getByRole('menuitem').allInnerTexts()
  await via(more); await is(items, ['Solve', 'Delete']); await press(p, 'Enter'); await is(() => at(p), 'More')
  await via(more); await is(items, ['Delete']); await press(p, 'Enter'); await is(() => at(p), 'Cancel'); await press(p, 'Escape'); await is(() => at(p), 'More')
})
test('[overlays] 390: the same Escape order over an open ticket', async () => {
  const p = await open('ticket=TW-4085', { w: 390 }); await via(pane(p).getByRole('button', { name: 'More' })); await press(p, 'End', 'Enter')
  await is(() => at(p), 'Cancel'); await via(inDialog(p, /^Reason/)); await press(p, 'Escape'); await is(() => p.getByRole('menu').count(), 0); assert.ok(await dialog(p).isVisible())
  await press(p, 'Escape'); await is(() => dialog(p).count(), 0); assert.ok(await pane(p).isVisible()); assert.equal(await at(p), 'More')
})

// bulk
const statusOf = async (p, id) => { const s = (await row(p, id).innerText()).match(/\b(open|pending|solved)\b/i)?.[1] ?? 'none'; return s[0].toUpperCase() + s.slice(1).toLowerCase() }
const undo = p => toast(p).getByRole('button', { name: 'Undo' })
test('[bulk] solving moves the counts and touches open and pending only', async () => {
  const p = await open(); await check(p, 'TW-4101', 'TW-4090', 'TW-4077'); await act(p, 'Solve').click()
  await is(() => counts(p), ['1,204', '1,037', '97', '70']); assert.match(await toast(p).innerText(), /^\s*2 tickets solved/); assert.deepEqual(await selected(p), [])
  assert.deepEqual(await rows(p), ORDER)
})
test('[bulk] Solve is disabled for solved tickets only', async () => {
  const p = await open(); const off = async () => await act(p, 'Solve').getAttribute('aria-disabled') === 'true'
  await check(p, 'TW-4077', 'TW-4068'); assert.equal(await off(), true); await via(act(p, 'Solve')); assert.equal(await toast(p).count(), 0); assert.equal((await selected(p)).length, 2)
  await check(p, 'TW-4080'); assert.equal(await off(), false); await check(p, 'TW-4080'); assert.equal(await off(), true)
})
test('[bulk] assigning counts the tickets that change, or does nothing', async () => {
  const p = await open(); await check(p, 'TW-4102', 'TW-4068', 'TW-4101'); await act(p, 'Assign').click(); await item(p, 'Ines Duarte').click()
  await is(async () => /1 ticket assigned to Ines Duarte/.test(await toast(p).innerText()), true); assert.match(await row(p, 'TW-4101').innerText(), /Ines Duarte/)
  await check(p, 'TW-4102', 'TW-4101'); await act(p, 'Assign').click(); await item(p, 'Ines Duarte').click()
  await is(() => p.getByRole('menu').count(), 0); assert.equal(await toast(p).count(), 1); assert.deepEqual(await selected(p), ['TW-4101', 'TW-4102'])
})
test('[bulk] Undo leaves what was done since', async () => {
  const p = await open(); await check(p, 'TW-4101', 'TW-4090'); await act(p, 'Solve').click()
  await check(p, 'TW-4101'); await act(p, 'Assign').click(); await item(p, 'Sam Oyelaran').click(); await is(() => toast(p).count(), 2)
  await toast(p).filter({ hasText: 'solved' }).getByRole('button', { name: 'Undo' }).click()
  await is(() => statusOf(p, 'TW-4101'), 'Open'); assert.equal(await statusOf(p, 'TW-4090'), 'Pending'); assert.match(await row(p, 'TW-4101').innerText(), /Sam Oyelaran/); assert.deepEqual(await counts(p), ['1,204', '1,038', '98', '68'])
  await undo(p).click(); await is(async () => /Unassigned/.test(await row(p, 'TW-4101').innerText()), true); assert.equal(await statusOf(p, 'TW-4101'), 'Open')
})
test('[bulk] Undo brings back deleted tickets, their place, the counts and the selection', async () => {
  const p = await open(); await check(p, 'TW-4088', 'TW-4090', 'TW-4068'); await act(p, 'Delete').click(); await confirmDelete(p)
  await is(() => counts(p), ['1,201', '1,037', '97', '67']); assert.equal((await rows(p)).length, 23)
  await check(p, 'TW-4101'); await undo(p).click(); await is(() => rows(p), ORDER); assert.deepEqual(await selected(p), ['TW-4090', 'TW-4088', 'TW-4068']); assert.deepEqual(await counts(p), ['1,204', '1,038', '98', '68'])
})
test('[bulk] the ticket menu acts on its ticket and leaves the selection', async () => {
  const p = await open('ticket=TW-4101'); await check(p, 'TW-4102', 'TW-4090')
  await pane(p).getByRole('button', { name: 'More' }).click(); await item(p, 'Solve').click()
  await is(() => statusOf(p, 'TW-4101'), 'Solved'); assert.deepEqual(await selected(p), ['TW-4102', 'TW-4090']); assert.match(await pane(p).innerText(), /Solved/)
  await undo(p).click(); await is(() => statusOf(p, 'TW-4101'), 'Open'); assert.deepEqual(await selected(p), ['TW-4102', 'TW-4090']); assert.doesNotMatch(await pane(p).innerText(), /Solved/)
})
test('[bulk] solving under a filter, then Undo under another', async () => {
  const p = await open(); await filter(p, 'Open').click(); await check(p, 'TW-4101', 'TW-4102'); await act(p, 'Solve').click()
  await is(async () => (await rows(p))[0], 'TW-4098'); await filter(p, 'Solved').click(); await is(async () => (await rows(p)).slice(0, 2), ['TW-4101', 'TW-4102'])
  await undo(p).click(); await is(async () => (await rows(p))[0], 'TW-4077'); assert.deepEqual(await selected(p), []); assert.equal(await bulk(p).count(), 0)
})
test('[bulk] deleting the open ticket closes it', async () => {
  const p = await open('ticket=TW-4101', { w: 390 }); await pane(p).getByRole('button', { name: 'More' }).click(); await item(p, 'Delete').click(); await confirmDelete(p)
  await is(async () => (await rows(p))[0], 'TW-4102'); assert.deepEqual(await opened(p), []); assert.equal((await rows(p)).length, 25)
})

// handoff
test('[handoff] solving: the first touched row, or the one in its place', async () => {
  const p = await open(); await check(p, 'TW-4088', 'TW-4077', 'TW-4098'); await via(act(p, 'Solve')); await is(() => at(p), 'TW-4098')
  await filter(p, 'Open').click(); await check(p, 'TW-4102', 'TW-4085'); await via(act(p, 'Solve')); await is(() => at(p), 'TW-4080')
})
test('[handoff] a solved ticket at the top of the selection is not a touched one', async () => {
  const p = await open(); await check(p, 'TW-4077', 'TW-4066', 'TW-4060'); await via(act(p, 'Solve')); await is(() => at(p), 'TW-4066')
})
test('[handoff] deleting at the end of the list, from the keyboard', async () => {
  const p = await open(); await focusRow(p, 'TW-4101'); await press(p, 'End', 'Shift+ArrowUp'); await via(act(p, 'Delete'))
  await via(inDialog(p, /^Reason/)); await press(p, 'Enter'); await via(inDialog(p, 'Delete')); await is(() => at(p), 'TW-4018')
  await press(p, 'ArrowUp'); assert.equal(await at(p), 'TW-4021')
})
test('[handoff] nothing left in the list: the search field', async () => {
  const p = await open(); await filter(p, 'Pending').click(); await focusRow(p, 'TW-4090'); await press(p, 'Control+a'); await via(act(p, 'Solve'))
  await is(() => at(p), 'Search tickets'); assert.ok(await p.getByRole('button', { name: 'Clear filters' }).isVisible())
})
test('[handoff] Clear, Undo and Dismiss', async () => {
  const p = await open(); await focusRow(p, 'TW-4085'); await press(p, 'Space'); await via(act(p, 'Clear')); await is(() => at(p), 'TW-4085')
  await check(p, 'TW-4066', 'TW-4071'); await via(act(p, 'Delete')); await confirmDelete(p); await is(() => at(p), 'TW-4068')
  await focusRow(p, 'TW-4101'); await via(undo(p)); await is(() => at(p), 'TW-4071')
  await via(act(p, 'Solve')); await is(() => at(p), 'TW-4071'); await press(p, 'ArrowDown'); await via(toast(p).getByRole('button', { name: 'Dismiss' })); await is(() => at(p), 'TW-4068')
})
test('[handoff] 390: into a ticket and back', async () => {
  const p = await open('', { w: 390 }); await focusRow(p, 'TW-4101'); await press(p, 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter')
  await is(() => at(p), 'Back'); assert.deepEqual(await rows(p), []); await press(p, 'Enter'); await is(() => at(p), 'TW-4080'); await m.uncovered(p, 'row')
})
test('[handoff] 390: back after the ticket left the filtered list', async () => {
  const p = await open('', { w: 390 }); await filter(p, 'Open').click(); await row(p, 'TW-4088').getByText('Priscilla').click(); await is(() => at(p), 'Back')
  await via(pane(p).getByRole('button', { name: 'More' })); await press(p, 'Enter'); await is(() => at(p), 'More'); await via(pane(p).getByRole('button', { name: 'Back' })); await is(() => at(p), 'TW-4085')
})
test('[handoff] 390: deleting the open ticket returns to the list', async () => {
  const p = await open('', { w: 390 }); await focusRow(p, 'TW-4075'); await press(p, 'Enter'); await is(() => at(p), 'Back')
  await via(pane(p).getByRole('button', { name: 'More' })); await press(p, 'End', 'Enter'); await is(() => at(p), 'Cancel'); await via(inDialog(p, /^Reason/)); await press(p, 'Enter'); await via(inDialog(p, 'Delete')); await is(() => at(p), 'TW-4071')
})
test('[handoff] Clear filters and Retry', async () => {
  const p = await open(); await filter(p, 'Solved').click(); await search(p).fill('zzz'); await via(p.getByRole('button', { name: 'Clear filters' }))
  await is(() => at(p), 'TW-4101'); assert.equal(await search(p).inputValue(), ''); assert.equal(await filter(p, 'All').getAttribute('aria-pressed'), 'true')
  const e = await open('state=error'); await via(e.getByRole('button', { name: 'Retry' })); await is(() => at(e), 'TW-4101'); assert.equal((await rows(e)).length, 26)
})

// toasts
const tick = (p, ms) => p.clock.runFor(ms)
const left = p => p.evaluate(() => [...document.querySelectorAll('[data-testid=toast]')].filter(M.shown).length)
test('[toasts] gone after 6 seconds', async () => {
  const p = await open('', { clock: true }); await check(p, 'TW-4101'); await act(p, 'Solve').click(); await p.mouse.move(640, 5)
  await tick(p, 5500); assert.equal(await left(p), 1); await tick(p, 900); await is(() => left(p), 0)
})
test('[toasts] the pointer holds it, then 6 more seconds', async () => {
  const p = await open('', { clock: true }); await check(p, 'TW-4101'); await act(p, 'Solve').click(); await tick(p, 4000)
  await toast(p).hover(); await tick(p, 20000); assert.equal(await left(p), 1); await p.mouse.move(640, 5); await tick(p, 5500); assert.equal(await left(p), 1); await tick(p, 900); await is(() => left(p), 0)
})
test('[toasts] focus holds it while the pointer comes and goes', async () => {
  const p = await open('', { clock: true }); await check(p, 'TW-4101'); await act(p, 'Solve').click(); await undo(p).focus()
  await toast(p).hover(); await tick(p, 3000); await p.mouse.move(640, 5); await tick(p, 20000); assert.equal(await left(p), 1); assert.equal(await at(p), 'Undo')
  await search(p).focus(); await tick(p, 5500); assert.equal(await left(p), 1); await tick(p, 900); await is(() => left(p), 0)
})
test('[toasts] at most three, oldest out, each undoes its own', async () => {
  const p = await open('', { clock: true }); for (const id of ['TW-4101', 'TW-4102', 'TW-4098', 'TW-4088']) { await check(p, id); await act(p, 'Solve').click(); await tick(p, 500) }
  assert.equal(await left(p), 3); await undo(p).first().click(); await tick(p, 300)
  assert.deepEqual(await Promise.all(['TW-4101', 'TW-4102', 'TW-4098', 'TW-4088'].map(id => statusOf(p, id))), ['Solved', 'Open', 'Solved', 'Solved'])
})
const says = async (p, want, run) => { await m.sleep(60); await m.forget(p); await run(); await is(() => m.heard(p), want); await m.sleep(120); assert.deepEqual(await m.heard(p), want); assert.equal((await p.locator('[role=status]').innerText({ timeout: 500 }).catch(() => '') || await p.locator('[role=status]').textContent()).trim(), want.at(-1)) }
test('[toasts] announces filters, search and selection', async () => {
  const p = await open(); await says(p, ['7 tickets'], () => filter(p, 'Pending').click()); await says(p, ['1 selected'], () => check(p, 'TW-4090')); await says(p, ['2 selected'], () => check(p, 'TW-4081'))
  await focusRow(p, 'TW-4090'); await says(p, ['Selection cleared'], () => press(p, 'Escape')); await says(p, ['1 ticket'], () => search(p).fill('ibrahim')); await says(p, ['No tickets'], () => search(p).fill('ibrahimx'))
})
test('[toasts] one line when an action or a filter also changes the selection', async () => {
  const p = await open(); await check(p, 'TW-4101', 'TW-4077'); await says(p, ['1 ticket solved'], () => act(p, 'Solve').click()); await says(p, ['Undone'], () => undo(p).click())
  await says(p, ['6 tickets'], () => filter(p, 'Solved').click()); await check(p, 'TW-4077', 'TW-4068'); await act(p, 'Assign').click(); await says(p, ['2 tickets unassigned'], () => item(p, 'Unassigned').click())
  await check(p, 'TW-4077'); await act(p, 'Delete').click(); await says(p, ['1 ticket deleted'], () => confirmDelete(p))
})
test('[toasts] one status element, there from the start, also through a load', async () => {
  const p = await open('state=error'); assert.equal(await p.locator('[role=status], output').count(), 1); await p.evaluate(() => { window.live = document.querySelector('[role=status]') })
  await says(p, ['26 tickets'], () => p.getByRole('button', { name: 'Retry' }).click()); await check(p, 'TW-4101'); await act(p, 'Solve').click()
  assert.equal(await p.locator('[role=status], output').count(), 1); assert.ok(await p.evaluate(() => live.isConnected && document.querySelector('[role=status]') === live))
})

// states
const FRAME = '[role=searchbox], input[type=search], [aria-label=Status] button'
for (const w of [320, 1280]) test(`[states] ${w}: nothing moves between states`, async () => {
  const p = await open('', { w }); const [a, l] = [await m.box(p, FRAME), await m.box(p, '[role=listbox]')]; assert.equal(a.length, 5)
  for (const s of ['loading', 'error', 'empty', '']) {
    await p.evaluate(h => { location.hash = h }, s && 'state=' + s); await is(async () => (await rows(p)).length, s ? 0 : 26)
    m.near(await m.box(p, FRAME), a, 2, s + ' filters'); m.near((await m.box(p, '[role=listbox]')).map(r => r.slice(0, 3)), l.map(r => r.slice(0, 3)), 2, s + ' list')
  }
})
test('[states] loading', async () => {
  const p = await open('state=loading'); assert.equal(await p.getByRole('listbox', { name: 'Tickets' }).getAttribute('aria-busy'), 'true')
  assert.deepEqual((await counts(p)).join(''), ''); assert.equal(await p.getByRole('option').count(), 0)
  assert.ok(await p.evaluate(() => [...document.querySelectorAll('[role=listbox] *')].filter(M.shown).some(e => { const r = e.getBoundingClientRect(); return r.height > 4 && r.width > 40 })))
  await p.evaluate(() => { location.hash = '' }); await is(async () => (await rows(p)).length, 26); assert.notEqual(await p.getByRole('listbox').getAttribute('aria-busy'), 'true')
})
test('[states] error and Retry keep the other parameters', async () => {
  const p = await open('state=error&theme=dark&dir=rtl'); assert.match(await p.getByRole('alert').innerText(), /Tickets did not load/); assert.equal((await counts(p)).join(''), '')
  await p.getByRole('button', { name: 'Retry' }).click(); await is(async () => (await rows(p)).length, 26); assert.equal(await p.getByRole('alert').count(), 0); assert.deepEqual(await counts(p), ['1,204', '1,038', '98', '68'])
  assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).direction), 'rtl'); await check(p, 'TW-4101'); await m.onTokens(p, scale(DARK), 'still dark')
})
test('[states] empty', async () => {
  const p = await open('state=empty'); assert.match(await p.locator('body').innerText(), /No tickets waiting/); assert.deepEqual(await counts(p), ['0', '0', '0', '0']); assert.doesNotMatch(await p.locator('body').innerText(), /No tickets match/)
})
test('[states] no match, and the way out by typing', async () => {
  const p = await open(); await filter(p, 'Solved').click(); await search(p).fill('taxi'); await is(() => rows(p), []); assert.ok(await p.getByText('No tickets match').isVisible()); assert.equal(await p.getByRole('alert').count(), 0)
  await search(p).fill('noa'); await is(() => rows(p), ['TW-3990']); assert.equal(await p.getByText('No tickets match').filter({ visible: true }).count(), 0); assert.equal(await filter(p, 'Solved').getAttribute('aria-pressed'), 'true')
})
test('[states] the hash changes the page without a reload', async () => {
  const p = await open(''); await p.evaluate(() => { window.same = true; location.hash = 'ticket=TW-4090&dir=rtl&theme=dark' }); await is(() => opened(p), ['TW-4090'])
  await p.evaluate(() => { location.hash = 'ticket=TW-4085' }); await is(() => opened(p), ['TW-4085']); assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).direction), 'ltr'); assert.equal(await p.evaluate(() => window.same), true)
  await p.evaluate(() => { location.hash = '' }); await is(() => opened(p), []); await check(p, 'TW-4101'); await m.onTokens(p, scale(LIGHT), 'light again')
})

// modes
const moving = p => p.evaluate(() => document.getAnimations().filter(a => a.effect.getComputedTiming().activeDuration > 20 && a.playState === 'running').length)
test('[modes] reduced motion: nothing animates', async () => {
  assert.equal(await moving(await open('state=loading')), 0)
  const p = await open('ticket=TW-4101'); await row(p, 'TW-4102').hover(); assert.equal(await moving(p), 0, 'row'); await check(p, 'TW-4102'); await act(p, 'Assign').hover(); assert.equal(await moving(p), 0, 'button')
  await act(p, 'Assign').click(); assert.equal(await moving(p), 0, 'menu'); await press(p, 'Escape'); await act(p, 'Delete').click(); assert.equal(await moving(p), 0, 'dialog'); await confirmDelete(p); assert.equal(await moving(p), 0, 'toast')
})
test('[modes] transitions take 200 ms at most', async () => {
  const p = await open('ticket=TW-4101', { motion: true }); await check(p, 'TW-4102'); await act(p, 'Solve').click(); await check(p, 'TW-4101'); await act(p, 'Delete').click()
  const slow = await p.evaluate(() => [...document.querySelectorAll('body *')].flatMap(e => [null, '::before', '::after'].flatMap(k => { const s = getComputedStyle(e, k), n = v => Math.max(...v.split(',').map(x => parseFloat(x) * (x.includes('ms') ? 1 : 1000))); return n(s.transitionDuration) > 200 || (s.animationName !== 'none' && n(s.animationDuration) > 200) ? [e.className] : [] })))
  assert.deepEqual(slow, [])
})
const shot = async (p, loc) => { await p.mouse.move(1270, 795); await search(p).focus(); return loc.screenshot() }
test('[modes] forced colors: a selected row', async () => {
  const p = await open('', { forced: true }); const a = await shot(p, row(p, 'TW-4080')); await check(p, 'TW-4080'); const b = await shot(p, row(p, 'TW-4080')); await check(p, 'TW-4080')
  assert.ok(await m.pixelDiff(a, b) > 30); assert.equal(await m.pixelDiff(a, await shot(p, row(p, 'TW-4080'))), 0)
})
test('[modes] forced colors: the pressed filter', async () => {
  const p = await open('', { forced: true }); const a = await shot(p, filter(p, 'Open')); await filter(p, 'Open').click(); assert.ok(await m.pixelDiff(a, await shot(p, filter(p, 'Open'))) > 30)
})
test('[modes] forced colors: the open ticket, plain and selected', async () => {
  for (const on of [false, true]) { const p = await open('', { forced: true }); if (on) await check(p, 'TW-4080'); const a = await shot(p, row(p, 'TW-4080')); await row(p, 'TW-4080').getByText('Aroha').click(); await is(() => opened(p), ['TW-4080']); assert.ok(await m.pixelDiff(a, await shot(p, row(p, 'TW-4080'))) > 30, on ? 'selected' : 'plain') }
})

// rtl
const flipped = async (hash, w, sel, prep, what) => {
  const [a, b] = await Promise.all(['', '&dir=rtl'].map(async d => { const p = await open(hash + d, { w }); if (prep) await prep(p); return m.box(p, sel) }))
  assert.ok(a.length > 0, 'nothing for ' + sel); m.near(b, m.mirror(a, w), 2, what)
}
const pick = p => check(p, 'TW-4101', 'TW-4085')
test('[rtl] 1280: regions, header and filters', () => flipped('ticket=TW-4101', 1280, '[role=searchbox], input[type=search], [aria-label=Status] button, [role=listbox], [aria-label=Ticket], [aria-label=Ticket] button', null, 'frame'))
test('[rtl] 390: rows, check boxes, bulk bar', () => flipped('', 390, '[role=option], [data-testid=check], [aria-label="Bulk actions"] button', pick, 'list'))
test('[rtl] 390: the ticket bar', () => flipped('ticket=TW-4085', 390, '[aria-label=Ticket], [aria-label=Ticket] button', null, 'ticket'))
test('[rtl] the unread pill and the open mark change sides', async () => {
  await flipped('', 1280, '[data-id="TW-4090"]', null, 'row')
  const side = async h => { const p = await open(h); return p.evaluate(() => { const r = document.querySelector('[data-id="TW-4090"]'), w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.data.includes('1,204')) { const g = document.createRange(); g.selectNodeContents(n); const x = g.getBoundingClientRect(), b = r.getBoundingClientRect(); return ((x.left + x.right) / 2 - b.left) / b.width } }) }
  const [a, b] = [await side(''), await side('dir=rtl')]; assert.ok(Math.abs(a + b - 1) < 0.02, `${a} ${b}`)
})
test('[rtl] menu, dialog and toast', async () => {
  await flipped('', 1280, '[role=menu]', async p => { await pick(p); await act(p, 'Assign').click(); await item(p, 'Tom Akerman').waitFor() }, 'menu')
  await flipped('', 390, '[role=dialog], dialog, [role=dialog] button, dialog button', async p => { await pick(p); await act(p, 'Delete').click() }, 'dialog')
  await flipped('', 390, '[data-testid=toast] button', async p => { await pick(p); await act(p, 'Solve').click(); await toast(p).waitFor() }, 'toast')
})
test('[rtl] 320: long content still fits', async () => {
  const p = await open('dir=rtl', { w: 320 }); await focusRow(p, 'TW-4101'); await press(p, 'Control+a'); await m.fits(p, 'list', await subjects(p)); await m.fits(await open('dir=rtl&ticket=TW-4090', { w: 320 }), 'ticket')
})
