import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { applyIdea, IDEA_MAX, ideaText } from '../src/hub/ideas'
import { readIdeas, shownIdeas, writeIdeas } from '../src/hub/ideas-file'
import { cardKey, saveCards } from '../src/hub/item-card'
import { addAsked } from '../src/hub/todo'

describe('applyIdea', () => {
  it('adds newest first with trimmed fields and drops empty ones', () => {
    const one = applyIdea([], { op: 'add', title: ' Watermark remover ', note: '  ', link: 'https://x.dev', project: '/p/sb' }, 5, 'a')
    assert.deepEqual(one, [{ id: 'a', title: 'Watermark remover', status: 'new', at: 5, updatedAt: 5, link: 'https://x.dev', project: '/p/sb' }])
    const two = applyIdea(one, { op: 'add', title: 'GeoSleuth', status: 'someday' }, 6, 'b')
    assert.deepEqual(two.map(i => [i.id, i.status, i.project]), [['b', 'someday', undefined], ['a', 'new', '/p/sb']])
  })

  it('refuses an empty title and a full list', () => {
    assert.deepEqual(applyIdea([], { op: 'add', title: '   ' }), [])
    const full = Array.from({ length: IDEA_MAX.count }, (_, n) => ({ id: String(n), title: 't', status: 'new' as const, at: 0, updatedAt: 0 }))
    assert.equal(applyIdea(full, { op: 'add', title: 'one more' }), full)
  })

  it('edits fields, clears with empty strings and null project, keeps the list on a bad edit', () => {
    const list = applyIdea([], { op: 'add', title: 'A', note: 'n', link: 'l', project: '/p' }, 1, 'a')
    const e = applyIdea(list, { op: 'edit', id: 'a', title: 'B', note: '', project: null, status: 'soon' }, 9)
    assert.deepEqual(e, [{ id: 'a', title: 'B', status: 'soon', at: 1, updatedAt: 9, link: 'l' }])
    assert.equal(applyIdea(list, { op: 'edit', id: 'a', title: ' ' }), list)
    assert.equal(applyIdea(list, { op: 'edit', id: 'zz', title: 'x' }), list)
  })

  it('deletes by id', () => {
    const list = applyIdea([], { op: 'add', title: 'A' }, 1, 'a')
    assert.deepEqual(applyIdea(list, { op: 'delete', id: 'a' }), [])
  })
})

