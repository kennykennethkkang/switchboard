/** The Today card: what finished today, what waits on you, and what runs. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { needsLines, todayView, tokenText, type Today } from './today'
import { demoHub } from './hub-demo'
import { liveChats } from './archive'

test('sorts live chats into done today, needs you (with the question) and working, with today\'s tokens', () => {
  const now = Date.UTC(2026, 9, 28, 15)
  const h = demoHub(now)
  const cards = liveChats(h.chats, h.archive).map(chat => ({ chat, progress: h.progress.find(p => p.sessionId === chat.sessionId) }))
  const t = todayView(cards, h.history, now)
  // Waiting on Kenneth's approval is not done.
  assert.deepEqual(t.done, [])
  assert.deepEqual(t.approve, ['Hub AIs and Starred', 'Cookie banner (worktree)', 'Finished receipt'])
  assert.deepEqual(t.needs, [{ name: 'Outfit picker copy', question: "Keep 'Closet' or rename it to 'Wardrobe'?" }, { name: 'Plain-text question', question: 'Should I keep the current picker labels?' }, { name: 'Plan approval', question: 'Ready to code? Here is the plan.' }, { name: 'Search filters', question: 'Approve this chat as finished?' }])
  assert.deepEqual(t.working, ['Fix login redirect v4', 'Draft the release notes', 'Fix login (worktree)', 'Accurate Done state', 'Sync to-do across Macs'])
  const today = h.history[h.history.length - 1]
  assert.equal(t.tokens, today.written + today.io)
})

test('a chat that finished yesterday is not done today; no usage means no numbers', () => {
  const now = Date.UTC(2026, 9, 28, 15)
  const card = { chat: { sessionId: 'a', name: 'Old', cwd: '/u/x' }, progress: { state: 'done' as const, at: now - 2 * 86_400_000 } }
  const t = todayView([card], [], now)
  assert.deepEqual(todayView([card], [], now, [], undefined, () => true).approve, [])
  assert.deepEqual(t.done, [])
  assert.deepEqual(t.approve, ['Old'])
  assert.equal(t.tokens, undefined)
})

test('done today counts chats approved today, from the archive', () => {
  const now = Date.UTC(2026, 9, 28, 15)
  const row = (name: string, approvedAt?: number) => ({ sessionId: name, ai: 'claude' as const, name, origin: name, version: 1, cwd: '/u/x', project: 'x', archivedAt: now - 60e3, ...(approvedAt ? { approvedAt } : {}) })
  const t = todayView([], [], now, [row('Shipped', now - 60e3), row('Closed'), row('Old', now - 2 * 86_400_000)])
  assert.deepEqual(t.done, ['Shipped'])
})

test('needs you lines lead with what to do', () => {
  const t = { done: [], approve: ['Fix login'], needs: [{ name: 'Copy', question: 'Keep Closet?' }, { name: 'Picker', question: 'Which one?', choices: true as const }, { name: 'Quiet' }], working: [] }
  assert.deepEqual(needsLines(t, 'Reload VS Code'), ['Decide: Which one? (Picker)', 'Answer: Keep Closet? (Copy)', 'Answer: Quiet', 'Approve: Fix login', 'Do: Reload VS Code'])
  assert.deepEqual(needsLines({ ...t, approve: [], needs: [] }), [])
})

test('token text switches to M after rounding, not before', () => {
  assert.equal(tokenText(12_400), '12K')
  assert.equal(tokenText(999_400), '999K')
  assert.equal(tokenText(999_500), '1.0M')
  assert.equal(tokenText(2_450_000), '2.5M')
})

test('todayLine: one line of counts, quiet parts left out', async () => {
  const { todayLine } = await import('./today')
  const t = { done: ['a'], approve: [], needs: [{ name: 'x' }], working: ['p', 'q'], tokens: 12000 } as Today
  assert.equal(todayLine(t, 2), '2 your moves · 2 working · 1 done')
  assert.equal(todayLine({ done: [], approve: [], needs: [], working: [] } as Today, 0), 'Nothing moving today')
})
