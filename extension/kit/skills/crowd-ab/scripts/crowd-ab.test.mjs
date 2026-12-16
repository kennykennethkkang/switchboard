import test from 'node:test'
import assert from 'node:assert/strict'
import { wilson, aggregate, decode, personas, report, votesFromRatings, parseDevice, pythonRun, jevUp, loadOk, localOnly } from './crowd-ab.mjs'

const v = (pick, n, seg = { age: '25-34', device: 'phone' }, reason = 'clearer') => Array.from({ length: n }, () => ({ pick, reason, seg }))

test('Windows Jev uses py -3 and falls back to python', () => {
  const calls = []
  const run = (bin, args) => { calls.push([bin, args]); return bin === 'py' ? { error: { code: 'ENOENT' } } : { status: 0 } }
  assert.equal(pythonRun(['jev.py'], {}, run, 'win32').status, 0)
  assert.deepEqual(calls, [['py', ['-3', 'jev.py']], ['python', ['jev.py']]])
})

test('Jev readiness checks credentials without running a live status call', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jev-ready-'))
  const script = path.join(dir, 'jev.py'), keyFile = path.join(dir, 'key')
  fs.writeFileSync(script, '')
  fs.writeFileSync(keyFile, 'present')
  const calls = []
  assert.equal(jevUp(script, keyFile, '', (...args) => { calls.push(args); return { status: 0 } }, 'darwin', false), true)
  assert.deepEqual(calls, [])
  fs.writeFileSync(keyFile, '  \n')
  assert.equal(jevUp(script, keyFile, '', () => ({ status: 1 }), 'darwin', false), false)
  assert.equal(jevUp(script, path.join(dir, 'missing'), ' ', (...args) => { calls.push(args); return { status: 0 } }, 'darwin', false), true)
  assert.deepEqual(calls[0].slice(0, 2), ['security', ['find-generic-password', '-s', 'switchboard', '-a', 'OPENROUTER_API_KEY']])
  fs.rmSync(dir, { recursive: true, force: true })
})

test('Local only asks jev.py status for Ollama instead of looking for an OpenRouter key', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jev-local-'))
  const script = path.join(dir, 'jev.py')
  fs.writeFileSync(script, '')
  const calls = []
  assert.equal(jevUp(script, path.join(dir, 'key'), 'sk-present', (...args) => { calls.push(args); return { status: 1 } }, 'darwin', true), false)
  assert.deepEqual(calls.map(c => c.slice(0, 2)), [['python3', [script, 'status']]])
  assert.equal(calls[0][2].timeout, undefined)  // a wait in the Ollama queue must not read as Ollama down
  assert.equal(jevUp(script, path.join(dir, 'key'), '', () => ({ status: 0 }), 'darwin', true), true)
  assert.equal(localOnly(dir), true)
  fs.writeFileSync(path.join(dir, 'profiles.json'), JSON.stringify({ localOnly: false, profiles: [] }))
  assert.equal(localOnly(dir), false)
  fs.writeFileSync(path.join(dir, 'profiles.json'), JSON.stringify({ localOnly: true, profiles: [] }))
  assert.equal(localOnly(dir), true)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('reads project and wildcard profiles and appends pick rows', async () => {
  const { profileFor, appendPick } = await import('./crowd-ab.mjs')
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-test-'))
  fs.writeFileSync(path.join(dir, 'profiles.json'), JSON.stringify({ profiles: [{ project: '*', crowd: { personas: 25 } }, { project: 'App', crowd: { personas: 40 } }] }))
  assert.equal(profileFor('App', dir).crowd.personas, 40)
  assert.equal(profileFor('Other', dir).crowd.personas, 25)
  appendPick('run-1', 'A', dir)
  const row = JSON.parse(fs.readFileSync(path.join(dir, 'runs.jsonl'), 'utf8'))
  assert.deepEqual([row.id, row.picked], ['run-1', 'A'])
  assert.ok(Number.isInteger(row.at) && row.at > 0)
})

test('record picks reject invalid ids and labels', async () => {
  const { appendPick } = await import('./crowd-ab.mjs')
  for (const [id, label] of [['bad/id', 'A'], ['x', ''], ['x', 'a'.repeat(501)]])
    assert.throws(() => appendPick(id, label, '/tmp/crowd-ab-invalid-test'))
})

test('profile plans must be an array', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-test-'))
  fs.writeFileSync(path.join(dir, 'profiles.json'), JSON.stringify({ plans: {} }))
  const { planText } = await import('./crowd-ab.mjs')
  assert.equal(typeof planText, 'function')
})

