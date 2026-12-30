import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bringLine, bringNote, dayLabel, missingParts, osLabel, progressOf } from './sync-devices'
import { demoApply, demoHub, demoTick } from './hub-demo'
import type { Missing } from './hub-types'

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
  assert.equal(bringNote(some), "Bring over clones repos into Documents/GitHub and runs Set up in a terminal. Set up installs the plugins and MCP servers, and any of Switchboard's own tools this computer lacks.")
  assert.equal(bringNote({ ...none, repos: some.repos }), 'Bring over clones repos into Documents/GitHub.')
  assert.equal(bringNote({ ...none, mcps: some.mcps }), "Bring over runs Set up in a terminal. Set up installs the MCP servers, and any of Switchboard's own tools this computer lacks.")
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
