import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { diffJson, keepSame, patchJson } from './hub-share'
import type { HubState } from './hub-types'

const st = (o: Record<string, unknown>) => o as unknown as HubState

describe('keepSame', () => {
  it('keeps the old object for each field whose content did not change', () => {
    const prev = st({ chats: [{ sessionId: 'a' }], todos: { items: [1] }, progress: [{ at: 1 }] })
    const next = st({ chats: [{ sessionId: 'a' }], todos: { items: [1] }, progress: [{ at: 2 }] })
    const out = keepSame(prev, next)
    assert.equal(out.chats, prev.chats)
    assert.equal((out as unknown as Record<string, unknown>).todos, (prev as unknown as Record<string, unknown>).todos)
    assert.equal(out.progress, next.progress)
    assert.notEqual(out, prev)
  })

  it('answers the old state itself when nothing changed', () => {
    const prev = st({ chats: [], voice: 'off' })
    assert.equal(keepSame(prev, st({ chats: [], voice: 'off' })), prev)
  })

  it('takes the new state when there is no old one, and drops fields the new one left out', () => {
    const next = st({ chats: [] })
    assert.equal(keepSame(null, next), next)
    const out = keepSame(st({ chats: [], repo: { files: [] } }), st({ chats: [] }))
    assert.equal('repo' in out, false)
  })
})

describe('diffJson and patchJson', () => {
  const both = (a: unknown, b: unknown) => { const p = JSON.parse(JSON.stringify(diffJson(a, b))); assert.equal(JSON.stringify(patchJson(a, p)), JSON.stringify(b)); return JSON.stringify(p) }
  it('sends one new tool call, not the list or the chat it is in', () => {
    const call = (n: number) => ({ tool: 'Bash', target: 'x'.repeat(200), n })
    const old = [{ sessionId: 'a', tools: [0, 1, 2, 3].map(call) }, { sessionId: 'b', tools: [9].map(call) }]
    // The list is full, so the oldest call falls off; and the busy chat moves to the top.
    const next = [{ sessionId: 'b', tools: [9, 10].map(call), ask: 'x' }, { sessionId: 'a', tools: [1, 2, 3, 4].map(call) }]
    assert.ok(both(old, next).length < 700)
    const out = patchJson(old, diffJson(old, next)) as typeof old
    assert.equal(out[1].tools[0], old[0].tools[1])
  })
  it('holds for lists that shrink, repeat, swap or change kind, and for keys that go', () => {
    const seen: [unknown, unknown][] = [[[1, 2, 3], []], [[], [1]], [[1, 1, 2], [2, 1, 1, 1]], [{ a: 1, b: { c: [1] } }, { b: { c: [1, 2] } }], [[1], { a: 1 }], [{}, { '': 1 }], [{ a: [1], b: 1, c: 1 }, { a: [2], b: 1, c: 1 }], [{ a: 1, b: 1 }, { z: 1, b: 2, a: 1 }], [{ a: null }, { a: {} }], [null, [null]], ['x', null],
      [[{ id: 1, a: 1 }, { id: 1, a: 2 }], [{ id: 1, a: 3 }, { id: 1, a: 1 }]], [{ files: [{ path: 'a', v: 1 }] }, { files: [{ path: 'b' }, { path: 'a', v: 2 }] }], [JSON.parse('{"__proto__":{"x":1},"k":1}'), JSON.parse('{"__proto__":{"x":2},"k":1}')]]
    for (const [a, b] of seen) both(a, b)
  })
  it('holds for random values', () => {
    let seed = 7
    const r = (n: number) => { seed = (seed * 16807) % 2147483647; return seed % n }
    const make = (d: number): unknown => d && r(3) ? r(2) ? Array.from({ length: r(5) }, () => make(d - 1)) : Object.fromEntries(Array.from({ length: r(5) }, () => ['abcid'.charAt(r(5)) + (r(4) ? '' : 'd'), make(d - 1)])) : [r(3), 'x', null, true][r(4)]
    for (let i = 0; i < 3000; i++) both(make(4), make(4))
  })
})
