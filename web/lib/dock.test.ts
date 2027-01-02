import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { dockWord, doingLine, keyboardGap } from './dock'
import type { ChatProgress, ChatRow } from './hub-types'

const row = (extra: Partial<ChatRow> = {}): ChatRow => ({ pid: 1, sessionId: 's1', cwd: '/w', link: '', live: true, why: [], takes: true, ...extra })
const prog = (extra: Partial<ChatProgress> = {}): ChatProgress => ({ sessionId: 's1', cwd: '/w', state: 'working', roles: [], tasks: [], startedAt: 0, at: 0, ...extra } as ChatProgress)

describe('docked message box', () => {
  const ask = { id: 'a', kind: 'question' as const, tool: 'AskUserQuestion', options: [] }
  const asked = (extra: Partial<ChatProgress> = {}) => prog({ state: 'needs-you', question: 'Keep the labels?', ...extra })

  it('is an answer when the chat asked in its reply', () => {
    assert.equal(dockWord(row(), asked())?.line, 'Your answer')
    assert.equal(dockWord(row({ ai: 'codex' }), asked())?.line, 'Your answer')
  })

  it('says a message waits while a question with answers is open', () => {
    assert.deepEqual(dockWord(row(), asked({ ask })), { line: 'Waits until you answer', more: 'Does not answer the question. Claude reads it after you answer and its turn ends.' })
    assert.match(dockWord(row({ ai: 'codex' }), asked({ ask: { ...ask, via: 'hub' } }))?.more ?? '', /Codex reads it after/)
    assert.equal(dockWord(row({ status: 'waiting' }), asked({ question: 'Permission needed' }))?.line, 'Waits until you answer')
    assert.equal(dockWord(row({ status: 'waiting' }), asked())?.line, 'Waits until you answer')
  })

  it('says a message is turned down where the hub turns it down', () => {
    assert.match(dockWord(row({ ai: 'codex' }), asked({ ask: { ...ask, kind: 'permission', codex: true } }))?.more ?? '', /^Not sent/)
    assert.equal(dockWord(row({ container: true, status: 'waiting' }), asked({ ask }))?.line, 'Answer the question first')
    assert.equal(dockWord(row({ container: true }), asked({ ask: { ...ask, via: 'hub' } }))?.line, 'Waits until you answer')
  })

  it('is a plain message when the chat itself waits on nothing', () => {
    assert.deepEqual(dockWord(row()), { line: 'Message this chat' })
    assert.deepEqual(dockWord(row(), prog({ question: 'Keep the labels?' })), { line: 'Message this chat' })
    assert.deepEqual(dockWord(row(), asked({ question: 'Usage limit reached', limited: { at: 1, error: 'rate_limit' } })), { line: 'Message this chat' })
    assert.match(dockWord(row(), asked({ ask: { ...ask, sub: true } }))?.more ?? '', /a subagent asked it/)
  })

  it('does not dock for a chat that takes no messages', () => {
    assert.equal(dockWord(row({ takes: false }), prog()), undefined)
  })

  it('measures the keyboard from the visual viewport', () => {
    assert.equal(keyboardGap(844, { height: 508, offsetTop: 0, scale: 1 }), 336)
    assert.equal(keyboardGap(844, { height: 508, offsetTop: 200, scale: 1 }), 136)
    assert.equal(keyboardGap(844, { height: 844, offsetTop: 0, scale: 1 }), 0)
    assert.equal(keyboardGap(844, { height: 860, offsetTop: 0, scale: 1 }), 0)
    assert.equal(keyboardGap(844, { height: 422, offsetTop: 0, scale: 2 }), 0)
    assert.equal(keyboardGap(844, undefined), 0)
  })

  it('says what a chat does now: its task, else its last call while it works', () => {
    const tools = [{ at: 1, tool: 'Read', role: 'lead', target: 'a.ts' }, { at: 2, tool: 'Edit', role: 'lead', target: 'b.ts' }]
    assert.equal(doingLine(prog({ tools }), 'Wire the labels'), 'Wire the labels')
    assert.equal(doingLine(prog({ tools })), 'Edit b.ts')
    assert.equal(doingLine(prog({ tools: [{ at: 1, tool: 'Bash', role: 'lead' }] })), 'Bash')
    assert.equal(doingLine(prog({ tools, state: 'needs-you' })), undefined)
    assert.equal(doingLine(prog({ tools, state: 'idle' }), 'Wire the labels'), undefined)
    assert.equal(doingLine(undefined), undefined)
  })
})
