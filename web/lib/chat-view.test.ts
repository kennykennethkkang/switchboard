import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initialChatTab } from './chat-view'

test('finished chats open on Outputs and working chats open on Screen', () => {
  assert.equal(initialChatTab('done'), 'outputs')
  assert.equal(initialChatTab('needs-you'), 'outputs')
  assert.equal(initialChatTab('working'), 'screen')
})

