/**
 * Set up: the steps that give a new machine the plugins, mods, MCP servers and skills (kit/setup.json).
 * Each step is left out when that piece is already there. No vscode here.
 */
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { isDeepStrictEqual } from 'util'
import type { ApiKey, Missing } from './types'
import { pullable } from './local-models'
import { OLLAMA_URL } from './nemotron'
import { readJsonOr } from '../fs-utils'
import { cliCall } from './windows'
import { CODEX_PROFILE, codexTables } from './projects'
import { GATED } from './tools'

const CLAUDE_ONLY = 'openai-codex'

export const APPS: Record<string, { bin: string; brew?: string; winget?: string; npm?: string }> = {
  gh: { bin: 'gh', brew: 'gh', winget: 'GitHub.cli' },
  ollama: { bin: 'ollama', brew: 'ollama', winget: 'Ollama.Ollama' },
  codex: { bin: 'codex', npm: '@openai/codex' },
  ffmpeg: { bin: 'ffmpeg', brew: 'ffmpeg', winget: 'Gyan.FFmpeg' },
  whisper: { bin: 'whisper-cli', brew: 'whisper.cpp' },
  uv: { bin: 'uv', brew: 'uv', winget: 'astral-sh.uv' },
}

export function appInstall(id: string, platform: NodeJS.Platform) {
  if (!Object.hasOwn(APPS, id) || (platform !== 'darwin' && platform !== 'win32')) return
  const app = APPS[id]
  if (app.npm) return ['npm', 'install', '-g', app.npm]
  if (platform === 'darwin' && app.brew) return ['brew', 'install', app.brew]
  if (platform === 'win32' && app.winget) return ['winget', 'install', '--id', app.winget, '--exact', '--source', 'winget', '--no-upgrade']
}

/** Not in the temp folder: the runner runs what a plan says, and on Linux anyone can write there. */
export function setupPlan(name: string) { return path.join(os.homedir(), '.claude', 'switchboard', 'setup', `${name}.json`) }
/** Bring over's own plan, so a plain Set up run does not end it. */
export const BRING_PLAN = setupPlan('bring')
/** Whether the Bring over started at since is still at it: the runner leaves its pid beside the plan. The terminal gets a minute to start it. */
export function setupRuns(since: number, plan = BRING_PLAN, now = Date.now()): boolean {
  let pid: string | undefined
  try { if (fs.statSync(plan + '.pid').mtimeMs >= since) pid = fs.readFileSync(plan + '.pid', 'utf8') } catch { /* not started */ }
  if (!pid) return now - since < 60_000
  try { return now - since < 12 * 3600_000 && process.kill(Number(pid), 0) } catch { return false }
}

export type SetupKit = {
  apps?: string[]
  models?: Missing['models']
  marketplaces: Record<string, string>
  plugins: string[]
  mods: string[]
  /** keyHeader: the server needs the 21st key, sent in this header. command + keyEnv: a stdio server that reads that saved Sign-ins key at launch. */
  mcps: { name: string; url?: string; keyHeader?: string; command?: string[]; keyEnv?: ApiKey['name'] }[]
  /** Fetched from GitHub into ~/.claude/skills; names are SKILL.md names, not folder names. */
  skills?: SkillRepo[]
  /** Switchboard's own skills, bundled in kit/skills (esbuild.js) and copied to ~/.claude/skills by the runner. */
  own?: string[]
  /** Python tools: uv installs them, then their skill and stdio MCP go to Claude and Codex. */
  tools?: Tool[]
  /** Global npm CLIs, bin named like the package; then: run once after a fresh install; os: only there. */
  npm?: { pkg: string; then?: string[]; os?: NodeJS.Platform[] }[]
}
/** path: the folder holding the skill folders (default skills); file: the one to use as SKILL.md. */
export type SkillRepo = { repo: string; names: string[]; path?: string; file?: string }
export type Tool = { uv: string; skill?: { repo: string; path: string; name: string; file?: string }; mcp?: { name: string; command: string } }
/** What Codex has, from its config.toml. */
/** askOld: the switchboard entry was added without --codex, so Codex lacks chats_wait, chats_check, hub_ask and hub_recall. */
export type CodexState = { plugins: string[]; marketplaces: string[]; mcps: string[]; oldKeyed?: string[]; editedKeyed?: string[]; askOld?: true }
type PluginList = Pick<SetupKit, 'plugins' | 'marketplaces'>
/** What the machine has: plugin ids, marketplace names, user-scope MCP server names; plain: those holding a literal header, left out of mcps. */
export type SetupState = { plugins: string[]; marketplaces: string[]; mcps: string[]; oldKeyed?: string[]; editedKeyed?: string[]; plain: string[]; codex: CodexState; claudeTools?: PluginList }

