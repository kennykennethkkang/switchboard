import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EVERY, autoLoop, everyOf, namedLoop, namedPick, pickOf, everyText, goalLine, isLoopPick, isSmartLoop, loopOf, scheduleText } from '../src/hub/loop'

test('loopOf: goal wins over a timer, else turn', () => {
  assert.equal(loopOf(undefined), 'turn')
  assert.equal(loopOf({}), 'turn')
  assert.equal(loopOf({ checkBack: { everyMin: 30, count: 0 } }), 'timer')
  assert.equal(loopOf({ indefinite: 1, checkBack: { everyMin: 30, count: 0 } }), 'goal')
})

test('isLoopPick: modes, intervals and lengths', () => {
  assert.ok(isLoopPick({ mode: 'turn' }))
  assert.ok(isLoopPick({ mode: 'goal', doneWhen: 'tests pass' }))
  assert.ok(isLoopPick({ mode: 'timer', everyMin: 1440, text: 'check the inbox' }))
  assert.equal(isLoopPick({ mode: 'timer' }), false)
  assert.equal(isLoopPick({ mode: 'timer', everyMin: 5 }), false)
  assert.equal(isLoopPick({ mode: 'proactive' }), false)
  assert.equal(isLoopPick({ mode: 'goal', doneWhen: 'x'.repeat(2001) }), false)
  assert.equal(isLoopPick(null), false)
})

test('loop texts', () => {
  assert.deepEqual(EVERY.map(everyText), ['every 10 min', 'every 30 min', 'every 1 h', 'every 3 h', 'daily'])
  assert.equal(scheduleText('  every weekday at 9am triage new issues '), '/schedule every weekday at 9am triage new issues')
  assert.match(goalLine(' lighthouse 90 '), /goal skill.*: lighthouse 90$/)
})

test('autoLoop: a schedule, a check-back, a keep-going word, else turn', () => {
  assert.equal(autoLoop('Every weekday at 9am, triage new issues', 'other').mode, 'proactive')
  for (const t of ['send me a weekly report of spend', 'back it up nightly']) assert.equal(autoLoop(t, 'other').mode, 'proactive', t)
  for (const t of ['I need this to get out of the chase monthly fee', 'Inside of daily fit the number of days is not centered']) assert.equal(autoLoop(t, 'fix').mode, 'turn', t)
  assert.equal(autoLoop('Keep an eye on CI every 2 hours', 'other').mode, 'timer')
  assert.equal(autoLoop('Keep an eye on CI every 3 hours', 'other').everyMin, 180)
  assert.equal(autoLoop('Fix the login bug until all tests pass', 'fix').mode, 'goal')
  assert.match(autoLoop('Fix the login bug until all tests pass', 'fix').why, /keep going \("until"\)/)
  assert.equal(autoLoop('Make the site crash free', 'fix').mode, 'goal')
  assert.equal(autoLoop('Why does the build fail?', 'other').mode, 'turn')
  assert.equal(autoLoop('Why does the build fail?', 'other').everyMin, undefined)
  assert.equal(autoLoop('Fix the schedule page header', 'fix').mode, 'turn')
})

test('autoLoop: the learned table overrides the rule only with 5+ rows and a clear lead', () => {
  const few = { loop: { fix: { goal: { n: 4, useful: 4 } } } }
  assert.equal(autoLoop('Fix the login bug', 'fix', few).mode, 'turn')
  const many = { loop: { fix: { goal: { n: 6, useful: 6 }, turn: { n: 6, useful: 1 } } } }
  const p = autoLoop('Fix the login bug', 'fix', many)
  assert.equal(p.mode, 'goal')
  assert.equal(p.rule, 'turn')
  assert.match(p.why, /^learned override, goal kept 100% of 6/)
  assert.equal(autoLoop('Fix the login bug', 'ui', many).mode, 'turn')
})

test('autoLoop tuning: off keeps words, fixed uses a task rule, learn uses settings thresholds', () => {
  const stats = { loop: { fix: { goal: { n: 4, useful: 4 }, turn: { n: 4, useful: 2 } } } }
  const off = autoLoop('Fix the login bug', 'fix', stats, { kinds: { loop: { mode: 'off', rules: { fix: 'goal' } } } })
  assert.equal(off.mode, 'turn')
  assert.equal(off.rule, 'turn')
  assert.equal(autoLoop('Fix the login bug', 'fix', {}, { kinds: { loop: { mode: 'fixed', rules: { fix: 'goal' } } } }).mode, 'goal')
  assert.equal(autoLoop('Fix the login bug', 'fix', stats, { minN: 4, margin: 0 }).mode, 'goal')
})

