import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as path from 'path'
import { codexRound } from '../src/hub/indefinite'
import { lastCodexTurn } from '../src/hub/ais'

const chat = (o: object = {}) => ({ pid: 0, sessionId: 'c1', cwd: '/x', link: '', live: true, why: [], ai: 'codex' as const, status: 'idle', updatedAt: 2000, ...o }) as never
const prog = (state: string) => ({ sessionId: 'c1', state }) as never

describe('codexRound', () => {
  it('sends another round once per ended turn', () => {
    const once = new Map<string, number>()
    assert.equal(codexRound(chat(), undefined, { on: 1000 }, once), 'send')
    once.set('c1', 2000)
    assert.equal(codexRound(chat(), undefined, { on: 1000 }, once), undefined)
    assert.equal(codexRound(chat({ updatedAt: 3000 }), undefined, { on: 1000 }, once), 'send')
  })
  it('stops when the answer ends with the done line', () => {
    assert.equal(codexRound(chat(), undefined, { on: 1000, answer: 'All clear.\nRun indefinitely: done' }, new Map()), 'done')
    assert.equal(codexRound(chat(), undefined, { on: 1000, answer: 'not Run indefinitely: done yet' }, new Map()), 'send')
  })
  it('leaves working, asking, interrupted, held and off chats alone', () => {
    const go = (o: object, c = chat(), p?: unknown) => codexRound(c, p as never, { on: 1000, ...o }, new Map())
    assert.equal(go({}, chat({ status: 'busy' })), undefined)
    assert.equal(go({}, chat(), prog('working')), undefined)
    assert.equal(go({}, chat(), prog('needs-you')), undefined)
    assert.equal(go({ aborted: true }), undefined)
    assert.equal(go({ held: true }), undefined)
    assert.equal(go({ on: undefined }), undefined)
    assert.equal(go({}, chat({ updatedAt: 900 })), undefined)
    assert.equal(go({}, chat({ ai: 'claude' })), undefined)
  })
  it('reads the last answer and an interrupt from a rollout', () => {
    const ev = (payload: object) => JSON.stringify({ type: 'event_msg', payload })
    assert.deepEqual(lastCodexTurn([ev({ type: 'agent_message', message: 'a' }), ev({ type: 'task_complete', last_agent_message: 'b\nRun indefinitely: done' })]), { answer: 'b\nRun indefinitely: done', aborted: false })
    assert.equal(lastCodexTurn([ev({ type: 'task_started' }), ev({ type: 'turn_aborted' })]).aborted, true)
    assert.equal(lastCodexTurn([ev({ type: 'turn_aborted' }), ev({ type: 'task_started' })]).aborted, false)
  })
})

import { runGate, budgetEnd, usageLine, roundText, INDEFINITE_ROUND } from '../src/hub/indefinite'

describe('runGate', () => {
  it('passes on exit 0', async () => {
    assert.deepEqual(await runGate('npm test', '/x', async () => ({ code: 0, out: 'ok' })), { ok: true })
  })
  it('keeps the last 20 lines of a failure, redacted', async () => {
    const out = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n') + '\nkey sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789'
    const r = await runGate('npm test', '/x', async () => ({ code: 1, out }))
    assert.equal(r.ok, false)
    if (r.ok) return
    assert.equal(r.out.split('\n').length, 20)
    assert.ok(!r.out.includes('line 5\n'))
    assert.ok(!r.out.includes('abcdefghijklmnopqrstuvwxyz0123456789'))
  })
  it('treats a throw as a failure', async () => {
    const r = await runGate('x', '/x', async () => { throw new Error('timed out') })
    assert.equal(r.ok, false)
    if (!r.ok) assert.match(r.out, /gate did not finish: timed out/)
  })
})

describe('runGate throw', () => {
  it('redacts a thrown error', async () => {
    const r = await runGate('x', '/x', async () => { throw new Error('boom sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789') })
    assert.equal(r.ok, false)
    if (!r.ok) assert.ok(!r.out.includes('abcdefghijklmnopqrstuvwxyz0123456789'))
  })
})

