import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EVERY, autoLoop, capHours, loopText, runTime, everyOf, namedLoop, namedPick, pickOf, everyText, goalLine, isLoopPick, isSmartLoop, loopOf, scheduleText } from '../src/hub/loop'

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

test('Autopilot picks take hours up to a week or no limit, and only Autopilot accepts Stop', () => {
  for (const hours of [undefined, 0.5, 1, 5, 24, 168]) assert.ok(isLoopPick({ mode: 'autopilot', hours }))
  for (const hours of [0, -1, 169, NaN, Infinity, '3', null]) assert.equal(isLoopPick({ mode: 'autopilot', hours }), false)
  assert.ok(isLoopPick({ mode: 'autopilot', hours: 2, more: true }))
  assert.equal(isLoopPick({ mode: 'autopilot', more: true }), false)
  assert.equal(isLoopPick({ mode: 'goal', more: true }), false)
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
  assert.deepEqual(pickOf({ mode: 'autopilot' }, 'x'), { mode: 'autopilot', hours: 8 })
  assert.equal(pickOf({ mode: 'turn' }, 'x'), undefined)
  assert.deepEqual(namedPick('timer mode every 10 min, check CI'), { mode: 'timer', everyMin: 10, text: 'timer mode every 10 min, check CI' })
  assert.deepEqual(namedPick('back to turn mode'), { mode: 'turn' })
  assert.equal(namedPick('proactive mode every morning'), undefined)
  assert.equal(namedPick('fix the login page'), undefined)
  for (const t of ['timer mode', 'goal mode', 'use autopilot', 'turn mode']) assert.ok(isLoopPick(namedPick(t)), t)
})

