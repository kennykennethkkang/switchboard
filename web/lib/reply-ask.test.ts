import test from 'node:test'
import assert from 'node:assert/strict'
import { canReply, isYesNo, replyFor } from './reply-ask'

test('recognizes questions that can be answered with yes or no', () => {
  for (const question of ['Should I continue?', 'Can I run it?', 'Okay to proceed?', 'OK to proceed?']) assert.equal(isYesNo(question), true)
  assert.equal(isYesNo('Could I choose one?'), true)
  for (const question of ['Which option?', 'What should I do?']) assert.equal(isYesNo(question), false)
})

test('returns the selected plain reply', () => {
  assert.equal(replyFor('yes'), 'Yes')
  assert.equal(replyFor('no'), 'No')
})

test('only questions the chat wrote get a typed reply', () => {
  assert.equal(canReply('Should I also update the docs?'), true)
  assert.equal(canReply('Waiting for you in its terminal'), false)
  assert.equal(canReply('Claude needs your permission to use Bash'), false)
})
