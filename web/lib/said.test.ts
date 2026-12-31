import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyHub } from './hub-demo'
import { saidFor, saysItself } from './said'
import type { HubState } from './hub-types'
import type { HubCommand } from './vscode-bridge'

const chat = (sessionId: string, name?: string) => ({ sessionId, name, cwd: '/r/shop', pid: 1, live: true, link: '', why: [] })
const ask = (questions: unknown[], kind = 'question') => ({ id: 'q1', kind, tool: 'AskUserQuestion', options: ['Yes', 'No'], questions })
const hub = (over: object = {}) => ({ ...emptyHub(), chats: [chat('a', 'Checkout flow'), chat('b')], ...over }) as unknown as HubState
const say = (c: HubCommand, h = hub(), away = false) => saidFor(c, h, away)
const asking = (a: unknown) => hub({ progress: [{ sessionId: 'a', ask: a }] })

test('names the chat and links to it', () => {
  assert.deepEqual(say({ type: 'hub-approve', sessionId: 'a' }), { text: 'Approved Checkout flow', chat: 'a' })
  assert.equal(say({ type: 'hub-approve', sessionId: 'b' })?.text, 'Approved shop')
  assert.equal(say({ type: 'hub-approve', sessionId: 'gone' })?.text, 'Approved the chat')
  assert.equal(say({ type: 'hub-unarchive', sessionId: 'x' }, hub({ archive: [{ sessionId: 'x', name: 'Old one', cwd: '/r/shop' }] }))?.text, 'Old one is back in the list')
})

test('an answer comes back in its own words, for one pick, several, typed text and a permission', () => {
  const q = { question: 'Which?', options: ['Stripe', 'Paddle', 'Both'] }
  const pick = (choice: Extract<HubCommand, { type: 'hub-answer' }>['choice'], a: unknown = ask([q, { ...q, multiSelect: true }])) => say({ type: 'hub-answer', sessionId: 'a', askId: 'q1', choice }, asking(a))
  assert.deepEqual(pick([0, [1, 2]]), { text: 'Answered Checkout flow', detail: 'Stripe, Paddle, Both', chat: 'a' })
  assert.equal(pick([{ picks: [1], other: 'and a fee' }])?.detail, 'Paddle, and a fee')
  assert.equal(pick([1], { ...ask([], 'permission'), questions: undefined })?.detail, 'No')
  const closing = ask([{ question: 'Approve this chat as finished?', options: ['Approve', 'Send back'] }])
  assert.equal(pick([0], closing)?.text, 'Approved Checkout flow')
  assert.deepEqual(pick([1], closing), { text: 'Sent back Checkout flow', chat: 'a' })
  // Only the closing question approves a chat.
  assert.deepEqual(pick([0], ask([{ question: 'Approve this plan?', options: ['Approve', 'Reject'] }])), { text: 'Answered Checkout flow', detail: 'Approve', chat: 'a' })
  // The ask is gone or another one by now: no wrong words.
  assert.deepEqual(say({ type: 'hub-answer', sessionId: 'a', askId: 'old', choice: [0] }, asking(ask([q]))), { text: 'Answered Checkout flow', chat: 'a' })
})

test('a message shows its start on one line, and archiving can be taken back', () => {
  const s = say({ type: 'hub-send', sessionId: 'a', text: 'Not yet:\n\nthe tests ' + 'fail '.repeat(60) })
  assert.equal(s?.text, 'Sent to Checkout flow')
  assert.match(s!.detail!, /^Not yet: the tests fail/)
  assert.ok(s!.detail!.length <= 121)
  assert.deepEqual(say({ type: 'hub-archive', sessionId: 'a' })?.undo, { type: 'hub-unarchive', sessionId: 'a' })
})

test('Undo of Auto organize says what came back and where it is', () => {
  const todos = { '/r/shop': { todo: [], keep: { at: 1, entries: [{ id: 't1', k: 'off', title: 'Fix the footer', why: 'done', at: 1 }, { id: 't2', k: 'add', title: 'Add tests', why: 'gap', at: 1 }, { id: 't3', k: 'aside', title: 'New logo', why: 'later', at: 1 }] } } }
  const undo = (id: string) => say({ type: 'hub-todo-organize-undo', path: '/r/shop', id }, hub({ todos }))
  assert.deepEqual(undo('t1'), { text: 'Put back on the list', detail: 'Fix the footer', item: 't1' })
  assert.deepEqual(undo('t2'), { text: 'Taken off the list again', detail: 'Add tests' })
  assert.deepEqual(undo('t3'), { text: 'Put back in the queue', detail: 'New logo', item: 't3' })
})

test('says nothing for a button that says it in its own place, and for one whose effect shows on it', () => {
  assert.equal(say(saysItself({ type: 'hub-send', sessionId: 'a', text: 'hi' })), undefined)
  assert.equal(say({ type: 'hub-awake', on: true }), undefined)
  assert.equal(say({ type: 'hub-changes', sessionId: 'a' }), undefined)
})

test('what opens in the editor is said only away from it', () => {
  const c: HubCommand = { type: 'hub-focus-chat', sessionId: 'a' }
  assert.equal(say(c), undefined)
  assert.equal(say(c, hub({ editor: 'Cursor' }), true)?.text, 'Opened Checkout flow in Cursor')
  assert.equal(say({ type: 'hub-open-file', root: '/r/shop', file: 'src/a.ts' }, hub(), true)?.text, 'Opened a.ts in VS Code')
})
