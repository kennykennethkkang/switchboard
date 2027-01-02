import { test } from 'node:test'
import assert from 'node:assert/strict'
import { STUCK, canStop, detect, fixDue, fixText, loops, waitsOnUser, newWatch, parsePs, redact, sampleDue, snoozed, stopTarget, withoutRun, stopTree, type Proc } from '../src/hub/stuck'
import type { ChatProgress, ChatRow, MacLoad } from '../src/hub/types'

const MIN = 60_000
const T0 = 10_000_000
const chat = (sessionId: string, pid: number): ChatRow => ({ pid, sessionId, cwd: '/r', link: '', live: true, why: [] })
const prog = (o: Partial<ChatProgress> = {}): ChatProgress => ({ sessionId: 's', cwd: '/r', state: 'working', roles: [], tasks: [], startedAt: T0, at: T0, ...o })
const proc = (pid: number, ppid: number, o: Partial<Proc> = {}): Proc => ({ pid, ppid, cpu: 0, rss: 100 << 20, start: T0 - 60 * MIN, command: `cmd${pid}`, ...o })
// The chat's claude is 100; a shell 200 under it, pnpm 300 and a node worker 400 under that.
const tree = (o: Record<number, Partial<Proc>> = {}) => [proc(1, 0, { command: '/sbin/launchd' }), proc(100, 1, { command: 'claude', start: T0 - 120 * MIN }), proc(200, 100, { command: "/bin/zsh -c eval 'pnpm test' < /dev/null", start: T0 - 40 * MIN }), proc(300, 200, { command: 'node pnpm test', start: T0 - 30 * MIN }), proc(400, 300, { command: 'node worker.js', start: T0 - 30 * MIN }), proc(900, 1, { command: 'other' })].map(p => ({ ...p, ...o[p.pid] }))
const input = (o: Partial<Parameters<typeof detect>[0]> = {}) => ({ progress: [prog()], chats: [chat('s', 100)], procs: tree(), outAt: new Map<string, number | undefined>(), finished: new Set<string>(), ...o })

test('parsePs reads pid, ppid, cpu, rss in bytes and start from etime, skipping the header', () => {
  const out = '  PID  PPID  %CPU    RSS      ELAPSED COMMAND\n  42     1  97.5  2048        01:05 node a b\n 43 42 0.0 10 02:03:04 x\n44 1 1.0 1 3-00:00:10 /usr/bin/y --z\n'
  const ps = parsePs(out, T0)
  assert.deepEqual(ps[0], { pid: 42, ppid: 1, cpu: 97.5, rss: 2048 * 1024, start: T0 - 65_000, command: 'node a b' })
  assert.equal(ps[1].start, T0 - (2 * 3600 + 3 * 60 + 4) * 1000)
  assert.equal(ps[2].start, T0 - (3 * 86400 + 10) * 1000)
  assert.equal(ps.length, 3)
})

test('agent: flagged after 10 min with no tool call, not before, not while the chat waits on a prompt', () => {
  const p = (at: number, o: Partial<ChatProgress> = {}) => prog({ running: ['a1'], roles: [{ id: 'a1', role: 'engineer', state: 'active', startedAt: T0 - 30 * MIN, at }], tools: [{ tool: 'Bash', target: 'pnpm test', role: 'engineer', at }], ...o })
  assert.deepEqual(detect(input({ progress: [p(T0 - 9 * MIN)] }), newWatch(), T0), [])
  const [item] = detect(input({ progress: [p(T0 - 11 * MIN)] }), newWatch(), T0)
  assert.equal(item.kind, 'agent')
  assert.equal(item.sessionId, 's')
  assert.equal(item.since, T0 - 11 * MIN)
  assert.equal(item.last, 'Bash pnpm test')
  assert.match(item.what, /engineer/)
  assert.deepEqual(detect(input({ progress: [p(T0 - 11 * MIN, { state: 'needs-you' })] }), newWatch(), T0), [])
  // A chat whose process is gone is not stuck, it is over.
  assert.deepEqual(detect(input({ progress: [p(T0 - 11 * MIN)], chats: [{ ...chat('s', 100), live: false }] }), newWatch(), T0), [])
})

test('job: with no output file, plain age over 30 min', () => {
  const job = (startedAt: number) => prog({ jobs: [{ id: 'j1', label: 'run tests', startedAt }] })
  assert.deepEqual(detect(input({ progress: [job(T0 - 29 * MIN)], procs: [] }), newWatch(), T0), [])
  const [item] = detect(input({ progress: [job(T0 - 31 * MIN)], procs: [] }), newWatch(), T0)
  assert.equal(item.kind, 'job')
  assert.equal(item.since, T0 - 31 * MIN)
})

