/** What each synced computer has, so another one can say what it lacks and bring it over. No vscode here. */
import { execFile } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { promisify } from 'util'
import { isRecord, readJsonOr } from '../fs-utils'
import { noGit, projectKey } from './sync-core'
import { APPS, appInstall, type SetupKit, type SetupState } from './setup'
import { pullable } from './local-models'
import { runPath } from './run-files'
import type { Missing } from './types'

/** day: when it last synced; a time would make an idle computer commit on every round. repos: folder under ~/Documents/GitHub to owner/repo. marketplaces: name to owner/repo. mcps: name to url. */
export type Device = { id: string; name: string; os: string; day: string; version: string; repos: Record<string, string>; plugins: string[]; marketplaces: Record<string, string>; mcps: Record<string, string>; apps?: string[]; models?: Record<string, number> }

const run = promisify(execFile)
const PLUGIN = /^[a-z0-9][\w.-]*@[a-z0-9][\w.-]*$/i
const NAME = /^[a-z0-9][\w.-]*$/i
const REPO = /^[a-z0-9][a-z0-9-]*\/[a-z0-9_.][\w.-]*$/i
const DAY = /^\d{4}-\d\d-\d\d$/
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const github = (url: unknown, folder: string) => { const k = typeof url === 'string' ? projectKey(url, folder) : ''; return k.startsWith('github.com/') ? k.slice(11) : undefined }
const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)))
/** A plain https address: it ends up in a command, and a query, a user or a long part of the path can be a key. */
const openUrl = (u: unknown) => typeof u === 'string' && /^https:\/\/[a-z\d.-]+(:\d+)?(\/[\w.~+:@-]*)*$/i.test(u) && !/\/[^/]{20,}/.test(u.slice(8))

export function appsOn(search?: string) {
  const dirs = (search ?? runPath()).split(path.delimiter).filter(Boolean)
  const win = process.platform === 'win32'
  if (win && search === undefined && process.env.LOCALAPPDATA) {
    dirs.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'Ollama'), path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'))
    dirs.push(path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'GitHub CLI'))
  }
  const suffixes = win ? ['.exe', '.cmd'] : ['']
  return Object.keys(APPS).filter(id => dirs.some(dir => suffixes.some(ext => {
    const file = path.join(dir, APPS[id].bin + ext)
    try { fs.accessSync(file, fs.constants.X_OK); return fs.statSync(file).isFile() } catch { return false }
  })))
}

/** This computer's own record. root: ~/Documents/GitHub, where the other computer clones to. */
export function thisDevice(o: { id: string; name: string; os: string; day: string; version: string; home: string; root: string; projects: { path: string; remote?: string }[] }): Device {
  const claude = path.join(o.home, '.claude')
  const on = (readJsonOr(path.join(claude, 'settings.json')) as { enabledPlugins?: Record<string, unknown> } | undefined)?.enabledPlugins ?? {}
  const known = (readJsonOr(path.join(claude, 'plugins', 'known_marketplaces.json')) ?? {}) as Record<string, { source?: { repo?: string; url?: string } }>
  const servers = (readJsonOr(path.join(o.home, '.claude.json')) as { mcpServers?: Record<string, { url?: string; headers?: object; headersHelper?: string }> } | undefined)?.mcpServers ?? {}
  const main = (p: string) => { try { return fs.statSync(path.join(p, '.git')).isDirectory() } catch { return false } }
  return {
    id: o.id, name: o.name, os: o.os, day: o.day, version: o.version,
    repos: sorted(Object.fromEntries(o.projects.flatMap(p => {
      const folder = path.basename(p.path), repo = github(p.remote, folder)
      return repo && NAME.test(folder) && same(path.dirname(p.path), o.root) && main(p.path) ? [[folder, repo]] : []
    }))),
    plugins: Object.keys(on).filter(id => on[id] === true && PLUGIN.test(id)).sort(),
    marketplaces: sorted(Object.fromEntries(Object.entries(known).flatMap(([n, m]) => {
      const repo = m?.source?.repo ?? github(m?.source?.url, n)
      return repo && NAME.test(n) && REPO.test(repo) ? [[n, repo]] : []
    }))),
    mcps: sorted(Object.fromEntries(Object.entries(servers).flatMap(([n, s]) => NAME.test(n) && openUrl(s?.url) && !s.headers && !s.headersHelper ? [[n, s.url!]] : []))),
    apps: appsOn(),
  }
}

