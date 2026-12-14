import { test } from 'node:test'
import assert from 'node:assert/strict'
import { liveDrafts, sectionsOf, startsAsResearch, TIMES, withDepth, withTime, withoutDepth } from './research-draft'
import type { HubState } from './hub-types'

test('withDepth prefixes all but Auto, withoutDepth undoes it', () => {
  assert.equal(withDepth('Why?', 'auto'), 'Why?')
  assert.equal(withDepth('Why?', 'quick'), 'Quick level: Why?')
  assert.equal(withDepth('Why?', 'standard'), 'Standard level: Why?')
  assert.equal(withDepth('Why?', 'deep'), 'Deep level: Why?')
  assert.equal(withoutDepth('Deep level: Why?'), 'Why?')
})

test('withTime prefixes the deadline in local 24-hour time and withoutDepth removes both prefixes', () => {
  assert.deepEqual(TIMES, [5, 15, 30, 60])
  const now = new Date(2026, 0, 1, 23, 50)
  assert.equal(withTime('Why?', 15, now), 'Time budget: 15 min (finish by 00:05). Why?')
  assert.equal(withoutDepth('Time budget: 15 min (finish by 00:05). Deep level: Why?'), 'Why?')
  assert.equal(withoutDepth('Quick level: Time budget: 5 min (finish by 23:55). Why?'), 'Why?')
})

test('startsAsResearch only on the Research page', () => {
  assert.equal(startsAsResearch('research'), true)
  assert.equal(startsAsResearch('now'), false)
  assert.equal(startsAsResearch('ship'), false)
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
  const hub = {
    chats: [{ ...chat('dead', 'Killed'), live: false }],
    progress: [prog('dead', { state: 'idle' as const })],
    research: [],
    researchDrafts: [{ sessionId: 'dead', text: '## Answer\nHalf', at: 10 }],
  } as unknown as Pick<HubState, 'researchDrafts' | 'research' | 'chats' | 'progress'>
  assert.deepEqual(liveDrafts(hub, 100), [])
})

test('a Research-space chat shows from its first search, before any draft; a project chat does not', () => {
  const now = 1_000_000
  const search = [{ tool: 'WebSearch', target: 'crdt sync', role: 'lead', at: now - 1000 }]
  const hub = {
    chats: [chat('r1', 'Sync to-do'), { ...chat('p1', 'Login fix'), cwd: '/w/App' }, chat('r2', 'Saved')],
    progress: [prog('r1', { tools: search }), prog('p1', { cwd: '/w/App', tools: search }), prog('r2', { tools: search })],
    research: [{ id: 'x', question: 'q', chat: 'Saved', sessionId: 'r2', at: now - 500, sources: 1, seen: true }],
    researchDrafts: [],
  } as unknown as Pick<HubState, 'researchDrafts' | 'research' | 'chats' | 'progress'>
  const got = liveDrafts(hub, now)
  assert.deepEqual(got.map(d => [d.sessionId, d.text]), [['r1', '']])
  assert.equal(got[0].now?.searches, 1)
})