test('job: a dev server is quiet by design, so silence never flags it; a test run still does', () => {
  const quiet = (command: string, label?: string) => detect(input({ progress: [prog({ subJobs: [{ id: 'j1', agent: 'a1', command, ...(label ? { label } : {}), startedAt: T0 - 40 * MIN }] })], procs: [], outAt: new Map([['j1', T0 - 31 * MIN]]) }), newWatch(), T0)
  for (const c of ['npx next dev -p 3010 > /tmp/dev.log 2>&1', 'pnpm dev', 'npm run dev', 'vite --port 5173', 'python3 -m http.server 8000', 'npm run backend', 'uvicorn app:app --reload', 'node node_modules/vite/bin/vite.js --port 5631 --strictPort', 'cd /tmp/x && HOME=/tmp/x/home node app/dist/app.js -p 3141 --no-open', 'php -S localhost:8000']) assert.deepEqual(quiet(c), [], c)
  for (const c of ['node --test --port 3010', 'python3 -m pytest --port=8000', 'npx tsx e2e/run.ts --port 3132', 'node node_modules/.bin/playwright test --port 3010', 'python3 crowd.py -p 30 options.json']) assert.equal(quiet(c).length, 1, c)
  assert.deepEqual(quiet('bash run.sh', 'Start Next dev server on 3010'), [])
  assert.equal(quiet('pnpm test').length, 1)
  assert.equal(quiet('npm run devtools-check').length, 1)
  assert.equal(quiet('node node_modules/vite/bin/vite.js build').length, 1)
  assert.equal(quiet('node scripts/test-vite.js --run').length, 1)
  assert.equal(quiet('bash run.sh', 'Build Next.js app').length, 1)
})

test('job: a bare caffeinate timer is quiet until it ends; one that wraps a command is a job like any other', () => {
  const quiet = (command: string, age: number, out?: number) => detect(input({ progress: [prog({ jobs: [{ id: 'j1', command, startedAt: T0 - age * MIN }] })], procs: [], outAt: new Map([['j1', out === undefined ? undefined : T0 - out * MIN]]) }), newWatch(), T0)
  for (const c of ['caffeinate', 'caffeinate -i', '/usr/bin/caffeinate -dis -w 123', 'sleep 7200', '/bin/sleep 2h']) {
    assert.deepEqual(quiet(c, 40, 40), [], c)
    assert.deepEqual(quiet(c, 40), [], c)
  }
  for (const c of ['caffeinate -i -s -t 7200', 'caffeinate -is -t 7200', 'caffeinate -t 7200 -i', 'caffeinate -ist7200', '/usr/bin/caffeinate -t 7200']) {
    assert.deepEqual(quiet(c, 119, 119), [], c)
    // Past its end the usual wait starts over: 15 min with an output file, 30 without.
    assert.deepEqual(quiet(c, 134, 134), [], c)
    assert.equal(quiet(c, 135, 135)[0]?.since, T0 - 15 * MIN, c)
    assert.deepEqual(quiet(c, 149), [], c)
    assert.equal(quiet(c, 150).length, 1, c)
  }
  for (const c of ['caffeinate -s pnpm test', 'caffeinate -t 7200 pnpm test', 'sleep 60 && pnpm test', 'node sleep 7200', 'caffeinate -t 7200; pnpm test', 'caffeinate -t 7200 & pnpm test', 'pnpm test && caffeinate -t 7200', 'caffeinate -t 7200\npnpm test']) assert.equal(quiet(c, 40, 40).length, 1, c)
})

test('job: with an output file, 15 min with no new output; a finished one never counts', () => {
  const p = prog({ subJobs: [{ id: 'j1', task: 'b1', agent: 'a1', startedAt: T0 - 40 * MIN }] })
  assert.deepEqual(detect(input({ progress: [p], procs: [], outAt: new Map([['j1', T0 - 14 * MIN]]) }), newWatch(), T0), [])
  assert.equal(detect(input({ progress: [p], procs: [], outAt: new Map([['j1', T0 - 16 * MIN]]) }), newWatch(), T0)[0].since, T0 - 16 * MIN)
  assert.deepEqual(detect(input({ progress: [p], procs: [], outAt: new Map([['j1', T0 - 16 * MIN]]), finished: new Set(['j1']) }), newWatch(), T0), [])
})

test('job: tied to its shell in the chat tree, which takes the pid, cpu and memory of its subtree', () => {
  const p = prog({ jobs: [{ id: 'j1', command: 'pnpm test', startedAt: T0 - 40 * MIN }] })
  const items = detect(input({ progress: [p], procs: tree({ 400: { cpu: 99 } }) }), newWatch(), T0)
  assert.equal(items.length, 1)
  assert.equal(items[0].pid, 200)
  assert.equal(items[0].cpu, 99)
  assert.equal(items[0].rss, 3 * (100 << 20))
  assert.equal(items[0].started, T0 - 40 * MIN)
})

test('process: over 80% CPU for 5 min across samples, reset when it cools; only the chat tree, never claude itself', () => {
  const w = newWatch()
  const hot = input({ procs: tree({ 400: { cpu: 95 }, 900: { cpu: 99 }, 100: { cpu: 99 } }) })
  assert.deepEqual(detect(hot, w, T0), [])
  assert.deepEqual(detect(hot, w, T0 + 4 * MIN), [])
  const [item] = detect(hot, w, T0 + 5 * MIN)
  assert.deepEqual([item.kind, item.pid, item.cpu, item.since], ['process', 400, 95, T0])
  detect(input(), w, T0 + 6 * MIN)
  assert.deepEqual(detect(hot, w, T0 + 7 * MIN), [])
})

test('process: over 2 GB of memory counts at once', () => {
  const [item] = detect(input({ procs: tree({ 300: { rss: 3 * 1024 ** 3 } }) }), newWatch(), T0)
  assert.deepEqual([item.kind, item.pid, item.rss], ['process', 300, 3 * 1024 ** 3])
  assert.ok(item.command!.length <= 120)
})

