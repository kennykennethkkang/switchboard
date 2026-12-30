import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { addTodo, afterFinish, claimItems, clearGone, commitCovered, dropped, editTodo, emptyDoc, finishItem, handStart, hostId, mergeDocs, moveChat, parseDoc, readDoc, restoreTicked, runItem, runMessage, startTodo, tickShipped, todoEnded, todoFinished, todoOpts, toolStep, updateDoc } from '../src/hub/todo'
import { commandProblem, handleHub } from '../src/hub/routes'
import { HubService } from '../src/hub/hub-service'
import type { ChatProgress, TodoDoc, TodoProof } from '../src/hub/types'

const LINES = 'Tests pass\nThe page loads'
const met = (check: number, how = 'pnpm test: 12 pass') => ({ check, state: 'met' as const, how })
const FULL: TodoProof[] = [{ check: 'Tests pass', state: 'met', how: 'pnpm test: 12 pass' }, { check: 'The page loads', state: 'met', how: '/receipts answers 200' }]
const open = (more = {}): TodoDoc => ({ ...emptyDoc(), todo: [{ id: 'a', text: 'Ship the receipts page', at: 1, opts: { doneWhen: LINES }, optsAt: 1, ...more }] })
const chat = (p: Partial<ChatProgress> = {}) => ({ sessionId: 's1', cwd: '/p', state: 'done', report: { done: ['Ship the receipts page'], left: [] }, ...p }) as ChatProgress
const read = (d: TodoDoc) => parseDoc(JSON.stringify(d))
const temp = async (d: TodoDoc, fn: (s: { file: string }) => Promise<void>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-proof-'))
  try { const s = { file: path.join(dir, 'todo.json') }; await updateDoc(s, () => d); await fn(s) } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}

describe('done when', () => {
  it('keeps 5 lines of 200 characters, next to the goal loop its own', () => {
    assert.deepEqual(todoOpts({ doneWhen: ' Tests  pass \r\n\n  The page loads\n' }), { doneWhen: LINES })
    assert.equal(todoOpts({ doneWhen: Array.from({ length: 9 }, (_, i) => `${i}${'x'.repeat(300)}`).join('\n') })?.doneWhen, Array.from({ length: 5 }, (_, i) => `${i}${'x'.repeat(199)}`).join('\n'))
    for (const doneWhen of ['', ' \n ', 5, null]) assert.equal(todoOpts({ doneWhen }), undefined)
    const loop = { mode: 'goal' as const, doneWhen: 'green' }
    assert.deepEqual(todoOpts({ loop, doneWhen: 'x' }), { loop, doneWhen: 'x' })
    assert.equal(commandProblem({ type: 'hub-todo-add', path: '/p', text: 'x', opts: { doneWhen: LINES } }), undefined)
    assert.ok(commandProblem({ type: 'hub-todo-add', path: '/p', text: 'x', opts: { doneWhen: 5 } }))
  })

  it('the run message lists them under their item and asks for proof once', () => {
    const [a] = open().todo, b = { id: 'b', text: 'Write docs', at: 1, body: 'Write docs\nshort' }
    const msg = runMessage([a, b, { ...a, id: 'c' }]), plain = runMessage([b])
    assert.match(msg, /^1\. Ship the receipts page \(id a\)\nDone when: 1\. Tests pass 2\. The page loads\n2\. Write docs \(id b\)\n {3}short\n3\. /m)
    assert.equal(msg.split('a proof for every line').length, 2)
    assert.equal(plain.includes('proof'), false)
    // The item it wraps comes back without the lines.
    assert.equal(runItem(runMessage([a])), a.text)
    assert.equal(runItem(runMessage([{ ...b, opts: { doneWhen: 'x' } }])), b.body)
  })
})