test('everyOf: nearest interval, 30 min by default', () => {
  assert.equal(everyOf('every 5 min'), 10)
  assert.equal(everyOf('every 45 minutes'), 30)
  assert.equal(everyOf('poll it hourly'), 60)
  assert.equal(everyOf('check back'), 30)
})

test('isSmartLoop', () => {
  assert.ok(isSmartLoop({ task: 'fix', pick: 'goal', why: 'x' }))
  assert.ok(isSmartLoop({ task: 'fix', pick: 'goal', why: 'x', final: 'turn' }))
  assert.equal(isSmartLoop({ task: 'fix', pick: 'auto', why: 'x' }), false)
  assert.equal(isSmartLoop({ task: 'fix', pick: 'goal', why: 'x', final: 'loop' }), false)
  assert.equal(isSmartLoop({ task: 'x'.repeat(41), pick: 'goal', why: 'x' }), false)
  assert.equal(isSmartLoop(null), false)
})

test('Autopilot picks use preset hours or no limit, and only Autopilot accepts Stop', () => {
  for (const hours of [undefined, 1, 3, 8, 24]) assert.ok(isLoopPick({ mode: 'autopilot', hours }))
  for (const hours of [0, 2, '3', null]) assert.equal(isLoopPick({ mode: 'autopilot', hours }), false)
  assert.ok(isLoopPick({ mode: 'autopilot', stop: true }))
  assert.equal(isLoopPick({ mode: 'autopilot', stop: false }), false)
  assert.equal(isLoopPick({ mode: 'goal', stop: true }), false)
  assert.equal(isLoopPick({ mode: 'turn', hours: 1 }), false)
  assert.equal(loopOf({ indefinite: 1, budget: { autopilot: true } }), 'autopilot')
  assert.ok(isSmartLoop({ task: 'fix', pick: 'autopilot', why: 'away' }))
})

test('Auto picks Autopilot before Goal and after Timer', () => {
  for (const t of ['hands-off', 'on its own', 'without me', "while I'm away", 'while I am asleep', 'Autopilot']) {
    const p = autoLoop('keep going ' + t, 'fix')
    assert.equal(p.mode, 'autopilot')
    assert.match(p.why, /it asks to run on its own/)
  }
  assert.equal(autoLoop('check back while I am out', 'fix').mode, 'timer')
})

test('namedLoop: a mode named outright, not in-turn talk or a bare word', () => {
  assert.equal(namedLoop('use timer mode and check CI every 10 min')?.mode, 'timer')
  assert.equal(namedLoop('put this on a timer')?.mode, 'timer')
  assert.equal(namedLoop('Switch to Goal mode')?.mode, 'goal')
  assert.equal(namedLoop('run it on autopilot tonight')?.mode, 'autopilot')
  assert.equal(namedLoop('turn mode please')?.mode, 'turn')
  assert.equal(namedLoop('each of them in turn'), undefined)
  assert.equal(namedLoop('fix the timer bug in the countdown'), undefined)
  assert.equal(namedLoop('what is our goal here'), undefined)
})

test('autoLoop: a named mode wins over the word rules and a fixed rule; reiterate words pick Timer', () => {
  const a = autoLoop('timer mode: keep going until all tests pass', 'build')
  assert.equal(a.mode, 'timer')
  assert.match(a.why, /you named it/)
  assert.equal(a.everyMin, 30)
  assert.equal(autoLoop('goal mode, check back on it', 'build', {}, { kinds: { loop: { mode: 'fixed', rules: { build: 'turn' } } } }).mode, 'goal')
  assert.equal(autoLoop('keep reiterating on the home page', 'build').mode, 'timer')
  assert.equal(autoLoop('reiterate over the inbox every hour', 'other').everyMin, 60)
  assert.equal(autoLoop('periodically look at the deploy', 'other').mode, 'timer')
})

test('pickOf and namedPick: what a start or a running chat sends', () => {
  assert.deepEqual(pickOf({ mode: 'timer', everyMin: 10 }, ' check CI '), { mode: 'timer', everyMin: 10, text: 'check CI' })
  assert.deepEqual(pickOf({ mode: 'goal' }, 'x'), { mode: 'goal' })
  assert.deepEqual(pickOf({ mode: 'autopilot' }, 'x'), { mode: 'autopilot', hours: 3 })
  assert.equal(pickOf({ mode: 'turn' }, 'x'), undefined)
  assert.deepEqual(namedPick('timer mode every 10 min, check CI'), { mode: 'timer', everyMin: 10, text: 'timer mode every 10 min, check CI' })
  assert.deepEqual(namedPick('back to turn mode'), { mode: 'turn' })
  assert.equal(namedPick('proactive mode every morning'), undefined)
  assert.equal(namedPick('fix the login page'), undefined)
  for (const t of ['timer mode', 'goal mode', 'use autopilot', 'turn mode']) assert.ok(isLoopPick(namedPick(t)), t)
})