test('runTime: how long autopilot should run, from the words', () => {
  const at = new Date(2026, 11, 23, 22, 0).getTime()
  const cases: Array<[string, ReturnType<typeof runTime>]> = [
    // Kenneth's own messages, typos kept.
    ['Running autopilot mode indefinitely till I till it to stop please do major adjustments to ui/ux design', {}],
    ['I want to run a 3 hour autopilot session to check these main things', { hours: 3 }],
    ['Lets run autopilot for 3 hours and makes sure to do ui/ux adjustments', { hours: 3 }],
    ['Lets run autopilot on switchboard for 5 hours and adjust everything', { hours: 5 }],
    ['autopilot 5h', { hours: 5 }],
    ['Autopilot mode: 90 minutes', { hours: 1.5 }],
    ['use autopilot for the next 12 hrs', { hours: 12 }],
    ['put it on autopilot for two and a half hours', { hours: 2.5 }],
    ['run autopilot for an hour and a half', { hours: 1.5 }],
    ['autopilot for half an hour', { hours: 0.5 }],
    ['autopilot for a couple of hours', { hours: 2 }],
    ['autopilot for 2h 30m', { hours: 2.5 }],
    ['autopilot for 5-6 hours', { hours: 6 }],
    ['autopilot for 2 days', { hours: 48 }],
    ['autopilot for 3 weeks', { hours: 168 }],
    ['autopilot for 5 minutes', { hours: 0.25 }],
    ['keep autopilot going for 2 more hours', { hours: 2, more: true }],
    ['run autopilot for another hour', { hours: 1, more: true }],
    ['run it on autopilot until I stop it', {}],
    ['autopilot with no time limit', {}],
    ['autopilot until 6am', { hours: 8 }],
    ['autopilot till 11:30 pm', { hours: 1.5 }],
    ['autopilot until midnight', { hours: 2 }],
    ['autopilot until tomorrow at 11pm', { hours: 25 }],
    // The time tied to autopilot wins over other times in the text.
    ['The toast stays for 10 minutes. Run autopilot for 4 hours and fix it', { hours: 4 }],
    ['autopilot for 3 hours or until I stop it', { hours: 3 }],
    ['use autopilot, the page takes 10 minutes to load', undefined],
    ['autopilot: check CI every 2 hours', undefined],
    ['autopilot stopped after 3 hours', undefined],
    ['set autopilot to 5 hours', { hours: 5 }],
    ['autopilot max 5 hours', { hours: 5 }],
    ['autopilot for like 5 hours', { hours: 5 }],
    ['autopilot - 3 hours', { hours: 3 }],
    ['autopilot 1h30m', { hours: 1.5 }],
    ['autopilot for fifteen hours', { hours: 15 }],
    ['autopilot for twenty four hours', { hours: 24 }],
    ['autopilot for thirty minutes', { hours: 0.5 }],
    ['auto-pilot for 3 hours', { hours: 3 }],
    ['Auto pilot for 5 hours please', { hours: 5 }],
    ['autopilot nonstop for 5 hours', { hours: 5 }],
    ['autopilot for 3 hours, no make that 5 hours', { hours: 5 }],
    ['autopilot until around 6am', { hours: 8 }],
    ['autopilot until 6 in the morning', { hours: 8 }],
    ['autopilot until 3pm tomorrow', { hours: 17 }],
    ['autopilot until Friday 5pm', { hours: 43 }],
    ['autopilot until tomorrow', { hours: 24 }],
    ['stop autopilot at 6am', { hours: 8 }],
    ['stop autopilot in 2 hours', { hours: 2 }],
    ['Fix the home page on autopilot, 5 hours max', { hours: 5 }],
    ['Use autopilot. Fix the bugs in the home page for 5 hours', { hours: 5 }],
    ['improve the site for 5 hours on autopilot', { hours: 5 }],
    ['Use autopilot and keep going until 6am', { hours: 8 }],
    // A time inside the task is not the run time.
    ['use autopilot and make the token valid for 7 days', undefined],
    ['use autopilot to add a trial for 14 days', undefined],
    ['use autopilot to fix the 5 minute timeout', undefined],
    ['I will be gone for 5 hours, use autopilot', { hours: 5 }],
    ['use autopilot, the shop is out for 3 hours', undefined],
    ['autopilot for 1:30 hours', { hours: 1.5 }],
    ['autopilot for 1h30', { hours: 1.5 }],
    ['autopilot for three and a half hours', { hours: 3.5 }],
    ['autopilot this for 5 hours', { hours: 5 }],
    ['autopilot the export page for 5 hours', { hours: 5 }],
    ['autopilot with a 5 hour limit', { hours: 5 }],
    ['autopilot for no more than 5 hours', { hours: 5 }],
    ['autopilot, dont stop for 5 hours', { hours: 5 }],
    ['autopilot and stop after 5 hours', { hours: 5 }],
    ['autopilot untill 6am', { hours: 8 }],
    ['autopilot from now until 8pm', { hours: 22 }],
    ['autopilot with a 14 day trial', undefined],
    ['autopilot, stop at 6am', { hours: 8 }],
    ['run autopilot for the whole day', { hours: 24 }],
    ['Run autopilot 24/7', {}],
    ['autopilot should run for 5 hours not 3', { hours: 5 }],
    ['run autopilot. lock the account for 15 minutes after three tries', undefined],
    ['the store is open until 6pm, fix the hours widget on autopilot', undefined],
    ['use autopilot, there is no limit on uploads, add one', undefined],
    ['autopilot, make the video loop forever', undefined],
    ['How long can autopilot run for? can it go for 24 hours', undefined],
    ['run it on autopilot tonight', undefined],
  ]
  for (const [t, want] of cases) assert.deepEqual(runTime(t, at), want, t)
})

test('autopilot starts with the time that was named', () => {
  for (const t of ['Lets run autopilot for 5 hours', 'autopilot for 5 hours please', 'keep improving it while I am away for 5 hours']) {
    const a = autoLoop(t, 'fix')
    assert.equal(a.mode, 'autopilot', t)
    assert.deepEqual(pickOf(a, t), { mode: 'autopilot', hours: 5 }, t)
  }
  const forever = 'Running autopilot mode indefinitely till I till it to stop'
  assert.deepEqual(pickOf(autoLoop(forever, 'ui'), forever), { mode: 'autopilot' })
})

