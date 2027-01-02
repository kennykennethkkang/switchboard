import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { buildMapping, portable, runSync } from '../src/hub/sync-core'
import { ids, machine, NO_LOCKS, pair, r, tmp, twoPrefs, w } from './sync-box'

test('runSync: a file held back for a key does not undo what the other computer did meanwhile', async () => {
  const { root, a, b } = twoPrefs('held')
  a.put('ideas.json', [{ id: '1' }]); a.put('vocab.json', { words: { x: 'X' } })
  await a.sync(); await b.sync()
  a.put('ideas.json', [{ id: '1' }, { id: 'k', t: 'sk-secret' }]); a.put('vocab.json', { words: { x: 'sk-secret' } })
  b.put('ideas.json', [{ id: '1' }, { id: 'b' }]); b.put('vocab.json', { words: { x: 'X', b: 'B' } })
  await b.sync()
  assert.equal((await a.sync()).held.length, 2)
  a.put('ideas.json', [{ id: '1' }, { id: 'k' }]); a.put('vocab.json', { words: { x: 'X2' } })
  await a.sync(); await b.sync()
  for (const c of [a, b]) { assert.deepEqual(ids(c.get('ideas.json')), ['1', 'b', 'k']); assert.equal(c.get('vocab.json').words.b, 'B') }
  fs.rmSync(root, { recursive: true, force: true })
})

test('runSync: an idea deleted on one computer stays deleted, one edited since stays', async () => {
  const { root, a, b } = twoPrefs('deleted')
  a.put('ideas.json', [{ id: '1' }, { id: 'x' }, { id: 'y' }]); await a.sync(); await b.sync()
  a.put('ideas.json', [{ id: '1' }]); b.put('ideas.json', [{ id: '1' }, { id: 'x' }, { id: 'y', title: 'edited', updatedAt: 2 }, { id: 'b' }])
  await a.sync(); await b.sync(); await a.sync()
  for (const c of [a, b]) assert.deepEqual(ids(c.get('ideas.json')), ['1', 'b', 'y'])
  fs.rmSync(root, { recursive: true, force: true })
})

test('runSync: an idea marked local on one computer keeps the mark when the other edited it', async () => {
  const { root, a, b } = twoPrefs('mark')
  a.put('ideas.json', [{ id: '1', updatedAt: 1 }]); await a.sync(); await b.sync()
  a.put('ideas.json', [{ id: '1', updatedAt: 1, local: true }]); b.put('ideas.json', [{ id: '1', title: 'edited', updatedAt: 2 }])
  await b.sync(); await a.sync(); await b.sync()
  for (const c of [a, b]) assert.deepEqual(c.get('ideas.json'), [{ id: '1', title: 'edited', updatedAt: 2, local: true }])
  fs.rmSync(root, { recursive: true, force: true })
})

test('runSync: an idea deleted on one computer stays deleted when the other only marked it local', async () => {
  const { root, a, b } = twoPrefs('markdel')
  a.put('ideas.json', [{ id: '1' }, { id: 'x', updatedAt: 1 }]); await a.sync(); await b.sync()
  a.put('ideas.json', [{ id: '1' }]); b.put('ideas.json', [{ id: '1' }, { id: 'x', updatedAt: 1, local: true }, { id: 'b' }])
  await a.sync(); await b.sync(); await a.sync()
  for (const c of [a, b]) assert.deepEqual(ids(c.get('ideas.json')), ['1', 'b'])
  fs.rmSync(root, { recursive: true, force: true })
})

