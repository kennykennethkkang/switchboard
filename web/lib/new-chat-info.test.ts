import { test } from 'node:test'
import assert from 'node:assert/strict'
import { infoRows, MAX_LINE, NEW_CHAT_INFO, type Info } from './new-chat-info'

test('every info card reads at a glance', () => {
  for (const [k, info] of Object.entries(NEW_CHAT_INFO) as Array<[string, Info]>) {
    assert.ok(info.does && (info.use || info.best), `${k}: needs Does and For`)
    for (const [row, line] of infoRows(info)) {
      assert.ok(line.length <= MAX_LINE, `${k}.${row} is ${line.length} chars, split it or say less`)
      assert.ok(line.split(/\.\s/).length <= 2, `${k}.${row}: too many sentences`)
      assert.ok(!line.includes('\u2014'), `${k}.${row}: em dash`)
    }
  }
})

test('the AI card says what each AI is best for', () => {
  assert.deepEqual(infoRows(NEW_CHAT_INFO.ai).map(([t]) => t), ['Does', 'Claude', 'Codex', 'Nemotron', 'Note'])
})
