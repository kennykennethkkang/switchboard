import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { guardTarget, guardCandidate, diffLines, decide, loadTasks, parsePass, MIN_APPROVED, runsFor, merge } from './self-improve.mjs'

const K = '/Users/x/claude-mods/kit'

test('guardTarget allows kit files only', () => {
  assert.equal(guardTarget(`${K}/agents/ops.md`), null)
  assert.equal(guardTarget(`${K}/skills/aar/SKILL.md`), null)
  assert.equal(guardTarget(`${K}/rules.md`), null)
  assert.match(guardTarget(`${K}/../CLAUDE.md`), /off limits|must be/)
  assert.match(guardTarget('/Users/x/.claude/settings.json'), /off limits/)
  assert.match(guardTarget(`${K}/skills/hooks/SKILL.md`), /off limits/)
  assert.match(guardTarget(new URL('../SKILL.md', import.meta.url).pathname), /itself/)
  assert.match(guardTarget(new URL('../evals/judge.md', import.meta.url).pathname), /itself/)
})

test('guardCandidate freezes frontmatter and caps the diff', () => {
  const base = '---\nname: ops\ntools: Read\n---\n\nline\n'
  assert.equal(guardCandidate(base, base + 'more\n'), null)
  assert.match(guardCandidate(base, base.replace('tools: Read', 'tools: Bash')), /frontmatter/)
  assert.match(guardCandidate(base, base), /identical/)
  assert.match(guardCandidate(base, base + 'x\n'.repeat(31)), /cap is 30/)
})

test('diffLines counts changed lines', () => {
  assert.equal(diffLines('a\nb\nc', 'a\nB\nc'), 2)
  assert.equal(diffLines('a', 'a\nb'), 1)
})

const s = (...tasks) => Object.fromEntries(tasks.map((p, i) => [`t${i}`, { pass: p, turns: 4, cost: 0.2 }]))
// small samples: these tests check margin and regression, not the 30 result floor
const d = (b, c) => decide(b, c, 0.1, 0)

test('decide needs margin and no regression', () => {
  assert.equal(d(s([1, 0, 0, 1]), s([1, 1, 0, 1])).accept, true)
  assert.equal(d(s([1, 0, 0, 1]), s([1, 0, 0, 1])).accept, false)
  const r = d(s([1, 0, 1, 1], [0, 0]), s([0, 1, 1, 1], [1, 1]))
  assert.equal(r.accept, false)
  assert.match(r.why, /regressed on t0/)
  assert.equal(d(s([1, 0], [0, 0]), { t0: { pass: [1, 1] } }).accept, false)
})

test('gain says how sure the difference is, item by item', () => {
  // 10 items, 2 runs: half the items go from 1 of 2 to 2 of 2
  const base = { t0: { pass: [...Array(10).fill(1), ...Array(10).fill(0)], items: 10 } }
  const cand = { t0: { pass: [...Array(10).fill(1), ...Array(5).fill(1), ...Array(5).fill(0)], items: 10 } }
  const g = d(base, cand).gain
  assert.equal(g.items, 10)
  assert.ok(Math.abs(g.mean - 0.25) < 1e-9 && g.low > 0.05 && g.low < 0.07 && g.high > 0.43 && g.high < 0.45, JSON.stringify(g))
  assert.match(d(base, cand).why, /75%, gain 25 points \(95%: 6 to 44\)$/)
  // one item up in four could be chance
  const one = d(s([1, 0, 0, 1]), s([1, 1, 0, 1]))
  assert.ok(one.gain.low < 0)
  assert.match(one.why, /could be chance$/)
  // one item, or every item moving alike, gives no spread to measure
  for (const [b, c] of [[[0], [1]], [[0, 0, 0], [1, 1, 1]], [[1, 0, 1], [1, 0, 1]]]) {
    assert.equal(d(s(b), s(c)).gain, undefined)
    assert.doesNotMatch(d(s(b), s(c)).why, /gain|NaN/)
  }
})

