/**
 * Starred chats: the toggle, and each star's digest built from hub state and notes.
 */
import './temp-home'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { readStarred, saveStar, starredRows, toggleStar } from '../src/hub/starred'
import type { HubState } from '../src/hub/types'

describe('starred', () => {
  it('saves each toggle over the stars on disk and leaves open readers intact', t => {
    const a = { sessionId: 'a', ai: 'claude' as const, name: 'a', cwd: '/a' }
    const b = { ...a, sessionId: 'b' }
    saveStar(a, true, 1)
    const fd = fs.openSync(path.join(os.homedir(), '.claude', 'switchboard', 'starred.json'), 'r')
    t.after(() => fs.closeSync(fd))
    saveStar(b, true, 2)
    assert.deepEqual(readStarred().map(x => x.sessionId), ['a', 'b'])
    assert.deepEqual(JSON.parse(fs.readFileSync(fd, 'utf8')), [{ ...a, starredAt: 1 }])
    saveStar(a, false)
    saveStar(b, false)
    assert.deepEqual(readStarred(), [])
  })

  it('stars once and unstars', () => {
    const one = toggleStar([], { sessionId: 'a', ai: 'claude', name: 'n', cwd: '/c' }, true, 5)
    assert.equal(toggleStar(one, { sessionId: 'a', ai: 'claude', name: 'n', cwd: '/c' }, true, 6).length, 1)
    assert.equal(toggleStar(one, { sessionId: 'a', ai: 'claude', name: 'n', cwd: '/c' }, false, 7).length, 0)
  })

  it('builds the digest from the live chat, the newest note, and keeps a closed chat', () => {
    const state = {
      chats: [{ pid: 1, sessionId: 'a', name: 'boardChat', cwd: '/u/Armasu', link: '', live: true, why: [], updatedAt: 9 }],
      live: [{ sessionId: 'a', cwd: '/u/Armasu', prompt: 'add codex', limits: [], at: 1 }],
    } as unknown as HubState
    const list = [
      { sessionId: 'a', ai: 'claude' as const, name: 'old', cwd: '/u/Armasu', starredAt: 1 },
      { sessionId: 'b', ai: 'codex' as const, name: 'gone', cwd: '/u/x', starredAt: 2 },
    ]
    const rows = starredRows(list, state, { a: 'x'.repeat(400) })
    assert.equal(rows[0].name, 'boardChat')
    assert.equal(rows[0].live, true)
    assert.equal(rows[0].digest.lastPrompt, 'add codex')
    assert.equal(rows[0].digest.note?.length, 300)
    assert.equal(starredRows(list, state, {}, { b: 'Armasu · continued' })[1].chain, 'Armasu · continued')
    assert.equal(rows[0].digest.resume, 'claude --resume a')
    assert.equal(rows[1].name, 'gone')
    assert.equal(rows[1].live, false)
    assert.equal(rows[1].digest.resume, 'codex resume --dangerously-bypass-approvals-and-sandbox --dangerously-bypass-hook-trust -p switchboard -c check_for_update_on_startup=false b')
  })
})

it('a starred Nemotron digest keeps the provider when the row leaves the board', () => {
  const star = { sessionId: 'a', ai: 'codex' as const, name: 'Fix', cwd: '/a', starredAt: 1, nemotron: 'nvidia:nemotron-test' }
  const [row] = starredRows([star], { chats: [], live: [] } as unknown as HubState, {})
  assert.match(row.digest.resume, /model_provider=switchboard_nvidia/)
  assert.match(row.digest.resume, /nvidia\/nemotron-test/)
})
