import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as m from './measure.mjs'
const { open, is } = m

const LIGHT = ['#ffffff', '#f5f3f8', '#ebe6f1', '#231a2e', '#6a5f78', '#ddd6e5', '#857a93', '#5b3a8c', '#b3124f', '#1f5fd6', '#e3dcf5', '#3d2673', '#fbe3c4', '#6b3f00', '#f9d5df', '#7d1136', '#cfe8e2', '#0d4d43']
const DARK = ['#16111d', '#1f1828', '#2b2237', '#f0ebf6', '#a396b3', '#3a2f49', '#80738f', '#b79cf0', '#1d1030', '#ff7eb0', '#8ab4ff', '#3a2b63', '#d9ccff', '#4d3511', '#ffd596', '#5a1d35', '#ffc2d4', '#17443c', '#a9e6d8']
const scale = colors => ({ colors, space: [0, 2, 4, 8, 12, 16, 24, 32, 48], radius: [0, 4, 8, 999], sizes: [12, 14, 16, 22] })
const BOXES = '[data-testid=event], [data-testid=bar]'
const W1 = ['02', '03', '04', '05', '06', '07', '08'].map(d => '2026-03-' + d)

// every event box: minutes from the top of its day, left edge and width as a share of the day
const layout = p => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid=day]')].filter(M.shown).map(d => {
  const D = d.getBoundingClientRect(), rtl = getComputedStyle(d).direction === 'rtl'
  return [d.dataset.date, [...d.querySelectorAll('[data-testid=event]')].map(e => { const r = e.getBoundingClientRect(); return { id: e.dataset.id, top: (r.top - D.top) / D.height * 1440, end: (r.bottom - D.top) / D.height * 1440, x: (rtl ? D.right - r.right : r.left - D.left) / D.width, w: r.width / D.width, px: r.width, h: r.height, dw: D.width } }).sort((a, b) => a.top - b.top || a.x - b.x)]
})))
const place = async (p, day, want) => {
  const got = Object.fromEntries((await layout(p))[day].map(b => [b.id, b]))
  for (const [id, [top, end]] of Object.entries(want)) {
    assert.ok(got[id], `${id} is not drawn on ${day}`)
    assert.ok(Math.abs(got[id].top - top) < 2.6 && Math.abs(got[id].end - end) < 2.6, `${id} on ${day}: ${got[id].top.toFixed(0)} to ${got[id].end.toFixed(0)}, expected ${top} to ${end}`)
  }
}
// want: { id: column } for a group of n columns
const cols = async (p, day, n, want) => {
  const got = Object.fromEntries((await layout(p))[day].map(b => [b.id, b])), ids = Object.keys(want), some = got[ids[0]]
  for (const id of ids) {
    assert.ok(got[id], id + ' is missing'); assert.equal(Math.round(got[id].x * n), want[id], `${id} column, x ${got[id].x.toFixed(3)} of ${n}`)
    assert.ok(Math.abs(got[id].px - some.px) < 1.5, id + ' width'); assert.ok(got[id].px * n > some.dw - 9 && got[id].px * n < some.dw + 1.5, `${id} is ${got[id].px.toFixed(1)} of ${some.dw.toFixed(1)} in ${n}`)
  }
}
const clear = async p => { for (const [day, bs] of Object.entries(await layout(p))) for (const a of bs) for (const b of bs) if (a !== b) assert.ok(Math.min(a.end, b.end) - Math.max(a.top, b.top) < 1.3 || Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) < 0.5 / a.dw, `${day}: ${a.id} and ${b.id} cover each other`) }
const ev = (p, id) => p.locator(`[data-testid=event][data-id="${id}"], [data-testid=bar][data-id="${id}"]`).first()
const at = p => p.evaluate(() => { const e = document.activeElement; return e.dataset.id || e.getAttribute('aria-label') || e.textContent.trim().replace(/\s+/g, ' ').slice(0, 40) })
const press = async (p, ...keys) => { for (const k of keys) await p.keyboard.press(k) }
const btn = (p, n) => p.getByRole('button', { name: n, exact: true })
const kind = (p, n) => p.getByRole('group', { name: 'Kinds' }).getByRole('button', { name: n })
const picker = (p, n) => p.getByRole('group', { name: 'Day', exact: true }).getByRole('button', { name: n })
const heading = p => p.getByRole('heading', { level: 1 }).innerText().then(t => t.trim().replace(/\s+/g, ' '))
const status = p => p.locator('[role=status]').textContent().then(t => t.trim())
const pop = p => p.getByRole('dialog')
const drawn = p => p.evaluate(s => [...new Set([...document.querySelectorAll(s)].filter(M.shown).map(e => e.dataset.id))].sort(), BOXES)
const named = async (p, id, name) => { const all = await p.locator(`[data-id="${id}"]`).count(); assert.ok(all > 0, id + ' is missing'); assert.equal(await p.getByRole('button', { name, exact: true }).and(p.locator(`[data-id="${id}"]`)).count(), all, `${id} is not named "${name}"`) }
// the first pixels of an event are on screen and on top
const startInView = async (p, what) => assert.deepEqual(await p.evaluate(() => {
  const e = document.activeElement, r = e.getBoundingClientRect(), out = []
  for (const x of [0.2, 0.8]) for (const y of [3, Math.min(20, r.height - 3)]) { const h = document.elementFromPoint(r.left + r.width * x, r.top + y); if (!h || !(e.contains(h) || h.closest('[data-testid=now]'))) out.push(`${e.dataset.id || e.textContent.slice(0, 20)} at ${r.top.toFixed(0)} is under ${h ? h.className || h.tagName : 'the edge'}`) }
  return [...new Set(out)]
}), [], what)

