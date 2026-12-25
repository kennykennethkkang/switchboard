import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { codexArgs, CLAUDE_SANDBOX } from './sandbox.mjs'
import { parseScore, runSetup, runScore, discoverTasks, tasksFor, DEFAULT_TASKS, big, splitStale, claude } from './bench.mjs'
import { scoreGroups } from './groups.mjs'

test('codex runs use workspace-write, never the full bypass', () => {
  const a = codexArgs('gpt-x', 'high', '/t/out')
  assert.deepEqual(a.slice(a.indexOf('--sandbox'), a.indexOf('--sandbox') + 2), ['--sandbox', 'workspace-write'])
  assert.ok(!a.includes('--dangerously-bypass-approvals-and-sandbox'))
  assert.ok(a.includes('--dangerously-bypass-hook-trust'))
})

test('claude runs sandbox Bash and keep edits to the cwd', () => {
  assert.equal(CLAUDE_SANDBOX[CLAUDE_SANDBOX.indexOf('--permission-mode') + 1], 'acceptEdits')
  const s = JSON.parse(CLAUDE_SANDBOX[CLAUDE_SANDBOX.indexOf('--settings') + 1]).sandbox
  assert.equal(s.enabled, true)
  assert.equal(s.autoAllowBashIfSandboxed, true)
  assert.ok(!CLAUDE_SANDBOX.includes('bypassPermissions'))
})

const mkdirs = (...names) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-test-'))
  for (const n of names) fs.mkdirSync(path.join(root, n), { recursive: true })
  return root
}

test('parseScore takes the last line with pass and total', () => {
  assert.deepEqual(parseScore('noise\n{"pass":1,"total":2}\nmore\n{"pass":3,"total":4}\n'), { pass: 3, total: 4 })
  assert.equal(parseScore('{"x":1}\nhello'), null)
  assert.equal(parseScore(''), null)
})

test('discoverTasks lists folders that have hidden/', () => {
  const root = mkdirs('a/hidden', 'b/ws', 'c/hidden')
  fs.writeFileSync(path.join(root, 'stray.txt'), 'x')
  assert.deepEqual(discoverTasks(root), ['a', 'c'])
})

test('tasksFor: engineer gets every hidden task in --tasks-dir, narrowed by --tasks', () => {
  const root = mkdirs('a/hidden', 'b/ws', 'c/hidden')
  assert.deepEqual(tasksFor({ role: 'engineer', dir: root }), ['a', 'c'])
  assert.deepEqual(tasksFor({ role: 'engineer', dir: root, only: ['c', 'zz'] }), ['c'])
  assert.deepEqual(tasksFor({ role: 'qa', dir: root }), [])
})

test('tasksFor: default folder keeps the fixed engineer list', () => {
  const t = tasksFor({ role: 'engineer', dir: DEFAULT_TASKS })
  assert.ok(t.includes('t8') && t.includes('p1'))
  assert.deepEqual(tasksFor({ role: 'qa', dir: DEFAULT_TASKS }), ['q1', 'q2', 'q3', 'q4', 'q5'])
  assert.deepEqual(tasksFor({ role: 'designer', dir: DEFAULT_TASKS }), ['d1', 'd2', 'd3'])
})

test('big: every task in a --tasks-dir is a project task, the default folder only p*, d2 and d3', () => {
  const dir = mkdirs()
  assert.equal(big('h1', dir), true)
  assert.equal(big('t8', DEFAULT_TASKS), false)
  assert.equal(big('d1', DEFAULT_TASKS), false)
  assert.equal(big('p1', DEFAULT_TASKS), true)
  assert.equal(big('d2', DEFAULT_TASKS), true)
})

test('runScore returns the pass and total the script prints', async () => {
  const task = mkdirs()
  fs.writeFileSync(path.join(task, 'score.mjs'), 'console.log("ran");\nconsole.log(JSON.stringify({ pass: 3, total: 4 }));\n')
  assert.deepEqual(await runScore(task, mkdirs()), { pass: 3, total: 4 })
})

test('runScore throws when the script prints no JSON line', async () => {
  const task = mkdirs()
  fs.writeFileSync(path.join(task, 'score.mjs'), 'console.log("no json here");\n')
  await assert.rejects(runScore(task, mkdirs()), /no JSON line/)
})

