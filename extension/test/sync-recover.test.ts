import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { buildMapping, runSync } from '../src/hub/sync-core'
import { ids, inRepo, machine, NO_LOCKS, pair, r, tmp, twoPrefs, w } from './sync-box'

test('runSync: a missing folder that comes back in parts deletes nothing', NO_LOCKS, async () => {
  const names = ['a', 'b', 'c', 'd', 'e', 'f'].map(n => n + '.md')
  // The disk is full after two files, or the window closes there.
  for (const code of ['ENOSPC', undefined]) {
    const { x, a, b } = pair('parts')
    for (const n of names) w(a.v(n), n + '\n')
    await a.sync(); await b.sync()
    fs.renameSync(a.d.vault, a.d.vault + '-moved')
    const was = fs.writeFileSync; let n = 0
    const cut = ((f: fs.PathOrFileDescriptor, ...rest: [string | NodeJS.ArrayBufferView]) => {
      if (String(f).startsWith(a.d.vault + path.sep) && ++n > 2) throw Object.assign(new Error('cut'), code ? { code, path: String(f) } : {})
      return was(f, ...rest)
    }) as typeof fs.writeFileSync
    const real = require('fs') as { writeFileSync: typeof fs.writeFileSync }
    real.writeFileSync = cut
    try { await a.sync().catch(() => undefined) } finally { real.writeFileSync = was }
    assert.ok(n > 2)
    assert.equal((await a.sync()).removed, 0); assert.equal((await b.sync()).removed, 0)
    for (const c of [a, b]) assert.deepEqual(fs.readdirSync(c.d.vault).sort(), names)
    fs.rmSync(x, { recursive: true, force: true })
  }
})

test('runSync: a vault made anew and still empty is filled, not emptied everywhere', async () => {
  const { x, a, b } = pair('anew')
  w(a.v('1.md'), '1\n'); w(a.v('2.md'), '2\n'); await a.sync(); await b.sync()
  fs.rmSync(a.d.vault, { recursive: true }); fs.mkdirSync(a.d.vault)
  assert.equal((await a.sync()).removed, 0); await b.sync()
  for (const c of [a, b]) assert.deepEqual(fs.readdirSync(c.d.vault).sort(), ['1.md', '2.md'])
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: ideas an older version held back keep the ideas of the other computer', async () => {
  const { root, bare, a, b } = twoPrefs('upheld')
  a.put('ideas.json', [{ id: '1' }]); await a.sync(); await b.sync()
  const f = path.join(a.h, 'files.json'), had = JSON.parse(r(f)!)
  b.put('ideas.json', [{ id: '1' }, { id: 'b' }]); await b.sync()
  // As 0.21.316 saved it: the old hash, with the newest commit.
  w(f, JSON.stringify({ ...had, at: undefined, lastCommit: execFileSync('git', ['--git-dir', bare, 'rev-parse', 'main'], { encoding: 'utf8' }).trim() }))
  a.put('ideas.json', [{ id: '1' }, { id: 'a' }]); await a.sync(); await b.sync()
  for (const c of [a, b]) assert.deepEqual(ids(c.get('ideas.json')), ['1', 'a', 'b'])
  fs.rmSync(root, { recursive: true, force: true })
})

