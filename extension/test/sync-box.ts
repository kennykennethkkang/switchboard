import { execFileSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { buildMapping, runSync, type Mapping } from '../src/hub/sync-core'

export const tmp = (n: string) => fs.mkdtempSync(path.join(os.tmpdir(), `sb-sync-${n}-`))
export const w = (f: string, t: string) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t) }
export const r = (f: string) => { try { return fs.readFileSync(f, 'utf8') } catch { return undefined } }

// One machine: its own home pieces plus the shared bare repo.
export function machine(root: string, name: string, bare: string, projPath: string) {
  const h = path.join(root, name)
  const d = { claude: path.join(h, 'claude', 'projects'), vault: path.join(h, 'vault'), sb: path.join(h, 'sb') }
  const m = { h, d, projects: [{ path: projPath, remote: 'git@github.com:o/p.git' }], mem: (f: string) => path.join(d.claude, '-Users-' + name + '-proj', 'memory', f), v: (f: string) => path.join(d.vault, f), backups: path.join(h, 'backups') }
  const map = (): Mapping => buildMapping({ projects: m.projects, claudeProjects: d.claude, vault: d.vault, sbDir: d.sb })
  const sync = (as = map()) => runSync({ repoDir: path.join(h, 'repo'), remote: bare, map: as, stateFile: path.join(h, 'state.json'), backupDir: path.join(h, 'backups'), host: name })
  return Object.assign(m, { sync, map })
}
export const pair = (n: string) => {
  const x = tmp(n), bare = path.join(x, 'bare.git')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
  return { x, bare, a: machine(x, 'a', bare, '/Users/a/proj'), b: machine(x, 'b', bare, '/Users/b/proj') }
}
export const inRepo = (bare: string) => execFileSync('git', ['--git-dir', bare, 'ls-tree', '-rz', '--name-only', 'main'], { encoding: 'utf8' }).split('\0').filter(Boolean).sort()
export const NO_LOCKS = { skip: process.platform === 'win32' || process.getuid?.() === 0 }

// One computer with prefs only.
export const prefs = (root: string, bare: string, n: string, defaults?: Record<string, unknown>) => {
  const h = path.join(root, n), f = (name: string) => path.join(h, 'sb', name)
  const sync = (apply?: Record<string, (text?: string) => Promise<boolean>>) => runSync({ repoDir: path.join(h, 'repo'), remote: bare, stateFile: path.join(h, 'files.json'), backupDir: path.join(h, 'backups'), host: n, apply,
    map: buildMapping({ projects: [], claudeProjects: path.join(h, 'claude'), vault: path.join(h, 'vault'), sbDir: path.join(h, 'sb'), keyless: t => !t.includes('sk-secret'), defaults }) })
  return { sync, put: (name: string, v: unknown) => w(f(name), typeof v === 'string' ? v : JSON.stringify(v, null, 2) + '\n'), get: (name: string) => JSON.parse(r(f(name))!), h }
}
export const twoPrefs = (n: string, defaults?: Record<string, unknown>) => {
  const root = tmp(n), bare = path.join(root, 'bare.git')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
  return { root, bare, a: prefs(root, bare, 'a', defaults), b: prefs(root, bare, 'b', defaults) }
}
export const ids = (l: { id: string }[]) => l.map(i => i.id).sort()
