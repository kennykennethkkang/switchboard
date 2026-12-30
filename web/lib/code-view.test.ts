import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { langOf, loadFile, loadFiles, noteForLines, quickOpen, searchCode, treeOf } from './code-view'

const answer = (status: number, body: unknown = {}) => {
  const urls: string[] = []
  const f = (async (url: string) => { urls.push(url); return new Response(JSON.stringify(body), { status }) }) as unknown as typeof fetch
  return { f, urls }
}

describe('loads', () => {
  it('asks the proxy and tells none from a problem', async () => {
    const ok = answer(200, { hits: [], cut: false })
    assert.deepEqual(await searchCode('/p', 'a b', { word: true, regex: false }, ok.f), { hits: [], cut: false })
    await loadFile('/p', 'a/b.ts', ok.f)
    assert.deepEqual(ok.urls, ['/hub/code/search?root=%2Fp&q=a+b&word=1', '/hub/code/file?root=%2Fp&path=a%2Fb.ts'])
    assert.equal(await loadFiles('/p', answer(404).f), null)
    assert.match(await loadFiles('/p', answer(403).f) as string, /signed out/)
    const other = (async () => new Response('Switchboard does not know this folder', { status: 400 })) as unknown as typeof fetch
    assert.equal(await loadFiles('/p', other), 'Switchboard does not know this folder')
  })
})

describe('treeOf', () => {
  it('nests folders first', () => {
    assert.deepEqual(treeOf([{ path: 'z.ts' }, { path: '.env', secret: true }, { path: 'a/b/c.ts' }, { path: 'a/a.ts' }]), [
      { name: 'a', path: 'a', children: [
        { name: 'b', path: 'a/b', children: [{ name: 'c.ts', path: 'a/b/c.ts' }] },
        { name: 'a.ts', path: 'a/a.ts' },
      ] },
      { name: '.env', path: '.env', secret: true },
      { name: 'z.ts', path: 'z.ts' },
    ])
  })
})

describe('quickOpen', () => {
  const files = ['chat/view/index.ts', 'lib/chat-view.ts', 'lib/chart.ts', 'components/ChatView.tsx', 'docs/api.md']
  const paths = (q: string) => quickOpen(files, q).map(m => m.path)
  it('ranks the file name over folders, and word starts over the middle', () => {
    assert.deepEqual(paths('cv').slice(0, 2).sort(), ['components/ChatView.tsx', 'lib/chat-view.ts'])
    assert.equal(paths('chatview')[2], 'chat/view/index.ts')
    assert.deepEqual(paths('zzz'), [])
    assert.equal(paths('').length, files.length)
  })
  it('marks what matched', () => {
    const [m] = quickOpen(['lib/chat-view.ts'], 'cv')
    assert.deepEqual(m.ranges, [[4, 5], [9, 10]])
    assert.deepEqual(quickOpen(['lib/chat-view.ts'], 'chat')[0].ranges, [[4, 8]])
  })
})

describe('noteForLines and langOf', () => {
  it('writes the message for picked lines', () => {
    assert.equal(noteForLines('a/b.ts', 3, 4, 'x\ny\n', ' fix this '), 'fix this\n\na/b.ts lines 3-4:\n```ts\nx\ny\n```')
    assert.equal(noteForLines('R', 2, 2, '```', ''), 'R line 2:\n````\n```\n````')
  })
  it('names the language', () => {
    assert.deepEqual(['a.TSX', 'x.mjs', 'x.yml', 'a/.zshrc', 'x.h', 'x.hpp', 'x.py', 'LICENSE'].map(langOf), ['tsx', 'js', 'yaml', 'sh', 'c', 'cpp', 'py', ''])
  })
})