test('runSync: a UTF-16 note edited on both computers does not stop the sync', async () => {
  const { x, a, b } = pair('utf16'), u = (t: string) => Buffer.from('\ufeff' + t, 'utf16le')
  const put = (c: typeof a, t: string) => { fs.mkdirSync(c.d.vault, { recursive: true }); fs.writeFileSync(c.v('ps.md'), u(t)) }
  put(b, 'one\r\n'); await b.sync(); await a.sync()
  put(b, 'one\r\nwin\r\n'); await b.sync()
  put(a, 'one\r\nmac\r\n'); w(a.v('other.md'), 'new\n'); await a.sync(); await b.sync()
  assert.deepEqual(fs.readFileSync(a.v('ps.md')), u('one\r\nwin\r\n'))
  assert.deepEqual(fs.readFileSync(path.join(a.backups, new Date().toISOString().slice(0, 10), 'vault/ps.md')), u('one\r\nmac\r\n'))
  assert.equal(r(b.v('other.md')), 'new\n')
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: edits waiting on a Windows computer survive the update', async () => {
  const { x, a, b } = pair('waiting'), crlf = (t: string) => t.replace(/\n/g, '\r\n')
  const js = (v: object) => JSON.stringify(v, null, 2) + '\n', groups = (c: typeof a) => path.join(c.d.sb, 'groups.json')
  const start: [string, string][] = [[a.v('n.md'), 'one\ntwo\n'], [a.v('t.txt'), 'one\ntwo\n'], [a.v('board.canvas'), 'one\ntwo\n'], [a.v('gone.md'), 'g\n'], [groups(a), js({ a: 1 })]]
  for (const [f, t] of start) w(f, t)
  await a.sync(); await b.sync()
  // As 0.21.316 left it with core.autocrlf=true: CRLF in the notes, the working copy and the saved hashes.
  const repo = path.join(b.h, 'repo'), git = (...args: string[]) => execFileSync('git', args, { cwd: repo }), state = path.join(b.h, 'state.json'), s = JSON.parse(r(state)!)
  git('config', 'core.autocrlf', 'true'); fs.rmSync(path.join(repo, '.git', 'index')); git('-c', 'core.hooksPath=/dev/null', 'reset', '-q', '--hard')
  for (const rel of Object.keys(s.files)) s.files[rel] = createHash('sha1').update(crlf(r(path.join(repo, rel))!.replace(/\r\n/g, '\n'))).digest('hex')
  w(state, JSON.stringify(s))
  w(b.v('n.md'), crlf('one\ntwo\nwin\n')); w(b.v('t.txt'), crlf('one\ntwo\nwin\n')); w(b.v('board.canvas'), crlf('one\ntwo\n')); w(groups(b), crlf(js({ a: 1, b: 2 }))); fs.rmSync(b.v('gone.md'))
  await b.sync(); await a.sync()
  assert.equal(r(a.v('n.md')), 'one\ntwo\nwin\n'); assert.equal(r(a.v('t.txt')), 'one\ntwo\nwin\n'); assert.equal(r(a.v('board.canvas')), 'one\ntwo\n')
  assert.deepEqual(JSON.parse(r(groups(a))!), { a: 1, b: 2 }); assert.equal(r(a.v('gone.md')), undefined)
  for (const c of [b, a, b]) assert.equal((await c.sync()).committed, false)
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a CRLF note already in the repo merges line by line', async () => {
  const { x, bare, a, b } = pair('crlfbase'), t = ['one', 'two', 'three', 'four', 'five', 'six', ''].join('\r\n')
  const src = path.join(x, 'src'); execFileSync('git', ['init', '-q', '-b', 'main', src]); w(path.join(src, 'vault', 'n.md'), t)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.hooksPath=/dev/null', '-c', 'core.autocrlf=false', ...args], { cwd: src })
  git('add', '-A'); git('commit', '-qm', 'x'); git('push', '-q', bare, 'main')
  await a.sync(); await b.sync()
  w(a.v('n.md'), t.replace('two', 'two A')); await a.sync()
  w(b.v('n.md'), t.replace('five', 'five B')); await b.sync(); await a.sync()
  for (const c of [a, b]) assert.deepEqual(r(c.v('n.md'))!.split(/\r?\n/), ['one', 'two A', 'three', 'four', 'five B', 'six', ''])
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a name Windows cannot hold leaves the repo and stays on its computer', { skip: process.platform === 'win32' }, async () => {
  const { x, bare, a } = pair('oldname'), src = path.join(x, 'src')
  execFileSync('git', ['init', '-q', '-b', 'main', src]); w(path.join(src, 'vault', 'call at 10:30.md'), 'x\n'); w(path.join(src, 'vault', 'ok.md'), 'x\n')
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: src })
  git('add', '-A'); git('commit', '-qm', 'x'); git('push', '-q', bare, 'main')
  w(a.v('call at 10:30.md'), 'x\n')
  assert.deepEqual((await a.sync()).badNames, ['vault/call at 10:30.md'])
  assert.deepEqual(inRepo(bare), ['vault/ok.md']); assert.equal(r(a.v('call at 10:30.md')), 'x\n')
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a merged note that cannot be replaced here does not grow in the repo', NO_LOCKS, async () => {
  const { x, a, b } = pair('grow')
  w(a.v('n.md'), 'a\n-\n'); await a.sync(); await b.sync()
  w(b.v('n.md'), '-\na\nc\n'); await b.sync(); w(a.v('n.md'), 'c\n-\na\n'); fs.chmodSync(a.d.vault, 0o555)
  for (let i = 0; i < 3; i++) assert.equal((await a.sync()).committed, false)
  fs.chmodSync(a.d.vault, 0o755)
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a folder replaced by a file of the same name, and back', async () => {
  const { x, bare, a, b } = pair('swap')
  w(a.v('topic/b.md'), 'x\n'); w(a.v('k.md'), 'k\n'); await a.sync(); await b.sync()
  fs.rmSync(a.v('topic'), { recursive: true }); w(a.v('topic'), 'now a file\n')
  assert.deepEqual((await a.sync()).failed, []); assert.deepEqual((await b.sync()).failed, [])
  assert.deepEqual(inRepo(bare), ['vault/k.md', 'vault/topic']); assert.equal(r(b.v('topic')), 'now a file\n')
  fs.rmSync(a.v('topic')); w(a.v('topic/b.md'), 'y\n')
  assert.deepEqual((await a.sync()).failed, []); assert.deepEqual((await b.sync()).failed, [])
  assert.deepEqual(inRepo(bare), ['vault/k.md', 'vault/topic/b.md']); assert.equal(r(b.v('topic/b.md')), 'y\n')
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a very long name still arrives', async () => {
  const { x, a, b } = pair('long'), f = 'n'.repeat(248) + '.md'
  w(a.v(f), 'x\n'); await a.sync()
  assert.deepEqual((await b.sync()).failed, []); assert.equal(r(b.v(f)), 'x\n')
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a moved vault where one note was written anew still deletes nothing', async () => {
  const { x, a, b } = pair('rewritten'), names = Array.from({ length: 13 }, (_, i) => `n${i}.md`)
  for (const n of names) w(a.v(n), n + '\n')
  await a.sync(); await b.sync()
  fs.renameSync(a.d.vault, a.d.vault + '-moved'); w(a.v('n0.md'), 'a new line\n')
  assert.equal((await a.sync()).removed, 0); await b.sync()
  for (const c of [a, b]) { assert.deepEqual(fs.readdirSync(c.d.vault).sort(), [...names].sort()); assert.equal(r(c.v('n0.md')), 'a new line\nn0.md\n') }
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: every version replaced on one day is kept, each once', async () => {
  const { root, a, b } = twoPrefs('versions'), dir = path.join(b.h, 'backups', new Date().toISOString().slice(0, 10), 'prefs')
  a.put('groups.json', '0'); await a.sync(); await b.sync()
  for (const n of ['1', '2']) { a.put('groups.json', n); await a.sync(); b.put('groups.json', `"mine ${n}"`); await b.sync() }
  const kept = fs.readdirSync(dir).sort().map(f => r(path.join(dir, f)))
  for (const v of ['"mine 1"', '"mine 2"']) assert.equal(kept.filter(k => k === v).length, 1, v)
  fs.rmSync(root, { recursive: true, force: true })
})

