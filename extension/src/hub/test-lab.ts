import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { git } from './git'
import { runMissing } from './test-run'
import { replaceFile } from '../fs-utils'
import type { Project, TestLab, TestLabRun, TestPlan, TestProfile, TestTool } from './types'
import { agreement, clampProfile, isObj, isTestProfile, KINDS, lessons, plan, preset, TOOLS } from './test-plan'
export { agreement, clampProfile, isTestProfile, lessons, plan, preset } from './test-plan'

const TESTING = path.join(os.homedir(), '.claude', 'switchboard', 'testing')
type Stored = { profiles: TestProfile[]; plans: { project: string; plans: TestPlan[] }[]; lessons: { at: number; text: string }[]; localOnly?: boolean }
type Row = Record<string, unknown>

const cache = new Map<string, { stamp: string; rows: Row[] }>()
function parsed(file: string): Row[] {
  try {
    const st = fs.statSync(file), stamp = `${st.mtimeMs}:${st.size}`, hit = cache.get(file)
    if (hit?.stamp === stamp) return hit.rows
    const rows = fs.readFileSync(file, 'utf8').split('\n').flatMap(line => { try { const value = JSON.parse(line); return isObj(value) ? [value] : [] } catch { return [] } })
    if (cache.size > 40) cache.clear()
    cache.set(file, { stamp, rows })
    return rows
  } catch { return [] }
}
const writeAtomic = (file: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`)
  replaceFile(tmp, file)
}
const storedOf = (dir: string): Stored => {
  try {
    const value = JSON.parse(fs.readFileSync(path.join(dir, 'profiles.json'), 'utf8')) as Stored
    if (Array.isArray(value.profiles)) return { profiles: value.profiles.filter(isTestProfile).map(clampProfile), plans: Array.isArray(value.plans) ? value.plans : [], lessons: Array.isArray(value.lessons) ? value.lessons.filter(x => isObj(x) && typeof x.text === 'string' && typeof x.at === 'number') : [], ...(typeof value.localOnly === 'boolean' ? { localOnly: value.localOnly } : {}) }
  } catch { /* seed the default */ }
  return { profiles: [preset('*', 'web')], plans: [], lessons: [] }
}
const testRuns = (dir: string): TestLabRun[] => {
  const rows = parsed(path.join(dir, 'runs.jsonl')), picks = new Map<string, string>()
  for (const r of rows) if (typeof r.id === 'string' && typeof r.picked === 'string') picks.set(r.id, r.picked)
  return rows.filter((r): r is Row & TestLabRun => typeof r.id === 'string' && typeof r.at === 'number' && TOOLS.includes(r.tool as TestTool) && Array.isArray(r.labels) && r.labels.every(x => typeof x === 'string') && typeof r.n === 'number' && typeof r.picked !== 'string')
    .map(r => ({ ...r, ...(picks.has(r.id) ? { picked: picks.get(r.id) } : {}) }) as TestLabRun)
    .sort((a, b) => b.at - a.at).slice(0, 20)
}

const screenCache = new Map<string, { at: number; found: boolean }>()
export async function screenProjects(projects: Project[], now = Date.now()): Promise<string[]> {
  const names: string[] = []
  for (const p of projects) {
    if (p.kind !== 'repo') continue
    let hit = screenCache.get(p.path)
    if (!hit || now - hit.at >= 600_000) {
      const files = await git(p.path, ['ls-files', '-z'])
      hit = { at: now, found: files.out.split('\0').some(f => /\.(tsx|jsx|vue|svelte|html|css|scss|swift|kt|dart|storyboard|xib)$/i.test(f)) }
      screenCache.set(p.path, hit)
    }
    if (hit.found) names.push(p.name)
  }
  return names
}

const labs = new Map<string, { stamp: string; lab: TestLab }>()
const stampOf = (dir: string) => ['profiles.json', 'runs.jsonl'].map(f => { try { const s = fs.statSync(path.join(dir, f)); return `${s.mtimeMs}:${s.size}` } catch { return '-' } }).join('|')

function materialize(dir: string, data: Stored, now: number, screens = labs.get(dir)?.lab.screens ?? []): TestLab {
  const runs = testRuns(dir), agree = agreement(runs), freshLessons = lessons(agree, runs, now), previous = new Map(data.lessons.map(x => [x.text, x.at])), next: Stored = {
    profiles: data.profiles,
    plans: data.profiles.map(p => ({ project: p.project, plans: KINDS.map(kind => plan(p, kind, agree)) })),
    lessons: freshLessons.map(x => ({ ...x, at: previous.get(x.text) ?? x.at })),
    localOnly: data.localOnly,
  }
  const file = path.join(dir, 'profiles.json')
  let current = ''
  try { current = fs.readFileSync(file, 'utf8') } catch { /* first save */ }
  const encoded = `${JSON.stringify(next, null, 2)}\n`
  if (current !== encoded) writeAtomic(file, next)
  const lab = { ...next, localOnly: next.localOnly !== false, agreement: agree, runs, screens, missing: { crowd: runMissing('crowd'), mirofish: runMissing('mirofish') } }
  labs.set(dir, { stamp: stampOf(dir), lab })
  return lab
}

// the hub calls this every 2 s tick: unchanged files give back the last result
export function readLab(dir = TESTING, now = Date.now(), screens?: string[]): TestLab {
  const hit = labs.get(dir)
  if (!screens && hit && hit.stamp === stampOf(dir)) return hit.lab
  return materialize(dir, storedOf(dir), now, screens)
}
export function saveProfile(profile: TestProfile, dir = TESTING, now = Date.now()): TestLab {
  const p = clampProfile(profile), data = storedOf(dir), profiles = data.profiles.filter(x => x.project !== p.project)
  profiles.push({ ...p, updatedAt: now })
  return materialize(dir, { ...data, profiles }, now)
}
/** Lab's local models only switch; jev.py, crowd-ab, sb-pilot and paid-guard read the same key, absent meaning on. */
export const localOnly = (dir = TESTING) => storedOf(dir).localOnly !== false
export const saveLocalOnly = (on: boolean, dir = TESTING, now = Date.now()): TestLab => materialize(dir, { ...storedOf(dir), localOnly: on }, now)
export function deleteProfile(project: string, dir = TESTING, now = Date.now()): TestLab {
  if (project === '*') throw new Error('The default profile cannot be deleted')
  return materialize(dir, { ...storedOf(dir), profiles: storedOf(dir).profiles.filter(p => p.project !== project) }, now)
}
export function recordPick(run: string, picked: string, dir = TESTING, now = Date.now()): TestLab {
  if (!/^[\w-]{1,120}$/.test(run) || !picked || picked.length > 500) throw new Error('Invalid run pick')
  fs.mkdirSync(dir, { recursive: true })
  fs.appendFileSync(path.join(dir, 'runs.jsonl'), `${JSON.stringify({ id: run, picked, at: now })}\n`)
  cache.delete(path.join(dir, 'runs.jsonl'))
  return materialize(dir, storedOf(dir), now)
}
