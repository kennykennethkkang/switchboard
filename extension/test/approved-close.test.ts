/** What the window does with approved chats: closes one left open, and forgets its resume. */
import './temp-home'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { archiveRow, recordArchive } from '../src/hub/chains'
import { HubService } from '../src/hub/hub-service'

const cwd = '/Users/x/repo'
const chat = (sessionId: string, o: object = {}) => ({ pid: 0, sessionId, cwd, status: 'idle', link: '', live: true, why: [], ...o })

function open(dev: object = {}) {
  const hub = new HubService(), queued: [string, string][] = []
  hub.keepRetries(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'approved-')), 'retries-a.json'))
  hub.queue = ((id: string, item: { kind: string }) => { queued.push([id, item.kind]) }) as never
  const Module = require('module'), load = Module._load
  const file = require.resolve('../src/hub/hub-panel')
  delete require.cache[file]
  Module._load = (name: string, ...args: unknown[]) => {
    if (name === 'vscode') return { window: { terminals: [], showWarningMessage: async () => undefined }, workspace: {} }
    if (name === './hub-service') return { ...load(name, ...args), hub }
    if (name === './dev') return { ...load(name, ...args), ...dev }
    return load(name, ...args)
  }
  try {
    const panel = require(file) as typeof import('../src/hub/hub-panel')
    return { hub, queued, panel, tags: (require('../src/hub/terminals') as typeof import('../src/hub/terminals')).tags }
  } finally { Module._load = load }
}

test('an approved chat left open closes in a window that never showed Switchboard', t => {
  const { hub, queued, panel, tags } = open(), at = Date.now() - 3600_000
  t.mock.method(tags, 'ourOf', () => ({}))
  recordArchive({ ...archiveRow(chat('left') as never, at - 1000), approvedAt: at })
  const file = path.join(os.homedir(), '.claude', 'projects', '-Users-x-repo', 'left.jsonl')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '{}\n')
  hub.set({ chats: [chat('left', { pid: 999_999, updatedAt: at, openedAt: at - 9999 })] as never })
  assert.deepEqual(hub.get().archive, [])
  panel.closeLeftOpen()
  assert.deepEqual(queued, [['left', 'close']])
  panel.closeLeftOpen()
  assert.equal(queued.length, 1)
})

/** A Codex chat stopped at its usage limit, its resume held by this hub. */
function waiting(hub: HubService, now: number) {
  hub.codexOwns = () => true
  hub.set({ chats: [chat('cx', { ai: 'codex', status: 'busy' })] as never })
  hub.hook({ session_id: 'cx', cwd, hook_event_name: 'UserPromptSubmit', prompt: 'do it', ai: 'codex' }, now - 5000)
  hub.noteCodex([{ kind: 'codex_five_hour', percentUsed: 99, resetsAt: new Date(now + 3600_000).toISOString(), label: 'x' }] as never, now)
  assert.deepEqual(hub.retryIds(), ['cx'])
}

test('an approved Codex chat does not come back at the usage reset', () => {
  const { hub, panel } = open(), now = Date.now()
  waiting(hub, now)
  assert.match(String(panel.handleHubMessage({ type: 'hub-approve', sessionId: 'cx' })), /working/)
  assert.deepEqual(hub.retryIds(), ['cx'])
  hub.hook({ session_id: 'cx', cwd, hook_event_name: 'Stop', last_assistant_message: 'done', ai: 'codex' }, now)
  assert.deepEqual(hub.retryIds(), ['cx'])
  assert.equal(panel.handleHubMessage({ type: 'hub-approve', sessionId: 'cx' }), true)
  assert.deepEqual(hub.retryIds(), [])
})

test('approved in one window, its resume in another goes too', () => {
  const other = new HubService(), now = Date.now()
  const { hub, panel } = open({
    readWindows: () => [{ pid: 1, port: 1, hubToken: other.token }],
    postWindow: async (w: { hubToken: string }, body: object) => other.ingest({ token: w.hubToken, ...body }, now),
  })
  other.keepRetries(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'approved-')), 'retries-b.json'))
  waiting(other, now)
  hub.set({ chats: [chat('cx', { ai: 'codex', status: 'busy' })] as never })
  panel.handleHubMessage({ type: 'hub-approve', sessionId: 'cx' })
  assert.deepEqual(other.retryIds(), [])
})

test('a stale Approve leaves an active chat alone, except its own closing question', () => {
  const { hub, panel, queued } = open()
  const sessionId = 'resumed', at = Date.now()
  const press = (patch: object) => {
    hub.set({ progress: [{ sessionId, cwd, state: 'needs-you', tasks: [], roles: [], at, startedAt: at, ...patch }] as never })
    return panel.handleHubMessage({ type: 'hub-approve', sessionId })
  }
  const ask = { kind: 'question', questions: [{ question: 'Approve this chat as finished?', options: ['Approve', 'Send back'] }] }
  assert.match(String(press({ state: 'working' })), /still working/)
  assert.match(String(press({ state: 'done', tasks: [{ status: 'pending' }] })), /open task/)
  assert.match(String(press({ question: 'Where?' })), /answer|question/)
  assert.match(String(press({ ask: { kind: 'permission' } })), /answer|prompt/)
  assert.match(String(press({ ask: { ...ask, questions: [...ask.questions, { question: 'Where?', options: [] }] } })), /answer|prompt/)
  assert.match(String(press({ ask, asks: [ask, { kind: 'permission' }] })), /answer|prompt/)
  assert.equal(hub.get().archive.some(a => a.sessionId === sessionId), false)
  assert.equal(press({ ask, asks: [ask, ask] }), true)
  hub.set({ archive: [] })
  assert.equal(press({ ask }), true)
  assert.ok(hub.get().archive.some(a => a.sessionId === sessionId && a.approvedAt))
  assert.deepEqual(queued, [])
})
