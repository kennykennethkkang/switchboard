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
