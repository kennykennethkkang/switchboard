import { it } from 'node:test'
import * as os from 'os'
import * as path from 'path'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import { isTempDir, sweepCodexHooks } from '../src/hub/temp'

it('treats the bench kit under ~/.claude as temp, not the rest of ~/.claude', () => {
  const kit = path.join(os.homedir(), '.claude', 'bench-kit')
  for (const p of [kit, path.join(kit, 'runs', 'a1')]) assert.equal(isTempDir(p), true, p)
  for (const p of [path.join(os.homedir(), '.claude'), path.join(os.homedir(), '.claude', 'bench-kitchen')]) assert.equal(isTempDir(p), false, p)
})

it('sweeps only session logs untouched for 14 days, leaving directories and links alone', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-hooks-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = (n: number) => path.join(dir, `01a1cf67-6513-7fb0-83c3-e1061c26d29${n}.jsonl`)
  const old = new Date(Date.now() - 15 * 86_400_000)
  for (const p of [file(1), file(2), file(1) + '.bak', path.join(dir, 'other.jsonl')]) {
    fs.writeFileSync(p, '')
    if (p !== file(2)) fs.utimesSync(p, old, old)
  }
  fs.mkdirSync(file(3))
  fs.utimesSync(file(3), old, old)
  fs.symlinkSync(path.join(dir, 'other.jsonl'), file(4))
  await sweepCodexHooks(dir)
  assert.ok(!fs.existsSync(file(1)))
  assert.equal(fs.readdirSync(dir).length, 5)
  await sweepCodexHooks(path.join(dir, 'missing'))
})