/** Prefer the kit's source and keep any marketplace Codex already uses for the same plugin. */
export function codexMissing({ codex, claudeTools }: SetupState, kit?: PluginList): PluginList {
  const seen = new Set(codex.plugins.map(id => id.split('@')[0]))
  const repos = { ...claudeTools?.marketplaces, ...kit?.marketplaces }
  const marketplaces: Record<string, string> = {}, plugins: string[] = []
  for (const id of [...(kit?.plugins ?? []), ...(claudeTools?.plugins ?? [])]) {
    if (!/^[a-z0-9][\w.-]*@[a-z0-9][\w.-]*$/i.test(id)) continue
    const [name, market] = id.split('@')
    if (seen.has(name) || market === CLAUDE_ONLY || market === 'kenneth-mods') continue
    if (!codex.marketplaces.includes(market)) {
      const repo = repos[market]
      if (typeof repo !== 'string' || !/^[a-z0-9][a-z0-9-]*\/[a-z0-9_][\w.-]*$/i.test(repo)) continue
      marketplaces[market] = repo
    }
    plugins.push(id)
    seen.add(name)
  }
  return { plugins, marketplaces }
}

/** The terminal's env carries the key; kit/setup-run.mjs moves it to the OS secret store, never into a command or config. */
export const KEY_ENV = 'API_KEY_21ST'
const MODS = '~/.claude/switchboard/mods'
const HELPER = '~/.claude/switchboard/setup-run.mjs'
const ASK = '~/.claude/switchboard/ask/ask-server.mjs'

/** One step for kit/setup-run.mjs: say a line, or copy then run, only when ifExists is there; key: store the key and add that server; skills: clone the repo and copy those in;
 * own: copy those bundled skills from the folder, where missing or an older copy of ours. needs: skipped with a note when one of these commands is missing.
 * ifRuns: only when this command works, without a word otherwise. unless: skipped when this command answers --version. then: run after run succeeds.
 * wait: seconds after which a still running command counts as done. ~/ is the home folder. */
export type SetupStep = { label?: string; say?: string; needs?: string[]; ifRuns?: string[]; unless?: string; then?: string[]; wait?: number; ifExists?: string; copy?: { from: string; to: string }; run?: string[]; quiet?: true; key?: { name: string; url: string; header: string }; skills?: SkillRepo; own?: { from: string; names: string[] }; program?: true; ollama?: string; bytes?: number }

const KEY_LABEL: Record<ApiKey['name'], string> = { GEMINI_API_KEY: 'Gemini', OPENROUTER_API_KEY: 'OpenRouter (Jev, MiroFish)', PERPLEXITY_API_KEY: 'Perplexity', FIRECRAWL_API_KEY: 'Firecrawl', ZEP_API_KEY: 'Zep (MiroFish)', NVIDIA_API_KEY: 'NVIDIA' }
const KEY_URL: Partial<Record<ApiKey['name'], string>> = { OPENROUTER_API_KEY: 'https://openrouter.ai/keys', FIRECRAWL_API_KEY: 'https://www.firecrawl.dev/app/api-keys', ZEP_API_KEY: 'https://app.getzep.com', NVIDIA_API_KEY: 'https://build.nvidia.com/settings/api-keys' }
const paste = (n: ApiKey['name']) => `${KEY_URL[n] ? `Get one at ${KEY_URL[n]} and paste` : 'Paste'} it in Switchboard: Settings, Accounts, API keys.`
const keyLine = (k: ApiKey) => `${KEY_LABEL[k.name]} key: ${!k.saved ? `missing. ${paste(k.name)}` : `saved (ends ${k.last4})${k.checked ? (k.checked.ok ? ', works' : `, failed its test (${k.checked.reason ?? 'no reason'})`) : ''}.`}`