test('canStop: a descendant of the chat passes; a stranger, claude itself, a guarded pid and a reused pid do not', () => {
  const ps = tree()
  const at = (pid: number) => ({ pid, start: ps.find(p => p.pid === pid)!.start })
  assert.equal(canStop(ps, at(400), 100, new Set()), undefined)
  assert.match(canStop(ps, at(900), 100, new Set())!, /not under/)
  assert.match(canStop(ps, at(100), 100, new Set())!, /chat itself/)
  assert.match(canStop(ps, at(300), 100, new Set([300]))!, /protected/)
  // Same pid, different start: the old process ended and the pid went to another.
  assert.match(canStop(ps, { pid: 400, start: at(400).start + 60_000 }, 100, new Set())!, /ended/)
  assert.match(canStop(ps.filter(p => p.pid !== 400), at(400), 100, new Set())!, /ended/)
  // The parent died and the worker was reparented to launchd.
  assert.match(canStop(tree({ 400: { ppid: 1 } }), at(400), 100, new Set())!, /not under/)
  // The chat's pid went to a newer process: a child cannot be older than its parent.
  assert.match(canStop(tree({ 100: { start: T0 } }), at(400), 100, new Set())!, /not under/)
})

test('stopTree: SIGTERM to the subtree, deepest first, then SIGKILL after 5 s to what is left, checked again', async () => {
  const sent: string[] = []
  let ps = tree()
  const deps = { list: async () => ps, kill: (pid: number, sig: string) => { sent.push(`${sig} ${pid}`) }, wait: async (ms: number) => { sent.push(`wait ${ms}`); ps = ps.filter(p => p.pid !== 400) } }
  const r = await stopTree({ pid: 300, start: ps.find(p => p.pid === 300)!.start }, 100, new Set(), deps)
  assert.equal(r.problem, undefined)
  await r.done
  assert.deepEqual(sent, ['SIGTERM 400', 'SIGTERM 300', 'wait 5000', 'SIGKILL 300'])
  sent.length = 0
  // A pid reused in the 5 s gets no SIGKILL.
  const again = await stopTree({ pid: 300, start: ps.find(p => p.pid === 300)!.start }, 100, new Set(), { ...deps, wait: async () => { ps = ps.map(p => p.pid === 300 ? { ...p, start: T0 } : p) } })
  await again.done
  assert.deepEqual(sent, ['SIGTERM 300'])
  sent.length = 0
  // A child that outlives its shell moves to launchd, and still gets SIGKILL.
  ps = tree()
  const orphan = await stopTree({ pid: 300, start: ps.find(p => p.pid === 300)!.start }, 100, new Set(), { ...deps, wait: async () => { ps = ps.filter(p => p.pid !== 300).map(p => p.pid === 400 ? { ...p, ppid: 1 } : p) } })
  await orphan.done
  assert.deepEqual(sent, ['SIGTERM 400', 'SIGTERM 300', 'SIGKILL 400'])
  sent.length = 0
  assert.match((await stopTree({ pid: 900, start: T0 - 60 * MIN }, 100, new Set(), deps)).problem!, /not under/)
  assert.deepEqual(sent, [])
})

test('stopTarget: a stuck item or a run on Live, only by its own id and chat', () => {
  const job = { id: '300:5000', pid: 300, kind: 'test' as const, name: 'pnpm test', sessionId: 's', startedAt: 5000, cores: 1, peak: 1, cpuSec: 1, rss: 1, procs: 1 }
  const s = {
    stuck: [{ id: 'proc:s:400:6000', kind: 'process' as const, sessionId: 's', what: 'x', since: T0, pid: 400, started: 6000 }, { id: 'agent:s:a1', kind: 'agent' as const, sessionId: 's', what: 'x', since: T0 }],
    macLoad: { at: T0, cores: 8, ram: 1, busy: 1, load: 1, by: {}, chats: {}, names: {}, jobs: [job, { ...job, id: '900:7000', pid: 900, sessionId: undefined }], past: [], hour: [] },
  }
  assert.deepEqual(stopTarget(s, 's', '300:5000'), { pid: 300, start: 5000 })
  assert.deepEqual(stopTarget(s, 's', 'proc:s:400:6000'), { pid: 400, start: 6000 })
  for (const [chat, id] of [['other', '300:5000'], ['s', '900:7000'], ['s', 'agent:s:a1'], ['s', '301:5000']]) assert.equal(stopTarget(s, chat, id), undefined, id)
  assert.equal(stopTarget({}, 's', '300:5000'), undefined)
  // After the stop the run leaves the list at once, unless its process is still there.
  assert.deepEqual(withoutRun(s.macLoad, '300:5000', () => false)!.jobs.map(j => j.pid), [900])
  assert.equal(withoutRun(s.macLoad, '300:5000', pid => pid === 300), undefined)
  assert.equal(withoutRun(s.macLoad, 'proc:s:400:6000', () => false), undefined)
  assert.equal(withoutRun(undefined, '300:5000', () => false), undefined)
})

test('snooze: a dismissed item hides for 30 min, then shows again', () => {
  const items = [{ id: 'a' }, { id: 'b' }]
  const s = new Map([['a', T0]])
  assert.deepEqual(snoozed(items, s, T0 + 29 * MIN).map(i => i.id), ['b'])
  assert.deepEqual(snoozed(items, s, T0 + STUCK.snoozeMs).map(i => i.id), ['a', 'b'])
  assert.equal(s.has('a'), false)
})