test('namedPick: a message changes the time of a running autopilot, or stops it', () => {
  assert.deepEqual(namedPick('run autopilot for 5 hours'), { mode: 'autopilot', hours: 5 })
  assert.deepEqual(namedPick('use autopilot'), { mode: 'autopilot', hours: 8 })
  // Naming the mode again with no time leaves the running time alone.
  assert.equal(namedPick('is this on autopilot now?', 'autopilot'), undefined)
  assert.deepEqual(namedPick('autopilot until I stop it', 'autopilot'), { mode: 'autopilot' })
  assert.deepEqual(namedPick('keep going for 2 more hours', 'autopilot'), { mode: 'autopilot', hours: 2, more: true })
  assert.deepEqual(namedPick('keep working until I tell you to stop', 'autopilot'), { mode: 'autopilot' })
  assert.equal(namedPick('keep going for 2 more hours', 'turn'), undefined)
  assert.equal(namedPick('the intro video should run for 2 minutes', 'autopilot'), undefined)
  for (const t of ['stop autopilot', 'please turn off autopilot mode', 'ok, end the autopilot now']) assert.deepEqual(namedPick(t, 'autopilot'), { mode: 'autopilot', stop: true }, t)
  assert.equal(namedPick('stop autopilot'), undefined)
  assert.deepEqual(namedPick('stop the timer', 'timer'), { mode: 'turn' })
  assert.deepEqual(namedPick("run autopilot, don't stop autopilot early", 'autopilot'), undefined)
  assert.deepEqual(namedPick('run until I tell you to stop autopilot', 'autopilot'), { mode: 'autopilot' })
  for (const t of ['stop', 'please stop', 'pause autopilot', 'turn autopilot off', 'autopilot off', "I don't need it anymore, stop autopilot", 'Looks good. Stop autopilot.', 'can you stop autopilot?', 'stop autopilot pls', 'pls stop', "stop, i'm back", "I'm back, you can stop", 'stop autopilot and fix the header', "let's stop autopilot", 'thats enough stop', 'stop after this round', 'stop when you finish this round', 'finish this round then stop']) assert.deepEqual(namedPick(t, 'autopilot'), { mode: 'autopilot', stop: true }, t)
  for (const [t, hours] of [['extend by 2 hours', 2], ['extend autopilot by 3 hours', 3], ['add 2 hours', 2], ['an extra hour', 1], ['2 more hours', 2], ['Looks good. Give it 2 more hours', 2], ['keep going for another hour', 1], ['extend it 2 hours', 2], ['extend autopilot 2 hours', 2], ['extend it an hour', 1], ['2 more hrs pls', 2], ['gimme 3 more hours on this', 3], ['ok keep going another hour', 1], ['one more hour then stop', 1]] as const) assert.deepEqual(namedPick(t, 'autopilot'), { mode: 'autopilot', hours, more: true }, t)
  for (const t of ['make it 5 hours', '5 hours', 'make it run for 5 hours', 'give it 5 hours', 'push it to 5 hours', 'extend to 5 hours', 'run it for 5 hours', 'set autopilot to 5 hours', 'keep working on the home page for 5 hours', 'continue for 5 hours']) assert.deepEqual(namedPick(t, 'autopilot'), { mode: 'autopilot', hours: 5 }, t)
  for (const t of ['run until 6am', 'extend to 6am', 'work until 6am']) assert.ok(namedPick(t, 'autopilot')?.hours, t)
  assert.deepEqual(namedPick('work for 3 more hours', 'autopilot'), { mode: 'autopilot', hours: 3, more: true })
  assert.deepEqual(namedPick('stop in 30 minutes', 'autopilot'), { mode: 'autopilot', hours: 0.5 })
  assert.equal(namedPick('switch to timer mode every 30 min', 'autopilot')?.mode, 'timer')
  assert.equal(namedPick('timer mode every 10 min, check CI', 'autopilot')?.mode, 'timer')
  assert.deepEqual(namedPick('back to turn mode', 'autopilot'), { mode: 'turn' })
  assert.deepEqual(namedPick('switch to goal', 'autopilot'), { mode: 'goal' })
})