function appSteps(apps: string[], platform: NodeJS.Platform): SetupStep[] {
  const out: SetupStep[] = []
  for (const id of apps) {
    const run = appInstall(id, platform)
    if (run) out.push({ label: id, program: true, needs: [run[0]], unless: APPS[id].bin, run })
  }
  return out
}

export function modelSteps(ollama: boolean, missing: NonNullable<Missing['models']>, platform = process.platform): SetupStep[] {
  const models = missing.filter(m => pullable(m.name, m.bytes))
  if (!models.length) return []
  const out = appSteps(ollama ? [] : ['ollama'], platform)
  out.push({ label: 'Start Ollama', ollama: OLLAMA_URL, ...(platform === 'darwin' ? { run: ['brew', 'services', 'start', 'ollama'] } : {}) })
  for (const { name, bytes } of models.sort((a, b) => a.bytes - b.bytes)) out.push({ label: name, bytes, run: ['ollama', 'pull', name] })
  return out
}

/** key21st: whether the env holds the key. modsDir: the bundled marketplace, copied out since the extension folder moves on update. skillsDir: kit/skills.
 * keys: Sign-ins' API keys, one line each. */
export function setupSteps(kit: SetupKit, o: SetupState & { key21st: boolean; modsDir: string; skillsDir: string; platform?: NodeJS.Platform; keys?: ApiKey[] }): SetupStep[] {
  const out: SetupStep[] = []
  const platform = o.platform ?? process.platform
  out.push(...appSteps(kit.apps ?? [], platform))
  const helper = { from: path.join(path.dirname(o.skillsDir), 'setup-run.mjs'), to: HELPER }
  if (kit.mcps.some(m => m.keyEnv && (o.mcps.includes(m.name) || o.codex.mcps.includes(m.name)))) out.push({ label: 'Key helper', ifExists: HELPER, copy: helper })
  const keyed = (m: SetupKit['mcps'][number], client: 'claude' | 'codex') => {
    if (!m.command || !m.keyEnv) return false
    const cx = client === 'codex', state = cx ? o.codex : o
    const old = state.oldKeyed?.includes(m.name)
    if (!o.keys?.some(k => k.name === m.keyEnv && k.saved)) {
      if (!cx) out.push({ say: `${m.name}: no key saved, skipped. Paste it in Switchboard: Settings, Accounts, API keys, then run Set up again.` })
      return true
    }
    const label = cx ? `${m.name} (Codex)` : m.name
    if (state.editedKeyed?.includes(m.name)) out.push({ say: `${label}: its entry was changed, so Set up left it alone. It still starts from the project folder, where a cloned repo could read its key. Run "${client} mcp remove ${m.name}", then Set up again.` })
    if (!old && (state.mcps.includes(m.name) || (!cx && o.plain.includes(m.name)))) return true
    const needs = cx ? { needs: ['codex'] } : {}
    const target = cx ? [m.name] : ['--scope', 'user', m.name]
    if (old) out.push({ label: `${label} (old entry)`, ...needs, run: [client, 'mcp', 'remove', ...target] })
    out.push({ label, ...needs, copy: helper, run: [client, 'mcp', 'add', ...target, '--', 'node', HELPER, '--keyed', m.keyEnv, ...m.command] })
    return true
  }
  const claude = (label: string, ...args: string[]) => out.push({ label, run: ['claude', ...args] })
  for (const [name, repo] of Object.entries(kit.marketplaces)) if (!o.marketplaces.includes(name)) claude(name, 'plugin', 'marketplace', 'add', repo)
  const copy = { from: o.modsDir, to: MODS }
  if (!o.marketplaces.includes('kenneth-mods')) out.push({ label: 'Mods', copy, run: ['claude', 'plugin', 'marketplace', 'add', MODS] })
  // Our own copy gets this version's mods; a kenneth-mods pointing elsewhere (a claude-mods clone) is left alone.
  else out.push({ label: 'Refresh mods', ifExists: MODS, copy, run: ['claude', 'plugin', 'marketplace', 'update', 'kenneth-mods'] })
  for (const id of [...kit.plugins, ...kit.mods.map(m => `${m}@kenneth-mods`)]) if (!o.plugins.includes(id)) claude(id, 'plugin', 'install', id)
  for (const m of kit.mcps) {
    if (keyed(m, 'claude')) continue
    // A new key always goes to the store; a plain-text one is moved there without asking, except on linux, which has no store.
    if (m.keyHeader && (o.key21st || (o.plain.includes(m.name) && platform !== 'linux'))) { out.push({ label: m.name, key: { name: m.name, url: m.url!, header: m.keyHeader } }); continue }
    if (o.mcps.includes(m.name)) continue
    if (!m.keyHeader) out.push({ label: m.name, run: ['claude', 'mcp', 'add', '--scope', 'user', '--transport', 'http', m.name, m.url!] })
    else out.push({ say: `${m.name}: no key given, skipped. Get one at https://21st.dev/mcp and run Set up again.` })
  }
  // Always handed over: whether a present copy is an older one nobody edited takes a look inside it, which the runner does.
  for (const k of kit.skills ?? []) out.push({ label: k.repo, skills: k })
  if (kit.own?.length) out.push({ label: 'Switchboard skills', own: { from: o.skillsDir, names: kit.own } })
  if (!o.mcps.includes('switchboard')) out.push({ label: 'Ask tool', ifExists: ASK, run: ['claude', 'mcp', 'add', '--scope', 'user', 'switchboard', '--', 'node', ASK] })
  // Codex gets the same kit; the mods are Claude hooks, so they stay out.
  const cx = o.codex
  const codex = (label: string, ...args: string[]) => out.push({ label: `${label} (Codex)`, needs: ['codex'], run: ['codex', ...args] })
  const missing = codexMissing(o, kit)
  for (const [name, repo] of Object.entries(missing.marketplaces)) codex(name, 'plugin', 'marketplace', 'add', repo)
  for (const id of missing.plugins) codex(id, 'plugin', 'add', id)
  for (const m of kit.mcps) {
    if (keyed(m, 'codex') || cx.mcps.includes(m.name)) continue
    // The entry is written before codex starts a browser login, which would hang Set up.
    if (!m.keyHeader) out.push({ label: `${m.name} (Codex)`, needs: ['codex'], wait: 20, run: ['codex', 'mcp', 'add', m.name, '--url', m.url!] })
    else if (o.key21st) out.push({ say: `${m.name} for Codex: not added, its key goes in an x-api-key header that codex mcp add cannot set.` })
  }
  // The context7 plugin is an http server Codex wants an OAuth login for (AuthRequired); the stdio one needs none.
  if (!cx.mcps.includes('context7') && kit.plugins.some(id => id.startsWith('context7@'))) out.push({ label: 'context7 (Codex)', needs: ['codex', 'npx'], run: ['codex', 'mcp', 'add', 'context7', '--', 'npx', '-y', '@upstash/context7-mcp'] })
  // --codex is what turns on the chat-wait and hub tools, which Codex has no mods for.
  if (cx.askOld) out.push({ label: 'Ask tool (Codex, old entry)', needs: ['codex'], ifExists: ASK, run: ['codex', 'mcp', 'remove', 'switchboard'] })
  if (!cx.mcps.includes('switchboard') || cx.askOld) out.push({ label: 'Ask tool (Codex)', needs: ['codex'], ifExists: ASK, run: ['codex', 'mcp', 'add', 'switchboard', '--', 'node', ASK, '--codex'] })
  for (const t of kit.tools ?? []) {
    out.push({ label: t.uv, needs: ['uv'], quiet: true, run: ['uv', 'tool', 'install', t.uv] })
    const k = t.skill
    if (k) out.push({ label: k.repo, needs: ['uv'], skills: { repo: k.repo, names: [k.name], path: k.path, ...(k.file ? { file: k.file } : {}) } })
    if (!t.mcp) continue
    // ponytail: uv's default bin folder, no .exe; Windows needs the real path.
    const bin = platform === 'win32'
      ? path.join(os.homedir(), '.local', 'bin', `${t.mcp.command}.exe`)
      : `~/.local/bin/${t.mcp.command}`
    if (!o.mcps.includes(t.mcp.name)) out.push({ label: t.mcp.name, needs: ['uv'], run: ['claude', 'mcp', 'add', '--scope', 'user', t.mcp.name, '--', bin] })
    if (!cx.mcps.includes(t.mcp.name)) out.push({ label: `${t.mcp.name} (Codex)`, needs: ['uv', 'codex'], run: ['codex', 'mcp', 'add', t.mcp.name, '--', bin] })
  }
  for (const n of kit.npm ?? []) {
    if (n.os && !n.os.includes(platform)) continue
    out.push({ label: n.pkg, needs: ['npm'], unless: n.pkg, run: ['npm', 'install', '-g', n.pkg], ...(n.then ? { then: n.then } : {}) })
  }
  // For Claude, Codex and ~/.agents at once. noca has no --version, and no Windows build.
  if (platform !== 'win32') out.push({ label: 'NOCA skill', ifRuns: ['noca', 'agent-skill', '--help'], run: ['noca', 'agent-skill', 'install'] })
  // Last, since they are gigabytes.
  out.push(...modelSteps(true, kit.models ?? [], platform))
  const oauth = kit.mcps.filter(m => m.url && !m.keyHeader).map(m => m.name)
  out.push({ say: '' }, ...(o.keys ?? []).map(k => ({ say: keyLine(k) })), { say: `Set up done. Sign in to ${oauth.join(', ')} with /mcp in a chat, then run /reload-plugins in chats that were already open.` },
    { say: `In Codex, sign in with ${oauth.map(n => `codex mcp login ${n}`).join(', ')}.` })
  return out
}