test('redact: secrets go before the cut, the rest stays readable', () => {
  const r = redact('curl -H "Authorization: Bearer abc123def" https://u:pw@x.io?token=s3cr3t OPENAI_API_KEY=sk-abcdefghijk1234 run a4f9e2c1b7d3a4f9e2c1b7d3a4f9e2c1ff')
  for (const s of ['abc123def', 'pw@', 's3cr3t', 'sk-abcdefghijk1234', 'a4f9e2c1b7d3a4f9e2c1b7d3a4f9e2c1ff']) assert.ok(!r.includes(s), `${s} left in ${r}`)
  assert.match(r, /^curl -H/)
  assert.equal(redact('/Users/k/Documents/GitHub/-Users-kennykennethkkang-Documents-GitHub-switchboard x'), '/Users/k/Documents/GitHub/-Users-kennykennethkkang-Documents-GitHub-switchboard x')
  assert.equal(Array.from(redact('x'.repeat(300))).length, 120)
})

test('hub: the stuck list leaves out snoozed items, a snooze from another window counts, and each item notifies once, only where its chat is owned', async () => {
  const { HubService } = await import('../src/hub/hub-service')
  const h = new HubService()
  const item = (id: string, sessionId = 's') => ({ id, kind: 'agent' as const, sessionId, what: 'x', since: T0 })
  h.hook({ session_id: 's', cwd: '/r', hook_event_name: 'SessionStart' }, T0)
  h.hook({ session_id: 'm', cwd: '/r', hook_event_name: 'SessionStart' }, T0, true)
  h.setStuck([item('a'), item('b'), item('c', 'm')], T0)
  assert.deepEqual(h.get().stuck?.map(i => i.id), ['a', 'b', 'c'])
  assert.deepEqual(h.unseenStuck().map(i => i.id), ['a', 'b'])
  assert.deepEqual(h.unseenStuck(), [])
  h.snooze('a', T0)
  assert.deepEqual(h.get().stuck?.map(i => i.id), ['b', 'c'])
  assert.equal(h.ingest({ token: h.token, kind: 'stuck-snooze', id: 'b' }, T0), true)
  assert.deepEqual(h.get().stuck?.map(i => i.id), ['c'])
  h.setStuck([item('a'), item('b'), item('c', 'm')], T0 + STUCK.snoozeMs)
  assert.deepEqual(h.get().stuck?.map(i => i.id), ['a', 'b', 'c'])
  assert.deepEqual(h.unseenStuck(), [])
})

test('routes: the stuck commands take a session and an id, behind the token like every hub command', async () => {
  const { commandProblem, handleHub } = await import('../src/hub/routes')
  const { HubService } = await import('../src/hub/hub-service')
  assert.equal(commandProblem({ type: 'hub-stuck-stop', sessionId: 's', id: 'proc:s:1:2' }), undefined)
  assert.equal(commandProblem({ type: 'hub-stuck-dismiss', sessionId: 's', id: 'a' }), undefined)
  assert.equal(commandProblem({ type: 'hub-stuck-fix', sessionId: 's', id: 'agent:s:a1' }), undefined)
  assert.match(commandProblem({ type: 'hub-stuck-stop', sessionId: 's', pid: 42 })!, /id/)
  const h = new HubService()
  h.runner = () => true
  assert.equal((handleHub(h, 'POST', '/hub/command', JSON.stringify({ type: 'hub-stuck-stop', sessionId: 's', id: 'a' })) as { status: number }).status, 403)
  assert.equal((handleHub(h, 'POST', `/hub/command?token=${h.token}`, JSON.stringify({ type: 'hub-stuck-stop', sessionId: 's', id: 'a' })) as { status: number }).status, 204)
})

// ps output for one hot shell under claude, sampled at `at` with etime truncated to whole seconds, as ps does.
const psAt = (at: number, born: number, cpu = 95, rss = 100 << 10) => {
  const e = Math.floor((at - born) / 1000), mm = Math.floor(e / 60), ss = e % 60
  return [`  100     1   1.0  1000  99:00 claude`, `  777   100  ${cpu}  ${rss}  ${mm}:${String(ss).padStart(2, '0')} node hot.js`].join('\n')
}

test('a moving clock: one process keeps one id across samples, so CPU fires after 5 min and a Dismiss holds', () => {
  const born = T0 - 90_400 // a start that is not on a whole second
  const w = newWatch(), snoozes = new Map<string, number>()
  const ids: string[] = []
  // Samples about 30 s apart with sub-second drift either way.
  const times = [0, 30_480, 60_910, 91_020, 121_600, 150_150, 181_990, 210_700, 240_330, 270_850, 300_420, 331_100].map(d => T0 + d)
  let fired: number | undefined
  for (const at of times) {
    const items = detect(input({ procs: parsePs(psAt(at, born), at) }), w, at)
    if (items.length && fired === undefined) fired = at
    ids.push(...items.map(i => i.id))
  }
  assert.ok(fired !== undefined && fired - T0 >= STUCK.cpuForMs && fired - T0 < STUCK.cpuForMs + STUCK.sampleMs, `fired at ${fired && fired - T0}`)
  assert.equal(new Set(ids).size, 1)
  snoozes.set(ids[0], times.at(-1)!)
  const later = T0 + 361_300
  assert.deepEqual(snoozed(detect(input({ procs: parsePs(psAt(later, born), later) }), w, later), snoozes, later), [])
})