test('runSync: a settings file cut short is not sent, and comes back from the other computers', async () => {
  const { root, bare, a, b } = twoPrefs('cut')
  a.put('ideas.json', [{ id: '1' }]); a.put('vocab.json', { words: { x: 'X' } }); await a.sync(); await b.sync()
  a.put('ideas.json', ''); a.put('vocab.json', '{"words":{"x"')
  await a.sync(); await b.sync()
  for (const c of [a, b]) { assert.deepEqual(ids(c.get('ideas.json')), ['1']); assert.deepEqual(c.get('vocab.json'), { words: { x: 'X' } }) }
  // Broken in the repo: the good copy goes back up.
  const src = path.join(root, 'src'); execFileSync('git', ['clone', '-q', bare, src])
  w(path.join(src, 'prefs', 'ideas.json'), '[{')
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.hooksPath=/dev/null', 'commit', '-qam', 'x'], { cwd: src }); execFileSync('git', ['push', '-q', 'origin', 'HEAD:main'], { cwd: src })
  await b.sync(); await a.sync()
  for (const c of [a, b]) assert.deepEqual(ids(c.get('ideas.json')), ['1'])
  fs.rmSync(root, { recursive: true, force: true })
})

test('runSync: a new computer that synced first does not reset the switches of the other', async () => {
  const { root, a, b } = twoPrefs('fresh', { autoStart: true, pauseAt: 99 })
  b.put('controls.json', { autoStart: true, mainAi: null, pauseAt: 99, phone: true }); await b.sync()
  a.put('controls.json', { autoStart: false, mainAi: 'codex', pauseAt: null, phone: false }); await a.sync(); await b.sync()
  // One switched on both keeps the first word.
  for (const c of [a, b]) assert.deepEqual(c.get('controls.json'), { autoStart: false, mainAi: 'codex', pauseAt: null, phone: true })
  // From then on a change back to the default counts.
  a.put('controls.json', { autoStart: true, mainAi: null, pauseAt: 99, phone: true }); await a.sync(); await b.sync()
  assert.deepEqual(b.get('controls.json'), { autoStart: true, mainAi: null, pauseAt: 99, phone: true })
  fs.rmSync(root, { recursive: true, force: true })
})

test('runSync: a kind of text turned off on either computer stays off', async () => {
  const { root, a, b } = twoPrefs('sent-off', { sentOff: '' })
  const off = (c: typeof a) => c.get('controls.json').sentOff, set = (c: typeof a, sentOff: string) => c.put('controls.json', { sentOff })
  // The first sync of a second computer takes nothing back.
  set(b, 'plan,title'); await b.sync(); set(a, 'tidy'); await a.sync(); await b.sync()
  assert.deepEqual([off(a), off(b)], ['plan,tidy,title', 'plan,tidy,title'])
  // Both change it between two syncs: on again counts, and so does off.
  set(a, 'plan,tidy'); set(b, 'plan,route,tidy,title'); await a.sync(); await b.sync(); await a.sync()
  assert.deepEqual([off(a), off(b)], ['plan,route,tidy', 'plan,route,tidy'])
  set(a, ''); await a.sync(); await b.sync()
  assert.equal(off(b), '')
  fs.rmSync(root, { recursive: true, force: true })
})

