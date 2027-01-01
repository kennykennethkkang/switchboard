import test from 'node:test'
import assert from 'node:assert/strict'
import { isStale, undoPlan, withoutActions, type Change, type SuggestedChanges } from './workbench'

const change = (o: Partial<Change>): Change => ({ id: 'i', title: 't', why: '', area: 'dev', target: '', device: '', status: 'open', at: 0, files: [], ...o })

test('the undo plan runs the command first, then puts files back', () => {
  const f = (path: string, before: string | null) => ({ path, backup: before && 'files/0', before })
  assert.deepEqual(undoPlan(change({ undo: 'defaults delete x y', files: [f('~/.zshrc', 'h'), f('~/new', null)] })), ['defaults delete x y', 'restore ~/.zshrc', 'remove ~/new'])
})

test('an open change goes stale after two hours, a finished one never does', () => {
  assert.equal(isStale(change({ at: 0 }), 2 * 3_600_000 + 1), true)
  assert.equal(isStale(change({ at: 0 }), 3_600_000), false)
  assert.equal(isStale(change({ at: 0, status: 'applied' }), 9e9), false)
})

test('a starting mark ends once the hub shows the change or it times out', async () => {
  const { idOf, partsOf, stillStarting, START_MS } = await import('./workbench-store')
  const id = idOf('general/2026-a.md', 'cache')
  assert.deepEqual(partsOf(id), ['general/2026-a.md', 'cache'])
  const sug = (state: string) => [{ report: 'general/2026-a.md', question: '', at: 0, actions: [{ key: 'cache', state }] }] as unknown as SuggestedChanges[]
  assert.deepEqual(stillStarting({ [id]: 0 }, sug('new'), 1000), { [id]: 0 })
  assert.deepEqual(stillStarting({ [id]: 0 }, sug('open'), 1000), {})
  assert.deepEqual(stillStarting({ [id]: 0 }, sug('new'), START_MS), {})
})

test('a report body drops its Actions sections and nothing else', () => {
  assert.equal(withoutActions('**Answer:** x\n## Actions\n- [dev] **A**: b\n### more\nc\n## Sources\n[1] u'), '**Answer:** x\n## Sources\n[1] u')
  assert.equal(withoutActions('## Findings\n```\n## Actions\n```\nend'), '## Findings\n```\n## Actions\n```\nend')
})

test('the list holds a change once, under the newest report', async () => {
  const { offered, pending } = await import('./workbench-store')
  const a = (key: string, o = {}) => ({ key, title: key, area: 'mac', ask: false, detail: '', cites: [], state: 'new', ...o })
  const suggestions = [
    { report: 'old', question: '', at: 1, actions: [a('oven'), a('tiles'), a('docs', { area: 'project' })], project: '/a' },
    { report: 'new', question: '', at: 2, actions: [a('oven'), a('docs', { area: 'project' })], project: '/b' },
    { report: 'done', question: '', at: 0, actions: [a('oven', { state: 'applied' })] },
  ] as unknown as SuggestedChanges[]
  const s = { suggestions, skipped: {} }
  assert.deepEqual(offered(s).map(g => [g.report, g.actions.map(x => x.key)]), [['new', ['oven', 'docs']], ['old', ['tiles', 'docs']], ['done', ['oven']]])
  assert.equal(pending(s).length, 4)
})

test('Skip takes the doubles along, and Undo brings all of them back', async () => {
  const { feedWorkbench, offered, skip, unskip, storeNow, idOf } = await import('./workbench-store')
  feedWorkbench(undefined)
  const double = 'stop-app-nap-for-terminal', count = () => offered(storeNow()).flatMap(g => g.actions).length, had = count()
  assert.equal(storeNow().suggestions.filter(g => g.actions.some(a => a.key === double)).length, 2)
  skip('r3', double)
  assert.equal(count(), had - 1)
  const gone = storeNow().gone!
  assert.equal(gone.title, 'Stop App Nap for Terminal')
  assert.equal(gone.next, idOf('r3', 'add-a-pacing-alias-to-the-dev-shell'))
  unskip()
  assert.equal(count(), had)
  assert.equal(storeNow().gone, undefined)
  assert.equal(storeNow().sel, idOf('r3', double))
})
