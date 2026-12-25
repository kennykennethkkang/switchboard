/**
 * Handoff chains: which chain each handed-off chat belongs to, kept in chains.json.
 */
import { describe, it, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { spawn } from 'child_process'
import { archiveRow, backAgain, dueForHandoff, goneRow, idleHandedOff, matchCodexStarts, readArchive, readChains, recordArchive, recordChain, removeArchive, withChains } from '../src/hub/chains'

/** Another window: holds file's lock until 50 ms after go(), then writes body and lets go. Resolves once it holds the lock.
 * The hold makes a write that skips the wait lose. Slow the clock first: withLock gives up after 100 ms. */
async function otherWindow(file: string, body: string) {
  const lock = `${file}.lock`, go = `${file}.go`
  const child = spawn(process.execPath, ['-e', `const fs=require('fs');const [l,f,b,g]=process.argv.slice(1);fs.writeFileSync(l,'x',{flag:'wx'});const i=setInterval(()=>{if(!fs.existsSync(g))return;clearInterval(i);setTimeout(()=>{fs.writeFileSync(f,b);fs.rmSync(l)},50)},1)`, lock, file, body, go])
  while (!fs.existsSync(lock)) await new Promise(r => setTimeout(r, 5))
  return { exited: new Promise(r => child.on('exit', r)), go: () => fs.writeFileSync(go, '') }
}

/** withLock's 100 ms limit reads Date.now, and a busy Mac can hold a child up for longer. At a hundredth of the speed it waits up to 10 s. */
function slowClock(t: TestContext) {
  const real = Date.now, start = real()
  t.mock.method(Date, 'now', () => start + (real() - start) / 100)
}

describe('chains', () => {
  it('waits for another window\'s write instead of losing it', async t => {
    slowClock(t)
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chains-')), 'chains.json')
    const { exited: done, go } = await otherWindow(file, JSON.stringify({ a: 'A' }))
    go()
    recordChain('b', 'B', file)
    await done
    assert.deepEqual(readChains(file), { a: 'A', b: 'B' })
    const archive = path.join(path.dirname(file), 'archive.json')
    const row = (id: string) => ({ sessionId: id, name: id, origin: id, version: 1, cwd: '/x', project: 'x', archivedAt: 1, ai: 'claude' as const })
    const { exited: other, go: go2 } = await otherWindow(archive, JSON.stringify([row('a')]))
    go2()
    recordArchive(row('b'), archive)
    await other
    assert.deepEqual(readArchive(archive).map(r => r.sessionId), ['a', 'b'])
  })

  it('records each old chat under its chain and reads them back', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chains-')), 'chains.json')
    assert.deepEqual(readChains(file), {})
    recordChain('a', 'Armasu · continued', file)
    recordChain('b', 'Armasu · continued', file)
    assert.deepEqual(readChains(file), { a: 'Armasu · continued', b: 'Armasu · continued' })
    fs.writeFileSync(file, '[1]')
    assert.deepEqual(readChains(file), {})
  })

  it('puts a row in the chain its name says, else the one it was recorded in', () => {
    const rows = [{ sessionId: 'a', name: 'Fix closet' }, { sessionId: 'b', name: 'Armasu · continued · 2' }, { sessionId: 'c' }, { sessionId: 'd', name: 'Fix closet v2' }]
    assert.deepEqual(withChains(rows, { a: 'Fix closet' }).map(r => r.chain), ['Fix closet', 'Armasu · continued', undefined, 'Fix closet'])
  })

  it('hands off a recent full Codex chat in this window once', () => {
    const now = 1_000_000_000
    const row = (sessionId: string, o: object) => ({ pid: 0, sessionId, cwd: '/u/Armasu/app', link: '', live: true, why: [], ai: 'codex' as const, fill: 0.95, updatedAt: now - 60_000, ...o })
    const chats = [row('due', {}), row('low', { fill: 0.5 }), row('old', { updatedAt: now - 3_600_000 }), row('done', {}), row('else', { cwd: '/u/other' }), row('claude', { ai: 'claude' })]
    assert.deepEqual(dueForHandoff(chats, new Set(['done']), '/u/Armasu', now).map(c => c.sessionId), ['due'])
  })

  it('leaves a full local Nemotron chat to Codex, which compacts it, until it is over its window', () => {
    const now = 1_000_000_000
    const row = (nemotron?: string) => ({ pid: 0, sessionId: nemotron ?? 'codex', cwd: '/u/Armasu', link: '', live: true, why: [], ai: 'codex' as const, fill: 0.95, updatedAt: now - 1000, nemotron })
    assert.deepEqual(dueForHandoff([row(), row('nvidia:nemotron-a'), row('local:nemotron-b:e2b')], new Set(), '/u/Armasu', now).map(c => c.sessionId), ['codex', 'nvidia:nemotron-a'])
    assert.equal(dueForHandoff([{ ...row('local:nemotron-b:e2b'), fill: 1 }], new Set(), '/u/Armasu', now).length, 1)
  })

  it('waits while a full Codex chat still has an open turn, for at most 30 minutes', () => {
    const now = 1_000_000_000
    const busy = { pid: 0, sessionId: 'busy', cwd: '/u/Armasu', link: '', live: true, why: [], ai: 'codex' as const, fill: 0.95, updatedAt: now - 1000, status: 'busy' }
    const since = new Map<string, number>()
    assert.deepEqual(dueForHandoff([busy], new Set(), '/u/Armasu', now, since), [])
    assert.equal(since.get('busy'), now)
    assert.deepEqual(dueForHandoff([{ ...busy, updatedAt: now + 29 * 60_000 }], new Set(), '/u/Armasu', now + 29 * 60_000, since), [])
    assert.deepEqual(dueForHandoff([{ ...busy, updatedAt: now + 30 * 60_000 }], new Set(), '/u/Armasu', now + 30 * 60_000, since).length, 1)
    assert.deepEqual(dueForHandoff([{ ...busy, status: 'idle' }], new Set(), '/u/Armasu', now).length, 1)
  })

  it('archives each closed chat once, newest last, and reads back only well formed rows', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'archive-')), 'archive.json')
    assert.deepEqual(readArchive(file), [])
    const row = { sessionId: 'a', ai: 'claude' as const, name: 'Fix login redirect', origin: 'Fix login redirect', version: 1, cwd: '/u/Armasu', project: 'Armasu', note: '/h/1.md', archivedAt: 10 }
    recordArchive(row, file)
    recordArchive({ ...row, sessionId: 'b', name: 'Fix login redirect v2', version: 2, archivedAt: 20 }, file)
    recordArchive({ ...row, archivedAt: 30 }, file)
    assert.deepEqual(readArchive(file).map(r => [r.sessionId, r.archivedAt]), [['b', 20], ['a', 30]])
    fs.writeFileSync(file, JSON.stringify([{ sessionId: 'x' }, row, 'junk']))
    assert.deepEqual(readArchive(file), [row])
    fs.writeFileSync(file, '{')
    assert.deepEqual(readArchive(file), [])
  })

  it('closes a handed-off Codex chat only after its turn ended and two quiet minutes, never when unsure', () => {
    const now = 1_000_000_000
    const row = (sessionId: string, updatedAt: number, status?: string) => ({ pid: 0, sessionId, cwd: '/u/Armasu', link: '', live: true, why: [], ai: 'codex' as const, updatedAt, status })
    // A five-minute gap mid-turn (reasoning, then a tool call) is still busy.
    const chats = [row('idle', now - 121_000, 'idle'), row('fresh', now - 30_000, 'idle'), row('midturn', now - 300_000, 'busy'), row('unknown', now - 600_000), row('other', now - 600_000, 'idle')]
    assert.deepEqual(idleHandedOff(chats, new Set(['idle', 'fresh', 'midturn', 'unknown']), now).map(c => c.sessionId), ['idle'])
  })

  it('backs up an unreadable archive before writing over it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archive-bad-'))
    const file = path.join(dir, 'archive.json')
    fs.writeFileSync(file, '[{"sessionId":"a",')
    const row = { sessionId: 'z', ai: 'claude' as const, name: 'n', origin: 'n', version: 1, cwd: '/u', project: 'u', archivedAt: 1 }
    recordArchive(row, file)
    const bad = fs.readdirSync(dir).filter(n => n.startsWith('archive.json.bad-'))
    assert.equal(bad.length, 1)
    assert.equal(fs.readFileSync(path.join(dir, bad[0]), 'utf8'), '[{"sessionId":"a",')
    assert.deepEqual(readArchive(file).map(r => r.sessionId), ['z'])
  })

  it('keeps the approval when a handoff archives the chat again; a new approval wins', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'archive-approved-')), 'archive.json')
    const row = { sessionId: 'a', ai: 'claude' as const, name: 'n', origin: 'n', version: 1, cwd: '/u', project: 'u', archivedAt: 1 }
    const doneCheck = { verified: true }, report = { done: ['x'], left: [] }
    recordArchive({ ...row, approvedAt: 5, commit: 'feat: x', doneCheck, report }, file)
    recordArchive({ ...row, note: '/n.md', archivedAt: 9 }, file)
    assert.deepEqual(readArchive(file), [{ ...row, note: '/n.md', archivedAt: 9, approvedAt: 5, commit: 'feat: x', doneCheck, report, sentBack: 0 }])
    recordArchive({ ...row, approvedAt: 12, commit: 'feat: y' }, file)
    assert.deepEqual(readArchive(file).map(r => [r.approvedAt, r.commit]), [[12, 'feat: y']])
    recordArchive({ ...row, approvedAt: 15 }, file)
    assert.deepEqual(readArchive(file), [{ ...row, approvedAt: 15, sentBack: 0 }])
  })

  it('keeps an approval another window is writing while the handoff waits', async t => {
    slowClock(t)
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'archive-race-')), 'archive.json')
    const row = { sessionId: 'a', ai: 'claude' as const, name: 'n', origin: 'n', version: 1, cwd: '/u', project: 'u', archivedAt: 1 }
    const { exited, go } = await otherWindow(file, JSON.stringify([{ ...row, approvedAt: 5 }]))
    go()
    recordArchive({ ...row, archivedAt: 9 }, file)
    await exited
    assert.deepEqual(readArchive(file), [{ ...row, archivedAt: 9, approvedAt: 5, sentBack: 0 }])
  })

  it('counts a Send back once when another window archives the chat first', async t => {
    slowClock(t)
    const { recordSentBack } = await import('../src/hub/chains')
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'archive-sent-')), 'archive.json'), sent = path.join(path.dirname(file), 'sent-back.json')
    const row = { sessionId: 'a', ai: 'claude' as const, name: 'n', origin: 'n', version: 1, cwd: '/u', project: 'u', archivedAt: 1 }
    recordSentBack('a', 100, file)
    // The other window folds the count onto its row and clears the pending entry before it lets go.
    const child = spawn(process.execPath, ['-e', `const fs=require('fs');const [l,f,b,s]=process.argv.slice(1);fs.writeFileSync(l,'x',{flag:'wx'});setTimeout(()=>{fs.writeFileSync(f,b);fs.writeFileSync(s,'{}');fs.rmSync(l)},60)`, `${file}.lock`, file, JSON.stringify([{ ...row, sentBack: 1, sentBackAt: 100 }]), sent])
    while (!fs.existsSync(`${file}.lock`)) await new Promise(r => setTimeout(r, 1))
    recordArchive({ ...row, archivedAt: 9 }, file)
    await new Promise(r => child.on('exit', r))
    assert.equal(readArchive(file)[0].sentBack, 1)
  })

  it('keeps a pending Send back when the archive cannot be saved', async () => {
    const { recordSentBack } = await import('../src/hub/chains')
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'archive-full-')), 'archive.json')
    const row = { sessionId: 'a', ai: 'claude' as const, name: 'n', origin: 'n', version: 1, cwd: '/u', project: 'u', archivedAt: 1 }
    recordSentBack('a', 100, file)
    // A folder in its place fails the save.
    fs.mkdirSync(file)
    assert.throws(() => recordArchive(row, file))
    fs.rmdirSync(file)
    recordArchive(row, file)
    assert.equal(readArchive(file)[0].sentBack, 1)
  })

  it('takes a resumed chat out of the archive', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'archive-rm-')), 'archive.json')
    const row = { sessionId: 'a', ai: 'claude' as const, name: 'n', origin: 'n', version: 1, cwd: '/u', project: 'u', archivedAt: 1 }
    recordArchive(row, file)
    recordArchive({ ...row, sessionId: 'b' }, file)
    assert.equal(removeArchive('a', file), true)
    assert.deepEqual(readArchive(file).map(r => r.sessionId), ['b'])
    assert.equal(removeArchive('nope', file), false)
  })

  it('ties a Codex terminal to its session only when exactly one new rollout fits', () => {
    const row = (sessionId: string, cwd: string, name: string, updatedAt: number) => ({ pid: 0, sessionId, cwd, name, link: '', live: true, why: [], ai: 'codex' as const, updatedAt })
    const starts = [{ key: 't1', cwd: '/u/a', name: 'Fix login', at: 100 }, { key: 't2', cwd: '/u/a', name: 'Same', at: 100 }]
    const chats = [row('s-old', '/u/a', 'Fix login', 50), row('s1', '/u/a', 'Fix login', 150), row('s2', '/u/a', 'Same', 150), row('s3', '/u/a', 'Same', 160), row('s4', '/u/b', 'Fix login', 150)]
    assert.deepEqual([...matchCodexStarts(starts, chats, new Set())], [['t1', 's1']])
    assert.deepEqual([...matchCodexStarts(starts, chats, new Set(['s1']))], [])
  })

  const at = Date.UTC(2026, 11, 22), v7 = (ms: number, end: string) => ms.toString(16).padStart(12, '0').replace(/^(.{8})/, '$1-') + '-7000-8000-00000000000' + end
  const same = (sessionId: string, updatedAt = at + 9000, cwd = '/u/a') => ({ pid: 0, sessionId, cwd, name: 'Same', link: '', live: true, why: [], ai: 'codex' as const, updatedAt })

  it('two starts with the same message never swap, whichever Codex is up first', () => {
    const starts = [{ key: 't1', cwd: '/u/a', name: 'Same', at }, { key: 't2', cwd: '/u/a', name: 'Same', at: at + 100 }]
    const a = same(v7(at + 2000, 'a')), b = same(v7(at + 3000, 'b'))
    assert.deepEqual([...matchCodexStarts(starts, [a], new Set())], [])
    assert.deepEqual([...matchCodexStarts(starts, [b, a], new Set())], [])
    // The first was up before the second terminal opened: each has one fit.
    const later = [starts[0], { ...starts[1], at: at + 2500 }]
    assert.deepEqual([...matchCodexStarts(later, [a], new Set())], [['t1', a.sessionId]])
    assert.deepEqual([...matchCodexStarts(later.slice(1), [a, b], new Set([a.sessionId]))], [['t2', b.sessionId]])
  })

  it('an older chat with the same message that is still writing never takes a new start', () => {
    const start = [{ key: 't1', cwd: '/u/a', name: 'Same', at }], old = same(v7(at - 60_000, 'c')), fresh = same(v7(at + 2000, 'd'))
    assert.deepEqual([...matchCodexStarts(start, [old], new Set())], [])
    assert.deepEqual([...matchCodexStarts(start, [old, fresh], new Set())], [['t1', fresh.sessionId]])
  })

  it('a folder opened through a link ties by its real path', () => {
    const fresh = same(v7(at + 2000, 'e'), at + 9000, '/real/a')
    assert.deepEqual([...matchCodexStarts([{ key: 't1', cwd: '/u/a', real: '/real/a', name: 'Same', at }], [fresh], new Set())], [['t1', fresh.sessionId]])
  })

  it('ties by the first-message name even when the row shows a title', () => {
    const starts = [{ key: 't1', cwd: '/u/a', name: 'Fix login', at: 100 }]
    const chats = [{ pid: 0, sessionId: 's1', cwd: '/u/a', name: 'Ask for Switchboard details', link: '', live: true, why: [], ai: 'codex' as const, updatedAt: 150 }]
    assert.deepEqual([...matchCodexStarts(starts, chats, new Set())], [])
    assert.deepEqual([...matchCodexStarts(starts, chats, new Set(), () => 'Fix login')], [['t1', 's1']])
  })

  it('makes an archive row from a chat, and brings an ended one back once it runs again', () => {
    const a = archiveRow({ sessionId: 's1', name: 'Fix login v3', cwd: '/u/switchboard' }, 5, true, 1000)
    assert.deepEqual(a, { sessionId: 's1', ai: 'claude', name: 'Fix login v3', origin: 'Fix login', version: 3, cwd: '/u/switchboard', project: 'switchboard', startedAt: 5, archivedAt: 1000, ended: true })
    assert.equal(archiveRow({ sessionId: 's2', cwd: '/u/x', ai: 'codex' }).name, 'x')
    assert.equal(archiveRow({ sessionId: 's2', cwd: '/u/x', ai: 'codex', nemotron: 'local:nemotron-x' }).nemotron, 'local:nemotron-x')
    assert.equal(archiveRow({ sessionId: 's4', cwd: '/u/x', costUsd: 1.5 }).costUsd, 1.5)
    assert.equal(archiveRow({ sessionId: 's6', cwd: '/u/x', costUsd: 0 }).costUsd, 0)
    assert.equal('costUsd' in archiveRow({ sessionId: 's5', cwd: '/u/x' }), false)
    const mine = archiveRow({ sessionId: 's3', cwd: '/u/x' }, undefined, false, 1000)
    const chat = (id: string, updatedAt: number, live = true) => ({ pid: 1, sessionId: id, cwd: '/u/x', link: '', live, why: [], updatedAt })
    // Exit writes just after SessionEnd do not count; Kenneth's own archive rows stay until he brings them back.
    assert.deepEqual(backAgain([a, mine], [chat('s1', 30_000), chat('s3', 900_000)]), [])
    assert.deepEqual(backAgain([a, mine], [chat('s1', 900_000, false)]), [])
    assert.deepEqual(backAgain([a, mine], [chat('s1', 900_000)]), ['s1'])
  })
})

