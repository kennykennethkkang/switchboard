import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { CLAUDE_AFTER_MS, codexWait, endedOnLimit, fiveHourAt, limitReset, pauseDue, printRun, resumeOrder } from '../src/hub/limit-pause'

const resetMs = (v = '') => Date.parse(v)

describe('codexWait', () => {
  const now = new Date(2026, 11, 12, 5, 0).getTime()
  const text = "You've hit your usage limit. Try again at 5:40 AM."
  it('takes the message reset when no Codex window is full', () => {
    assert.equal(codexWait(text, [{ kind: 'codex_five_hour', percentUsed: 40, resetsAt: new Date(now + 9e6).toISOString() }], resetMs, now), 40 * 60_000)
  })
  it('takes a full week window over a sooner message reset, so the chat goes to Claude', () => {
    const wait = codexWait(text, [{ kind: 'codex_seven_day', percentUsed: 100, resetsAt: new Date(now + 3 * 86_400_000).toISOString() }], resetMs, now)
    assert.equal(wait, 3 * 86_400_000)
    assert.ok(wait! > CLAUDE_AFTER_MS)
  })
  it('ignores Claude windows and past resets, and is undefined with nothing to go on', () => {
    assert.equal(codexWait('usage limit', [{ kind: 'seven_day', percentUsed: 100, resetsAt: new Date(now + 9e6).toISOString() }, { kind: 'codex_five_hour', percentUsed: 100, resetsAt: new Date(now - 1000).toISOString() }], resetMs, now), undefined)
  })
})

describe('limitReset', () => {
  it('reads Codex "try again at" in local time', () => {
    const now = new Date(2026, 11, 12, 5, 0).getTime()
    assert.equal(limitReset("You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 6:47 AM.", now), new Date(2026, 11, 12, 6, 47).getTime())
  })
  // 2026-11-07 20:00 in Los Angeles (PST, UTC-8) is 2026-11-08 04:00 UTC.
  const now = Date.UTC(2026, 10, 8, 4, 0)
  it('reads the time in the named zone', () => {
    assert.equal(limitReset("You've hit your 5-hour limit · resets 11:50pm (America/Los_Angeles)", now), Date.UTC(2026, 10, 8, 7, 50))
    assert.equal(limitReset('resets 11:50pm (Asia/Tokyo)', now), Date.UTC(2026, 10, 8, 14, 50))
  })
  it('rolls a time already past over to the next day', () => {
    assert.equal(limitReset('resets 7pm (America/Los_Angeles)', now), Date.UTC(2026, 10, 9, 3, 0))
    assert.equal(limitReset('resets 12am (America/Los_Angeles)', now), Date.UTC(2026, 10, 8, 8, 0))
  })
  it('a 5-hour reset already past is stale, not tomorrow', () => {
    // Read at 8pm: 7pm was the 5h reset an hour ago, so the limit is over.
    assert.ok(limitReset("You've hit your 5-hour limit · resets 7pm (America/Los_Angeles)", now)! <= now)
    assert.equal(limitReset("You've hit your 5-hour limit · resets 11:50pm (America/Los_Angeles)", now), Date.UTC(2026, 10, 8, 7, 50))
    // 1am is 5h ahead at 8pm: still the next day's reset.
    assert.equal(limitReset("You've hit your 5-hour limit · resets 1am (America/Los_Angeles)", now), Date.UTC(2026, 10, 8, 9, 0))
    // Fall-back night is 25h long: still not in the future.
    const fb = Date.UTC(2026, 10, 1, 7, 45)
    assert.ok(limitReset("You've hit your 5-hour limit · resets 12:30am (America/Los_Angeles)", fb)! <= fb)
  })
  it('reads a dated weekly reset', () => {
    assert.equal(limitReset("You've hit your weekly limit · resets Nov 10, 9am (America/Los_Angeles)", now), Date.UTC(2026, 10, 10, 17, 0))
  })
  it('takes the offset at the reset, not now, across a DST change', () => {
    // Oct 31 2026 20:00 PDT; PST from Nov 1 2am.
    assert.equal(limitReset('resets 9am (America/Los_Angeles)', Date.UTC(2026, 10, 1, 3)), Date.UTC(2026, 10, 1, 17))
    // Mar 13 2027 20:00 PST; PDT from Mar 14 2am.
    assert.equal(limitReset('resets 9am (America/Los_Angeles)', Date.UTC(2027, 2, 14, 4)), Date.UTC(2027, 2, 14, 16))
    assert.equal(limitReset('resets Mar 20, 9am (America/Los_Angeles)', now), Date.UTC(2027, 2, 20, 16))
    // 1:30am happens twice on Nov 1 2026: 08:30Z (PDT) then 09:30Z (PST).
    assert.equal(limitReset('resets 1:30am (America/Los_Angeles)', Date.UTC(2026, 10, 1, 8)), Date.UTC(2026, 10, 1, 8, 30))
    assert.equal(limitReset('resets 1:30am (America/Los_Angeles)', Date.UTC(2026, 10, 1, 8, 40)), Date.UTC(2026, 10, 1, 9, 30))
    assert.equal(limitReset('resets 1:30am (America/Los_Angeles)', Date.UTC(2026, 10, 1, 9, 10)), Date.UTC(2026, 10, 1, 9, 30))
  })
  it('no reset in the text is undefined', () => {
    assert.equal(limitReset('API Error: overloaded', now), undefined)
  })
})