test('runSync: a folder that cannot be opened is not a folder that is gone', NO_LOCKS, async () => {
  const { x, a, b } = pair('shut')
  for (const n of ['a.md', 'b.md']) w(a.v(n), 'one\ntwo\n')
  await a.sync(); await b.sync()
  fs.chmodSync(a.d.vault, 0); w(b.v('a.md'), 'two\n'); fs.rmSync(b.v('b.md')); await b.sync(); await a.sync()
  fs.chmodSync(a.d.vault, 0o755); await a.sync(); await b.sync()
  for (const c of [a, b]) { assert.equal(r(c.v('a.md')), 'two\n'); assert.equal(r(c.v('b.md')), undefined) }
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a project renamed with its notes brings no deleted line back', async () => {
  const { x, a, b } = pair('renamed')
  w(a.mem('n.md'), 'one\ntwo\n'); w(a.mem('k.md'), 'k\n'); await a.sync(); await b.sync()
  w(b.mem('n.md'), 'two\n'); fs.rmSync(b.mem('k.md')); await b.sync()
  a.projects = [{ path: '/Users/a/renamed', remote: 'git@github.com:o/p.git' }]
  fs.renameSync(path.join(a.d.claude, '-Users-a-proj'), path.join(a.d.claude, '-Users-a-renamed'))
  await a.sync(); await b.sync()
  const at = (f: string) => path.join(a.d.claude, '-Users-a-renamed', 'memory', f)
  assert.deepEqual([r(at('n.md')), r(at('k.md')), r(b.mem('n.md')), r(b.mem('k.md'))], ['two\n', undefined, 'two\n', undefined])
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a deep folder replaced by a file, and a file the global gitignore names, both arrive', async () => {
  const { x, bare, a, b } = pair('deep'), conf = path.join(x, 'gitconfig'), before = process.env.GIT_CONFIG_GLOBAL
  w(path.join(x, 'ignore'), '*.log.md\n'); w(conf, `[core]\n\texcludesFile = ${path.join(x, 'ignore').replace(/\\/g, '/')}\n`)
  process.env.GIT_CONFIG_GLOBAL = conf
  try {
    w(a.v('t/x/y/b.md'), 'b\n'); w(a.v('day.log.md'), 'd\n'); await a.sync(); await b.sync()
    assert.equal(r(b.v('day.log.md')), 'd\n')
    fs.rmSync(a.v('t'), { recursive: true }); w(a.v('t'), 'file\n'); await a.sync()
    assert.deepEqual((await b.sync()).failed, []); assert.equal(r(b.v('t')), 'file\n')
    assert.deepEqual(inRepo(bare), ['vault/day.log.md', 'vault/t'])
  } finally {
    if (before === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = before
    fs.rmSync(x, { recursive: true, force: true })
  }
})

const skillPcs = (name: string) => {
  const x = tmp(name), bare = path.join(x, 'bare.git')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
  const pc = (n: string) => {
    const h = path.join(x, n), dir = path.join(h, 'skills')
    return { h, s: (f: string) => path.join(dir, f), dir, sync: () => runSync({ repoDir: path.join(h, 'repo'), remote: bare, stateFile: path.join(h, 'files.json'), backupDir: path.join(h, 'backups'), host: n,
      map: buildMapping({ projects: [], claudeProjects: path.join(h, 'claude'), vault: path.join(h, 'vault'), sbDir: path.join(h, 'sb'), skills: { dir, kit: ['aar'], keyless: t => !t.includes('sk-secret') } }) }) }
  }
  return { x, bare, pc, a: pc('a'), b: pc('b') }
}

test('runSync: a skill no installer has reaches the other computer, whole and by itself', async () => {
  const { x, bare, a, b } = skillPcs('skills'), png = Buffer.from([0x89, 0x50, 0xff, 0xfe, 0x00, 0x80, 0x0d, 0x0a, 0xc3])
  w(a.s('mine/SKILL.md'), 'one\ntwo\n'); w(a.s('mine/scripts/run.py'), '#!/usr/bin/env python3\n'); fs.writeFileSync(a.s('mine/pic.png'), png); w(a.s('mine/key.txt'), 'sk-secret')
  // Set up has the first; the rest is made on the spot or not a skill.
  for (const f of ['aar/SKILL.md', 'mine/node_modules/x/index.js', 'mine/__pycache__/run.pyc', 'mine/scripts/run.test.mjs', '.trash/old/SKILL.md', 'loose.md']) w(a.s(f), 'x\n')
  assert.deepEqual((await a.sync()).held, ['skills/mine/key.txt']); await b.sync()
  assert.deepEqual(inRepo(bare), ['skills/mine/SKILL.md', 'skills/mine/pic.png', 'skills/mine/scripts/run.py'])
  assert.deepEqual(fs.readFileSync(b.s('mine/pic.png')), png)
  if (process.platform !== 'win32') assert.deepEqual(['scripts/run.py', 'SKILL.md'].map(f => fs.statSync(b.s(`mine/${f}`)).mode & 0o111), [0o111, 0])
  // Edited on both: two versions of a skill are not mixed line by line.
  w(a.s('mine/SKILL.md'), 'one a\ntwo\n'); await a.sync(); w(b.s('mine/SKILL.md'), 'one b\ntwo\n'); await b.sync()
  assert.equal(r(b.s('mine/SKILL.md')), 'one a\ntwo\n')
  // Deleted here goes there too, the last one as well: the folder is still there for Set up's.
  fs.rmSync(a.s('mine'), { recursive: true }); await a.sync(); await b.sync()
  assert.equal(r(b.s('mine/SKILL.md')), undefined)
  // All of several gone at once: the folder was moved or made anew, and Set up put only its own back.
  for (const n of ['one', 'two']) w(a.s(`${n}/SKILL.md`), n)
  await a.sync(); await b.sync(); for (const n of ['one', 'two']) fs.rmSync(b.s(n), { recursive: true })
  await b.sync(); await a.sync()
  for (const c of [a, b]) assert.equal(r(c.s('one/SKILL.md')), 'one')
  // Most of many gone: moved too, with one put back since.
  for (let i = 0; i < 6; i++) w(a.s(`many${i}/SKILL.md`), 'x')
  await a.sync(); await b.sync(); for (let i = 1; i < 6; i++) fs.rmSync(b.s(`many${i}`), { recursive: true }); for (const n of ['one', 'two']) fs.rmSync(b.s(n), { recursive: true })
  await b.sync(); await a.sync()
  for (const c of [a, b]) assert.equal(r(c.s('many5/SKILL.md')), 'x')
  // The one still there was edited: that goes out as ever.
  for (let i = 1; i < 6; i++) fs.rmSync(b.s(`many${i}`), { recursive: true }); for (const n of ['one', 'two']) fs.rmSync(b.s(n), { recursive: true })
  w(b.s('many0/SKILL.md'), 'y'); await b.sync(); await a.sync()
  for (const c of [a, b]) assert.deepEqual(['many0', 'many5'].map(n => r(c.s(`${n}/SKILL.md`))), ['y', 'x'])
  // One of Set up's under another case is the same folder on a Mac and on Windows.
  const m = buildMapping({ projects: [], claudeProjects: x, vault: x, sbDir: x, skills: { dir: a.dir, kit: ['aar'], keyless: () => true } })
  for (const rel of ['skills/AAR/SKILL.md', 'skills/../x/SKILL.md', 'skills/SKILL.md', 'skills/new/../aar/SKILL.md']) assert.equal(m.resolve(rel), undefined, rel)
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a skill deleted on one computer and edited on the other comes back whole', async () => {
  const { x, a, b } = skillPcs('half')
  w(a.s('mine/SKILL.md'), 'one'); w(a.s('mine/run.py'), 'x'); w(a.s('other/SKILL.md'), 'o'); await a.sync(); await b.sync()
  const whole = (t: string) => { for (const c of [a, b]) assert.deepEqual(['SKILL.md', 'run.py'].map(f => r(c.s(`mine/${f}`))), [t, 'x']) }
  fs.rmSync(a.s('mine'), { recursive: true }); await a.sync(); w(b.s('mine/SKILL.md'), 'two'); await b.sync(); await a.sync(); whole('two')
  w(a.s('mine/SKILL.md'), 'three'); await a.sync(); fs.rmSync(b.s('mine'), { recursive: true }); await b.sync(); await a.sync(); whole('three')
  fs.rmSync(b.s('mine'), { recursive: true }); await b.sync(); await a.sync()
  for (const c of [a, b]) assert.deepEqual(['mine/SKILL.md', 'mine/run.py', 'other/SKILL.md'].map(f => r(c.s(f))), [undefined, undefined, 'o'])
  // A file that stays here for its key does not bring the skill back.
  w(a.s('kept/SKILL.md'), 'k'); w(a.s('kept/key.txt'), 'sk-secret'); await a.sync(); await b.sync(); fs.rmSync(b.s('kept'), { recursive: true }); await b.sync(); await a.sync(); await b.sync()
  assert.deepEqual([r(a.s('kept/SKILL.md')), r(a.s('kept/key.txt')), r(b.s('kept/SKILL.md'))], [undefined, 'sk-secret', undefined])
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a round of 0.21.316, there or here, deletes no skill and undoes no setting', async () => {
  const { x, bare, pc, a, b } = skillPcs('older'), copy = (m: typeof a) => path.join(m.h, 'sb', 'claude-settings.json')
  const set = (m: typeof a, v: unknown) => w(copy(m), JSON.stringify(v)), skill = (m: typeof a, n: string, t = n) => w(m.s(`${n}/SKILL.md`), t)
  const both = (skills: Record<string, string | undefined>, settings: unknown) => { for (const m of [a, b]) { assert.deepEqual(Object.fromEntries(Object.keys(skills).map(n => [n, r(m.s(`${n}/SKILL.md`))])), skills); assert.deepEqual(JSON.parse(r(copy(m))!), settings) } }
  // It keeps a hash of every file in the repo, whatever it put here.
  const older = (m: typeof a) => {
    const at = fs.mkdtempSync(path.join(x, 'old-')), state = path.join(m.h, 'files.json')
    execFileSync('git', ['clone', '-q', '-c', 'core.autocrlf=false', bare, at])
    w(state, JSON.stringify({ ...JSON.parse(r(state) ?? '{}'), files: Object.fromEntries(inRepo(bare).map(f => [f, createHash('sha1').update(fs.readFileSync(path.join(at, f))).digest('hex')])), lastCommit: execFileSync('git', ['-C', at, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), remote: bare, dirs: {} }))
  }
  for (const n of ['one', 'two', 'three', 'four']) skill(a, n)
  set(a, { model: 'opus', theme: 'dark' }); await a.sync()
  skill(b, 'one', 'b one'); set(b, { model: 'sonnet', theme: null }); older(b); await b.sync(); await a.sync()
  both({ one: 'one', two: 'two', three: 'three', four: 'four' }, { model: 'opus', theme: 'dark' })
  const kept = fs.readdirSync(path.join(b.h, 'backups'), { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('SKILL.md'))
  assert.deepEqual(kept.map(f => r(path.join(b.h, 'backups', f))), ['b one'])
  // In a window that has not reloaded yet: what is done after it still counts.
  skill(b, 'five'); await b.sync(); older(a); skill(a, 'two', 'a two'); fs.rmSync(a.s('three'), { recursive: true }); set(a, { model: 'haiku', theme: 'dark' }); await a.sync(); await b.sync()
  both({ one: 'one', two: 'a two', three: undefined, four: 'four', five: 'five' }, { model: 'haiku', theme: 'dark' })
  // The first to see a repo made anew.
  fs.rmSync(bare, { recursive: true }); execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]); const c = pc('c'); skill(c, 'six'); await c.sync(); older(a); await a.sync(); await b.sync()
  both({ one: 'one', two: 'a two', four: 'four', five: 'five', six: 'six' }, { model: 'haiku', theme: 'dark' })
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a sync with no news starts few gits, and sends a remote that moved where it is now', async () => {
  const { x, bare, a } = pair('few'), log = path.join(x, 'trace')
  w(a.v('n.md'), 'n\n'); await a.sync(); await a.sync()
  const before = process.env.GIT_TRACE
  process.env.GIT_TRACE = log
  try { await a.sync() } finally { if (before === undefined) delete process.env.GIT_TRACE; else process.env.GIT_TRACE = before }
  const ran = [...r(log)!.matchAll(/trace: built-in: git (\S+)/g)].map(m => m[1])
  assert.equal(ran.filter(c => c === 'config').length, 1, ran.join(' '))
  assert.equal(ran.filter(c => c === 'merge-base').length, 1, ran.join(' '))
  assert.ok(!ran.includes('fetch'), ran.join(' '))
  const other = path.join(x, process.platform === 'win32' ? "it's new.git" : "it's \"new\".git"), url = () => execFileSync('git', ['config', '--get-all', 'remote.origin.url'], { cwd: path.join(a.h, 'repo'), encoding: 'utf8' }).trim()
  assert.equal(url(), bare)
  fs.renameSync(bare, other)
  const moved = machine(x, 'a', other, '/Users/a/proj')
  w(a.v('m.md'), 'm\n'); await moved.sync()
  assert.equal(url(), other)
  assert.ok(inRepo(other).includes('vault/m.md'))
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: what a killed git leaves behind does not stop the next run', async () => {
  const { x, a, b } = pair('killed'), git = path.join(a.h, 'repo', '.git'), send = async (t: string) => { w(a.v('n.md'), t); await a.sync(); await b.sync(); assert.equal(r(b.v('n.md')), t) }
  // A repo around it must stay out of this.
  execFileSync('git', ['init', '-q', a.h]); const around = path.join(a.h, '.git', 'config'), was = r(around)
  await send('0\n')
  for (const f of ['index.lock', 'config.lock', 'HEAD.lock', 'refs/heads/main.lock', 'refs/remotes/origin/main.lock']) { w(path.join(git, f), ''); await send(`${f}\n`) }
  w(path.join(git, 'index'), 'DIRC'); await send('index\n')
  w(path.join(git, 'refs/remotes/origin/main'), ''); await send('ref\n')
  w(path.join(git, 'config'), '[core'); await send('config\n')
  fs.rmSync(path.join(git, 'HEAD')); await send('head\n')
  assert.equal(r(around), was)
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: the sync folder deleted by another window halfway is not a delete of the notes', async () => {
  const { x, a, b } = pair('window')
  for (let i = 0; i < 9; i++) w(a.v(`n${i}.md`), `${i}\n`)
  await a.sync(); await b.sync()
  const map = b.map(), drop = () => fs.rmSync(path.join(b.h, 'repo'), { recursive: true, force: true })
  await assert.rejects(b.sync({ ...map, list: () => { drop(); return map.list() } }), /sync folder changed/)
  await b.sync(); await a.sync()
  for (const m of [a, b]) assert.equal(fs.readdirSync(m.d.vault).length, 9)
  // In the middle of a merge: what was written here stays.
  w(a.v('n1.md'), '1\na\n'); await a.sync(); w(b.v('n1.md'), 'b\n1\n')
  await assert.rejects(b.sync({ ...map, list: () => new Map([...map.list()].map(([rel, l]) => [rel, { ...l, send: (t: string) => { if (rel.endsWith('n1.md')) drop(); return t } }])) }))
  assert.equal(r(b.v('n1.md')), 'b\n1\n')
  await b.sync(); await a.sync()
  for (const m of [a, b]) assert.equal(r(m.v('n1.md')), 'b\n1\na\n')
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a line written to a note while it is synced stays', async () => {
  const { x, a, b } = pair('late'), note = (l: string, end = 'end') => `one\n${l}\nthree\nfour\n${end}\n`
  for (const f of ['in.md', 'both.md', 'gone.md']) w(a.v(f), note('two'))
  await a.sync(); await b.sync()
  for (const f of ['in.md', 'both.md']) w(a.v(f), note('two a'))
  fs.rmSync(a.v('gone.md')); await a.sync(); w(b.v('both.md'), note('two', 'end b'))
  // Once per note, right after it was read.
  const map = b.map(), late = new Set<string>()
  const got = await b.sync({ ...map, list: () => new Map([...map.list()].map(([rel, l]) => [rel, { ...l, send: (t: string) => { if (!late.has(rel)) { late.add(rel); fs.appendFileSync(l.abs, 'late\n') } return t } }])) })
  await a.sync(); assert.deepEqual(got.failed, [])
  for (const m of [a, b]) assert.deepEqual(['in.md', 'both.md', 'gone.md'].map(f => r(m.v(f))), [note('two a') + 'late\n', note('two a', 'end b') + 'late\n', note('two') + 'late\n'])
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: Claude settings of a computer that has them win over a new one', async () => {
  const { root, a, b } = twoPrefs('claude')
  b.put('claude-settings.json', { model: null, theme: 'dark', tui: null }); await b.sync()
  a.put('claude-settings.json', { model: 'opus', theme: 'light', tui: 'fullscreen' }); await a.sync(); await b.sync()
  for (const c of [a, b]) assert.deepEqual(c.get('claude-settings.json'), { model: 'opus', theme: 'dark', tui: 'fullscreen' })
  a.put('claude-settings.json', { model: null, theme: 'dark', tui: 'fullscreen' }); await a.sync(); await b.sync()
  assert.equal(b.get('claude-settings.json').model, null)
  // One changed on each computer between two syncs: both stay; the same one on both: the first to sync.
  a.put('claude-settings.json', { model: 'opus', theme: 'dark', tui: 'default' }); await a.sync()
  b.put('claude-settings.json', { model: null, theme: 'light', tui: 'x' }); await b.sync(); await a.sync()
  for (const c of [a, b]) assert.deepEqual(c.get('claude-settings.json'), { model: 'opus', theme: 'light', tui: 'default' })
  fs.rmSync(root, { recursive: true, force: true })
})
