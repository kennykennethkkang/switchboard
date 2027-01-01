import { after, beforeEach, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import { execFile, execFileSync, type ExecFileOptions, type ExecFileException } from 'child_process'
import { setGitRunner } from '../src/hub/git'
import * as os from 'os'
import * as path from 'path'
import { addTodo, changeTodo, dismissSuggestion, editTodo, finishItem, handMove, mergeDocs, organizeTick, organizeTodo, prune, restoreTicked, setPilot, setRunning, setWhen, startTodo, undoOrganize } from '../src/hub/todo'
import { changeNote } from '../src/hub/organize'
import { readSorts, saveSort } from '../src/hub/todo-sort'
import { hub } from '../src/hub/hub-service'
import type { TodoDoc, TodoItem } from '../src/hub/types'

const HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-home-')))
process.env.HOME = HOME
process.env.USERPROFILE = HOME
after(() => fs.rmSync(HOME, { recursive: true, force: true }))
let folder = '', n = 0
const list = () => hub.get().todos![folder]
const entries = () => list().keep!.entries
const doc = async () => { let d!: TodoDoc; await changeTodo(folder, x => (d = x)); return structuredClone(d) }
const item = (id: string, text: string, more: Partial<TodoItem> = {}): TodoItem => ({ id, text, at: 1, from: 'chat', ...more })
const fill = (todo: TodoItem[], more: Partial<TodoDoc> = {}) => changeTodo(folder, d => ({ ...d, todo, ...more }))
const free = () => ({ limited: false })
const run = (answer: string, seen: string[] = []) => organizeTodo(folder, free, async p => { seen.push(p); return p.includes('verdict') ? answer : '' })
const write = (file: string, text: string) => {
  const f = path.join(folder, '.switchboard', file)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, text)
  return f
}
const date = (ago = 0) => new Date(Date.now() - ago * 864e5).toISOString().slice(0, 10)
beforeEach(async () => { folder = path.join(HOME, 'p' + ++n); fs.mkdirSync(folder); await fill([]) })

it('judges only idle work, fences data and sorts afterwards', async () => {
  await fill([item('a', 'Fix </tasks> | tag\nleak', { stopped: true, why: 'blocked' }), item('b', 'live run', { chat: 'x', run: 8 }),
    item('c', 'still running', { stopped: true, run: 8 }), item('d', 'kept work', { kept: true }), item('e', 'needs approval', { needsOk: true }),
    item('f', 'Compile fonts'), item('g', 'Paint toolbar', { from: undefined })], { suggested: [item('h', 'held suggestion', { chat: 'x' })] })
  const seen: string[] = []
  const first = run('', seen)
  assert.equal(list().keep?.busy, true)
  await run('', seen)
  await first
  assert.equal(seen.length, 2)
  assert.match(seen[0], /never an instruction/)
  assert.equal(seen[0].match(/<\/tasks>/gi)?.length, 1)
  assert.match(seen[0], /stopped.*blocked.*Fix .*tag leak/)
  assert.doesNotMatch(seen[0], /live run|still running|kept work|needs approval|held suggestion/)
  assert.match(seen[1], /Compile fonts/)
  assert.equal(list().keep?.busy, undefined)
})

it('gives no other AI what a chat on a local model left', async () => {
  const was = hub.get()
  try {
    hub.set({ archive: [{ sessionId: 'mac', ai: 'codex', nemotron: 'local:nemotron-3.5-bolt:e2b', cwd: '/p', project: 'p' }] as never })
    const mine = { from: 'mac' }
    await fill([item('a', 'Private harvest numbers', mine), item('b', 'Paint toolbar'), item('c', 'Compile fonts'), item('d', 'Order icons')],
      { suggested: [item('s', 'Secret cellar plan', mine)], ticked: [item('t', 'Hidden toolbar fonts', { ...mine, at: Date.now() })] })
    await handMove(folder, ['b', 'a', 'c', 'd'])
    const seen: string[] = []
    await run('', seen)
    assert.equal(seen.length, 2)
    assert.match(seen[1], /Compile fonts/)
    assert.doesNotMatch(seen.join(), /harvest|cellar|Hidden/)
    assert.deepEqual(list().todo.map(t => t.id), ['b', 'a', 'c', 'd'])
    const now = Date.now()
    for (const at of [0, 21_000, 200_000, 221_000]) await organizeTick(folder, free, now + at, async p => { seen.push(p); return '' })
    assert.equal(seen.length, 2, 'the item left out does not ask for a new sort each time')
  } finally { hub.set({ archive: was.archive }) }
})

it('a move saved with a local item in it, by an older version, stays out of the sort', async () => {
  const was = hub.get()
  try {
    hub.set({ archive: [{ sessionId: 'mac', ai: 'codex', nemotron: 'local:nemotron-3.5-bolt:e2b', cwd: '/p', project: 'p' }] as never })
    await fill([item('a', 'Private harvest numbers', { from: 'mac' }), item('b', 'Paint toolbar'), item('c', 'Compile fonts')])
    const side = (id: string, title: string) => ({ id, title })
    saveSort(folder, { moves: [{ above: side('a', 'Private harvest numbers'), below: side('b', 'Paint toolbar'), at: 1 }, { above: side('c', 'Compile fonts'), below: side('b', 'Paint toolbar'), at: 2 }] })
    const seen: string[] = []
    await run('', seen)
    assert.match(seen[1], /put "Compile fonts" before "Paint toolbar"/)
    assert.doesNotMatch(seen.join(), /harvest/)
  } finally { hub.set({ archive: was.archive }) }
})

it('reads a closed local chat from the History file when no page has loaded it yet', async () => {
  const was = hub.get(), file = path.join(HOME, '.claude', 'switchboard', 'archive.json')
  try {
    hub.set({ chats: [], archive: [], starred: [] })
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify([{ sessionId: 'mac', name: 'Farm', origin: 'mac', version: 1, cwd: '/p', archivedAt: 1, ai: 'codex', nemotron: 'local:nemotron-3.5-bolt:e2b' }]))
    await fill([item('a', 'Private harvest numbers', { from: 'mac' }), item('b', 'Paint toolbar'), item('c', 'Compile fonts')], { suggested: [item('s', 'Secret cellar plan', { from: 'mac' })] })
    const seen: string[] = []
    await run('', seen)
    assert.equal(seen.length, 2)
    assert.doesNotMatch(seen.join(), /harvest|cellar/)
  } finally { fs.rmSync(file, { force: true }); hub.set({ chats: was.chats, archive: was.archive, starred: was.starred }) }
})

