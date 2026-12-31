import * as fs from 'fs'
import * as net from 'net'
import * as os from 'os'
import * as path from 'path'
import { execFile } from 'child_process'
import { HOOK_EVENTS, missingHookEvents, readSettingsFile } from '../hook-entries'
import { readWindows } from './dev'
import { webUrl } from './local'
import { rulesState, syncRules } from './rules'
import { claudeBinary, codexMissing, setupState, writeCodexProfile } from './setup'
import { compareVersions } from './updater-pure'
import { cliCall } from './windows'
import type { HealthResult, HubState } from './types'

export type HealthDeps = {
  home: string
  kit: string
  /** setup.json mods, installed as <name>@kenneth-mods. */
  mods: string[]
  ports: () => number[]
  reach: (port: number) => Promise<boolean>
  webUrl: () => Promise<string | null>
  statfs: (dir: string) => Pick<fs.StatsFs, 'bsize' | 'bavail'>
  state?: Pick<HubState, 'sync' | 'ais' | 'testLab' | 'localSetup'>
  onPath: (cmd: string) => boolean
  codexVersions?: () => Promise<{ installed: string; newest: string } | undefined>
  /** The rules and agents sync; write false only reports what would change. */
  sync: (write: boolean) => string[]
  run: (cmd: string, ...args: string[]) => Promise<boolean>
}

const json = (f: string): unknown => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return undefined } }

function defaults(): HealthDeps {
  const home = os.homedir(), kit = rulesState.kit
  const find = (cmd: string) => (process.env.PATH ?? '').split(path.delimiter).flatMap(d => ['', '.exe', '.cmd'].map(x => path.join(d, cmd + x))).find(f => fs.existsSync(f))
  return {
    home, kit, webUrl, statfs: fs.statfsSync,
    mods: (json(path.join(kit, 'setup.json')) as { mods?: string[] } | undefined)?.mods ?? [],
    ports: () => readWindows().map(w => w.port),
    reach: port => new Promise(res => {
      const s = net.connect({ port, host: '127.0.0.1', timeout: 2000 }, () => { s.destroy(); res(true) })
      s.on('error', () => res(false)).on('timeout', () => { s.destroy(); res(false) })
    }),
    onPath: cmd => (cmd === 'claude' && fs.existsSync(claudeBinary())) || !!find(cmd),
    codexVersions: async () => {
      const bin = fs.realpathSync(find('codex')!)
      const file = bin.endsWith('.cmd') ? path.join(path.dirname(bin), 'node_modules', '@openai', 'codex', 'package.json') : path.resolve(path.dirname(bin), '..', 'package.json')
      const pkg = json(file) as { name?: string; version?: string } | undefined
      if (pkg?.name !== '@openai/codex' || !pkg.version) return
      const r = await fetch('https://registry.npmjs.org/@openai%2fcodex/latest', { signal: AbortSignal.timeout(2000) })
      if (r.ok) return { installed: pkg.version, newest: (await r.json() as { version: string }).version }
    },
    sync: write => syncRules({ home, kit, write }).changed,
    run: (cmd, ...args) => { const c = cliCall(cmd === 'claude' ? claudeBinary() : cmd, args); return new Promise(res => execFile(c.cmd, c.args, { windowsVerbatimArguments: c.windowsVerbatimArguments, timeout: 120_000, windowsHide: true }, err => res(!err))) },
  }
}

export const healthDeps = (state: HealthDeps['state']): HealthDeps => ({ ...defaults(), state })

async function installation(d: HealthDeps): Promise<HealthResult[]> {
  const out: HealthResult[] = []
  const add = (id: string, label: string, status: HealthResult['status'], detail?: string, fixable = false) => out.push({ id, label, status, ...(detail ? { detail } : {}), fixable })
  const up = (await Promise.all(d.ports().map(p => d.reach(p)))).some(Boolean)
  add('hook', 'Hook server answers', up ? 'ok' : 'fail', up ? undefined : 'No window answers; reload the window')
  add('hub', 'Hub port reachable', up ? 'ok' : 'fail', up ? undefined : 'No window answers; reload the window')
  let changed: string[] | undefined
  try { changed = d.kit ? d.sync(false) : undefined } catch { /* reported below */ }
  if (changed === undefined) add('kit', 'Kit rules and agents', 'fail', 'Could not read the bundled kit')
  else add('kit', 'Kit rules and agents', changed.length ? 'warn' : 'ok', changed.length ? `Out of date: ${changed.join(', ')}` : undefined, changed.length > 0)
  const installed = (json(path.join(d.home, '.claude', 'plugins', 'installed_plugins.json')) as { plugins?: Record<string, { version?: string }[]> } | undefined)?.plugins ?? {}
  for (const m of d.mods) {
    const want = (json(path.join(d.kit, 'mods', m, '.claude-plugin', 'plugin.json')) as { version?: string } | undefined)?.version
    const have = installed[`${m}@kenneth-mods`]?.[0]?.version
    if (!want) continue
    if (!have) add(`mod:${m}`, `Mod ${m}`, 'warn', `Not installed (kit has ${want})`, true)
    else {
      let old = have !== want
      try { old = compareVersions(want, have) > 0 } catch { /* not a plain x.y.z */ }
      add(`mod:${m}`, `Mod ${m}`, old ? 'warn' : 'ok', old ? `Installed ${have}, kit has ${want}` : undefined, old)
    }
  }
  add('claude', 'claude CLI on PATH', d.onPath('claude') ? 'ok' : 'fail', d.onPath('claude') ? undefined : 'Install Claude Code')
  const codex = d.onPath('codex')
  add('codex', 'codex CLI on PATH', codex ? 'ok' : 'warn', codex ? undefined : 'Only needed for Codex chats')
  if (codex) {
    const { plugins } = codexMissing(setupState(d.home))
    add('codex-plugins', "Codex has Claude's plugins", plugins.length ? 'warn' : 'ok', plugins.length ? `Missing in Codex: ${plugins.join(', ')}` : undefined, plugins.length > 0)
    try {
      const v = await d.codexVersions?.()
      if (v) {
        const behind = compareVersions(v.newest, v.installed) > 0
        add('codex-version', 'Codex version', behind ? 'warn' : 'ok', `Installed ${v.installed}, newest ${v.newest}${behind ? '. Run npm i -g @openai/codex@latest' : ''}`)
      }
    } catch { /* no version row offline */ }
  }
  const cfg = path.join(d.home, '.claude.json')
  if (!fs.existsSync(cfg)) add('mcp', 'MCP config parses', 'warn', 'No ~/.claude.json yet')
  else add('mcp', 'MCP config parses', json(cfg) === undefined ? 'fail' : 'ok', json(cfg) === undefined ? '~/.claude.json is not valid JSON; fix it by hand' : undefined)
  return out
}

