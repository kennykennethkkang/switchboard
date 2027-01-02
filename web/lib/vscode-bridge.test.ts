import { test } from 'node:test'
import assert from 'node:assert/strict'

test('a refused or taken command comes back as the one that was sent', async () => {
  let hear: (e: unknown) => void = () => {}
  Object.assign(globalThis, { window: { addEventListener: (_: string, f: typeof hear) => { hear = f } } })
  const { vscodeBridge } = await import('./vscode-bridge')
  vscodeBridge!.configureWebviewApi(() => {})
  const sent = [1, 2].map(() => ({ type: 'hub-send' as const, sessionId: 's', text: 'same words' })), got: unknown[] = []
  vscodeBridge!.onRefused((c, why) => got.push(c, why))
  for (const c of sent) vscodeBridge!.sendHub(c)
  for (const c of sent) hear({ data: { type: 'hub-refused', command: structuredClone(c), why: 'closed' } })
  assert.deepEqual(got.map(g => (typeof g === 'string' ? g : sent.indexOf(g as typeof sent[0]))), [1, 'closed', 0, 'closed'])
  const took: unknown[] = [], ok = { type: 'hub-approve' as const, sessionId: 's' }
  vscodeBridge!.onTaken(c => took.push(c))
  vscodeBridge!.sendHub(ok)
  hear({ data: { type: 'hub-taken', command: structuredClone(ok) } })
  assert.equal(took[0], ok)
  assert.equal(got.length, 4)
})

test('the list of sent texts answers in the editor and on the phone, or says why not', async () => {
  let hear: (e: unknown) => void = () => {}
  const g = globalThis as { window?: unknown; fetch: typeof fetch }, was = { window: g.window, fetch: g.fetch }
  const page = { rows: [], today: {} }, asked: unknown[] = []
  try {
    g.window = { addEventListener: (_: string, f: typeof hear) => { hear = f } }
    const { vscodeBridge } = await import('./vscode-bridge')
    const Bridge = vscodeBridge!.constructor as new () => NonNullable<typeof vscodeBridge>, phone = new Bridge(), panel = new Bridge()
    panel.configureWebviewApi(m => { const c = (m as { command?: { reqId: string } }).command ?? m as { reqId: string }; asked.push(c); queueMicrotask(() => hear({ data: { type: 'hub-sent-result', reqId: c.reqId, page } })) })
    assert.deepEqual(await panel.sentList({ kind: 'tidy' }), page)
    assert.deepEqual(await panel.sentClear(), page)
    assert.deepEqual(asked.map(c => { const { reqId: _r, ...rest } = c as { reqId: string }; return rest }), [{ type: 'hub-sent-list', kind: 'tidy' }, { type: 'hub-sent-clear' }])
    g.fetch = async () => new Response(JSON.stringify({ problem: 'That text is no longer on the list' }))
    assert.equal(await phone.sentText('x'), 'That text is no longer on the list')
    g.fetch = async () => new Response('only the Switchboard panel or app sends that', { status: 403 })
    assert.equal(await phone.sentList(), 'only the Switchboard panel or app sends that')
    g.fetch = async () => { throw new Error('down') }
    assert.equal(await phone.sentList(), 'The editor did not answer')
  } finally { Object.assign(g, was) }
})

test('tidy brings back the rewrite it held, in the editor and on the phone', async () => {
  let hear: (e: unknown) => void = () => {}
  const g = globalThis as { window?: unknown; fetch: typeof fetch }, was = { window: g.window, fetch: g.fetch }
  const held = { text: 'fix it, dont push', note: 'Tidy may have left something out, so your text is kept.', offer: 'Fix it.' }
  try {
    g.window = { addEventListener: (_: string, f: typeof hear) => { hear = f } }
    const { vscodeBridge } = await import('./vscode-bridge')
    const Bridge = vscodeBridge!.constructor as new () => NonNullable<typeof vscodeBridge>, phone = new Bridge(), panel = new Bridge()
    panel.configureWebviewApi(m => { const c = (m as { command?: { reqId: string } }).command ?? m as { reqId: string }; queueMicrotask(() => hear({ data: { type: 'hub-tidy-result', reqId: c.reqId, ...held } })) })
    g.fetch = async () => new Response(JSON.stringify(held))
    assert.deepEqual(await panel.tidy(held.text), held)
    assert.deepEqual(await phone.tidy(held.text), held)
  } finally { Object.assign(g, was) }
})
