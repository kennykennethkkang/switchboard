import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { changes, familiesIn, idFrom, readSeen, updatePrompt, watchModels, type Seen, type WatchDeps } from '../src/hub/model-watch'

test('idFrom reads the alias id from modelUsage, nothing for an unknown alias', () => {
  assert.equal(idFrom('{"modelUsage":{"claude-haiku-5-5":{},"claude-opus-5-5":{}}}', 'opus'), 'claude-opus-5-5')
  assert.equal(idFrom('[claude-code:unrecognized_model] {"model":"mythos"}\n{"modelUsage":{}}', 'mythos'), undefined)
  assert.equal(idFrom('not json', 'opus'), undefined)
})

test('familiesIn finds new alias families only', () => {
  assert.deepEqual(familiesIn('x claude-opus-5-5 claude-mythos-5 claude-mythos-5-1 claude-sonnet-4'), ['mythos'])
})

test('changes: none on the first probe, moves and new aliases after', () => {
  assert.deepEqual(changes(undefined, { opus: 'claude-opus-5-5' }), [])
  assert.deepEqual(changes({ ids: { opus: 'claude-opus-5-5', haiku: 'claude-haiku-5-5' } }, { opus: 'claude-opus-5-6', haiku: 'claude-haiku-5-5', mythos: 'claude-mythos-5' }),
    ['opus moved from claude-opus-5-5 to claude-opus-5-6', 'new alias mythos runs claude-mythos-5'])
})

const deps = (o: Partial<WatchDeps> & { old?: Seen; ids?: Record<string, string> }) => {
  const wrote: Seen[] = [], probed: string[] = []
  const d: WatchDeps = {
    version: async () => '2.1.333', families: async () => [],
    probe: async a => { probed.push(a); return o.ids?.[a] },
    read: () => o.old, write: s => { wrote.push(s) }, ...o,
  }
  return { d, wrote, probed }
}

test('same Claude Code version: no probe unless forced', async () => {
  const old = { cli: '2.1.333', ids: { opus: 'claude-opus-5-5' } }
  const { d, probed } = deps({ old, ids: { opus: 'claude-opus-5-5' } })
  assert.deepEqual(await watchModels(false, d), { seen: old, news: [], run: false })
  assert.equal(probed.length, 0)
  assert.equal((await watchModels(true, d)).run, true)
})

test('a moved alias after an update runs the update and keeps bases', async () => {
  const { d, wrote } = deps({ old: { cli: '2.1.332', ids: { opus: 'claude-opus-5-5', haiku: 'h', fable: 'f' }, bases: { lead: 'opus' } }, ids: { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-5', haiku: 'h', fable: 'f' } })
  const r = await watchModels(false, d)
  assert.equal(r.run, true)
  assert.deepEqual(r.news, ['new alias sonnet runs claude-sonnet-5-5', 'opus moved from claude-opus-5-5 to claude-opus-5-6'])
  assert.deepEqual(wrote[0].bases, { lead: 'opus' })
  assert.equal(wrote[0].cli, '2.1.333')
})

test('first probe seeds without a run; all probes failing writes nothing', async () => {
  const seed = deps({ ids: { opus: 'claude-opus-5-5' } })
  assert.equal((await watchModels(false, seed.d)).run, false)
  assert.equal(seed.wrote.length, 1)
  const off = deps({ ids: {} })
  assert.equal((await watchModels(true, off.d)).run, false)
  assert.equal(off.wrote.length, 0)
})

test('new families from the binary get probed', async () => {
  const { d, probed } = deps({ families: async () => ['mythos'], ids: { opus: 'x' } })
  await watchModels(true, d)
  assert.ok(probed.includes('mythos'))
})

test('updatePrompt names the news, the skills and the bases file', () => {
  const p = updatePrompt(['opus moved from a to b'], { opus: 'b' })
  assert.match(p, /opus moved from a to b/)
  assert.match(p, /claude doctor/)
  assert.match(p, /model-bench skill/)
  assert.match(p, /model-watch\.json under "bases"/)
})

test('a partial probe keeps the failed alias and probes again next time', async () => {
  const old = { cli: '2.1.332', ids: { haiku: 'claude-haiku-5-5', opus: 'claude-opus-5-5' } }
  const { d, wrote } = deps({ old, ids: { opus: 'claude-opus-5-6' } })
  const r = await watchModels(false, d)
  assert.deepEqual(wrote[0].ids, { haiku: 'claude-haiku-5-5', opus: 'claude-opus-5-6' })
  assert.equal(wrote[0].cli, '2.1.332')
  assert.deepEqual(r.news, ['opus moved from claude-opus-5-5 to claude-opus-5-6'])
})

test('a first probe with a failed known alias probes again next time', async () => {
  const { d, wrote } = deps({ ids: { opus: 'claude-opus-5-5' } })
  await watchModels(false, d)
  assert.equal(wrote[0].cli, undefined)
})

test('readSeen refuses a file without an ids object', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mw-')), 'w.json')
  for (const body of ['{"ids":null}', '{"ids":[]}', 'nope']) { fs.writeFileSync(f, body); assert.equal(readSeen(f), undefined) }
  fs.writeFileSync(f, '{"ids":{"opus":"x"}}')
  assert.deepEqual(readSeen(f), { ids: { opus: 'x' } })
})
