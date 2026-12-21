import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { definedWords, learnWord, readVocab, unknownWords, usesWord, vocabNote } from '../src/hub/vocab'

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vocab-')), 'vocab.json')

test('learnWord saves a meaning, an empty one skips, and a later meaning un-skips', () => {
  const f = tmp()
  assert.deepEqual(readVocab(f), { words: {}, skip: [] })
  learnWord(' BH ', 'Bounty Hunter   category', f)
  learnWord('zorp', '', f)
  assert.deepEqual(readVocab(f), { words: { BH: 'Bounty Hunter category' }, skip: ['zorp'] })
  learnWord('Zorp', 'test server', f)
  learnWord('bh', 'Bounty Hunter', f)
  assert.deepEqual(readVocab(f), { words: { Zorp: 'test server', bh: 'Bounty Hunter' }, skip: [] })
})

test('readVocab drops bad entries and a broken file', () => {
  const f = tmp()
  fs.writeFileSync(f, JSON.stringify({ words: { ok: 'yes', empty: '', n: 3 }, skip: ['a', 4] }))
  assert.deepEqual(readVocab(f), { words: { ok: 'yes' }, skip: ['a'] })
  fs.writeFileSync(f, JSON.stringify({ words: Object.fromEntries(Array.from({ length: 401 }, (_, i) => [`w${i}`, 'm'])), skip: Array.from({ length: 401 }, (_, i) => `s${i}`) }))
  const big = readVocab(f)
  assert.equal(Object.keys(big.words).length, 400)
  assert.equal(big.words.w0, undefined)
  assert.equal(big.skip.length, 400)
  fs.writeFileSync(f, '{nope')
  assert.deepEqual(readVocab(f), { words: {}, skip: [] })
})

test('usesWord matches whole words in any case, hyphens included', () => {
  assert.ok(usesWord('run Crowd-AB now', 'crowd-ab'))
  assert.ok(usesWord('BH.', 'bh'))
  assert.equal(usesWord('aardvark', 'aar'), false)
  assert.equal(usesWord('a (b', '(b'), true)
})

test('vocabNote lists names and spellings, meanings only for used words; unknownWords keeps new words from the draft', () => {
  const v = { words: { BH: 'Bounty Hunter' }, skip: [] }
  const note = vocabNote('check ship', v, ['Clearcard'])
  assert.match(note, /Clearcard, .*Ship/)
  assert.match(note, /Ship: Switchboard's page/)
  assert.doesNotMatch(note, /Bounty/)
  assert.deepEqual(unknownWords('<unknown>Clearcard, qq, "kk", not-there</unknown>', 'Clearcard qq kk', v, ['Clearcard']), ['qq', 'kk'])
  assert.deepEqual(unknownWords('no tags', 'qq', v), [])
})

test('definedWords reads term: meaning lines for terms in the draft, two at most', () => {
  assert.deepEqual(definedWords('<defined>- "tira": traditional IRA\nghost: not in draft\nrira: Roth IRA\nx: y</defined>', 'tira rira x'), [{ word: 'tira', means: 'traditional IRA' }, { word: 'rira', means: 'Roth IRA' }])
  assert.deepEqual(definedWords('<defined></defined>', 'a'), [])
})