/** A record from the repo: names and addresses end up in commands, so anything odd in it is dropped. */
export function parseDevice(v: unknown): Device | undefined {
  if (!isRecord(v) || typeof v.id !== 'string' || !NAME.test(v.id) || typeof v.day !== 'string' || !DAY.test(v.day)) return undefined
  const text = (x: unknown, max: number) => (typeof x === 'string' ? x.replace(/[\x00-\x1f]/g, '').slice(0, max) : '')
  const pairs = (x: unknown, ok: (v: string) => boolean) => Object.fromEntries(Object.entries(isRecord(x) ? x : {}).filter((e): e is [string, string] => NAME.test(e[0]) && typeof e[1] === 'string' && ok(e[1])))
  return {
    id: v.id, name: text(v.name, 60) || 'Another computer', os: text(v.os, 20), day: v.day, version: text(v.version, 20),
    repos: pairs(v.repos, r => REPO.test(r)),
    plugins: (Array.isArray(v.plugins) ? v.plugins : []).filter((p): p is string => typeof p === 'string' && PLUGIN.test(p)),
    marketplaces: pairs(v.marketplaces, r => REPO.test(r)),
    mcps: pairs(v.mcps, openUrl),
    apps: [...new Set((Array.isArray(v.apps) ? v.apps : []).filter((id): id is string => typeof id === 'string' && Object.hasOwn(APPS, id)))],
    models: Object.fromEntries(Object.entries(isRecord(v.models) ? v.models : {}).filter((e): e is [string, number] => pullable(e[0], e[1]))),
  }
}

/** Every computer's record, the last seen first. */
export function readDevices(dir: string): Device[] {
  let files: string[]
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.json')) } catch { return [] }
  return files.flatMap(f => parseDevice(readJsonOr(path.join(dir, f))) ?? []).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0))
}

export const missingKeys = (m: Missing) => [...m.repos.map(r => `repo:${r.repo}`), ...m.plugins.map(p => `plugin:${p}`), ...m.mcps.map(s => `mcp:${s.name}`),
  ...(m.apps ?? []).map(id => `app:${id}`), ...(m.models ?? []).map(s => `model:${s.name}`)]