test('a moving clock: a memory item and a job item read the same each sample, start and all', () => {
  const born = T0 - 40 * MIN - 700
  const w = newWatch()
  const job = prog({ jobs: [{ id: 'j1', command: 'node hot.js', startedAt: T0 - 40 * MIN }] })
  const at1 = T0 + 200, at2 = T0 + 30_900
  const mem = (at: number) => detect(input({ procs: parsePs(psAt(at, born, 1, 3 * 1024 ** 2), at) }), w, at)
  assert.deepEqual(mem(at1).map(i => [i.id, i.started]), mem(at2).map(i => [i.id, i.started]))
  const j = (at: number) => detect(input({ progress: [job], procs: parsePs(psAt(at, born, 1), at) }), w, at).map(i => JSON.stringify(i))
  assert.deepEqual(j(at1), j(at2))
})

test('canStop refuses a target with a protected process anywhere under it', () => {
  // 300 runs a dev server on port 3000 (protected) as its child.
  const ps = [...tree(), proc(500, 300, { command: 'next dev -p 3000', start: T0 - 20 * MIN })]
  const at = (pid: number) => ({ pid, start: ps.find(p => p.pid === pid)!.start })
  assert.match(canStop(ps, at(200), 100, new Set([500]))!, /protected/)
  assert.match(canStop(ps, at(300), 100, new Set([500]))!, /protected/)
  assert.equal(canStop(ps, at(400), 100, new Set([500])), undefined)
})

test('sampling cadence: every 30 s while a chat works, every 5 min when all are idle', () => {
  assert.equal(sampleDue(undefined, false, T0), true)
  assert.equal(sampleDue(T0, true, T0 + 29_000), false)
  assert.equal(sampleDue(T0, true, T0 + 30_000), true)
  assert.equal(sampleDue(T0, false, T0 + 4 * MIN), false)
  assert.equal(sampleDue(T0, false, T0 + 5 * MIN), true)
})

test('fixText: agent asks the lead to SendMessage or redo; job and process say what was stopped', () => {
  const agent = { id: 'agent:s:a1b2', kind: 'agent' as const, sessionId: 's', what: 'engineer subagent: no tool call', since: T0 - 12 * MIN }
  assert.equal(fixText(agent, T0), 'Subagent engineer (a1b2) has been quiet 12 min. Check its last output; if it is waiting or looping, SendMessage it to continue with a narrower next step, or stop it and redo the step yourself.')
  const job = { id: 'job:s:j1', kind: 'job' as const, sessionId: 's', what: 'Background job "tests": no new output', since: T0 - 20 * MIN, pid: 200, command: 'pnpm test' }
  const stopped = fixText(job, T0, true)
  assert.match(stopped, /^Switchboard stopped background job "tests": no new output for 20 min \(pnpm test\)\./)
  assert.match(stopped, /rerun it .*timeout.*run_in_background/)
  assert.match(fixText({ ...job, pid: undefined }, T0, false), /^Background job "tests": no new output for 20 min \(pnpm test\)\. Stop it/)
  const proc = { id: 'proc:s:300:1', kind: 'process' as const, sessionId: 's', what: 'Process using a lot of CPU', since: T0 - 6 * MIN, pid: 300, command: 'node x' }
  assert.match(fixText(proc, T0, true), /^Switchboard stopped process using a lot of CPU for 6 min \(pid 300: node x\)\./)
})

test('fixDue: once each, after twice the kind threshold', () => {
  const at = (kind: 'agent' | 'job' | 'process', min: number, what = '') => ({ id: `${kind}:${min}`, kind, sessionId: 's', what, since: T0 - min * MIN })
  const done = new Set<string>()
  const items = [at('agent', 19), at('agent', 21), at('job', 29, 'x: no new output'), at('job', 31, 'x: no new output'), at('job', 59, 'x: no end'), at('process', 9), at('process', 11)]
  assert.deepEqual(fixDue(items, done, T0).map(i => i.id), ['agent:21', 'job:31', 'process:11'])
  assert.deepEqual(fixDue(items, done, T0), [])
})

test('dueFix: only owned chats, shown (not dismissed) items, once each', async () => {
  const { HubService } = await import('../src/hub/hub-service')
  const h = new HubService()
  h.hook({ session_id: 's', hook_event_name: 'SessionStart', cwd: '/r' }, T0)
  // The lead's turn is over, so a note can go now.
  h.set({ progress: h.get().progress.map(p => ({ ...p, waiting: true })) }, T0)
  const old = (id: string, sessionId = 's') => ({ id, kind: 'agent' as const, sessionId, what: 'qa subagent: no tool call', since: T0 - 30 * MIN })
  h.setStuck([old('agent:s:a'), old('agent:s:b'), old('agent:x:c', 'x')], T0)
  h.snooze('agent:s:b', T0)
  assert.deepEqual(h.dueFix(T0).fix.map(i => i.id), ['agent:s:a'])
  assert.deepEqual(h.dueFix(T0), { fix: [], paused: [] })
})

test('waitsOnUser: an ask or needs-you only; a loop is not a wait', () => {
  assert.equal(waitsOnUser(prog()), undefined)
  assert.match(waitsOnUser(prog({ state: 'needs-you', question: 'Which port?' }))!, /Which port\?/)
  assert.match(waitsOnUser(prog({ asks: [{ id: 'q', kind: 'permission', tool: 'Bash', preview: 'rm x', options: [] }] }))!, /permission for Bash/)
  const call = { tool: 'Bash', target: 'curl :8080', role: 'qa', at: T0 }
  assert.equal(waitsOnUser(prog({ tools: Array(8).fill(call) })), undefined)
})

