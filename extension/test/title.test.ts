import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanTitle, fallbackTitle, titleFor } from '../src/hub/title'

test('fallback: first five words, capitalised, no punctuation', () => {
  assert.equal(fallbackTitle('fix the login redirect loop on armasu please'), 'Fix the login redirect loop')
  assert.equal(fallbackTitle('   '), 'New chat')
  assert.equal(fallbackTitle('Lets do updates to the 25d1 worktree'), 'Lets do updates')
  assert.equal(fallbackTitle('Check SEO on google and report'), 'Check SEO on google')
})

test('cleanTitle: quotes, trailing dot and long answers trimmed', () => {
  assert.equal(cleanTitle('"Fix login redirect."'), 'Fix login redirect')
  assert.equal(cleanTitle('Title: Fix login redirect loop now please ok'), 'Fix login redirect loop now')
  assert.equal(cleanTitle(''), undefined)
  for (const lead of ['Sure! Here is a title: ', "Here's the title:\n", 'Here is a short title: ', 'Okay, here is your title: ']) assert.equal(cleanTitle(lead + 'Fix login'), 'Fix login', lead)
  for (const title of ['None of the filters work', 'Null check on save', 'Unknown error page']) assert.equal(cleanTitle(title), title)
})

test('a refusal or a sentence about the task is no title', async () => {
  for (const answer of ["I can't help with that", 'I can’t help with that.', 'Sorry, I cannot name this', "I'm not able to do that", 'This task is about the login page', 'The user wants a login fix', "Here's a name: Login fix", 'Please provide the task', 'Fix the login page so that it works again on phones and tablets']) {
    assert.equal(cleanTitle(answer), undefined, answer)
    assert.equal(await titleFor('fix the login loop', async () => answer), 'Fix the login loop', answer)
  }
  for (const title of ['I/O error retries', 'iPhone layout pass', 'This week chart fix', 'YouTube import']) assert.equal(cleanTitle(title)?.split(' ').length, title.split(/[ /]/).length, title)
})

test('a refusal is told from a name that opens with the same words', () => {
  for (const answer of ['Sorry, no task', 'I need more details', 'Unable to determine a task name', 'Cannot generate a title', 'There is no task to name', 'Need more details to name this', 'What task do you mean?', 'The task is to fix the login', 'This is a coding task', 'No task was given', "Can't help with that", 'Happy to help, what is the task?', 'Clarification needed about the task', 'My apologies, the text is unclear', 'There is not enough context', "There's no clear task here", 'There is nothing to name', 'N/A', 'null', '"None"', 'Task unclear', 'The task is unclear.', 'Unknown', 'Sure! Here is a title:', 'Here is a title: N/A'])
    assert.equal(cleanTitle(answer), undefined, answer)
  for (const title of ['The user menu fix', 'No title on cards', 'User list paging', 'I18n for settings', 'You tab on phone', 'This week report', 'Request log page', "Can't help button broken", 'No context menu', 'The task list fix', 'Need more padding', 'There is no back button', 'There is no title bar', "There's no name field"])
    assert.equal(cleanTitle(title), title)
})

test('titleFor: model answer when it comes, fallback when it fails or is slow', async () => {
  assert.equal(await titleFor('fix it', async () => 'Fix login redirect'), 'Fix login redirect')
  assert.equal(await titleFor('fix the login loop', async () => { throw new Error('x') }), 'Fix the login loop')
  assert.equal(await titleFor('fix the login loop', () => new Promise(r => setTimeout(() => r('Late'), 50)), 10), 'Fix the login loop')
})

test('titleFor: with nobody to ask, the name comes from the goal alone', async () => {
  assert.equal(await titleFor('fix the login loop', undefined), 'Fix the login loop')
})

test('titleFor: hands its wait to ask, so the model call can die with it', async () => {
  let got: number | undefined
  await titleFor('fix it', async (_p, ms) => { got = ms; return 'Fix it' }, 1234)
  assert.equal(got, 1234)
})

test('titleFor: waits 5 s by default, so a slow model call cannot hold a new chat long', async () => {
  let got: number | undefined
  await titleFor('fix it', async (_p, ms) => { got = ms; return 'Fix it' })
  assert.equal(got, 5000)
})
