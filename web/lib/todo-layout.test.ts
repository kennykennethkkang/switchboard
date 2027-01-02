import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { HubState, TodoItem, TodoList } from './hub-types'
import { titleOf } from './todo-view'
import { planCount, planRows, rowsOf, splitA, decides, closedOf, toggled, waitText, snoozeTo, snoozed, liveSnoozes, splitKnown, checksOf, metText, unproven, DAY } from './todo-layout'

const now = 100 * DAY, no = () => false
const item = (id: string, more: Partial<TodoItem> = {}): TodoItem => ({ id, text: `do ${id}`, at: 1, ...more })
const ids = (rows: Array<{ t: TodoItem }>) => rows.map(r => r.t.id)

it('planCount is every open item Plan shows, whatever project is picked', () => {
  const todos = { '/a': { todo: [item('r'), item('s', { stopped: true }), item('y', { why: 'you' }), item('run', { chat: 'live' })], suggested: [item('s1')] }, '/b': { todo: [item('d', { notBefore: now + DAY })], ticked: [{ id: 'x', text: 'x', at: now }] }, '/c': { todo: [] } }
  const hub = { todos, chats: [{ sessionId: 'live', live: true }] } as unknown as HubState
  assert.equal(planCount(hub, now), 6)
  const rows = planRows(hub, '/b', now)
  assert.deepEqual(rows.map(p => p.f).sort(), ['/a', '/b'])
  assert.equal(rows.reduce((n, p) => n + Object.values(p.a).flat().length, 0), planCount(hub, now))
  assert.equal(planCount({ chats: [] } as unknown as HubState, now), 0)
})

describe('rowsOf', () => {
  const list: TodoList = {
    todo: [item('r'), item('s', { stopped: true }), item('ok', { needsOk: true }), item('d', { notBefore: now + DAY }), item('y', { why: 'you' }), item('run', { chat: 'live' })],
    suggested: [item('s1'), item('s2')], ticked: [{ id: 'x', text: 'x', at: now - DAY }, { id: 'old', text: 'old', at: now - 30 * DAY }],
  }
  const live = (c?: string) => c === 'live'
  it('gives each open item its status and wait, suggestions as inbox, done from the last week', () => {
    const r = rowsOf(list, live, now, no)
    assert.deepEqual(r.open.map(x => [x.t.id, x.status, x.wait?.why]), [['r', 'ready', undefined], ['s', 'waiting', 'stopped'], ['ok', 'waiting', 'ok'], ['d', 'waiting', 'date'], ['y', 'waiting', 'you'], ['run', 'running', undefined]])
    assert.deepEqual(ids(r.inbox), ['s1', 's2'])
    assert.deepEqual(r.done.map(t => t.id), ['x'])
  })
  it('explains why a synced item needs a press here', () => {
    const remote = item('x', { needsOk: true, fromOrigin: true })
    const row = rowsOf({ todo: [remote] }, live, now, no).open[0]
    assert.ok(decides(row))
    assert.match(waitText(row.wait!, String).detail ?? '', /another computer/i)
    assert.equal(row.wait!.noCheck, undefined)
    const boxed = { todo: [item('x', { needsOk: true, fromOrigin: 'box' as const })] }
    assert.match(waitText(rowsOf(boxed, live, now, no).open[0].wait!, String).detail ?? '', /^This item came from another computer or a container chat\. Choose Approve/)
    assert.match(waitText(rowsOf({ ...boxed, sync: { state: 'synced', only: false } }, live, now, no).open[0].wait!, String).detail ?? '', /or a container chat\. This repo is not on GitHub/)
    const far = rowsOf({ todo: [remote, item('mine', { needsOk: true })], sync: { state: 'synced', optIn: true, only: false } }, live, now, no).open
    assert.match(waitText(far[0].wait!, String).detail ?? '', /not on GitHub.*cannot check who can push.*Only I can push here/)
    assert.deepEqual(far.map(r => r.wait!.noCheck), [true, undefined])
    assert.equal(rowsOf({ todo: [remote], sync: { state: 'synced', only: true } }, live, now, no).open[0].wait!.noCheck, undefined)
  })
  it('a snoozed suggestion leaves the inbox', () => {
    assert.deepEqual(ids(rowsOf(list, live, now, id => id === 's1').inbox), ['s2'])
  })
  it('a prerequisite sits above the item it comes before', () => {
    const l: TodoList = { todo: [item('a'), item('p', { before: 'a' })] }
    assert.deepEqual(ids(rowsOf(l, no, now, no).open), ['p', 'a'])
    assert.equal(rowsOf(l, no, now, no).open[0].depth, 1)
  })
})

