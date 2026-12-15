import { execFileSync } from 'child_process'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { agreement, clampProfile, deleteProfile, lessons, plan, preset, readLab, recordPick, saveProfile, screenProjects } from '../src/hub/test-lab'
import { runMissing } from '../src/hub/test-run'
import { commandProblem } from '../src/hub/routes'
import type { TestLabRun, TestProfile } from '../src/hub/types'

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'test-lab-'))
const run = (overrides: Partial<TestLabRun> = {}): TestLabRun => ({ id: 'r1', at: 1, tool: 'jev', kind: 'layout', labels: ['A', 'B'], winner: 'A', n: 10, ...overrides })

describe('Test Lab', () => {
  it('counts tracked screens only in repos and refreshes after ten minutes', async t => {
    const d = dir(), projects = [{ path: d, kind: 'repo' as const, name: 'site', isOpen: true }]
    t.after(() => fs.rmSync(d, { recursive: true, force: true }))
    execFileSync('git', ['init', '-q', d])
    fs.writeFileSync(path.join(d, 'View.SWIFT'), '')
    assert.deepEqual(await screenProjects(projects, 1), [])
    execFileSync('git', ['-C', d, 'add', 'View.SWIFT'])
    assert.deepEqual(await screenProjects(projects, 2), [])
    const screens = await screenProjects(projects, 600002)
    assert.deepEqual(screens, ['site'])
    assert.deepEqual(await screenProjects([{ ...projects[0], kind: 'project' }]), [])
    const lab = readLab(d, 600002, screens)
    assert.deepEqual(lab.screens, ['site'])
    assert.equal(lab.missing?.crowd, runMissing('crowd'))
    assert.equal(lab.missing?.mirofish, runMissing('mirofish'))
    assert.deepEqual(saveProfile(preset('site', 'web'), d).screens, ['site'])
  })

  it('seeds app presets with device mix and tool defaults', () => {
    assert.deepEqual(preset('site', 'web').crowd.device, { phone: 55, desktop: 35, tablet: 10 })
    assert.equal(preset('docs', 'copy').mirofish.on, false)
    assert.equal(preset('game', 'game').mirofish.agents, 30)
  })

  it('plans the requested tools by kind and order setting', () => {
    const p = preset('site', 'web')
    const layout = plan(p, 'layout', [])
    assert.deepEqual(layout.steps.map(s => s.tool), ['jev', 'panel', 'mirofish'])
    assert.match(layout.steps[0].detail, /both.*2 runs.*--device phone=55,desktop=35,tablet=10/)
    assert.deepEqual([layout.cost, layout.minutes], [0.1, 21])
    assert.equal(plan(p, 'copy', []).steps.some(s => s.tool === 'mirofish'), false)
    assert.deepEqual(plan(p, 'flow', []).steps.map(s => s.tool), ['panel', 'mirofish', 'jev'])
    assert.equal(plan(p, 'flow', []).steps[2].detail, 'one = 1 run; --device phone=55,desktop=35,tablet=10')
    assert.match(plan(p, 'skill', []).steps[0].detail, /hidden-test bench/)
    assert.match(plan({ ...p, crowd: { ...p.crowd, orders: 'rotate' } }, 'visual', []).steps[0].detail, /rotate/)
    assert.deepEqual(plan({ ...p, crowd: { ...p.crowd, on: false } }, 'visual', []).steps.map(s => s.tool), ['mirofish'])
    assert.deepEqual(plan({ ...p, mirofish: { ...p.mirofish, on: false } }, 'visual', []).steps.map(s => s.tool), ['jev', 'panel'])
  })

  it('uses agreement to mark weak recommendations advisory and strong ones in why', () => {
    const p = preset('site', 'web')
    const weak = plan(p, 'visual', [{ tool: 'jev', kind: 'visual', agreed: 1, total: 4 }]).steps.find(s => s.tool === 'jev')!
    assert.equal(weak.advisory, true)
    assert.match(weak.why, /matched your pick 1 of 4 times on visual/)
    const strong = plan(p, 'visual', [{ tool: 'jev', kind: 'visual', agreed: 4, total: 5 }]).steps[0]
    assert.match(strong.why, /matched your pick 4 of 5/)
  })

  it('counts only picked winners and writes short lessons', () => {
    const runs = [run(), run({ id: 'r2', picked: 'A' }), run({ id: 'r3', tool: 'panel', picked: 'B', winner: 'B', kind: 'copy' })]
    const a = agreement(runs)
    assert.deepEqual(a, [{ tool: 'jev', kind: 'layout', agreed: 1, total: 1 }, { tool: 'panel', kind: 'copy', agreed: 1, total: 1 }])
    assert.match(lessons([{ tool: 'jev', kind: 'visual', agreed: 1, total: 4 }], runs)[0].text, /Jev matched your pick 1 of 4 times on visual changes/)
  })

  it('clamps values, normalizes devices and rejects invalid project or enums', () => {
    const p = preset('site', 'web')
    const clamped = clampProfile({ ...p, crowd: { ...p.crowd, personas: 999999, device: { phone: 3, desktop: 1, tablet: 0 } }, audience: 'x'.repeat(5000) })
    assert.equal(clamped.crowd.personas, 50000)
    assert.deepEqual(clamped.crowd.device, { phone: 75, desktop: 25, tablet: 0 })
    assert.equal(clamped.audience.length, 4000)
    assert.throws(() => clampProfile({ ...p, project: '../bad' }))
    assert.throws(() => clampProfile({ ...p, app: 'unknown' } as unknown as TestProfile))
  })

  it('joins the latest pick, skips bad lines, defaults and writes atomically', () => {
    const d = dir()
    fs.writeFileSync(path.join(d, 'runs.jsonl'), [
      '{bad', JSON.stringify({ id: 'r1', at: 3, tool: 'jev', project: 'site', kind: 'visual', labels: ['A', 'B'], winner: 'B', n: 20 }),
      JSON.stringify({ id: 'r1', picked: 'A', at: 4 }), JSON.stringify({ id: 'r1', picked: 'B', at: 5 }),
    ].join('\n'))
    const lab = readLab(d, 10)
    assert.equal(lab.profiles[0].project, '*')
    assert.equal(lab.runs[0].picked, 'B')
    assert.equal(lab.agreement[0].agreed, 1)
    assert.equal(fs.existsSync(path.join(d, 'profiles.json')), true)
    assert.deepEqual(fs.readdirSync(d).sort(), ['profiles.json', 'runs.jsonl'])
  })

  it('saves a profile and records a pick row', () => {
    const d = dir(), p = preset('site', 'web')
    saveProfile(p, d, 10)
    recordPick('run-1', 'B', d, 11)
    assert.match(fs.readFileSync(path.join(d, 'runs.jsonl'), 'utf8'), /"picked":"B"/)
    assert.ok(readLab(d, 12).profiles.some(x => x.project === 'site'))
    assert.throws(() => deleteProfile('*', d, 13), /cannot be deleted/)
  })

  it('checks profile commands at the hub route boundary', () => {
    assert.equal(commandProblem({ type: 'hub-test-profile', profile: preset('site', 'web') }), undefined)
    assert.ok(commandProblem({ type: 'hub-test-profile', profile: { project: 'site' } }))
    assert.ok(commandProblem({ type: 'hub-test-profile-delete', project: '../site' }))
    assert.equal(commandProblem({ type: 'hub-test-pick', run: 'run-1', picked: 'Option A' }), undefined)
  })

  it('drops unknown keys from a saved profile', () => {
    const d = dir(), p = preset('site', 'web')
    saveProfile({ ...p, extra: 'junk', crowd: { ...p.crowd, extra: 'junk' } } as TestProfile, d, 5)
    assert.doesNotMatch(fs.readFileSync(path.join(d, 'profiles.json'), 'utf8'), /junk/)
  })

  it('skips corrupt lessons in profiles.json', () => {
    const d = dir()
    fs.writeFileSync(path.join(d, 'profiles.json'), '{"profiles":[],"lessons":[null,3,{"text":1}]}')
    assert.deepEqual(readLab(d, 5).lessons, [])
  })

  it('reuses the last read while neither file changes', () => {
    const d = dir(), first = readLab(d, 5)
    assert.equal(readLab(d, 6), first)
    fs.writeFileSync(path.join(d, 'runs.jsonl'), `${JSON.stringify(run())}\n`)
    assert.notEqual(readLab(d, 7), first)
  })
})