describe('closing on proof', () => {
  it('todo_done closes with every line met, and the finished row keeps the proof', () => {
    const r = toolStep(open(), { op: 'done', id: 'a', session: 's1', proof: [met(1), met(2, ' /receipts\nanswers 200 ')] }, 5)
    assert.equal(r.said, 'Done: Ship the receipts page')
    assert.deepEqual(r.doc.todo, [])
    assert.deepEqual(read(r.doc).ticked?.[0].proof, FULL)
    assert.equal(toolStep(open({ opts: undefined }), { op: 'done', id: 'a' }, 5).doc.todo.length, 0)
  })

  it('stays open on a line that is unmet, has no proof or says met with nothing', () => {
    const d = startTodo(open(), 'a', 's1', 2)
    const none = toolStep(d, { op: 'done', id: 'a' }, 5)
    assert.deepEqual(none.doc.todo[0].proof, [{ check: 'Tests pass', state: 'unknown', how: '' }, { check: 'The page loads', state: 'unknown', how: '' }])
    const r = toolStep(d, { op: 'done', id: 'a', proof: [met(1), { check: 2, state: 'unmet', how: 'it answers 404' }] }, 5)
    assert.deepEqual(read(r.doc).todo[0].proof, [FULL[0], { check: 'The page loads', state: 'unmet', how: 'it answers 404' }])
    assert.deepEqual([r.doc.todo[0].chat, r.doc.ticked, r.doc.todo[0].at], ['s1', undefined, 5])
    assert.match(r.said, /^Not closed: Ship the receipts page\. Still open: 2\. The page loads \(unmet: it answers 404\)\./)
    assert.match(r.said, /todo_done again with a proof for every line/)
    const empty = toolStep(d, { op: 'done', id: 'a', proof: [met(1, '  '), met(2), met(7)] }, 5)
    assert.deepEqual(empty.doc.todo[0].proof?.map(p => p.state), ['unknown', 'met'])
    assert.match(empty.said, /1\. Tests pass \(no proof\)/)
    assert.equal(toolStep(d, { op: 'done', id: 'a', proof: [met(1, 'x'.repeat(900)), { check: 2, state: 'unknown', how: '' }] }, 5).doc.todo[0].proof?.[0].how.length, 300)
  })

  it('the user always closes it', () => {
    assert.deepEqual(finishItem(open(), 'a', undefined, 5).todo, [])
  })

  it('a chat that reached Done or ended does not, unless all of it is proven', async () => {
    let asked = ''
    const says = async (q: string) => { asked += q; return 'a' }
    const held = open({ chat: 's1' })
    await temp(held, async s => {
      const d = await todoFinished(s, chat({ report: { done: ['Ship the receipts page'], left: ['Ship the receipts page'] } }), says)
      assert.deepEqual(d.todo.map(t => [t.id, t.chat, t.stopped]), [['a', undefined, true]])
      assert.equal(asked.includes('a: Ship'), false)
    })
    await temp(open(), async s => assert.equal((await todoEnded(s, chat({ state: 'working' }), says)).todo.length, 1))
    // Lines added while the model was asked.
    assert.deepEqual(afterFinish(held, chat(), ['a'], 5).todo.map(t => t.stopped), [true])
    // A Left line in the list from an older version, given lines since.
    const p = chat({ report: { done: ['x'], left: [] } }), id = afterFinish(emptyDoc(), chat({ report: { done: [], left: ['Ship the receipts page'] } }), [], 1).suggested![0].id
    assert.equal(afterFinish(open({ id, from: 's1' }), p, [], 5).todo.length, 1)
    await temp({ ...held, todo: [{ ...held.todo[0], proof: FULL }] }, async s => assert.deepEqual((await todoFinished(s, chat(), says)).ticked?.[0].proof, FULL))
  })

  it('neither a commit nor a release note does', async () => {
    let calls = 0
    await temp(open(), async s => {
      assert.equal(await commitCovered(s, { sha: 'abc1234', message: 'Ship the receipts page' }, async () => { calls++; return 'a' }), undefined)
      assert.equal(calls, 0)
      assert.equal((await readDoc(s)).todo.length, 1)
    })
    const src = { commits: [{ sha: 'abc1234', at: 9, subject: 'Ship the receipts page' }], changelog: [] } as unknown as Parameters<typeof tickShipped>[1]
    const d = open()
    assert.equal(tickShipped(d, src, 10), d)
  })
})

