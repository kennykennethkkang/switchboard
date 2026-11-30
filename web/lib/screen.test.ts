/** The Screen tab's fetches and its poll: once a second while visible, backing off when there is no screen. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fitScale, inputsOf, KEY_LABELS, MAIN_KEYS, typer, loadScreen, pollScreen, readable, sendKeys, type Screen } from './screen'

const SCREEN: Screen = { cols: 80, rows: 24, text: 'hi', running: true, at: 1, typing: false }
const settle = () => new Promise<void>(r => setImmediate(r))

// A clock the test turns by hand: the timer waits and what each asked for.
function clock() {
  const q: Array<{ f: () => void; ms: number; id: number }> = []
  let n = 0
  return {
    q,
    timers: { set: (f: () => void, ms: number) => { q.push({ f, ms, id: ++n }); return n }, clear: (h: unknown) => { const i = q.findIndex(x => x.id === h); if (i >= 0) q.splice(i, 1) } },
    async tick() { const x = q.shift()!; x.f(); await settle(); return x.ms },
  }
}

function setup(results: Array<Screen | null | string>, visible?: () => boolean) {
  const c = clock(), seen: Array<Screen | null | string> = []
  let calls = 0
  const stop = pollScreen({ load: async () => results[Math.min(calls++, results.length - 1)], onScreen: r => { seen.push(r) }, visible, timers: c.timers })
  return { c, seen, stop, calls: () => calls }
}

test('pollScreen: loads at once, then every second while screens come back', async () => {
  const { c, seen, stop } = setup([SCREEN])
  await settle()
  assert.deepEqual(seen, [SCREEN])
  assert.equal(c.q[0].ms, 1000)
  await c.tick(); await c.tick()
  assert.equal(seen.length, 3)
  assert.equal(c.q[0].ms, 1000)
  stop()
})

test('pollScreen: does not load while hidden, and goes on once visible', async () => {
  let shown = false
  const { c, seen, stop, calls } = setup([SCREEN], () => shown)
  await settle()
  await c.tick(); await c.tick()
  assert.deepEqual([calls(), seen.length], [0, 0])
  shown = true
  await c.tick()
  assert.deepEqual([calls(), seen.length], [1, 1])
  stop()
})

test('pollScreen: backs off on no screen and on an error, then resets after a good read', async () => {
  const { c, seen, stop } = setup([null, null, 'Cannot reach the Mac.', SCREEN, null])
  await settle()
  const waits = [c.q[0].ms]
  for (let i = 0; i < 4; i++) waits.push(await c.tick() && c.q[0].ms)
  assert.deepEqual(waits, [2000, 4000, 8000, 1000, 2000])
  assert.deepEqual(seen, [null, null, 'Cannot reach the Mac.', SCREEN, null])
  stop()
})

test('pollScreen: the wait stops growing at 15 seconds', async () => {
  const { c, stop } = setup([null])
  await settle()
  let ms = 0
  for (let i = 0; i < 8; i++) { await c.tick(); ms = c.q[0].ms }
  assert.equal(ms, 15_000)
  stop()
})

test('pollScreen: stopping clears the timer and drops a read still in flight', async () => {
  const c = clock(), seen: unknown[] = []
  let release: (s: Screen) => void = () => {}
  const stop = pollScreen({ load: () => new Promise<Screen>(r => { release = r }), onScreen: r => { seen.push(r) }, timers: c.timers })
  stop()
  release(SCREEN)
  await settle()
  assert.deepEqual([seen, c.q.length], [[], 0])
  const again = setup([SCREEN])
  await settle()
  again.stop()
  assert.equal(again.c.q.length, 0)
})

test('loadScreen: asks for the colored screen, with the page header and no cache', async () => {
  const urls: string[] = [], inits: RequestInit[] = []
  const f = (async (u: string, init: RequestInit) => { urls.push(u); inits.push(init); return new Response(JSON.stringify(SCREEN)) }) as unknown as typeof fetch
  assert.deepEqual(await loadScreen('s 1', f), SCREEN)
  assert.deepEqual(urls, ['/hub/chat/screen?session=s+1&ansi=1'])
  assert.deepEqual(inits[0], { headers: { 'X-Switchboard': '1' }, cache: 'no-store' })
})

test('loadScreen: null for no screen, the reason for anything else', async () => {
  const reply = (status: number) => (async () => new Response('', { status })) as unknown as typeof fetch
  assert.equal(await loadScreen('s', reply(404)), null)
  assert.match(String(await loadScreen('s', reply(403))), /signed out/)
  assert.match(String(await loadScreen('s', reply(502))), /No editor window/)
  assert.match(String(await loadScreen('s', (async () => { throw new Error('down') }) as unknown as typeof fetch)), /Cannot reach the Mac/)
})

test('sendKeys: posts the chat with the text or the key, undefined when sent', async () => {
  const sent: Array<{ url: string; init: RequestInit }> = []
  const f = (async (url: string, init: RequestInit) => { sent.push({ url, init }); return new Response(null, { status: 204 }) }) as unknown as typeof fetch
  assert.equal(await sendKeys('s1', { text: 'go' }, f), undefined)
  assert.equal(await sendKeys('s1', { key: 'esc' }, f), undefined)
  assert.deepEqual(sent.map(s => [s.url, s.init.method, s.init.body]), [['/hub/chat/keys', 'POST', '{"session":"s1","text":"go"}'], ['/hub/chat/keys', 'POST', '{"session":"s1","key":"esc"}']])
  assert.deepEqual(sent[0].init.headers, { 'X-Switchboard': '1', 'Content-Type': 'application/json' })
})

test('sendKeys: says what the Mac said when it refused, else why it could not reach it', async () => {
  const refuse = (status: number, body: string) => (async () => new Response(body, { status })) as unknown as typeof fetch
  assert.equal(await sendKeys('s1', { key: 'tab' }, refuse(403, 'Typing from here is off.')), 'Typing from here is off.')
  assert.equal(await sendKeys('s1', { key: 'tab' }, refuse(409, 'claude or codex is not what runs in that terminal now')), 'claude or codex is not what runs in that terminal now')
  assert.match(String(await sendKeys('s1', { key: 'tab' }, refuse(502, ''))), /No editor window/)
  assert.match(String(await sendKeys('s1', { key: 'tab' }, (async () => { throw new Error('down') }) as unknown as typeof fetch)), /Cannot reach the Mac/)
})

test('fitScale: fits the width, but text stays between 11px and 14px', () => {
  assert.deepEqual([fitScale(600, 600), fitScale(390, 722), fitScale(2000, 722)].map(k => +(k * 12).toFixed(2)), [12, 11, 14])
})

test('KEY_LABELS: every key the Mac allows has a button label and a spoken name', () => {
  assert.deepEqual(Object.keys(KEY_LABELS).sort(), ['backspace', 'ctrl-a', 'ctrl-b', 'ctrl-c', 'ctrl-d', 'ctrl-e', 'ctrl-g', 'ctrl-k', 'ctrl-l', 'ctrl-o', 'ctrl-r', 'ctrl-t', 'ctrl-u', 'ctrl-w',
    'delete', 'down', 'end', 'enter', 'esc', 'home', 'left', 'newline', 'pagedown', 'pageup', 'right', 'shift-tab', 'tab', 'up'])
  for (const k of MAIN_KEYS) assert.ok(KEY_LABELS[k], k)
  for (const [short, name] of Object.values(KEY_LABELS)) assert.ok(short && name)
})

test('readable: drops box frames and side bars, keeps every word and the tree marks', () => {
  const screen = [
    '╭──────────────────────────────╮',
    '│ ✻ Claude Code      ~/demo-app│',
    '╰──────────────────────────────╯',
    '',
    '> fix the failing checkout test',
    '  ⎿  Read 1 file',
    '',
    '',
    '',
    '● Edit(src/cart.ts) +12 -3',
    '──────────────────────────────── Chat name ─',
    'cost                tokens       agent time',
    '│ >                              │',
  ].join('\n')
  assert.equal(readable(screen), [
    '✻ Claude Code  ~/demo-app',
    '',
    '> fix the failing checkout test',
    '  ⎿  Read 1 file',
    '',
    '● Edit(src/cart.ts) +12 -3',
    'Chat name',
    'cost  tokens  agent time',
    '>',
  ].join('\n'))
  assert.equal(readable(''), '')
})

test('inputsOf: keys typed into the terminal become the inputs the Mac takes', () => {
  assert.deepEqual(inputsOf('\r'), [{ key: 'enter' }])
  assert.deepEqual(inputsOf('h'), [{ text: 'h' }])
  assert.deepEqual(inputsOf('\x7f'), [{ key: 'backspace' }])
  assert.deepEqual(inputsOf('\x1b[A'), [{ key: 'up' }])
  assert.deepEqual(inputsOf('\x1bOB'), [{ key: 'down' }])
  assert.deepEqual(inputsOf('\x1b[Z'), [{ key: 'shift-tab' }])
  assert.deepEqual(inputsOf('\x1b'), [{ key: 'esc' }])
  assert.deepEqual(inputsOf('\x1b\r'), [{ key: 'newline' }])
  assert.deepEqual(inputsOf('\x03'), [{ key: 'ctrl-c' }])
  assert.deepEqual(inputsOf('\x0f'), [{ key: 'ctrl-o' }])
  assert.deepEqual(inputsOf('\x1a'), [])
  assert.deepEqual(inputsOf('\x1b[15~'), [])
  assert.deepEqual(inputsOf('\x1b[15~x\x1bOP'), [{ text: 'x' }])
  assert.deepEqual(inputsOf('\x1bX'), [])
})

test('inputsOf: a paste keeps its line breaks as new lines, not Enter', () => {
  assert.deepEqual(inputsOf('one\rtwo\r\nthree'), [{ text: 'one' }, { key: 'newline' }, { text: 'two' }, { key: 'newline' }, { text: 'three' }])
  assert.deepEqual(inputsOf('\x1b[200~a\tb\x1b[201~'), [{ text: 'a' }, { key: 'tab' }, { text: 'b' }])
  assert.deepEqual(inputsOf('naïve 日本 🙂'), [{ text: 'naïve 日本 🙂' }])
})

test('typer: sends in order, merges text that waits, drops the rest after a refusal', async () => {
  const sent: unknown[] = []
  let open: (() => void) | undefined
  const send = (i: unknown) => new Promise<boolean>(done => { sent.push(i); open = () => done(!(typeof i === 'object' && i && 'key' in i && i.key === 'esc')) })
  const type = typer(send as never)
  const p = type([{ text: 'a' }])
  void type([{ text: 'b' }]); void type([{ text: 'c' }, { key: 'enter' }])
  while (sent.length < 3) { open?.(); await new Promise(r => setTimeout(r, 0)) }
  open?.(); await p
  assert.deepEqual(sent, [{ text: 'a' }, { text: 'bc' }, { key: 'enter' }])
  sent.length = 0
  const big = type([{ text: '🙂'.repeat(1500) }])
  while (sent.length < 2) { open?.(); await new Promise(r => setTimeout(r, 0)) }
  open?.(); await big
  assert.deepEqual(sent.map(i => (i as { text: string }).text.length), [2000, 1000])
  sent.length = 0
  const q = type([{ key: 'esc' }]); void type([{ text: 'lost' }])
  open?.(); await q
  assert.deepEqual(sent, [{ key: 'esc' }])
})