test('namedPick: a message about the work leaves a running autopilot alone', () => {
  for (const t of [
    'also run the autopilot tests for 5 minutes', 'add a button to stop autopilot', 'the stop autopilot button is broken', 'stop autopilot tests from failing',
    'add an End autopilot button to the panel', 'the tests take 10 more minutes than before', 'show 2 more days in the calendar', 'add 2 more days to the calendar',
    'continue. users can stay forever', 'continue, make the offer valid until 6pm', 'keep the banner for 3 hours and continue', 'stop autopilot when the tests pass',
    'work on the timer', 'use the timer component from the library', 'set the timer to 30 minutes', 'start the timer when the page loads', 'change the button on the goal page', 'set the goal of the page to signups',
    'start with the goal cards', 'the goal loop is broken, fix it', 'fix dark mode and turn mode on mobile', 'play the sound, stop after 2 hours', 'if the tests pass, stop autopilot', 'stop the server', 'make it 5 minutes', 'the session lasts 5 hours',
    'make the timeout 5 hours', 'stop the video after 5 hours', 'run the tests until 6am', 'the popup should stop after 2 hours', 'do not stop autopilot',
    'run it for 10 minutes and tell me the memory', 'build the app then run it for 5 minutes', 'run it on the simulator for 10 minutes', 'keep it running for 10 minutes then check the logs',
    'start the dev server and keep it running until midnight', 'stop the build and fix the header', 'keep working on the video for 2 minutes', 'stop the music when the round ends',
  ]) assert.equal(namedPick(t, 'autopilot'), undefined, t)
})

test('namedLoop: autopilot that is only talked about does not start it', () => {
  for (const t of ["don't use autopilot", 'run autopilot testing for 5 minutes', 'explain how autopilot works in this repo', 'fix the autopilot bug where it only runs for 1 hour', 'How long can autopilot run for? can it go for 24 hours', 'fix this without autopilot', 'autopilot is only running for 3 hours when I say 5 hours, fix it']) {
    assert.equal(namedLoop(t), undefined, t)
    assert.notEqual(autoLoop(t, 'fix').mode, 'autopilot', t)
  }
  assert.equal(namedLoop('auto pilot for 5 hours')?.mode, 'autopilot')
  assert.equal(namedLoop('fix the autopilot button. Use autopilot')?.mode, 'autopilot')
})

test('Auto: a message about autopilot stays a turn, a request starts it', () => {
  // Kenneth's own messages first.
  for (const t of [
    'One thing to make sure when doing autopilot nonstop is to make sure when the system gets toggled to end make sure it complete that item',
    'Lets merge the safe design into clearcard main then tell other autopilot chat to continue auto piloting from that new design',
    'Please make sure when i mention how long I want autopilot inside of switchboard chat that the system understands which autopilot time I want',
    'when autopilot ends it should finish the item it is on', 'if I type "run autopilot" in New chat it starts the wrong loop', 'I want autopilot to stop after it finishes the item',
    'autopilot in new chat is broken', 'yesterday I ran autopilot and it left the item half done', 'add a switch that turns on autopilot for the user', 'the plane autopilot page needs a map',
    'the timer in my app resets on its own', 'it should work without me having to reload the page',
  ]) {
    const a = autoLoop(t, 'fix')
    assert.notEqual(a.mode, 'autopilot', t)
    if (/auto ?pilot/i.test(t) && a.mode === 'turn') assert.equal(a.about, true, t)
  }
  for (const t of ['fix the login bug and then keep going on autopilot', 'would you mind running on autopilot today?', 'fix the autopilot button, then run on autopilot for 2 hours', 'while I am asleep run autopilot', 'I want you to run on autopilot', 'work on your own'])
    assert.equal(autoLoop(t, 'fix').mode, 'autopilot', t)
})

