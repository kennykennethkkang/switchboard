import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applySmartSet, cleanSettings, tuneOf } from '../src/hub/smart-tune'

test('applySmartSet sets a mode, a task rule and the thresholds', () => {
  let s = applySmartSet({}, { kind: 'ponytail', mode: 'fixed' }, 1)
  s = applySmartSet(s, { kind: 'ponytail', task: 'ui', value: 'full' }, 2)
  s = applySmartSet(s, { minN: 8 }, 3)
  s = applySmartSet(s, { margin: 0.2 }, 4)
  assert.deepEqual(s, { kinds: { ponytail: { mode: 'fixed', rules: { ui: 'full' } } }, minN: 8, margin: 0.2, updatedAt: 4 })
  assert.deepEqual(tuneOf(s, 'ponytail'), { mode: 'fixed', rules: { ui: 'full' }, minN: 8, margin: 0.2 })
  assert.deepEqual(tuneOf(s, 'model'), { mode: 'learn', rules: {}, minN: 8, margin: 0.2 })
})

test('applySmartSet clears a rule, resets a kind and everything', () => {
  const s = { kinds: { model: { mode: 'off' as const, rules: { fix: 'sonnet' } }, effort: { rules: { fix: 'low' } } }, minN: 3 }
  assert.deepEqual(applySmartSet(s, { kind: 'model', task: 'fix', value: null }, 9).kinds?.model, { mode: 'off', rules: {} })
  assert.deepEqual(applySmartSet(s, { kind: 'model', reset: true }, 9), { kinds: { effort: { rules: { fix: 'low' } } }, minN: 3, updatedAt: 9 })
  assert.deepEqual(applySmartSet(s, { reset: true }, 9), { updatedAt: 9 })
})

test('applySmartSet leaves the settings alone on a bad change', () => {
  const s = { minN: 4 }
  for (const c of [{ kind: 'model' as const, task: 'fix', value: 'gpt' }, { kind: 'question' as const, task: 'fix', value: 'off' }, { kind: 'ponytail' as const, task: 'nap', value: 'full' },
    { kind: 'role' as never, mode: 'off' as const }, { kind: 'loop' as const, mode: 'smart' as never }, { minN: 0 }, { minN: 2.5 }, { margin: 0.9 }, { margin: Number.NaN }]) {
    assert.equal(applySmartSet(s, c, 1), s, JSON.stringify(c))
  }
})

test('cleanSettings drops unknown kinds, tasks, values and out-of-range numbers', () => {
  const raw = { minN: 500, margin: 0.3, kinds: { ponytail: { mode: 'fixed', rules: { ui: 'full', nap: 'lite', fix: 'huge' } }, role: { mode: 'off' }, model: { mode: 'weird' }, effort: 'x' } }
  assert.deepEqual(cleanSettings(raw), { margin: 0.3, kinds: { ponytail: { mode: 'fixed', rules: { ui: 'full' } } } })
  assert.deepEqual(cleanSettings(null), {})
  assert.deepEqual(cleanSettings('junk'), {})
})
