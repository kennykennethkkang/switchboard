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

  it('an idea keeps its card when it goes to the Plan', () => {
    for (const i of [{ title: 'Show the total' }, { title: 'Show the total', note: 'under 640 px' }, { title: 'Show the total', note: 'one\ntwo', link: 'https://example.com/a' }]) {
      const [row] = addAsked({ version: 1, todo: [], removed: {} }, { text: ideaText(i) }, 1).todo
      assert.equal(cardKey(row), cardKey({ text: ideaText(i) }))
    }
    // One from a chat on a local model goes to no other AI there either.
    assert.deepEqual([true, undefined].map(local => addAsked({ version: 1, todo: [], removed: {} }, { text: 'x', ...(local ? { local } : {}) }, 1).todo[0].local), [true, undefined])
  })
})
