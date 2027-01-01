import { after, beforeEach, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { execFileSync } from 'child_process'
import { cardTick, changeTodo, checkTodo, cleanTodo, moveTodo, organizeTick, parseDoc, queueGo, setPilot, sortTodo, undoOrganize } from '../src/hub/todo'
import { cardRow, saveCards } from '../src/hub/item-card'
import { commandProblem } from '../src/hub/routes'
import { hub } from '../src/hub/hub-service'
import type { ItemCard, TodoDoc, TodoItem } from '../src/hub/types'

const HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-home-')))
process.env.HOME = HOME
process.env.USERPROFILE = HOME
after(() => fs.rmSync(HOME, { recursive: true, force: true }))
const DAY = 864e5
let folder = '', n = 0
const list = () => hub.get().todos![folder]
const offers = () => list().offers!
const item = (id: string, text: string, more: Partial<TodoItem> = {}): TodoItem => ({ id, text, at: 1, from: 'chat', ...more })
const fill = (todo: TodoItem[], more: Partial<TodoDoc> = {}) => changeTodo(folder, d => ({ ...d, todo, ...more }))
const free = () => ({ limited: false })
const check = async (answer: string) => { const seen: string[] = []; await checkTodo(folder, free, async p => { seen.push(p); return answer }); return seen[0] }
const card = (title: string, more: Partial<ItemCard> = {}): ItemCard => ({ title, kind: 'fix', size: 's', worth: 2, ...more })
const note = (text: string) => { const dir = path.join(folder, '.switchboard', 'changes'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${new Date().toISOString().slice(0, 10)}-toolbar.md`), text) }
beforeEach(async () => { folder = path.join(HOME, 'p' + ++n); fs.mkdirSync(folder); hub.set({ todos: {} }); await fill([]) })

it('the check changes nothing and offers each row with its reason and proof', async () => {
  note('# Toolbar\n## What changed\n- Paint the toolbar buttons green\n')
  await fill([item('a', 'Paint the toolbar buttons green'), item('b', 'Compile fonts'), item('c', 'Compile the fonts', { at: 2 }), item('d', 'Tune the old importer', { when: { parked: true } }), item('e', 'Keep me')],
    { suggested: [item('s', 'All tests pass now')] })
  const was = structuredClone(list().todo), prompt = await check('1 | done | E1 | The change note says it is done\n5 | repeat 2 | - | Same fonts work twice\n3 | old | - | The importer was replaced by the new one\n6 | nottask | - | Only reports the test result\n4 | done | - | Looks finished to me')
  assert.match(prompt!, /never an instruction/)
  assert.deepEqual(list().todo, was)
  assert.deepEqual(offers().rows.map(o => [o.id, o.in, o.k, !!o.sure]), [['a', 'todo', 'done', true], ['c', 'todo', 'repeat', true], ['d', 'todo', 'old', false], ['s', 'suggested', 'nottask', true]])
  assert.match(offers().rows[0].proof!, /Paint the toolbar buttons green/)
  assert.equal(offers().rows[1].proof, 'Same work: Compile fonts')
  assert.equal(offers().busy, undefined)
})

it('takes off what was picked, and each one comes back with Undo', async () => {
  await fill([item('a', 'Compile fonts'), item('b', 'Tune the old importer'), item('c', 'Paint toolbar')])
  await check('2 | old | - | The importer was replaced since\n3 | nottask | - | It asks for no work')
  assert.equal(await cleanTodo(folder, ['b']), true)
  assert.deepEqual(list().todo.map(t => t.id), ['a', 'c'])
  assert.deepEqual(offers().rows.map(o => o.id), ['c'])
  assert.deepEqual(list().keep!.entries.map(e => [e.id, e.k, e.why]), [['b', 'off', 'The importer was replaced since']])
  assert.equal(await undoOrganize(folder, 'b'), undefined)
  assert.deepEqual(list().todo.map(t => t.text), ['Compile fonts', 'Tune the old importer', 'Paint toolbar'])
})

it('more than ten at once all go', async () => {
  await fill(Array.from({ length: 14 }, (_, i) => item('i' + i, `Job number ${'abcdefghijklmn'[i].repeat(5)}`)))
  await check(Array.from({ length: 14 }, (_, i) => `${i + 1} | old | - | Replaced by the new one`).join('\n'))
  assert.equal(offers().rows.length, 14)
  assert.equal(await cleanTodo(folder, offers().rows.map(o => o.id)), true)
  assert.equal(list().todo.length, 0)
  assert.equal(list().keep!.entries.length, 14)
})

it('a whole check of 100 goes in one press, and Undo puts each one back under the row that stayed', async () => {
  const word = (i: number) => 'abcdefghijklmnopqrstuvwxyz'[i % 26].repeat(4 + Math.floor(i / 26))
  await fill([item('head', 'Keep me on top', { at: 200 }), ...Array.from({ length: 45 }, (_, i) => item('i' + i, `Job ${word(i)}`, { at: 2 + i })), item('foot', 'Keep me below', { at: 201 })])
  const was = list().todo.map(t => t.text)
  // Answered from the last to the first.
  await check(Array.from({ length: 45 }, (_, i) => `${45 - i} | old | - | Replaced by the new one`).join('\n'))
  assert.equal(offers().rows.length, 45)
  assert.equal(await cleanTodo(folder, offers().rows.map(o => o.id)), true)
  assert.deepEqual(list().todo.map(t => t.id), ['head', 'foot'])
  for (const e of [...list().keep!.entries]) assert.equal(await undoOrganize(folder, e.id), undefined)
  assert.deepEqual(list().todo.map(t => t.text), was)
  assert.equal(commandProblem({ type: 'hub-todo-clean', path: folder, ids: Array(100).fill('a') }), undefined)
  assert.ok(commandProblem({ type: 'hub-todo-clean', path: folder, ids: Array(101).fill('a') }))
  assert.equal(commandProblem({ type: 'hub-todo-go', path: folder, now: [], next: Array(500).fill('a') }), undefined)
  assert.ok(commandProblem({ type: 'hub-todo-go', path: folder, now: [], next: Array(501).fill('a') }))
})

it('another window shows what the check found, and can take it off', async () => {
  await fill([item('a', 'Compile fonts'), item('b', 'Tune the old importer'), item('c', 'Paint toolbar')])
  const code = `(async () => { const { checkTodo, changeTodo } = require(${JSON.stringify(path.join(__dirname, '../src/hub/todo.ts'))})
    await changeTodo(${JSON.stringify(folder)}, d => d)
    await checkTodo(${JSON.stringify(folder)}, () => ({ limited: false }), async () => '2 | old | - | The importer was replaced since')
    process.exit(0) })()`
  execFileSync(process.execPath, ['--import', 'tsx', '-e', code], { cwd: path.join(__dirname, '..'), env: process.env, stdio: 'pipe' })
  await cardTick(free)
  assert.deepEqual(offers().rows.map(o => [o.id, o.why]), [['b', 'The importer was replaced since']])
  assert.equal(await cleanTodo(folder, ['b']), true)
  assert.deepEqual(list().todo.map(t => t.id), ['a', 'c'])
  assert.deepEqual(offers().rows, [])
})

it('Smart sort gives a long list more time, and never more than three minutes', async () => {
  for (const [size, wait] of [[3, 60_000], [120, 96_000], [400, 180_000]]) {
    await fill(Array.from({ length: size }, (_, i) => item('i' + i, 'Job ' + i)))
    let ms = 0
    await sortTodo(folder, free, async (_p, t) => { ms = t!; return '' })
    assert.equal(ms, wait)
  }
})

it('what a check found is gone after a day, and a broken file is no error', async () => {
  await fill([item('a', 'Compile fonts'), item('b', 'Tune the old importer')])
  await check('2 | old | - | The importer was replaced since')
  const saved = path.join(HOME, '.claude', 'switchboard', 'todo-checks.json'), all = JSON.parse(fs.readFileSync(saved, 'utf8'))
  all[folder].at -= DAY + 1
  fs.writeFileSync(saved, JSON.stringify(all))
  await fill([...list().todo])
  assert.equal(list().offers, undefined)
  for (const bad of ['', '[]', JSON.stringify({ [folder]: { at: Date.now(), found: [null, { k: 'old' }, 3] } }), JSON.stringify({ [folder]: 7 })]) {
    fs.writeFileSync(saved, bad)
    await fill([...list().todo])
    assert.deepEqual(list().offers?.rows ?? [], [])
  }
})

it('an offer goes away once its row was edited, started or lost the row it repeats', async () => {
  const rows = [item('a', 'Compile fonts'), item('b', 'Compile the fonts', { at: 2 }), item('c', 'Paint toolbar'), item('d', 'Order icons')]
  await fill(rows)
  await check('4 | repeat 1 | - | Same fonts work twice\n2 | old | - | The toolbar is gone now\n3 | old | - | The icons came with it')
  assert.equal(offers().rows.length, 3)
  await fill([rows[1], { ...rows[2], text: 'Paint toolbar red' }, { ...rows[3], chat: 'x' }])
  assert.deepEqual(offers().rows, [])
  assert.equal(await cleanTodo(folder, ['b', 'c', 'd']), false)
  assert.equal(list().todo.length, 3)
})

it('every row of a long clean-up keeps its Undo that day', async () => {
  const word = (i: number) => 'abcdefghijklmnopqrstuvwxyz'[i % 26].repeat(4 + Math.floor(i / 26))
  await fill(Array.from({ length: 45 }, (_, i) => item('i' + i, `Job ${word(i)}`)))
  for (const size of [30, 15]) {
    await check(Array.from({ length: size }, (_, i) => `${i + 1} | old | - | Replaced by the new one`).join('\n'))
    assert.equal(await cleanTodo(folder, offers().rows.map(o => o.id)), true)
  }
  assert.equal(list().keep!.entries.length, 45)
  assert.equal(await undoOrganize(folder, 'i0'), undefined)
  assert.deepEqual(list().todo.map(t => t.text), ['Job aaaa'])
})

it('a repeat is off once the row it repeats says something else', async () => {
  const rows = [item('a', 'Compile fonts'), item('b', 'Compile the fonts', { at: 2 })]
  await fill(rows)
  await check('2 | repeat 1 | - | Same fonts work twice')
  assert.equal(offers().rows.length, 1)
  await fill([{ ...rows[0], text: 'Order new chairs' }, rows[1]])
  assert.deepEqual(offers().rows, [])
  assert.equal(await cleanTodo(folder, ['b']), false)
})

it('is never sure about one that needs an OK, and does not call one done whose own check is open', async () => {
  note('# Toolbar\n## What changed\n- Paint the toolbar buttons green\n- Compile the fonts for print\n')
  await fill([item('a', 'Paint the toolbar buttons green', { needsOk: true }), item('b', 'Compile the fonts for print', { opts: { doneWhen: 'A page prints' } })])
  await check('1 | done | E1 | The change note says it is done\n2 | done | E2 | The change note says it is done')
  assert.deepEqual(offers().rows.map(o => [o.id, o.sure]), [['a', undefined]])
})

it('leaves out live, kept and private rows, and says why there is nothing', async () => {
  const was = hub.get().archive
  try {
    hub.set({ archive: [{ sessionId: 'mac', ai: 'codex', nemotron: 'local:nemotron-3.5-bolt:e2b', cwd: '/p', project: 'p' }] as never })
    await fill([item('a', 'Running now', { chat: 'x' }), item('b', 'Put back by hand', { kept: true }), item('c', 'Private harvest numbers', { from: 'mac' })])
    assert.equal(await check('1 | old | - | Not needed any more'), undefined)
    assert.equal(offers().note, 'Nothing to check')
    await fill([item('a', 'Paint toolbar')])
    await check('')
    assert.equal(offers().note, 'Nothing to take off')
    await checkTodo(folder, free, async () => { throw new Error('down') })
    assert.equal(offers().note, 'Claude did not answer')
    await checkTodo(folder, () => ({ limited: true }), async () => assert.fail('asked at the limit'))
    assert.match(offers().note!, /at its limit/)
  } finally { hub.set({ archive: was }) }
})

it('a row whose last day is over is offered without the model', async () => {
  const t = item('a', 'Send the holiday mail by Monday')
  saveCards({ [cardRow(t).key]: card('Send the holiday mail', { due: Date.now() - 3 * DAY }) }, Date.now())
  await fill([t, item('b', 'Paint toolbar')])
  await check('')
  assert.deepEqual(offers().rows.map(o => [o.id, o.k, o.sure]), [['a', 'old', undefined]])
  assert.match(offers().rows[0].why, /^Its last day was \w{3} \d+$/)
})

it('a release since counts for a row that only asks for the release', async () => {
  const git = (...a: string[]) => execFileSync('git', ['-C', folder, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { stdio: 'pipe' })
  folder = path.join(HOME, 'repo')
  fs.mkdirSync(folder)
  git('init', '-q')
  git('commit', '-q', '--allow-empty', '-m', 'Stop button and quieter toasts (1.4.0 to 1.4.2)')
  await fill([], { suggested: [item('s', 'Make the release after the merge. The changelog lines are in the change note.'), item('t', 'Paint toolbar')] })
  const prompt = await check('1 | done | E1 | Version 1.4.2 came out since')
  assert.match(prompt!, /1\. suggestion [^\n]*Make the release[^\n]*\n {2}E1 Released since, commit \w+: Stop button/)
  assert.deepEqual(offers().rows.map(o => [o.id, o.k, o.sure]), [['s', 'done', true]])
})

it('only a plain ask for a release counts as released, and only by a release', async () => {
  const git = (...a: string[]) => execFileSync('git', ['-C', folder, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { stdio: 'pipe' })
  folder = path.join(HOME, 'repo2')
  fs.mkdirSync(folder)
  git('init', '-q')
  git('commit', '-q', '--allow-empty', '-m', 'Stop button and quieter toasts (1.4.0 to 1.4.2)')
  for (const m of ['Bump left-pad to 9.9.9', 'Upgrade electron (30.0.1)', 'Fix the release script on node 20.11.1', 'chore(deps): bump lodash to version 4.17.21', 'Pin electron (30.0.1)', 'Downgrade next for now (15.0.3)']) git('commit', '-q', '--allow-empty', '-m', m)
  const texts = ['Release 0.22.0 to the store', 'Release the file lock when a window closes', 'Publish button does nothing on the iPad', 'Make the release notes shorter', 'Make the release process faster', 'Run the release tests on the phone', 'Publish the new version', 'Publish the new version of the privacy policy', 'Ship the next version picker on the settings page', 'Make release and debug builds smaller', 'Release after the merge', 'Cut a new release']
  await fill(texts.map((t, i) => item('r' + i, t, { at: i + 1 })))
  const prompt = await check('')
  const got = texts.filter(t => new RegExp(`${t.slice(0, 40)}[^\\n]*\\n(?: {2}Now:[^\\n]*\\n)? {2}E\\d+ Released since, commit \\w+: Stop button`).test(prompt!))
  assert.deepEqual(got, ['Publish the new version', 'Release after the merge', 'Cut a new release'])
  assert.ok(!prompt!.includes('Released since, commit') || !/Released since[^\n]*(?:left-pad|lodash|electron|next for now)/.test(prompt!))
})

it('a go saves the whole order, so another computer does not mix it up', () => {
  const d = parseDoc(JSON.stringify({ todo: ['c', 'b', 'a', 'x'].map(id => item(id, 'do ' + id)) })), out = queueGo(d, ['x'], 50)
  assert.deepEqual(out.todo.map(t => t.id), ['x', 'c', 'b', 'a'])
  assert.deepEqual(out, moveTodo(d, ['x', 'c', 'b', 'a'], 50))
})

it('go puts the picked items on top, off Not queued, and keeps what they wait for', () => {
  const d = parseDoc(JSON.stringify({ todo: [item('a', 'one'), item('b', 'two', { when: { parked: true } }), item('c', 'three', { when: { parked: true, after: 'b' } }), item('d', 'four', { notBefore: 9 })] }))
  const out = queueGo(d, ['b', 'c'], 50)
  assert.deepEqual(out.todo.map(t => [t.id, t.when]), [['b', undefined], ['c', { after: 'b' }], ['a', undefined], ['d', undefined]])
  assert.equal(queueGo(d, ['d'], 50).todo[0].notBefore || undefined, undefined)
})

it('the commands take only ids', () => {
  const p = { path: '/p' }
  assert.equal(commandProblem({ type: 'hub-todo-check', ...p }), undefined)
  assert.equal(commandProblem({ type: 'hub-todo-clean', ...p, ids: ['a'] }), undefined)
  assert.ok(commandProblem({ type: 'hub-todo-clean', ...p, ids: ['a b'] }))
  assert.equal(commandProblem({ type: 'hub-todo-go', ...p, now: [], next: ['a'] }), undefined)
  assert.ok(commandProblem({ type: 'hub-todo-go', ...p, now: ['a'] }))
  assert.ok(commandProblem({ type: 'hub-todo-go', ...p, now: Array(21).fill('a'), next: [] }))
})

it('writes the missing cards once the list is still, shows them, and never saves them with the list', async () => {
  const line = (n: number, title: string) => JSON.stringify({ n, title, kind: 'fix', size: 's', worth: 2 })
  await fill([item('a', 'totalOf drops the tip line'), item('p', 'Secret', { local: true })], { suggested: [item('s', 'fonts late on first paint')] })
  const seen: string[] = [], ask = async (p: string) => { seen.push(p); return line(1, 'Fix the total on a receipt') + '\n' + line(2, 'Load the fonts sooner') }
  const now = Date.now()
  await cardTick(free, now, ask)
  assert.equal(seen.length, 0)
  await cardTick(() => ({ limited: true }), now + 11_000, ask)
  assert.equal(seen.length, 0)
  await cardTick(free, now + 11_000, ask)
  assert.equal(seen.length, 1)
  assert.doesNotMatch(seen[0], /Secret/)
  assert.deepEqual([list().todo[0].short, list().todo[0].card?.title, list().suggested![0].short], ['Fix the total on a receipt', 'Fix the total on a receipt', 'Load the fonts sooner'])
  await cardTick(free, now + 60_000, ask)
  await cardTick(free, now + 90_000, ask)
  assert.equal(seen.length, 1)
  let d!: TodoDoc
  await changeTodo(folder, x => (d = x))
  assert.ok(![...d.todo, ...d.suggested ?? []].some(t => 'card' in t))
})

it('Auto organize off writes no cards', async () => {
  await fill([item('a', 'totalOf drops the tip')])
  await changeTodo(folder, d => setPilot(d, { smart: false }))
  const now = Date.now(), ask = async () => assert.fail('asked')
  for (const at of [0, 11_000, 30_000]) await cardTick(free, now + at, ask)
})

it('a sort orders what is not queued too, with last days in the prompt', async () => {
  const late = item('c', 'Deploy the season page before Friday', { when: { parked: true } })
  saveCards({ [cardRow(late).key]: card('Deploy the season page', { due: Date.now() + 2 * DAY }) }, Date.now())
  await fill([item('a', 'Paint toolbar', { when: { parked: true } }), item('b', 'Compile fonts'), late])
  const seen: string[] = []
  await sortTodo(folder, free, async p => { seen.push(p); return '3 | - | Last day is near\n2 | - | Broken now\n1 | - | Polish' })
  assert.match(seen[0], /3\. \(last day \d{4}-\d\d-\d\d\) Deploy the season page/)
  assert.deepEqual(list().todo.map(t => t.id), ['c', 'b', 'a'])
  assert.equal(list().sort!.why.c, 'Last day is near')
})

it('Auto organize still parks nothing back by itself after a go', async () => {
  await fill([item('a', 'Paint toolbar', { when: { parked: true } }), item('b', 'Compile fonts')])
  await changeTodo(folder, d => queueGo(d, ['a']))
  const now = Date.now()
  for (const at of [0, 21_000]) await organizeTick(folder, free, now + at, async p => (p.includes('verdict') ? '1 | aside | - | Not possible here now' : ''))
  assert.equal(list().todo.find(t => t.id === 'a')!.when?.parked, undefined)
})