test('runSetup runs setup.mjs with the run dir, and reports a failure', async () => {
  const task = mkdirs(), run = mkdirs()
  assert.equal(await runSetup(task, run), '')
  fs.writeFileSync(path.join(task, 'setup.mjs'), 'import fs from "node:fs";\nfs.writeFileSync(process.argv[2] + "/marker", "ok");\n')
  assert.equal(await runSetup(task, run), '')
  assert.equal(fs.readFileSync(path.join(run, 'marker'), 'utf8'), 'ok')
  fs.writeFileSync(path.join(task, 'setup.mjs'), 'process.exit(2)\n')
  assert.match(await runSetup(task, run), /exit 2/)
})

test('splitStale drops rows an alias scored on its old model, keeps the rest', () => {
  const row = (id, model, used) => ({ id, model, used })
  const rows = [row('a', 'opus', 'claude-opus-5-5'), row('b', 'opus@xhigh', 'claude-opus-5-5'), row('c', 'opus', 'claude-haiku-5-5,claude-opus-5-6'),
    row('d', 'haiku', 'claude-haiku-5-5'), row('e', 'codex:gpt-x@high', ''), row('f', 'opus', '')]
  const { keep, stale } = splitStale(rows, { opus: 'claude-opus-5-6' })
  assert.deepEqual(stale.map(r => r.id), ['a', 'b'])
  assert.deepEqual(keep.map(r => r.id), ['c', 'd', 'e', 'f'])
  assert.equal(splitStale(rows, {}).stale.length, 0)
})

test('scoreGroups: a group needs every case, and an endless loop costs only its own group', () => {
  const root = mkdirs('.')
  fs.writeFileSync(path.join(root, 'h.test.mjs'), `import test from 'node:test'
test('[a] one', () => {}); test('[a] two', () => {})
test('[b] one', () => {}); test('[b] two', () => { throw new Error('x') })
test('[loop] one', () => { for (;;); })
test('[short] one', () => {})`)
  const { pass, total, failed } = scoreGroups(root, 'h.test.mjs', { a: 2, b: 2, loop: 1, short: 2 }, 3000)
  assert.deepEqual({ pass, total, failed }, { pass: 1, total: 4, failed: ['b', 'loop', 'short'] })
})

// a stand-in claude that never ends, with a child in its own process group like the real one's Bash calls, and one whose shell has ended
const hung = (script = root => `perl -e 'setpgrp(0, 0); exec "sleep", "300"' &\na=$!\n(perl -e 'setpgrp(0, 0); exec "sleep", "300"' & echo $! > "${root}/lost")\necho "$$ $a $(cat "${root}/lost")" > "${root}/pids"\nwait\n`) => {
  const root = mkdirs('bin', 'tasks/t1/ws', 'tasks/t1/hidden', 'agents')
  fs.writeFileSync(path.join(root, 'bin', 'claude'), `#!/bin/sh\n${script(root)}`, { mode: 0o755 })
  return { root, env: { ...process.env, NODE_TEST_CONTEXT: undefined, PATH: `${path.join(root, 'bin')}:${process.env.PATH}` }, pids: () => fs.readFileSync(path.join(root, 'pids'), 'utf8').trim().split(' ').map(Number) }
}
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
const until = async (ok, ms = 10e3) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await new Promise(r => setTimeout(r, 50)); return ok() }

test('a hung agent run is stopped at its timeout, children too', { timeout: 40e3, skip: process.platform === 'win32' }, async t => {
  const h = hung()
  t.mock.method(os, 'loadavg', () => [0, 0, 0])
  const PATH = process.env.PATH
  process.env.PATH = h.env.PATH
  t.after(() => { process.env.PATH = PATH; for (const p of h.pids()) try { process.kill(p, 'SIGKILL') } catch {} })
  const mine = spawn('sleep', ['300'], { cwd: h.root })
  t.after(() => mine.kill())
  const d = await claude(['-p', 'x'], h.root, 6000)
  assert.ok(alive(mine.pid) && mine.signalCode === null)
  assert.match(d.result, /timed out after 6s/)
  assert.ok(await until(() => !h.pids().some(alive)))
})

test('children started while the stop is running are stopped too', { timeout: 40e3, skip: process.platform === 'win32' }, async t => {
  const h = hung(root => `exec perl -e '$SIG{CHLD} = "IGNORE"; open F, ">>", "${root}/pids"; for (;;) { if (!fork) { setpgrp(0, 0); syswrite F, "$$ "; exec "sleep", "300" } select undef, undef, undef, 0.05 }'\n`)
  const PATH = process.env.PATH
  process.env.PATH = h.env.PATH
  t.after(() => { process.env.PATH = PATH; for (const p of h.pids()) try { process.kill(p, 'SIGKILL') } catch {} })
  await claude(['-p', 'x'], h.root, 6000)
  assert.ok(h.pids().length > 5)
  await until(() => !h.pids().some(alive))
  assert.deepEqual(h.pids().filter(alive), [])
})

