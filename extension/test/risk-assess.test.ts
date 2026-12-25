import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const SCRIPT = path.join(__dirname, '../kit/skills/risk-assess/scripts/risk-analyze.cjs')
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd })
const assess = (cwd: string, ...args: string[]) => {
  const r = spawnSync('node', [SCRIPT, ...args], { cwd, encoding: 'utf8' })
  return { code: r.status, out: JSON.parse(r.stdout) }
}

function repo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'risk-'))
  fs.mkdirSync(path.join(dir, 'src'))
  fs.writeFileSync(path.join(dir, 'src/util.ts'), 'export function parse(a: string) { return a }\n')
  for (let i = 1; i <= 5; i++) fs.writeFileSync(path.join(dir, `src/f${i}.ts`), "import { parse } from './util'\n")
  git(dir, 'init', '-q')
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', 'init')
  return dir
}

describe('risk-assess script', () => {
  it('passes a clean tree as Low with exit 0', () => {
    const r = assess(repo())
    assert.equal(r.code, 0)
    assert.equal(r.out.risk_level, 'Low')
    assert.equal(r.out.gate, 'PASS')
  })

  it('flags a deleted module and counts the files that import it', () => {
    const dir = repo()
    fs.rmSync(path.join(dir, 'src/util.ts'))
    const r = assess(dir)
    const signals = r.out.dimensions.breaking_surface.signals.map((s: { type: string }) => s.type)
    assert.ok(signals.includes('module-deleted'), JSON.stringify(signals))
    assert.ok(r.out.dimensions.blast_radius.dependents_total >= 5)
    assert.ok(r.out.overall_score > 0)
  })

  it('reads parse -> parseAll as a rename, not a kept export, and a lone removal as removed', () => {
    const dir = repo()
    fs.writeFileSync(path.join(dir, 'src/util.ts'), 'export function parseAll(a: string, b: number) { return a }\n')
    let signals = assess(dir).out.dimensions.breaking_surface.signals
    assert.deepEqual(signals.map((s: { type: string }) => s.type), ['export-renamed'])
    assert.match(signals[0].detail, /'parse' renamed to 'parseAll'/)
    fs.writeFileSync(path.join(dir, 'src/util.ts'), '\n')
    signals = assess(dir).out.dimensions.breaking_surface.signals
    assert.deepEqual(signals.map((s: { type: string }) => s.type), ['export-removed'])
  })

  it('skips control flow lines but still flags a method whose params changed', () => {
    const dir = repo()
    const body = (n: string, params: string) => `class A {
  run(${params}) {
    for (const x of ${n}) {}
    if (${n}) {}
    while (${n}) {}
    switch (${n}) {}
    try {}
    catch (${n}) {}
  }
}
`
    fs.writeFileSync(path.join(dir, 'src/a.ts'), body('a', 'a'))
    git(dir, 'add', '.')
    git(dir, 'commit', '-qm', 'a')
    fs.writeFileSync(path.join(dir, 'src/a.ts'), body('b', 'a, b'))
    const signals = assess(dir).out.dimensions.breaking_surface.signals
    assert.deepEqual(signals.map((s: { detail: string }) => s.detail), ["'run' params changed: (a) -> (a, b)"])
  })

  it('leaves installed, built and worktree copies out of every count', () => {
    const dir = repo()
    const skipped = ['node_modules', '.claude', '.next', 'dist']
    fs.writeFileSync(path.join(dir, '.gitignore'), skipped.join('\n'))
    git(dir, 'add', '.')
    git(dir, 'commit', '-qm', 'ignore')
    for (const d of skipped.flatMap(s => [s, `web/${s}`])) {
      fs.mkdirSync(path.join(dir, d), { recursive: true })
      fs.writeFileSync(path.join(dir, d, 'copy.ts'), "import { parse } from './util'\nimport('./lazy')\n")
    }
    fs.writeFileSync(path.join(dir, 'src/util.ts'), 'export function parse(a: string) { return a + a }\n')
    const { dimensions, deep_analysis } = assess(dir, '--mode', 'deep').out
    assert.deepEqual(
      [dimensions.blast_radius.dependents_total, dimensions.blast_radius.confidence, deep_analysis.transitive_count],
      [5, 'high', 0])
  })

  it('compares against a base ref and rejects a bad one with exit 2', () => {
    const dir = repo()
    assert.equal(assess(dir, '--base', 'HEAD').out.base, 'HEAD')
    assert.equal(spawnSync('node', [SCRIPT, '--base', 'nope'], { cwd: dir }).status, 2)
  })
})