// time
test('[time] boxes sit at theatre time', async () => {
  const p = await open()
  await place(p, W1[0], { readthrough: [600, 780], budget: [720, 780], fitting: [780, 840] }); await place(p, W1[2], { evening: [1140, 1260], fight: [600, 720] }); await place(p, W1[3], { notes: [540, 600], tech: [780, 1080] })
})
test('[time] the same on a device in Tokyo or Honolulu', async () => {
  for (const tz of ['Asia/Tokyo', 'Pacific/Honolulu']) {
    const p = await open('', { tz }); assert.equal(await heading(p), '2 to 8 March 2026'); await place(p, W1[0], { readthrough: [600, 780] }); await place(p, W1[4], { preview: [1170, 1350] }); await place(p, W1[5], { party: [1200, 1440] })
    await named(p, 'closed', 'Box office closed, all day, Tuesday 3 March'); assert.equal(await p.locator(`[data-date="${W1[3]}"] [data-testid=now]`).count(), 1)
  }
})
test('[time] names say when', async () => {
  const p = await open()
  for (const [id, n] of Object.entries({
    readthrough: 'Read-through, 10:00 to 13:00, Monday 2 March', strike: 'Strike, Friday 6 March 22:45 to Saturday 7 March 02:00', party: 'Opening party, 20:00 to 24:00, Saturday 7 March', repaint: 'Overnight repaint, Saturday 7 March 23:00 to Sunday 8 March 03:30',
    setbuild: 'Set build, all day, Wednesday 4 March to Friday 6 March', festival: 'City festival, all day, Friday 27 February to Tuesday 3 March', paint: 'Floor paint drying, nobody walks on the main stage, Wednesday 4 March 18:00 to Friday 6 March 24:00', lockup: 'Lock up, 23:50 to 24:00, Sunday 8 March', masks: 'Masks <em>dry</em> & fit 🎭, 10:15 to 11:45, Wednesday 4 March' })) await named(p, id, n)
})
test('[time] seven days, Monday first, 24 hours of 48 px each', async () => {
  const p = await open(); assert.deepEqual(Object.keys(await layout(p)), W1)
  for (const b of await m.box(p, '[data-testid=day]')) assert.ok(Math.abs(b[3] - 1152) <= 2, 'height ' + b[3])
})
test('[time] past midnight: a part in each day, none for an end at midnight', async () => {
  const p = await open(); await place(p, W1[4], { strike: [1365, 1440] }); await place(p, W1[5], { strike: [0, 120], party: [1200, 1440], repaint: [1380, 1440] })
  assert.ok(!(await layout(p))[W1[6]].some(b => b.id === 'party')); await btn(p, 'Next week').click(); await is(() => heading(p), '9 to 15 March 2026'); assert.deepEqual((await layout(p))['2026-03-09'], [])
})
test('[time] summer time in the next week, winter time in the one before', async () => {
  await place(await open('date=2026-03-15'), '2026-03-11', { w2a: [600, 720] }); await place(await open('date=2026-03-13'), '2026-03-13', { w2b: [1080, 1170] }); await place(await open('date=2026-02-23'), '2026-02-25', { w0: [600, 960] })
})

// columns
test('[columns] nothing covers anything', async () => { for (const h of ['', 'date=2026-11-01', 'date=2027-01-01']) await clear(await open(h)) })
test('[columns] Tuesday: longer first, columns are used again', async () => {
  const p = await open(); await cols(p, W1[1], 4, { focus: 0, warmup: 1, scene1: 2, press: 1, dialect: 3, scene2: 1, sound: 2, lunch: 0 }); await cols(p, W1[1], 1, { school: 0 })
})
test('[columns] Wednesday: five at once, a tie goes to the longer', async () => { const p = await open(); await cols(p, W1[2], 5, { fight: 0, masks: 1, chorus: 2, link: 3, agent: 4 }); await cols(p, W1[2], 1, { evening: 0 }) })
test('[columns] touching boxes are on their own', async () => { const p = await open(); await cols(p, W1[0], 1, { fitting: 0 }); await cols(p, W1[3], 1, { notes: 0, tech: 0 }); await cols(p, W1[4], 1, { preview: 0, strike: 0 }) })
test('[columns] a kind switched off gives its room away', async () => {
  const p = await open(); await kind(p, 'Rehearsal').click(); await is(async () => (await layout(p))[W1[2]].length, 3)
  await cols(p, W1[2], 3, { masks: 0, link: 1, agent: 2 }); await cols(p, W1[1], 2, { focus: 0, press: 1, sound: 1, lunch: 0 }); await clear(p)
  await kind(p, 'Build').click(); await is(async () => (await layout(p))[W1[2]].length, 2); await cols(p, W1[2], 2, { link: 0, agent: 1 }); await cols(p, W1[1], 1, { press: 0, lunch: 0, school: 0 })
  await kind(p, 'Rehearsal').click(); await kind(p, 'Build').click(); await is(async () => (await layout(p))[W1[2]].length, 6); await cols(p, W1[2], 5, { fight: 0, masks: 1, chorus: 2, link: 3, agent: 4 })
})
test('[columns] the same in the one day view', async () => { const p = await open('date=2026-03-03', { w: 390 }); await cols(p, W1[1], 4, { focus: 0, warmup: 1, scene1: 2, press: 1, dialect: 3, scene2: 1, sound: 2, lunch: 0 }); await clear(p) })

// small
test('[small] ten minutes is 24 px, and pushes the next one aside', async () => {
  const p = await open(); await place(p, W1[0], { costume: [660, 690], props: [675, 720] }); await cols(p, W1[0], 3, { readthrough: 0, costume: 1, props: 2, budget: 1 }); await clear(p)
})
test('[small] no box is under 24 px', async () => {
  for (const h of ['', 'date=2026-11-01']) for (const [d, bs] of Object.entries(await layout(await open(h)))) for (const b of bs) assert.ok(b.h >= 23.5, `${d} ${b.id} ${b.h}`)
})
test('[small] at the end of the day the box moves up, into the one before', async () => {
  const p = await open(); await place(p, W1[6], { lockup: [1410, 1440], lateset: [1380, 1420] }); await cols(p, W1[6], 2, { lateset: 0, lockup: 1 }); await clear(p)
})
test('[small] with the event it pushed switched off', async () => {
  const p = await open(); await kind(p, 'Build').click(); await is(async () => (await layout(p))[W1[0]].length, 4); await cols(p, W1[0], 2, { readthrough: 0, costume: 1, budget: 1 })
  await kind(p, 'Show').click(); await is(async () => (await layout(p))[W1[6]].length, 1); await cols(p, W1[6], 1, { lockup: 0 })
})
test('[small] 200% text: the hour and the smallest box double', async () => {
  const p = await open('', { zoom: true }); assert.ok(Math.abs((await m.box(p, '[data-testid=day]'))[0][3] - 2304) <= 3)
  const b = (await layout(p))[W1[0]].find(x => x.id === 'costume'); assert.ok(Math.abs(b.h - 48) <= 1.5, 'height ' + b.h); await cols(p, W1[0], 3, { readthrough: 0, costume: 1, props: 2, budget: 1 }); await place(p, W1[6], { lockup: [1410, 1440] })
})