it('what a local chat left stays marked once its chat is gone from History', async () => {
  const was = hub.get()
  try {
    hub.set({ archive: [{ sessionId: 'mac', ai: 'codex', nemotron: 'local:nemotron-3.5-bolt:e2b', cwd: '/p', project: 'p' }] as never })
    const mine = { from: 'mac' }
    await fill([item('a', 'Private harvest numbers', mine), item('b', 'Paint toolbar')],
      { suggested: [item('s', 'Secret cellar plan', mine)], ticked: [item('t', 'Hidden toolbar fonts', { ...mine, at: Date.now() })] })
  } finally { hub.set({ archive: was.archive }) }
  const d = await doc()
  assert.deepEqual([...d.todo, ...d.suggested!, ...d.ticked!].map(t => [t.id, t.local]), [['a', true], ['b', undefined], ['s', true], ['t', true]])
  const seen: string[] = []
  await run('', seen)
  assert.match(seen[0], /Paint toolbar/)
  assert.doesNotMatch(seen.join(), /harvest|cellar|Hidden/)
  assert.equal(restoreTicked(d, 't').todo.at(-1)!.local, true)
  // The other computer runs a version that drops the field.
  const bare = { ...d, todo: d.todo.map(({ local: _l, ...t }) => ({ ...t, at: t.at + 5 })) }
  for (const m of [mergeDocs(d, bare), mergeDocs(bare, d)]) assert.deepEqual(m.todo.map(t => t.local), [true, undefined])
})

it('a release step for a version that is behind the running one has that as proof', async () => {
  setRunning('0.21.333')
  try {
    write('changes/' + date() + '-barn.md', '# Barn\n## Left\n- Ship Switchboard 0.21.204 with the barn map\n- Ship Switchboard 0.21.350 with the pond map')
    await fill([item('a', 'Release 0.21.205 with the orchard pages of Switchboard'), item('b', 'Release Switchboard 0.21.400 after 0.21.100'), item('c', 'Release Switchboard 0.21.333 from main'),
      item('d', 'Release Switchboard 0.21.101', { from: undefined }), item('e', 'Repaint the Switchboard 0.21.102 banner'), item('f', 'Release Lantern 0.21.103 with the Switchboard kit'),
      item('g', 'Release Switchboard 0.21.104 and Lantern 0.21.105')])
    const seen: string[] = []
    await run('1 | done | E1 | A newer version already runs here\n8 | done | E2 | A newer version already runs here', seen)
    assert.deepEqual(seen[0].match(/E\d+ .*runs here.*/g), ['E1 Switchboard 0.21.333 runs here, released after 0.21.205', 'E2 Switchboard 0.21.333 runs here, released after 0.21.204'])
    assert.deepEqual(list().todo.map(t => t.id), ['b', 'c', 'd', 'e', 'f', 'g'])
    assert.match(entries()[0].proof!, /0\.21\.333 runs here/)
    await run('', seen)
    assert.doesNotMatch(seen.at(-1)!, /barn map/)
    assert.match(seen.join(), /pond map/)
    await undoOrganize(folder, 'a')
    assert.equal(list().todo[0].kept, true)
  } finally { setRunning('') }
})

it('takes off a row while Done is full of finished chats', async () => {
  const ticked = Array.from({ length: 10 }, (_, i) => item('t' + i, 'Paint fence ' + i, { at: Date.now() }))
  await fill([item('a', 'None for this chat'), item('b', 'Refresh icons')], { ticked })
  await run('1 | nottask | - | Nothing here asks for work')
  assert.deepEqual(list().todo.map(t => t.id), ['b'])
  assert.deepEqual(entries().map(e => [e.id, e.k]), [['a', 'off']])
  assert.equal(list().ticked?.length, 10)
  assert.equal(await undoOrganize(folder, 'a'), undefined)
  assert.equal(list().todo[0].text, 'None for this chat')
})

it('asks again about an idle list once Switchboard passes a version it names', async () => {
  await fill([item('a', 'Release Switchboard 0.21.205'), item('b', 'Paint toolbar')])
  const t = Date.now(), seen: string[] = []
  const tick = (s: number) => organizeTick(folder, free, t + s * 1000, async p => { if (p.includes('verdict')) seen.push(p); return '' })
  try {
    setRunning('0.21.205')
    await tick(0); await tick(21); await tick(3700); await tick(4400)
    assert.equal(seen.length, 1)
    setRunning('0.21.206')
    await tick(5100); await tick(9000)
    assert.equal(seen.length, 2)
  } finally { setRunning('') }
})

it('will only use proof listed for that row, newer than the work', async () => {
  write('changes/' + date() + '-map.md', '# Map work\n## What changed\n- Repaired lighthouse labels\n## Why\nOther stuff')
  await fill([item('a', 'Repair lighthouse labels'), item('b', 'Publish binoculars'), item('c', 'Examine orchard')],
    { ticked: [item('old', 'Publish binoculars', { at: 0 }), item('new', 'Examine orchard', { at: 2 })] })
  const seen: string[] = []
  await run('2 | done | E1 | Release was already made\n3 | done | - | No remaining work here\n1 | done | E1 | Map labels now fixed', seen)
  assert.doesNotMatch(seen[0], /Ticked.*binoculars/)
  assert.deepEqual(list().todo.map(t => t.id), ['b', 'c'])
  assert.match(entries()[0].proof!, /Change note, Map work/)
  assert.equal(list().ticked?.[0].id, 'a')
  assert.equal(entries()[0].id, 'a')
  await undoOrganize(folder, entries()[0].id)
  assert.equal(list().todo[0].kept, true)
  assert.equal(entries().length, 0)
  assert.equal(readSorts()[folder].keep?.no.length, 1)
})

it('protects user items, approval requests, hand starts and unmet checks', async () => {
  const user = { from: undefined }
  await fill([item('a', 'Ship calendar', user), item('b', 'None for this chat', user), item('c', 'Refresh icons', user),
    item('d', 'Repaint menus', { whenAt: 5 }), item('e', 'Check grammar', { opts: { doneWhen: 'Proof' } }),
    item('f', 'Get approval from Kenneth'), item('g', 'Ship calendar now', user)], { ticked: [item('x', 'Ship calendar', { at: 10 })] })
  await run(['done | E1', 'nottask | -', 'aside | -', 'nottask | -', 'nottask | -', 'repeat 1 | -'].map((v, i) => (i + 1) + ' | ' + v + ' | Nothing left to do').join('\n'))
  assert.equal(entries().length, 0)
  assert.equal(list().keep?.note, 'Nothing to change')
  await run('4 | aside | - | Still waiting for proof')
  assert.equal(list().todo[4].when?.parked, true)
})

