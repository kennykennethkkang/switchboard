// Opens the page in headless Chromium and measures what is on screen.
import assert from 'node:assert/strict'
import path from 'node:path'
import { after } from 'node:test'
import { pathToFileURL } from 'node:url'

const { deps, launch } = await import(pathToFileURL(process.env.UI_CHECK).href)
const { pw, PNG } = await deps()
let browser
after(async () => (await browser)?.close())
export const sleep = ms => new Promise(r => setTimeout(r, ms))

export async function open(hash = '', o = {}) {
  browser ??= launch(pw, 'chromium')
  const w = o.w ?? 1280
  const ctx = await (await browser).newContext({
    viewport: { width: w, height: o.h ?? (w < 900 ? 844 : 800) }, colorScheme: o.scheme ?? 'light', hasTouch: !!o.touch,
    reducedMotion: o.motion ? 'no-preference' : 'reduce', forcedColors: o.forced ? 'active' : 'none', timezoneId: o.tz ?? 'UTC', locale: 'en-US' })
  ctx.setDefaultTimeout(2500)
  ctx.setDefaultNavigationTimeout(20000)
  const page = await ctx.newPage()
  if (o.zoom) await (await ctx.newCDPSession(page)).send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } })
  if (o.clock) await page.clock.install({ time: new Date('2026-03-10T10:00:00Z') })
  await page.addInitScript(inPage)
  await page.goto(pathToFileURL(path.resolve('index.html')).href + (hash && '#' + hash))
  return page
}

// waits for a value to settle, then compares it
export async function is(get, want, msg, ms = 1200) {
  const end = Date.now() + ms
  let got
  do {
    got = await get()
    try { assert.deepEqual(got, want); return } catch {}
    await sleep(30)
  } while (Date.now() < end)
  assert.deepEqual(got, want, msg)
}

const settle = page => page.evaluate(async () => {
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  await Promise.all(document.getAnimations().filter(a => a.effect?.getComputedTiming().endTime < 1000).map(a => a.finished.catch(() => {})))
})
const none = (list, what) => assert.equal(list.length, 0, `${what}: ${list.slice(0, 6).join(' | ')}${list.length > 6 ? ` (+${list.length - 6})` : ''}`)
// cut: subjects that may end in an ellipsis inside their row, or a selector for boxes whose text may be cut by the edge
export async function fits(page, what, cut = []) { await settle(page); none(await page.evaluate(c => M.fit(c), cut), what) }
export async function readable(page, what) { await settle(page); none(await page.evaluate(() => M.contrast()), what) }
export async function onTokens(page, tokens, what) { await settle(page); none(await page.evaluate(t => M.tokens(t), tokens), what) }
export async function bigEnough(page, min, what, skip) { await settle(page); none(await page.evaluate(([m, s]) => M.targets(m, s), [min, skip]), what) }
export async function inWindow(page, selector, what) {
  await settle(page)
  const bad = await page.evaluate(s => {
    const els = [...document.querySelectorAll(s)].filter(M.shown)
    if (!els.length) return ['nothing shown for ' + s]
    return els.map(e => e.getBoundingClientRect()).filter(r => r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1).map(r => JSON.stringify(r))
  }, selector)
  none(bad, what)
}
export const uncovered = async (page, what, selector) => { await settle(page); none(await page.evaluate(s => M.covered(s ? document.querySelector(s) : document.activeElement), selector), what) }
export const ring = (page, color) => page.evaluate(c => M.ring(c), color)
export const box = (page, selector) => page.evaluate(s => [...document.querySelectorAll(s)].filter(M.shown).map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height] }), selector)
export const near = (a, b, tol, what) => {
  assert.equal(a.length, b.length, what + ': count')
  a.forEach((r, i) => r.forEach((v, j) => assert.ok(Math.abs(v - b[i][j]) <= tol, `${what} #${i}: ${r.map(Math.round)} against ${b[i].map(Math.round)}`)))
}
export const mirror = (rects, w) => rects.map(([x, y, rw, h]) => [w - x - rw, y, rw, h])
export async function pixelDiff(a, b) {
  const [x, y] = [PNG.sync.read(a), PNG.sync.read(b)]
  if (x.width !== y.width || x.height !== y.height) return Infinity
  let n = 0
  for (let i = 0; i < x.data.length; i += 4) if (Math.abs(x.data[i] - y.data[i]) + Math.abs(x.data[i + 1] - y.data[i + 1]) + Math.abs(x.data[i + 2] - y.data[i + 2]) > 90) n++
  return n
}
export const heard = page => page.evaluate(() => M.said)
export const forget = page => page.evaluate(() => { M.said = [] })

