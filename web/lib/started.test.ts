import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arrived, startText, SLOW_MS, type Start } from './started'

const s: Start = { at: 0, n: 1, known: ['old'], path: '/p/app' }
const chat = (sessionId: string, cwd = '/p/app') => ({ sessionId, cwd })

test('only a new chat in the picked folder counts, its worktree too', () => {
  assert.deepEqual(arrived(s, [chat('old')]), [])
  assert.deepEqual(arrived(s, [chat('x', '/p/application'), chat('old')]), [])
  assert.deepEqual(arrived(s, [chat('new', '/p/app/.claude/worktrees/a'), chat('old')]).map(c => c.sessionId), ['new'])
  // Asked for in a worktree that is gone, it starts in the project.
  for (const path of ['/p/app/.claude/worktrees/a', '/p/app/.claude/worktrees/a/web']) assert.deepEqual(arrived({ ...s, path }, [chat('new'), chat('x', '/p/application')]).map(c => c.sessionId), ['new'])
  const win = 'C:\\p\\.claude\\worktrees\\a'
  assert.equal(arrived({ ...s, path: win }, [chat('new', win), chat('x', 'C:\\pq')]).length, 1)
  assert.deepEqual(arrived({ ...s, path: '' }, [chat('new', '/q')]).length, 1)
  assert.deepEqual(arrived(s, [chat('a'), chat('b')]).length, 1)
  assert.deepEqual(arrived(s, [{ ...chat('auto'), name: 'To-do 12: Fix CI' }, chat('mine')]).map(c => c.sessionId), ['mine'])
})

test('it says Started only once the chat is there', () => {
  assert.equal(startText(s, [], 0), 'Starting your chat')
  assert.match(startText(s, [], SLOW_MS), /^Still starting/)
  assert.equal(startText(s, ['Fix login'], 0), 'Started: Fix login')
  assert.equal(startText({ ...s, n: 3 }, ['a'], 0), 'Started 1 of 3 chats')
  assert.equal(startText({ ...s, n: 2 }, ['a', 'b'], 0), 'Started 2 chats')
  assert.equal(startText(s, [], 0, 'no Docker'), 'Not started: no Docker')
  assert.equal(startText({ ...s, n: 2 }, ['a'], 0, 'no Docker'), 'Not started: no Docker')
  // The answer was lost on the way, the chat came.
  assert.equal(startText(s, ['Fix login'], 0, 'no answer'), 'Started: Fix login')
})