// oldKeyed: only the two sh commands Set up used to write, including their exact arguments. editedKeyed: one of them with something changed.
function oldKeyedEntries(entry: (name: string) => string, matches: (name: string, line: string) => boolean) {
  const oldKeyed: string[] = [], editedKeyed: string[] = []
  for (const [name, key, pkg] of [['perplexity', 'PERPLEXITY_API_KEY', '@perplexity-ai/mcp-server'], ['firecrawl', 'FIRECRAWL_API_KEY', 'firecrawl-mcp']]) {
    const mac = `${key}=$(security find-generic-password -s switchboard -a ${key} -w) exec npx -y ${pkg}`
    const linux = `${key}=$(cat "$HOME/.claude/switchboard/keys/${key}") exec npx -y ${pkg}`
    if (matches(name, mac) || matches(name, linux)) oldKeyed.push(name)
    else if (entry(name).includes(`exec npx -y ${pkg}`)) editedKeyed.push(name)
  }
  return { ...(oldKeyed.length ? { oldKeyed } : {}), ...(editedKeyed.length ? { editedKeyed } : {}) }
}

/** A server whose headers hold a literal value, as Set up before 0.18 wrote the 21st key; it counts as missing so a rerun replaces it. */
const plain = (m: unknown) => Object.values((m as { headers?: object })?.headers ?? {}).some(v => typeof v === 'string' && !v.includes('${'))


