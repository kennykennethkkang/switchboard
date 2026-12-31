import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blockHits } from './gear-rows'
import { localLine, bringLine, bringNote, dayLabel, keysLine, leftHere, missingParts, osLabel, progressOf } from './sync-devices'
import { demoApply, demoHub, demoTick } from './hub-demo'
import type { AiStatus, ApiKey, Missing } from './hub-types'

const none: Missing = { from: ['MacBook'], repos: [], plugins: [], marketplaces: {}, mcps: [] }
const some: Missing = { ...none, repos: [{ folder: 'a', repo: 'o/a' }, { folder: 'b', repo: 'o/b' }], plugins: ['x@m'], mcps: [{ name: 's', url: 'https://s' }] }

test('os and day labels', () => {
  assert.deepEqual(['darwin', 'win32', 'linux', 'aix'].map(osLabel), ['Mac', 'Windows', 'Linux', 'aix'])
  const now = new Date(2026, 11, 25, 1).getTime()
  assert.equal(dayLabel('2026-12-25', now), 'today')
  assert.equal(dayLabel('2026-12-24', now), 'yesterday')
  assert.equal(dayLabel('2026-12-02', now), 'Dec 2')
  assert.equal(dayLabel('2025-12-02', now), 'Dec 2, 2025')
})

test('counts in words', () => {
  assert.deepEqual(missingParts(some).map(p => `${p.n} ${p.word}`), ['2 repos', '1 plugin', '1 MCP server'])
  assert.equal(bringLine(some), 'Missing here: 2 repos, 1 plugin and 1 MCP server from MacBook')
  assert.equal(bringLine({ ...none, from: ['MacBook', 'PC'], plugins: ['x@m'] }), 'Missing here: 1 plugin from MacBook and PC')
})

test('what Bring over does', () => {
  assert.equal(bringNote(some), "Bring over clones repos into Documents/GitHub and runs Set up in a terminal. Set up installs the plugins and MCP servers, and any of Switchboard's own tools this computer lacks. Sign-ins and API keys do not come with it.")
  assert.equal(bringNote({ ...none, repos: some.repos }), 'Bring over clones repos into Documents/GitHub. Sign-ins and API keys do not come with it.')
  assert.equal(bringNote({ ...none, mcps: some.mcps }), "Bring over runs Set up in a terminal. Set up installs the MCP servers, and any of Switchboard's own tools this computer lacks. Sign-ins and API keys do not come with it.")
})

test('programs and local models show counts, individual sizes and the total before Bring over', () => {
  const m = { ...none, apps: ['ollama'], models: [{ name: 'gemma3:12b', bytes: 8164039732 }, { name: 'other', bytes: 5.8e9 }] }
  assert.equal(bringLine(m), 'Missing here: 1 program and 2 local models from MacBook')
  assert.deepEqual(missingParts(m).map(p => p.names), [['Ollama'], ['gemma3:12b, 8.2 GB', 'other, 5.8 GB']])
  assert.match(bringNote(m), /runs Set up.*About 14 GB to download\. On a Mac, Set up starts Ollama if it is closed, and again at each login\. Sign-ins and API keys do not come with it\.$/)
  assert.doesNotMatch(bringNote({ ...m, models: [] }), /each login|download/)
  assert.match(bringNote({ ...m, models: [{ name: 'x', bytes: 999.6e6 }] }), /About 1 GB/)
  const h = demoHub()
  assert.match(bringLine(h.sync!.missing!), /1 program and 1 local model/)
  assert.equal(demoApply(h, { type: 'hub-sync-skip' }).sync!.skipped, 25)
})

test('the demo brings everything over and ends', () => {
  let h = demoApply(demoHub(), { type: 'hub-sync-bring' })
  assert.match(demoTick(h, Date.now()).sync!.bringing!, /^Cloning .+, 1 of \d+$/)
  h = demoTick(h, Date.now() + 60_000)
  assert.deepEqual([h.sync!.bringing, h.sync!.missing], [undefined, undefined])
})

test('progress from the step text', () => {
  assert.deepEqual(progressOf('Cloning agent-flow, 3 of 14'), { value: 3, max: 14 })
  assert.equal(progressOf('Cloning'), undefined)
})

