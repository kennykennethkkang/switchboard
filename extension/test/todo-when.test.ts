import { after, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { execFileSync } from 'child_process'
import { START_GRACE_MS, addAsked, addTodo, autoStartPlan, claimItems, clearGone, dropped, editTodo, emptyDoc, finishItem, handStart, hostId, holdReason, mergeDocs, moveTodo, parseDoc, restoreTicked, setPilot, setWhen, upcoming } from '../src/hub/todo'
import { commandProblem } from '../src/hub/routes'
import { hub } from '../src/hub/hub-service'
import type { TodoDoc, TodoItem, TodoStart } from '../src/hub/types'

// hostId writes a file under HOME.
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-home-'))
process.env.HOME = HOME
process.env.USERPROFILE = HOME
after(() => fs.rmSync(HOME, { recursive: true, force: true }))

const now = new Date(2026, 10, 20, 12, 0).getTime(), HOUR = 3600_000
const item = (id: string, more: Partial<TodoItem> = {}): TodoItem => ({ id, text: `do ${id}`, at: 0, ...more })
const doc = (todo: TodoItem[], more: Partial<TodoDoc> = {}): TodoDoc => ({ ...emptyDoc(), todo, ...more })
const base = { on: true, folder: '/p', busy: false, limited: false, tried: new Set<string>(), now }
const start = (todo: TodoItem[], more: Partial<Parameters<typeof autoStartPlan>[0]> = {}) => autoStartPlan({ ...base, todo, ...more })?.items.map(t => t.id)
const why = (todo: TodoItem[], at = now) => Object.fromEntries(upcoming(todo, 0, new Set(), at).held.map(h => [h.id, h.why]))
const disk = (d: unknown) => parseDoc(JSON.stringify(d))
const both = (a: TodoDoc, b: TodoDoc, at = now) => { const m = mergeDocs(a, b, at); assert.deepEqual(mergeDocs(b, a, at), m); return m }

describe('when an item joins the queue', () => {
  it('a parked item never starts, until its time puts it back at its place', () => {
    const p = item('p', { when: { parked: true } }), timed = { ...p, notBefore: now + HOUR }
    assert.deepEqual(start([p, item('a')]), ['a'])
    assert.equal(start([p], { now: now + 1000 * HOUR }), undefined)
    assert.deepEqual(why([p]), { p: 'parked' })
    assert.deepEqual(why([timed]), { p: 'date' })
    assert.deepEqual(start([item('a'), timed], { now: now + HOUR }), ['a'])
    assert.deepEqual(start([timed, item('a')], { now: now + HOUR }), ['p'])
  })

  it('a start time that came goes before the rest, the earliest first', () => {
    const todo = [item('a'), item('late', { notBefore: now }), item('early', { notBefore: now - HOUR }), item('b')]
    assert.deepEqual(start(todo), ['early'])
    assert.deepEqual(upcoming(todo, 0, new Set(), now).runs.map(r => r.ids), [['early'], ['late'], ['a'], ['b']])
    assert.deepEqual(start(todo, { now: now - 1 }), ['early'])
    assert.deepEqual(start(todo, { now: now - 2 * HOUR }), ['a'])
  })

  it('an item after another waits until that one is off the list, then runs in its own chat', () => {
    const b = item('b', { when: { after: 'a' } }), a = item('a')
    assert.deepEqual(start([b, a]), ['a'])
    assert.deepEqual(why([b, a]), { b: 'after' })
    // In a chat or stopped, a is still open.
    assert.equal(start([b, item('a', { chat: 'c1' })], { live: new Set(['c1']), pilot: { max: 2, at: 1 } }), undefined)
    assert.deepEqual(why([b, item('a', { stopped: true })]), { b: 'after', a: 'stopped' })
    const d = doc([b, a])
    for (const gone of [finishItem(d, 'a', undefined, now), doc([b])]) assert.deepEqual(start(gone.todo), ['b'])
    // A prerequisite that is also the item before it still gets a chat of its own.
    assert.deepEqual(start([item('x', { when: { after: 'pre' } }), item('pre', { before: 'x' })]), ['pre'])
  })

  it('itself, an id that is gone, or a circle never holds', () => {
    assert.deepEqual(start([item('a', { when: { after: 'a' } })]), ['a'])
    assert.deepEqual(start([item('a', { when: { after: 'gone' } })]), ['a'])
    const ring = [item('a', { when: { after: 'c' } }), item('b', { when: { after: 'a' } }), item('c', { when: { after: 'b' } })]
    assert.deepEqual(start(ring), ['a'])
    // Outside the circle, but after one in it: that one still has to finish.
    assert.deepEqual(why([...ring, item('d', { when: { after: 'b' } })]), { d: 'after' })
    // a needs p first and p waits for a: neither would ever start.
    assert.deepEqual(start([item('a'), item('p', { before: 'a', when: { after: 'a' } })]), ['p', 'a'])
  })
})

describe('how many run at once', () => {
  const run = (id: string, at = 0) => item(id, { chat: `c-${id}`, at }), live = new Set(['c-r', 'c-s'])
  it('starts the next one while fewer than max to-do chats run or were just claimed', () => {
    const todo = [run('r'), item('a'), item('b')], pilot = { max: 2, at: 1 }
    assert.equal(start(todo, { live }), undefined)
    assert.equal(start(todo, { live, pilot: { at: 1 } }), undefined)
    assert.deepEqual(start(todo, { live, pilot }), ['a'])
    assert.equal(start([run('s'), ...todo], { live, pilot }), undefined)
    assert.equal(start([run('n', now - 1000), ...todo], { live, pilot }), undefined)
    assert.deepEqual(start([run('n', now - START_GRACE_MS - 1), ...todo], { live, pilot }), ['a'])
    // One chat with two items is one.
    assert.deepEqual(start([item('r2', { chat: 'c-r' }), ...todo], { live, pilot }), ['a'])
  })

  it('keeps the other holds, and leaves an item whose prerequisite is still running', () => {
    const pilot = { max: 3, at: 1 }, todo = [run('r'), item('a')]
    for (const s of [{ limited: true }, { memory: { level: 4, chats: 4 } }, { failedAt: now }, { resumed: now }, { pilot: { ...pilot, paused: true as const } }, { on: false }])
      assert.equal(start(todo, { live, pilot, ...s }), undefined, JSON.stringify(s))
    assert.deepEqual(start([item('r', { chat: 'c-r', before: 'x' }), item('x'), item('y')], { live, pilot }), ['y'])
  })

  it('the pilot keeps max, checked on read and safe from an older version', () => {
    const d = setPilot(emptyDoc(), { max: 3 }, 5)
    assert.deepEqual(d.pilot, { max: 3, maxAt: 5, at: 0 })
    assert.deepEqual(setPilot(d, { paused: true }, 6).pilot, { max: 3, maxAt: 5, paused: true, at: 6 })
    assert.equal(disk(d).pilot?.max, 3)
    for (const max of [0, 5, 1.5, '2', null]) assert.equal(disk({ ...d, pilot: { max, at: 5 } }).pilot?.max, undefined)
    const older = { ...emptyDoc(), pilot: { on: true, at: 9 } }
    assert.equal(dropped(d, older), true)
    assert.deepEqual(both(d, older).pilot, { on: true, max: 3, maxAt: 5, at: 9 })
    assert.equal(disk({ ...d, pilot: { max: 3, maxAt: 'x', at: 5 } }).pilot?.maxAt, undefined)
  })

  it('the last max set wins, whoever paused later and whatever an old copy holds', () => {
    const four = setPilot(emptyDoc(), { on: true, max: 4 }, 1), one = setPilot(four, { max: 1 }, 5), paused = setPilot(four, { paused: true }, 7)
    assert.deepEqual(both(one, paused).pilot, { on: true, paused: true, max: 1, maxAt: 5, at: 7 })
    assert.equal(dropped(one, paused), true)
    assert.equal(dropped(one, one), false)
    // An older version pauses and drops max; a computer that still has 4 merges first.
    const old = { ...emptyDoc(), pilot: { on: true, paused: true as const, at: 7 } }
    assert.equal(both(one, both(four, old)).pilot?.max, 1)
    // Set on a clock that runs ahead, then here a minute later.
    assert.equal(both(setPilot(four, { max: 2 }, 90), setPilot(setPilot(four, { max: 2 }, 90), { max: 3 }, 6)).pilot?.max, 3)
  })
})

describe('set by hand', () => {
  it('replaces when and the start time whole', () => {
    const d = doc([item('a', { notBefore: 5, opts: { ai: 'codex' }, optsAt: 1 }), item('b')])
    const set = setWhen(d, ['a'], { parked: true }, now)
    // at stays: it says who holds the item, and a chat may have claimed it elsewhere.
    assert.deepEqual(set.todo, [item('a', { opts: { ai: 'codex' }, optsAt: 1, when: { parked: true }, whenAt: now, notBefore: 0 }), item('b')])
    const timed = setWhen(set, ['a'], { notBefore: now + HOUR }, now + 1).todo[0]
    assert.deepEqual([timed.when, timed.whenAt! > now, timed.notBefore, timed.at], [undefined, true, now + HOUR, 0])
    const plain = setWhen(setWhen(d, ['a', 'b'], { after: 'x', notBefore: 7 }, now), ['a', 'b'], null, now + 1)
    assert.deepEqual(plain.todo.map(t => [t.when, t.notBefore]), [[undefined, 0], [undefined, 0]])
  })

  it('adds with a start and on top of the queue', () => {
    const d = doc([item('a'), item('b')])
    const top = addAsked(d, { text: 'New', when: { after: 'a', notBefore: 9 }, next: true }, now, 'n')
    assert.deepEqual(top.todo.map(t => t.id), ['n', 'a', 'b'])
    assert.deepEqual(top.order, { ids: ['n', 'a', 'b'], at: now })
    assert.deepEqual(top.todo[0], { id: 'n', text: 'New', at: now, when: { after: 'a' }, whenAt: now, notBefore: 9 })
    // Another computer that added one meanwhile keeps the new one on top.
    assert.deepEqual(mergeDocs(addTodo(d, 'Other', now + 1, 'o'), top, now + 2).todo.map(t => t.id), ['n', 'a', 'b', 'o'])
    const plain = addAsked(d, { text: 'New', opts: { ai: 'codex' } }, now, 'n')
    assert.deepEqual([plain.order, plain.todo.at(-1)], [undefined, { id: 'n', text: 'New', at: now, opts: { ai: 'codex' }, optsAt: now }])
    assert.equal(addAsked(d, { text: 'do a', next: true }, now, 'n'), d)
    // Parked by hand wins over a date the text opens with.
    assert.equal(addAsked(d, { text: 'Not before 2027-01-01, ship', when: { parked: true } }, now, 'n').todo.at(-1)?.notBefore, 0)
  })

  it('Start by hand runs a held item and clears both, so an unfinished chat leaves it stopped', () => {
    const d = doc([item('a', { when: { parked: true }, whenAt: 1, notBefore: now + HOUR }), item('b', { when: { after: 'a' }, whenAt: 1 })])
    const run = claimItems(d, ['a', 'b'], 'c1', new Set(), now, true)
    assert.deepEqual(run.todo.map(t => [t.chat, t.when, t.notBefore]), [['c1', undefined, 0], ['c1', undefined, 0]])
    const gone = clearGone(run, new Set(), now + HOUR)
    assert.deepEqual(why(gone.todo, now + HOUR), { a: 'stopped', b: 'stopped' })
    // A copy from before the start does not bring them back.
    assert.equal(both(d, run).todo.some(t => t.when), false)
  })

  it('sent to a running chat it loses its waits the same way', () => {
    const d = doc([item('a', { when: { after: 'b' }, whenAt: 1, notBefore: now + HOUR, needsOk: true }), item('b'), item('c')])
    const sent = handStart(d, ['a', 'c'], 'c1', now)
    assert.deepEqual(sent.todo.map(t => [t.chat, t.when, t.notBefore, t.needsOk]), [['c1', undefined, 0, false], [undefined, undefined, undefined, undefined], ['c1', undefined, undefined, undefined]])
    assert.deepEqual(why(clearGone(sent, new Set(), now + HOUR / 2).todo, now + HOUR / 2), { a: 'stopped', c: 'stopped' })
    assert.equal(both(d, sent).todo[0].when, undefined)
  })

  it('auto-run never claims a stopped item, whatever its date says', () => {
    const d = doc([item('a', { stopped: true, notBefore: now + HOUR })])
    assert.equal(claimItems(d, ['a'], 'c1', new Set(), now), d)
  })

  it('auto-run leaves an item another computer parked after the plan was made', () => {
    for (const more of [{ when: { parked: true as const } }, { notBefore: now + HOUR }, { when: { after: 'b' } }]) {
      const d = doc([item('a', more), item('b')])
      assert.equal(claimItems(d, ['a'], 'c1', new Set(), now), d)
      assert.equal(claimItems(d, ['a'], 'c1', new Set(), now, true).todo[0].chat, 'c1')
    }
  })

  it('checks the commands', () => {
    const set = { type: 'hub-todo-when', path: '/p', ids: ['a'], when: { parked: true, after: 'b', notBefore: 8.64e15 } }
    assert.equal(commandProblem(set), undefined)
    assert.equal(commandProblem({ ...set, when: null }), undefined)
    for (const when of [undefined, [], 'x', { parked: false }, { after: 'a b' }, { after: '__proto__' }, { notBefore: -1 }, { notBefore: 0 }, { notBefore: 8.64e15 + 1 }, { notBefore: Infinity }, { notBefore: '5' }, { x: 1 }])
      assert.equal(commandProblem({ ...set, when }), 'hub-todo-when: when is missing or the wrong type', JSON.stringify(when))
    for (const ids of [[], ['a b'], 'a', [1], undefined]) assert.match(commandProblem({ ...set, ids }) ?? '', /ids/)
    const add = { type: 'hub-todo-add', path: '/p', text: 'x' }
    assert.equal(commandProblem({ ...add, when: { parked: true }, next: true }), undefined)
    assert.match(commandProblem({ ...add, when: null }) ?? '', /when/)
    assert.match(commandProblem({ ...add, next: false }) ?? '', /next/)
    const pilot = { type: 'hub-todo-pilot', path: '/p' }
    for (const max of [undefined, 1, 4]) assert.equal(commandProblem({ ...pilot, max }), undefined)
    for (const max of [0, 5, 1.5, '2', null]) assert.match(commandProblem({ ...pilot, max }) ?? '', /max/)
  })
})

describe('sync', () => {
  const d = doc([item('a', { at: 1, when: { parked: true }, whenAt: 1, notBefore: 0 })])
  it('reads only what it knows', () => {
    const read = (more: object) => disk({ todo: [{ id: 'a', text: 'x', at: 1, whenAt: 3, ...more }] }).todo[0]
    assert.deepEqual(read({ when: { parked: true, after: 'b', extra: 1 } }), { id: 'a', text: 'x', at: 1, when: { parked: true, after: 'b' }, whenAt: 3 })
    for (const when of [null, 1, 'x', [], [true], {}, { parked: 'yes' }, { after: '../x' }, { after: '__proto__' }, { after: 5 }]) assert.deepEqual(read({ when }), { id: 'a', text: 'x', at: 1, whenAt: 3 }, JSON.stringify(when))
    for (const bad of [-1, 1e300, '3', null]) assert.deepEqual(read({ whenAt: bad, notBefore: bad, optsAt: bad, opts: { ai: 'codex' } }), { id: 'a', text: 'x', at: 1, opts: { ai: 'codex' } }, JSON.stringify(bad))
  })

  it('an older version that drops it, or puts an old one back, does not lose it', () => {
    const older = doc([{ id: 'a', text: 'do a', at: 2 }])
    assert.equal(dropped(d, older), true)
    assert.deepEqual(both(d, older, 3).todo, [{ ...d.todo[0], at: 2 }])
    const newer = setWhen(d, ['a'], { after: 'b' }, 5)
    assert.equal(dropped(newer, d), true)
    assert.equal(dropped(newer, newer), false)
    assert.deepEqual(both(newer, d, 6).todo[0].when, { after: 'b' })
  })

  it('a clear holds, also through an older version and a clock that runs ahead', () => {
    const set = (a: TodoDoc, b: TodoDoc, at: number) => [mergeDocs(a, b, at), mergeDocs(b, a, at)].map(m => m.todo[0].when)
    for (const cleared of [setWhen(d, ['a'], null, 5), setWhen(d, ['a'], { notBefore: 9 }, 5)]) {
      assert.equal(dropped(d, disk(cleared)), false)
      const older = { ...cleared, todo: [{ id: 'a', text: 'do a', at: 5 }] }
      for (const c of [cleared, older]) assert.deepEqual(set(d, c, 6), [undefined, undefined])
    }
    const ahead = doc([item('a', { at: 90, when: { parked: true }, whenAt: 90 })])
    for (const c of [setWhen(ahead, ['a'], null, 5), claimItems(ahead, ['a'], 'c1', new Set(), 5, true)]) assert.deepEqual(set(ahead, c, 100), [undefined, undefined])
  })

  it('the last one set by hand wins with its start time, over a start and an edit elsewhere', () => {
    const set = setWhen(doc([item('a', { at: 1, notBefore: 7 })]), ['a'], { parked: true, notBefore: 50 }, 3)
    const edited = editTodo(doc([item('a', { at: 1, notBefore: 7 })]), 'a', 'New text', 5)
    const m = both(set, edited, 6).todo[0]
    assert.deepEqual([m.text, m.when, m.whenAt, m.notBefore], ['New text', { parked: true }, 3, 50])
    const started = doc([item('a', { at: 5, notBefore: 7, chat: 'c1', host: 'h' })])
    assert.deepEqual([both(set, started, 6).todo[0].chat, both(set, started, 6).todo[0].when], ['c1', { parked: true }])
  })

  it('a pick leaves a claim made elsewhere alone', () => {
    const d = doc([item('a')]), claimed = claimItems(d, ['a'], 'c1', new Set(), 5)
    for (const start of [{ parked: true as const }, { notBefore: 90 }, null]) {
      const m = both(claimed, setWhen(d, ['a'], start, 6), 7).todo[0]
      assert.deepEqual([m.chat, m.at, m.when, m.notBefore], ['c1', 5, start && 'parked' in start ? start : undefined, start && 'notBefore' in start ? 90 : 0])
    }
  })

  it('a start time set or taken off wins over a later edit and an older pick elsewhere', () => {
    for (const was of [{ notBefore: 7 }, { when: { parked: true as const }, whenAt: 1, notBefore: 7 }, {}]) {
      const d = doc([item('a', { at: 1, ...was })]), edited = editTodo(d, 'a', 'New text', 9)
      for (const [start, want] of [[{ notBefore: 50 }, 50], [null, 0]] as const) {
        const set = setWhen(d, ['a'], start, 5), m = both(set, edited).todo[0]
        assert.deepEqual([m.text, m.when, m.notBefore], ['New text', undefined, want])
        assert.equal(dropped(set, edited), true)
        // An older version writes the row back without the stamp, and a third computer still has the pick from before.
        const { whenAt: _w, when: _x, ...row } = set.todo[0], older = { ...set, todo: [{ ...row, at: 8 }] }
        assert.deepEqual(mergeDocs(older, d, now).todo.map(t => [t.when, t.notBefore]), [[undefined, want]])
        assert.equal(both(set, older).todo[0].notBefore, want)
      }
    }
  })

  it('the pick made last wins on two clocks, one ahead', () => {
    const ahead = 300_000, sets = [{ parked: true as const }, { after: 'b', notBefore: 60 }, null, { notBefore: 70 }, null, { parked: true as const, notBefore: 80 }]
    let d = doc([item('a')])
    sets.forEach((start, i) => {
      const next = setWhen(d, ['a'], start, 1000 * i + (i % 2 ? 0 : ahead)), m = both(d, next).todo[0]
      assert.deepEqual([m.when ?? {}, m.notBefore], [(({ notBefore: _n, ...w }: TodoStart) => w)(start ?? {}), start && 'notBefore' in start ? start.notBefore : 0], String(i))
      d = next
    })
    let e = doc([item('a')])
    for (const [i, opts] of [{ ai: 'codex' as const }, { ai: 'claude' as const }, null, null, { effort: 'low' as const }, { effort: 'high' as const }].entries()) {
      const next = editTodo(e, 'a', 'do a', 1000 * i + (i % 2 ? 0 : ahead), opts)
      assert.deepEqual(both(e, next, 1).todo[0].opts, opts ?? undefined, String(i))
      assert.ok((next.removed.a_opts ?? 0) >= (e.removed.a_opts ?? 0))
      e = next
    }
  })

  it('picks taken off stay off after an older version dropped them', () => {
    const set = editTodo(doc([item('a')]), 'a', 'do a', 5, { ai: 'codex' }), older = doc([item('a', { at: 6 })])
    assert.equal(both(set, editTodo(older, 'a', 'do a', 7, null), 7).todo[0].opts, undefined)
  })

  it('a row that kept its stamp wins over one an older version wrote with the clear mark', () => {
    const d = doc([item('a', { at: 1, whenAt: 1, notBefore: 7 })]), off = setWhen(d, ['a'], null, 5)
    const older = { ...off, todo: [item('a', { at: 9, notBefore: 7 })] }
    assert.equal(dropped(off, older), true)
    assert.equal(both(off, older, 9).todo[0].notBefore, 0)
    // The same through a third computer that merged the older one first.
    assert.equal(both(off, both(older, d, 9), 9).todo[0].notBefore, 0)
  })

  it('an edit, a move and a start by itself keep it, a finished row does not', () => {
    const kept = [editTodo(d, 'a', 'Other', 4), moveTodo(d, ['a'], 4), claimItems(doc([item('a', { at: 1, when: { after: 'gone' }, whenAt: 1 })]), ['a'], 'c', new Set(), 4)]
    assert.deepEqual(kept.map(k => [!!k.todo[0].when, k.todo[0].whenAt]), [[true, 1], [true, 1], [true, 1]])
    const done = finishItem(d, 'a', undefined, 5)
    for (const t of [done, both(d, done, 6), disk({ ...done, ticked: [{ ...d.todo[0], at: 5 }] })]) assert.deepEqual(['when' in t.ticked![0], 'whenAt' in t.ticked![0]], [false, false])
    assert.equal(restoreTicked(done, 'a', 7, 'b').todo[0].when, undefined)
  })
})

describe('what the page is told', () => {
  const hold = (todo: TodoItem[], more: Partial<Parameters<typeof holdReason>[0]> = {}) => holdReason({ ...base, todo, ...more })?.text
  it('names the start time, with the day when it is not today', () => {
    const at = (h: number, day = 20) => new Date(2026, 10, day, h, 0).getTime()
    assert.equal(hold([item('a', { notBefore: at(18) }), item('b', { notBefore: at(15) })]), 'Next to-do starts at 3:00 PM')
    assert.equal(hold([item('a', { when: { parked: true }, notBefore: at(9, 21) })]), 'Next to-do starts at 9:00 AM on Sat, Nov 21')
    // A prerequisite with a later time holds it until then.
    assert.equal(hold([item('a', { notBefore: at(13) }), item('p', { before: 'a', notBefore: at(16) })]), 'Next to-do starts at 4:00 PM')
    assert.equal(hold([item('a', { notBefore: at(15) }), item('b')]), undefined)
    assert.equal(hold([item('a', { notBefore: at(15) })], { pilot: { paused: true, at: 1 } }), 'Next to-do waits: autopilot is paused')
    for (const more of [{ needsOk: true }, { when: { parked: true as const } }]) assert.equal(hold([item('a', more)]), undefined)
    // Its prerequisite failed to start here, so no time is known.
    assert.equal(hold([item('a'), item('p', { before: 'a' })], { tried: new Set(['p']) }), undefined)
  })

  it('names the item it comes after', () => {
    const b = item('b', { when: { after: 'a' } })
    const a = item('a', { text: 'Write the long release notes', short: 'Release notes', chat: 'c1' })
    assert.equal(hold([b, a], { live: new Set(['c1']) }), 'Next to-do starts when Release notes is done')
    assert.equal(hold([b, item('a', { stopped: true })]), 'Next to-do starts when do a is done')
    // A running one may end first; a stopped one waits for the user, so the clock comes first.
    const timed = item('t', { notBefore: new Date(2026, 10, 20, 15, 0).getTime() })
    assert.equal(hold([timed, b, a], { live: new Set(['c1']) }), 'Next to-do starts when Release notes is done')
    assert.equal(hold([b, item('a', { stopped: true }), timed]), 'Next to-do starts at 3:00 PM')
  })

  it('names the item that really holds a chain, and the OK it needs', () => {
    const a = item('a', { when: { after: 'b' } }), b = item('b', { when: { after: 'c' } })
    assert.equal(hold([a, b, item('c', { needsOk: true })]), 'Next to-do waits: do c needs your OK')
    assert.equal(hold([a, b, item('c', { when: { parked: true } })]), 'Next to-do starts when do c is done')
    assert.equal(hold([a, item('b'), item('p', { before: 'b', needsOk: true })]), 'Next to-do waits: do p needs your OK')
    assert.equal(hold([a, b, item('c', { chat: 'c1' })], { live: new Set(['c1']) }), 'Next to-do starts when do c is done')
  })

  it('says both when a start time and something else hold it', () => {
    const at = (h: number) => new Date(2026, 10, 20, h, 0).getTime(), a = item('a', { notBefore: at(15), when: { after: 'b' } }), live = new Set(['c1'])
    assert.equal(hold([a, item('b', { when: { parked: true } })]), 'Next to-do starts when do b is done, not before 3:00 PM')
    assert.equal(hold([a, item('b', { when: { parked: true } })], { now: at(15) }), 'Next to-do starts when do b is done')
    const w = item('w', { notBefore: at(13) }), x = item('x', { chat: 'c1' })
    assert.equal(hold([w, x], { live }), 'Next to-do starts when do x is done, not before 1:00 PM')
    assert.equal(hold([w, x], { live, pilot: { max: 2, at: 1 } }), 'Next to-do starts at 1:00 PM')
    assert.equal(hold([w, x, item('y', { when: { after: 'x' } })], { live, pilot: { max: 2, at: 1 } }), 'Next to-do starts at 1:00 PM')
    // The later of the start time and the limit.
    assert.equal(hold([w], { limited: true, resetAt: at(17) }), 'Next to-do waits for the usage limit to reset at 5:00 PM')
    assert.equal(hold([a, item('b', { chat: 'c1' })], { live, limited: true, resetAt: at(14) }), 'Next to-do starts when do b is done, not before 3:00 PM')
    assert.equal(hold([w], { limited: true, resetAt: at(12) + 1 }), 'Next to-do starts at 1:00 PM')
  })

  it('says nothing about an item already in a running chat, or stopped', () => {
    assert.equal(hold([item('a', { notBefore: now + HOUR, chat: 'c1' })], { live: new Set(['c1']) }), undefined)
    assert.equal(hold([item('a', { notBefore: now + HOUR, chat: 'c1', at: now })]), undefined)
    for (const more of [{ notBefore: now + HOUR }, { when: { after: 'b' } }]) {
      const todo = [item('a', { stopped: true, ...more }), item('b', { chat: 'c1' })]
      assert.equal(hold(todo, { live: new Set(['c1']) }), undefined)
      assert.deepEqual(upcoming(todo, 0, new Set(['c1']), now).held, [{ id: 'a', why: 'stopped' }])
    }
  })

  it('with more running than max waits for all of them', () => {
    const todo = [item('r', { chat: 'c1' }), item('s', { chat: 'c2' }), item('a')], live = new Set(['c1', 'c2'])
    assert.equal(hold(todo, { live, pilot: { max: 1, at: 1 } }), 'Next to-do starts when the running chats finish')
    assert.equal(hold([...todo.slice(0, 2), item('b', { when: { after: 'r' } })], { live }), 'Next to-do starts when the running chats finish')
  })

  it('for 1000 random lists what it says comes true', () => {
    let seed = 11
    const rnd = (n: number) => Math.floor((seed = (seed * 48271) % 2147483647) / 2147483647 * n), some = <T,>(n: number, v: T) => (rnd(n) ? undefined : v)
    const seen: Record<string, number> = {}
    for (let i = 0; i < 1000; i++) {
      const size = 1 + rnd(5), id = () => `i${rnd(size)}`
      const todo = disk({ todo: Array.from({ length: size }, (_, k) => ({ id: `i${k}`, text: `do ${k}`, at: 0, before: some(5, id()), chat: some(4, `c${rnd(2)}`), needsOk: some(8, true), stopped: some(8, true),
        notBefore: some(3, now + (rnd(5) - 1) * HOUR), when: some(2, { parked: some(4, true), after: some(2, id()) }) })) }).todo
      const max = some(2, 1 + rnd(4)), s = { live: new Set(['c0', 'c1']), pilot: { at: 1, ...(max ? { max } : {}) } }, text = hold(todo, s), msg = JSON.stringify([todo, max, text])
      if (start(todo, s)) { assert.equal(text, undefined, msg); continue }
      if (!text) { assert.deepEqual(upcoming(todo, 0, s.live, now, max).runs, [], msg); continue }
      const times = [...new Set(todo.flatMap(t => (t.notBefore && t.notBefore > now ? [t.notBefore] : [])))].sort((a, b) => a - b), first = times.find(at => start(todo, { ...s, now: at }))
      const [, names, floor] = /^Next to-do starts when (.*?)(?:, not before (.*))?$/.exec(text) ?? [], kind = names ? (floor ? 'both' : 'done') : text.includes('OK') ? 'ok' : 'time'
      seen[kind] = (seen[kind] ?? 0) + 1
      if (kind !== 'ok') assert.equal(kind === 'time', first !== undefined, msg)
      if (kind === 'time') assert.equal(text, hold([item('q', { notBefore: first })]), msg)
      if (!names) continue
      const gone = /^the running chats? finish/.test(names) ? todo.filter(t => !t.chat) : todo.filter(t => !names.includes(t.text))
      const at = floor ? times.find(n => hold([item('q', { notBefore: n })]) === `Next to-do starts at ${floor}`)! : now
      assert.ok(start(gone, { ...s, now: at }), msg)
      if (floor) assert.equal(start(gone, { ...s, now: at - 1 }), undefined, msg)
    }
    for (const k of ['time', 'done', 'both', 'ok']) assert.ok(seen[k] > 5, JSON.stringify(seen))
  })

  it('with max over 1 says running only when no more can start', () => {
    const todo = [item('r', { chat: 'c1' }), item('a'), item('b')], live = new Set(['c1', 'c2'])
    assert.equal(hold(todo, { live }), 'Next to-do starts when do r finishes')
    assert.equal(hold(todo, { live, pilot: { max: 2, at: 1 } }), undefined)
    assert.equal(hold([...todo, item('s', { chat: 'c2' })], { live, pilot: { max: 2, at: 1 } }), 'Next to-do starts when do r finishes')
    assert.equal(hold([item('n', { chat: 'c9', at: now }), ...todo], { live, pilot: { max: 2, at: 1 } }), 'Next to-do starts when do r finishes')
  })

  it('a run of its own does not make the item it was needed for look stopped', () => {
    assert.deepEqual(upcoming([item('p', { before: 'a' }), item('a')], 0, new Set(), now), { runs: [{ n: 1, ids: ['p'] }, { n: 2, ids: ['a'] }], held: [] })
  })

  it('a free slot skips an item whose prerequisite runs, a full project does not', () => {
    const todo = [item('r', { chat: 'c1', before: 'a' }), item('a'), item('b')], live = new Set(['c1'])
    assert.deepEqual(upcoming(todo, 0, live, now, 2).runs.map(r => r.ids), [['b'], ['a']])
    assert.deepEqual(upcoming(todo, 0, live, now).runs.map(r => r.ids), [['a'], ['b']])
    // Ship has yet to merge the worktree a names.
    assert.deepEqual(upcoming([item('a', { text: 'After fix-1a2b merges, ship' }), item('b')], 0, live, now, 1, ['fix-1a2b']).runs.map(r => r.ids), [['b'], ['a']])
  })

  it('for 300 random lists the first run shown is the one auto-run starts', () => {
    let seed = 7, started = 0
    const rnd = (n: number) => Math.floor((seed = (seed * 48271) % 2147483647) / 2147483647 * n)
    const some = <T,>(n: number, v: T) => (rnd(n) ? undefined : v)
    for (let i = 0; i < 300; i++) {
      const size = 1 + rnd(8), id = () => `i${rnd(size)}`
      const todo: TodoItem[] = Array.from({ length: size }, (_, k) => disk({ todo: [{
        id: `i${k}`, text: rnd(8) ? `do ${k}` : 'After fix-1a2b merges, ship', at: 0, before: some(4, id()), chat: some(5, `c${rnd(3)}`), needsOk: some(9, true), stopped: some(9, true),
        notBefore: some(3, now + (rnd(5) - 3) * HOUR), when: some(2, { parked: some(3, true), after: some(2, id()) }),
      }] }).todo[0])
      const live = new Set(['c0']), trees = rnd(2) ? ['fix-1a2b'] : [], max = some(2, 1 + rnd(4)), pilot = { ...(max ? { max } : {}), at: 1 }
      const pick = start(todo, { live, trees, pilot }), plan = upcoming(todo, 0, live, now, max, trees)
      if (pick) { started++; assert.deepEqual(plan.runs[0]?.ids, pick, JSON.stringify(todo)) }
      const shown = [...plan.runs.flatMap(r => r.ids), ...plan.held.map(h => h.id)].sort()
      assert.deepEqual(shown, todo.filter(t => t.chat !== 'c0').map(t => t.id).sort(), JSON.stringify(todo))
    }
    assert.ok(started > 60, String(started))
  })
})

describe('two to-do chats never share a checkout', () => {
  const load = () => {
    const calls: unknown[][] = []
    const Module = require('module') as { _load: (...args: any[]) => any }
    const original = Module._load
    const noop: any = new Proxy(function () {}, { get: (_t, k) => k === Symbol.toPrimitive ? () => '' : noop, apply: () => noop })
    Module._load = function (name, ...args) {
      if (name === 'vscode') return noop
      if (name === './actions') return { codexClaims: () => [], newChat: async (...a: unknown[]) => { calls.push(a) } }
      if (name === './todo') return { ...require('../src/hub/todo'), claimTodo: async () => true }
      return original.call(this, name, ...args)
    }
    try {
      const mod = require('../src/hub/hub-panel-codex') as typeof import('../src/hub/hub-panel-codex')
      return { calls, panel: mod.codexPanel({
        state: () => ({} as never), store: () => undefined, workspace: () => undefined, pendingWaits: new Map(), refuse: p => p,
        sendToChat: () => true, startWaits() {}, refreshStages() {}, controlsKey: 'c', handedKey: 'h',
      }) }
    } finally {
      Module._load = original
      delete require.cache[require.resolve('../src/hub/hub-panel-codex')]
    }
  }

  it('one more gets its own worktree, by itself or by hand, unless its picks say no', async () => {
    const was = hub.get()
    const other = item('o', { chat: 'c1' }), a = item('a', { text: 'do it' }), claimed = { at: Date.now(), host: hostId() }
    const row = { sessionId: 'c1', cwd: '/p', live: true } as (typeof was)['chats'][number]
    const got = async (todo: TodoItem[], chats: typeof was.chats, manual: boolean, more: Partial<TodoItem> = {}, codeWorktrees = true) => {
      const { calls, panel } = load(), picked = { ...a, ...more }
      hub.set({ chats, todos: { '/p': { todo: todo.map(t => (t.id === 'a' ? picked : t)) } }, controls: { ...was.controls, switchboard: { ...was.controls.switchboard, codeWorktrees } } })
      await panel.runInNewChat('/p', [picked], manual)
      return calls[0][11]
    }
    try {
      for (const manual of [false, true]) {
        assert.equal(await got([other, a], [row], manual), true)
        assert.equal(await got([other, a], [row], manual, {}, false), true)
        assert.equal(await got([{ ...other, ...claimed }, a], [], manual), true)
        assert.equal(await got([other, a], [], manual), false)
        assert.equal(await got([a], [row], manual), false)
        assert.equal(await got([other, a], [row], manual, { opts: { worktree: false } }), false)
      }
    } finally { hub.set({ chats: was.chats, todos: was.todos, controls: was.controls }) }
  })
})
