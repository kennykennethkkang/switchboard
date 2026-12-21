import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tidyWorth } from './tidy-auto'

test('tidyWorth: skips short text and slash commands', () => {
  assert.equal(tidyWorth('fix it'), false)
  assert.equal(tidyWorth('   /effort high and more words'), false)
  assert.equal(tidyWorth('fix the login bug pls'), true)
})
