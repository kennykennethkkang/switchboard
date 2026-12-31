import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fitLocal } from '../src/hub/nemotron'
import { deviceModels, localSetup, wanted, LocalModelsPoller, parseLocalModels } from '../src/hub/local-models'

const response = (body: unknown) => ({ ok: true, json: async () => body })

test('device models come from tags in stable order, without the ones made here, local copies and cloud models', async () => {
  const models = [
    { name: 'qwen3:4b-instruct-2507-q4_K_M', size: 2497293803, details: { parent_model: '' } },
    { name: 'qwen3-mirofish:latest', size: 2497293447, details: { parent_model: 'qwen3:4b-instruct-2507-q4_K_M' } },
    { name: 'gemma3-mirofish:latest', size: 8164039748, details: { parent_model: 'gemma3:12b' } },
    { name: 'gemma3:12b', size: 8164039732, details: { parent_model: 'dhiltgen/gemma3:12b-it-q4_K_M-llamacpp' } },
    { name: 'short:latest', size: 5, details: { parent_model: '' } }, { name: 'made:latest', size: 5, details: { parent_model: 'short' } },
    { name: 'stub:latest', size: 5, remote_host: 'https://ollama.com' },
    { name: 'switchboard-nemotron-3.5-bolt-e2b:latest', size: 3983654092, details: { parent_model: '' } },
    { name: 'nemotron-3.5-bolt:e2b', size: 3983654092, details: { parent_model: '' } },
    { name: 'test-cloud', size: 1 }, { name: '--bad', size: 20 },
  ]
  const read = () => deviceModels(undefined, async url => response({ models: url.endsWith('/api/tags') ? models : [] }))
  const { pull: last, names } = await read()
  assert.ok(names.includes('made:latest'))
  assert.deepEqual(Object.entries(last), [['gemma3:12b', 8164039732], ['nemotron-3.5-bolt:e2b', 3983654092], ['qwen3:4b-instruct-2507-q4_K_M', 2497293803], ['short:latest', 5]])
  models.reverse()
  assert.equal(JSON.stringify((await read()).pull), JSON.stringify(last))
  const kept = { names: ['a'], pull: { a: 1 } }
  assert.equal(await deviceModels(kept, async () => { throw Error('closed') }), kept)
  assert.equal(await deviceModels(kept, async () => response({})), kept)
  assert.deepEqual(await deviceModels(kept, async () => response({ models: [] })), { names: [], pull: {} })
})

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

test('recommended models fit separately, with drafts from 16 GB and Bolt picked for the card', () => {
  const qwen = 'qwen3:4b-instruct-2507-q4_K_M', gemma = 'gemma3:12b'
  const names = (gb: number, card = 0) => wanted(gb, fitLocal(card || gb, !!card)).map(m => m.name)
  assert.deepEqual(names(8), ['nemotron-3.5-bolt:e2b', qwen])
  assert.deepEqual(names(16), ['nemotron-3.5-bolt:e2b', qwen, gemma])
  for (const gb of [24, 64]) assert.deepEqual(names(gb), ['nemotron-3.5-bolt:e4b', qwen, gemma])
  assert.deepEqual(names(64, 24), ['nemotron-3.5-bolt:74b-a9b', qwen, gemma])
  assert.deepEqual(names(24, 24), [qwen, gemma])
  assert.deepEqual(names(4), [qwen])
  assert.equal(wanted(16, fitLocal(16, false)).reduce((s, m) => s + m.bytes, 0), 14.7e9)
})

test('closed Ollama keeps the last sizes and treats an omitted tag as latest only', async () => {
  const last = await deviceModels(undefined, async () => response({ models: [{ name: 'a:latest', size: 5 }, { name: 'b', size: 6 }] }))
  const off = await deviceModels(last, async () => { throw Error('closed') })
  const need = ['a', 'b:latest', 'a:other'].map(name => ({ name, bytes: 10, why: 'Chats' }))
  const setup = localSetup(true, off, need)
  assert.equal(setup.folder, process.env.OLLAMA_MODELS || '~/.ollama/models')
  assert.deepEqual(setup.here, [{ name: 'a:latest', bytes: 5 }, { name: 'b', bytes: 6 }])
  assert.deepEqual(setup.missing, [need[2]])
  assert.deepEqual(localSetup(true, { names: ['a'], pull: {} }, need).missing, need.slice(1))
})
