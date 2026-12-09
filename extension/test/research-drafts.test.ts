import { describe, it, after } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { listDrafts, pruneDrafts, removeDraft } from '../src/hub/research-drafts'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'research-drafts-'))
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
const sid = '123e4567-e89b-12d3-a456-426614174000'

describe('research drafts', () => {
  it('lists recent UUID drafts newest first with their file text and mtime', () => {
    const dir = path.join(tmp, 'recent')
    fs.mkdirSync(dir)
    const now = Date.now(), newer = '123e4567-e89b-12d3-a456-426614174001'
    fs.writeFileSync(path.join(dir, `${sid}.md`), 'older')
    fs.writeFileSync(path.join(dir, `${newer}.md`), 'newer')
    fs.utimesSync(path.join(dir, `${sid}.md`), now / 1000 - 100, now / 1000 - 100)
    fs.utimesSync(path.join(dir, `${newer}.md`), now / 1000 - 10, now / 1000 - 10)
    assert.deepEqual(listDrafts(dir, now).map(d => [d.sessionId, d.text]), [[newer, 'newer'], [sid, 'older']])
    assert.ok(Math.abs(listDrafts(dir, now)[0].at - (now - 10_000)) < 20)
  })

  it('caps content and ignores old, malformed, non-markdown, and symlink entries', () => {
    const dir = path.join(tmp, 'filter')
    fs.mkdirSync(dir)
    const now = Date.now()
    fs.writeFileSync(path.join(dir, `${sid}.md`), 'x'.repeat(60_010))
    fs.writeFileSync(path.join(dir, 'not-a-session.md'), 'no')
    fs.writeFileSync(path.join(dir, `${sid}.txt`), 'no')
    const old = '123e4567-e89b-12d3-a456-426614174002'
    fs.writeFileSync(path.join(dir, `${old}.md`), 'old')
    fs.utimesSync(path.join(dir, `${old}.md`), now / 1000 - 7_201, now / 1000 - 7_201)
    fs.symlinkSync(path.join(dir, `${sid}.md`), path.join(dir, '123e4567-e89b-12d3-a456-426614174003.md'))
    assert.deepEqual(listDrafts(dir, now).map(d => [d.sessionId, d.text.length]), [[sid, 60_000]])
  })

  it('prunes drafts older than six hours and removes one session draft', () => {
    const dir = path.join(tmp, 'prune')
    fs.mkdirSync(dir)
    const old = '123e4567-e89b-12d3-a456-426614174004'
    fs.writeFileSync(path.join(dir, `${old}.md`), 'old')
    fs.writeFileSync(path.join(dir, `${sid}.md`), 'current')
    const now = Date.now()
    fs.utimesSync(path.join(dir, `${old}.md`), now / 1000 - 21_601, now / 1000 - 21_601)
    pruneDrafts(dir, now)
    assert.equal(fs.existsSync(path.join(dir, `${old}.md`)), false)
    assert.equal(removeDraft(dir, sid), true)
    assert.equal(fs.existsSync(path.join(dir, `${sid}.md`)), false)
    assert.equal(removeDraft(dir, sid), false)
  })

  it('treats a missing directory as empty and safe to prune', () => {
    const dir = path.join(tmp, 'missing')
    assert.deepEqual(listDrafts(dir), [])
    assert.doesNotThrow(() => pruneDrafts(dir))
    assert.equal(removeDraft(dir, sid), false)
  })
})