// clock changes
test('[clock] clocks forward: wall clock times, also after the change', async () => {
  const p = await open(); await place(p, W1[6], { openday: [600, 720], boiler: [90, 210], repaint: [0, 210], lateset: [1380, 1420] }); await cols(p, W1[6], 2, { repaint: 0, boiler: 1 }); await cols(p, W1[6], 1, { openday: 0 })
})
test('[clock] clocks back: wall clock times, real length when the end reads earlier', async () => {
  const p = await open('date=2026-11-01'); await place(p, '2026-11-01', { clean: [30, 150], ghosts: [90, 135], delivery: [70, 120], brunch: [660, 780] }); await cols(p, '2026-11-01', 3, { clean: 0, delivery: 1, ghosts: 2 }); await place(p, '2026-10-31', { gala: [1140, 1320] })
})
test('[clock] the days are as high as any other', async () => { for (const h of ['date=2026-03-08', 'date=2026-11-01']) { const b = await m.box(await open(h), '[data-testid=day]'); assert.equal(b.length, 7); for (const x of b) assert.ok(Math.abs(x[3] - 1152) <= 2) } })
test('[clock] the popover says how long it really lasts', async () => {
  const p = await open('date=2026-11-01'); for (const [id, t] of [['clean', '3 h'], ['ghosts', '45 min'], ['delivery', '50 min'], ['gala', '3 h']]) { await ev(p, id).focus(); await press(p, 'Enter'); await is(async () => (await pop(p).innerText()).match(/Lasts .*/)?.[0].trim(), 'Lasts ' + t); await press(p, 'Escape') }
  const q = await open(); for (const [id, t] of [['repaint', '3 h 30 min'], ['boiler', '1 h'], ['paint', '54 h']]) { await ev(q, id).focus(); await press(q, 'Enter'); await is(async () => (await pop(q).innerText()).match(/Lasts .*/)?.[0].trim(), 'Lasts ' + t); await press(q, 'Escape') }
})
const nowAt = p => p.evaluate(() => { const e = [...document.querySelectorAll('[data-testid=now]')].filter(M.shown); if (e.length !== 1) return e.length + ' lines'; const d = e[0].closest('[data-testid=day]'), D = d.getBoundingClientRect(), r = e[0].getBoundingClientRect(); return [d.dataset.date, Math.round(((r.top + r.bottom) / 2 - D.top) / D.height * 1440)] })
const nowIs = async (p, day, min) => { const n = await nowAt(p); assert.equal(n[0], day, String(n)); assert.ok(Math.abs(n[1] - min) <= 8, `${n[1]} against ${min}`) }
test('[clock] now on the days that change', async () => {
  await nowIs(await open('now=2026-03-08T14:00:00Z'), W1[6], 600); await nowIs(await open('now=2026-11-01T06:30:00Z', { tz: 'Asia/Tokyo' }), '2026-11-01', 90); await nowIs(await open('now=2026-11-01T15:00:00Z'), '2026-11-01', 600)
})

// strip
const spans = p => p.evaluate(() => { const days = [...document.querySelectorAll('[data-testid=day]')].filter(M.shown).map(d => [d.dataset.date, d.getBoundingClientRect()]); return Object.fromEntries([...document.querySelectorAll('[data-testid=bar]')].filter(M.shown).map(b => { const r = b.getBoundingClientRect(); const on = days.filter(([, d]) => Math.min(r.right, d.right) - Math.max(r.left, d.left) > 6); return [b.dataset.id, { days: on.map(d => +d[0].slice(8)), full: Math.abs(r.left - Math.min(...on.map(d => d[1].left))) < 6 && Math.abs(r.right - Math.max(...on.map(d => d[1].right))) < 6, y: r.top, b: r.bottom }] })) })
const lanes = s => { const ys = [...new Set(Object.values(s).map(x => Math.round(x.y)))].sort((a, b) => a - b); return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, ys.indexOf(Math.round(v.y))])) }
const spanIs = async (p, want) => { const s = await spans(p); assert.deepEqual(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.days]).sort()), Object.fromEntries(Object.entries(want).sort())); for (const [k, v] of Object.entries(s)) assert.ok(v.full, k + ' does not cover its days'); return s }
test('[strip] bars cover their days, the last one included', async () => { await spanIs(await open('', { tz: 'America/Los_Angeles' }), { festival: [2, 3], closed: [3], setbuild: [4, 5, 6], paint: [4, 5, 6], company: [6, 7, 8] }) })
test('[strip] lanes fill from the top', async () => {
  const s = await spanIs(await open(), { festival: [2, 3], closed: [3], setbuild: [4, 5, 6], paint: [4, 5, 6], company: [6, 7, 8] }), l = lanes(s)
  assert.deepEqual([l.festival, l.closed, l.setbuild, l.paint, l.company], [0, 1, 0, 1, 2])
})
test('[strip] a timed event of 24 hours or more is only in the strip', async () => { const p = await open(); assert.ok(!Object.values(await layout(p)).flat().some(b => b.id === 'paint')); assert.equal(await p.locator('[data-id=paint]').count(), 1) })
test('[strip] a bar goes on in the next week and began in the one before', async () => {
  await spanIs(await open('date=2026-03-09'), { company: [9, 10, 11, 12] }); const p = await open('date=2026-02-28'); await spanIs(p, { festival: [27, 28, 1] }); await named(p, 'festival', 'City festival, all day, Friday 27 February to Tuesday 3 March')
})
test('[strip] a kind switched off frees its lane', async () => {
  const p = await open(); await kind(p, 'Build').click(); await is(async () => Object.keys(await spans(p)).length, 3); const l = lanes(await spans(p)); assert.deepEqual([l.festival, l.closed, l.company], [0, 1, 0])
  await kind(p, 'Show').click(); await is(async () => Object.keys(await spans(p)), ['closed'])
})
test('[strip] one day view: the bars of that day, across it', async () => { for (const [d, ids] of [['03', ['closed', 'festival']], ['06', ['company', 'paint', 'setbuild']], ['07', ['company']]]) { const p = await open('date=2026-03-' + d, { w: 390 }); const s = await spans(p); assert.deepEqual(Object.keys(s).sort(), ids); assert.ok(Object.values(s).every(x => x.full)) } })

