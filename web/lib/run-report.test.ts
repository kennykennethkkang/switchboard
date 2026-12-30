import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ChatProfile, ChatRow, LoopEnd } from './hub-types'
import { changeText, reportOf } from './run-report'

const chat = { sessionId: 's', cwd: '/p', live: true } as ChatRow
const pilot: ChatProfile = { plugins: {}, skills: {}, indefinite: 1, budget: { autopilot: true } }
const end = (p: Partial<LoopEnd> = {}): LoopEnd => ({ id: 's-1', sessionId: 's', name: 'Chat', cwd: '/p', kind: 'autopilot', startedAt: 1, endedAt: 2, items: [{ text: 'A', kept: true }], you: [], ...p })
const run = { now: 'Fixing B', items: [], you: [] }

test('a running Autopilot shows its run, not the one before', () => {
  assert.deepEqual(reportOf({ runs: { s: run }, loopEnds: [end()] }, chat, pilot, 5), { run, left: 'runs until you stop it', late: false })
  assert.deepEqual(reportOf({ loopEnds: [end()] }, chat, pilot, 5), { run: undefined, left: 'runs until you stop it', late: false })
  assert.equal(reportOf({}, chat, pilot, 3_600_000)?.late, true)
})

test('after the end the newest run of this chat shows, seen or not, unless a goal runs or it says nothing', () => {
  assert.equal(reportOf({ loopEnds: [end({ sessionId: 'other' }), end({ id: 'new', seen: true }), end()] }, chat, undefined, 5)?.end?.id, 'new')
  assert.equal(reportOf({ loopEnds: [end({ items: [] })] }, chat, undefined, 5), undefined)
  assert.equal(reportOf({ loopEnds: [end()] }, chat, { ...pilot, budget: undefined }, 5), undefined)
})

test('a change request names the item and where it is', () => {
  assert.equal(changeText({ text: 'Bigger buttons', see: '/checkout' }, ' Too big \n'), 'About this change from your last run: "Bigger buttons" (/checkout). Too big')
})