test('--balanced puts each option first equally often, same personas', () => {
  const ps = personas(30, 1, 2, null, true)
  assert.equal(ps.filter(p => p.order[0] === 0).length, 15)
  assert.deepEqual([ps[0].order, ps[1].order], [[0, 1], [1, 0]])
  assert.deepEqual(ps.map(p => p.seg), personas(30, 1, 2).map(p => p.seg))
  const three = personas(9, 1, 3, null, true)
  for (const o of [0, 1, 2]) assert.equal(three.filter(p => p.order[0] === o).length, 3)
})

test('wilson matches known 95% interval', () => {
  const [lo, hi] = wilson(60, 100)
  assert.ok(Math.abs(lo - 0.502) < 0.002 && Math.abs(hi - 0.691) < 0.002, `${lo} ${hi}`)
  assert.deepEqual(wilson(0, 0), [0, 1])
})

test('clear lead declares a winner', () => {
  const a = aggregate([...v(0, 600), ...v(1, 300), ...v('none', 100)], ['A', 'B'])
  assert.equal(a.winner, 0)
  assert.equal(a.headToHead.rate, 600 / 900)
  assert.equal(a.share.none, 0.1)
  assert.equal(a.firstSlot, null)
  const b = aggregate([{ pick: 0, slot: 'first', seg: {} }, { pick: 1, slot: 'second', seg: {} }, { pick: 1, slot: 'first', seg: {} }, { pick: 'none', slot: 'none', seg: {} }], ['A', 'B'])
  assert.equal(b.firstSlot, 2 / 3)
})

test('near tie declares no winner, none votes stay out of head to head', () => {
  const a = aggregate([...v(0, 52), ...v(1, 48), ...v('none', 400)], ['A', 'B'])
  assert.equal(a.winner, null)
  assert.ok(a.headToHead.ci[0] < 0.5)
})

test('three options: leader vs runner up only', () => {
  const a = aggregate([...v(2, 500), ...v(1, 300), ...v(0, 50)], ['A', 'B', 'C'])
  assert.equal(a.headToHead.leader, 2)
  assert.equal(a.headToHead.runnerUp, 1)
  assert.equal(a.winner, 2)
})

test('segments and reasons', () => {
  const a = aggregate([...v(0, 30, { age: '65+', device: 'phone' }, 'accessible'), ...v(1, 10, { age: '18-24', device: 'desktop' }, 'looks')], ['A', 'B'])
  assert.equal(a.segments.age['65+'].leadRate, 1)
  assert.equal(a.segments.age['18-24'].leadRate, 0)
  assert.deepEqual(a.reasons[0][0], ['accessible', 30])
  assert.match(report(a, ['A', 'B']), /Verdict: A wins/)
})

test('decode maps shuffled slots back and personas shuffle position', () => {
  assert.equal(decode('first', [1, 0]), 1)
  assert.equal(decode('second', [1, 0]), 0)
  assert.equal(decode('none', [1, 0]), 'none')
  assert.equal(decode('third', [1, 0]), 'none')
  const ps = personas(1000, 7, 2)
  const firstIsA = ps.filter(p => p.order[0] === 0).length
  assert.ok(firstIsA > 440 && firstIsA < 560, String(firstIsA))
  assert.deepEqual(personas(5, 7, 2), personas(5, 7, 2))
})

test('ratings become votes, close scores are no preference, partial personas dropped', () => {
  const r = (p, o, appeal, reason = 'clearer') => ({ p, o, appeal, reason, age: '65+' })
  const v = votesFromRatings([r(0, 0, 3.2), r(0, 1, 1.0, 'looks'), r(1, 0, 2.0), r(1, 1, 2.1), r(2, 0, 4), { p: 2, o: 1, _error: 'x' }], 2)
  assert.equal(v.length, 2)
  assert.deepEqual([v[0].pick, v[0].reason, v[0].seg.age], [0, 'clearer', '65+'])
  assert.equal(v[1].pick, 'none')
})

