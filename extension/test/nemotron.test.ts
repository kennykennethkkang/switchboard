import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fitLocal, HOSTED, hostedRefs, isCloud, isLocal, isNemotron, localRefs, nemotronLabel, nemotronSetup, onCodex, pickNemotron } from '../src/hub/nemotron'

test('hostedRefs: only models Codex can talk to, from NVIDIA list ids', () => {
  assert.deepEqual(hostedRefs(['bigcode/starcoder2-15b', 'nvidia/llama-3.1-nemotron-safety-guard-8b-v3', 'nvidia/nemotron-3-ultra-550b-a55b', 'nvidia/nemotron-3.5-bolt-e4b',
    'nvidia/nemotron-3.5-decision-8b', 'nvidia/nemotron-3.5-embed-1b', 'nvidia/nemotron-3.5-lightning-30b-a3b', 'nvidia/nemotron-x;rm']),
  ['nvidia:nemotron-3-ultra-550b-a55b', 'nvidia:nemotron-3.5-lightning-30b-a3b'])
})

test('localRefs: Nemotron names from Ollama, nothing else', () => {
  assert.deepEqual(localRefs(['gemma3:12b', 'nemotron-3.5-bolt:e2b', 'nemotron-3-nano:4b', 'nemotron-embed:1b', 'nemotron-3-super:cloud', 'nemotron-3-ultra:550b-cloud']), ['local:nemotron-3.5-bolt:e2b', 'local:nemotron-3-nano:4b'])
})

test('a ref is one of ours, never a flag or a path', () => {
  for (const ok of [...HOSTED, 'local:nemotron-3.5-bolt:e2b']) assert.ok(isNemotron(ok), ok)
  for (const bad of [undefined, '', 'gpt-6-luna', 'nvidia:', 'nvidia:a b', 'nvidia:../x', 'local:a:b:c', 'nvidia:$(id)']) assert.ok(!isNemotron(bad), String(bad))
})

test('labels name the model and where it runs', () => {
  assert.equal(nemotronLabel('nvidia:nemotron-3.5-lightning-30b-a3b'), 'Nemotron 3.5 Lightning 30B, NVIDIA')
  assert.equal(nemotronLabel('nvidia:nemotron-3.5-super-vl-120b-a12b'), 'Nemotron 3.5 Super VL 120B, NVIDIA')
  assert.equal(nemotronLabel('local:nemotron-3.5-bolt:e2b'), 'Nemotron 3.5 Bolt E2B, this Mac')
})

test('the saved model wins while it exists', () => {
  assert.equal(pickNemotron(['nvidia:a', 'local:b'], 'local:b'), 'local:b')
  assert.equal(pickNemotron(['nvidia:a'], 'local:gone'), 'nvidia:a')
  assert.equal(pickNemotron([], 'local:gone'), undefined)
})

test('isLocal and isCloud: a tag in any case still counts as cloud', () => {
  assert.equal(isLocal('local:nemotron-3.5-bolt:e2b'), true)
  assert.equal(isLocal('nvidia:nemotron-a'), false)
  assert.equal(isLocal(undefined), false)
  for (const n of ['nemotron-3-super:cloud', 'nemotron-3-super:CLOUD', 'nemotron-3-super:120b-Cloud']) assert.equal(isCloud(n), true, n)
  assert.equal(isCloud('nemotron-3.5-bolt:e2b'), false)
})

test('fitLocal: the Bolt size follows the card, or the memory of a machine without one', () => {
  const card = (gb: number) => fitLocal(gb, true).split(':')[1], ram = (gb: number) => fitLocal(gb, false).split(':')[1]
  assert.deepEqual([4, 6, 8, 12, 16, 24564 / 1024, 32].map(card), ['e2b', 'e4b', 'e4b', 'e4b', 'e4b', '74b-a9b', '74b-a9b'])
  assert.deepEqual([8, 16, 24, 64].map(ram), ['e2b', 'e2b', 'e4b', 'e4b'])
  for (const gb of [4, 8, 24]) assert.deepEqual(localRefs([fitLocal(gb, true)]), ['local:' + fitLocal(gb, true)])
})

test('nemotronSetup: an old Ollama is updated first', () => {
  assert.equal(nemotronSetup('nemotron-a:b'), 'Save an NVIDIA key in Sign-ins, or download nemotron-a:b in Settings, Local models')
  assert.equal(nemotronSetup('nemotron-a:b', true), 'Save an NVIDIA key in Sign-ins, or update Ollama to 0.40.22 or newer and download nemotron-a:b in Settings, Local models')
})

test('onCodex: Codex and Nemotron share the Codex CLI', () => {
  assert.deepEqual(['claude', 'codex', 'nemotron', 'hermes', undefined].map(onCodex), [false, true, true, false, false])
})
