import { after, beforeEach, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { cardTick, checkIdeas } from '../src/hub/todo'
import { readIdeas, shownIdeas, writeIdeas } from '../src/hub/ideas-file'
import { commandProblem } from '../src/hub/routes'
import { hub } from '../src/hub/hub-service'
import type { Idea } from '../src/hub/types'

const HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-home-')))
process.env.HOME = HOME
process.env.USERPROFILE = HOME
after(() => fs.rmSync(HOME, { recursive: true, force: true }))
const free = () => ({ limited: false }), idea = (id: string, title: string, more: Partial<Idea> = {}): Idea => ({ id, title, status: 'new', at: 1, updatedAt: 1, ...more })
const offers = () => hub.get().ideaOffers!
let shop = '', n = 0
beforeEach(() => { shop = path.join(HOME, 'shop' + ++n); fs.mkdirSync(shop); hub.set({ todos: {}, ideas: [], ideaOffers: undefined, projects: [{ name: 'Shop', path: shop, kind: 'repo', isOpen: true }] }) })

it('offers what is built or doubled, a project at a time, and leaves the board alone', async () => {
  const dir = path.join(shop, '.switchboard', 'changes'), seen: string[] = []
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, `${new Date().toISOString().slice(0, 10)}-menu.md`), '# Menu\n## What changed\n- Dark mode for the order menu\n')
  const list = [idea('a', 'Dark mode for the order menu', { project: 'Shop' }), idea('b', 'Gift cards', { project: shop }), idea('c', 'Recipe app'), idea('d', 'App for recipes', { at: 2 }), idea('e', 'Built before', { status: 'done' }), idea('f', 'Private one', { local: true })]
  writeIdeas(list)
  await checkIdeas(free, async p => { seen.push(p); return seen.length === 1 ? '1 | done | E1 | The change note says it is there' : '2 | repeat 1 | - | Both are a recipe app' })
  assert.equal(seen.length, 2)
  assert.ok(seen.every(p => !/Private one|Built before/.test(p)))
  assert.deepEqual(offers().rows.map(o => [o.id, o.k]), [['a', 'done'], ['d', 'repeat']])
  assert.equal(offers().busy, undefined)
  assert.deepEqual(readIdeas(), list)
})

it('says so when Claude is silent, and asks nothing when there is nothing to hold an idea against', async () => {
  writeIdeas([idea('a', 'Recipe app')])
  await checkIdeas(free, async () => assert.fail('asked'))
  assert.deepEqual([offers().rows, offers().note], [[], undefined])
  writeIdeas([idea('a', 'Recipe app'), idea('b', 'Song list')])
  await checkIdeas(free, async () => { throw new Error('off') })
  assert.match(offers().note!, /did not answer/)
  await checkIdeas(() => ({ limited: true }), async () => assert.fail('asked'))
  assert.ok(offers().note)
})

it('ideas get cards like to-do items do, never one from a local chat or a done one', async () => {
  writeIdeas([idea('a', 'footer: sum() of cart', { project: 'Shop', from: 'Cart' }), idea('b', 'Private one', { local: true }), idea('c', 'Old', { status: 'done' })])
  hub.set({ ideas: shownIdeas(hub.get().projects) })
  const seen: string[] = [], ask = async (p: string) => { seen.push(p); return '{"n":1,"title":"Show the total under the cart","kind":"feature","size":"s","worth":2}' }
  await cardTick(free, 1000, ask)
  await cardTick(free, 12_000, ask)
  assert.equal(seen.length, 1)
  assert.match(seen[0], /Project: shop/)
  assert.ok(!/Private one|Old/.test(seen[0]))
  assert.equal(hub.get().ideas!.find(i => i.id === 'a')!.card!.title, 'Show the total under the cart')
  assert.equal(readIdeas()[0].title, 'footer: sum() of cart')
})

it('asks nothing about an idea a local chat left before the mark', async () => {
  const at = Date.UTC(2026, 11, 28), list = () => [idea('a', 'Pay for Anna', { project: shop, from: 'Pay', at }), idea('b', 'Gift cards', { project: shop, at }), idea('c', 'Gift card page', { project: shop, at })]
  hub.set({ chats: [{ pid: 0, sessionId: 'loc', name: 'Pay', cwd: '/w/shop', link: '', live: true, why: [], ai: 'codex', nemotron: 'local:nemotron-3.5-bolt:e2b' }] })
  try {
    writeIdeas(list())
    hub.set({ ideas: shownIdeas(hub.get().projects) })
    const seen: string[] = [], ask = async (p: string) => { seen.push(p); return '' }
    await cardTick(free, 1000, ask)
    await cardTick(free, 12_000, ask)
    await checkIdeas(free, ask)
    assert.equal(seen.length, 2)
    assert.ok(seen.every(p => /Gift cards/.test(p) && !/Anna/.test(p)))
  } finally { hub.set({ chats: [] }) }
  assert.deepEqual(readIdeas(), list())
})

it('the check command takes nothing', () => {
  assert.equal(commandProblem({ type: 'hub-ideas-check' }), undefined)
})
