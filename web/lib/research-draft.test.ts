import { test } from 'node:test'
import assert from 'node:assert/strict'
import { liveDrafts, sectionsOf, startsAsResearch, withDepth, withoutDepth } from './research-draft'
import type { HubState } from './hub-types'

test('withDepth prefixes all but Auto, withoutDepth undoes it', () => {
  assert.equal(withDepth('Why?', 'auto'), 'Why?')
  assert.equal(withDepth('Why?', 'quick'), 'Quick level: Why?')
  assert.equal(withDepth('Why?', 'standard'), 'Standard level: Why?')
  assert.equal(withDepth('Why?', 'deep'), 'Deep level: Why?')
  assert.equal(withoutDepth('Deep level: Why?'), 'Why?')
})

test('startsAsResearch on the Research page or in the Research window', () => {
  assert.equal(startsAsResearch('research', '/Users/k/GitHub/app'), true)
  assert.equal(startsAsResearch('now', '/Users/k/Documents/Research'), true)
  assert.equal(startsAsResearch('now', '/Users/k/Documents/Research/'), true)
  assert.equal(startsAsResearch('now', '/Users/k/Documents/Research/old'), false)
  assert.equal(startsAsResearch('now', undefined), false)
})

const chat = (sessionId: string, name: string) => ({ pid: 1, sessionId, name, cwd: '/Users/k/Documents/Research', link: '', live: true, why: [] })
const prog = (sessionId: string, extra = {}) => ({ sessionId, cwd: '/Users/k/Documents/Research', state: 'working' as const, roles: [], tasks: [], startedAt: 0, at: 0, ...extra })

test('liveDrafts matches chats, drops saved and orphan drafts', () => {
  const now = 1_000_000
  const hub = {
    chats: [chat('s1', 'Sync to-do'), chat('s2', 'Old one')],
    progress: [prog('s1', { asked: ['Standard level: How to sync a to-do list?'], tools: [{ tool: 'WebSearch', target: 'crdt', role: 'lead', at: now - 1000 }] }), prog('s2')],
    research: [{ id: 'r2', question: 'q', chat: 'Old one', sessionId: 's2', at: 900, sources: 1, seen: true }],
    researchDrafts: [{ sessionId: 's1', text: '## Answer\nSo far', at: 950 }, { sessionId: 's2', text: 'x', at: 800 }, { sessionId: 'gone', text: 'y', at: 700 }, { sessionId: 's1', text: ' ', at: 600 }],
  } as unknown as Pick<HubState, 'researchDrafts' | 'research' | 'chats' | 'progress'>
  const got = liveDrafts(hub, now)
  assert.equal(got.length, 1)
  assert.equal(got[0].title, 'How to sync a to-do list?')
  assert.equal(got[0].chat, 'Sync to-do')
  assert.equal(got[0].now?.searches, 1)
})

test('sectionsOf counts headings', () => {
  const t = '## Answer\nFirst **point** [1].\n\n- A list item\n## Next\n'
  assert.equal(sectionsOf(t), 2)
})

test('Windows Research paths and killed chats', () => {
  assert.equal(startsAsResearch('now', 'C:\\Users\\k\\Documents\\Research'), true)
  const hub = {
    chats: [{ ...chat('dead', 'Killed'), live: false }],
    progress: [prog('dead', { state: 'idle' as const })],
    research: [],
    researchDrafts: [{ sessionId: 'dead', text: '## Answer\nHalf', at: 10 }],
  } as unknown as Pick<HubState, 'researchDrafts' | 'research' | 'chats' | 'progress'>
  assert.deepEqual(liveDrafts(hub, 100), [])
})