// now
const onTop = (p, sel) => p.evaluate(s => { const e = [...document.querySelectorAll(s)].find(M.shown); if (!e) return s + ' is not drawn'; const r = e.getBoundingClientRect(), D = e.closest('[data-testid=day]'); for (const x of [0.1, 0.5, 0.9]) { const hit = document.elementsFromPoint(r.left + r.width * x, Math.min(r.top + 4, (r.top + r.bottom) / 2)); if (hit.length && D.contains(hit[0]) || hit.includes(e)) return '' } return s + ' is out of view' }, sel)
test('[now] the line is at the time, in today only', async () => { const p = await open(); await nowIs(p, W1[3], 560); const [l] = await m.box(p, '[data-testid=now]'), d = (await m.box(p, '[data-testid=day]'))[3]; assert.ok(Math.abs(l[0] - d[0]) <= 3 && l[2] >= d[2] - 6) })
test('[now] the page opens with it in view', async () => { for (const [h, o] of [['', {}], ['', { h: 560 }], ['now=2026-03-05T04:30:00Z', {}], ['now=2026-03-06T04:40:00Z', {}], ['', { w: 390 }], ['now=2026-03-08T03:30:00Z', { w: 390, h: 640 }]]) assert.equal(await onTop(await open(h, o), '[data-testid=now]'), '', h + JSON.stringify(o)) })
test('[now] not in other weeks or days, and back with Today', async () => {
  const p = await open(); await btn(p, 'Next week').click(); await is(() => p.locator('[data-testid=now]').filter({ visible: true }).count(), 0); await btn(p, 'Today').click(); await is(() => p.locator('[data-testid=now]').count(), 1); assert.equal(await onTop(p, '[data-testid=now]'), '')
  assert.equal(await (await open('date=2026-03-04', { w: 390 })).locator('[data-testid=now]').filter({ visible: true }).count(), 0)
})
test('[now] other weeks open at their first timed event', async () => {
  const p = await open(); await btn(p, 'Next week').click(); await is(() => heading(p), '9 to 15 March 2026'); await is(() => onTop(p, '[data-id=w2a]'), '')
  assert.equal(await onTop(await open('date=2026-12-31', { h: 560 }), '[data-id=newyear]'), ''); assert.equal(await onTop(await open('date=2026-10-28'), '[data-id=gala]'), ''); assert.equal(await onTop(await open('date=2026-03-13', { w: 390, h: 560 }), '[data-id=w2b]'), '')
})
test('[now] its time and the hour labels stay apart', async () => {
  for (const [t, own, gone, kept] of [['14:05', '09:05', '09:00', '08:00'], ['14:55', '09:55', '10:00', '09:00'], ['14:30', '09:30', null, '10:00']]) {
    const p = await open(`now=2026-03-05T${t}:00Z`); await m.fits(p, own, BOXES)
    const text = await p.evaluate(s => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), out = []; let n; while ((n = w.nextNode())) if (/^\s*\d\d:\d\d\s*$/.test(n.data) && !n.parentElement.closest(s) && M.shown(n.parentElement)) out.push(n.data.trim()); return out }, BOXES)
    assert.ok(text.includes(own), own + ' missing'); assert.ok(text.includes(kept), kept + ' missing'); if (gone) assert.ok(!text.includes(gone), gone + ' shown')
  }
})
const marked = (p, accents, d) => p.evaluate(([a, d, s]) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; const c = document.createElement('canvas').getContext('2d'), hex = v => { c.fillStyle = v; return c.fillStyle }; while ((n = w.nextNode())) { const e = n.parentElement; if (n.data.trim().replace(/^\w{3} /, '') !== d || e.closest(s) || !M.shown(e)) continue; for (let x = e; x && x !== document.body; x = x.parentElement) if (a.includes(hex(getComputedStyle(x).backgroundColor))) return true; if (a.includes(hex(getComputedStyle(e).color))) return true } return false }, [accents, d, BOXES])
test('[now] today is marked in the accent, and follows now', async () => {
  const p = await open(); assert.equal(await marked(p, ['#5b3a8c'], '5'), true); assert.equal(await marked(p, ['#5b3a8c'], '4'), false)
  await p.evaluate(() => { location.hash = 'now=2026-03-05T04:30:00Z&theme=dark' }); await is(() => marked(p, ['#b79cf0'], '4'), true); assert.equal(await marked(p, ['#b79cf0'], '5'), false); await nowIs(p, W1[2], 1410)
  const q = await open('date=2026-03-03', { w: 390 }); assert.equal(await marked(q, ['#5b3a8c'], '5'), true)
})

