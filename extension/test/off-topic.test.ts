import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { firstPrompt, offTopic, offTopicHint } from '../src/hub/off-topic'

const first = 'Fix the login redirect loop on Safari after the OAuth callback returns'

test('offTopic: a long prompt with no shared words scores, a related one does not', () => {
  assert.equal(offTopic('Please build a billing export page with monthly invoice totals and a CSV download button', 'Login redirect', first), 0)
  assert.equal(offTopic('The login redirect still loops on Safari when the OAuth callback has a stale cookie value', 'Login redirect', first), undefined)
})

test('offTopic: short follow-ups, close-out, resume and machine prompts are skipped', () => {
  assert.equal(offTopic('yes', '', first), undefined)
  assert.equal(offTopic('fix that', '', first), undefined)
  assert.equal(offTopic('Is everything finished? Fix the risks then give me the approve page and the commit message please', '', first), undefined)
  assert.equal(offTopic('Continue working, the weekly usage reset happened so pick up billing export and invoice totals now', '', first), undefined)
  assert.equal(offTopic('Resume this chat and continue with the billing export invoice totals task now', 'Login redirect', first), undefined)
  assert.equal(offTopic('Switchboard: billing export page invoice totals download button monthly ledger rows', '', first), undefined)
  assert.equal(offTopic(first, '', first), undefined, 'the first prompt itself')
})

test('offTopic: the project name is no shared word', () => {
  const p = 'Switchboard billing export page with monthly invoice totals and a CSV download button'
  assert.equal(offTopic(p, 'Switchboard login redirect', first, '/g/Switchboard'), 0)
})

test('firstPrompt: the first typed prompt from the transcript head, reminders stripped; none while not written', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'offtopic-'))
  const file = path.join(dir, 't.jsonl')
  try {
    assert.equal(firstPrompt('s1', file), '')
    fs.writeFileSync(file, [
      JSON.stringify({ type: 'summary' }),
      JSON.stringify({ type: 'user', isMeta: true, message: { content: 'meta' } }),
      JSON.stringify({ type: 'user', message: { content: [{ type: 'text', text: '<system-reminder>x</system-reminder>Fix the login redirect' }] } }),
      JSON.stringify({ type: 'user', message: { content: 'second' } }),
    ].join('\n'))
    assert.equal(firstPrompt('s1', file), 'Fix the login redirect')
    fs.writeFileSync(file, JSON.stringify({ type: 'user', message: { content: 'changed' } }))
    assert.equal(firstPrompt('s1', file), 'Fix the login redirect', 'cached per chat')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('offTopicHint names the chat and todo_add', () => {
  const h = offTopicHint('Login redirect', first)
  assert.match(h, /Login redirect/)
  assert.match(h, /mcp__switchboard__todo_add/)
  assert.match(offTopicHint('', first), /Fix the login redirect/)
})