describe('ideas file', () => {
  it('round trips and skips broken rows', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-'))
    const file = path.join(dir, 'ideas.json')
    assert.deepEqual(readIdeas(file), [])
    const list = applyIdea([], { op: 'add', title: 'A' }, 1, 'a')
    writeIdeas(list, file)
    assert.deepEqual(readIdeas(file), list)
    fs.writeFileSync(file, JSON.stringify([...list, { id: 1 }, null, { id: 'x', title: 'y', status: 'nope', at: 1 }, { id: 'n', title: 'N', status: 'new', at: 1, updatedAt: 1, note: {} }, { id: 'u', title: 'U', status: 'new', at: 1 }]))
    assert.deepEqual(readIdeas(file), list)
    fs.writeFileSync(file, '{oops')
    assert.deepEqual(readIdeas(file), [])
    fs.rmSync(dir, { recursive: true })
  })

  it('the page gets cards and folders, the file keeps neither', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-')), file = path.join(dir, 'ideas.json'), cards = path.join(dir, 'cards.json')
    const list = [{ id: 'a', title: 'A', note: 'n', project: 'Shop', status: 'new' as const, at: 1, updatedAt: 1, from: 'Cart' }, { id: 'b', title: 'B', project: 'nowhere', status: 'new' as const, at: 1, updatedAt: 1 }]
    writeIdeas(list, file)
    const card = { title: 'Add a thing', kind: 'feature' as const, size: 's' as const, worth: 2 as const }
    saveCards({ [cardKey({ text: ideaText(list[0]) })]: card }, 1, cards)
    const shop = path.resolve('/p/shop')
    assert.deepEqual(shownIdeas([{ name: 'shop', path: shop }], file, cards), [{ ...list[0], project: shop, card }, list[1]])
    assert.deepEqual(readIdeas(file), list)
    fs.rmSync(dir, { recursive: true })
  })

  it('an idea from before the mark stays here when its chat was local, or is not known and a local chat ran then', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-')), file = path.join(dir, 'ideas.json'), cards = path.join(dir, 'cards.json')
    const THEN = Date.UTC(2026, 11, 28), shop = path.resolve('/p/shop')
    const idea = (id: string, more: object) => ({ id, title: id, status: 'new' as const, at: THEN, updatedAt: THEN, ...more })
    const MIN = 60_000, local = 'local:nemotron-3.5-bolt:e2b', DAY = 24 * 60 * MIN
    // Codex ids say when the chat began. History has its end, the live list its last write.
    const v7 = (at: number) => at.toString(16).padStart(12, '0').replace(/^(.{8})(.{4})$/, '$1-$2') + '-7000-8000-000000000000'
    const pay = { name: 'Pay', nemotron: local, sessionId: v7(THEN - 60 * MIN), archivedAt: THEN + 60 * MIN }
    const hosted = [{ name: 'Cart', nemotron: 'nvidia:nemotron-3.5-lightning-30b-a3b', startedAt: 1, archivedAt: THEN + DAY }, { name: 'Menu', startedAt: 1, archivedAt: THEN + DAY }, {}]
    const chats: NonNullable<ReturnType<NonNullable<Parameters<typeof shownIdeas>[3]>>> = [pay, ...hosted]
    // Rows this version cannot read: only an edit may drop them.
    const odd = [{ id: 'newer', title: 'N', status: 'paused', at: THEN, updatedAt: THEN }, { id: 'number', title: 'N', status: 'new', note: 5, at: THEN, updatedAt: THEN }]
    const shown = (list: ReturnType<typeof idea>[], known: typeof chats = chats) => {
      const was = JSON.stringify([...list, ...odd])
      fs.writeFileSync(file, was)
      const held = shownIdeas([{ name: 'shop', path: shop }], file, cards, () => known).filter(i => i.local).map(i => i.id)
      assert.equal(fs.readFileSync(file, 'utf8'), was, 'a read writes nothing')
      return held
    }
    const list = [idea('local', { from: 'Pay', at: THEN - 2 * DAY }), idea('unknown', { from: 'Gone' }), idea('hosted', { from: 'Cart' }), idea('claude', { from: 'Menu' }),
      idea('nameless', { project: 'shop' }), idea('folder', { project: shop })]
    assert.deepEqual(shown(list), ['local', 'unknown', 'nameless', 'folder'])
    assert.deepEqual(shown(list, hosted), [])
    assert.deepEqual(shown(list, []), [])
    // Five minutes on both sides.
    const edges = [-66, -64, 64, 66].flatMap(m => [idea('none' + m, { at: THEN + m * MIN }), idea('gone' + m, { from: 'Gone', at: THEN + m * MIN })])
    const inside = ['none-64', 'gone-64', 'none64', 'gone64']
    assert.deepEqual(shown(edges), inside)
    assert.deepEqual(shown(edges, [{ nemotron: local, startedAt: THEN - 60 * MIN, archivedAt: THEN + 60 * MIN }]), inside)
    assert.deepEqual(shown(edges, [{ nemotron: local, sessionId: pay.sessionId, updatedAt: THEN + 60 * MIN }]), inside)
    // With no start known only the end counts.
    assert.deepEqual(shown(edges, [{ nemotron: local, archivedAt: THEN + 60 * MIN }]), ['none64', 'gone64'])
    // A local and a hosted chat of one name: no telling which.
    assert.deepEqual(shown([idea('twins', { from: 'Pay' }), idea('claude', { from: 'Menu' })], [...chats, { name: 'Pay' }]), ['twins'])
    // Once every idea of a local chat gets the mark by its id, no time or name says more.
    const LATE = Date.UTC(2027, 0, 20)
    assert.deepEqual(shown([idea('late', { from: 'Pay', at: LATE }), idea('hand', { project: 'Old App', at: LATE })], [{ ...pay, archivedAt: LATE + DAY }]), [])
    fs.rmSync(dir, { recursive: true })
  })

  it('an idea keeps its card when it goes to the Plan', () => {
    for (const i of [{ title: 'Show the total' }, { title: 'Show the total', note: 'under 640 px' }, { title: 'Show the total', note: 'one\ntwo', link: 'https://example.com/a' }]) {
      const [row] = addAsked({ version: 1, todo: [], removed: {} }, { text: ideaText(i) }, 1).todo
      assert.equal(cardKey(row), cardKey({ text: ideaText(i) }))
    }
    // One from a chat on a local model goes to no other AI there either.
    assert.deepEqual([true, undefined].map(local => addAsked({ version: 1, todo: [], removed: {} }, { text: 'x', ...(local ? { local } : {}) }, 1).todo[0].local), [true, undefined])
  })
})