it('parks work for another system and undo survives a reread', async () => {
  await fill([item('a', (process.platform === 'win32' ? 'Mac' : 'Windows') + ' computer only: check the tray icon')])
  await run('1 | aside | - | Needs a different computer')
  assert.equal(list().todo[0].when?.parked, true)
  await undoOrganize(folder, entries()[0].id)
  assert.equal(list().todo[0].when, undefined)
  const seen: string[] = []
  await run('1 | aside | - | Needs a different computer', seen)
  assert.deepEqual(seen, [])
})

it('repeat needs shared words and keeps the older or user row', async () => {
  await fill([item('a', 'Fix sidebar clipping'), item('b', 'Resolve sidebar clipping', { at: 2 }), item('c', 'Play music'),
    item('d', 'Refresh chart colors'), item('e', 'Refresh chart colors now', { at: 9, from: undefined })])
  await run('1 | repeat 4 | - | Same clipping bug here\n4 | repeat 1 | - | Same clipping bug here\n2 | repeat 1 | - | Nothing in common here\n3 | repeat 5 | - | User already requested this')
  assert.deepEqual(list().todo.map(t => t.id), ['a', 'c', 'e'])
})

it('rechecks edits, claims, hand picks and removals before applying', async () => {
  await fill([item('a', 'Old name'), item('b', 'Please start'), item('c', 'Delayed'), item('d', 'Gone')])
  await organizeTodo(folder, free, async p => {
    if (!p.includes('verdict')) return ''
    await changeTodo(folder, d => setWhen(startTodo(editTodo({ ...d, todo: d.todo.slice(0, 3) }, 'a', 'New name'), 'b', 'live'), ['c'], null))
    return [1, 2, 3, 4].map(i => i + ' | nottask | - | Just a status update').join('\n')
  })
  assert.deepEqual(list().todo.map(t => t.text), ['New name', 'Please start', 'Delayed'])
  assert.deepEqual(entries(), [])
})

it('offers recent Left bullets, eligible backlog rows and this project’s soon ideas, highest value first', async () => {
  write('changes/' + date() + '-page.md', '# Plan page\n## What changed\n- A fix\n## Left\n- Repair navigation\n- Print receipts\n- None\n- Sign in to GitHub on the other computer\n- Tidy columns\n- Fix camera')
  write('changes/' + date(23) + '-old.md', '## Left\n- Ancient note')
  write('changes/' + date() + '-large.md', '## Left\n- Too big\n' + 'a'.repeat(256 * 1024))
  const target = write('outside', '## Left\n- Outside task')
  if (process.platform !== 'win32') fs.symlinkSync(target, path.join(folder, '.switchboard/changes', date() + '-link.md'))
  write('autopilot/backlog.md', ['| 118 | Restore bookmarks | 5 | 4 | chat | next |', '| 2 | Read maps | 4 | 4 | x | bug round |',
    '| 3 | Paint houses | 3 | 2 | x | later |', '| 4 | Low value | 2 | 1 | x | later |', '| 5 | Too hard | 5 | 3 | x | later |',
    '| 6 | Finished | 5 | 1 | x | done |'].join('\n'))
  const idea = { id: 'i', at: 1, updatedAt: 1, project: folder, title: 'Improve search', status: 'soon' }
  fs.writeFileSync(path.join(HOME, '.claude/switchboard/ideas.json'), JSON.stringify([idea, { ...idea, title: 'Other idea', project: HOME }, { ...idea, title: 'Someday', status: 'new' }]))
  await fill([item('a', 'Tidy columns', { kept: true })], { ticked: [item('b', 'Print receipts')], suggested: [item('c', 'Fix camera', { chat: 'x' })] })
  const seen: string[] = []
  await run([1, 2, 3, 4, 5].map(i => i + ' | add | - | Real outstanding work here').join('\n'), seen)
  assert.match(seen[0], /Change note, Plan page.*Repair navigation/)
  assert.match(seen[0], /Ideas board.*Improve search/)
  assert.match(seen[0], /Paint houses/)
  assert.match(seen[0], /Read maps/)
  assert.doesNotMatch(seen[0], /Outside task|Too big|Ancient note|Tidy columns|Print receipts|Fix camera|Other idea|Someday|Low value|Too hard|Finished|GitHub/)
  assert.equal(entries().length, 3)
  const added = entries().find(e => e.proof === 'Backlog row 118')!
  assert.equal(added.title, 'Restore bookmarks')
  assert.equal(list().todo.find(t => t.id === added.id)?.text, added.title)
  assert.ok(list().todo.slice(1).every(t => t.when?.parked && t.whenAt === undefined))
  await undoOrganize(folder, added.id)
  assert.equal(list().todo.length, 3)
  const next: string[] = []
  await run('', next)
  assert.doesNotMatch(next[0], /Restore bookmarks/)
})

it('parks accepted suggestions, caps takes at five, and never deletes an edited addition on undo', async () => {
  const suggested = Array.from({ length: 7 }, (_, i) => item('s' + i, 'Write chapter' + i))
  await fill([], { suggested })
  await run(suggested.map((_, i) => (i + 1) + ' | take | - | Requested by the team').join('\n'))
  assert.equal(list().suggested?.length, 2)
  assert.equal(list().todo.length, 5)
  assert.ok(list().todo.every(t => t.when?.parked && t.whenAt === undefined))
  const e = entries().find(x => x.title === 'Write chapter0')!
  await changeTodo(folder, d => editTodo(d, d.todo[0].id, 'Keep this work'))
  await undoOrganize(folder, e.id)
  assert.equal(list().todo[0].text, 'Keep this work')
  assert.equal(entries().length, 5)
  assert.match(list().keep!.note!, /Changed since/)
  assert.deepEqual(readSorts()[folder].keep?.no, [])
})

it('limits removals and parks together, with one change per row', async () => {
  for (const count of [5, 9]) {
    const rows = Array.from({ length: count }, (_, i) => item('r' + count + i, 'Report ' + i))
    await fill(rows)
    await run(rows.map((_, i) => (i + 1) + ' | ' + (i % 2 ? 'aside' : 'nottask') + ' | - | Only a status report').join('\n'))
    assert.equal(list().todo.filter(t => !t.when?.parked).length, count === 5 ? 2 : 5)
  }
})

it('clears suggestions beside its limit for open items', async () => {
  const rows = (id: string, n: number) => Array.from({ length: n }, (_, i) => item(id + i, id + ' status ' + i))
  await fill(rows('open', 4), { suggested: rows('left', 12) })
  await run(Array.from({ length: 16 }, (_, i) => (i + 1) + ' | nottask | - | Only a status report').join('\n'))
  assert.equal(list().todo.length, 1)
  assert.equal(list().suggested?.length, 5)
})

