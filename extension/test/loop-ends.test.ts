import { describe, it } from 'node:test'
import * as assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { runsAtWork, liveRuns, loopEnd, parseRun, readLoopEnds, readRun, reviewItem, saveLoopEnd, updateLoopEnd } from '../src/hub/loop-ends'
import { autopilotRound, wrapRound } from '../src/hub/indefinite'
import type { ChatProfile, ChatProgress } from '../src/hub/types'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'loop-ends-'))
const profile = (budget?: ChatProfile['budget']): ChatProfile => ({ plugins: {}, skills: {}, indefinite: 1000, budget })
const progress = { sessionId: 's', cwd: '/p', state: 'done', roles: [], tasks: [], startedAt: 0, at: 0, report: { done: ['Fixed login'], left: [], you: ['Sign in'] }, tests: { command: 'pnpm test', ok: false, at: 1, failed: 2, total: 10 } } as ChatProgress
const runFile = (root: string, v: unknown, name = 'last-run.json') => {
  const dir = path.join(root, '.switchboard', 'autopilot')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, name), typeof v === 'string' ? v : JSON.stringify(v))
}

describe('parseRun', () => {
  it('keeps what has the right shape and leaves out the rest', () => {
    assert.deepEqual(parseRun({ rounds: 2, items: [{ text: ' A\n b ', kept: true, check: 'tests pass' }, { text: 'C', kept: 'yes' }, null, { kept: true }], checks: 7, you: ['x', 3, ''] }),
      { rounds: 2, items: [{ text: 'A b', kept: true, check: 'tests pass' }], you: ['x'] })
    assert.deepEqual(parseRun({ rounds: -1 }), { items: [], you: [] })
    assert.equal(parseRun([]), undefined)
  })
  it('cuts long text and hides secrets', () => {
    const r = parseRun({ items: [{ text: 'x'.repeat(900), kept: true }], you: ['key ' + 'sk-' + 'abcdefghijklmnopqrstuvwxyz123456'] })!
    assert.equal(r.items[0].text.length, 300)
    assert.doesNotMatch(r.you[0], /abcdefghijklmnop/)
  })
  it('reads the example the wrap round gives', () => {
    const example = /run-7\.json[^{]*(\{.*\})\./.exec(wrapRound('time is up', 7))![1]
    const r = parseRun(JSON.parse(example))!
    assert.ok(r.rounds && r.items.length && r.items[0].check && r.items[0].see && r.checks && r.you.length)
  })
  it('reads the examples a round gives, and keeps the newest items', () => {
    const text = autopilotRound(1, '3.0 h left', 7)
    const file = JSON.parse(/run-7\.json[^{]*(\{.*?\})\. Keep/.exec(text)![1]), item = JSON.parse(/run-7\.json as (\{.*?\})/.exec(text)![1])
    const r = parseRun({ ...file, items: [...Array(50).fill({ text: 'old', kept: true }), item] })!
    assert.ok(r.now && r.items.length === 40 && r.items[39].see)
  })
})

describe('liveRuns', () => {
  it('reads the run of each live Autopilot chat, never the project file for a worktree', () => {
    const root = tmp(), tree = path.join(root, '.claude', 'worktrees', 'x')
    fs.mkdirSync(path.join(tree, 'web'), { recursive: true })
    runFile(root, { now: 'In the project', items: [] })
    const chats = [{ sessionId: 'main', cwd: root, live: true }, { sessionId: 'tree', cwd: path.join(tree, 'web'), live: true }, { sessionId: 'gone', cwd: root, live: false }, { sessionId: 'goal', cwd: root, live: true }]
    const of = (id: string) => profile(id === 'goal' ? undefined : { autopilot: true })
    assert.deepEqual(liveRuns(chats, of), { main: { now: 'In the project', items: [], you: [] } })
    runFile(tree, { now: 'In the worktree', items: [] })
    assert.equal(liveRuns(chats, of).tree.now, 'In the worktree')
    // The run's own file, named by when it began, beats the shared one.
    runFile(root, { now: 'Its own', items: [] }, 'run-1000.json')
    runFile(root, { now: 'Another run', items: [] }, 'run-2000.json')
    assert.equal(liveRuns(chats, of).main.now, 'Its own')
    // An older usage-meter ends the run in the shared file.
    runFile(root, { items: [], checks: 'all pass' })
    fs.utimesSync(path.join(root, '.switchboard', 'autopilot', 'last-run.json'), new Date(), new Date(Date.now() + 5000))
    assert.equal(liveRuns(chats, of).main.checks, 'all pass')
  })
})

describe('loopEnd', () => {
  it('takes the run file of an Autopilot run', () => {
    const root = tmp()
    runFile(root, { rounds: 3, items: [{ text: 'A', kept: false, check: 'risk 69' }], checks: 'all pass', you: [] })
    const e = loopEnd({ sessionId: 's', usage: 'used over 3h', reason: 'time is up' }, { name: 'Chat', cwd: path.join(root, 'sub') }, profile({ autopilot: true }), progress, 5000)!
    assert.deepEqual(e, { id: 's-1000', sessionId: 's', name: 'Chat', cwd: path.join(root, 'sub'), kind: 'autopilot', startedAt: 1000, endedAt: 5000, usage: 'used over 3h', reason: 'time is up', rounds: 3, items: [{ text: 'A', kept: false, check: 'risk 69' }], checks: 'all pass', you: [] })
  })
  it('falls back to the standup when the file is old, broken or missing', () => {
    const root = tmp()
    runFile(root, { rounds: 9, items: [] })
    assert.equal(readRun(root, Date.now() + 60_000), undefined)
    runFile(root, '{broken')
    const e = loopEnd({ sessionId: 's' }, { cwd: root }, profile({ autopilot: true }), progress)!
    assert.equal(e.rounds, undefined)
    assert.deepEqual([e.items, e.you, e.checks], [[{ text: 'Fixed login', kept: true }], ['Sign in'], 'pnpm test: failed (8 of 10)'])
  })
  it('a goal never reads the run file, and no loop gives no card', () => {
    const root = tmp()
    runFile(root, { rounds: 9, items: [] })
    assert.equal(loopEnd({ sessionId: 's' }, { cwd: root }, profile(), undefined)!.rounds, undefined)
    assert.equal(loopEnd({ sessionId: 's' }, { cwd: root }, { plugins: {}, skills: {} }, undefined), undefined)
  })
})

describe('loop-ends.json', () => {
  it('saves newest first, once per run, keeps a review and the seen mark, and forgets after 30 days', () => {
    const file = path.join(tmp(), 'loop-ends.json')
    const make = (id: string, endedAt = Date.now()) => ({ ...loopEnd({ sessionId: id }, { cwd: '/p' }, profile(), undefined, endedAt)! })
    saveLoopEnd(make('a'), file); saveLoopEnd(make('b'), file); saveLoopEnd({ ...make('a'), rounds: 4 }, file)
    assert.deepEqual(readLoopEnds(file).map(e => [e.sessionId, e.rounds]), [['a', 4], ['b', undefined]])
    updateLoopEnd({ id: 'a-1000', limitPct: 35 }, file)
    assert.equal(readLoopEnds(file)[0].limitPct, 35)
    saveLoopEnd({ ...make('c'), items: [{ text: 'A', kept: true }, { text: 'B', kept: true }] }, file)
    reviewItem('c-1000', 1, 'change', file); reviewItem('c-1000', 9, 'good', file); reviewItem('none', 0, 'good', file)
    assert.deepEqual(readLoopEnds(file)[0].items, [{ text: 'A', kept: true }, { text: 'B', kept: true, review: 'change' }])
    updateLoopEnd({ id: 'c-1000', items: [{ text: 'A', kept: true }, { text: 'B', kept: true }] }, file)
    assert.equal(readLoopEnds(file)[0].items[1].review, 'change')
    updateLoopEnd({ id: 'a-1000', seen: true }, file)
    updateLoopEnd({ id: 'a-1000', limitPct: 36 }, file)
    assert.deepEqual(readLoopEnds(file).map(e => [e.sessionId, e.seen]), [['c', undefined], ['a', true], ['b', undefined]])
    assert.equal(readLoopEnds(file, Date.now() + 8 * 24 * 3_600_000).length, 3)
    assert.deepEqual(readLoopEnds(file, Date.now() + 31 * 24 * 3_600_000), [])
    fs.writeFileSync(file, '{"no":"list"}')
    assert.deepEqual(readLoopEnds(file), [])
  })
})

describe('runsAtWork', () => {
  const now = 1_000 * 3_600_000, H = 3_600_000
  const at = (o: object) => [{ sessionId: 'a', live: true, status: 'idle', statusAt: now - H, ...o }]
  const on = () => profile(undefined)
  it('is a live chat with Autopilot or a goal on, also between rounds and in a usage pause', () => {
    assert.equal(runsAtWork(at({}), on, now), true)
    assert.equal(runsAtWork(at({ status: 'busy', statusAt: now - 9 * H }), on, now), true)
    assert.equal(runsAtWork(at({ statusAt: undefined }), on, now), true)
  })
  it('is not a closed chat, a chat with no loop, or a loop left on in a chat that has been still for six hours', () => {
    assert.equal(runsAtWork(at({ live: false }), on, now), false)
    assert.equal(runsAtWork(at({}), () => undefined, now), false)
    assert.equal(runsAtWork(at({}), () => ({ plugins: {}, skills: {}, checkBack: { everyMin: 30, count: 0 } }), now), false)
    assert.equal(runsAtWork(at({ statusAt: now - 7 * H }), on, now), false)
    // A Codex row has no statusAt, only when its log was last written.
    assert.equal(runsAtWork(at({ statusAt: undefined, updatedAt: now - 7 * H }), on, now), false)
    assert.equal(runsAtWork(at({ statusAt: undefined, updatedAt: now - H }), on, now), true)
  })
})
