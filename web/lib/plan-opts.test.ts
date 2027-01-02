import assert from 'node:assert/strict'
import test from 'node:test'
import type { AiId, TodoOpts } from './hub-types'
import { autoLoop } from './loop'
import type { RunPicks } from './model-effort'
import { BLANK, planDraft, checkLines, formOf, handLoop, loopFor, optsLine, optsOf, splitAttached, type PlanForm } from './plan-opts'
import { withAttached } from './attach'

const AUTO: RunPicks = { auto: true }
/** The form as the box resolves it, on a gear with Auto on. */
const save = (f: Partial<PlanForm>, ai: AiId = 'claude', goal = 'Fix the header', picks = f.picks ?? AUTO, gear = true) => {
  const form = { ...BLANK, ...f }
  return optsOf(form, { ai, picks, gear, loop: loopFor(form, autoLoop(goal, 'fix'), goal) })
}

test('a plain item sends no opts', () => {
  assert.equal(save({}), undefined)
  assert.equal(save({ loop: 'turn' }), undefined)
  // The gear's own switch is the default, on or off.
  assert.equal(save({}, 'claude', 'Fix it', { auto: false }, false), undefined)
})

test('each pick is kept, with auto off beside a model or effort set by hand', () => {
  assert.deepEqual(save({ picks: { auto: false, effort: 'high' } }, 'codex'), { ai: 'codex', effort: 'high', auto: false })
  assert.deepEqual(save({ picks: { auto: false, model: 'opus' } }, 'claude', 'x', { auto: false, model: 'opus' }, false), { model: 'opus', auto: false })
  assert.deepEqual(save({ picks: { auto: false } }), { auto: false })
  assert.deepEqual(save({ picks: { auto: true } }, 'claude', 'x', { auto: true }, false), { auto: true })
  assert.deepEqual(save({ own: false, box: true }), { worktree: false, container: true })
})

test('a model left over from before Auto went back on, or from another AI, is dropped', () => {
  assert.equal(save({ picks: { auto: true, model: 'opus', effort: 'max', ultracode: true } }), undefined)
  assert.deepEqual(save({ picks: { auto: true, model: 'opus', advisor: 'fable' } }), { advisor: 'fable' })
  assert.deepEqual(save({ picks: { auto: false, model: 'opus', effort: 'low' }, box: true }, 'codex'), { ai: 'codex', effort: 'low', auto: false })
})

test('research runs in its own folder, so it takes no loop, branch or container', () => {
  assert.deepEqual(save({ research: true, own: true, box: true, loop: 'goal' }), { research: true })
})

test('the loop: Auto is read from the message, a single turn is not stored', () => {
  assert.deepEqual(save({}, 'claude', 'Run autopilot for 3 hours'), { loop: { mode: 'autopilot', hours: 3 } })
  assert.equal(save({ loop: 'turn' }, 'claude', 'Run autopilot for 3 hours'), undefined)
  assert.deepEqual(handLoop({ ...BLANK, loop: 'goal', doneWhen: ' tests pass ' }, 'x'), { mode: 'goal', doneWhen: 'tests pass' })
  assert.deepEqual(handLoop({ ...BLANK, loop: 'timer', every: '60' }, 'Check CI'), { mode: 'timer', everyMin: 60, text: 'Check CI' })
  assert.deepEqual(handLoop({ ...BLANK, loop: 'autopilot', hours: '' }, 'x'), { mode: 'autopilot' })
  assert.equal(handLoop({ ...BLANK, loop: 'turn' }, 'x'), undefined)
})

test('a schedule read by Auto stays one turn: a routine is made from New chat', () => {
  const text = 'Every weekday at 9am triage new issues, even with this Mac off'
  const read = { mode: 'proactive', rule: 'proactive', why: 'a schedule' } as const
  assert.equal(loopFor(BLANK, read, text), undefined)
})

