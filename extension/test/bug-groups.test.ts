import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const SCRIPT = path.join(__dirname, '../kit/skills/bug-groups/scripts/groups.mjs')
const git = (cwd: string, args: string[], input?: string) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, input, encoding: 'utf8' }).trim()
const run = (cwd: string, file: string) => { const r = spawnSync('node', [SCRIPT, file, cwd], { encoding: 'utf8' }); return { code: r.status, rows: JSON.parse(r.stdout || '[]'), err: r.stderr } }

const groups = [
  { title: 'Cart counter', area: '/cart', report: 'web-agent-testers/REPORT.md', bugs: ['Cart (0) stays after Add to cart; runs/nadia/04.png', 'Confirmation below the fold on Galaxy S24'] },
  { title: 'Newsletter field', area: '/', bugs: ['Email field has no label'] },
]

/** A repo whose refs/switchboard/todo holds doc, the way the hub writes it. */
function repo(doc: object): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bug-groups-'))
  git(dir, ['init', '-q'])
  const blob = git(dir, ['hash-object', '-w', '--stdin'], JSON.stringify(doc))
  const tree = git(dir, ['mktree'], `100644 blob ${blob}\ttodo.json\n`)
  git(dir, ['update-ref', 'refs/switchboard/todo', git(dir, ['commit-tree', tree, '-m', 'todo'])])
  fs.writeFileSync(path.join(dir, 'g.json'), JSON.stringify(groups))
  return dir
}

describe('bug-groups script', () => {
  it('marks every group new on an empty list and exits 1, with a tagged text under the cap', () => {
    const dir = repo({ version: 1, todo: [], removed: {} })
    const r = run(dir, path.join(dir, 'g.json'))
    assert.equal(r.code, 1, r.err)
    assert.deepEqual(r.rows.map((x: { status: string }) => x.status), ['new', 'new'])
    assert.match(r.rows[0].text, /^Fix and test tester bugs: Cart counter \(\/cart\), 2 bugs: 1\) Cart \(0\)/)
    assert.ok(r.rows[0].text.endsWith(`bug-group ${r.rows[0].key}`))
    assert.ok(r.rows[0].text.length <= 2000)
  })

  it('reads open and done items from the ref, so a sent group is not sent again', () => {
    const probe = repo({ version: 1, todo: [], removed: {} })
    const keys = run(probe, path.join(probe, 'g.json')).rows
    const dir = repo({ version: 1, removed: {}, todo: [{ id: 'a1', text: keys[0].text, at: 1 }], ticked: [{ id: 'b2', text: `old ${keys[1].text}`, at: 1 }] })
    const r = run(dir, path.join(dir, 'g.json'))
    assert.equal(r.code, 0, r.err)
    assert.deepEqual(r.rows.map((x: { status: string; id?: string }) => [x.status, x.id]), [['sent', 'a1'], ['done', 'b2']])
  })

  it('keys a group by area and bug set, not by bug order or case', () => {
    const a = repo({ version: 1, todo: [], removed: {} })
    fs.writeFileSync(path.join(a, 'h.json'), JSON.stringify([{ ...groups[0], title: 'Other words', bugs: [...groups[0].bugs].reverse().map(b => b.toUpperCase()) }]))
    assert.equal(run(a, path.join(a, 'h.json')).rows[0].key, run(a, path.join(a, 'g.json')).rows[0].key)
  })

  it('keeps the tag inside the cap when the title and report are huge', () => {
    const dir = repo({ version: 1, todo: [], removed: {} })
    fs.writeFileSync(path.join(dir, 'big.json'), JSON.stringify([{ title: 'T'.repeat(1800), area: '/', report: 'r'.repeat(100), bugs: ['b'.repeat(500)] }]))
    const row = run(dir, path.join(dir, 'big.json')).rows[0]
    assert.ok(row.text.length <= 2000, String(row.text.length))
    assert.ok(row.text.endsWith(`bug-group ${row.key}`))
  })

  it('refuses a group with no bugs', () => {
    const dir = repo({ version: 1, todo: [], removed: {} })
    fs.writeFileSync(path.join(dir, 'bad.json'), JSON.stringify([{ title: 'x', area: '/', bugs: [] }]))
    const r = spawnSync('node', [SCRIPT, path.join(dir, 'bad.json'), dir], { encoding: 'utf8' })
    assert.notEqual(r.status, 0)
    assert.match(r.stderr, /needs title, area and bugs/)
  })
})