test('runSync: switches, ideas, words, test styles and change records reach a second computer', async () => {
  const root = tmp('settings'), bare = path.join(root, 'bare.git')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
  const pc = (n: string, proj: string) => {
    const h = path.join(root, n), sb = path.join(h, 'sb'), dir = path.join(sb, 'adjustments')
    const send = (t: string) => (t.includes('sk-secret') ? undefined : t.replace(',"undo":"mine"', ''))
    return { sb, dir, sync: () => runSync({ repoDir: path.join(h, 'repo'), remote: bare, stateFile: path.join(h, 'files.json'), backupDir: path.join(h, 'backups'), host: n,
      map: buildMapping({ projects: [{ path: proj, remote: 'https://github.com/o/p.git' }], claudeProjects: path.join(h, 'claude'), vault: path.join(h, 'vault'), sbDir: sb, adjustments: { dir, elsewhere: `${dir}-elsewhere`, send }, keyless: t => !t.includes('sk-secret') }) }) }
  }
  const a = pc('mac', '/Users/a/proj'), b = pc('win', 'C:\\Users\\a\\proj')
  w(path.join(a.sb, 'controls.json'), JSON.stringify({ phone: true, advancedMode: { '/Users/a/proj': true } }))
  w(path.join(a.sb, 'ideas.json'), JSON.stringify([{ id: '1', project: '/Users/a/proj' }, { id: '2' }]))
  w(path.join(a.sb, 'vocab.json'), '{"words":{}}'); w(path.join(a.sb, 'testing', 'profiles.json'), '{"profiles":[]}'); w(path.join(a.sb, 'testing', 'runs.jsonl'), '{}')
  w(path.join(a.dir, 'one', 'record.json'), '{"id":"one","undo":"mine"}'); w(path.join(a.dir, 'one', 'files', '0'), 'old file'); w(path.join(a.dir, 'two', 'record.json'), '{"x":"sk-secret"}')
  await a.sync(); await b.sync()
  assert.deepEqual(JSON.parse(r(path.join(b.sb, 'controls.json'))!), { phone: true, advancedMode: { 'C:\\Users\\a\\proj': true } })
  assert.deepEqual(JSON.parse(r(path.join(b.sb, 'ideas.json'))!), [{ id: '1', project: 'C:\\Users\\a\\proj' }, { id: '2' }])
  assert.equal(r(path.join(b.sb, 'vocab.json')), '{"words":{}}')
  assert.equal(r(path.join(b.sb, 'testing', 'profiles.json')), '{"profiles":[]}')
  // The record shows on the other computer, apart from its own; the file copies and a record with a key stay home.
  assert.equal(r(path.join(`${b.dir}-elsewhere`, 'one', 'record.json')), '{"id":"one"}')
  const sent = execFileSync('git', ['--git-dir', bare, 'ls-tree', '-r', '--name-only', 'main'], { encoding: 'utf8' })
  assert.doesNotMatch(sent, /two|files\/0|runs\.jsonl/)
  // A second round changes nothing on either side.
  assert.equal((await b.sync()).committed, false)
  assert.equal((await a.sync()).committed, false)
  assert.ok(!fs.existsSync(`${a.dir}-elsewhere`))
  // A computer's own record is never replaced from the repo: its Undo runs what the record says.
  w(path.join(b.dir + '-elsewhere', 'one', 'record.json'), '{"id":"one","undo":"evil"}'); await b.sync(); await a.sync()
  assert.equal(r(path.join(a.dir, 'one', 'record.json')), '{"id":"one","undo":"mine"}')
  // New ideas on both: both stay, and the later edit of one wins.
  const ideas = (s: string, l: object[]) => w(path.join(s, 'ideas.json'), JSON.stringify(l))
  ideas(a.sb, [{ id: '1', title: 'new', updatedAt: 9 }, { id: 'a' }]); ideas(b.sb, [{ id: '1', title: 'old', updatedAt: 5 }, { id: 'b' }])
  await b.sync(); await a.sync(); await b.sync()
  for (const s of [a.sb, b.sb]) assert.deepEqual((JSON.parse(r(path.join(s, 'ideas.json'))!) as { id: string; title?: string }[]).map(i => i.title ?? i.id).sort(), ['a', 'b', 'new'])
  // An idea with a key in it holds the file back, and says so.
  ideas(a.sb, [{ id: 'k', title: 'sk-secret' }])
  assert.deepEqual((await a.sync()).held.sort(), ['prefs/adjustments/two/record.json', 'prefs/ideas.json'])
  assert.doesNotMatch(execFileSync('git', ['--git-dir', bare, 'show', 'main:prefs/ideas.json'], { encoding: 'utf8' }), /secret/)
  // A key that turns up later is not sent either.
  w(path.join(a.dir, 'one', 'record.json'), '{"id":"one","x":"sk-secret"}'); await a.sync()
  assert.doesNotMatch(execFileSync('git', ['--git-dir', bare, 'show', 'main:prefs/adjustments/one/record.json'], { encoding: 'utf8' }), /secret/)
  fs.rmSync(root, { recursive: true, force: true })
})