describe('pauseDue', () => {
  const now = Date.UTC(2026, 10, 7, 12)
  const iso = (h: number) => new Date(now + h * 3_600_000).toISOString()
  it('fires at or past the threshold, with the latest reset', () => {
    assert.equal(pauseDue([{ kind: 'five_hour', percentUsed: 98.9, resetsAt: iso(2) }], 99, resetMs, now), undefined)
    assert.deepEqual(pauseDue([{ kind: 'five_hour', percentUsed: 99, resetsAt: iso(2) }, { kind: 'seven_day', percentUsed: 100, resetsAt: iso(30) }], 99, resetMs, now),
      { kind: 'seven_day', percent: 100, resetsAt: now + 30 * 3_600_000 })
  })
  it('off, or a window already reset, never fires', () => {
    assert.equal(pauseDue([{ kind: 'five_hour', percentUsed: 100, resetsAt: iso(2) }], null, resetMs, now), undefined)
    assert.equal(pauseDue([{ kind: 'five_hour', percentUsed: 100, resetsAt: iso(-1) }], 99, resetMs, now), undefined)
  })
})

describe('fiveHourAt', () => {
  const many = (n: number, model?: string) => Array<string | undefined>(n).fill(model)
  it('drops with the number of agents, and faster for a dearer model', () => {
    const at = (n: number, model: string) => fiveHourAt(99, many(n, model), 2)
    assert.deepEqual([1, 5, 10, 20].map(n => at(n, 'claude-opus-5-6')), [99, 99, 98, 96])
    assert.deepEqual([1, 5, 10, 20].map(n => at(n, 'claude-fable-5-2')), [99, 98, 97, 94])
    assert.deepEqual([1, 5, 10, 20].map(n => at(n, 'claude-sonnet-5-6')), [99, 99, 99, 98])
    assert.deepEqual([1, 5, 10, 20].map(n => at(n, 'claude-haiku-5-5')), [99, 99, 99, 99])
  })
  // What each pause or limit hit since Nov 24 went on to spend, from the transcripts: [Opus threads, Sonnet threads, dollars a percent, % spent after].
  it('would have left room for the spend after every real pause', () => {
    for (const [opus, sonnet, usd, spent] of [[1, 1, 1.14, 0.56], [6, 0, 1.15, 1.41], [32, 0, 1.14, 3.66], [5, 8, 1.15, 2.39], [4, 1, 1.17, 1.68], [4, 0, 1.17, 0.41], [3, 0, 2.19, 0.55]] as const) {
      const at = fiveHourAt(99, [...many(opus, 'claude-opus-5-5'), ...many(sonnet, 'claude-sonnet-5-5')], usd)!
      assert.ok(at + spent <= 100, `${opus} Opus, ${sonnet} Sonnet: paused at ${at}, spent ${spent} more`)
    }
  })
  it('never over the set %, never under 90, off stays off', () => {
    assert.equal(fiveHourAt(95, [], 2), 95)
    assert.equal(fiveHourAt(99, many(200, 'claude-fable-5-2'), 1), 90)
    assert.equal(fiveHourAt(80, many(200, 'claude-fable-5-2'), 1), 80)
    assert.equal(fiveHourAt(null, many(5, 'claude-opus-5-6'), 2), null)
  })
  it('one chat still pauses at the set % when most of the spend came from elsewhere', () => {
    assert.equal(fiveHourAt(99, ['claude-opus-5-6'], 0.04), 99)
  })
  it('counts an unknown model as Opus and an unknown rate as a dollar a percent', () => {
    assert.equal(fiveHourAt(99, many(8), undefined), fiveHourAt(99, many(8, 'opus'), 1))
  })
})

describe('resumeOrder', () => {
  it('chats holding subagents first, then queue order', () => {
    const q = [{ id: 'a', at: 3 }, { id: 'b', at: 1 }, { id: 'c', at: 5, agents: [{}] }, { id: 'd', at: 2, agents: [{}] }]
    assert.deepEqual(resumeOrder(q).map(x => x.id), ['d', 'c', 'b', 'a'])
  })
})

describe('printRun', () => {
  it('true only when the newest entrypoint is sdk-cli', () => {
    const j = (...e: string[]) => e.map(x => JSON.stringify({ type: 'user', entrypoint: x })).join('\n')
    assert.equal(printRun(j('sdk-cli')), true)
    assert.equal(printRun(j('sdk-cli', 'cli')), false)
    assert.equal(printRun(j('cli', 'sdk-cli')), true)
    assert.equal(printRun(''), false)
  })
})

describe('endedOnLimit', () => {
  const j = (...xs: object[]) => xs.map(x => JSON.stringify(x)).join('\n')
  it('true only when the last assistant entry is the limit error', () => {
    assert.equal(endedOnLimit(j({ type: 'assistant', isApiErrorMessage: true, error: 'rate_limit' }, { type: 'system' })), true)
    assert.equal(endedOnLimit(j({ type: 'assistant', isApiErrorMessage: true, error: 'rate_limit' }, { type: 'assistant', message: {} })), false)
    assert.equal(endedOnLimit(j({ type: 'assistant', isApiErrorMessage: true, error: 'overloaded' })), false)
    assert.equal(endedOnLimit('{"type":"assist'), false)
    assert.equal(endedOnLimit(''), false)
  })
})