/** Remotes (projectKey) of the checkouts in root and in these folders, read from disk: a repo can sit under another name. */
export function reposOn(root: string, folders: string[]): string[] {
  const inRoot = (() => { try { return fs.readdirSync(root).map(f => path.join(root, f)) } catch { return [] } })()
  return [...new Set([...inRoot, ...folders].flatMap(f => {
    try { const url = /\[remote "origin"\][^[]*?\n[ \t]*url[ \t]*=[ \t]*(\S+)/.exec(fs.readFileSync(path.join(f, '.git', 'config'), 'utf8'))?.[1]; return url ? projectKey(url, f) : [] } catch { return [] }
  }))]
}

/** What the other computers have and this one lacks, but for skip (missingKeys the user said no to). A plugin that is off here is not missing. */
export function missingHere(others: Device[], here: Pick<SetupState, 'plugins' | 'marketplaces' | 'mcps' | 'plain'> & { /** reposOn */ repos: string[]; root: string; apps?: string[]; /** every model here */ models?: string[]; platform?: NodeJS.Platform; memory?: number }, skip: string[] = []): Missing | undefined {
  const no = new Set(skip), mine = new Set(here.repos)
  const apps = here.apps ?? appsOn(), memory = here.memory ?? os.totalmem(), platform = here.platform ?? process.platform
  const ollama = apps.includes('ollama') || (!no.has('app:ollama') && !!appInstall('ollama', platform) && others.some(d => d.apps?.includes('ollama')))
  const m: Missing = { from: [], repos: [], plugins: [], marketplaces: {}, mcps: [] }
  for (const d of others) {
    const before = missingKeys(m).length
    for (const [folder, repo] of Object.entries(d.repos)) {
      if (no.has(`repo:${repo}`) || mine.has(`github.com/${repo}`.toLowerCase()) || m.repos.some(r => same(r.repo, repo) || same(r.folder, folder)) || fs.existsSync(path.join(here.root, folder))) continue
      m.repos.push({ folder, repo })
    }
    for (const id of d.plugins) {
      const market = id.split('@')[1], source = d.marketplaces[market]
      // kenneth-mods comes with Set up.
      if (no.has(`plugin:${id}`) || here.plugins.includes(id) || m.plugins.includes(id) || !(source || market === 'kenneth-mods' || here.marketplaces.includes(market))) continue
      m.plugins.push(id)
      if (source && market !== 'kenneth-mods' && !here.marketplaces.includes(market)) m.marketplaces[market] ??= source
    }
    for (const [name, url] of Object.entries(d.mcps)) {
      if (!no.has(`mcp:${name}`) && ![...here.mcps, ...here.plain, ...m.mcps.map(s => s.name)].includes(name)) m.mcps.push({ name, url })
    }
    for (const id of d.apps ?? []) {
      if (!no.has(`app:${id}`) && !apps.includes(id) && !m.apps?.includes(id) && appInstall(id, platform)) (m.apps ??= []).push(id)
    }
    for (const [name, bytes] of Object.entries(d.models ?? {})) {
      if (ollama && bytes <= memory * 0.75 && !no.has(`model:${name}`) && !here.models?.includes(name) && !m.models?.some(s => s.name === name)) (m.models ??= []).push({ name, bytes })
    }
    if (missingKeys(m).length > before) m.from.push(d.name)
  }
  return missingKeys(m).length ? m : undefined
}

/** Set up's own list plus what is missing, less what was left off here; Set up skips what is there. */
export const withMissing = (kit: SetupKit, m: Missing, skip: string[] = []): SetupKit => ({
  ...kit,
  apps: m.apps?.filter(id => !skip.includes(`app:${id}`)),
  models: m.models?.filter(s => !skip.includes(`model:${s.name}`)),
  marketplaces: { ...m.marketplaces, ...kit.marketplaces },
  plugins: [...new Set([...kit.plugins, ...m.plugins.filter(id => !id.endsWith('@kenneth-mods'))])].filter(id => !skip.includes(`plugin:${id}`)),
  mods: kit.mods.filter(n => !skip.includes(`plugin:${n}@kenneth-mods`)),
  mcps: [...kit.mcps, ...m.mcps.filter(s => !kit.mcps.some(k => k.name === s.name))].filter(s => !skip.includes(`mcp:${s.name}`)),
})

/** Why a clone failed, in git's own words. */
export const cloneWhy = (err: unknown) => (noGit(err) ? 'git is not installed' : /^(?:fatal|error): (.+)$/m.exec(String((err as { stderr?: string })?.stderr ?? ''))?.[1] ?? String((err as Error)?.message ?? err).split('\n')[0])

export type CloneOpts = { root: string; tmp: string; env?: Record<string, string>; step?: (text: string) => void; url?: (repo: string) => string }
/** Clones each into root, one after the other, by way of tmp so a clone cut short leaves no half folder there. Answers the ones that failed; the rest still come. */
export async function cloneRepos(repos: Missing['repos'], o: CloneOpts): Promise<{ folder: string; err: unknown }[]> {
  const url = o.url ?? (r => `https://github.com/${r}.git`), failed: { folder: string; err: unknown }[] = []
  fs.mkdirSync(o.root, { recursive: true })
  for (const [i, { folder, repo }] of repos.entries()) {
    const part = path.join(o.tmp, folder), to = path.join(o.root, folder), rm = { recursive: true, force: true, maxRetries: 5 }
    o.step?.(`Cloning ${folder}, ${i + 1} of ${repos.length}`)
    try {
      if (fs.existsSync(to)) throw new Error('that folder is there already')
      fs.rmSync(part, rm); fs.mkdirSync(o.tmp, { recursive: true })
      // longpaths: Windows stops at 260 characters without it.
      await run('git', ['clone', '-q', '-c', 'core.longpaths=true', url(repo), part], { cwd: o.root, windowsHide: true, timeout: 20 * 60_000, maxBuffer: 8 << 20, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...o.env } })
      // A virus scanner can hold a file of a new clone for a moment.
      for (let n = 0; ; n++) try { fs.renameSync(part, to); break } catch (e) { if (n === 9 || !['EPERM', 'EBUSY', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e; await new Promise(r => setTimeout(r, 500)) }
    } catch (err) { failed.push({ folder, err }) } finally { try { fs.rmSync(part, rm) } catch { /* the next clone of it clears this */ } }
  }
  return failed
}
