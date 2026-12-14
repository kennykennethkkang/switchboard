import { test } from 'node:test'
import assert from 'node:assert/strict'
import { baseOf, builtIn, checkText, effectivePick, learnedCheck, rulesLine, settingsLine, shownSettings, smartFlow, taskName, thresholdText } from './smart-flow'
import type { SmartPickRow, SmartState } from './hub-types'

const rates = [
  { kind: 'model', task: 'fix', pick: 'opus', n: 12, useful: 10 },
  { kind: 'model', task: 'fix', pick: 'sonnet', n: 5, useful: 2 },
  { kind: 'ponytail', task: 'fix', pick: 'full', n: 14, useful: 12 },
  { kind: 'ponytail', task: 'fix', pick: 'lite', n: 3, useful: 3 },
]
const row = (at: number, kind: string, task: string, pick: string, why: string, verdict: SmartPickRow['verdict'] = 'pending'): SmartPickRow => ({ at, session: 's' + at, kind, task, pick, why, verdict })

test('built-in labels and base pick', () => {
  assert.equal(builtIn('ponytail', 'tiny'), 'ultra')
  assert.equal(builtIn('model', 'fix'), 'Auto (difficulty and role)')
  assert.equal(builtIn('loop', 'fix'), 'Auto (from the words)')
  assert.equal(taskName('ui'), 'UI')
  assert.deepEqual(baseOf({ kinds: { ponytail: { rules: { fix: 'lite' } } } }, 'ponytail', 'fix'), { value: 'lite', label: 'lite', yours: true })
  assert.deepEqual(baseOf(undefined, 'model', 'fix'), { value: undefined, label: 'Auto (difficulty and role)', yours: false })
})

test('learned check follows minN and margin', () => {
  assert.equal(learnedCheck(rates, 'model', 'fix', 'sonnet', 5, 0.15).best?.pick, 'opus')
  assert.equal(learnedCheck(rates, 'model', 'fix', 'sonnet', 13, 0.15).best, undefined)
  assert.equal(learnedCheck(rates, 'model', 'fix', 'sonnet', 5, 0.5).best, undefined)
  // lite: 3 of 3 is 80% smoothed, under full's 81%
  const lite = learnedCheck(rates, 'ponytail', 'fix', 'full', 3, 0)
  assert.equal(lite.best, undefined)
  assert.equal(lite.nearest?.pick, 'lite')
  assert.equal(thresholdText(1, 0.2), "An option replaces the rule once it has 1 judged pick and a kept rate 20 points above the rule's.")
})

test('learned check matches the runtime on ties and offered options', () => {
  // medium and high tie under an xhigh rule: the later wins; max beats both but sits past the rule and high
  const e = (pick: string, n: number, useful: number) => ({ kind: 'effort', task: 'fix', pick, n, useful })
  const tie = [e('xhigh', 10, 2), e('medium', 8, 8), e('high', 8, 8), e('max', 40, 40), e('low', 40, 40)]
  assert.equal(learnedCheck(tie, 'effort', 'fix', 'xhigh', 5, 0.15).best?.pick, 'high')
  // low is under the lead floor, so a low rule starts at medium and low is never offered
  assert.equal(learnedCheck([e('low', 40, 40), e('medium', 10, 2), e('high', 8, 8)], 'effort', 'fix', 'low', 5, 0.15).best?.pick, 'high')
  const m = [{ kind: 'model', task: 'fix', pick: 'haiku', n: 40, useful: 40 }, { kind: 'model', task: 'fix', pick: 'sonnet', n: 10, useful: 2 }]
  assert.equal(learnedCheck(m, 'model', 'fix', 'sonnet', 5, 0.15).best, undefined)
  assert.match(checkText(learnedCheck(m, 'model', 'fix', 'sonnet', 5, 0.15), 5, 0.15), /No other option in range judged yet/)
  const pt = [{ kind: 'ponytail', task: 'fix', pick: 'full', n: 6, useful: 2 }, { kind: 'ponytail', task: 'fix', pick: 'lite', n: 6, useful: 6 }, { kind: 'ponytail', task: 'fix', pick: 'ultra', n: 6, useful: 6 }]
  assert.equal(learnedCheck(pt, 'ponytail', 'fix', 'full', 5, 0.15).best?.pick, 'lite')
})

