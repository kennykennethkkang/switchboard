import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { readRuns, runArgs, tailOf } from '../src/hub/test-run'

test('runArgs passes options as files and the project only when not Default', () => {
  const crowd = runArgs({ tool: 'crowd', project: '*', goal: 'pick one', options: [{ label: 'A', text: 'a' }, { label: 'B', text: 'b' }] }, '/d', ['/d/1', '/d/2'], 'node')
  assert.equal(crowd.cmd, 'node')
  assert.deepEqual(crowd.args.slice(1), ['--goal', 'pick one', '--option', '@/d/1', '--option', '@/d/2', '--label', 'A', '--label', 'B', '--out', '/d'])
  const mf = runArgs({ tool: 'mirofish', project: 'Armasu', goal: 'g', options: [{ label: 'S', text: 's' }] }, '/d', ['/d/s.md'])
  assert.equal(mf.cmd, 'python3')
  assert.deepEqual(mf.args.slice(1), ['/d/s.md', '--goal=g', '--out', '/d', '--project', 'Armasu'])
})

test('tailOf keeps the last lines, folds carriage-return progress and drops colors', () => {
  assert.deepEqual(tailOf('one\n\x1b[32mtwo\x1b[0m\n10%\r50%\r100%\n\n', 5), ['one', 'two', '100%'])
  assert.deepEqual(tailOf('a\nb\nc', 2), ['b', 'c'])
  assert.deepEqual(tailOf('key sk-or-v1-0123456789abcdef0123 and AIzaSyA1234567890abcdefghijklmnopqrstu'), ['key [removed] and [removed]'])
})

test('readRuns reads each run folder and its exit state', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'test-run-'))
  try {
    const put = (id: string, at: number, files: Record<string, string>) => {
      fs.mkdirSync(path.join(root, id))
      fs.writeFileSync(path.join(root, id, 'run.json'), JSON.stringify({ id, tool: 'crowd', project: '*', goal: 'g', labels: ['A', 'B'], at }))
      for (const [f, v] of Object.entries(files)) fs.writeFileSync(path.join(root, id, f), v)
    }
    put('ok', 3, { exit: '0\n', 'run.log': 'Winner: A' })
    put('bad', 2, { exit: '1\n' })
    put('live', 4, { pid: String(process.pid) })
    put('stop', 1, { exit: 'stopped' })
    fs.mkdirSync(path.join(root, 'half'))
    const runs = readRuns(root)
    assert.deepEqual(runs.map(r => [r.id, r.state, r.code]), [['live', 'running', undefined], ['ok', 'done', 0], ['bad', 'failed', 1], ['stop', 'stopped', undefined]])
    assert.deepEqual(runs[1].tail, ['Winner: A'])
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})