test('keys on their way, in words', () => {
  const at = new Date(2026, 11, 30, 6, 13).getTime()
  assert.equal(keysLine(undefined), undefined)
  assert.equal(keysLine({ from: 'MacBook', at, keys: 6 }), '6 API keys are waiting from MacBook.')
  assert.equal(keysLine({ from: 'MacBook', at, keys: 1 }), '1 API key is waiting from MacBook.')
  assert.match(keysLine({ from: 'MacBook', at, keys: 6, mine: true })!, /^6 API keys wait for your other computer until Thu,? 6:13\sAM\.$/)
  assert.match(keysLine({ from: 'MacBook', at, keys: 1, mine: true })!, /^1 API key waits for/)
})

test('what is left for a person here', () => {
  const day = '2026-12-30', version = '1'
  const me = { id: 'a', name: 'PC', os: 'win32', day, version, me: true as const }, mac = { id: 'b', name: 'MacBook', os: 'darwin', day, version }
  const sync = { on: true, busy: false, devices: [me, mac] }
  const ai = (id: AiStatus['id'], installed: boolean, signedIn?: boolean): AiStatus => ({ id, name: id, installed, signedIn, chats: 0 })
  const ais = [ai('claude', true, true), ai('codex', true, false)], none: ApiKey[] = [{ name: 'ZEP_API_KEY', saved: false }], has: ApiKey[] = [{ name: 'ZEP_API_KEY', saved: true }]
  assert.deepEqual(leftHere(sync, ais, none), { signIns: [ais[1]], keysFrom: 'MacBook' })
  assert.deepEqual(leftHere(sync, ais, has), { signIns: [ais[1]], keysFrom: undefined })
  // Unknown, not installed, or nothing to sign in to.
  assert.equal(leftHere(sync, [ai('codex', true), ai('claude', false, false), ai('nemotron', true, false)], has), undefined)
  assert.equal(leftHere({ ...sync, keys: { from: 'MacBook', at: 1, keys: 2 } }, [], none), undefined)
  assert.equal(leftHere(sync, undefined, undefined), undefined)
  assert.equal(leftHere({ ...sync, devices: [me] }, ais, none), undefined)
  assert.equal(leftHere({ ...sync, devices: [me, mac, { ...mac, id: 'c', name: 'Mini' }] }, [], none)?.keysFrom, 'MacBook or Mini')
})

test('the demo sends keys, takes them back and takes them in', () => {
  const sent = demoApply(demoHub(), { type: 'hub-keys-send' })
  assert.equal(sent.sync!.keys!.mine, true)
  assert.equal(demoApply(sent, { type: 'hub-keys-cancel' }).sync!.keys, undefined)
  const got = demoApply(sent, { type: 'hub-keys-take' })
  assert.deepEqual([got.sync!.keys, got.signIns.keys!.every(k => k.saved)], [undefined, true])
})

test('Find lists Local models by the words people know', () => {
  for (const q of ['ollama', 'nemotron', 'qwen', 'gemma', 'download']) assert.ok(blockHits(q).some(b => b.label === 'Local models' && b.to === 'Installed' && !b.coder), q)
})

test('the Local models line: none here, some, all, and while they download', () => {
  const none = demoHub().localSetup!, some = { ...none, ollama: true, folder: '/data/models', here: none.missing.slice(1), missing: none.missing.slice(0, 1) }
  assert.deepEqual(localLine(none, false), { hint: 'No models here yet. They go to ~/.ollama/models. 3 models are missing, about 14.7 GB. Ollama itself is installed first.', button: 'Download 3 models (14.7 GB)' })
  assert.deepEqual(localLine(some, false), { hint: '2 models here, 10.7 GB in /data/models. 1 model is missing, about 4 GB.', button: 'Download 1 model (4 GB)' })
  assert.deepEqual(localLine(some, true), { hint: '2 models here, 10.7 GB in /data/models. 1 model is missing, about 4 GB. Do this on the computer.', button: undefined })
  assert.deepEqual(localLine({ ...some, busy: true }, false), { hint: "2 models here, 10.7 GB in /data/models. The rest is downloading in the editor window's terminal.", button: 'Downloading' })
  assert.equal(localLine({ ...some, busy: true }, true).button, undefined)
  assert.deepEqual(localLine({ ...some, missing: [] }, false), { hint: '2 models here, 10.7 GB in /data/models. Nothing Switchboard uses is missing.' })
})

test('the demo downloads the models in about three seconds', () => {
  const h = demoApply(demoHub(), { type: 'hub-models-get' })
  assert.equal(h.localSetup!.busy, true)
  assert.equal(demoTick(h, Date.now()).localSetup!.busy, true)
  const done = demoTick(h, Date.now() + 3100).localSetup!
  assert.deepEqual([done.busy, done.here.length, done.missing], [undefined, 3, []])
})