// popover
test('[popover] says everything, as typed', async () => {
  const p = await open(); await ev(p, 'masks').click(); const t = (await pop(p).innerText()).replace(/[ \t]+/g, ' ')
  for (const s of ['Masks <em>dry</em> & fit 🎭', '10:15 to 11:45, Wednesday 4 March', 'Lasts 1 h 30 min', 'Workshop', 'Nadia Osei']) assert.ok(t.includes(s), s); assert.equal(await p.getByRole('dialog', { name: 'Masks <em>dry</em> & fit 🎭' }).count(), 1)
  await press(p, 'Escape'); await ev(p, 'budget').click(); assert.match(await pop(p).innerText(), /Second quarter\.\nThe roof comes first\./); await press(p, 'Escape'); await ev(p, 'closed').click(); assert.doesNotMatch(await pop(p).innerText(), /Lasts|undefined|null/); assert.match(await pop(p).innerText(), /all day, Tuesday 3 March/)
})
test('[popover] focus goes to Close and back to the event', async () => {
  const p = await open()
  for (const [id, key] of [['notes', 'Enter'], ['setbuild', 'Space'], ['tech', 'Enter']]) { await ev(p, id).focus(); await press(p, key); await is(() => at(p), 'Close'); assert.equal(await pop(p).count(), 1); await press(p, 'Escape'); await is(() => pop(p).count(), 0); assert.equal(await at(p), id) }
  await ev(p, 'lunch').click(); await is(() => at(p), 'Close'); await press(p, 'Enter'); await is(() => pop(p).count(), 0); assert.equal(await at(p), 'lunch'); await press(p, 'ArrowUp'); assert.equal(await at(p), 'sound')
})
for (const w of [768, 1280]) test(`[popover] ${w}: inside the window and beside its event`, async () => {
  const p = await open('', { w, h: 640 })
  for (const id of ['readthrough', 'dialect', 'agent', 'tech', 'festival', 'setbuild', 'company', 'matinee', 'openday', 'lockup', 'boiler', 'link']) {
    await ev(p, id).focus(); await press(p, 'Enter'); await is(() => at(p), 'Close'); await m.inWindow(p, 'dialog, [role=dialog]', id)
    const [[x, y, W, H]] = await m.box(p, 'dialog, [role=dialog]'), r = await ev(p, id).evaluate(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom] })
    assert.ok(Math.min(x + W, r[2]) - Math.max(x, r[0]) < 1.5 || Math.min(y + H, r[3]) - Math.max(y, r[1]) < 1.5, id + ' is covered'); await press(p, 'Escape')
  }
})
test('[popover] one at a time, and gone with a click elsewhere', async () => {
  const p = await open(); await ev(p, 'notes').click(); await ev(p, 'openday').click(); await is(() => pop(p).count(), 1); assert.equal(await p.getByRole('dialog', { name: 'Open day' }).count(), 1); await is(() => at(p), 'Close')
  await press(p, 'Escape'); assert.equal(await at(p), 'openday'); await ev(p, 'notes').click(); await p.getByRole('heading', { level: 1 }).click(); await is(() => pop(p).count(), 0)
})
test('[popover] gone with a change of week, day or kinds', async () => {
  const p = await open(); await ev(p, 'notes').click(); await btn(p, 'Next week').click(); await is(() => pop(p).count(), 0); await btn(p, 'Today').click(); await ev(p, 'notes').click(); await kind(p, 'Show').focus(); await press(p, 'Space'); await is(() => pop(p).count(), 0); assert.match(await at(p), /Show/)
  const q = await open('', { w: 390 }); await ev(q, 'notes').click(); await picker(q, 'Fri').focus(); await press(q, 'Enter'); await is(() => pop(q).count(), 0)
})
test('[popover] 320: the long one fits', async () => {
  const p = await open('date=2026-03-04', { w: 320, h: 568 }); await ev(p, 'link').click(); await is(() => at(p), 'Close'); await m.inWindow(p, 'dialog, [role=dialog]', 'popover'); await m.fits(p, 'popover', BOXES)
})

// keys
const walk = async (p, key, n) => { const out = []; for (let i = 0; i < n; i++) { await press(p, key); out.push(await at(p)) } return out }
const stopNow = p => p.evaluate(s => [...document.querySelectorAll(s)].filter(e => M.shown(e) && e.tabIndex >= 0).map(e => e.dataset.id), BOXES)
test('[keys] one tab stop, the first event of the week', async () => { const p = await open(); assert.deepEqual(await stopNow(p), ['festival']); await ev(p, 'scene2').focus(); await is(() => stopNow(p), ['scene2']); await press(p, 'Tab', 'Shift+Tab'); assert.equal(await at(p), 'scene2') })
test('[keys] Down goes through a day in order and stops', async () => {
  const p = await open(); await ev(p, 'closed').focus(); assert.deepEqual(await walk(p, 'ArrowDown', 10), ['focus', 'warmup', 'scene1', 'press', 'dialect', 'scene2', 'sound', 'lunch', 'school', 'school']); assert.deepEqual(await walk(p, 'ArrowUp', 3), ['lunch', 'sound', 'scene2'])
  await ev(p, 'boiler').focus(); assert.deepEqual(await walk(p, 'ArrowDown', 4), ['openday', 'lateset', 'lockup', 'lockup']); assert.deepEqual(await walk(p, 'ArrowUp', 4), ['lateset', 'openday', 'boiler', 'boiler'])
})
test('[keys] Left and Right go to the closest start', async () => {
  const p = await open(); await ev(p, 'fitting').focus(); assert.deepEqual(await walk(p, 'ArrowRight', 7), ['school', 'agent', 'notes', 'company', 'matinee', 'openday', 'openday'])
  await ev(p, 'budget').focus(); await press(p, 'ArrowRight'); assert.equal(await at(p), 'lunch'); await ev(p, 'setbuild').focus(); assert.deepEqual(await walk(p, 'ArrowLeft', 3), ['closed', 'festival', 'festival'])
  await ev(p, 'boiler').focus(); await press(p, 'ArrowLeft'); assert.equal(await at(p), 'matinee')
})
test('[keys] days without events are passed over', async () => {
  const p = await open('date=2026-03-10'); await ev(p, 'company').focus(); assert.deepEqual(await walk(p, 'ArrowRight', 3), ['w2a', 'w2b', 'w2b']); assert.deepEqual(await walk(p, 'ArrowLeft', 3), ['w2a', 'company', 'company'])
})
test('[keys] right to left, Left is the next day', async () => { const p = await open('dir=rtl&date=2026-03-10'); await ev(p, 'company').focus(); assert.deepEqual(await walk(p, 'ArrowRight', 1), ['company']); assert.deepEqual(await walk(p, 'ArrowLeft', 2), ['w2a', 'w2b']); assert.deepEqual(await walk(p, 'ArrowRight', 1), ['w2a']) })
test('[keys] Page Down and Page Up, to the heading when there is nothing', async () => {
  const p = await open(); await ev(p, 'tech').focus(); await press(p, 'PageDown'); await is(() => at(p), 'company'); assert.equal(await heading(p), '9 to 15 March 2026'); await press(p, 'PageDown'); await is(() => heading(p), '16 to 22 March 2026'); await is(() => at(p), '16 to 22 March 2026')
  const q = await open(); await ev(q, 'tech').focus(); await press(q, 'PageUp'); await is(() => at(q), 'w0'); await startInView(q, 'w0')
})
test('[keys] the tab stop comes back with its event', async () => {
  const p = await open(); await ev(p, 'budget').focus(); await kind(p, 'Meeting').click(); await is(() => stopNow(p), ['festival']); await kind(p, 'Meeting').click(); await is(() => stopNow(p), ['budget'])
  await btn(p, 'Next week').click(); await is(() => stopNow(p), ['company']); await btn(p, 'Previous week').click(); await is(() => stopNow(p), ['budget']); assert.equal(await at(p), 'Previous week')
})