// the bench on one stand-in task, as its own process
const bench = (h, load = 0) => {
  fs.writeFileSync(path.join(h.root, 'tasks/t1/TASK.md'), 'x')
  fs.writeFileSync(path.join(h.root, 'agents/engineer.md'), '---\nmodel: x\n---\n')
  // timers under Switchboard's 30 minute silence limit run 1000 times faster
  const pre = `data:text/javascript,import os from "node:os"; os.loadavg = () => [${load}, 0, 0]; const every = setInterval; globalThis.setInterval = (f, ms) => every(f, ms < 18e5 ? ms / 1000 : ms)`
  const p = spawn('node', ['--import', pre, path.join(import.meta.dirname, 'bench.mjs'), '--tasks-dir', path.join(h.root, 'tasks'), '--agents', path.join(h.root, 'agents'), '--out', path.join(h.root, 'out'), '--roles', 'engineer', '--models', 'haiku'], { env: h.env, stdio: ['ignore', 'ignore', 'pipe'] })
  let err = ''
  p.stderr.on('data', d => { err += d })
  return { p, lines: re => err.split('\n').filter(l => re.test(l)).length, ended: new Promise(r => p.on('exit', (code, sig) => r(code ?? sig))) }
}

test('Ctrl-C on the bench stops the agent run it started', { timeout: 20e3, skip: process.platform === 'win32' }, async t => {
  const h = hung(), { p, ended } = bench(h)
  t.after(() => { p.kill('SIGKILL'); for (const q of h.pids()) try { process.kill(q, 'SIGKILL') } catch {} })
  assert.ok(await until(() => fs.existsSync(path.join(h.root, 'pids')) && h.pids().length === 3))
  p.kill('SIGINT')
  assert.equal(await ended, 130)
  assert.ok(await until(() => !h.pids().some(alive)))
})

test('the bench keeps printing while a run is held for load', { timeout: 20e3, skip: process.platform === 'win32' }, async t => {
  const { p, lines } = bench(hung(), 9999)
  t.after(() => p.kill('SIGKILL'))
  assert.ok(await until(() => lines(/^still going: 1 held for load \(9999 on \d+ cores\), 0 running$/) > 1))
})

test('the bench keeps printing while a run is going', { timeout: 20e3, skip: process.platform === 'win32' }, async t => {
  const h = hung(), { p, ended, lines } = bench(h)
  t.after(async () => { p.kill('SIGINT'); await ended; for (const q of h.pids()) try { process.kill(q, 'SIGKILL') } catch {} })
  assert.ok(await until(() => lines(/^still going: 0 held for load, 1 running$/) > 1))
})

test('--report ends by itself', () => {
  assert.equal(spawnSync('node', [path.join(import.meta.dirname, 'bench.mjs'), '--report', '--out', mkdirs()], { timeout: 15e3 }).status, 0)
})

test('Ctrl-C while a run is scored ends at once and saves no row', { timeout: 20e3, skip: process.platform === 'win32' }, async t => {
  const h = hung(() => `echo '{"result":"done"}'\n`)
  fs.writeFileSync(path.join(h.root, 'tasks/t1/hidden/hidden.test.ts'), `import fs from 'node:fs'
fs.writeFileSync(${JSON.stringify(h.root + '/scoring')}, '')
await new Promise(r => setTimeout(r, 15e3))`)
  const { p, ended } = bench(h)
  t.after(() => p.kill('SIGKILL'))
  assert.ok(await until(() => fs.existsSync(path.join(h.root, 'scoring'))))
  const t0 = Date.now()
  p.kill('SIGINT')
  assert.equal(await ended, 130)
  assert.ok(Date.now() - t0 < 5000)
  assert.ok(!fs.existsSync(path.join(h.root, 'out/results.json')))
})

test('a run that ends while another is scored is not taken for a timeout', { skip: process.platform === 'win32' }, async t => {
  const h = hung(() => `echo '{"result":"done"}'\n`), PATH = process.env.PATH
  fs.writeFileSync(path.join(h.root, 'tasks/t1/score.mjs'), "setTimeout(() => console.log('{\"pass\":1,\"total\":1}'), 2500)\n")
  process.env.PATH = h.env.PATH
  t.after(() => { process.env.PATH = PATH })
  const [d] = await Promise.all([claude(['-p', 'x'], h.root, 1500), runScore(path.join(h.root, 'tasks/t1'), h.root)])
  assert.equal(d.result, 'done')
})