function inPage() {
  const M = window.M = { said: [] }
  let last
  new MutationObserver(() => {
    const t = document.querySelector('[role=status]')?.textContent.trim().replace(/\s+/g, ' ')
    if (t && t !== last) M.said.push(t)
    last = t
  }).observe(document, { childList: true, subtree: true, characterData: true })

  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const cache = {}
  const rgba = c => cache[c] ??= (() => {
    ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1)
    const d = ctx.getImageData(0, 0, 1, 1).data
    return [d[0], d[1], d[2], d[3] / 255]
  })()
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1)
  const lum = c => { const [r, g, b] = c.map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const ratio = (a, b) => { const x = lum(a) + 0.05, y = lum(b) + 0.05; return Math.max(x, y) / Math.min(x, y) }
  const up = function* (e) { for (; e; e = e.parentElement) yield e }
  const hiddenBox = e => { for (const a of up(e)) { const s = getComputedStyle(a), r = a.getBoundingClientRect(); if ((s.clip !== 'auto' && s.position === 'absolute') || /inset\((50|100)%/.test(s.clipPath) || (r.width <= 1.5 && r.height <= 1.5 && s.overflow !== 'visible')) return true } return false }
  M.shown = e => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !hiddenBox(e) && e.getBoundingClientRect().width > 0
  const layer = () => [...document.querySelectorAll('dialog')].filter(d => d.matches(':modal')).at(-1) || [...document.querySelectorAll('[role=dialog][aria-modal=true]')].filter(M.shown).at(-1)
    || document.body
  const inLayer = e => { const l = layer(); return l === document.body || l.contains(e) || !!e.closest('[role=menu]') }
  const name = e => e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : '') + (e.dataset.id ? '#' + e.dataset.id : '')

  function texts() {
    const out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const e = n.parentElement
      if (!n.data.trim() || /^(SCRIPT|STYLE|TITLE|NOSCRIPT|OPTION)$/.test(e.tagName) || e.closest('svg') || !inLayer(e) || !M.shown(e)) continue
      const range = document.createRange(); range.selectNodeContents(n)
      const size = parseFloat(getComputedStyle(e).fontSize)
      let rects = [...range.getClientRects()].filter(r => r.width > 0.5).map(r => ({ l: r.left, t: r.top, r: r.right, b: r.bottom }))
      out.push({ n, e, size, text: n.data.trim(), rects })
    }
    return out
  }
  const backdrop = e => {
    const stack = []
    for (const a of up(e)) { const c = rgba(getComputedStyle(a).backgroundColor); if (c[3]) stack.push(c); if (c[3] === 1) break }
    let bg = rgba(getComputedStyle(document.documentElement).backgroundColor)
    if (bg[3] < 1) bg = over(bg, rgba('Canvas'))
    for (const c of stack.reverse()) bg = over(c, bg)
    return bg
  }
  const onScreen = r => r.b > 0 && r.t < innerHeight && r.r > 0 && r.l < innerWidth

  M.contrast = () => {
    const bad = []
    const test = (e, color, text) => {
      let o = 1
      for (const a of up(e)) o *= +getComputedStyle(a).opacity
      const bg = backdrop(e), c = rgba(color), v = ratio(over([c[0], c[1], c[2], c[3] * o], bg), bg)
      if (v < 4.45) bad.push(`"${text.slice(0, 24)}" in ${name(e)} ${v.toFixed(2)}`)
    }
    for (const t of texts()) test(t.e, getComputedStyle(t.e).color, t.text)
    for (const i of document.querySelectorAll('input:not([type=checkbox],[type=radio]),textarea')) {
      if (!M.shown(i) || !inLayer(i)) continue
      if (i.value) test(i, getComputedStyle(i).color, i.value)
      else if (i.placeholder) { const s = getComputedStyle(i, '::placeholder'), c = rgba(s.color); test(i, `rgb(${c[0]} ${c[1]} ${c[2]} / ${c[3] * s.opacity})`, i.placeholder) }
      const s = getComputedStyle(i), outer = backdrop(i.parentElement)
      const edge = Math.max(ratio(backdrop(i), outer), parseFloat(s.borderBottomWidth) > 0 ? ratio(over(rgba(s.borderBottomColor), outer), outer) : 0)
      if (edge < 2.95) bad.push(`edge of ${name(i)} ${edge.toFixed(2)}`)
    }
    return bad
  }

  M.fit = cut => {
    const bad = [], list = texts(), W = document.documentElement.clientWidth
    if (document.documentElement.scrollWidth > W + 1) bad.push(`page is ${document.documentElement.scrollWidth} wide in ${W}`)
    for (const e of document.querySelectorAll('body, body *')) {
      if (e.scrollWidth <= e.clientWidth + 1 || !e.clientWidth || !inLayer(e) || !M.shown(e) || e.tagName === 'INPUT') continue
      if (/auto|scroll/.test(getComputedStyle(e).overflowX)) bad.push(`${name(e)} scrolls sideways ${e.scrollWidth} in ${e.clientWidth}`)
    }
    for (const t of list) {
      const slack = t.size * 0.3, mayCut = typeof cut === 'string' ? t.e.closest(cut) : cut.includes(t.text) && t.e.closest('[role=option]')
      const label = `"${t.text.slice(0, 28)}" in ${name(t.e)}`
      let why = ''
      for (const a of up(t.e)) {
        const s = getComputedStyle(a), b = a.getBoundingClientRect(), x = s.overflowX !== 'visible', y = s.overflowY
        if (x && !mayCut && t.rects.some(r => r.r > b.right + 1.5 || r.l < b.left - 1.5)) why ||= 'cut at the side'
        if (/hidden|clip/.test(y) && !mayCut && t.rects.some(r => r.b > b.bottom + slack || r.t < b.top - slack) && !scrolledOut(t, a)) why ||= 'cut at the bottom'
        if (!mayCut && s.textOverflow === 'ellipsis' && x && a.scrollWidth > a.clientWidth + 1) why ||= 'ends in an ellipsis'
        if (/auto|scroll/.test(y)) t.rects = t.rects.map(r => ({ ...r, t: Math.max(r.t, b.top), b: Math.min(r.b, b.bottom) })).filter(r => r.b > r.t)
        if (mayCut && x) t.rects = t.rects.map(r => ({ l: Math.max(r.l, b.left), r: Math.min(r.r, b.right), t: Math.max(r.t, b.top), b: Math.min(r.b, b.bottom) })).filter(r => r.b > r.t && r.r > r.l)
      }
      const own = t.e.closest('button, a, [role=option], [role=menuitem], [role=menu], dialog, [role=dialog], [data-testid=toast]')
      if (own && !mayCut) { const b = own.getBoundingClientRect(); if (t.rects.some(r => r.l < b.left - 1.5 || r.r > b.right + 1.5 || (r.b > b.bottom + slack && !/auto|scroll/.test(getComputedStyle(own).overflowY)))) why ||= 'runs out of its ' + name(own) }
      if (t.rects.some(r => r.l < -1.5 || r.r > W + 1.5)) why ||= 'runs off the page'
      if (why) bad.push(`${label} ${why}`)
    }
    const flat = list.flatMap(t => t.rects.filter(onScreen).map(r => { const d = (r.b - r.t) * 0.15; return { e: t.e, text: t.text, l: r.l, r: r.r, t: r.t + d, b: r.b - d } })).sort((a, b) => a.t - b.t)
    const solid = e => rgba(getComputedStyle(e).backgroundColor)[3] > 0.98
    for (let i = 0; i < flat.length; i++) for (let j = i + 1; j < flat.length && flat[j].t < flat[i].b; j++) {
      const a = flat[i], b = flat[j]
      const l = Math.max(a.l, b.l), r = Math.min(a.r, b.r), t = Math.max(a.t, b.t), y = Math.min(a.b, b.b)
      if (a.e === b.e || r - l < 2 || y - t < 3) continue
      const hit = document.elementsFromPoint((l + r) / 2, (t + y) / 2), ia = hit.indexOf(a.e), ib = hit.indexOf(b.e)
      const [hi, lo] = (ia < ib && ia >= 0) || ib < 0 ? [a, b] : [b, a]
      const end = hit.indexOf(lo.e)
      if (hit.slice(0, end < 0 ? hit.length : end).some(e => !e.contains(lo.e) && solid(e))) continue
      bad.push(`"${hi.text.slice(0, 20)}" over "${lo.text.slice(0, 20)}"`)
    }
    return bad
  }
  // text scrolled away inside a scroller is not cut
  const scrolledOut = (t, a) => { for (const e of up(t.e)) { if (e === a) return false; if (/auto|scroll/.test(getComputedStyle(e).overflowY)) return true } return false }

  M.tokens = ({ colors, space, radius, sizes }) => {
    const bad = new Set(), ok = new Set(colors.map(c => rgba(c).slice(0, 3).join())), near = (v, set) => set.some(s => Math.abs(s - v) < 0.2)
    const color = (e, prop, c) => { const v = rgba(c); if (v[3] && (v[3] < 0.99 || !ok.has(v.slice(0, 3).join()))) bad.add(`${name(e)} ${prop} ${c}`) }
    for (const e of [document.documentElement, ...document.querySelectorAll('body, body *')]) {
      if (/^(SCRIPT|STYLE|TEMPLATE|BR|WBR|OPTION)$/.test(e.tagName) || e.closest('defs') || (e !== document.documentElement && (!M.shown(e) || !inLayer(e)))) continue
      const svg = e.closest('svg'), kinds = svg ? [null] : [null, '::before', '::after']
      for (const k of kinds) {
        const s = getComputedStyle(e, k)
        if (k && (s.content === 'none' || s.content === 'normal' || s.display === 'none')) continue
        const text = k ? s.content !== '""' : [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)
        if (svg) {
          if (e instanceof SVGGeometryElement) { if (s.fill !== 'none') color(e, 'fill', s.fill); if (s.stroke !== 'none') color(e, 'stroke', s.stroke) }
          continue
        }
        if (text) { color(e, 'color', s.color); if (!near(parseFloat(s.fontSize), sizes)) bad.add(`${name(e)} font-size ${s.fontSize}`) }
        color(e, 'background', s.backgroundColor)
        for (const d of ['Top', 'Right', 'Bottom', 'Left']) {
          if (parseFloat(s[`border${d}Width`]) > 0 && !/none|hidden/.test(s[`border${d}Style`])) color(e, 'border', s[`border${d}Color`])
          if (!near(parseFloat(s['padding' + d]), space)) bad.add(`${name(e)} padding ${s['padding' + d]}`)
        }
        for (const g of ['rowGap', 'columnGap']) if (s[g] !== 'normal' && !near(parseFloat(s[g]), space)) bad.add(`${name(e)} gap ${s[g]}`)
        for (const c of ['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight']) { const v = s[`border${c}Radius`]; if (v.includes('%') || !v.split(' ').every(x => near(parseFloat(x), radius))) bad.add(`${name(e)} radius ${v}`) }
        if (s.boxShadow !== 'none') bad.add(`${name(e)} shadow`)
        if (s.backgroundImage.includes('gradient')) bad.add(`${name(e)} gradient`)
      }
    }
    return [...bad]
  }

  M.targets = (min, skip) => [...document.querySelectorAll('button, a[href], input, select, summary, [role=option], [role=menuitem], [data-testid=check]')]
    .filter(e => M.shown(e) && inLayer(e) && !(skip && e.matches(skip)))
    .map(e => { const l = /^(checkbox|radio)$/.test(e.type) && e.closest('label') || e, r = l.getBoundingClientRect(); return [e, r.width, r.height] })
    .filter(([, w, h]) => w < min - 0.5 || h < min - 0.5).map(([e, w, h]) => `${name(e)} "${(e.getAttribute('aria-label') || e.textContent).trim().slice(0, 16)}" ${w.toFixed(0)}x${h.toFixed(0)}`)

  M.covered = e => {
    if (!e || e === document.body) return ['no element has focus']
    const r = e.getBoundingClientRect(), bad = []
    if (r.top < -1 || r.left < -1 || r.bottom > innerHeight + 1 || r.right > innerWidth + 1) bad.push(`${name(e)} is partly outside the window`)
    for (const [x, y] of [[0.5, 0.5], [0.05, 0], [0.95, 0], [0.05, 1], [0.95, 1]]) {
      const px = r.left + r.width * x, py = r.top + 3 + (r.height - 6) * y, hit = document.elementFromPoint(px, py)
      if (!hit || !(e.contains(hit) || hit.contains(e))) bad.push(`${name(e)} is under ${hit ? name(hit) : 'nothing'}`)
      else if (hit.contains(e) && hit !== e) bad.push(`${name(e)} is clipped by ${name(hit)}`)
    }
    return bad
  }
  M.ring = color => {
    const e = document.activeElement, s = getComputedStyle(e)
    return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 && rgba(s.outlineColor).join() === rgba(color).join() ? '' : `${name(e)} outline ${s.outline}`
  }
}