test('loops: six identical calls, never polling ones', () => {
  const call = { tool: 'Bash', target: 'curl :8080', role: 'qa', at: T0 }
  assert.equal(loops(prog({ tools: Array(6).fill(call) })), 'Bash curl :8080')
  assert.equal(loops(prog({ tools: Array(5).fill(call) })), undefined)
  for (const poll of [{ tool: 'BashOutput', target: 'b1' }, { tool: 'TaskOutput' }, { tool: 'Monitor' }, { tool: 'ScheduleWakeup' }, { tool: 'Bash', target: 'sleep 30' }, { tool: 'Bash', target: 'wait' }, { tool: 'mcp__chat-wait__chats_wait', target: 'hub engineer' }])
    assert.equal(loops(prog({ tools: Array(8).fill({ ...call, ...poll }) })), undefined, poll.tool)
  const agent = { id: 'agent:s:a1', kind: 'agent' as const, sessionId: 's', what: 'qa subagent: no tool call', since: T0 - 12 * MIN }
  assert.match(fixText(agent, T0, false, 'Bash curl :8080'), /repeated Bash curl :8080/)
})

test('waiting on user -> no auto-fix, no nudge, one notice', async () => {
  const { HubService } = await import('../src/hub/hub-service')
  const h = new HubService()
  h.hook({ session_id: 's', hook_event_name: 'SessionStart', cwd: '/r' }, T0)
  const state = (o: Partial<ChatProgress>) => h.set({ progress: h.get().progress.map(p => (p.sessionId === 's' ? { ...p, ...o } : p)) }, T0)
  state({ state: 'needs-you', question: 'Deploy now?' })
  const job = (id: string) => ({ id, kind: 'job' as const, sessionId: 's', what: 'Background job: no end', since: T0 - 90 * MIN, pid: 5, started: 1 })
  h.setStuck([job('job:s:j'), job('job:s:k')], T0)
  assert.deepEqual(h.unseenStuck(), [])
  const first = h.dueFix(T0)
  assert.deepEqual(first.fix, [])
  // One notice for the chat, however many items it has.
  assert.deepEqual(first.paused.map(p => p.sessionId), ['s'])
  assert.match(first.paused[0].why, /Deploy now\?/)
  assert.deepEqual(h.dueFix(T0 + MIN), { fix: [], paused: [] })
  // Answered: the chat works again, so the items can be fixed; a new wait gets a new notice.
  state({ state: 'working', question: undefined })
  assert.deepEqual(h.dueFix(T0 + 2 * MIN).fix.map(i => i.id), ['job:s:j', 'job:s:k'])
  state({ state: 'needs-you', question: 'Again?' })
  assert.equal(h.dueFix(T0 + 3 * MIN).paused.length, 1)
})

test('dueFix: no auto-fix for a chat held by the usage pause or a limit retry', async () => {
  const { HubService } = await import('../src/hub/hub-service')
  const h = new HubService()
  for (const id of ['p', 'r']) h.hook({ session_id: id, hook_event_name: 'SessionStart', cwd: '/r' }, T0)
  h.hook({ session_id: 'r', cwd: '/r', hook_event_name: 'StopFailure', error: 'rate_limit', last_assistant_message: 'resets 11:50pm (America/Los_Angeles)' }, T0)
  h.set({ pause: { kind: 'five_hour', percent: 99, resumeAt: T0 + 60 * MIN, chats: [{ sessionId: 'p' }] } }, T0)
  const job = (sessionId: string) => ({ id: `job:${sessionId}:j`, kind: 'job' as const, sessionId, what: 'Background job: no end', since: T0 - 90 * MIN, pid: 5, started: 1 })
  h.setStuck([job('p'), job('r')], T0)
  assert.deepEqual(h.dueFix(T0), { fix: [], paused: [] })
  h.set({ pause: undefined }, T0)
  assert.deepEqual(h.dueFix(T0 + MIN).fix.map(i => i.id), ['job:p:j'])
})

test('dueFix: a quiet job note waits for the lead turn to end, so a job that ends first sends none', async () => {
  const { HubService } = await import('../src/hub/hub-service')
  const h = new HubService()
  h.hook({ session_id: 's', hook_event_name: 'SessionStart', cwd: '/r' }, T0)
  const sub = { id: 'j1', task: 'b1', agent: 'a1', command: 'codex exec - > "$d/log"', startedAt: T0 - 40 * MIN }
  const sample = (now: number, finished: string[] = []) => h.setStuck(detect(input({ progress: [prog({ subJobs: [sub] })], procs: [], outAt: new Map([['j1', T0 - 40 * MIN]]), finished: new Set(finished) }), newWatch(), now), now)
  sample(T0)
  assert.deepEqual(h.get().stuck?.map(i => i.id), ['job:s:j1'])
  // Mid-turn: Claude Code holds the note until the turn ends, by which time the job may be over.
  assert.deepEqual(h.dueFix(T0).fix, [])
  // The job ends, then the turn: the sample at turn end has no item, so no note.
  h.set({ progress: h.get().progress.map(p => ({ ...p, waiting: true })) }, T0 + MIN)
  sample(T0 + MIN, ['j1'])
  assert.deepEqual(h.dueFix(T0 + MIN).fix, [])
  // Still running when the turn ends: the note goes then.
  sample(T0 + 2 * MIN)
  assert.deepEqual(h.dueFix(T0 + 2 * MIN).fix.map(i => i.id), ['job:s:j1'])
})