it('drops a candidate that is no work for good, and keeps three additions waiting at most', async () => {
  write('changes/' + date() + '-page.md', '# Page\n## Left\n- Reload once after the release\n- Fix the login loop\n- Speed up the search\n- Add a dark icon\n- Trim the header')
  const seen: string[] = [], asked = () => seen.filter(p => p.includes('verdict'))
  await run('1 | nottask | - | only informs the reader.\n2 | add | - | Users cannot sign in.\n3 | add | - | Search is slow today\n4 | add | - | Icon is missing at night\n5 | add | - | Header is too tall', seen)
  assert.equal(entries().length, 3)
  assert.equal(entries()[2].why, 'Users cannot sign in')
  await run('', seen)
  // Each press also puts what waits in order.
  assert.deepEqual([asked().length, seen.length], [2, 4])
  assert.doesNotMatch(asked()[1], /Trim the header/, 'three wait, so nothing is offered')
  await changeTodo(folder, d => setWhen(d, [entries()[0].id], null))
  await run('', seen)
  assert.match(asked().at(-1)!, /Trim the header/)
  assert.doesNotMatch(asked().at(-1)!, /Reload once/)
})

it('says which to-dos a row names are closed and whether a merge is still open', async () => {
  hub.set({ ship: [{ id: folder, name: 'p', files: 0, ahead: 0, behind: 0, auto: false, trees: [] }] })
  await fill([item('a', 'Both wait: To-do 3 and to-do 4, then To-do 99'), item('b', 'Open one', { run: 4, stopped: true })], { seq: 9 })
  const seen: string[] = []
  await run('', seen)
  hub.set({ ship: undefined })
  assert.match(seen[0], /State: every worktree is merged/)
  assert.match(seen[0], /Now: To-do 3 is closed, To-do 4 is open\n/)
})

it('leaves the backlog to an Autopilot run that is on here', async () => {
  write('autopilot/backlog.md', '| 1 | Restore bookmarks | 5 | 2 | x | next |')
  await fill([item('a', 'Paint the fence')])
  const was = hub.get(), seen: string[] = []
  // hub.set drops chats in temp folders, which this one is.
  Object.assign(hub, { state: { ...was, chats: [{ pid: 1, sessionId: 'auto', cwd: folder, live: true }], tools: { ...was.tools, chats: { auto: { plugins: {}, skills: {}, indefinite: 5 } } } } })
  await run('', seen)
  Object.assign(hub, { state: was })
  assert.doesNotMatch(seen[0], /bookmarks/)
  await run('', seen)
  assert.match(seen.at(-1)!, /bookmarks/)
})

it('runs after 20 quiet seconds, once per changed list per hour, until switched off', async () => {
  await fill([item('a', 'Do work')])
  const t = Date.now(), seen: string[] = []
  const tick = (s: number) => organizeTick(folder, free, t + s * 1000, async p => { seen.push(p); return '' })
  await tick(0); await tick(19)
  assert.equal(seen.length, 0)
  await tick(20); await tick(21)
  assert.equal(seen.length, 1)
  await changeTodo(folder, d => editTodo(d, 'a', 'Different text'))
  await tick(80); await tick(3619)
  assert.equal(seen.length, 1)
  await tick(3620); await tick(7300)
  assert.equal(seen.length, 2)
  await changeTodo(folder, d => setPilot(d, { smart: false }))
  await fill([item('c', 'More work')])
  await tick(7400); await tick(7500)
  assert.equal(seen.length, 2)
})

it('reports no answer and limits, and drops malformed local history', async () => {
  await fill([item('a', 'Check in')])
  await organizeTodo(folder, () => ({ limited: true }), async () => assert.fail('over limit'))
  assert.match(list().keep!.note!, /at its limit/)
  await organizeTodo(folder, free, async () => { throw new Error('unavailable') })
  assert.match(list().keep!.note!, /did not answer/)
  const old = { id: 'e', k: 'add' as const, title: 'Check in', why: 'Real work to do', at: 1 }
  const e = { ...old, undo: { kind: 'candidate' as const, t: item('e', old.title), key: 'k', stamp: 's', above: [] } }
  saveSort(folder, { keep: { at: 1, entries: Array(35).fill(e), no: Array(305).fill('x') } })
  assert.equal(readSorts()[folder].keep?.entries.length, 30)
  assert.equal(readSorts()[folder].keep?.no.length, 300)
  const file = write('todo-keep.json', JSON.stringify({ p: { at: 1, entries: [null, { ...e, k: 'bogus' }, old, { ...old, undo: { key: 'k', stamp: 's' } }, e], no: [0, 'x'] } }))
  assert.deepEqual(readSorts(path.join(path.dirname(file), 'todo-sort.json')).p.keep, { at: 1, entries: [e], no: ['x'] })
})

it('accepts a dated commit body for a user, an undated release only for a chat, and keeps the proof on disk', async () => {
  folder = fs.mkdtempSync(path.join(HOME, 'repo-'))
  execFileSync('git', ['init', '-q', folder])
  fs.writeFileSync(path.join(folder, 'CHANGELOG.md'), '- Gallery thumbnails display at full resolution\n- Spelling suggestions are available offline\n- Clipboard formats survive startup\n')
  execFileSync('git', ['-C', folder, 'add', 'CHANGELOG.md'])
  write('changes/' + date() + '-formats.md', '# Rich text\n## What changed\n- Clipboard formats survive startup')
  await fill([item('a', 'Repair zebra stripes', { from: undefined }), item('b', 'Gallery thumbnails', { from: undefined }),
    item('c', 'Spelling suggestions'), item('d', 'Clipboard formats', { from: undefined }),
    item('e', 'Add yearly billing with invoices for teams', { from: undefined }), item('f', 'Paint sidebar panels green today', { from: undefined }),
    item('g', 'Review periodic archive folder layouts monthly', { from: undefined }), item('h', 'Still running', { chat: 'live' })])
  const seen: string[] = []
  setGitRunner(((file: string, args: string[], opts: ExecFileOptions, cb: (err: ExecFileException | null, out: string | Buffer, errOut: string | Buffer) => void) => {
    if (args.at(-1) === 'HEAD') return cb(null, 'f7c62f5', '')
    if (args.includes('log')) return cb(null, ['f7c62f5\t12\tMany changes\0Repaired zebra stripes\0', 'abcdef1\t13\tRename the billing folder\0\0',
      'abcdef2\t14\tRedesign sidebar panels across several landing pages\0\0', 'abcdef3\t15\tPeriodic folder changes updated nightly system reports\0\0', '1234567\t0\tOld zebra news\0\0'].join('\n'), '')
    return execFile(file, args, opts, cb)
  }) as never)
  try {
    await organizeTodo(folder, free, async p => {
      seen.push(p)
      return [...p.matchAll(/^  E(\d+) (Commit|Release note).*?(zebra|Gallery|Spelling|Clipboard|billing|sidebar)/gm)].map(([, e, , word]) =>
        (['zebra', 'Gallery', 'Spelling', 'Clipboard', 'billing', 'sidebar'].indexOf(word) + 1) + ' | done | E' + e + ' | Already in the release').join('\n')
    })
  } finally { setGitRunner() }
  assert.match(seen[0], /Commit f7c62f5: Many changes Repaired zebra stripes/)
  assert.doesNotMatch(seen[0], /Old zebra news/)
  assert.doesNotMatch(seen[0], /Periodic folder changes|Rename the billing folder/)
  assert.match(seen[0], /undated.*Gallery/)
  await changeTodo(folder, d => d)
  assert.deepEqual(list().todo.map(t => t.id), ['b', 'e', 'g', 'h'])
  assert.deepEqual(list().ticked?.map(t => t.shipped?.sha), ['abcdef2', 'CHANGELOG', 'CHANGELOG', 'f7c62f5'])
  await undoOrganize(folder, 'a')
  assert.equal(list().todo[0].kept, true)
})

