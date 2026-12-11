import { describe, it } from 'node:test'
import * as assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { seedHistory } from '../src/hub/prompt-history'

describe('seedHistory', () => {
  it('copies the project\'s last 5 distinct prompts under the new worktree, oldest first', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-'))
    const file = path.join(dir, 'history.jsonl'), main = '/r/app', trees = path.join(main, '.claude', 'worktrees'), wt = path.join(trees, 'new-1a2b')
    const row = (display: string, project: string) => JSON.stringify({ display, pastedContents: {}, timestamp: 1, project, sessionId: 's' })
    fs.writeFileSync(file, [
      row('p1', main), row('p2', main), row('other', '/r/elsewhere'), row('p3', path.join(trees, 'old-9f9f')),
      row('p4', main), 'not json', row('p5', main), row('p4', main), row('p6', main), row('lookalike', '/r/app2'),
    ].join('\n') + '\n')
    try {
      assert.equal(seedHistory(main, wt, file), 5)
      const added = fs.readFileSync(file, 'utf8').trimEnd().split('\n').slice(-5).map(l => JSON.parse(l))
      assert.deepEqual(added.map(e => e.display), ['p2', 'p3', 'p5', 'p4', 'p6'])
      assert.ok(added.every(e => e.project === wt && e.sessionId === 's'))
      assert.equal(seedHistory(main, wt, path.join(dir, 'missing.jsonl')), 0)
      // No newline at the end: the copy starts on its own line.
      const bare = path.join(dir, 'bare.jsonl')
      fs.writeFileSync(bare, row('last', main))
      assert.equal(seedHistory(main, wt, bare), 1)
      assert.deepEqual(fs.readFileSync(bare, 'utf8').trimEnd().split('\n').map(l => JSON.parse(l).project), [main, wt])
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })
})
