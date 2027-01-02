import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { cliArgs, discuss, runCli, otherAi, turnPrompt, summaryOf, failureText, type Ai } from '../src/hub/discuss'

type Call = { ai: Ai; prompt: string; cwd: string }
const fake = (replies: string[]) => {
  const calls: Call[] = []
  const spawn = async (ai: Ai, prompt: string, cwd: string) => { calls.push({ ai, prompt, cwd }); return replies[calls.length - 1] ?? 'more' }
  return { calls, spawn }
}

describe('discuss', () => {
  it('picks the other AI by default', () => {
    assert.equal(otherAi('claude'), 'codex')
    assert.equal(otherAi('codex'), 'claude')
  })

  it('one round asks the other AI once, in the chat cwd, and reads its Agreed/Disagreed lines', async () => {
    const { calls, spawn } = fake(['Use a map.\nAgreed on: a map is fine\nDisagreed on: the name'])
    const r = await discuss({ question: 'Map or array?', from: 'claude', cwd: '/p', context: 'hot path' }, spawn)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].ai, 'codex')
    assert.equal(calls[0].cwd, '/p')
    assert.match(calls[0].prompt, /Map or array\?/)
    assert.match(calls[0].prompt, /hot path/)
    assert.match(r.text, /codex/)
    assert.match(r.text, /Agreed on: a map is fine/)
    assert.match(r.text, /Disagreed on: the name/)
    assert.equal(r.turns.length, 1)
  })

  it('rounds above one feed each reply back to the other side', async () => {
    const { calls, spawn } = fake(['codex one', 'claude reply', 'codex two\nAgreed on: x\nDisagreed on: none'])
    const r = await discuss({ question: 'Q', from: 'claude', cwd: '/p', rounds: 2 }, spawn)
    assert.deepEqual(calls.map(c => c.ai), ['codex', 'claude', 'codex'])
    assert.match(calls[1].prompt, /codex one/)
    assert.match(calls[2].prompt, /claude reply/)
    assert.equal(r.turns.length, 3)
  })

  it('clamps rounds to 1 to 3 and honors with', async () => {
    const a = fake([])
    await discuss({ question: 'Q', from: 'claude', cwd: '/p', rounds: 9 }, a.spawn)
    assert.equal(a.calls.length, 5)
    const b = fake([])
    await discuss({ question: 'Q', from: 'claude', with: 'claude', cwd: '/p', rounds: 0 }, b.spawn)
    assert.deepEqual(b.calls.map(c => c.ai), ['claude'])
  })

  it('a missing summary says so; a failing CLI becomes a clear error', async () => {
    assert.equal(summaryOf('no lines here'), 'Agreed on: not stated\nDisagreed on: not stated')
    const r = await discuss({ question: 'Q', from: 'claude', cwd: '/p' }, async () => { throw new Error('boom') })
    assert.match(r.error ?? '', /codex/)
  })

  it('names secrets by name only in the prompt', () => {
    assert.match(turnPrompt('codex', 'Q', [], true), /\.env/)
  })

  it('classifies signed out, usage limit and timeout', () => {
    assert.match(failureText('codex', 'Error: not logged in, run codex login'), /codex login/)
    assert.match(failureText('claude', 'Please run /login'), /claude/)
    assert.match(failureText('codex', 'You hit your usage limit'), /usage limit/)
    assert.match(failureText('claude', 'x', true), /timed out/)
  })

  it('reads the reason off the error lines, not off the repeated question', async () => {
    const fail = (ai: Ai, output: (prompt: string) => string, question: string) => discuss({ question, from: 'claude', with: ai, cwd: '/p' }, async (_ai, prompt) => { throw new Error(output(prompt)) })
    const limit = (p: string) => `user\n${p}\nERROR: You've hit your usage limit. Try again in 3 hours, or sign in with another account.`
    assert.equal((await fail('codex', limit, 'Where should the sign in button go?')).error, 'codex hit its usage limit; try again when it resets.')
    const crash = (p: string) => `user\n${p}\nstream disconnected before completion`
    assert.match((await fail('codex', crash, 'Why does login answer 401?\nIs it the quota page?')).error!, /^codex failed: .*stream disconnected/)
    assert.equal(failureText('codex', 'user\nShould sign in ask twice?\nexec cat src/login.ts\nERROR: stream disconnected'), 'codex failed: ERROR: stream disconnected')
    assert.match(failureText('codex', '2026-12-31T05:10:42Z ERROR codex_core: unexpected status 401 Unauthorized'), /signed out/)
    assert.match(failureText('claude', 'API Error: 429 too many requests'), /usage limit/)
    // Nothing but the repeated question, also inside another line.
    assert.equal((await fail('codex', p => `user\n${p}`, 'Explain quota errors')).error, 'codex failed: no output')
    assert.equal((await fail('codex', () => 'prompt: Question: Why does login hit a usage limit?\nexit code 1', 'Why does login hit a usage limit?')).error, 'codex failed: exit code 1')
    assert.equal((await fail('codex', () => 'asked: Why does login hit a usage limit?\nERROR: 401 Unauthorized', 'Why does login hit a usage limit?')).error, 'codex is signed out; sign in with codex login.')
  })
})

describe('discuss cli argv', () => {
  it('runs Codex in the read-only sandbox, never bypassing it', () => {
    const [cmd, args] = cliArgs('codex')
    assert.equal(cmd, 'codex')
    assert.deepEqual(args.slice(args.indexOf('--sandbox'), args.indexOf('--sandbox') + 2), ['--sandbox', 'read-only'])
    assert.ok(!args.some(a => a.includes('dangerously')))
  })
  it('gives Claude read tools only', () => {
    const [, args] = cliArgs('claude')
    assert.equal(args[args.indexOf('--tools') + 1], 'Read,Grep,Glob')
    assert.ok(args.includes('--strict-mcp-config') && args[args.indexOf('--setting-sources') + 1] === 'project')
  })
})

describe('runCli', () => {
  it('keeps a letter whole when the reply comes in two pieces', { skip: process.platform === 'win32' }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-discuss-')), was = process.env.PATH
    fs.writeFileSync(path.join(dir, 'codex'), `#!${process.execPath}
const b = Buffer.from('안녕')
process.stdout.write(b.subarray(0, 1))
setTimeout(() => process.stdout.write(b.subarray(1)), 80)
`, { mode: 0o755 })
    process.env.PATH = `${dir}${path.delimiter}${was}`
    try { assert.equal(await runCli('codex', 'hi', dir), '안녕') } finally { process.env.PATH = was; fs.rmSync(dir, { recursive: true, force: true }) }
  })
})