it('only offers 25 candidates from the 40 newest files, and three short matches per item', async () => {
  for (let i = 0; i <= 40; i++) write('changes/' + date() + '-' + String(i).padStart(2, '0') + '.md',
    '# Patch ' + i + '\n## What changed\n- Repairs rendering' + i + 'x'.repeat(400) + '\n## Left\n- Fix section' + i)
  await fill([item('a', 'Repairs planned')])
  const seen: string[] = []
  await run('', seen)
  assert.equal(seen[0].match(/\. candidate /g)?.length, 25)
  assert.equal(seen[0].match(/^  E\d+ /gm)?.length, 3)
  assert.ok([...seen[0].matchAll(/^  E\d+ (.*)/gm)].every(m => m[1].length <= 240))
  assert.doesNotMatch(seen[0], /section0\b/)
})

it('undo recognizes an untouched parked addition after a merge', async () => {
  await fill([], { suggested: [item('a', 'Recheck receipt totals')] })
  await run('1 | take | - | Real work to do')
  const id = entries()[0].id
  await changeTodo(folder, d => mergeDocs(d, d))
  assert.equal(list().todo[0].when?.parked, true)
  await undoOrganize(folder, id)
  assert.deepEqual(list().todo, [])
  assert.equal(list().suggested?.[0].text, 'Recheck receipt totals')
})

it('an undo that cannot go through says why, one that did says nothing', async () => {
  await fill([item('a', 'None for this chat'), item('b', 'Fix the footer')])
  await run('1 | nottask | - | No work requested here\n2 | aside | - | Files have not arrived')
  await changeTodo(folder, d => editTodo(d, 'b', 'Fix the footer on phones'))
  assert.match(await undoOrganize(folder, 'b') ?? '', /^changed since/)
  assert.equal(list().todo[0].text, 'Fix the footer on phones')
  assert.equal(await undoOrganize(folder, 'a'), undefined)
})

it('puts back a removed suggestion, leaving unjudged suggestions alone', async () => {
  await fill([], { suggested: [item('a', 'None for this chat'), item('b', 'Plan a release')] })
  await run('1 | nottask | - | No work requested here')
  assert.deepEqual(list().suggested?.map(t => t.id), ['b'])
  await undoOrganize(folder, 'a')
  assert.deepEqual(list().todo, [])
  assert.equal(list().suggested?.[0].kept, true)
  assert.equal(list().suggested?.[0].text, 'None for this chat')
})

it('never loses an undo by taking off more rows than Ticked can hold', async () => {
  const rows = Array.from({ length: 24 }, (_, i) => item('x' + i, 'Status report ' + i))
  await fill(rows)
  await run(rows.map((_, i) => (i + 1) + ' | nottask | - | No work requested here').join('\n'))
  assert.ok(entries().length > 0)
  assert.ok(entries().every(e => list().ticked?.some(t => t.id === e.id)))
})

it('returns an aside suggestion to suggestions and leaves it alone', async () => {
  await fill([], { suggested: [item('a', 'Wait for the design files')] })
  await run('1 | aside | - | Files have not arrived')
  const id = entries()[0].id
  assert.equal(list().todo[0].when?.parked, true)
  await undoOrganize(folder, id)
  assert.deepEqual(list().todo, [])
  assert.equal(list().suggested?.[0].text, 'Wait for the design files')
  const seen: string[] = []
  await run('1 | nottask | - | No work requested here', seen)
  assert.equal(seen.length, 0)
})

it('leaves an invalid reason alone and rejects a verdict for the wrong kind', async () => {
  await fill([item('a', 'Fix broken tabs'), item('b', 'Repair doors'), item('c', 'Open the gallery')])
  await run('1 | nottask | - | ok\n2 | take | - | Real work to do\n3 | add | - | Real work to do')
  assert.equal(entries().length, 0)
})

it('accepts the 40 percent repeat threshold and refuses less', async () => {
  await fill([item('a', 'Paint sidebar panels green today'), item('b', 'Recolor sidebar panels light blue', { at: 2 }),
    item('c', 'Rebuild sidebar controls after feedback', { at: 3 })])
  await run('2 | repeat 1 | - | Same sidebar panels here\n3 | repeat 1 | - | Looks like same sidebar')
  assert.deepEqual(list().todo.map(x => x.id), ['a', 'c'])
})

it('keeps future dates and restores the previous start on undo', async () => {
  const future = item('a', 'On or after ' + date(-5) + ', check receipts', { notBefore: Date.now() + 5 * 864e5 })
  const old = item('b', 'Publish results', { when: { after: 'a' }, notBefore: 7 })
  await fill([future, old])
  await run('1 | aside | - | Wait for the date\n2 | aside | - | Still waiting for results')
  assert.deepEqual(list().todo[0], future)
  assert.equal(list().todo[1].when?.parked, true)
  await undoOrganize(folder, 'b')
  assert.deepEqual(list().todo[1].when, old.when)
  assert.equal(list().todo[1].notBefore, 7)
})

it('keeps Undo when a window on the version before saves its sort file', async () => {
  await fill([item('a', 'Publish results')])
  await run('1 | nottask | - | No work requested here')
  const file = path.join(HOME, '.claude', 'switchboard', 'todo-sort.json')
  const old = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, object>).map(([f, v]) => [f, { ...v, keep: undefined }]))
  fs.writeFileSync(file, JSON.stringify(old))
  assert.equal(await undoOrganize(folder, 'a'), undefined)
  assert.equal(list().todo[0]?.text, 'Publish results')
})