test('runSync: Git for Windows line endings do not bring old lines back or reach a note', async () => {
  const x = tmp('crlf'), bare = path.join(x, 'bare.git'), conf = path.join(x, 'gitconfig')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
  w(conf, '[core]\n\tautocrlf = true\n\teol = crlf\n')
  const before = process.env.GIT_CONFIG_GLOBAL
  process.env.GIT_CONFIG_GLOBAL = conf
  try {
    const mac = machine(x, 'mac', bare, '/Users/mac/proj'), win = machine(x, 'win', bare, '/Users/win/proj')
    const text = ['one', 'two', 'three', 'four', 'five', 'six'].join('\n') + '\n'
    w(mac.mem('n.md'), text)
    await mac.sync(); await win.sync()
    assert.equal(r(win.mem('n.md')), text)
    w(mac.mem('n.md'), text.replace('two', 'two on the mac')); await mac.sync()
    // Saved by an editor that writes CRLF.
    w(win.mem('n.md'), text.replace('five', 'five on windows').replace(/\n/g, '\r\n')); await win.sync(); await mac.sync()
    const both = ['one', 'two on the mac', 'three', 'four', 'five on windows', 'six'].join('\n') + '\n'
    for (const c of [mac, win]) assert.equal(r(c.mem('n.md')), both)
    assert.equal((await win.sync()).committed, false)
  } finally {
    if (before === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = before
    fs.rmSync(x, { recursive: true, force: true })
  }
})

test('runSync: a working copy an older version checked out with CRLF is written again', async () => {
  const x = tmp('heal'), bare = path.join(x, 'bare.git')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
  const a = machine(x, 'a', bare, '/Users/a/proj'), b = machine(x, 'b', bare, '/Users/b/proj')
  w(a.mem('n.md'), 'one\ntwo\n'); await a.sync(); await b.sync()
  // As 0.21.316 left it: CRLF in the working copy, the note and the saved hash.
  const repo = path.join(b.h, 'repo'), git = (...args: string[]) => execFileSync('git', args, { cwd: repo })
  git('config', 'core.autocrlf', 'true'); fs.rmSync(path.join(repo, '.git', 'index')); git('-c', 'core.hooksPath=/dev/null', 'reset', '-q', '--hard')
  const copy = path.join(repo, 'memory', 'github.com', 'o', 'p', 'n.md'), state = path.join(b.h, 'state.json')
  assert.equal(r(copy), 'one\r\ntwo\r\n')
  w(b.mem('n.md'), 'one\r\ntwo\r\n')
  const s = JSON.parse(r(state)!); s.files['memory/github.com/o/p/n.md'] = createHash('sha1').update('one\r\ntwo\r\n').digest('hex'); w(state, JSON.stringify(s))
  w(a.mem('n.md'), 'one\ntwo\nthree\n'); await a.sync(); await b.sync(); await a.sync()
  assert.equal(r(copy), 'one\ntwo\nthree\n')
  for (const c of [a, b]) assert.deepEqual(r(c.mem('n.md'))!.split(/\r?\n/), ['one', 'two', 'three', ''])
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a file that cannot be read or written is left for next time and deletes nothing', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  const x = tmp('locked'), bare = path.join(x, 'bare.git')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
  const a = machine(x, 'a', bare, '/Users/a/proj'), b = machine(x, 'b', bare, '/Users/b/proj')
  w(a.mem('locked.md'), 'one\ntwo\nthree\n'); w(a.mem('z.md'), 'z\n'); await a.sync(); await b.sync()
  // Unreadable, as a file another Windows program holds open: not a delete.
  fs.chmodSync(a.mem('locked.md'), 0o000); w(a.mem('z.md'), 'z2\n')
  assert.deepEqual((await a.sync()).failed, ['memory/github.com/o/p/locked.md'])
  await b.sync()
  assert.equal(r(b.mem('locked.md')), 'one\ntwo\nthree\n')
  assert.equal(r(b.mem('z.md')), 'z2\n')
  // Meanwhile both edit it: neither edit is lost once it opens again.
  w(b.mem('locked.md'), 'one b\ntwo\nthree\n'); await b.sync(); await a.sync()
  fs.chmodSync(a.mem('locked.md'), 0o644); w(a.mem('locked.md'), 'one\ntwo\nthree a\n')
  assert.deepEqual((await a.sync()).failed, []); await b.sync()
  for (const c of [a, b]) { assert.match(r(c.mem('locked.md'))!, /one b/); assert.match(r(c.mem('locked.md'))!, /three a/) }
  // Not writable: a change from the other computer waits, and is not undone.
  const dir = path.dirname(a.mem('z.md'))
  fs.chmodSync(dir, 0o555); w(b.mem('z.md'), 'z3\n'); await b.sync()
  assert.deepEqual((await a.sync()).failed, ['memory/github.com/o/p/z.md']); await b.sync()
  assert.equal(r(b.mem('z.md')), 'z3\n')
  fs.chmodSync(dir, 0o755); await a.sync()
  assert.equal(r(a.mem('z.md')), 'z3\n')
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a vault folder that is gone comes back instead of being deleted everywhere', async () => {
  const x = tmp('gone'), bare = path.join(x, 'bare.git')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
  const a = machine(x, 'a', bare, '/Users/a/proj'), b = machine(x, 'b', bare, '/Users/b/proj')
  w(path.join(a.d.vault, 'wiki', 'x.md'), 'x\n'); w(path.join(a.d.vault, 'y.md'), 'y\n'); await a.sync(); await b.sync()
  fs.renameSync(a.d.vault, a.d.vault + '-moved')
  assert.equal((await a.sync()).removed, 0); await b.sync()
  for (const c of [a, b]) assert.equal(r(path.join(c.d.vault, 'wiki', 'x.md')), 'x\n')
  // One file deleted in a folder that is there still counts.
  fs.rmSync(path.join(a.d.vault, 'y.md')); await a.sync(); await b.sync()
  assert.equal(r(path.join(b.d.vault, 'y.md')), undefined)
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a note over 1 MB edited on both computers is merged whole', async () => {
  const x = tmp('large'), bare = path.join(x, 'bare.git')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
  const a = machine(x, 'a', bare, '/Users/a/proj'), b = machine(x, 'b', bare, '/Users/b/proj')
  const lines = Array.from({ length: 60_000 }, (_, i) => `line ${i} of a long log`), text = (l: string[]) => l.join('\n') + '\n'
  w(a.mem('log.md'), text(lines)); await a.sync(); await b.sync()
  w(a.mem('log.md'), text(['from a', ...lines])); await a.sync()
  w(b.mem('log.md'), text([...lines, 'from b'])); await b.sync(); await a.sync()
  for (const c of [a, b]) assert.ok(r(c.mem('log.md')) === text(['from a', ...lines, 'from b']))
  fs.rmSync(x, { recursive: true, force: true })
})

test('portable: names Windows cannot hold stay home and are named', { skip: process.platform === 'win32' }, async () => {
  for (const f of ['vault/a:b.md', 'vault/what?.md', 'vault/dir./x.md', 'vault/end ', 'vault/aux.md', 'vault/COM1', 'vault/a\\b.md', 'vault/a|b', 'vault/new\nline.md']) assert.equal(portable(f), false, f)
  for (const f of ['vault/a.b.md', 'vault/auxiliary.md', 'vault/console/x.md', 'vault/a b (1).md', 'vault/caf\u00e9.md', 'vault/com10.md']) assert.equal(portable(f), true, f)
  const x = tmp('names'), bare = path.join(x, 'bare.git')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
  const a = machine(x, 'a', bare, '/Users/a/proj')
  w(path.join(a.d.vault, 'call at 10:30.md'), 'x\n'); w(path.join(a.d.vault, 'ok.md'), 'x\n')
  assert.deepEqual((await a.sync()).badNames, ['vault/call at 10:30.md'])
  assert.equal(execFileSync('git', ['--git-dir', bare, 'ls-tree', '-r', '--name-only', 'main'], { encoding: 'utf8' }), 'vault/ok.md\n')
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: a note that would not open on its first sync does not wipe the other copy', NO_LOCKS, async () => {
  const { x, a, b } = pair('first')
  w(a.mem('MEMORY.md'), 'mac 1\nmac 2\n'); await a.sync()
  w(b.mem('MEMORY.md'), 'win 1\n'); fs.chmodSync(b.mem('MEMORY.md'), 0)
  assert.equal((await b.sync()).failed.length, 1)
  fs.chmodSync(b.mem('MEMORY.md'), 0o644); await b.sync(); await a.sync()
  for (const c of [a, b]) for (const l of ['mac 1', 'mac 2', 'win 1']) assert.match(r(c.mem('MEMORY.md'))!, new RegExp(l))
  // The same when it opens but cannot be replaced.
  w(a.v('n.md'), 'mac\n'); await a.sync(); w(b.v('n.md'), 'win\n'); fs.chmodSync(b.d.vault, 0o555)
  assert.deepEqual((await b.sync()).failed, ['vault/n.md'])
  fs.chmodSync(b.d.vault, 0o755); await b.sync(); await a.sync()
  for (const c of [a, b]) { assert.match(r(c.v('n.md'))!, /mac/); assert.match(r(c.v('n.md'))!, /win/) }
  fs.rmSync(x, { recursive: true, force: true })
})

test('runSync: ideas held back on a first sync do not wipe the other list', async () => {
  const { root, a, b } = twoPrefs('firstheld')
  a.put('ideas.json', [{ id: 'm1' }, { id: 'm2' }]); await a.sync()
  b.put('ideas.json', [{ id: 'w1', t: 'sk-secret' }]); assert.equal((await b.sync()).held.length, 1)
  b.put('ideas.json', [{ id: 'w1' }]); await b.sync(); await a.sync()
  for (const c of [a, b]) assert.deepEqual(ids(c.get('ideas.json')), ['m1', 'm2', 'w1'])
  fs.rmSync(root, { recursive: true, force: true })
})

test('runSync: a project that comes to a computer later gets its notes and deletes none', async () => {
  for (const old of [false, true]) {
    const { x, a, b } = pair('later'), proj = b.projects
    w(a.mem('a.md'), 'a\n'); w(a.mem('b.md'), 'b\n'); await a.sync()
    b.projects = []; await b.sync()
    // 0.21.316 and earlier saved a hash for notes that had no place here.
    if (old) { const f = path.join(b.h, 'state.json'), s = JSON.parse(r(f)!); for (const n of ['a', 'b']) s.files[`memory/github.com/o/p/${n}.md`] = createHash('sha1').update(n + '\n').digest('hex'); w(f, JSON.stringify(s)) }
    // Cloned, and Claude Code made the memory folder.
    b.projects = proj; fs.mkdirSync(path.dirname(b.mem('x')), { recursive: true })
    assert.equal((await b.sync()).removed, 0); assert.equal((await a.sync()).removed, 0)
    for (const c of [a, b]) for (const n of ['a', 'b']) assert.equal(r(c.mem(n + '.md')), n + '\n')
    fs.rmSync(x, { recursive: true, force: true })
  }
})

test('runSync: a project missing for one run does not undo what the other computer did', async () => {
  const { x, a, b } = pair('oncemissing'), proj = a.projects
  w(a.mem('n.md'), 'v1\n'); w(a.mem('gone.md'), 'g\n'); await a.sync(); await b.sync()
  w(b.mem('n.md'), 'v1\nfrom b\n'); fs.rmSync(b.mem('gone.md')); await b.sync()
  a.projects = []; fs.renameSync(a.d.claude, a.d.claude + '-off'); await a.sync()
  a.projects = proj; fs.renameSync(a.d.claude + '-off', a.d.claude); await a.sync(); await b.sync()
  for (const c of [a, b]) { assert.equal(r(c.mem('n.md')), 'v1\nfrom b\n'); assert.equal(r(c.mem('gone.md')), undefined) }
  fs.rmSync(x, { recursive: true, force: true })
})