describe('goneRow', () => {
  const chat = (live: boolean) => ({ pid: 9, sessionId: 's1', name: 'Fix it', cwd: '/r/app', link: '', live, why: [] })
  const progress = [{ sessionId: 's1', cwd: '/r/app', startedAt: 5 }]
  it('archives a chat whose process is gone as ended', () => {
    const r = goneRow({ chats: [chat(false)], progress, archive: [] }, 's1', 100)
    assert.deepEqual([r?.sessionId, r?.ended, r?.startedAt, r?.archivedAt, r?.name], ['s1', true, 5, 100, 'Fix it'])
  })
  it('archives a progress-only chat with no session row', () => {
    assert.equal(goneRow({ chats: [], progress, archive: [] }, 's1')?.cwd, '/r/app')
  })
  it('leaves a live chat, one with a dead twin row, and an archived one', () => {
    assert.equal(goneRow({ chats: [chat(true)], progress, archive: [] }, 's1'), undefined)
    assert.equal(goneRow({ chats: [chat(false), chat(true)], progress, archive: [] }, 's1'), undefined)
    assert.equal(goneRow({ chats: [chat(false)], progress, archive: [archiveRow(chat(false))] }, 's1'), undefined)
  })
  it('has nothing for an unknown id', () => {
    assert.equal(goneRow({ chats: [], progress: [], archive: [] }, 'nope'), undefined)
  })
})