test('gain uses the small-sample interval', () => {
  // t for 2, 5 and 9 degrees of freedom
  for (const [n, t] of [[3, 4.303], [6, 2.571], [10, 2.262]]) {
    const g = d(s(Array(n).fill(0)), s([1, ...Array(n - 1).fill(0)])).gain
    const sd = Math.sqrt(1 / n), used = (g.high - g.mean) / (sd / Math.sqrt(n))
    assert.ok(Math.abs(used - t) < 0.06, `${n} items: ${used}`)
  }
})

test('a cost accept shows how far the pass rates could differ', () => {
  // two runs of 4 items: one item up a pass, one down
  const base = { t0: { pass: [1, 1, 1, 0, 1, 0, 1, 0], items: 4, turns: 5, cost: 1 } }
  const cand = { t0: { pass: [1, 1, 1, 0, 1, 1, 0, 0], items: 4, turns: 5, cost: 0.5 } }
  const v = d(base, cand)
  assert.equal(v.accept, true)
  assert.match(v.why, /^same pass rate, cost 1\.000 -> 0\.500, gain 0 points \(95%: -\d+ to \d+\)$/)
})

test('decide tie breaks on cost and turns', () => {
  const base = s([1, 0]), cheap = { t0: { pass: [1, 0], turns: 3, cost: 0.1 } }
  assert.equal(d(base, cheap).accept, true)
  assert.equal(d(base, { t0: { pass: [1, 0], turns: 9, cost: 0.1 } }).accept, false)
})

test('decide needs 30 approved results by default', () => {
  const r = (n, k) => ({ t0: { pass: [...Array(n).fill(1), ...Array(k).fill(0)], items: 4 } })
  assert.equal(MIN_APPROVED, 30)
  assert.match(decide(r(20, 12), r(29, 3)).why, /29 approved results, need 30/)
  assert.equal(decide(r(20, 12), r(30, 2)).accept, true)
})

test('repeated runs compare passes per item, not per slot', () => {
  // item 1 passed once on each side, in different runs
  assert.deepEqual(d({ t0: { pass: [1, 0, 0, 1], items: 2 } }, { t0: { pass: [1, 1, 1, 0], items: 2 } }).regressed, [])
  // one lost pass in two runs is noise; losing it in both runs is a regression
  assert.deepEqual(d({ t0: { pass: [1, 1, 1, 1], items: 2 } }, { t0: { pass: [1, 1, 0, 1], items: 2 } }).regressed, [])
  assert.deepEqual(d({ t0: { pass: [1, 1, 1, 1], items: 2 } }, { t0: { pass: [0, 1, 0, 1], items: 2 } }).regressed, ['t0'])
  // three runs still need a drop of 2
  assert.deepEqual(d({ t0: { pass: [1, 1, 1], items: 1 } }, { t0: { pass: [1, 1, 0], items: 1 } }).regressed, [])
  assert.deepEqual(d({ t0: { pass: [1, 1, 1], items: 1 } }, { t0: { pass: [1, 0, 0], items: 1 } }).regressed, ['t0'])
})

test('runsFor judges enough items that 80% passing reaches 30', () => {
  assert.equal(runsFor(10), 4)
  assert.equal(runsFor(13), 3)
  assert.equal(runsFor(30), 2)
  assert.equal(runsFor(38), 1)
  assert.equal(runsFor(7), 6)
  for (const n of [7, 8, 9, 10, 11, 13, 24]) assert.ok(runsFor(n) * n * 0.8 >= 30, n)
})

test('merge joins a task side across runs in run order', () => {
  const m = merge([
    { id: 'a', side: 'candidate', run: 1, pass: [false, true], turns: 2, cost: 0.1, result: 'r1' },
    { id: 'a', side: 'candidate', run: 0, pass: [true, true], turns: 3, cost: 0.2, result: 'r0' },
    { id: 'a', side: 'baseline', run: 0, pass: [true, false], turns: 1, cost: 0.1, result: 'b0' },
  ])
  assert.deepEqual(m.find(x => x.side === 'candidate'), { id: 'a', side: 'candidate', items: 2, pass: [true, true, false, true], turns: 5, cost: 0.30000000000000004, results: ['r0', 'r1'] })
  assert.equal(m.length, 2)
})

