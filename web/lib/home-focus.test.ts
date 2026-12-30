import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { answerState, guardFor, guardKey, heldClick, keyAction, markFailed, orderQueue, pickKey, questionKey, sentKey, type QueueItem } from './home-focus'

describe('home queue', () => {
  it('orders by urgency, then longest wait', () => {
    const q: QueueItem[] = [
      { key: 'l', kind: 'learn', id: 'l' }, { key: 'r', kind: 'offer', id: 'r' }, { key: 'a', kind: 'approve', id: 'a', at: 1 },
      { key: 'new', kind: 'question', id: 'n', at: 9 }, { key: 'f', kind: 'fail', id: 'f' },
      { key: 'old', kind: 'question', id: 'o', at: 2 }, { key: 's', kind: 'stuck', id: 's', at: 3 },
    ]
    assert.deepEqual(orderQueue(q).map(i => i.key), ['old', 'new', 's', 'f', 'a', 'r', 'l'])
  })
  it('moves to the next item once the picked one is answered', () => {
    assert.equal(pickKey(['a', 'b', 'c'], 'b', 1), 'b')
    assert.equal(pickKey(['a', 'c'], 'b', 1), 'c')
    assert.equal(pickKey(['a', 'b'], 'c', 2), 'b')
    assert.equal(pickKey([], 'a', 0), undefined)
  })
  it('puts answered items last, so a lone one stays', () => {
    const q: QueueItem[] = [{ key: 'a', kind: 'question', id: 'a', sent: true }, { key: 'b', kind: 'learn', id: 'b' }]
    assert.deepEqual(orderQueue(q).map(i => i.key), ['b', 'a'])
    assert.deepEqual(orderQueue(q.slice(0, 1)).map(i => i.key), ['a'])
  })
  it('maps keys, and a number only picks', () => {
    assert.deepEqual(keyAction('j', 2), { step: 1 })
    assert.deepEqual(keyAction('ArrowUp', 2), { step: -1 })
    assert.deepEqual(keyAction('3', 1), { pick: 2 })
    assert.deepEqual(keyAction('Enter', 1), { open: true })
    for (const k of ['0', 'g', 'n', '?']) assert.equal(keyAction(k, 5), undefined)
    assert.equal(keyAction('ArrowDown', 1), undefined)
    assert.equal(keyAction('j', 0), undefined)
  })
  it('gives each new ask of a chat its own key', () => {
    const ask = (id: string) => ({ sessionId: 's', question: 'Go on?', ask: { id } })
    assert.notEqual(questionKey(ask('1')), questionKey(ask('2')))
    assert.equal(questionKey(ask('1')), questionKey({ ...ask('1'), question: 'Go on? ' }))
    assert.notEqual(questionKey({ sessionId: 's', question: 'A?', at: 1 }), questionKey({ sessionId: 's', question: 'B?', at: 1 }))
    assert.equal(questionKey({ sessionId: 's', question: 'A?', at: 1 }), questionKey({ sessionId: 's', question: 'A?', at: 2 }))
  })
  it('keeps the sent mark while the same ask gets a new time', () => {
    const ask = (at: number) => ({ sessionId: 's', question: 'Go on?', at, ask: { id: '1' } })
    assert.equal(sentKey(ask(1)), sentKey(ask(2)))
    assert.notEqual(sentKey({ sessionId: 's', question: 'A?', at: 1 }), sentKey({ sessionId: 's', question: 'A?', at: 2 }))
  })
  it('an answer reads as sent until it fails or nobody picks it up', () => {
    const a = { at: 100, sessionId: 's' }
    assert.equal(answerState(undefined, 100), undefined)
    assert.equal(answerState(a, 200), 'sent')
    assert.equal(answerState({ ...a, fail: 'gone' }, 200), 'failed')
    assert.equal(answerState(a, 100 + 30_000), 'late')
  })
  it('marks only the answer that was refused, and a second refusal keeps the first', () => {
    const all = { a: { at: 100, sessionId: 's' }, b: { at: 100, sessionId: 't' } }
    const no = (type: string, sessionId: string, at = 150) => ({ text: 'answer failed: gone', at, for: { type, sessionId } })
    const one = markFailed(all, no('hub-answer', 's'))
    assert.deepEqual(one, { a: { at: 100, sessionId: 's', fail: 'gone' }, b: all.b })
    assert.equal(markFailed(one, no('hub-send', 't')).a.fail, 'gone')
    for (const p of [null, no('hub-answer', 's', 50), no('hub-star', 's')]) assert.equal(markFailed(all, p), all)
  })
  it('a card that swapped in by itself holds keys, and typing on holds them longer', () => {
    const g = guardFor(false, 1000)
    assert.deepEqual(guardKey(g, 'Enter', 1999), { held: true, guard: g })
    assert.equal(guardKey(g, 'j', 1500).held, true)
    const typed = guardKey(g, 'x', 1900).guard
    assert.equal(guardKey(typed, 'Enter', 2899).held, true)
    assert.equal(guardKey(typed, 'Enter', 2900).held, false)
    // a tap is not typing
    assert.deepEqual([heldClick(typed, 1999, false), heldClick(typed, 2000, false), heldClick(typed, 2000, true)], [true, false, true])
    for (const key of ['Tab', ' ', 'Enter', 'j', 'Shift']) assert.equal(guardKey(g, key, 1900).guard, g, key)
    assert.equal(guardKey(g, 'x', 1900, true).guard, g, 'typed in the card itself')
  })
  it('a number picks at any time, since nothing is answered until Enter', () => {
    for (const own of [true, false]) assert.equal(guardKey(guardFor(own, 1000), '1', 1010).held, false)
  })
  it('after your own answer only Enter and taps wait, for half a second', () => {
    const g = guardFor(true, 1000)
    assert.equal(guardKey(g, 'j', 1200).held, false)
    assert.equal(guardKey(g, 'Enter', 1200).held, true)
    assert.equal(guardKey(g, 'Enter', 1500).held, false)
    assert.equal(guardKey(g, 'x', 1200).guard, g)
  })
})
