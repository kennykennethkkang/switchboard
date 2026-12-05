import { test } from 'node:test'
import assert from 'node:assert/strict'
import { diagnosis, plainStuck, stuckReason, stuckTone, usage } from './stuck'
import type { ChatLink, ChatRow, StuckItem } from './hub-types'

const MIN = 60_000, NOW = 1_000_000_000
const item: StuckItem = { id: 'job:s:j1', kind: 'job', sessionId: 's', what: 'Background job "run tests": no new output', since: NOW - 125 * MIN, cpu: 97.4, rss: 1.5 * 1024 ** 3, pid: 4242, command: 'pnpm test', last: 'Bash pnpm test' }

test('usage reads CPU and memory short, and nothing when neither is known', () => {
  assert.equal(usage(item), 'CPU 97% · 1.5 GB')
  assert.equal(usage({ ...item, cpu: undefined, rss: 300 * 1024 ** 2 }), '300 MB')
  assert.equal(usage({ ...item, cpu: undefined, rss: undefined }), '')
})

test('diagnosis names the chat, what, since, use, command and last call, one per line', () => {
  const d = diagnosis(item, 'switchboard v3', NOW)
  assert.equal(d, [
    'Chat: switchboard v3', 'Stuck: Background job "run tests": no new output', `Since: ${new Date(NOW - 125 * MIN).toTimeString().slice(0, 5)} (2 h)`,
    'Use: CPU 97% · 1.5 GB', 'Process: pid 4242', 'Command: pnpm test', 'Last tool call: Bash pnpm test',
  ].join('\n'))
  assert.equal(diagnosis({ id: 'a', kind: 'agent', sessionId: 's', what: 'qa subagent: no tool call', since: NOW - 12 * MIN }, 'x', NOW), `Chat: x\nStuck: qa subagent: no tool call\nSince: ${new Date(NOW - 12 * MIN).toTimeString().slice(0, 5)} (12 min)`)
})

test('tone: red when a process eats CPU or memory, yellow when something only went quiet, none when nothing is stuck', () => {
  assert.equal(stuckTone([item], 's'), 'red')
  assert.equal(stuckTone([{ ...item, cpu: 3, rss: 1024 }], 's'), 'yellow')
  assert.equal(stuckTone([{ ...item, kind: 'process', cpu: 3, rss: 3 * 1024 ** 3 }], 's'), 'red')
  assert.equal(stuckTone([item], 'other'), undefined)
  assert.equal(stuckTone(undefined, 's'), undefined)
})

test('plain stuck line has no pid or command', () => {
  const i = { id: 'a', sessionId: 's', kind: 'process', what: 'npm test', since: 0, pid: 42, command: 'npm test' } as unknown as Parameters<typeof plainStuck>[0]
  assert.match(plainStuck(i, 5 * 60e3), /^No progress for /)
  assert.doesNotMatch(plainStuck(i, 5 * 60e3), /42|npm/)
})

test('stuck reason prefers a dependency, then a failed gate, then an agent diagnosis', () => {
  const stuck: StuckItem = { id: 's', kind: 'agent', sessionId: 'waiter', what: 'qa subagent: no tool call', since: NOW }
  const chats = [{ sessionId: 'target', name: 'Build API' }] as ChatRow[]
  const links: ChatLink[] = [{ from: 'waiter', to: ['target'], reason: 'gate first', auto: false, since: NOW }]
  const fails = [{ sessionId: 'waiter', what: 'Gate failed: tests failed' }]
  assert.deepEqual(stuckReason(stuck, links, fails, chats), { text: 'Waiting on Build API', waitingOn: 'target' })
  assert.deepEqual(stuckReason(stuck, [], fails, chats), { text: 'Gate failed: tests failed' })
  assert.deepEqual(stuckReason(stuck, [], [], chats), { text: 'qa subagent: no tool call' })
})