export async function checkHealth(d: HealthDeps = defaults()): Promise<HealthResult[]> {
  const [out, app] = await Promise.all([installation(d), d.webUrl().catch(() => null)])
  const add = (id: string, label: string, status: HealthResult['status'], detail?: string) =>
    out.push({ id, label, status, ...(detail ? { detail } : {}), fixable: false })
  const settings = readSettingsFile(path.join(d.home, '.claude', 'settings.json'))
  const hooks = 'Switchboard hooks in Claude Code'
  try {
    if (!settings.ok) add('hooks', hooks, 'fail', 'Check ~/.claude/settings.json for errors')
    else if (missingHookEvents(settings.settings, HOOK_EVENTS).length) add('hooks-missing', hooks, 'fail', 'Missing, so new Claude chats do not report here')
    else add('hooks', hooks, 'ok')
  } catch {
    add('hooks', hooks, 'fail', 'Check the hooks in ~/.claude/settings.json')
  }
  add('app', 'Phone and browser app', app ? 'ok' : 'warn', app ? undefined : 'Not running. Reload the editor window to start it')
  const { sync, ais, testLab, localSetup } = d.state ?? {}
  if (sync?.on) {
    const hours = (Date.now() - (sync.last ?? 0)) / 3600e3
    const issue = sync.note || (sync.busy || hours <= 2 ? undefined : sync.last ? `Last synced ${Math.floor(hours)} h ago` : 'Not synced yet')
    add('sync', 'Sync', issue ? 'warn' : 'ok', issue)
  }
  for (const ai of ais ?? []) {
    if (ai.installed && ai.signedIn === false && ai.id !== 'nemotron') add(`signin:${ai.id}`, ai.name, 'warn', 'Signed out')
  }
  if (localSetup && testLab?.localOnly !== false) {
    const { busy, ollama, missing } = localSetup
    const count = missing.length
    if (busy) add('models', 'Local models', 'ok', 'Downloading')
    else if (!ollama) add('models', 'Local models', 'warn', 'Ollama is missing. Get it in Settings, Local models')
    else if (count === 1) add('models', 'Local models', 'warn', '1 model missing. Get it in Settings, Local models')
    else if (count) add('models', 'Local models', 'warn', `${count} models missing. Get them in Settings, Local models`)
    else add('models', 'Local models', 'ok')
  }
  try {
    const { bavail, bsize } = d.statfs(d.home)
    const gb = bavail * bsize / 1e9
    add('disk', 'Disk space', gb < 2 ? 'fail' : gb < 10 ? 'warn' : 'ok', `${Math.floor(gb * 10) / 10} GB free${gb < 10 ? '. Free up space on this computer' : ''}`)
  } catch { /* no disk reading */ }
  return out
}

/** Reruns the install path for the fixable results among ids (all fixable ones when empty); returns a fresh check. */
export async function fixHealth(ids: string[], d: HealthDeps = defaults()): Promise<HealthResult[]> {
  const todo = (await installation({ ...d, codexVersions: undefined })).filter(r => r.fixable && (!ids.length || ids.includes(r.id)))
  if (todo.some(r => r.id === 'kit')) d.sync(true)
  const mods = todo.filter(r => r.id.startsWith('mod:'))
  if (mods.length) {
    await d.run('claude', 'plugin', 'marketplace', 'update', 'kenneth-mods')
    for (const r of mods) {
      const id = `${r.id.slice(4)}@kenneth-mods`
      await d.run('claude', 'plugin', r.detail?.startsWith('Not installed') ? 'install' : 'update', id)
    }
  }
  if (todo.some(r => r.id === 'codex-plugins')) {
    const missing = codexMissing(setupState(d.home))
    for (const repo of Object.values(missing.marketplaces)) await d.run('codex', 'plugin', 'marketplace', 'add', repo)
    for (const id of missing.plugins) await d.run('codex', 'plugin', 'add', id)
    const home = process.env.CODEX_HOME || path.join(d.home, '.codex')
    if (fs.existsSync(home)) writeCodexProfile(home)
  }
  return checkHealth(d)
}