test('Auto: work on the autopilot feature is a turn, work done on autopilot is not', () => {
  for (const t of ['add a button to run autopilot', 'make the Home page start autopilot', 'review the changes to autopilot', 'add a toggle to turn on autopilot', 'update the docs on autopilot', 'improve the way we run autopilot', 'I need a way to start autopilot from my phone', 'show a warning before we start autopilot', 'fix the bugs in autopilot', 'let users run autopilot from the phone', 'I want autopilot to finish the item before it stops', 'Start with autopilot, its switch is broken', 'Switch to autopilot takes 5 seconds, speed it up', 'Use autopilot as the name in the menu', 'When I start autopilot from the phone the page freezes', 'With autopilot on, the timer still fires. Fix it', 'Running autopilot twice in one project corrupts the log', 'add support for running autopilot', 'add an option for claude to use autopilot', 'the home page should let you start autopilot', "make this chat's button start autopilot", 'it lets you run autopilot', 'we should be able to run autopilot', 'Try autopilot on the phone and tell me what is wrong with it'])
    assert.deepEqual([autoLoop(t, 'fix').mode, autoLoop(t, 'fix').about], ['turn', true], t)
  for (const t of ['fix all the bugs on autopilot', 'fix every bug on autopilot while I sleep', 'work through the issues on autopilot', 'clean up the users page on autopilot', 'can you autopilot this', 'ok run autopilot now', 'run autopilot before I get back', 'run autopilot as a background job', 'run autopilot, it has been a long day', "while I'm at lunch run autopilot", 'while everything is building run autopilot', 'when i get home run autopilot', 'with autopilot on, fix the login page', "don't use turn mode, run autopilot", 'when you finish that, run on autopilot', 'run this with autopilot on', 'the turn mode button is broken, run on autopilot for 3 hours', 'fix the bugs in the app on autopilot', 'fix the errors using autopilot', 'I want you to run autopilot', 'go ahead and start autopilot', 'update the login page and then start autopilot'])
    assert.equal(autoLoop(t, 'fix').mode, 'autopilot', t)
})

test('Auto: "turn mode" wins wherever it stands, and a plain request read as one task gets no hint to ask for it', () => {
  for (const read of [undefined, 'autopilot'] as const) assert.equal(autoLoop('run on autopilot later, for now turn mode', 'fix', {}, {}, read).mode, 'turn')
  assert.equal(namedLoop('switch from turn mode to autopilot')?.mode, 'autopilot')
  const a = autoLoop('run autopilot', 'fix', {}, {}, 'turn')
  assert.deepEqual([a.mode, a.about, a.why], ['turn', undefined, 'it reads as one task'])
})

test("Auto: Tidy's read of the message beats the word rules, but not \"turn mode\"", () => {
  assert.equal(autoLoop('go on alone, i nap', 'fix', {}, {}, 'autopilot').mode, 'autopilot')
  assert.equal(autoLoop('use autopilot', 'fix', {}, {}, 'turn').mode, 'turn')
  assert.equal(autoLoop('wait until the modal closes', 'fix', {}, {}, 'turn').mode, 'turn')
  assert.equal(autoLoop('look at CI every 2 hours', 'fix', {}, {}, 'timer').everyMin, 60)
  assert.equal(autoLoop('turn mode, keep going on your own', 'fix', {}, {}, 'autopilot').mode, 'turn')
  assert.deepEqual(pickOf(autoLoop('work by yourself for 6 hours on speed', 'fix', {}, {}, 'autopilot'), 'work by yourself for 6 hours on speed'), { mode: 'autopilot', hours: 6 })
})