describe('budgetEnd', () => {
  const H = 3_600_000
  it('ends on hours or cost, not before', () => {
    assert.equal(budgetEnd({ maxHours: 2 }, 0, 1 * H, undefined), undefined)
    assert.match(budgetEnd({ maxHours: 2 }, 0, 2 * H, undefined)!, /budget reached \(not a success\)/)
    assert.match(budgetEnd({ maxCostUsd: 5 }, 0, 1, 5)!, /budget reached/)
    assert.equal(budgetEnd({ maxCostUsd: 5 }, 0, 1, 4.9), undefined)
  })
  it('skips the cost cap when cost is unknown', () => {
    assert.equal(budgetEnd({ maxCostUsd: 5 }, 0, 1, undefined), undefined)
  })
  it('no budget never ends', () => assert.equal(budgetEnd(undefined, 0, 99 * H, 99), undefined))
})

describe('usageLine and roundText', () => {
  it('formats cost and hours', () => {
    assert.equal(usageLine(0, 90 * 60_000, 1.234), 'used $1.23 over 1.5h')
    assert.equal(usageLine(0, 3_600_000, undefined), 'used over 1h')
  })
  it('appends a failed gate to the round', () => {
    assert.equal(roundText(undefined, ''), INDEFINITE_ROUND)
    const t = roundText('npm test', 'boom')
    assert.ok(t.startsWith(INDEFINITE_ROUND))
    assert.match(t, /gate `npm test` failed[\s\S]*boom/)
  })
  it('runs risk-assess before the done line', () => {
    assert.match(INDEFINITE_ROUND, /risk-assess skill[^`]*`Run indefinitely: done`/)
  })
})

import { goalFor, goalCheck } from '../src/hub/indefinite'

describe('goal files for Codex rounds', () => {
  const repo = path.join(path.parse(process.cwd()).root, 'repo')
  const goalFile = path.join(repo, '.switchboard', 'goals', 't1.md')
  const files: Record<string, string> = { [goalFile]: '# Goal\n\nCheck: `make check`\n' }
  const read = (p: string) => { if (p in files) return files[p]; throw new Error('missing') }
  it('finds the goal from a subfolder by walking up to the project root', () => {
    assert.deepEqual(goalFor(path.join(repo, 'web', 'app'), 't1', read), { file: goalFile, dir: repo, text: files[goalFile] })
    assert.equal(goalFor(repo, 'other', read), undefined)
  })
  it('reads the Check line, none when missing', () => {
    assert.equal(goalCheck('x\nCheck: `pnpm test auth` \n'), 'pnpm test auth')
    assert.equal(goalCheck('no check here'), undefined)
  })
  it('points the round at the goal file and keeps the failed output', () => {
    const t = roundText('make check', 'boom', '/repo/.switchboard/goals/t1.md')
    assert.match(t, /goal in \/repo\/\.switchboard\/goals\/t1\.md/)
    assert.match(t, /Run indefinitely: done/)
    assert.match(t, /boom/)
    assert.doesNotMatch(t, /audit the project/)
  })
})

import { goalHandoffLine } from '../src/hub/indefinite'

describe('goal across a Codex handoff', () => {
  it('tells the fresh Codex chat to copy the goal under its own id', () => {
    const line = goalHandoffLine({ file: '/repo/.switchboard/goals/old.md', dir: '/repo' })
    assert.match(line, /\/repo\/\.switchboard\/goals\/old\.md/)
    assert.match(line, /\$CODEX_THREAD_ID/)
    assert.match(line, /\/goal/)
  })
})

import { autopilotEnd, autopilotRound, isScout, roundNo, scoutRound, timeLeft, unfinished, wrapMax, wrapMore, wrapRound } from '../src/hub/indefinite'

describe('Autopilot', () => {
  it('counts logged rounds only and scouts every fourth', () => {
    assert.equal(roundNo(undefined), 1)
    assert.equal(roundNo('# Summary\n## Round 1\n## Round 2 (scout)\n### Round 3\n## Round 4'), 4)
    assert.deepEqual([3, 4, 5, 8].map(isScout), [false, true, false, true])
  })
  it('counts down to zero and gives the cost cap priority over Stop, and Stop over the time cap', () => {
    const b = { maxHours: 3, maxCostUsd: 5 }, end = 3 * 3_600_000
    assert.equal(timeLeft({}, 0, 1), 'until stopped')
    assert.equal(timeLeft(b, 0, 1_800_000), '2.5 h left')
    assert.equal(timeLeft(b, 0, end * 2), '0.0 h left')
    assert.equal(autopilotEnd(b, 0, end - 16 * 60_000, undefined), undefined)
    assert.equal(autopilotEnd(b, 0, end - 14 * 60_000, undefined), 'time is up')
    assert.equal(autopilotEnd(b, 0, 1, 5), 'cost cap reached')
    assert.equal(autopilotEnd(b, 0, end, 5), 'cost cap reached')
    assert.equal(autopilotEnd({ ...b, stopAt: 1 }, 0, end, 4), 'stopped by you')
  })
  it('Codex ignores Goal completion and wraps until it says it stopped, or the wraps run out', () => {
    const turn = { on: 1000, autopilot: true, answer: 'Run indefinitely: done' }
    assert.equal(codexRound(chat(), undefined, turn, new Map()), 'send')
    assert.equal(codexRound(chat(), undefined, { ...turn, answer: 'Autopilot: stopped' }, new Map()), 'send')
    assert.equal(codexRound(chat(), undefined, { ...turn, end: 'time is up', answer: 'Autopilot: stopped' }, new Map()), 'done')
    assert.equal(codexRound(chat(), undefined, { ...turn, end: 'time is up', wraps: 1 }, new Map()), 'send')
    assert.equal(codexRound(chat(), undefined, { ...turn, end: 'time is up', wraps: wrapMax('time is up') }, new Map()), 'done')
    assert.equal(codexRound(chat(), undefined, { ...turn, end: 'cost cap reached', wraps: 1 }, new Map()), 'done')
    assert.equal(codexRound(chat(), undefined, { ...turn, held: true }, new Map()), undefined)
  })

  const mod = require('../kit/mods/usage-meter/hooks/indefinite')
  const { feed, held } = require('../kit/mods/usage-meter/hooks/state')
  it('asks for the same wrap-up from the mod and the extension', () => {
    for (const reason of ['stopped by you', 'time is up']) {
      assert.equal(mod.wrapRound(reason, 7), wrapRound(reason, 7))
      assert.equal(mod.wrapMore(reason), wrapMore(reason))
      assert.equal(mod.wrapMax(reason), wrapMax(reason))
      assert.equal(mod.unfinished(reason), unfinished(reason))
    }
    assert.match(wrapRound('stopped by you', 7), /Finish the item you are on, and everything that belongs to it/)
  })
  for (const [id, limit, reason] of [
    ['pause', { stopAt: 5 }, 'stopped by you'],
    ['handoff', { maxHours: 1 }, 'time is up'],
    ['hold', { maxHours: 1 }, 'time is up'],
  ] as const) {
    it(`Claude defers a due wrap during a ${id}`, async () => {
      const engine = {
        clock: { now: async () => 3_600_001 }, env: { get: async () => '/home' },
        session: { id: async () => id, cwd: async () => '/repo' },
        fs: { read: async () => JSON.stringify({ [id]: { onAt: 1, autopilot: true, ...limit } }) },
      }
      if (id === 'pause') feed.pausing = 1
      if (id === 'handoff') feed.handedOff = id
      if (id === 'hold') Object.assign(held, { id, hold: { resetsAt: 3_600_002 } })
      try {
        assert.equal(await mod.indefiniteStop(engine, ''), undefined)
      } finally {
        feed.pausing = feed.handedOff = held.hold = undefined
      }
      assert.equal(await mod.indefiniteStop(engine, ''), wrapRound(reason, 1))
    })
  }
  const onAt = 1_000_000
  const cfg = { onAt, autopilot: true, maxHours: 3, gate: 'make check', stopAt: undefined as number | undefined }
  let now = onAt, log = '', exitCode = 0
  const engine = {
    clock: { now: async () => now }, env: { get: async () => '/home' },
    session: { id: async () => 'chat', cwd: async () => '/repo', usage: async () => ({}) },
    fs: { read: async (p: string) => p.endsWith('indefinite.json') ? JSON.stringify({ chat: cfg }) : p === '/repo/.switchboard/autopilot/log.md' ? log : 'Check: `wrong`', list: async () => [] },
    process: { run: async () => ({ exitCode, stdout: 'failure', stderr: '' }) },
  }
  it('Claude blocks both ask tools immediately, including in the first prompt', async () => {
    for (const tool of ['AskUserQuestion', 'mcp__switchboard__ask']) assert.match(await mod.indefiniteDenial(engine, tool), /Autopilot is on:.*for-you.md/)
    assert.match(await mod.indefiniteAsk(engine), /user is away/)
    assert.equal(await mod.indefiniteDenial(engine, 'Read'), undefined)
  })
  it('Claude keeps running on a passing gate, scouts with the failed tail, and on Stop goes on until the item is finished', async () => {
    const next = () => mod.indefiniteStop(engine, 'Run indefinitely: done')
    const first = await next()
    assert.match(first, /round 1, 3.0 h left/)
    assert.equal(first, autopilotRound(1, '3.0 h left', onAt))
    log = '## Round 1\n## Round 2\n## Round 3'
    exitCode = 1
    now += 1_800_000
    assert.equal(await next(), scoutRound(4, '2.5 h left', onAt) + '\n\nThe gate `make check` failed. Its last output:\nfailure')
    cfg.stopAt = ++now
    assert.equal(await next(), wrapRound('stopped by you', onAt))
    now += 60_000
    assert.equal(await next(), wrapMore('stopped by you'))
    now += 60_000
    assert.equal(await mod.indefiniteStop(engine, 'All done.\nAutopilot: stopped'), undefined)
    assert.equal(await mod.indefiniteCfg(engine), undefined)
  })
  // A chat of its own with a fake clock; at: this chat's flag, live: its subagents at work.
  const stopping = (run: string, at: object, live: () => object[] = () => []) => {
    const said: string[] = [], onAt = now - 1000
    const e = { ...engine, session: { ...engine.session, id: async () => run }, agent: { list: async () => live() },
      prompt: { submit: async ({ text }: { text: string }) => { said.push(text); return {} } },
      fs: { ...engine.fs, read: async (p: string) => p.endsWith('indefinite.json') ? JSON.stringify({ [run]: { onAt, autopilot: true, ...at } }) : '' } }
    return { e, said }
  }
  const { st } = require('../kit/mods/usage-meter/hooks/state')
  it('a stopping chat that answers within seconds still ends', async () => {
    const { e, said } = stopping('quick', { stopAt: 5 })
    let turns = 0
    while (await mod.indefiniteCfg(e, true)) {
      assert.ok(++turns < 20)
      if (!(await mod.indefiniteStop(e, 'still at it')) && st.cut) { now = st.cut.due; await mod.retryCut(e) }
      now += 3_000
    }
    assert.equal(turns, wrapMax('stopped by you') + 1)
    assert.ok(said.length && said.every(t => t.endsWith(wrapMore('stopped by you'))))
  })
  it('waiting for its own subagents uses up no wrap-up turn', async () => {
    let agents: object[] = [{ id: 'a', status: 'running' }]
    const { e, said } = stopping('waits', { stopAt: 5 }, () => agents)
    assert.equal(await mod.indefiniteStop(e, ''), wrapRound('stopped by you', now - 1000))
    for (let i = 0; i < 10; i++) { now += 60_000; assert.equal(await mod.indefiniteStop(e, 'waiting for qa'), undefined) }
    assert.ok(await mod.indefiniteCfg(e, true))
    // A report that never comes: it is asked again, and ends in the end.
    for (let i = 0; i < 9 && await mod.indefiniteCfg(e, true); i++) { now += 30 * 60_000; await mod.retryCut(e); now += 1000; await mod.indefiniteStop(e, 'waiting for qa') }
    assert.equal(said.length, wrapMax('stopped by you'))
    assert.equal(await mod.indefiniteCfg(e, true), undefined)
    const two = stopping('reports', { maxCostUsd: 1 }, () => agents)
    Object.assign(two.e.session, { usage: async () => ({ cost: { usd: 2 } }) })
    assert.equal(await mod.indefiniteStop(two.e, ''), wrapRound('cost cap reached', now - 1000))
    assert.equal(await mod.indefiniteStop(two.e, 'waiting for qa'), undefined)
    assert.ok(await mod.indefiniteCfg(two.e, true))
    agents = []
    assert.equal(await mod.indefiniteStop(two.e, 'Autopilot: stopped'), undefined)
    assert.equal(await mod.indefiniteCfg(two.e, true), undefined)
  })
  it('more time given while a stopping chat rests: no word of stopping', async () => {
    const flag: { stopAt?: number; setAt?: number } = { stopAt: 5 }
    const { e, said } = stopping('more', flag, () => [{ id: 'a', status: 'running' }])
    await mod.indefiniteStop(e, '')
    await mod.indefiniteStop(e, 'waiting for qa')
    delete flag.stopAt
    flag.setAt = now
    now = st.cut.due
    await mod.retryCut(e)
    assert.equal(said.length, 1)
    assert.match(said[0], /the loop is still on/)
  })
  it('a cost cap holds for a run that stops for another reason', () => {
    for (const end of [autopilotEnd, mod.autopilotEnd]) {
      assert.equal(end({ stopAt: 5, maxCostUsd: 1 }, 0, 10, 2), 'cost cap reached')
      assert.equal(end({ stopAt: 5, maxCostUsd: 1 }, 0, 10, 0.5), 'stopped by you')
    }
  })
  it('a stop typed in the terminal is known to a handoff until it is taken back', async () => {
    const { e } = stopping('typed', {})
    assert.equal(await mod.typedStop(e), false)
    await mod.noteWrap(e, 'stop autopilot')
    assert.equal(await mod.typedStop(e), true)
    await mod.noteWrap(e, 'keep going')
    assert.equal(await mod.typedStop(e), false)
  })
  it('Claude gives up on a wrap-up that never finishes and says so; past a cost cap it asks once', async () => {
    for (const [run, limit, reason] of [['stuck', { stopAt: 5 }, 'stopped by you'], ['costly', { maxCostUsd: 1 }, 'cost cap reached']] as const) {
      const stuck = { ...engine, session: { id: async () => run, cwd: async () => '/repo', usage: async () => ({ cost: { usd: 2 } }) },
        fs: { ...engine.fs, read: async (p: string) => p.endsWith('indefinite.json') ? JSON.stringify({ [run]: { onAt, autopilot: true, ...limit } }) : p.endsWith('.json') ? JSON.stringify({ pid: 1, port: 1, hubToken: 't', workspace: '/repo' }) : '' } }
      let asked = 0
      while (await mod.indefiniteStop(stuck, 'still at it')) { asked++; now += 60_000; assert.ok(asked < 20) }
      assert.equal(asked, wrapMax(reason))
      assert.equal(await mod.indefiniteCfg(stuck), undefined)
    }
  })
})

import { codexAutopilot } from '../src/hub/indefinite'

it('Codex scouts on round four and includes a failed gate instead of the goal prompt', () => {
  const log = '## Round 1\n## Round 2\n## Round 3'
  const text = codexAutopilot(log, { gate: 'check', maxHours: 1 }, 0, 1_800_000, 'oops')
  assert.equal(text, scoutRound(4, '0.5 h left', 0) + '\n\nThe gate `check` failed. Its last output:\noops')
  assert.equal(codexAutopilot(undefined, { gate: 'check' }, 0, 1, ''), autopilotRound(1, 'until stopped', 0))
})

it('a fresh Claude Autopilot chat ignores the previous Goal file', async () => {
  const mod = require('../kit/mods/usage-meter/hooks/indefinite')
  const engine = {
    clock: { now: async () => 5_000_000 }, env: { get: async () => '/home' },
    session: { id: async () => 'fresh', cwd: async () => '/repo' },
    fs: {
      list: async () => [{ name: '12345678-old.md' }],
      read: async (p: string) => p.endsWith('indefinite.json') ? JSON.stringify({ fresh: { onAt: 1, autopilot: true } }) : 'Check: `old`',
    },
  }
  assert.equal(await mod.carryGoal(engine, 'handoff-12345678.md'), undefined)
})

it('Claude wraps if the time cap expires during the gate', async () => {
  const mod = require('../kit/mods/usage-meter/hooks/indefinite')
  let now = 3_600_000
  const engine = {
    clock: { now: async () => now }, env: { get: async () => '/home' },
    session: { id: async () => 'timer', cwd: async () => '/repo', usage: async () => ({}) },
    fs: { read: async () => JSON.stringify({ timer: { onAt: 1, maxHours: 1, autopilot: true, gate: 'check' } }) },
    process: { run: async () => { now++; return { exitCode: 0 } } },
  }
  assert.equal(await mod.indefiniteStop(engine, ''), wrapRound('time is up', 1))
})