test('saved opts open in the form and save back the same', () => {
  const all: TodoOpts[] = [
    { ai: 'codex', effort: 'high', auto: false },
    { worktree: true, loop: { mode: 'autopilot', hours: 3 } },
    { worktree: false, loop: { mode: 'autopilot' } },
    { model: 'opus', effort: 'xhigh', ultracode: true, advisor: 'fable', auto: false, container: true },
    { advisor: 'opus' },
    { auto: false },
    { loop: { mode: 'goal', doneWhen: 'tests pass' } },
    { loop: { mode: 'timer', everyMin: 60, text: 'Fix the header' } },
    { loop: { mode: 'timer', everyMin: 10, text: 'Check CI' } },
    { ai: 'codex', research: true },
    { ai: 'nemotron', model: 'local:nemotron-3.5-bolt:e2b' },
    // The item's own checks beside a goal loop's: two different things.
    { loop: { mode: 'goal', doneWhen: 'tests pass' }, doneWhen: 'All tests pass\nThe page opens on a phone' },
    { research: true, doneWhen: 'Three sources' },
  ]
  for (const o of all) {
    const f = formOf(o, 'Fix the header', true)
    assert.deepEqual(optsOf(f, { ai: f.ai!, picks: f.picks ?? AUTO, gear: true, loop: loopFor(f, autoLoop('x', 'fix'), 'Fix the header') }), o)
  }
  // An item saved as one turn stays one, whatever its text says.
  assert.equal(formOf(undefined, 'Run autopilot for 3 hours', true).loop, 'turn')
  // A timer that repeats the item's own text follows an edit of it.
  assert.equal(formOf({ loop: { mode: 'timer', everyMin: 60, text: 'Fix the header' } }, ' Fix the header ', true).repeat, '')
})

test('checks: one per line, as the engine keeps them', () => {
  assert.deepEqual(save({ checks: '  All tests pass \n\n No  sideways scroll\n' }), { doneWhen: 'All tests pass\nNo sideways scroll' })
  assert.equal(save({ checks: ' \n ' }), undefined)
  assert.deepEqual(checkLines('1\n2\n3\n4\n5\n6'), ['1', '2', '3', '4', '5'])
  assert.equal(checkLines('x'.repeat(300))[0].length, 200)
  assert.equal(formOf({ ai: 'codex' }, 'x', true).checks, undefined)
  // A goal loop's own line is not one of them.
  assert.equal(formOf({ loop: { mode: 'goal', doneWhen: 'tests pass' } }, 'x', true).checks, undefined)
  assert.equal(optsLine({ doneWhen: 'a\nb' }), '2 checks')
  assert.equal(optsLine({ ai: 'codex', doneWhen: 'a' }), 'Codex, 1 check')
})

test('the row line names only what differs', () => {
  assert.equal(optsLine(undefined), '')
  assert.equal(optsLine({ ai: 'claude' }), '')
  assert.equal(optsLine({ ai: 'codex', effort: 'high', auto: false, loop: { mode: 'autopilot', hours: 3 }, worktree: true }), 'Codex, high effort, Autopilot for 3 h, own branch')
  assert.equal(optsLine({ model: 'opus', ultracode: true, advisor: 'fable', auto: false }), 'Opus, ultracode, Fable advisor')
  assert.equal(optsLine({ effort: 'xhigh', auto: false, container: true }), 'Extra high effort, in a container')
  assert.equal(optsLine({ loop: { mode: 'timer', everyMin: 30, text: 'x' }, worktree: false }), 'Timer every 30 min, no own branch')
  assert.equal(optsLine({ auto: false }), 'Default model')
  assert.equal(optsLine({ research: true }), 'Research')
})

test('attached files come back out of a saved message', () => {
  const paths = ['/a/b c.png', '/d.txt']
  assert.deepEqual(splitAttached(withAttached('One\n\n- two', paths)), { text: 'One\n\n- two', paths })
  assert.deepEqual(splitAttached(withAttached('', paths)), { text: '', paths })
  assert.deepEqual(splitAttached('Attached files:\n- /a\nand more'), { text: 'Attached files:\n- /a\nand more', paths: [] })
})

test('Plan restores explicit picks and ignores damaged drafts', () => {
  const draft = { project: '/a', f: { ...BLANK, ai: 'codex', picks: { auto: false, effort: 'high' }, own: false, checks: 'Test it' }, picked: { kind: 'after', id: 'a' } }
  assert.deepEqual(planDraft(JSON.stringify(draft)), draft)
  for (const raw of ['', '{', 'null', '{}', JSON.stringify({ ...draft, f: { ...BLANK, checks: 3 } }), JSON.stringify({ ...draft, picked: { kind: 'after' } })])
    assert.equal(planDraft(raw), undefined)
})
