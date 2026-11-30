import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LocalModelsPoller, parseLocalModels } from '../src/hub/local-models'

const response = (body: unknown) => ({ ok: true, json: async () => body })

test('parses Ollama loaded models and ignores malformed rows', () => {
  assert.deepEqual(parseLocalModels({ models: [
    { name: 'qwen3:8b', size: 6_300_000_000, expires_at: '2026-11-29T12:02:00Z' },
    { name: 'bad', size: 'large' },
  ] }), [{ name: 'qwen3:8b', bytes: 6_300_000_000, until: '2026-11-29T12:02:00Z' }])
})

test('polls faster with a loaded model and slowly when Ollama is off', async () => {
  let loaded = true
  let scheduled: { callback: () => void; delay: number; id: NodeJS.Timeout } | undefined
  const cleared: NodeJS.Timeout[] = []
  const poller = new LocalModelsPoller({
    fetch: async () => loaded ? response({ models: [{ name: 'qwen3:8b', size: 6_300_000_000 }] }) : Promise.reject(new Error('offline')),
    setTimeout: ((callback: () => void, delay: number) => {
      const id = {} as NodeJS.Timeout
      scheduled = { callback, delay, id }
      return id
    }) as typeof setTimeout,
    clearTimeout: ((id: NodeJS.Timeout) => { cleared.push(id) }) as typeof clearTimeout,
  })

  const states: unknown[] = []
  poller.start(state => states.push(state))
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(states, [[{ name: 'qwen3:8b', bytes: 6_300_000_000 }]])
  assert.equal(scheduled?.delay, 10_000)

  loaded = false
  scheduled!.callback()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(states, [[{ name: 'qwen3:8b', bytes: 6_300_000_000 }], undefined])
  assert.equal(scheduled?.delay, 60_000)
  poller.dispose()
  assert.deepEqual(cleared, [scheduled?.id])
})