test('seed evals have a dev and held-out split with checklists', () => {
  const t = loadTasks(`${K}/agents/ops.md`)
  assert.ok(t.length >= 3)
  assert.ok(t.some(x => x.split === 'dev') && t.filter(x => x.split === 'heldout').length >= 2)
  for (const x of t) assert.ok(x.prompt && x.checklist.length >= 3)
})

test('every tuned target has a dev task and two held-out', () => {
  for (const f of ['agents/Explore.md', 'agents/growth.md', 'agents/engineer-codex.md', 'agents/qa-codex.md', 'skills/aar/SKILL.md', 'skills/toolchain/SKILL.md', 'skills/crowd-ab/SKILL.md']) {
    const t = loadTasks(`${K}/${f}`)
    assert.ok(t.some(x => x.split === 'dev'), f)
    assert.ok(t.filter(x => x.split === 'heldout').length >= 2, f)
    for (const x of t) assert.ok(x.prompt && x.checklist.length >= 3, x.id)
  }
  const ids = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../evals/tasks.json'), 'utf8')).map(x => x.id)
  assert.equal(new Set(ids).size, ids.length)
})

test('parsePass rejects a verdict whose length does not match the checklist', () => {
  assert.deepEqual(parsePass('ok {"pass":[true,0,1]}', 3), [true, false, true])
  assert.equal(parsePass('{"pass":[true,false]}', 3), null)
  assert.equal(parsePass('no json here', 2), null)
  assert.equal(parsePass('{"pass": oops}', 2), null)
})

// the script on a stand-in kit file, home folder and claude that never answers
const setup = t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'si-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const d of ['bin', 'kit/agents']) fs.mkdirSync(path.join(root, d), { recursive: true })
  fs.writeFileSync(path.join(root, 'bin/claude'), '#!/bin/sh\nexec sleep 60\n', { mode: 0o755 })
  for (const f of ['kit/agents/ops.md', 'lessons.md']) fs.writeFileSync(path.join(root, f), 'x\n')
  return {
    args: [fileURLToPath(new URL('self-improve.mjs', import.meta.url)), '--target', path.join(root, 'kit/agents/ops.md'), '--lessons', path.join(root, 'lessons.md')],
    env: { ...process.env, HOME: root, USERPROFILE: root, TMPDIR: root, PATH: `${path.join(root, 'bin')}:${process.env.PATH}` },
  }
}

for (const [name, load, line] of [
  ['held for load', 9999, /^still going: 1 held for load \(9999 on \d+ cores\), 0 running$/gm],
  ['going', 0, /^still going: 0 held for load, 1 running$/gm],
]) test(`keeps printing while a run is ${name}`, { timeout: 20e3, skip: process.platform === 'win32' }, async t => {
  const { args, env } = setup(t)
  // timers under Switchboard's 30 minute silence limit run 1000 times faster
  const pre = `data:text/javascript,import os from "node:os"; os.loadavg = () => [${load}, 0, 0]; const every = setInterval; globalThis.setInterval = (f, ms) => every(f, ms < 18e5 ? ms / 1000 : ms)`
  const p = spawn('node', ['--import', pre, ...args], { env, detached: true, stdio: ['ignore', 'ignore', 'pipe'] })
  t.after(() => process.kill(-p.pid, 'SIGKILL'))
  let err = ''
  p.stderr.on('data', d => { err += d })
  const end = Date.now() + 10e3
  while ((err.match(line) || []).length < 2 && Date.now() < end) await new Promise(r => setTimeout(r, 50))
  assert.ok((err.match(line) || []).length > 1, err)
})

test('--dry-run ends by itself', t => {
  const { args, env } = setup(t)
  assert.equal(spawnSync('node', [...args, '--dry-run'], { env, timeout: 15e3 }).status, 0)
})