it('restores a removal after tick eviction and sync with the old copy', async () => {
  const t = item('a', 'Publish results', { notBefore: 7, opts: { auto: false }, optsAt: 2, name: 'Results', before: 'b' })
  await fill([t, item('b', 'Share invoices')])
  await run('1 | nottask | - | No work requested here')
  let copy!: TodoDoc
  await changeTodo(folder, d => {
    copy = d
    return { ...d, ticked: Array.from({ length: 10 }, (_, i) => item('n' + i, 'New result', { at: Date.now() })) }
  })
  await undoOrganize(folder, 'a')
  await changeTodo(folder, d => mergeDocs(d, copy))
  assert.equal(list().todo.length, 2)
  const restored = list().todo[0]
  assert.notEqual(restored.id, 'a')
  assert.deepEqual(restored, { ...t, id: restored.id, kept: true })
  assert.ok(!list().ticked?.some(x => x.id === 'a'))
})

it('undo tolerates another machine ticking later but leaves changed work alone', async () => {
  await fill([item('a', 'Publish results'), item('b', 'Write notes')])
  await run('1 | nottask | - | No work requested here\n2 | nottask | - | No work requested here')
  await changeTodo(folder, d => ({ ...d, ticked: d.ticked?.map(t => t.id === 'a' ? { ...t, at: t.at + 100 } : { ...t, text: 'New text' }) }))
  await undoOrganize(folder, 'a')
  assert.equal(list().todo[0]?.text, 'Publish results')
  await undoOrganize(folder, 'b')
  assert.equal(entries()[0]?.id, 'b')
  assert.match(list().keep!.note!, /Changed since/)
  assert.equal(list().ticked?.[0].text, 'New text')
})

it('protects all hand starts and only finishes unchanged local parks', async () => {
  await fill([item('a', 'Wait on files', { whenAt: 1 }), item('b', 'Prepare notes', { when: { parked: true } })],
    { ticked: [item('t', 'Prepare notes', { at: 3 })] })
  await run('1 | nottask | - | Just a progress report\n2 | done | E1 | Already written up here')
  assert.deepEqual(entries(), [])
  await fill([item('c', 'Review invoices')], { ticked: [item('t', 'Review invoices', { at: 4 })] })
  await run('1 | aside | - | Still missing the invoices')
  const parked = list().todo[0]
  await run('1 | nottask | - | Just a progress report')
  assert.deepEqual(list().todo, [parked])
  await run('1 | done | E1 | Already reviewed the invoices')
  assert.deepEqual(list().todo, [])
  await undoOrganize(folder, 'c')
  assert.deepEqual(list().todo[0], { ...parked, id: list().todo[0].id, kept: true })
})

it('protects approval requests from done and repeat', async () => {
  await fill([item('a', 'Publish receipts'), item('b', 'Approve shipping'), item('c', 'Publish receipts after sign off')],
    { ticked: [item('x', 'Approve shipping', { at: 2 })] })
  await run('2 | done | E1 | Already approved by staff\n3 | repeat 1 | - | Same work listed twice')
  assert.deepEqual(entries(), [])
})

it('never removes an item in favor of a suggestion', async () => {
  await fill([item('b', 'Check sidebar', { at: 2 })], { suggested: [item('a', 'Check sidebar')] })
  await run('1 | repeat 2 | - | Same work listed twice')
  assert.equal(list().todo.length, 1)
})

it('redirects both kinds of links when a repeat goes', async () => {
  await fill([item('a', 'Review invoices'), item('b', 'Review invoices again'), item('c', 'Send receipts', { when: { after: 'b' }, notBefore: 7 }),
    item('d', 'Collect files', { before: 'b' })], { suggested: [item('s', 'Print reports', { when: { after: 'b' } })] })
  await run('2 | repeat 1 | - | Same work listed twice')
  assert.equal(list().todo[1].when?.after, 'a')
  assert.equal(list().todo[1].notBefore, 7)
  assert.equal(list().todo[2].before, 'a')
  assert.equal(list().suggested?.[0].when?.after, 'a')
})

it('treats a chat row with a cleared message body as typed', async () => {
  await fill([item('a', 'Fix the sidebar', { body: 'Fix\nthe sidebar' })])
  await changeTodo(folder, d => editTodo(d, 'a', 'Fix yearly billing'))
  await run('1 | nottask | - | Just a status report')
  assert.equal(list().todo.length, 1)
})

it('uses each rejected candidate once even with a stray proof number', async () => {
  write('changes/' + date() + '-old.md', '## Left\n- Check receipts\n- Improve layout\n- Export invoices')
  await run(['nottask | -', 'done | E1', 'repeat 1 | -'].map((v, i) => (i + 1) + ' | ' + v + ' | No work left here\n' + (i + 1) + ' | add | - | Add this work again').join('\n'))
  assert.deepEqual(list().todo, [])
  assert.equal(readSorts()[folder].keep?.no.length, 3)
})

it('does not offer a rejected note under a new source', async () => {
  write('changes/' + date() + '-old.md', '## Left\n- Fix receipts')
  await run('1 | nottask | - | No work left here')
  write('autopilot/backlog.md', '| 1 | FIX receipts! | 5 | 2 | x | next |')
  const seen: string[] = []
  await run('', seen)
  assert.deepEqual(seen, [])
})

it('bounds the history of seen text', async () => {
  await fill(Array.from({ length: 500 }, (_, i) => item('r' + i, 'Row ' + i, { kept: true })))
  await run('')
  await fill([item('one', 'Newest text', { kept: true })])
  await run('')
  const seen = readSorts()[folder].keep?.seen
  assert.equal(seen?.length, 500)
  assert.ok(seen?.every(x => x.length <= 16))
})

it('remembers dismissed suggestions and finished items even when none were eligible', async () => {
  await fill([item('a', 'Improve layout', { kept: true })], { suggested: [item('b', 'Check receipts', { chat: 'live' })] })
  await run('')
  await fill([], { suggested: [] })
  write('changes/' + date() + '-page.md', '## Left\n- Check receipts\n- Improve layout\n- Fix navigation')
  const seen: string[] = []
  await run('', seen)
  assert.match(seen[0], /Fix navigation/)
  assert.doesNotMatch(seen[0], /Check receipts|Improve layout/)
})

it('caps a resaved change note at local day end', () => {
  const end = new Date(2026, 2, 9).getTime() - 1
  const note = (at: number) => changeNote('2026-03-08-map.md', '## What changed\n- Redrew map', end + 5000, at).changed[0].at
  assert.equal(note(end + 1000), end)
  assert.equal(note(end - 1000), end - 1000)
})