test('question learning shows in the next-pick line', () => {
  const qr = [{ kind: 'question', task: 'Approve', pick: 'Approve', n: 10, useful: 3 }, { kind: 'question', task: 'Approve', pick: 'Send back', n: 6, useful: 6 }]
  const f = smartFlow({ rates: qr, picks: [row(1, 'question', 'Approve', 'Approve', 'marked (Recommended)')] }, undefined, 'question')
  assert.equal(f.loop, 'Next Approve pick: Recommended, else the first; learning moves Approve to Send back when offered')
  const none = smartFlow({ rates: [], picks: [row(1, 'question', 'Approve', 'Approve', 'marked')] }, undefined, 'question')
  assert.equal(none.loop, 'Next Approve pick: Recommended, else the first; learning can move it')
  assert.equal(smartFlow({ rates: qr, picks: [] }, { kinds: { question: { mode: 'fixed' } } }, 'question').loop, 'Next other pick: Recommended, else the first')
})

test('a hub reply for an older click does not undo a newer one', () => {
  const mine = { margin: 0.25, updatedAt: 20 }
  assert.equal(shownSettings(mine, { margin: 0.2, updatedAt: 10 }), mine)
  assert.equal(shownSettings(mine, { margin: 0.2, updatedAt: 20 }), mine)
  assert.deepEqual(shownSettings(mine, { margin: 0.25, updatedAt: 30 }), { margin: 0.25, updatedAt: 30 })
  assert.deepEqual(shownSettings(null, undefined), {})
})

test('glance line says what differs from the defaults', () => {
  assert.equal(settingsLine(undefined), 'Every kind learns from the built-in values. Nothing needs changing.')
  assert.equal(settingsLine({ kinds: { ponytail: { rules: { review: 'full' } }, question: { mode: 'fixed' } } }), 'Changed from the defaults: Ponytail your value for 1 task; Question fixed.')
  assert.equal(settingsLine({ kinds: { model: { mode: 'off', rules: { fix: 'opus', ui: 'sonnet' } } }, minN: 8 }), 'Changed from the defaults: Model off, your value for 2 tasks; learning thresholds.')
})

test('overview line per kind', () => {
  assert.equal(rulesLine(undefined, 'model'), 'Built-in for all 8 tasks')
  assert.equal(rulesLine({ kinds: { ponytail: { rules: { review: 'full', ui: 'off' } } } }, 'ponytail'), 'Yours: Review full, UI off; built-in for the rest')
  assert.match(rulesLine(undefined, 'question'), /^No per-task values/)
})

test('effective pick per mode', () => {
  const rule = { model: { rules: { fix: 'sonnet' } } }
  assert.deepEqual(effectivePick(rates, { kinds: rule }, 'model', 'fix'), { value: 'opus', source: 'learned' })
  assert.deepEqual(effectivePick(rates, { kinds: { model: { ...rule.model, mode: 'fixed' } } }, 'model', 'fix'), { value: 'sonnet', source: 'rule' })
  assert.deepEqual(effectivePick(rates, { kinds: { model: { rules: { fix: 'haiku' }, mode: 'fixed' } } }, 'model', 'fix'), { value: "sonnet: your haiku is outside the lead role's range", source: 'rule' })
  assert.equal(effectivePick(rates, { kinds: { model: { mode: 'off' } } }, 'model', 'fix').source, 'off')
  assert.deepEqual(effectivePick(rates, undefined, 'ponytail', 'fix'), { value: 'full', source: 'built-in' })
})

test('flow lights the newest pick and follows the mode', () => {
  const smart: SmartState = { rates, picks: [row(1, 'model', 'fix', 'sonnet', 'typo'), row(2, 'model', 'fix', 'opus', 'learned: opus kept 83% of 12', 'useful')] }
  const f = smartFlow(smart, undefined, 'model')
  const st = (id: string, g = f) => g.steps.find(s => s.id === id)!
  assert.equal(f.pick?.at, 2)
  assert.equal(f.lit, 'fix')
  assert.equal(st('check').note, 'Moved off the rule')
  assert.equal(st('judged').state, 'done')
  assert.equal(st('table').state, 'done')
  const fixed = smartFlow(smart, { kinds: { model: { mode: 'fixed' } } }, 'model')
  assert.equal(st('check', fixed).state, 'skip')
  const off = smartFlow(smart, { kinds: { model: { mode: 'off' } } }, 'model')
  assert.equal(off.lit, undefined)
  assert.equal(st('task', off).state, 'skip')
  assert.match(st('applied', off).detail, /steps aside/)
  const pending = smartFlow({ rates, picks: [row(3, 'ponytail', 'fix', 'full', 'a fix')] }, undefined, 'ponytail')
  assert.equal(st('judged', pending).state, 'now')
  assert.equal(st('check', pending).note, 'Held at the rule')
  assert.equal(pending.loop, 'Next fix pick: full')
  const empty = smartFlow({ rates: [], picks: [] }, undefined, 'loop')
  assert.ok(empty.steps.every(s => s.state === 'next'))
})