describe('layouts', () => {
  const list: TodoList = {
    todo: [item('r'), item('s', { stopped: true }), item('ok', { needsOk: true }), item('d', { notBefore: now + DAY }), item('y', { why: 'you' }), item('run', { chat: 'live' })],
    suggested: [item('s1')],
  }
  const rows = rowsOf(list, c => c === 'live', now, no)
  it('A: your steps, approvals and suggestions come first; stopped items have their own section', () => {
    const a = splitA(rows)
    assert.deepEqual(ids(a.decide), ['y', 'ok', 's1'])
    assert.deepEqual(ids(a.queue), ['r'])
    assert.deepEqual(ids(a.stopped), ['s'])
    assert.deepEqual(ids(a.running), ['run'])
    assert.deepEqual(ids(a.waiting), ['d'])
  })
  it('a step the card gives to you is in Needs you, the one due first on top, unless a chat works on it', () => {
    const card = (who: 'you' | 'elsewhere', due?: number) => ({ title: 'T', kind: 'fix' as const, size: 's' as const, worth: 2 as const, who, due })
    const r = rowsOf({ todo: [item('a', { card: card('you') }), item('b', { card: card('you', now + DAY), when: { parked: true } }), item('c', { card: card('elsewhere') }), item('run', { chat: 'live', card: card('you') })] }, c => c === 'live', now, no), a = splitA(r)
    assert.deepEqual([ids(a.decide), ids(a.queue), ids(a.running)], [['b', 'a'], ['c'], ['run']])
    assert.deepEqual(r.open.filter(decides).map(x => x.t.id), ['a', 'b'])
  })
})

describe('closed sections', () => {
  it('reads a stored list and shrugs off junk', () => {
    assert.deepEqual(closedOf('["queue","waiting"]'), ['queue', 'waiting'])
    assert.deepEqual(closedOf(null), [])
    assert.deepEqual(closedOf('{bad'), [])
    assert.deepEqual(closedOf('{"a":1}'), [])
    assert.deepEqual(closedOf('["queue",3]'), ['queue'])
  })
  it('toggles one section', () => {
    assert.deepEqual(toggled(['queue'], 'waiting'), ['queue', 'waiting'])
    assert.deepEqual(toggled(['queue', 'waiting'], 'queue'), ['waiting'])
  })
})

describe('waitText', () => {
  const day = (at: number) => `day${at}`
  it('says why an item waits, in words a new user reads', () => {
    assert.equal(waitText({ why: 'ok' }, day).label, 'Needs your OK')
    assert.equal(waitText({ why: 'date', until: 7 }, day).label, 'Starts day7')
    assert.equal(waitText({ why: 'stopped' }, day).label, 'Stopped')
    assert.match(waitText({ why: 'stopped' }, day).detail ?? '', /chat ended/)
    assert.equal(waitText({ why: 'you' }, day).label, 'Your step')
    assert.equal(waitText({ why: 'blocked' }, day).label, 'Blocked')
    assert.equal(waitText({ why: 'after', on: item('p', { short: 'Fix login' }) }, day).label, 'Waiting')
    assert.match(waitText({ why: 'after', on: item('p', { short: 'Fix login' }) }, day).detail ?? '', /after "Fix login" is done/)
  })
  it('removes a date prefix from a scheduled row title', () => {
    assert.equal(titleOf(item('a', { text: 'On or after 2026-11-30, compare options' })), 'compare options')
  })
})

describe('proof', () => {
  const opts = { doneWhen: 'tests pass\nthe file opens' }, met = { check: 'tests pass', state: 'met' as const, how: '12 pass' }, bad = { check: 'the file opens', state: 'unmet' as const, how: 'empty file' }
  it('puts what a chat showed on each check', () => {
    assert.deepEqual(checksOf(item('a')), [])
    assert.deepEqual(checksOf(item('a', { opts })), [{ check: 'tests pass' }, { check: 'the file opens' }])
    assert.deepEqual(checksOf(item('a', { opts, proof: [bad, met] })), [met, bad])
    assert.deepEqual(checksOf(item('a', { opts, proof: [met] })), [met, { check: 'the file opens', state: 'unknown', how: '' }])
  })
  it('counts them for a done item and a stopped one', () => {
    const all = [met, { ...bad, state: 'met' as const }]
    assert.equal(metText({ opts, proof: all }), '2 checks met')
    assert.equal(metText({ opts: { doneWhen: 'tests pass' }, proof: [met] }), '1 check met')
    assert.equal(metText({ opts, proof: [met, bad] }), '1 of 2 checks met')
    assert.equal(metText({ opts }), undefined)
    assert.equal(metText({}), undefined)
    assert.equal(unproven({ opts, proof: [met, bad] }), '1 of 2 checks proven')
    assert.equal(unproven({ opts }), '0 of 2 checks proven')
    assert.equal(unproven({ opts, proof: all }), undefined)
    assert.equal(unproven({}), undefined)
  })
})

describe('snooze', () => {
  it('tomorrow is a day on, next week seven', () => {
    assert.equal(snoozeTo(now, 'tomorrow'), now + DAY)
    assert.equal(snoozeTo(now, 'week'), now + 7 * DAY)
  })
  it('a snooze holds until its time, then lets go', () => {
    const m = { a: now + 1, b: now - 1 }
    assert.equal(snoozed(m, 'a', now), true)
    assert.equal(snoozed(m, 'b', now), false)
    assert.equal(snoozed(m, 'zz', now), false)
    assert.deepEqual(liveSnoozes(m, now), { a: now + 1 })
  })
})

describe('splitKnown', () => {
  it('folders outside the known projects go to Other folders; without a list nothing does', () => {
    assert.deepEqual(splitKnown(['/a', '/b', '/c'], ['/a', '/c']), { main: ['/a', '/c'], other: ['/b'] })
    assert.deepEqual(splitKnown(['/a', '/b'], undefined), { main: ['/a', '/b'], other: [] })
    assert.deepEqual(splitKnown(['/a/sub'], ['/a']), { main: ['/a/sub'], other: [] })
  })
})