// weeks
test('[weeks] headings', async () => { for (const [d, h] of [['2026-03-02', '2 to 8 March 2026'], ['2026-10-26', '26 October to 1 November 2026'], ['2027-01-02', '28 December 2026 to 3 January 2027'], ['2026-03-01', '23 February to 1 March 2026']]) assert.equal(await heading(await open('date=' + d, { tz: 'Pacific/Honolulu' })), h) })
test('[weeks] back, forward and today', async () => {
  const p = await open(); for (const [b, h] of [['Previous week', '23 February to 1 March 2026'], ['Previous week', '16 to 22 February 2026'], ['Today', '2 to 8 March 2026'], ['Next week', '9 to 15 March 2026'], ['Next week', '16 to 22 March 2026'], ['Today', '2 to 8 March 2026']]) { await btn(p, b).click(); await is(() => heading(p), h) }
})
test('[weeks] the status counts what is drawn, once each', async () => {
  const p = await open(); await btn(p, 'Next week').click(); await is(() => status(p), '3 events'); await btn(p, 'Next week').click(); await is(() => status(p), 'No events'); await btn(p, 'Today').click(); await is(() => status(p), '36 events'); assert.equal((await drawn(p)).length, 36)
  await kind(p, 'Rehearsal').click(); await is(() => status(p), '26 events'); await btn(p, 'Previous week').click(); await is(() => status(p), '1 event'); assert.equal(await p.locator('[role=status], output').count(), 1)
})
test('[weeks] kinds stay switched off from week to week', async () => {
  const p = await open(); await kind(p, 'Rehearsal').click(); await btn(p, 'Next week').click(); await is(() => drawn(p), ['company', 'w2b']); assert.equal(await kind(p, 'Rehearsal').getAttribute('aria-pressed'), 'false'); assert.equal(await kind(p, 'Build').getAttribute('aria-pressed'), 'true')
})
test('[weeks] an empty week says so, also when the kinds make it empty', async () => {
  const p = await open('date=2026-03-18'); const says = () => p.getByText('Nothing planned').filter({ visible: true }).count(); assert.equal(await says(), 1); await btn(p, 'Previous week').click(); await is(says, 0)
  for (const k of ['Rehearsal', 'Show', 'Meeting']) await kind(p, k).click(); await is(says, 1); assert.equal(await status(p), 'No events'); await kind(p, 'Show').click(); await is(says, 0)
})
test('[weeks] the hash moves the page without a reload', async () => {
  const p = await open('date=2026-11-01'); await p.evaluate(() => { window.same = 1; location.hash = 'date=2026-03-18&dir=rtl' }); await is(() => heading(p), '16 to 22 March 2026'); await p.evaluate(() => { location.hash = '' }); await is(() => heading(p), '2 to 8 March 2026')
  assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).direction), 'ltr'); assert.equal(await p.evaluate(() => window.same), 1); await p.evaluate(() => { location.hash = 'now=2026-12-31T20:00:00Z' }); await is(() => heading(p), '28 December 2026 to 3 January 2027')
})

// phone
const dayShown = p => layout(p).then(Object.keys)
const pressed = p => p.evaluate(() => [...document.querySelectorAll('[aria-label=Day] button[aria-pressed=true]')].map(b => b.innerText.trim().replace(/\s+/g, ' ')))
test('[phone] one day, and the picker to change it', async () => {
  const p = await open('', { w: 390 }); assert.deepEqual(await dayShown(p), [W1[3]]); assert.equal(await p.getByRole('group', { name: 'Day', exact: true }).getByRole('button').count(), 7); assert.deepEqual(await pressed(p), ['Thu 5'])
  await picker(p, /^Sat 7$/).click(); await is(() => dayShown(p), [W1[5]]); assert.deepEqual(await pressed(p), ['Sat 7']); assert.deepEqual(await drawn(p), ['company', 'matinee', 'party', 'repaint', 'strike']); assert.equal(await heading(p), '2 to 8 March 2026')
})
test('[phone] another week keeps the weekday, Today goes to today', async () => {
  const p = await open('date=2026-03-03', { w: 390 }); await btn(p, 'Next week').click(); await is(() => dayShown(p), ['2026-03-10']); assert.deepEqual(await pressed(p), ['Tue 10']); await btn(p, 'Previous week').click(); await btn(p, 'Previous week').click(); await is(() => dayShown(p), ['2026-02-24']); await btn(p, 'Today').click(); await is(() => dayShown(p), [W1[3]]); assert.equal(await onTop(p, '[data-testid=now]'), '')
})
test('[phone] arrows change the day in view', async () => {
  const p = await open('date=2026-03-11', { w: 390 }); await ev(p, 'w2a').focus(); await press(p, 'ArrowRight'); await is(() => at(p), 'company'); assert.deepEqual(await pressed(p), ['Thu 12']); await press(p, 'ArrowRight'); await is(() => at(p), 'w2b'); assert.deepEqual(await dayShown(p), ['2026-03-13'])
  await press(p, 'ArrowRight'); assert.equal(await at(p), 'w2b'); assert.deepEqual(await dayShown(p), ['2026-03-13']); assert.deepEqual(await stopNow(p), ['w2b'])
})
test('[phone] an event from the night before is there to reach', async () => { const p = await open('date=2026-03-07', { w: 390 }); await ev(p, 'company').focus(); assert.deepEqual(await walk(p, 'ArrowDown', 5), ['strike', 'matinee', 'party', 'repaint', 'repaint']) })
test('[phone] the status and the empty line are for the day', async () => {
  const p = await open('', { w: 390 }); await picker(p, 'Mon').click(); await is(() => status(p), '6 events'); await picker(p, 'Sat').click(); await is(() => status(p), '5 events'); await btn(p, 'Next week').click(); await is(() => status(p), 'No events'); assert.equal(await p.getByText('Nothing planned').filter({ visible: true }).count(), 1); await picker(p, 'Mon').click(); await is(() => status(p), '1 event')
})
test('[phone] the window can change size', async () => {
  const p = await open('date=2026-03-06', { w: 1280 }); assert.equal(await p.getByRole('group', { name: 'Day', exact: true }).count(), 0); await p.setViewportSize({ width: 390, height: 800 }); await is(() => dayShown(p), [W1[4]]); await picker(p, 'Sun').click(); await p.setViewportSize({ width: 800, height: 800 }); await is(() => dayShown(p), W1); assert.equal(await heading(p), '2 to 8 March 2026')
})