it('trendOf counts yesterday against the day before and the same weekday last week', async () => {
  const { trendOf } = await import('../src/hub/chains')
  const now = new Date(2026, 10, 14, 9).getTime()
  const at = (daysAgo: number, h = 12) => new Date(2026, 10, 14 - daysAgo, h).getTime()
  const row = (daysAgo: number, extra: object = {}) => ({ sessionId: `s${Math.random()}`, ai: 'claude', name: 'n', origin: 'n', version: 1, cwd: '/x', project: 'x', archivedAt: at(daysAgo), ...extra })
  const rows = [
    row(1, { approvedAt: at(1), costUsd: 2 }), row(1, { approvedAt: at(1), costUsd: 1 }), row(1), row(1, { ended: true }),
    row(2, { approvedAt: at(2) }),
    row(8, { approvedAt: at(8) }), row(8), row(8),
  ] as never
  const t = trendOf(rows, now)
  assert.equal(t.day, '2026-11-13')
  assert.deepEqual(t.chats, { value: 4, vsDay: 3, vsWeek: 1 })
  assert.deepEqual(t.approved, { value: 2, vsDay: 1, vsWeek: 1 })
  assert.deepEqual(t.sentBack, { value: 1, vsDay: 1, vsWeek: -1 })
  assert.equal(t.costUsd.value, 3)
  const none = trendOf([], now)
  assert.deepEqual(none.chats, { value: 0 })
})