export function codexState(file: string): CodexState {
  let toml = ''
  try { toml = fs.readFileSync(file, 'utf8') } catch { /* no Codex */ }
  const ask = toml.match(/^\[mcp_servers\.switchboard\]\s*\n((?:(?!\[).*\n?)*)/m)?.[1]
  // Mask multiline strings as in codexTables: a prompt can contain a whole server entry.
  const tables = toml.replace(/"""(?:\\[\s\S]|[^\\])*?"""(?!")|'''[\s\S]*?'''(?!')|#.*|"(?:\\.|[^"\\\n])*"|'[^'\n]*'/g, m => /^("""|''')/.test(m) ? '""' : m[0] === '#' ? '' : m).split(/(?=^[ \t]*\[)/m)
  const headerOf = (name: string) => new RegExp(String.raw`^\s*\[\s*mcp_servers\s*\.\s*(?:"${name}"|'${name}'|${name})\s*([.\]])`)
  const old = oldKeyedEntries(name => tables.filter(t => headerOf(name).test(t)).join(''), (name, line) => {
    // A subtable such as env means the user changed the entry.
    const header = headerOf(name)
    const entries = tables.filter(t => header.test(t))
    if (entries.length !== 1 || entries[0].match(header)?.[1] !== ']') return false
    const arg = entries[0].replace(header, '').trim().match(/^command\s*=\s*"sh"\s+args\s*=\s*\[\s*"-c"\s*,\s*(.+?)\s*,?\s*\]$/)?.[1]
    return arg === JSON.stringify(line) || arg === `'${line}'`
  })
  return { plugins: codexTables(toml, 'plugins'), marketplaces: codexTables(toml, 'marketplaces'), mcps: codexTables(toml, 'mcp_servers'), ...old, ...(ask && !/^args\s*=.*--codex/m.test(ask) ? { askOld: true as const } : {}) }
}

/** Enable the Switchboard footer and turn off installed GATED plugins. */
export const codexProfileText = (plugins: string[]) => [
  '[features]\ntui_extensions_statusline = true\n',
  '[tui]\nstatus_line_provider = { server = "switchboard", tool = "statusline" }\n',
  ...plugins.filter(id => Object.hasOwn(GATED, id.split('@')[0])).map(id => `[plugins."${id}"]\nenabled = false\n`),
].join('\n')

/** Writes <codex home>/switchboard.config.toml from config.toml's plugins; Switchboard's Codex runs pass -p switchboard. */
export function writeCodexProfile(home: string): void {
  const file = path.join(home, `${CODEX_PROFILE}.config.toml`)
  const text = codexProfileText(codexState(path.join(home, 'config.toml')).plugins)
  let old: string | undefined
  try { old = fs.readFileSync(file, 'utf8') } catch { /* first run */ }
  if (old !== text) fs.writeFileSync(file, text)
}

export function setupState(home: string): SetupState {
  const plugins = path.join(home, '.claude', 'plugins')
  const installed = (readJsonOr(path.join(plugins, 'installed_plugins.json')) as { plugins?: Record<string, { scope?: string; installPath?: string }[]> } | undefined)?.plugins ?? {}
  const known = (readJsonOr(path.join(plugins, 'known_marketplaces.json')) ?? {}) as Record<string, { source?: { source?: string; repo?: string } }>
  const enabled = (readJsonOr(path.join(home, '.claude', 'settings.json')) as { enabledPlugins?: Record<string, boolean> } | undefined)?.enabledPlugins
  const tools = Object.keys(installed).filter(id => {
    const entries = installed[id]
    if (enabled?.[id] !== true || !Array.isArray(entries)) return false
    const dir = (entries.find(e => e?.scope === 'user') ?? entries[0])?.installPath
    return typeof dir === 'string' && path.isAbsolute(dir) && ['skills', 'commands', 'agents', '.mcp.json'].some(f => fs.existsSync(path.join(dir, f)))
  })
  const repos: Record<string, string> = {}
  for (const [name, m] of Object.entries(known)) if (m?.source?.source === 'github' && typeof m.source.repo === 'string') repos[name] = m.source.repo
  const servers = (readJsonOr(path.join(home, '.claude.json')) as { mcpServers?: Record<string, object> } | undefined)?.mcpServers ?? {}
  const plainOnes = Object.keys(servers).filter(n => plain(servers[n]))
  return {
    plugins: Object.keys(installed),
    marketplaces: Object.keys(known),
    ...(tools.length ? { claudeTools: { plugins: tools, marketplaces: repos } } : {}),
    mcps: Object.keys(servers).filter(n => !plainOnes.includes(n)),
    ...oldKeyedEntries(name => JSON.stringify(servers[name] ?? ''), (name, line) => isDeepStrictEqual({ type: 'stdio', env: {}, ...servers[name] }, { type: 'stdio', env: {}, command: 'sh', args: ['-c', line] })),
    plain: plainOnes,
    codex: codexState(path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'config.toml')),
  }
}

/** VS Code's PATH often lacks ~/.local/bin, where the claude CLI lives. */
export function claudeBinary(): string {
  const local = path.join(os.homedir(), '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude')
  return fs.existsSync(local) ? local : 'claude'
}

/** Calls the Windows command shim with quoted args. */
export function claudeCall(args: string[], platform: NodeJS.Platform = process.platform): { cmd: string; args: string[]; shell: boolean; windowsVerbatimArguments?: boolean } {
  if (platform === 'win32') return { ...cliCall('claude', args, platform), shell: false }
  return { cmd: claudeBinary(), args, shell: false }
}