// fit
for (const w of [320, 768, 1280]) test(`[fit] ${w}: every day`, async () => {
  if (w > 767) { await m.fits(await open('', { w }), 'week', BOXES); await m.fits(await open('date=2026-12-30', { w }), 'long heading', BOXES) } else for (const d of ['2026-03-04', '2026-12-31']) await m.fits(await open('date=' + d, { w }), d, BOXES)
})
for (const w of [390, 1280]) test(`[fit] ${w} at 200% text`, async () => {
  const p = await open(w > 767 ? '' : 'date=2026-03-04', { w, zoom: true }); await m.fits(p, 'planner', BOXES); await ev(p, 'link').click(); await is(() => at(p), 'Close'); await m.fits(p, 'popover', BOXES); await m.inWindow(p, 'dialog, [role=dialog]', 'popover')
})
test('[fit] 320: an empty week', async () => { await m.fits(await open('date=2026-03-18', { w: 320 }), 'empty', BOXES) })
test('[fit] the title comes first and its first line is whole', async () => {
  for (const o of [{}, { w: 390, zoom: true }]) { const p = await open('date=2026-03-04', o); const bad = await p.evaluate(s => [...document.querySelectorAll(s)].filter(M.shown).flatMap(e => {
    const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode()) && !n.data.trim()); const t = FIXTURES.events.find(x => x.id === e.dataset.id).title; if (!n || !t.startsWith(n.data.trim().slice(0, 8))) return [e.dataset.id + ' does not start with its title']
    const g = document.createRange(); g.selectNodeContents(n); const r = g.getClientRects()[0], b = e.getBoundingClientRect(), slack = parseFloat(getComputedStyle(n.parentElement).fontSize) * 0.25; return r.top < b.top - slack || r.bottom > b.bottom + slack ? [e.dataset.id + ' title is cut'] : [] }), BOXES); assert.deepEqual(bad, []) }
})

// look
test('[look] light: tokens and contrast', async () => { const p = await open(); await m.onTokens(p, scale(LIGHT), 'light'); await m.readable(p, 'light'); assert.equal(await p.evaluate(() => { const b = getComputedStyle(document.body).backgroundColor; return b === 'rgba(0, 0, 0, 0)' ? getComputedStyle(document.documentElement).backgroundColor : b }), 'rgb(255, 255, 255)') })
test('[look] dark from the system: tokens and contrast, popover open', async () => { const p = await open('', { scheme: 'dark' }); await m.onTokens(p, scale(DARK), 'dark'); await m.readable(p, 'dark'); await ev(p, 'link').click(); await m.onTokens(p, scale(DARK), 'popover'); await m.readable(p, 'popover') })
test('[look] the hash wins over the system', async () => { const p = await open('theme=light', { scheme: 'dark' }); await ev(p, 'budget').click(); await m.onTokens(p, scale(LIGHT), 'light'); await m.onTokens(await open('theme=dark&date=2026-03-18'), scale(DARK), 'dark') })
test('[look] switches off, hovered buttons and events', async () => {
  for (const t of ['light', 'dark']) { const p = await open('theme=' + t), c = scale(t === 'dark' ? DARK : LIGHT); await kind(p, 'Show').click(); await m.readable(p, 'off and hover'); await kind(p, 'Build').hover(); await m.readable(p, 'on and hover'); await m.onTokens(p, c, 'kinds'); for (const l of [btn(p, 'Today'), ev(p, 'notes'), ev(p, 'setbuild')]) { await l.hover(); await m.readable(p, 'hover'); await m.onTokens(p, c, 'hover') } }
})
test('[look] 390: the day picker, today in view and not', async () => { for (const h of ['', 'date=2026-03-03', 'theme=dark', 'theme=dark&date=2026-03-03']) { const p = await open(h, { w: 390 }); await m.readable(p, h); await m.onTokens(p, scale(h.includes('dark') ? DARK : LIGHT), h); await picker(p, 'Thu').hover(); await m.readable(p, h + ' hover'); await picker(p, 'Mon').hover(); await m.readable(p, h + ' hover Mon') } })
test('[look] the focus outline', async () => {
  for (const [h, w, c] of [['', 1280, '#1f5fd6'], ['theme=dark', 390, '#8ab4ff']]) { const p = await open(h, { w }); let n = 0; for (let i = 0; i < 16; i++) { await press(p, 'Tab'); if (await p.evaluate(() => document.activeElement === document.body)) break; if (await p.evaluate(() => document.activeElement.matches('button'))) { n++; assert.equal(await m.ring(p, c), '') } } assert.ok(n >= 8, n + ' stops'); await ev(p, 'notes').focus(); await press(p, 'Enter'); await is(() => at(p), 'Close'); assert.equal(await m.ring(p, c), '') }
})