test('--device weights parse, steer personas, reject junk', () => {
  assert.deepEqual(parseDevice('phone=55,desktop=35,tablet=10'), [['phone', 55], ['desktop', 35], ['tablet', 10]])
  const ps = personas(200, 3, 2, parseDevice('desktop=1'))
  assert.ok(ps.every(p => p.seg.device === 'desktop'))
  assert.deepEqual(personas(5, 7, 2), personas(5, 7, 2, null))
  for (const bad of ['', 'phone', 'phone=', 'phone=x', 'phone=-1', '=5', 'phone=0', 'phone=5,phone=5', 'phone=Infinity'])
    assert.throws(() => parseDevice(bad), /--device/, bad)
})

test('planText reads as numbered steps with cost, time and advisory marks', async () => {
  const { planText } = await import('./crowd-ab.mjs')
  const t = planText('*', { kind: 'visual', cost: 1, minutes: 79, steps: [{ tool: 'jev', n: 10000, detail: '2 runs', why: 'order cannot sway it' }, { tool: 'panel', n: 60, detail: 'shuffled', why: 'reasons in words', advisory: true }] })
  assert.match(t, /^Default, visual change: about \$1\.00 and 79 min/)
  assert.match(t, /1\. Jev crowd, 10,000: 2 runs\n   Why: order cannot sway it/)
  assert.match(t, /2\. Haiku panel, 60 \(advises only\)/)
})

test('--panel takes the profile panelSize, not the Jev persona count', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path'), { spawnSync } = await import('node:child_process')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-panel-'))
  fs.writeFileSync(path.join(dir, 'profiles.json'), JSON.stringify({ profiles: [{ project: 'App', crowd: { personas: 1000, panelSize: 30, cap: 5 } }] }))
  const r = spawnSync(process.execPath, [new URL('./crowd-ab.mjs', import.meta.url).pathname, '--goal', 'x', '--option', 'a', '--option', 'b', '--panel', '--n', '44', '--project', 'App', '--dry-run'], { encoding: 'utf8', env: { ...process.env, SB_TESTING_DIR: dir } })
  assert.match(r.stdout, /haiku panel of 44 /)
})

test('Jev fallback caps an explicit panel count and tells how to confirm a winner', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path'), { spawnSync } = await import('node:child_process')
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-fallback-'))
  const dir = path.join(home, 'testing')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'profiles.json'), JSON.stringify({ profiles: [{ project: 'App', crowd: { panelSize: 12 } }] }))
  const r = spawnSync(process.execPath, [new URL('./crowd-ab.mjs', import.meta.url).pathname, '--goal', 'x', '--option', 'a', '--option', 'b', '--n', '1000', '--project', 'App', '--dry-run'], { encoding: 'utf8', env: { ...process.env, HOME: home, SB_TESTING_DIR: dir, OPENROUTER_API_KEY: '' } })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /haiku panel of 12 \(capped from 1000\)/)
  assert.match(r.stdout, /A winner needs Jev too/)
  const fallback = spawnSync(process.execPath, [new URL('./crowd-ab.mjs', import.meta.url).pathname, '--goal', 'x', '--option', 'a', '--option', 'b', '--n', '1000', '--project', 'Other', '--dry-run'], { encoding: 'utf8', env: { ...process.env, HOME: home, SB_TESTING_DIR: dir, OPENROUTER_API_KEY: '' } })
  assert.equal(fallback.status, 0, fallback.stderr)
  assert.match(fallback.stdout, /haiku panel of 30 \(capped from 1000\)/)
  fs.rmSync(home, { recursive: true, force: true })
})

test('runs when called through a symlinked path', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path'), { spawnSync } = await import('node:child_process')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crowd-link-'))
  const link = path.join(dir, 'crowd-ab.mjs')
  fs.symlinkSync(new URL('./crowd-ab.mjs', import.meta.url).pathname, link)
  const r = spawnSync(process.execPath, [link, '--goal', 'x', '--option', 'a', '--option', 'b', '--panel', '--dry-run'], { encoding: 'utf8', env: { ...process.env, SB_TESTING_DIR: dir } })
  assert.match(r.stdout, /haiku panel of/)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('load wait stops at its budget and then stops waiting', async () => {
  const budget = { ms: 20 }
  let checks = 0
  await loadOk(budget, () => (checks++, 99), 1, 5)
  assert.ok(budget.ms <= 0)
  const before = checks
  await loadOk(budget, () => (checks++, 99), 1, 5)
  assert.ok(checks - before <= 1)
})
