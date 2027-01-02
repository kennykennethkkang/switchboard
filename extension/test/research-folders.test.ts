import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { addFolder, autoFileResearch, beginOrganizeResearch, deleteFolder, finishOrganizeResearch, listFolders, moveResearch, organizePrompt, organizeResearch, parseOrganizeReply, researchState, renameFolder, toOrganize, undoOrganize } from '../src/hub/research-folders'
import { listResearch, saveResearch } from '../src/hub/research-library'

const dirs: string[] = []
const root = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'research-folders-')); dirs.push(d); return d }
afterEach(() => { dirs.splice(0).forEach(d => fs.rmSync(d, { recursive: true, force: true })) })

describe('research folders', () => {
  it('keeps Finder in step: files move into folder directories, state follows, emptied directories go', () => {
    const r = root(), item = saveResearch(r, { question: 'Q', answer: '# Q', chat: 'c', sessionId: 's', date: '2026-11-24', at: 1 }).item!
    assert.equal(item.id, 'Unfiled/q.md')
    fs.writeFileSync(path.join(r, '.seen.json'), JSON.stringify([item.id]))
    fs.writeFileSync(path.join(r, '.archived.json'), JSON.stringify([item.id]))
    moveResearch(r, [item.id], 'Power: Grid')
    assert.deepEqual(listResearch(r).map(x => [x.id, x.folder]), [['Power- Grid/q.md', 'Power: Grid']])
    assert.equal(fs.existsSync(path.join(r, 'Unfiled')), false)
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(r, '.seen.json'), 'utf8')), ['Power- Grid/q.md'])
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(r, '.archived.json'), 'utf8')), ['Power- Grid/q.md'])
    renameFolder(r, 'Power: Grid', 'Energy')
    assert.deepEqual(fs.readdirSync(path.join(r, 'Energy')).sort(), ['index.md', 'q.md'])
    assert.equal(fs.existsSync(path.join(r, 'Power- Grid')), false)
    addFolder(r, 'Other')
    fs.mkdirSync(path.join(r, 'Other'))
    fs.renameSync(path.join(r, 'Energy', 'q.md'), path.join(r, 'Other', 'q.md'))
    assert.equal(researchState(r).research[0].folder, undefined)
    moveResearch(r, [], undefined)
    assert.deepEqual(listResearch(r).map(x => [x.id, x.folder]), [['Other/q.md', 'Other']])
    deleteFolder(r, 'Other')
    assert.deepEqual(listResearch(r).map(x => [x.id, x.folder]), [['Unfiled/q.md', undefined]])
  })

  it('refuses names that would share a directory with Unfiled or another folder, and renames the directory on a case-only rename', () => {
    const r = root(), item = saveResearch(r, { question: 'Q', answer: '# Q', chat: 'c', sessionId: 's', date: '2026-11-24', at: 1 }).item!
    assert.throws(() => addFolder(r, '...'), /pick another/)
    assert.throws(() => addFolder(r, '.Unfiled'), /pick another/)
    addFolder(r, 'A/B')
    assert.throws(() => addFolder(r, 'A:B'), /already exists/)
    assert.equal(organizeResearch(r, { [item.id]: 'A*B' }, ['A*B']), 1)
    assert.equal(listResearch(r)[0].folder, 'A/B')
    moveResearch(r, [listResearch(r)[0].id], 'Energy')
    renameFolder(r, 'Energy', 'energy')
    assert.ok(fs.readdirSync(r).includes('energy'))
    assert.deepEqual(listResearch(r).map(x => [x.id, x.folder]), [['energy/q.md', 'energy']])
  })

  it('adds, renames and deletes a folder without deleting reports', () => {
    const r = root(), item = saveResearch(r, { question: 'Q', answer: '# Q', chat: 'c', sessionId: 's', date: '2026-11-24', at: 1 }).item!
    addFolder(r, 'Markets')
    moveResearch(r, [item.id], 'Markets')
    renameFolder(r, 'Markets', 'Industry')
    assert.equal(listResearch(r)[0].folder, 'Industry')
    deleteFolder(r, 'Industry')
    assert.equal(listResearch(r)[0].folder, undefined)
    assert.equal(fs.existsSync(path.join(r, item.id)), true)
  })

  it('cleans names and defaults auto organization on', () => {
    const r = root()
    addFolder(r, '  One\n  line  ')
    assert.throws(() => addFolder(r, 'one line'), /already exists/)
    assert.throws(() => addFolder(r, 'unfiled'), /pick another/)
    assert.deepEqual(listFolders(r).names, ['One line'])
    assert.equal(listFolders(r).auto, true)
  })

  it('undoes only its own assignments and keeps a created folder with user filed reports', () => {
    const r = root(), a = saveResearch(r, { question: 'A', answer: '# A', chat: 'c', sessionId: 'a', date: '2026-11-24', at: 1 }).item!, b = saveResearch(r, { question: 'B', answer: '# B', chat: 'c', sessionId: 'b', date: '2026-11-24', at: 2 }).item!
    addFolder(r, 'User')
    organizeResearch(r, { [a.id]: 'Science', [b.id]: 'Science' }, ['Science'])
    const now = (q: string) => listResearch(r).find(x => x.question === q)!
    moveResearch(r, [now('B').id], 'User')
    moveResearch(r, [now('A').id], undefined)
    undoOrganize(r)
    assert.equal(now('A').folder, undefined)
    assert.equal(now('B').folder, 'User')
    assert.deepEqual(listFolders(r).names, ['User'])
  })

  it('validates all ids before creating a folder and allows case-only rename', () => {
    const r = root(), item = saveResearch(r, { question: 'Q', answer: '# Q', chat: 'c', sessionId: 's', date: '2026-11-24', at: 1 }).item!
    addFolder(r, 'Markets')
    renameFolder(r, 'Markets', 'MARKETS')
    assert.deepEqual(listFolders(r).names, ['MARKETS'])
    assert.throws(() => moveResearch(r, [item.id, 'bad/id/no.md'], 'New folder'))
    assert.deepEqual(listFolders(r).names, ['MARKETS'])
  })

  it('ignores malformed undo data and keeps the organize time', () => {
    const r = root(), item = saveResearch(r, { question: 'Q', answer: '# Q', chat: 'c', sessionId: 's', date: '2026-11-24', at: 1 }).item!
    organizeResearch(r, { [item.id]: 'Science' }, ['Science'], 1234)
    assert.equal(listFolders(r).undo?.at, 1234)
    fs.writeFileSync(path.join(r, '.folders.json'), JSON.stringify({ names: ['Science'], of: {}, undo: { of: null, after: 'bad', created: null } }))
    assert.doesNotThrow(() => listFolders(r))
    assert.doesNotThrow(() => undoOrganize(r))
  })

  it('parses fenced and line replies, ignores invalid numbers, and limits folder names', () => {
    const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]
    const parsed = parseOrganizeReply('```json\n{"1":"Power Grid Markets Research","2":"Climate Policy and Economics","3":"Too Many Words Should Be Dropped","4":"Ocean Data Review","0":"Bad Index","9":"Ignore Me"}\n```', rows, [])
    assert.deepEqual(parsed.assignments, { a: 'Power Grid Markets', b: 'Climate Policy and', d: 'Ocean Data Review' })
    assert.deepEqual(parsed.created, ['Power Grid Markets', 'Climate Policy and', 'Ocean Data Review'])
    assert.deepEqual(parseOrganizeReply('junk\n99: Bad\n2: A valid folder', rows, []).assignments, { b: 'A valid folder' })
  })

  it('organizes the unfiled reports, or all, without those from a chat on a local model', () => {
    const r = root()
    for (const s of ['hosted', 'filed', 'local']) saveResearch(r, { question: `Q ${s}`, answer: '# Q', chat: 'c', sessionId: s, date: '2026-11-24', at: 1 })
    moveResearch(r, listResearch(r).filter(x => x.sessionId === 'filed').map(x => x.id), 'Power')
    const state = researchState(r), ids = (all: boolean) => toOrganize(state, all, id => id === 'local').map(x => x.sessionId).sort()
    assert.deepEqual([ids(false), ids(true)], [['hosted'], ['filed', 'hosted']])
  })

  it('keeps organize busy and problem through a state relist and blocks duplicate runs', async () => {
    const r = root(), item = saveResearch(r, { question: 'Q', answer: '# Q', chat: 'c', sessionId: 's', date: '2026-11-24', at: 1 }).item!
    assert.equal(beginOrganizeResearch(r), true)
    assert.equal(beginOrganizeResearch(r), false)
    assert.equal(researchState(r).researchFolders.busy, true)
    assert.match(organizePrompt(researchState(r)), /"Q"/)
    finishOrganizeResearch(r, 'Smart organize could not sort these reports. Try again.')
    assert.equal(researchState(r).researchFolders.busy, undefined)
    assert.equal(researchState(r).researchFolders.problem, 'Smart organize could not sort these reports. Try again.')
    let calls = 0
    addFolder(r, 'Pinned')
    moveResearch(r, [item.id], 'Pinned')
    await autoFileResearch(r, item, async () => { calls++; return 'Other' })
    assert.equal(calls, 0)
    assert.equal(researchState(r).researchFolders.problem, 'Smart organize could not sort these reports. Try again.')
    undoOrganize(r)
    assert.equal(researchState(r).researchFolders.problem, undefined)
  })

  it('does not override a folder assigned while auto-file is waiting on the model', async () => {
    const r = root(), item = saveResearch(r, { question: 'Q', answer: '# Q', chat: 'c', sessionId: 's', date: '2026-11-24', at: 1 }).item!
    let answer!: (value: string) => void
    const pending = autoFileResearch(r, item, () => new Promise(resolve => { answer = resolve }))
    addFolder(r, 'Pinned')
    moveResearch(r, [item.id], 'Pinned')
    answer('Other')
    await pending
    assert.equal(listResearch(r)[0].folder, 'Pinned')
  })
})