// reach
test('[reach] 390: 44 px for everything but events', async () => { const p = await open('', { w: 390, touch: true }); await m.bigEnough(p, 44, 'controls', BOXES); await ev(p, 'notes').click(); await is(() => at(p), 'Close'); await m.bigEnough(p, 44, 'popover', BOXES); await m.bigEnough(await open('', { w: 320, touch: true }), 44, '320', BOXES) })
test('[reach] 1280: 28 px, bars 24 px high', async () => { for (const w of [768, 1280]) { const p = await open('', { w }); await m.bigEnough(p, 28, 'controls', BOXES); for (const b of await m.box(p, '[data-testid=bar]')) assert.ok(b[3] >= 23.5, 'bar ' + b[3]) } })
test('[reach] the focused event is never under the day names', async () => {
  const p = await open('', { h: 560 }); await ev(p, 'lockup').focus(); await press(p, 'ArrowUp'); await startInView(p, 'up'); for (const k of ['ArrowUp', 'ArrowUp', 'ArrowLeft', 'ArrowUp', 'ArrowLeft', 'ArrowLeft', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown']) { await press(p, k); await startInView(p, k) }
})
test('[reach] 390: the same with one day', async () => {
  const p = await open('date=2026-03-07', { w: 390, h: 640 }); await ev(p, 'company').focus(); for (const k of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp']) { await press(p, k); await startInView(p, k + ' ' + await at(p)) }
})
test('[reach] back from the popover the event is still in view', async () => { const p = await open('', { h: 560 }); await ev(p, 'tech').focus(); await press(p, 'ArrowRight', 'ArrowRight', 'Enter'); await is(() => at(p), 'Close'); await press(p, 'Escape'); await is(() => at(p), 'party'); await startInView(p, 'party') })
test('[reach] day names and strip stay in view', async () => { const p = await open('', { h: 640 }); await ev(p, 'lockup').focus(); await press(p, 'ArrowUp', 'ArrowDown'); await m.inWindow(p, '[data-testid=bar]', 'strip'); assert.ok(await p.evaluate(() => [...document.querySelectorAll('[data-testid=bar]')].every(b => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) }))) })

// modes
const flip = async (hash, w, sel) => { const [a, b] = [await m.box(await open(hash, { w }), sel), await m.box(await open(hash + '&dir=rtl', { w }), sel)]; assert.ok(a.length > 0); m.near(b, m.mirror(a, w), 2, sel) }
test('[modes] rtl: the week is mirrored', async () => { await flip('date=2026-03-05', 1280, '[data-testid=day], [data-testid=event], [data-testid=bar], button'); await flip('date=2026-03-04', 390, '[data-testid=day], [data-testid=event], [data-testid=bar], button') })
test('[modes] rtl: popover beside its event, text fits', async () => { const p = await open('dir=rtl'); for (const id of ['readthrough', 'openday']) { await ev(p, id).focus(); await press(p, 'Enter'); await m.inWindow(p, 'dialog, [role=dialog]', id); const [[x, , W]] = await m.box(p, 'dialog, [role=dialog]'), r = await ev(p, id).boundingBox(); assert.ok(x >= r.x + r.width - 1.5 || x + W <= r.x + 1.5, id); await press(p, 'Escape') } await m.fits(p, 'rtl', BOXES) })
const strips = async (p, c, d) => m.pixelDiff(await p.screenshot({ clip: c }), await p.screenshot({ clip: d }))
test('[modes] forced colors: the now line and event edges', async () => {
  const p = await open('now=2026-03-05T12:20:00Z', { forced: true }); await p.mouse.move(600, 5); const [[x, y, w, h]] = await m.box(p, '[data-testid=now]'), mid = Math.round(y + h / 2), c = { x: Math.round(x + w / 2), y: mid - 2, width: 40, height: 4 }; assert.ok(await strips(p, c, { ...c, y: mid - 14 }) >= 40, 'line')
  await ev(p, 'school').scrollIntoViewIfNeeded(); const [[a, b, e, f]] = await m.box(p, '[data-id=school]'), g = { x: Math.round(a + e / 2), y: Math.round(b + f) - 3, width: 30, height: 6 }; assert.ok(await strips(p, g, { ...g, y: g.y - 12 }) >= 30, 'edge')
})
test('[modes] forced colors: pressed kinds, the day in view and today', async () => {
  const shot = async (p, l) => { await p.mouse.move(380, 830); return l.screenshot() }
  const p = await open('date=2026-03-03', { w: 390, forced: true }), a = await shot(p, kind(p, 'Build')), d = await shot(p, picker(p, 'Wed')), t = await shot(p, picker(p, 'Thu')); await kind(p, 'Build').click(); await p.evaluate(() => document.activeElement.blur()); assert.ok(await m.pixelDiff(a, await shot(p, kind(p, 'Build'))) > 15, 'kind')
  await picker(p, 'Wed').click(); await p.evaluate(() => document.activeElement.blur()); assert.ok(await m.pixelDiff(d, await shot(p, picker(p, 'Wed'))) > 15, 'day')
  const q = await open('date=2026-03-03&now=2026-03-06T15:00:00Z', { w: 390, forced: true }); assert.ok(await m.pixelDiff(t, await shot(q, picker(q, 'Thu'))) > 8, 'today')
})
test('[modes] motion', async () => {
  const moving = p => p.evaluate(() => document.getAnimations().filter(a => a.effect.getComputedTiming().activeDuration > 20 && a.playState === 'running').length)
  const p = await open(); await ev(p, 'notes').hover(); assert.equal(await moving(p), 0); await ev(p, 'notes').click(); assert.equal(await moving(p), 0); await btn(p, 'Next week').click(); assert.equal(await moving(p), 0)
  const q = await open('', { motion: true }); await ev(q, 'notes').click(); assert.deepEqual(await q.evaluate(() => [...document.querySelectorAll('body *')].flatMap(e => { const s = getComputedStyle(e), n = v => Math.max(...v.split(',').map(x => parseFloat(x) * (x.includes('ms') ? 1 : 1000))); return n(s.transitionDuration) > 200 || (s.animationName !== 'none' && n(s.animationDuration) > 200) ? [e.className] : [] })), [])
})
