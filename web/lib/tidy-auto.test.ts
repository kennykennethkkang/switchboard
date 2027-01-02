import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SENT_OFF } from '../../extension/src/hub/sent-kinds'
import { offOnce, tidyLine, tidyWorth } from './tidy-auto'

test('tidyWorth: skips short text and slash commands', () => {
  assert.equal(tidyWorth('fix it'), false)
  assert.equal(tidyWorth('   /effort high and more words'), false)
  assert.equal(tidyWorth('fix the login bug pls'), true)
})

test('tidyLine: what goes, and the button beside it', () => {
  const draft = 'fix teh login, dont push'
  assert.deepEqual(tidyLine(draft, undefined), { send: draft })
  assert.deepEqual(tidyLine(draft, { text: draft }), { send: draft })
  assert.deepEqual(tidyLine(draft, { text: "Fix the login. Don't push." }), { send: "Fix the login. Don't push.", say: "Tidy will send: Fix the login. Don't push.", act: 'typed' })
  assert.deepEqual(tidyLine(draft, { text: 'Fix the login.' }, 'typed'), { send: draft, say: 'Sends as typed.', act: 'again' })
  // Held back: his text goes until he takes the rewrite.
  const held = { text: draft, note: 'Tidy may have left something out, so your text is kept.', offer: 'Fix the login.' }
  assert.deepEqual(tidyLine(draft, held), { send: draft, say: held.note, act: 'tidy' })
  assert.deepEqual(tidyLine(draft, held, 'tidy'), { send: 'Fix the login.', say: 'Tidy will send: Fix the login.', act: 'typed' })
  assert.deepEqual(tidyLine(draft, { text: draft, note: 'Tidy failed, so your text is kept.' }, 'tidy'), { send: draft, say: 'Tidy failed, so your text is kept.' })
  assert.equal(tidyLine(draft, { text: 'X.', learned: ['BH'] }).say, 'Remembered BH. Tidy will send: X.')
  // His text is kept but a word's meaning goes along: the line says so.
  const taught = { ...held, text: `${draft}\n\n(My words: BH means the big home page; PR means pull request.)` }
  assert.deepEqual(tidyLine(draft, taught), { send: taught.text, say: `${held.note} Added at the end: BH means the big home page; PR means pull request.`, act: 'tidy' })
  assert.equal(tidyLine(taught.text, taught).say, held.note)
})

test('Tidy off says so once, and again only after it ran in between', () => {
  const kept = new Map<string, string>()
  const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }
  const off = { text: 'a b', note: `${SENT_OFF}, so only spacing was tidied.` }, slow = { text: 'a b', note: 'Tidy did not answer in time, so only spacing was tidied.' }
  assert.equal(offOnce(off, store).note, off.note)
  assert.deepEqual(offOnce(off, store), { text: 'a b', note: undefined })
  assert.equal(offOnce(slow, store).note, slow.note)
  assert.equal(offOnce(off, store).note, undefined)
  offOnce({ text: 'A b.' }, store)
  assert.equal(offOnce(off, store).note, off.note)
  // A browser that keeps nothing still gets the note.
  assert.equal(offOnce(off, undefined).note, off.note)
})
