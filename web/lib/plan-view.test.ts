import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planAddAction, planTabOf, visibleChangeFiles } from './plan-view'

test('planTabOf accepts the five plan sections and defaults unknown values', () => {
  assert.equal(planTabOf('stopped'), 'stopped')
  assert.equal(planTabOf('queue'), 'queue')
  assert.equal(planTabOf('other'), 'decide')
  assert.equal(planTabOf(null), 'decide')
})

test('visibleChangeFiles filters paths and limits the collapsed list to twenty', () => {
  const files = Array.from({ length: 71 }, (_, i) => ({ path: `folder/file-${i}.ts` }))
  assert.equal(visibleChangeFiles(files, false, '').length, 20)
  assert.equal(visibleChangeFiles(files, true, '').length, 71)
  assert.deepEqual(visibleChangeFiles(files, false, 'FILE-7').map(f => f.path), ['folder/file-7.ts', 'folder/file-70.ts'])
})

test('planAddAction opens Queue in the layout the user is viewing', () => {
  assert.equal(planAddAction(true), 'tab')
  assert.equal(planAddAction(false), 'scroll')
})