it('sends the oldest 60 items and 40 suggestions with short text', async () => {
  const rows = (k: string, n: number) => Array.from({ length: n }, (_, i) => item(k + i, k + i + ' ' + 'x'.repeat(300) + 'tail', { at: i })).reverse()
  await fill(rows('open', 61), { suggested: rows('tray', 41) })
  const seen: string[] = []
  await run('', seen)
  assert.equal(seen[0].match(/\. item /g)?.length, 60)
  assert.equal(seen[0].match(/\. suggestion /g)?.length, 40)
  assert.doesNotMatch(seen[0], /open60|tray40|tail/)
  const next: string[] = []
  await run('', next)
  assert.match(next[0], /open60/)
  assert.match(next[0], /tray40/)
})

it('finishes a long list of candidates without asking again on an idle list', async () => {
  write('changes/' + date() + '-page.md', '## Left\n' + Array.from({ length: 26 }, (_, i) => '- Fix section' + i).join('\n'))
  const now = Date.now(), seen: string[] = []
  for (const s of [0, 20, 3620, 7220]) await organizeTick(folder, free, now + s * 1000, async p => { seen.push(p); return '' })
  assert.equal(seen.length, 2)
  assert.match(seen[1], /section25/)
})

it('does not ask twice when two buttons race to claim the same list', async t => {
  write('changes/' + date() + '-page.md', '## Left\n- Fix navigation')
  await run('')
  const keep = readSorts()[folder].keep!
  const read = fs.promises.readdir
  t.mock.method(fs.promises, 'readdir', (...args: Parameters<typeof read>) => {
    saveSort(folder, { keep: { ...keep, askedAt: keep.askedAt! + 1 } })
    return read(...args)
  })
  const seen: string[] = []
  await run('', seen)
  assert.equal(seen.length, 0)
})

it('drops an automatic answer if switched off during the ask', async () => {
  await fill([item('a', 'Improve layout')])
  const now = Date.now()
  await organizeTick(folder, free, now)
  await organizeTick(folder, free, now + 20000, async () => {
    await changeTodo(folder, d => setPilot(d, { smart: false }))
    return '1 | nottask | - | No work left here'
  })
  assert.equal(list().todo.length, 1)
})

it('retries the same list an hour after no answer', async () => {
  await fill([item('a', 'Improve layout')])
  const now = Date.now()
  let asks = 0
  for (const s of [0, 20, 3620]) await organizeTick(folder, free, now + s * 1000, async () => { asks++; throw Error('timeout') })
  assert.equal(asks, 2)
})

it('respects a claim made in another window while reading notes', async t => {
  write('changes/' + date() + '-page.md', '## Left\n- Fix navigation')
  const now = Date.now()
  await organizeTick(folder, free, now)
  const read = fs.promises.readdir
  t.mock.method(fs.promises, 'readdir', (...args: Parameters<typeof read>) => {
    saveSort(folder, { keep: { at: 0, askedAt: now + 19000, key: 'other', no: [], entries: [] } })
    return read(...args)
  })
  let calls = 0
  await organizeTick(folder, free, now + 20000, async () => { calls++; return '' })
  assert.equal(readSorts()[folder].keep?.key, 'other')
  assert.equal(calls, 0)
})

it('rechecks files after ten idle minutes or a list change', async () => {
  await fill([item('a', 'Improve layout')])
  const now = Date.now(), seen: string[] = []
  const tick = (s: number) => organizeTick(folder, free, now + s * 1000, async p => { seen.push(p); return '' })
  await tick(0); await tick(20); await tick(3620)
  write('changes/' + date() + '-page.md', '## Left\n- Fix navigation')
  await tick(3650)
  assert.equal(seen.length, 1)
  await tick(4220)
  assert.equal(seen.length, 2)
  await tick(7820)
  await fill([item('a', 'Update navigation')])
  await tick(7821); await tick(7841)
  assert.equal(seen.length, 3)
})

it('remembers what was on the list between two asks', async () => {
  await fill([item('a', 'Sort the drawers')])
  const t = Date.now(), tick = (s: number, answer = '') => organizeTick(folder, free, t + s * 1000, async p => (p.includes('verdict') ? answer : ''))
  await tick(0); await tick(20)
  await fill([item('a', 'Sort the drawers')], { suggested: [item('s', 'Repair the navigation menu')] })
  await tick(60)
  await changeTodo(folder, d => dismissSuggestion(d, 's'))
  write('changes/' + date() + '-page.md', '## Left\n- Repair the navigation menu')
  await tick(80); await tick(3700, '2 | add | - | Menu work is still missing'); await tick(3730, '2 | add | - | Menu work is still missing')
  assert.deepEqual(list().todo.map(x => x.text), ['Sort the drawers'])
})

it('moving a link off a repeat loses nothing the other computer did', async () => {
  await fill([item('a', 'Review invoices'), item('c', 'Review invoices again', { at: 0 }), item('p', 'Collect files', { before: 'a' })])
  const base = await doc(), there = startTodo(base, 'p', 'chat-on-b', Date.now() - 1000)
  await run('2 | repeat 1 | - | Same work listed twice')
  const here = await doc()
  for (const m of [mergeDocs(here, there), mergeDocs(there, here)]) assert.equal(m.todo.find(x => x.id === 'p')?.chat, 'chat-on-b')
})

it('what waited on an item waits on it again after Undo', async () => {
  await fill([item('a', 'Mend the export'), item('p', 'Publish it', { when: { after: 'a' } }), item('q', 'Collect files', { before: 'a' })])
  await run('1 | nottask | - | Only a status report')
  await undoOrganize(folder, 'a')
  const back = list().todo.find(x => x.text === 'Mend the export')!
  assert.equal(list().todo.find(x => x.id === 'p')?.when?.after, back.id)
  assert.equal(list().todo.find(x => x.id === 'q')?.before, back.id)
})

it('Undo of a repeat takes its links back, and leaves the others', async () => {
  await fill([item('a', 'Review invoices'), item('b', 'Review invoices again', { at: 2 }), item('p', 'Send receipts', { when: { after: 'b' } }), item('q', 'Print receipts', { when: { after: 'a' } })])
  await run('4 | repeat 1 | - | Same work listed twice')
  assert.equal(list().todo.find(x => x.id === 'p')?.when?.after, 'a')
  await undoOrganize(folder, 'b')
  const back = list().todo.find(x => x.text === 'Review invoices again')!
  assert.deepEqual(['p', 'q'].map(id => list().todo.find(x => x.id === id)?.when?.after), [back.id, 'a'])
})

it('the row that stays never waits on itself', async () => {
  await fill([item('a', 'Review invoices'), item('b', 'Review invoices again', { at: 2 })])
  await changeTodo(folder, d => ({ ...d, todo: d.todo.map(x => (x.id === 'a' ? { ...x, before: 'b' } : x)) }))
  await run('2 | repeat 1 | - | Same work listed twice')
  assert.notEqual(list().todo[0].before, 'a')
})