test('dueFix: a quiet subagent note waits for the turn end too, so one that finished first sends none', async () => {
  const { HubService } = await import('../src/hub/hub-service')
  const h = new HubService()
  h.hook({ session_id: 's', hook_event_name: 'SessionStart', cwd: '/r' }, T0)
  const quiet = prog({ running: ['a1'], roles: [{ id: 'a1', role: 'qa', state: 'active', startedAt: T0 - 30 * MIN, at: T0 - 25 * MIN }] })
  h.setStuck(detect(input({ progress: [quiet], procs: [] }), newWatch(), T0), T0)
  assert.deepEqual(h.get().stuck?.map(i => i.id), ['agent:s:a1'])
  assert.deepEqual(h.dueFix(T0).fix, [])
  // The subagent finished, then the turn ended: the sample then has no item.
  h.set({ progress: h.get().progress.map(p => ({ ...p, waiting: true })) }, T0 + MIN)
  h.setStuck(detect(input({ progress: [prog({ waiting: true })], procs: [] }), newWatch(), T0 + MIN), T0 + MIN)
  assert.deepEqual(h.dueFix(T0 + MIN).fix, [])
})

test('stopStuck ends a run of a Codex chat, never the chat, a shared Codex server or a run of another chat', { skip: process.platform === 'win32' }, async t => {
  const { spawn } = await import('child_process')
  const { hub } = await import('../src/hub/hub-service')
  const { stopStuck } = await import('../src/hub/stuck-sampler')
  // Shells named codex, each with a run under it; the second one's run sits under a shared Codex server.
  const codex = (script: string) => { const p = spawn('/bin/sh', ['-c', script], { argv0: 'codex', stdio: ['ignore', 'pipe', 'ignore'] }); t.after(() => { p.kill('SIGKILL') }); return p }
  const line = (p: ReturnType<typeof codex>) => new Promise<number>(r => p.stdout!.once('data', d => r(Number(String(d).trim()))))
  const a = codex('sleep 60 & echo $!; wait'), b = codex(`bash -c 'exec -a "codex app-server" sleep 60' & echo $!; wait`)
  const [runA, server] = await Promise.all([line(a), line(b)])
  t.after(() => { for (const pid of [runA, server]) try { process.kill(pid, 'SIGKILL') } catch { /* gone */ } })
  await new Promise(r => setTimeout(r, 300))
  const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
  const chat = (sessionId: string): ChatRow => ({ pid: 0, sessionId, name: sessionId, cwd: '/r', link: '', live: true, why: [], ai: 'codex' })
  const run = (pid: number, sessionId: string) => ({ id: `${pid}:1`, pid, kind: 'test' as const, name: 'pnpm test', sessionId, startedAt: Date.now(), cores: 1, peak: 1, cpuSec: 1, rss: 1, procs: 1 })
  const was = hub.get()
  t.after(() => hub.set({ chats: was.chats, macLoad: was.macLoad }))
  hub.set({ chats: [chat('cx-a'), chat('cx-b')], macLoad: { jobs: [run(runA, 'cx-a'), run(runA, 'cx-b'), run(a.pid!, 'cx-a'), run(server, 'cx-b')] } as unknown as MacLoad })
  const open = [{ sessionId: 'cx-a', pid: a.pid, at: Date.now() }, { sessionId: 'cx-b', pid: b.pid, at: Date.now() }]
  assert.match((await stopStuck('cx-a', `${runA}:1`, []))!, /not running/)
  assert.match((await stopStuck('cx-a', `${runA}:1`, [{ ...open[0], at: Date.now() - 60_000 }]))!, /not running/)
  assert.match((await stopStuck('cx-b', `${runA}:1`, open))!, /not under/)
  assert.match((await stopStuck('cx-a', `${a.pid}:1`, open))!, /chat itself/)
  assert.match((await stopStuck('cx-b', `${server}:1`, open))!, /protected/)
  assert.ok(alive(runA) && alive(server))
  assert.equal(await stopStuck('cx-a', `${runA}:1`, open), undefined)
  for (let i = 0; i < 40 && alive(runA); i++) await new Promise(r => setTimeout(r, 50))
  assert.equal(alive(runA), false)
})

test('exited: a background shell output file that ends on its exit line', async () => {
  const fs = await import('fs'), os = await import('os'), path = await import('path')
  const { exited } = await import('../src/hub/stuck-sampler')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-'))
  const at = (name: string, text: string) => { const f = path.join(dir, name); fs.writeFileSync(f, text); return f }
  assert.equal(exited(at('a.output', 'codex exit 0\nReport\n[exited with code 0]\n')), true)
  assert.equal(exited(at('b.output', 'x'.repeat(5000) + '\n[exited with code 137]')), true)
  assert.equal(exited(at('c.output', 'still going\n')), false)
  assert.equal(exited(at('d.output', '[exited with code 0]\nmore output\n')), false)
  assert.equal(exited(path.join(dir, 'none.output')), false)
  fs.rmSync(dir, { recursive: true, force: true })
})

const hit = (id: string, sessionId: string) => ({ id, kind: 'job' as const, sessionId, what: 'x', since: T0 })

