import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { claimCodexJob, jobLines, winCodexJob } from '../src/hub/codex-jobs'

describe('jobLines', () => {
  it('renders supported Codex rollout records from a real role run', () => {
    const fixture = path.join(__dirname, 'fixtures', 'codex-role-run.jsonl')
    const rows = fs.readFileSync(fixture, 'utf8').trim().split('\n')
    const out = rows.flatMap(line => jobLines(line, '/private/tmp/sb-6bef/ws')).join('')
    assert.match(out, /brief  Run the shell command: ls \./)
    assert.match(out, /codex  I’ll run the commands/)
    assert.match(out, /\$ ls \./)
    assert.match(out, /added a\.txt/)
    assert.match(out, /Job done in /)
    assert.equal(out.split('brief  ').length - 1, 1)
  })

  it('limits brief to three lines and strips control characters', () => {
    const line = JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'one\ntwo\nthree\nfour\u001b[31m' }] } })
    assert.deepEqual(jobLines(line), ['brief  one\r\n', '        two\r\n', '        three\r\n'])
  })

  it('shows only the last six command output lines dimmed', () => {
    const line = JSON.stringify({ type: 'event_msg', payload: { type: 'item_completed', item: { type: 'CommandExecution', command: ['/bin/zsh', '-lc', 'echo \u001b[31mhi'], aggregated_output: 'a\nb\nc\nd\ne\nf\ng', exit_code: 2, duration: { secs: 1, nanos: 250000000 } } } })
    assert.deepEqual(jobLines(line), ['$ echo hi\r\n', '\u001b[31m  failed, exit 2, 1.3 s\u001b[0m\r\n', '\u001b[2mb\u001b[0m\r\n', '\u001b[2mc\u001b[0m\r\n', '\u001b[2md\u001b[0m\r\n', '\u001b[2me\u001b[0m\r\n', '\u001b[2mf\u001b[0m\r\n', '\u001b[2mg\u001b[0m\r\n'])
  })
})

describe('failed steps', () => {
  const item = (fields: Record<string, unknown>) => JSON.stringify({ type: 'event_msg', payload: { type: 'item_completed', item: fields } })

  it('marks a command Codex reports as failed', () => {
    assert.deepEqual(jobLines(item({ type: 'CommandExecution', command: 'false', status: 'failed', exit_code: 1, duration: { secs: 0, nanos: 0 } })), ['$ false\r\n', '\u001b[31m  failed, exit 1, 0.0 s\u001b[0m\r\n'])
    assert.deepEqual(jobLines(item({ type: 'CommandExecution', command: 'true', status: 'completed', exit_code: 0, duration: { secs: 0, nanos: 0 } })), ['$ true\r\n', '  exit 0, 0.0 s\r\n'])
  })

  it('marks a file change Codex reports as failed', () => {
    assert.deepEqual(jobLines(item({ type: 'FileChange', status: 'failed', changes: { '/ws/a.txt': { type: 'update' } } }), '/ws'), ['\u001b[31m  failed to edit a.txt\u001b[0m\r\n'])
  })
})

describe('claimCodexJob', () => {
  it('lets one of two windows on the same folder open a run, and a later resume claim again', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'codex-claims-')), 'codex-job-claims.json')
    assert.equal(claimCodexJob(file, 'run-1', 1000), true)
    assert.equal(claimCodexJob(file, 'run-1', 1050), false)
    assert.equal(claimCodexJob(file, 'run-2', 1050), true)
    assert.equal(claimCodexJob(file, 'run-1', 1000 + 60_000), true)
  })
})

describe('winCodexJob', () => {
  const claims = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'codex-claims-')), 'codex-job-claims.json')

  it('gives the tab to the window with the lead chat terminal, even when another window hears first', async () => {
    const file = claims()
    const other = winCodexJob(Promise.resolve(false), () => claimCodexJob(file, 'run-1'), 50)
    const holder = winCodexJob(Promise.resolve(true), () => claimCodexJob(file, 'run-1'), 50)
    assert.deepEqual(await Promise.all([other, holder]), [false, true])
  })

  it('still opens one tab when no window holds the terminal or the check fails', async () => {
    const file = claims()
    const wins = await Promise.all([Promise.resolve(false), Promise.reject(new Error('ps failed'))].map(h => winCodexJob(h, () => claimCodexJob(file, 'run-1'), 10)))
    assert.deepEqual(wins.sort(), [false, true])
  })
})