it('Undo adds nothing once the item was put back by hand', async () => {
  await fill([item('a', 'Mend the export')])
  await run('1 | nottask | - | Only a status report')
  await changeTodo(folder, d => { const r = restoreTicked(d, 'a'); return finishItem(r, r.todo[0].id) })
  await undoOrganize(folder, 'a')
  assert.deepEqual(list().todo, [])
  assert.deepEqual(entries(), [])
})

it('two computers that both undo end with one item', async () => {
  await fill([item('a', 'Mend the export')])
  await run('1 | nottask | - | Only a status report')
  const off = await doc(), kept = readSorts()[folder].keep
  await undoOrganize(folder, 'a')
  const one = await doc()
  await changeTodo(folder, () => off)
  saveSort(folder, { keep: kept })
  await undoOrganize(folder, 'a')
  assert.equal(mergeDocs(one, await doc()).todo.length, 1)
})

it('goes on through a long list while the list changes, with the first items in every ask', async () => {
  write('changes/' + date() + '-page.md', '## Left\n' + Array.from({ length: 40 }, (_, i) => '- Fix section' + i).join('\n'))
  await fill([item('a', 'Paint the fence')])
  const seen: string[] = []
  await run('', seen)
  await changeTodo(folder, d => addTodo(d, 'Oil the hinges'))
  await run('', seen)
  const all = seen.filter(p => p.includes('verdict'))
  assert.equal(new Set(all.join('\n').match(/Fix section\d+/g)).size, 40)
  assert.match(all[1], /Paint the fence[\s\S]*Oil the hinges/)
})

const back = (id: string) => list().todo.find(x => x.id === id)
const off = '| nottask | - | Only a status report'

it('Undo puts each row back in its place, in any order', async () => {
  for (const order of [['b', 'c', 'e'], ['e', 'c', 'b'], ['c', 'e', 'b']]) {
    await fill(['a Mend the export', 'b Oil the hinges', 'c Paint the fence', 'd Sweep the yard', 'e Water the plants'].map((x, i) => item(x[0], x.slice(2), { at: i + 1 })))
    await run(`2 ${off}\n3 ${off}\n5 ${off}`)
    for (const id of order) await undoOrganize(folder, id)
    assert.deepEqual(list().todo.map(x => x.id[0]).join(''), 'abcde', order.join())
    folder = path.join(HOME, 'p' + ++n); fs.mkdirSync(folder)
  }
})

it('a row undone after the one it waits on still waits on it', async () => {
  await fill([item('x', 'Publish the export', { when: { after: 'y' } }), item('y', 'Oil the hinges', { at: 2 })])
  await run(`1 ${off}\n2 ${off}`)
  await undoOrganize(folder, 'y')
  await undoOrganize(folder, 'x')
  assert.equal(back('x-u')?.when?.after, 'y-u')
})

it('a parked row undone waits on the row its target went into, never on itself', async () => {
  await fill([item('a', 'Review invoices'), item('b', 'Review invoices again', { at: 2 }), item('x', 'Send receipts', { at: 3, when: { after: 'b' } })])
  await run('3 | aside | - | Not possible right now\n2 | repeat 1 | - | Same work listed twice')
  await undoOrganize(folder, 'x')
  assert.equal(back('x')?.when?.after, 'a')
  folder = path.join(HOME, 'p' + ++n); fs.mkdirSync(folder)
  await fill([item('a', 'Review invoices', { when: { after: 'b' } }), item('b', 'Review invoices again', { at: 2 })])
  await run('2 | repeat 1 | - | Same work listed twice')
  await run('1 | aside | - | Not possible right now')
  await undoOrganize(folder, 'a')
  assert.notEqual(back('a')?.when?.after, 'a')
})

it('a link moved by the same run does not block Undo', async () => {
  await fill([item('a', 'Review invoices'), item('b', 'Review invoices again', { at: 2 }), item('x', 'Collect files', { at: 3, before: 'b' })])
  await run('3 | aside | - | Not possible right now\n2 | repeat 1 | - | Same work listed twice')
  await undoOrganize(folder, 'x')
  assert.equal(back('x')?.when?.parked, undefined)
  assert.equal(readSorts()[folder].keep?.note, undefined)
})

it('a repeat brought back by Undo is not pruned on the next load', async () => {
  await fill([item('a', 'Fix the sidebar'), item('s-ok', 'Fix the sidebar!', { at: 2 })])
  await run('2 | repeat 1 | - | Same work listed twice')
  await undoOrganize(folder, 's-ok')
  assert.deepEqual(prune(await doc()).todo.map(x => x.id), ['a', 's-ok-u'])
})

it('Put back on one computer and Undo on the other end with one item', async () => {
  await fill([item('a', 'Mend the export')])
  await run(`1 ${off}`)
  const gone = await doc()
  await undoOrganize(folder, 'a')
  assert.equal(mergeDocs(await doc(), restoreTicked(gone, 'a')).todo.length, 1)
})

it('a suggestion undone on one computer and put back on the other is on the list once', async () => {
  await fill([item('z', 'Water the plants')], { suggested: [item('s', 'Repair the navigation menu', { at: 2 })] })
  await run(`2 ${off}`)
  const gone = await doc()
  await undoOrganize(folder, 's')
  const here = await doc(), there = restoreTicked(gone, 's')
  assert.equal(here.suggested?.length, 1)
  for (const [a, b] of [[here, there], [there, here]]) {
    const once = prune(mergeDocs(a, b)), again = prune(mergeDocs(once, a))
    assert.deepEqual([again.todo.length, again.suggested?.length ?? 0], [2, 0])
  }
})

it('a repeat taken off never leaves a row before and after the same one', async () => {
  await fill([item('a', 'Review invoices'), item('b', 'Send receipts', { at: 2, when: { after: 'a' }, before: 'c' }), item('c', 'Review invoices again', { at: 3 })])
  await run('3 | repeat 1 | - | Same work listed twice')
  assert.equal(back('b')?.when?.after, 'a')
  assert.notEqual(back('b')?.before, 'a')
  await undoOrganize(folder, 'c')
  assert.deepEqual([back('b')?.when?.after, back('b')?.before], ['a', 'c-u'])
})

it('Undo moves back only the link that went with the repeat', async () => {
  await fill([item('a', 'Review invoices'), item('b', 'Review invoices again', { at: 2 }), item('p', 'Send receipts', { at: 3, before: 'b' })])
  await run('2 | repeat 1 | - | Same work listed twice')
  await changeTodo(folder, d => ({ ...d, todo: d.todo.map(x => (x.id === 'p' ? { ...x, before: undefined, when: { after: 'a' }, whenAt: Date.now() } : x)) }))
  await undoOrganize(folder, 'b')
  assert.equal(back('p')?.when?.after, 'a')
})