test('byOwner: the owner alone decides a chat; unclaimed chats keep this window sample', async () => {
  const { byOwner } = await import('../src/hub/stuck')
  // This window owns a; b is owned elsewhere and that window found nothing; c is nobody's.
  const mine = [hit('a1', 'a'), hit('b-stale', 'b'), hit('c1', 'c')]
  const other = { owned: ['b', 'd'], stuck: [hit('d1', 'd')] }
  assert.deepEqual(byOwner(mine, id => id === 'a', [other]).map(i => i.id), ['a1', 'c1', 'd1'])
  // Its own items for a chat the other window owns never win, and an item the owner did not list for it is ignored.
  assert.deepEqual(byOwner([], () => false, [{ owned: ['x'], stuck: [hit('x1', 'x'), hit('y1', 'y')] }]).map(i => i.id), ['x1'])
})

test('detect: a done or idle chat is never stuck, and its leftovers do not show', () => {
  const job = { jobs: [{ id: 'j1', label: 'run', startedAt: T0 - 90 * MIN }] }
  assert.equal(detect(input({ progress: [prog(job)], procs: [] }), newWatch(), T0).length, 1)
  for (const state of ['done', 'idle'] as const) assert.deepEqual(detect(input({ progress: [prog({ ...job, state })], procs: [] }), newWatch(), T0), [])
})

test('hub: stuck items of a chat that went done or idle drop from the shown list', async () => {
  const { HubService } = await import('../src/hub/hub-service')
  const h = new HubService()
  h.hook({ session_id: 's', cwd: '/r', hook_event_name: 'SessionStart' }, T0)
  h.setStuck([hit('a', 's')], T0)
  assert.deepEqual(h.get().stuck?.map(i => i.id), ['a'])
  h.hook({ session_id: 's', cwd: '/r', hook_event_name: 'Stop', last_assistant_message: 'ok' }, T0 + 1000)
  h.setStuck([hit('a', 's')], T0 + 2000)
  assert.deepEqual(h.get().stuck ?? [], [])
})

test('hub: subagent jobs the transcript ends leave progress in every window', async () => {
  const { HubService } = await import('../src/hub/hub-service')
  const h = new HubService()
  h.hook({ session_id: 's', cwd: '/r', hook_event_name: 'SessionStart' }, T0, true)
  const sub = { session_id: 's', cwd: '/r', agent_id: 'a1', agent_type: 'qa', hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'j9', tool_input: { command: 'sleep 999', run_in_background: true } }
  h.hook({ session_id: 's', cwd: '/r', agent_id: 'a1', agent_type: 'qa', hook_event_name: 'SubagentStart' }, T0, true)
  h.hook(sub, T0 + 1, true)
  const had = h.get().progress[0].subJobs?.map(j => j.id)
  assert.deepEqual(had, ['j9'])
  h.endSubJobs(new Set(['j9']), T0 + 2)
  assert.equal(h.get().progress[0].subJobs, undefined)
})

test('two windows: B mirrors a chat A owns; B shows A\'s stuck items and A shows none of B\'s stale ones', async () => {
  const fs = await import('fs'), os = await import('os'), path = await import('path'), http = await import('http')
  const { HubService } = await import('../src/hub/hub-service')
  const { handleHub, tokenHeader } = await import('../src/hub/routes')
  const { readWindows, readOwnedStuck } = await import('../src/hub/dev')
  const mk = (mirror: boolean) => { const h = new HubService(); h.hook({ session_id: 's', cwd: '/r', hook_event_name: 'SessionStart' }, T0, mirror); return h }
  const A = mk(false), B = mk(true)
  const serve = async (h: InstanceType<typeof HubService>) => {
    const server = http.createServer((req, res) => { const r = handleHub(h, req.method, req.url, '', undefined, undefined, undefined, undefined, undefined, tokenHeader(req.headers)) as { status: number; body: string }; res.writeHead(r.status).end(r.body) })
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
    return { server, port: (server.address() as { port: number }).port }
  }
  const a = await serve(A), b = await serve(B)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-own-'))
  // Live pids: this process and its parent stand in for two windows.
  fs.writeFileSync(path.join(dir, `a-${process.pid}.json`), JSON.stringify({ pid: process.pid, port: a.port, hubToken: A.token, workspace: '/r' }))
  fs.writeFileSync(path.join(dir, `b-${process.ppid}.json`), JSON.stringify({ pid: process.ppid, port: b.port, hubToken: B.token, workspace: '/r' }))
  try {
    const { byOwner } = await import('../src/hub/stuck')
    const wins = readWindows(dir), win = (pid: number) => wins.find(w => w.pid === pid)!
    // A saw the job end; B kept it and found it stuck. A's sample is the owner's.
    A.setStuck([hit('real', 's')], T0)
    const others = async (self: number) => (await Promise.all(wins.filter(w => w.pid !== self).map(w => readOwnedStuck(w)))).filter((o): o is NonNullable<typeof o> => !!o)
    B.setStuck(byOwner([hit('stale', 's')], id => B.owns(id), await others(process.ppid)), T0)
    assert.deepEqual(B.get().stuck?.map(i => i.id), ['real'])
    // The owner clears it; B follows on its next sample, and a window that stays silent changes nothing.
    A.setStuck([], T0 + 1)
    B.setStuck(byOwner([hit('stale', 's')], id => B.owns(id), await others(process.ppid)), T0 + 1)
    assert.deepEqual(B.get().stuck ?? [], [])
    assert.equal(await readOwnedStuck({ ...win(process.pid), port: 1 }, 200), undefined)
  } finally {
    a.server.closeAllConnections(); b.server.closeAllConnections()
    await new Promise(r => a.server.close(r)); await new Promise(r => b.server.close(r))
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