describe('when the proof goes', () => {
  const part: TodoProof[] = [FULL[0], { check: 'The page loads', state: 'unmet', how: '404' }]
  const was = (more = {}) => open({ proof: part, ...more })

  it('a new start or new lines clear it; a stop, a handoff and another text keep it', () => {
    assert.equal(claimItems(was(), ['a'], 'c1', new Set(), 5).todo[0].proof, undefined)
    assert.equal(handStart(was(), ['a'], 'c1', 5).todo[0].proof, undefined)
    assert.deepEqual(clearGone(was({ chat: 'c1', host: hostId() }), new Set(), 9e9).todo[0].proof, part)
    assert.deepEqual(moveChat(was({ chat: 'c1' }), 'c1', 'c2', 5).todo.map(t => [t.chat, t.proof]), [['c2', part]])
    assert.deepEqual(editTodo(was(), 'a', 'Ship it', 5).todo[0].proof, part)
    assert.deepEqual(editTodo(was(), 'a', 'Ship it', 5, { doneWhen: LINES, ai: 'codex' }).todo[0].proof, part)
    for (const opts of [null, { doneWhen: 'Tests pass' }]) assert.equal(editTodo(was(), 'a', 'Ship it', 5, opts).todo[0].proof, undefined)
  })

  it('put back keeps the lines only', () => {
    const [t] = restoreTicked(finishItem(was(), 'a', 'c1', 5), 'a', 6, 'b').todo
    assert.deepEqual([t.opts, t.proof], [{ doneWhen: LINES }, undefined])
  })

  it('reads only proof of a line it has', () => {
    const [t] = read(was({ proof: [...part, { check: 'Gone', state: 'met', how: 'x' }, { check: 'Tests pass', state: 'maybe', how: 'x' }, 5, null] })).todo
    assert.deepEqual(t.proof, part)
    assert.equal(read(was({ proof: { check: 'Tests pass' } })).todo[0].proof, undefined)
    assert.equal(read(was({ opts: undefined })).todo[0].proof, undefined)
  })

  it('an older version that drops the lines or the proof loses nothing in a merge', () => {
    const mine = was({ opts: { ai: 'codex', doneWhen: LINES }, optsAt: 3, at: 5 })
    for (const [at, proof] of [[5, part], [9, undefined]] as const) {
      const old = { ...emptyDoc(), todo: [{ id: 'a', text: 'Ship the receipts page', at, opts: { ai: 'codex' as const }, optsAt: 3 }] }
      assert.equal(dropped(mine, old), true)
      for (const m of [mergeDocs(mine, old, 10), mergeDocs(old, mine, 10)]) assert.deepEqual([m.todo[0].opts, m.todo[0].proof], [{ ai: 'codex', doneWhen: LINES }, proof])
    }
    const done = finishItem(mine, 'a', 'c1', 6), { proof: _p, ...bare } = done.ticked![0], old = { ...done, ticked: [bare] }
    assert.equal(dropped(done, old), true)
    for (const m of [mergeDocs(done, old, 10), mergeDocs(old, done, 10)]) assert.deepEqual(m.ticked?.[0].proof, part)
    // Lines taken off by hand carry a later stamp and stay off.
    const off = editTodo(mine, 'a', 'Ship the receipts page', 7, { ai: 'codex' })
    assert.equal(dropped(off, off), false)
    for (const m of [mergeDocs(mine, off, 10), mergeDocs(off, mine, 10)]) assert.deepEqual([m.todo[0].opts, m.todo[0].proof], [{ ai: 'codex' }, undefined])
  })
})

it('/hub/todo passes the proof on and refuses a malformed one', async () => {
  const h = new HubService()
  const seen: unknown[] = []
  const post = (proof: unknown) => handleHub(h, 'POST', `/hub/todo?token=${h.token}`, JSON.stringify({ op: 'done', cwd: '/p', id: 'a', proof }), undefined, async c => { seen.push(c.proof); return 'ok' })
  for (const proof of [undefined, [met(1)], [{ check: 2, state: 'unknown' }]]) assert.equal((await post(proof))?.status, 200)
  assert.deepEqual(seen, [undefined, [met(1)], [{ check: 2, state: 'unknown' }]])
  for (const proof of ['x', [{ check: '1', state: 'met', how: 'x' }], [{ check: 1, state: 'yes', how: 'x' }], [{ check: 1, state: 'met', how: 5 }], [null]]) {
    const r = await post(proof)
    assert.equal(r?.status, 400)
    assert.match(String(r?.body), /proof/)
  }
  assert.equal(addTodo(emptyDoc(), 'x', 1, 'a', { opts: { doneWhen: LINES } }).todo[0].opts?.doneWhen, LINES)
})
