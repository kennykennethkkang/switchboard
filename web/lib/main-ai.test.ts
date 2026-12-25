import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AiStatus, HubState } from './hub-types'
import { emptyHub } from './hub-demo'
import { aiChoices, aiOf, chatAi, loopOn, nemotronNote, nemotronPick, onThisMac, startAi } from './main-ai'

const claude: AiStatus = { id: 'claude', name: 'Claude Code', installed: true, chats: 0 }
const codex: AiStatus = { id: 'codex', name: 'Codex', installed: true, chats: 0 }
const nemotron: AiStatus = { id: 'nemotron', name: 'Nemotron', installed: true, chats: 0, models: ['nvidia:nemotron-a', 'local:nemotron-b:e2b'] }
const off = (detail: string): AiStatus => ({ id: 'nemotron', name: 'Nemotron', installed: false, detail, chats: 0 })
const hub = (ais: AiStatus[], sb: Partial<HubState['controls']['switchboard']> = {}): HubState => { const h = emptyHub(); return { ...h, ais, controls: { ...h.controls, switchboard: { ...h.controls.switchboard, ...sb } } } }

test('startAi: the pick, else the main AI, else Claude', () => {
  assert.equal(startAi(hub([claude, codex])), 'claude')
  assert.equal(startAi(hub([claude, codex], { mainAi: 'codex' })), 'codex')
  assert.equal(startAi(hub([claude, codex], { mainAi: 'codex' }), 'claude'), 'claude')
  assert.equal(startAi(hub([claude, off('Save an NVIDIA key in Sign-ins')], { mainAi: 'nemotron' })), 'claude', 'not set up falls back')
  assert.equal(startAi(hub([claude, codex], { mainAi: 'codex' }), 'nemotron'), 'codex', 'a pick that went away falls back to the main AI')
})

test('aiChoices: Nemotron shows before setup with its one next step, but only where Codex can run it', () => {
  assert.deepEqual(aiChoices(hub([claude, codex, off('Save an NVIDIA key in Sign-ins, or run: ollama pull x')])).at(-1), { id: 'nemotron', name: 'Nemotron', step: 'Save an NVIDIA key' })
  assert.deepEqual(aiChoices(hub([claude, { ...codex, installed: false }, off('npm i -g @openai/codex')])).map(a => a.id), ['claude'], 'Claude alone sees no picker')
  assert.deepEqual(aiChoices(hub([claude, codex, nemotron])).map(a => [a.name, a.step]), [['Claude', undefined], ['Codex', undefined], ['Nemotron', undefined]])
  assert.deepEqual(aiChoices(hub([claude])).map(a => a.id), ['claude'], 'an older extension sends no Nemotron')
})

test('a Codex CLI chat on a Nemotron model reads Nemotron', () => {
  assert.equal(aiOf({ ai: 'codex', nemotron: 'nvidia:nemotron-a' }), 'nemotron')
  assert.equal(chatAi({ ai: 'codex', nemotron: 'local:nemotron-b' }), 'Nemotron')
  assert.equal(chatAi({ ai: 'codex' }), 'Codex')
  assert.equal(chatAi({}), 'Claude')
})

test('nemotronPick: the pick, else the saved model, else the first', () => {
  const h = hub([claude, nemotron], { nemotronModel: 'local:nemotron-b:e2b' })
  assert.equal(nemotronPick(h), 'local:nemotron-b:e2b')
  assert.equal(nemotronPick(h, 'nvidia:nemotron-a'), 'nvidia:nemotron-a')
  assert.equal(nemotronPick(h, 'opus'), 'local:nemotron-b:e2b', "another AI's model is no pick")
  assert.equal(nemotronPick(hub([claude, nemotron], { nemotronModel: 'local:gone' })), 'nvidia:nemotron-a')
  assert.equal(nemotronPick(hub([claude])), undefined)
})

test('nemotronNote: says where the model runs, and promises no privacy', () => {
  assert.match(nemotronNote('local:nemotron-b:e2b'), /on this Mac/)
  assert.match(nemotronNote('nvidia:nemotron-a'), /NVIDIA's servers.*may use your text/)
  for (const m of ['local:nemotron-b:e2b', 'nvidia:nemotron-a']) assert.doesNotMatch(nemotronNote(m), /private/)
})

test('onThisMac: only a Nemotron start on a local model', () => {
  const h = hub([claude, codex, nemotron], { nemotronModel: 'local:nemotron-b:e2b' })
  assert.equal(onThisMac(h, 'nemotron'), true)
  assert.equal(onThisMac(h, 'nemotron', 'nvidia:nemotron-a'), false)
  assert.equal(onThisMac(h, 'claude'), false)
  assert.equal(onThisMac(h, 'codex'), false)
})

test('loopOn: a routine falls back to Turn on Codex and Nemotron', () => {
  const p = { mode: 'proactive', rule: 'proactive', why: 'x' } as const
  assert.equal(loopOn(p, 'claude'), p)
  for (const ai of ['codex', 'nemotron'] as const) assert.equal(loopOn(p, ai).mode, 'turn')
  const g = { mode: 'goal', rule: 'goal', why: 'x' } as const
  assert.equal(loopOn(g, 'nemotron'), g)
})