describe('sent back', () => {
  const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sentback-'))
  const base = { sessionId: 's1', ai: 'claude' as const, name: 'n', origin: 'n', version: 1, cwd: '/x', project: 'x', archivedAt: 5 }
  it('a recorded send back lands on the archive row; rows without one get a count of 0', async () => {
    const { recordSentBack } = await import('../src/hub/chains')
    const file = path.join(dir(), 'archive.json')
    recordSentBack('s1', 100, file)
    recordSentBack('s1', 200, file)
    recordArchive(base, file)
    recordArchive({ ...base, sessionId: 's2' }, file)
    const [a, b] = readArchive(file)
    assert.equal(a.sentBack, 2)
    assert.equal(a.sentBackAt, 200)
    assert.equal(b.sentBack, 0)
    assert.equal(b.sentBackAt, undefined)
  })
  it('skips an event key it already holds for the session', async () => {
    const { recordSentBack } = await import('../src/hub/chains')
    const file = path.join(dir(), 'archive.json')
    recordSentBack('s1', 100, file, 'call-1')
    recordSentBack('s1', 110, file, 'call-1')
    recordSentBack('s1', 200, file, 'call-2')
    recordSentBack('s1', 300, file)
    recordSentBack('s1', 310, file)
    recordArchive(base, file)
    assert.equal(readArchive(file)[0].sentBack, 4)
  })
  it('drops the pending entry once the row holds it, and keeps a later re-archive total', async () => {
    const { recordSentBack } = await import('../src/hub/chains')
    const file = path.join(dir(), 'archive.json')
    recordSentBack('s1', 100, file, 'a')
    recordArchive(base, file)
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(path.dirname(file), 'sent-back.json'), 'utf8')), {})
    recordSentBack('s1', 200, file, 'b')
    recordArchive(base, file)
    assert.equal(readArchive(file)[0].sentBack, 2)
  })
  it('forgets entries older than 90 days', async () => {
    const { recordSentBack } = await import('../src/hub/chains')
    const file = path.join(dir(), 'archive.json')
    recordSentBack('old', 1, file, 'a')
    recordSentBack('new', 100 * 86_400_000, file, 'b')
    const all = JSON.parse(fs.readFileSync(path.join(path.dirname(file), 'sent-back.json'), 'utf8'))
    assert.deepEqual(Object.keys(all), ['new'])
  })
  it('trendOf counts by sentBackAt; rows with no sentBack field keep the old inference', async () => {
    const { trendOf } = await import('../src/hub/chains')
    const now = new Date(2026, 10, 14, 9).getTime()
    const at = (d: number) => new Date(2026, 10, 14 - d, 12).getTime()
    const row = (extra: object) => ({ ...base, sessionId: `s${Math.random()}`, archivedAt: at(1), ...extra })
    const t = trendOf([
      row({ sentBack: 1, sentBackAt: at(1) }),
      row({ sentBack: 0 }),
      row({ sentBack: 0, ended: true }),
      row({}),
      row({ approvedAt: at(1), sentBack: 1, sentBackAt: at(1) }),
    ] as never, now)
    assert.equal(t.sentBack.value, 3)
  })
})
