import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { buildMapping, type Mapping } from '../src/hub/sync-core'
import { inRepo, pair, r, w } from './sync-box'

// Two computers with a clone of the same project each.
const notePair = (n: string) => {
  const { x, bare, a, b } = pair(n)
  const pc = (m: typeof a) => {
    const proj = path.join(m.h, 'proj'), sb = (f: string) => path.join(proj, '.switchboard', f)
    fs.mkdirSync(path.join(proj, '.git'), { recursive: true })
    const map = (notes: ((t: string) => boolean) | undefined = t => !t.includes('sk-test')) => buildMapping({ projects: [{ path: proj, remote: 'git@github.com:o/p.git' }], claudeProjects: m.d.claude, vault: m.d.vault, sbDir: m.d.sb, notes })
    return { h: m.h, proj, sb, backups: m.backups, map, sync: (as = map()) => m.sync(as) }
  }
  return { x, bare, a: pc(a), b: pc(b) }
}
const ROUNDS = '# Design rounds\n\nOne entry per round.\n\n## 2026-01-01, first\n\n- Safe kept.\n'

test('mapping: only change notes and design rounds of a main checkout travel', { skip: process.platform === 'win32' }, () => {
  const { x, a } = notePair('notemap')
  for (const f of ['changes/n.md', 'changes/pic.png', 'changes/.hid.md', 'changes/deep/n.md', 'design-rounds.md', 'autopilot/log.md', 'stages/1/CONTEXT.md']) w(a.sb(f), 'x\n')
  const notes = (m: Mapping) => [...m.list().keys()].filter(k => k.startsWith('notes/')).sort()
  assert.deepEqual(notes(a.map()), ['notes/github.com/o/p/changes/n.md', 'notes/github.com/o/p/design-rounds.md'])
  for (const f of ['notes/github.com/o/p/changes/../../x.md', 'notes/github.com/o/p/.git/changes/x.md', 'notes/github.com/o/p/autopilot/log.md', 'notes/github.com/o/other/changes/n.md', 'notes/github.com/o/p/changes/a\\b\\..\\c.md']) assert.equal(a.map().resolve(f), undefined, f)
  // a project that is not here gets no folder, a worktree none of the notes, and a linked folder is not followed
  fs.renameSync(path.join(a.proj, '.git'), path.join(a.proj, 'git')); w(path.join(a.proj, '.git'), 'gitdir: /x\n')
  assert.deepEqual(notes(a.map()), [])
  fs.rmSync(path.join(a.proj, '.git')); fs.mkdirSync(path.join(a.proj, '.git'))
  fs.renameSync(path.join(a.proj, '.switchboard'), path.join(a.h, 'else')); fs.symlinkSync(path.join(a.h, 'else'), path.join(a.proj, '.switchboard'))
  assert.deepEqual(notes(a.map()), [])
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: change notes and design rounds reach the other computer, edits and deletes too', async () => {
  const { x, a, b } = notePair('notes')
  w(a.sb('changes/one.md'), 'one\n'); w(a.sb('changes/two.md'), 'two\n'); w(a.sb('changes/key.md'), 'sk-test\n'); w(a.sb('design-rounds.md'), ROUNDS)
  w(b.sb('changes/own.md'), 'mine\n')
  assert.deepEqual((await a.sync()).held, ['notes/github.com/o/p/changes/key.md'])
  await b.sync(); await a.sync()
  assert.equal(r(b.sb('changes/one.md')), 'one\n'); assert.equal(r(a.sb('changes/own.md')), 'mine\n')
  assert.equal(r(b.sb('changes/key.md')), undefined)
  assert.equal(r(b.sb('design-rounds.md')), ROUNDS)
  fs.rmSync(b.sb('changes/one.md')); w(b.sb('changes/two.md'), 'two\nmore\n')
  await b.sync(); await a.sync()
  assert.equal(r(a.sb('changes/one.md')), undefined); assert.equal(r(a.sb('changes/two.md')), 'two\nmore\n')
  assert.equal((await a.sync()).committed, false); assert.equal((await b.sync()).committed, false)
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: design rounds added on both computers stay whole, a deleted one stays deleted', async () => {
  const { x, a, b } = notePair('rounds')
  w(a.sb('design-rounds.md'), ROUNDS + '\n## 2026-01-02, old\n\n- Out.\n')
  await a.sync(); await b.sync()
  const line = '- Panel of 30, no formal winner.\n'
  w(a.sb('design-rounds.md'), `${ROUNDS}\n## 2026-01-03, home\n\n- Safe: a list.\n${line}- Safe kept.\n`)
  w(b.sb('design-rounds.md'), `${r(b.sb('design-rounds.md'))}\n## 2026-01-03, files\n\n- Safe: a rail.\n${line}- Explore kept.\n`)
  await a.sync(); await b.sync(); await a.sync()
  const want = `${ROUNDS}\n## 2026-01-03, home\n\n- Safe: a list.\n${line}- Safe kept.\n\n## 2026-01-03, files\n\n- Safe: a rail.\n${line}- Explore kept.\n`
  assert.equal(r(b.sb('design-rounds.md')), want); assert.equal(r(a.sb('design-rounds.md')), want)
  // one entry changed on both: no line is lost
  w(a.sb('design-rounds.md'), want.replace('a list.', 'a long list.')); w(b.sb('design-rounds.md'), want.replace('- Safe kept.\n\n## 2026-01-03, files', '- Safe kept.\n- Next: a grid.\n\n## 2026-01-03, files'))
  await a.sync(); await b.sync(); await a.sync()
  assert.match(r(a.sb('design-rounds.md'))!, /a long list\.[^#]*Next: a grid\./)
  assert.equal(r(a.sb('design-rounds.md')), r(b.sb('design-rounds.md')))
  assert.equal((await b.sync()).committed, false)
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: two computers that both had design rounds before the first sync keep both', async () => {
  const { x, a, b } = notePair('roundsfirst')
  w(a.sb('design-rounds.md'), ROUNDS); w(b.sb('design-rounds.md'), ROUNDS.replace('first', 'other'))
  await a.sync(); await b.sync(); await a.sync()
  assert.equal(r(a.sb('design-rounds.md')), ROUNDS + '\n## 2026-01-01, other\n\n- Safe kept.\n')
  assert.equal(r(b.sb('design-rounds.md')), r(a.sb('design-rounds.md')))
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a project that is away, cloned anew or elsewhere deletes no change note', async () => {
  const { x, bare, a, b } = notePair('noteaway')
  w(a.sb('changes/one.md'), 'one\n')
  await a.sync(); await b.sync()
  const there = () => inRepo(bare).includes('notes/github.com/o/p/changes/one.md')
  fs.rmSync(b.proj, { recursive: true }); await b.sync()
  assert.ok(there()); assert.ok(!fs.existsSync(b.proj))
  // its only note is missing in the new clone
  fs.mkdirSync(path.join(b.proj, '.git'), { recursive: true }); await b.sync()
  assert.ok(there()); assert.equal(r(b.sb('changes/one.md')), 'one\n')
  const moved = path.join(b.h, 'moved'); fs.mkdirSync(path.join(moved, '.git'), { recursive: true }); w(path.join(moved, '.switchboard', 'x'), '')
  await b.sync(buildMapping({ projects: [{ path: moved, remote: 'git@github.com:o/p.git' }], claudeProjects: path.join(b.h, 'claude', 'projects'), vault: path.join(b.h, 'vault'), sbDir: path.join(b.h, 'sb'), notes: () => true }))
  assert.ok(there()); assert.equal(r(path.join(moved, '.switchboard', 'changes', 'one.md')), 'one\n')
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a project cloned anew where a note was written before the sync deletes none', async () => {
  for (const [first, again] of [['design-rounds.md', 'design-rounds.md'], ['changes/1.md', 'changes/1.md'], ['design-rounds.md', 'autopilot/log.md']]) for (const seen of [true, false]) {
    const { x, a, b } = notePair('noteclone')
    w(a.sb(first), ROUNDS); if (again !== 'autopilot/log.md') for (const n of [2, 3, 4]) w(a.sb(`changes/${n}.md`), `${n}\n`)
    await a.sync(); await b.sync(); await b.sync()
    fs.rmSync(b.proj, { recursive: true }); if (seen) await b.sync()
    fs.mkdirSync(path.join(b.proj, '.git'), { recursive: true }); w(b.sb(again), '## new\n\n- One.\n')
    await b.sync(); await a.sync()
    for (const c of [a, b]) {
      assert.match(r(c.sb(first))!, /- Safe kept\./, first)
      if (again === first) { assert.match(r(c.sb(first))!, /- One\./); for (const n of [2, 3, 4]) assert.equal(r(c.sb(`changes/${n}.md`)), `${n}\n`) }
    }
    fs.rmSync(x, { recursive: true, force: true })
  }
})

test('runSync: a project deleted or cloned again while the sync runs loses no note', async () => {
  for (const again of [false, true]) {
    const { x, bare, a, b } = notePair('notemid')
    for (const n of [1, 2, 3]) w(a.sb(`changes/${n}.md`), `${n}\n`)
    w(a.sb('design-rounds.md'), ROUNDS)
    await a.sync(); await b.sync(); await b.sync(); w(a.sb('changes/4.md'), '4\n'); await a.sync()
    const before = inRepo(bare), map = b.map(), list = map.list
    map.list = () => { const l = list(); fs.rmSync(b.proj, { recursive: true }); if (again) { fs.mkdirSync(path.join(b.proj, '.git'), { recursive: true }); w(b.sb('design-rounds.md'), '## new\n') } return l }
    await assert.rejects(b.sync(map), /changed during the sync/)
    assert.deepEqual(inRepo(bare), before); assert.equal(fs.existsSync(b.proj), again)
    if (!again) fs.mkdirSync(path.join(b.proj, '.git'), { recursive: true })
    await b.sync(); await a.sync()
    for (const c of [a, b]) { assert.match(r(c.sb('design-rounds.md'))!, /- Safe kept/); for (const n of [1, 2, 3]) assert.equal(r(c.sb(`changes/${n}.md`)), `${n}\n`) }
    fs.rmSync(x, { recursive: true, force: true })
  }
})

test('runSync: a first sync whose push fails brings no old note back and doubles no round', { skip: process.platform === 'win32' }, async () => {
  const { x, bare, a, b } = notePair('notepush'), hook = path.join(bare, 'hooks', 'pre-receive')
  w(a.sb('changes/1.md'), 'keep\nold\n'); w(a.sb('changes/2.md'), '2\n'); w(a.sb('design-rounds.md'), ROUNDS); await a.sync()
  w(b.sb('design-rounds.md'), ROUNDS.replace('- Safe kept.', '- Explore kept.')); w(b.sb('changes/own.md'), 'own\n')
  w(hook, '#!/bin/sh\nexit 1\n'); fs.chmodSync(hook, 0o755)
  await assert.rejects(b.sync()); await assert.rejects(b.sync()); fs.rmSync(hook)
  w(b.sb('changes/1.md'), 'keep\nnew\n'); fs.rmSync(b.sb('changes/2.md'))
  await b.sync(); await a.sync()
  for (const c of [a, b]) {
    assert.equal(r(c.sb('changes/1.md')), 'keep\nnew\n'); assert.equal(r(c.sb('changes/2.md')), undefined)
    const t = r(c.sb('design-rounds.md'))!
    assert.equal(t.split('Safe kept').length, 2); assert.equal(t.split('Explore kept').length, 2)
  }
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: code blocks added to one round on both computers keep the later rounds apart', async () => {
  const { x, a, b } = notePair('roundcode'), later = (n: string) => `\n## ${n}\n\n- Panel.\n- ${n} kept.\n`
  w(a.sb('design-rounds.md'), ROUNDS); await a.sync(); await b.sync()
  w(a.sb('design-rounds.md'), ROUNDS + '\n```\na\n```\n'); w(b.sb('design-rounds.md'), ROUNDS + '\n```npm test```\n\n```\nb\n```\n')
  await a.sync(); await b.sync(); await a.sync()
  w(a.sb('design-rounds.md'), r(a.sb('design-rounds.md')) + later('one')); w(b.sb('design-rounds.md'), r(b.sb('design-rounds.md')) + later('two'))
  await a.sync(); await b.sync(); await a.sync()
  const t = r(a.sb('design-rounds.md'))!
  assert.ok(t.includes(later('one').trimEnd()) && t.includes(later('two').trimEnd()), t)
  assert.equal(r(b.sb('design-rounds.md')), t)
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a round of 0.21.316 or 0.21.324, which know no change notes, undoes nothing in them', async () => {
  for (const old of [316, 324]) {
    const { x, bare, a, b } = notePair('noteold')
    w(a.sb('changes/one.md'), 'keep\nold\n'); w(a.sb('changes/two.md'), 'two\n')
    await a.sync(); await b.sync(); await b.sync()
    w(a.sb('changes/one.md'), 'keep\nnew\n'); fs.rmSync(a.sb('changes/two.md')); await a.sync()
    // 0.21.316 takes a hash of every file in the repo, 0.21.324 carries those it had; both move lastCommit and drop what they do not know from newer.
    const at = path.join(x, 'old'), state = path.join(b.h, 'state.json'), s = JSON.parse(r(state)!)
    execFileSync('git', ['clone', '-q', '-c', 'core.autocrlf=false', bare, at])
    const lastCommit = execFileSync('git', ['-C', at, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    const all = Object.fromEntries(inRepo(bare).map(f => [f, createHash('sha1').update(fs.readFileSync(path.join(at, f))).digest('hex')]))
    w(state, JSON.stringify(old === 316 ? { ...s, lastCommit, files: all } : { ...s, lastCommit, at: Object.fromEntries(Object.keys(s.files).map(f => [f, s.lastCommit])), newer: { lastCommit, files: {}, at: {} } }))
    await b.sync(); await a.sync()
    for (const c of [a, b]) { assert.equal(r(c.sb('changes/one.md')), 'keep\nnew\n', String(old)); assert.equal(r(c.sb('changes/two.md')), undefined, String(old)) }
    // one that has notes off leaves them where they are
    await b.sync(b.map(null as never)); await a.sync()
    assert.equal(r(a.sb('changes/one.md')), 'keep\nnew\n')
    fs.rmSync(x, { recursive: true, force: true })
  }
})

test('runSync: rounds of one name and a heading in a code block stay whole', async () => {
  const { x, a, b } = notePair('roundname')
  w(a.sb('design-rounds.md'), ROUNDS); await a.sync(); await b.sync()
  const one = '## 2026-02-01\n\n- Home page.\n- Safe kept.\n', two = '## 2026-02-01\n\n- Files page.\n- Safe kept.\n\n```\n## Title\n```\n'
  w(a.sb('design-rounds.md'), `${ROUNDS}\n${one}`); w(b.sb('design-rounds.md'), `${ROUNDS}\n${two}`)
  await a.sync(); await b.sync(); await a.sync()
  for (const c of [a, b]) assert.equal(r(c.sb('design-rounds.md')), `${ROUNDS}\n${one}\n${two}`)
  // one line changed there, another here: neither old line comes back
  w(a.sb('design-rounds.md'), `${ROUNDS.replace('Safe kept', 'Explore kept')}\n${one}\n${two}`); w(b.sb('design-rounds.md'), `${ROUNDS.replace('- Safe', '- Panel of 30.\n- Safe')}\n${one}\n${two}`)
  await a.sync(); await b.sync(); await a.sync()
  const got = r(a.sb('design-rounds.md'))!
  assert.equal(r(b.sb('design-rounds.md')), got)
  assert.match(got, /## 2026-01-01, first\n\n- Explore kept\.\n- Panel of 30\.\n\n## 2026-02-01/)
  assert.equal((await b.sync()).committed, false)
  fs.rmSync(x, { recursive: true, force: true })
})