test("Auto: a message that is only the order and a time starts autopilot, whatever Tidy made of it; one word more is Tidy's call", () => {
  for (const t of ['I want to run Autopilot for 8 hr', 'Run autopilot for 3 hours.', 'please use autopilot for 2 hours', 'Run auto-pilot for 1.5 hours now', 'turn on autopilot for the next 5 hours please'])
    assert.equal(autoLoop(t, 'fix', {}, {}, 'turn').mode, 'autopilot', t)
  for (const t of ['Fix the autopilot button, it says run for 8 hours', 'I want to run autopilot from my phone, add a button', 'when I run autopilot for 3 hours the page freezes', 'Autopilot ran for 8 hours and stopped, why', 'turn mode: run autopilot for 2 hours crashes the page',
    'I want to use autopilot for 8 hours, how does it work?', 'Run autopilot for 1.5 hours? Is that enough', 'I want to run autopilot for 3 hours but the button is greyed out, why?', 'Can you run autopilot for 2 hours? just asking, does it cost money',
    'Run autopilot for 3 hours is what the button says, rename it', 'Turn on autopilot for 2 hours fails with an error, fix it', 'Start autopilot for 8 hr is the button text, make it shorter',
    'Run autopilot for 3 hours crashed yesterday, look into it', 'I need to run autopilot for 2 hours before it crashes, find out why',
    'Run autopilot for 3 hours needs a confirm dialog', 'Run autopilot for 3 hours should show a confirm first', 'Start autopilot for 8 hours shows the wrong end time', 'Run autopilot for 2 hours never ends',
    'Run autopilot for 3 hours in New chat has a typo', 'Run autopilot for 3 hours on a phone looks cramped', 'Start autopilot for 8 hours and the page goes blank', 'Run autopilot for 3 hours with the switch off is broken', 'I want to run autopilot for 8 hours and see the cost first',
    'Turn on autopilot for 2 hours takes too long to load', 'Run autopilot for 3 hours has a typo in New chat', 'Run autopilot for 3 hours will not start on Windows', 'I want to run autopilot for 3 hours. The switch does nothing',
    'I want to run autopilot for 8 hours, nothing happens', 'Run autopilot for 3 hours: rename this option to Work alone', 'I want to run autopilot for 8 hours, tell me the cost', 'Run autopilot for 3 hours on Windows never ends', 'I want to run autopilot for 3 hours on my phone, is that possible?'])
    assert.equal(autoLoop(t, 'fix', {}, {}, 'turn').mode, 'turn', t)
})

test('Auto: learning never starts autopilot by itself', () => {
  const learned = { loop: { fix: { autopilot: { n: 9, useful: 9 }, turn: { n: 9, useful: 1 } } } }
  assert.equal(autoLoop('Fix the login bug', 'fix', learned).mode, 'turn')
  // Nor does it send a message about autopilot into a loop.
  const goal = { loop: { fix: { goal: { n: 9, useful: 9 }, turn: { n: 9, useful: 1 } } } }
  assert.equal(autoLoop('when autopilot ends it should finish the item', 'fix', goal).mode, 'turn')
})

test('isLoopPick: now ends autopilot at once, with turn only', () => {
  assert.ok(isLoopPick({ mode: 'turn', now: true }))
  assert.equal(isLoopPick({ mode: 'turn', now: false }), false)
  assert.equal(isLoopPick({ mode: 'autopilot', now: true }), false)
})

test('capHours: a new time counts from now, more adds to what is left', () => {
  const H = 3_600_000
  assert.equal(capHours({ hours: 5 }, 0), 5)
  assert.equal(capHours({}, 0), undefined)
  assert.equal(capHours({ hours: 5 }, 2 * H, { onAt: 0, maxHours: 3 }), 7)
  assert.equal(capHours({ hours: 2, more: true }, 2 * H, { onAt: 0, maxHours: 3 }), 5)
  assert.equal(capHours({ hours: 2, more: true }, 4 * H, { onAt: 0, maxHours: 3 }), 6)
  // A run with no end keeps none.
  assert.equal(capHours({ hours: 2, more: true }, 4 * H, { onAt: 0 }), undefined)
  assert.equal(capHours({}, 4 * H, { onAt: 0, maxHours: 3 }), undefined)
})

test('loopText: the pick in words', () => {
  assert.equal(loopText({ mode: 'autopilot', hours: 5 }), ' for 5 h')
  assert.equal(loopText({ mode: 'autopilot', hours: 0.5 }), ' for 30 min')
  assert.equal(loopText({ mode: 'autopilot', hours: 2, more: true }), ' for 2 h more')
  assert.equal(loopText({ mode: 'autopilot' }), ' until you stop it')
  assert.equal(loopText({ mode: 'timer', everyMin: 30 }), ', every 30 min')
  assert.equal(loopText({ mode: 'goal' }), '')
  assert.equal(loopText(undefined), '')
})
