/**
 * Each chat's own plugins and skills, all on unless Kenneth turns one off in the panel, saved under
 * ~/.claude/switchboard/chat-profiles/<session id>.json with the settings file made from it
 * (<session id>.settings.json), which the chat starts and resumes with (--settings).
 * enabledPlugins there merges per key, so every plugin is written out; skillOverrides only
 * hides user and project skills, plugin skills go with their plugin. Mods are never touched.
 * Built-in tools start off; MCP servers start on except the ON_DEMAND_EXTRAS list.
 * Design references (assets) left on are named to the chat in its appended system note, to read before UI work.
 * The bundled design library (source 'library', absolute paths) is the opposite: off unless turned on by hand.
 * Every chat gets --settings with bypassPermissions (default with Ask before actions on, auto with Auto chosen), so a project's own mode cannot change it.
 * Bypass also approves project .mcp.json servers and skips the bypass warning; asking keeps both prompts.
 * Lean prompt: synced skills that duplicate a local one go off, the rest name-only; ecc agents outside AGENT_KEEP are denied;
 * Claude Docs starts off. ~/.claude/switchboard/full-prompt restores the full prompt.
 */
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { SHELL, ask, shellQuote, type Shell } from './projects'
import type { ChatProfile, IndefiniteEntry, Installed } from './types'
import type { HubService } from './hub-service'
import { isRecord, readJsonOr, withLock, writeJsonAtomic } from '../fs-utils'
import { BUILTINS, LIBRARY, libraryCopies, libraryInventory, projectInventory } from './local'

export const PROFILES = path.join(os.homedir(), '.claude', 'switchboard', 'chat-profiles')
/** Run indefinitely flags, { session id: IndefiniteEntry }: onAt alone as a number, or an object with the budget; owned here, read by the usage-meter mod. */
export const INDEFINITE = path.join(os.homedir(), '.claude', 'switchboard', 'indefinite.json')
// Off in a new chat; Kenneth can turn one on per chat, and tool_on can. Only real conflicts:
// the second security-guidance runs the same hooks twice.
export const FLAGGED: string[] = ['security-guidance@claude-code-plugins']
// Plugins every chat keeps, by the name before the @.
export const ALWAYS = ['superpowers', 'ponytail', 'code-review', 'context7']
// Smart select keeps the tools the kit rules require: aar and humanizer at close-out,
// memory-fix when aar's health check finds anything, and crowd-ab before any design question.
export const CLOSE_OUT = ['aar', 'humanizer', 'memory-fix', 'crowd-ab']
// Big niche bundles, off in a new chat so the rest of the skill listing keeps its descriptions.
// Smart turns one on from its keywords (smart-tools.ts RULES), tool_on any time. Short name -> what it is for.
export const GATED: Record<string, string> = { 'marketing-skills': 'SEO, copy, ads, pricing, launches', 'aws-core': 'AWS services', bland: 'voice agents and phone calls', founder: 'startup pricing, pitch decks, go-to-market, fundraising', playwright: 'browser automation over MCP, when agent-browser is not enough', auth0: 'adding Auth0 sign-in to an app', 'claude-seo': 'SEO audits, schema, sitemaps, AI search visibility', 'mobile-agent-testers': 'persona testers for a native iOS or Android app on simulators and emulators' }
// Claude Code drops skill descriptions past this share of context (default 0.01).
export const LISTING = { skillListingBudgetFraction: 0.02 }
// Newer models start without the task tools, and Tasks on a chat's card is read from their calls.
const TASK_TOOLS = { CLAUDE_CODE_ENABLE_TODO_TOOLS: '1' }
const MCP = 'mcp:'
const CLAUDE_AI = 'claude.ai '
// As Claude Code spells a server in tool names: mcp__claude_ai_Claude_Docs.
const ruleOf = (name: string) => name.startsWith(MCP) ? `mcp__${name.slice(MCP.length).replace(/[^\w-]/g, '_')}` : name
/** Appended to a profiled chat's system prompt, so it never asks for a tool. */
export const TOOLS_NOTE = 'Every installed plugin and skill is yours to use without asking; if one is off, call the switchboard tool_on tool and use it at once from the file it points to.'

const short = (id: string) => id.split('@')[0]
const plugins = (inv: Installed[]) => inv.filter(i => i.kind === 'plugin')
// Archived skills cannot load anyway, so only ~/.claude/skills counts.
const skills = (inv: Installed[]) => inv.filter(i => i.kind === 'skill' && i.enabled)
const isExtra = (i: Installed) => i.kind === 'builtin' || i.kind === 'mcp'
// posthog: on in 310 of 437 chats in a week, called in one chat ever; its instructions alone are about 500 tokens a request.
export const onDemandExtras = (claude = path.join(os.homedir(), '.claude')) => new Set(['mcp:scrapling', 'mcp:posthog', ...(fs.existsSync(path.join(claude, 'switchboard', 'full-prompt')) ? [] : ['mcp:claude.ai Claude Docs'])])
const extraMap = (inv: Installed[], claude?: string) => {
  const xs = inv.filter(isExtra)
  const onDemand = onDemandExtras(claude)
  return xs.length ? { extras: Object.fromEntries(xs.map(x => [x.name, x.kind === 'mcp' && !onDemand.has(x.name)])) } : {}
}
const isLib = (i: Installed) => i.source === 'library'
const allAssets = (inv: Installed[]) => inv.filter(i => i.kind === 'asset' && i.path)
const library = (inv: Installed[]) => allAssets(inv).filter(isLib)
const readJson = (file: string): Record<string, unknown> | undefined => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return undefined }
}
const list = (dir: string) => { try { return fs.readdirSync(dir) } catch { return [] as string[] } }
const mcpOnlyNeedsMissingEnv = (plugin: Installed): boolean => {
  if (!plugin.path) return false
  const root = plugin.path
  const manifest = readJson(path.join(root, '.claude-plugin', 'plugin.json')) ?? {}
  if ((plugin.skills?.length ?? 0) || ['skills', 'commands', 'agents', 'hooks', 'output-styles'].some(d => list(path.join(root, d)).length)) return false
  if (['skills', 'commands', 'agents', 'hooks', 'outputStyles'].some(k => {
    const v = manifest[k]
    return Array.isArray(v) ? v.length > 0 : !!v && (typeof v !== 'object' || Object.keys(v as object).length > 0)
  })) return false
  const declared = manifest.mcpServers
  const files = [path.join(root, '.mcp.json'), ...(Array.isArray(declared) ? declared : typeof declared === 'string' ? [declared] : []).map(f => path.resolve(root, f as string))]
  const servers: unknown[] = []
  for (const d of Array.isArray(declared) ? declared : [declared]) {
    if (d && typeof d === 'object' && !Array.isArray(d)) {
      const map = (d as Record<string, unknown>).mcpServers ?? d
      if (map && typeof map === 'object' && !Array.isArray(map)) servers.push(...Object.values(map as Record<string, unknown>))
    }
  }
  for (const file of files) {
    const config = readJson(file)
    const map = config?.mcpServers ?? config
    if (map && typeof map === 'object' && !Array.isArray(map)) servers.push(...Object.values(map as Record<string, unknown>))
  }
  if (!servers.length) return false
  const missing = (server: unknown): boolean => {
    const refs: string[] = []
    const walk = (value: unknown, relevant = false) => {
      if (typeof value === 'string') {
        if (relevant) {
          for (const match of value.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-[^}]*)?\}/g)) {
            if (!match[0].includes(':-')) refs.push(match[1])
          }
        }
      } else if (Array.isArray(value)) value.forEach(v => walk(v, relevant))
      else if (value && typeof value === 'object') Object.entries(value).forEach(([k, v]) => walk(v, relevant || ['url', 'headers', 'env', 'args'].includes(k)))
    }
    walk(server)
    return refs.some(name => !process.env[name])
  }
  return servers.every(missing)
}
// Only a chat with design references or the library gets an assets map.
const assetMap = (inv: Installed[], on: (a: Installed) => boolean) => {
  const as = allAssets(inv)
  return as.length ? { assets: Object.fromEntries(as.map(a => [a.path!, on(a)])) } : {}
}
const fix = (id: string, on: boolean) => (ALWAYS.includes(short(id)) ? true : FLAGGED.includes(id) ? false : on)
// Held by the sweep until Kenneth approves it: off in every chat, whatever the profile says.
const heldNames = (inv: Installed[]) => new Set(inv.filter(i => i.held).map(i => i.name))

/** A new chat's tools: everything on but FLAGGED, GATED, BUILTINS, the library and what the sweep holds. */
export function defaultProfile(inv: Installed[], claude?: string): ChatProfile {
  const held = heldNames(inv)
  return {
    plugins: Object.fromEntries(plugins(inv).map(p => [p.name, !held.has(p.name) && !mcpOnlyNeedsMissingEnv(p) && fix(p.name, !Object.hasOwn(GATED, short(p.name)))])),
    skills: Object.fromEntries(skills(inv).map(s => [s.name, !held.has(s.name) && !FLAGGED.includes(s.name)])),
    ...assetMap(inv, a => !isLib(a)),
    ...extraMap(inv, claude),
  }
}

/** A profile sent by the panel: only installed names, gaps from the defaults; a flagged plugin turned on by hand stays on, an ALWAYS one cannot be turned off. */
export function cleanProfile(p: ChatProfile, inv: Installed[]): ChatProfile {
  const d = defaultProfile(inv), held = heldNames(inv)
  const pick = (from: Record<string, boolean>, base: Record<string, boolean>) =>
    Object.fromEntries(Object.entries(base).map(([k, v]) => [k, held.has(k) ? false : typeof from[k] === 'boolean' && !ALWAYS.includes(short(k)) ? from[k] : v]))
  return { plugins: pick(p.plugins ?? {}, d.plugins), skills: pick(p.skills ?? {}, d.skills), ...(d.assets ? { assets: pick(p.assets ?? {}, d.assets) } : {}), ...(d.extras ? { extras: pick(p.extras ?? {}, d.extras) } : {}), ...keep(p) }
}

/** The Run indefinitely flag, its budget and the check-back ride every profile rewrite. */
const keep = (p: ChatProfile) => ({ ...(p.indefinite ? { indefinite: p.indefinite } : {}), ...(p.budget ? { budget: p.budget } : {}), ...(p.checkBack ? { checkBack: p.checkBack } : {}) })

/** Library looks a saved profile lacks (saved before the library shipped), added off so the panel can list them. */
export function withLibrary(p: ChatProfile, lib: Installed[]): ChatProfile {
  const add = library(lib).filter(a => !(a.path! in (p.assets ?? {})))
  return add.length ? { ...p, assets: { ...Object.fromEntries(add.map(a => [a.path!, false])), ...p.assets } } : p
}

/** A Switchboard chat's starting profile: the panel's, else the defaults; none with nothing installed. */
export function startProfile(inv: Installed[], sent: ChatProfile | undefined): ChatProfile | undefined {
  if (!inv.length) return undefined
  return sent ? cleanProfile(sent, inv) : defaultProfile(inv)
}

/** The gear's "Your name": one line, no quotes or shell characters, at most 40 chars; empty is off. */
export const cleanName = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').replace(/[\p{Cc}'"`$;\u2018-\u201F]/gu, '').replace(/ +/g, ' ').trim().slice(0, 40).trim() : '')

/** Appended to every chat Switchboard starts or resumes once a name is set. */
export function nameNote(name: string): string | undefined {
  const n = cleanName(name)
  return n ? `Address the user as ${n}. Speak to ${n} like a composed, quietly witty personal AI aide: brief, warm, capable. Write replies in ASD-STE100 Simplified Technical English: short sentences, one fact per sentence, common words except exact technical names, active voice. Use the name when talking to ${n} directly, not in every line. This is for chat replies only, never files, code or commits, and it never overrides the rules or formats the user set.` : undefined
}

// Off plugins and skills named in the note, at most this many; built-in tools and servers are all named.
const NOTE_MAX = 15

/** TOOLS_NOTE plus what is off (GATED bundles with their use, built-in tools and MCP servers, then any other plugin or skill, with info's line for it) and the design references left on, for --append-system-prompt. */
export function toolsNote(p: ChatProfile, held?: Set<string>, info: Record<string, string> = {}): string {
  const refs = Object.entries(p.assets ?? {}).filter(([, on]) => on).map(([k]) => k)
  // Held ones need Approve, not tool_on, so they stay out of the line.
  const offs = [...Object.entries(p.plugins), ...Object.entries(p.skills)].filter(([k, on]) => !on && !held?.has(k) && !FLAGGED.includes(k))
  const label = (k: string) => { const use = GATED[short(k)] ?? (Object.hasOwn(BUILTINS, k) ? BUILTINS[k].about : undefined) ?? info[k]?.replace(/\s+/g, ' ').slice(0, 60); return use ? `${short(k)} (${use})` : short(k) }
  const gated = offs.filter(([k]) => Object.hasOwn(GATED, short(k))).map(([k]) => label(k))
  const rest = offs.filter(([k]) => !Object.hasOwn(GATED, short(k))).map(([k]) => label(k))
  const all = [...gated, ...rest], extras = offExtras(p).map(label)
  const off = [...all.slice(0, gated.length), ...extras, ...all.slice(gated.length, NOTE_MAX)]
  if (all.length > NOTE_MAX) off.push(`and ${all.length - NOTE_MAX} more`)
  return [TOOLS_NOTE,
    off.length ? `Off until needed, turn on with tool_on when the task calls for it: ${off.join(', ')}.` : '',
    refs.length ? `Before any UI, styling or web design work, read these design references first: ${refs.join(', ')}.` : ''].filter(Boolean).join(' ')
}

const usesUiSdk = (file: string) => {
  try {
    const p = JSON.parse(fs.readFileSync(file, 'utf8'))
    return Object.keys({ ...p.dependencies, ...p.devDependencies, ...p.peerDependencies }).some(k => k.startsWith('@ui-sdk/'))
  } catch { return false }
}

// The usual app folders only: any subfolder would flag a folder of sibling repos.
const APP_DIRS = ['', 'web', 'app', 'frontend', 'client', 'site', 'ui']

/** For a project with @ui-sdk/* in package.json, at its root or in an app folder (web/, app/): the ui-sdk skill only says "use whenever installed", and a smoke run skipped it. */
// ponytail: fixed folder list; apps/*/ monorepos need a workspace glob if one shows up.
export function uiSdkNote(folder: string): string | undefined {
  return APP_DIRS.some(d => usesUiSdk(path.join(folder, d, 'package.json')))
    ? 'This project uses ui-sdk (@ui-sdk/* in package.json): invoke the ui-sdk skill before writing or reviewing UI, build controls from its components instead of hand-rolled role= markup, and name ui-sdk in every designer, engineer and qa brief that touches UI.'
    : undefined
}

// Read per write, so the Ask before actions switch reaches the next start or resume.
// Asking also drops the .mcp.json auto-trust: a cloned repo's server runs its own commands.
// LISTING and the task tools ride here so a resume rewrites old settings files with them too.
const mode = () => ask.claude
  ? { ...LISTING, env: TASK_TOOLS, permissions: { defaultMode: 'default' } }
  : ask.auto
  ? { ...LISTING, env: TASK_TOOLS, permissions: { defaultMode: 'auto' } }
  : { ...LISTING, env: TASK_TOOLS, permissions: { defaultMode: 'bypassPermissions' }, skipDangerousModePermissionPrompt: true, enableAllProjectMcpServers: true }

const offExtras = (p: ChatProfile) => Object.entries(p.extras ?? {}).filter(([, on]) => !on).map(([k]) => k)

/**
 * What turns a profile's extras off. Artifact goes by env: enableArtifact false in the user's settings could not be turned back on
 * for one chat. Other built-ins and claude.ai connectors by a deny rule (deniedMcpServers prints an enterprise policy warning for those),
 * other MCP servers by deniedMcpServers, so they never connect.
 */
function extraSettings(p: ChatProfile): { deny: string[]; rest: object } {
  const off = offExtras(p)
  const servers = off.filter(n => n.startsWith(MCP) && !n.startsWith(MCP + CLAUDE_AI))
  const deny = off.filter(n => n !== 'Artifact' && !servers.includes(n)).map(ruleOf)
  const art = p.extras?.Artifact
  return { deny, rest: {
    ...(art === undefined ? {} : { env: { ...TASK_TOOLS, CLAUDE_CODE_DISABLE_ARTIFACT: art ? '0' : '1' } }),
    ...(servers.length ? { deniedMcpServers: servers.map(n => ({ serverName: n.slice(MCP.length) })) } : {}),
  } }
}

// Deny rules beside the current mode.
const modeWith = (deny?: string[]) => { const m = mode(); return deny?.length ? { ...m, permissions: { ...m.permissions, deny } } : m }

const SYNCED_KEEP = new Set(['chrome-browser', 'computer-use', 'google-workspace'])
const AGENT_KEEP = new Set(['security-reviewer', 'architect', 'code-reviewer', 'typescript-reviewer', 'react-reviewer', 'vue-reviewer', 'build-error-resolver', 'react-build-resolver', 'python-reviewer', 'fastapi-reviewer', 'django-reviewer', 'django-build-resolver', 'pytorch-build-resolver', 'seo-specialist'])
const leanSettings = (p: ChatProfile, claude: string) => {
  const full = path.join(claude, 'switchboard', 'full-prompt')
  if (fs.existsSync(full)) return { skills: {}, agents: [] as string[] }
  const precedenceFile = path.join(claude, 'switchboard', 'tool-precedence.json')
  let precedence: Record<string, string> = {}
  try { precedence = JSON.parse(fs.readFileSync(precedenceFile, 'utf8')) ?? {} } catch { /* no precedence */ }
  const skills: Record<string, string> = {}
  const synced = path.join(claude, 'skills', 'synced')
  const walk = (dir: string) => {
    let entries: fs.Dirent[]
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const f = path.join(dir, e.name)
      if (e.isDirectory()) walk(f)
      else if (e.isFile() && e.name === 'SKILL.md') {
        const name = path.basename(path.dirname(f)), key = `anthropic-skills:${name}`
        if (SYNCED_KEEP.has(name) || precedence[key] === 'always' || Object.hasOwn(p.skills, key)) continue
        skills[key] = fs.existsSync(path.join(claude, 'skills', name)) ? 'off' : 'name-only'
      }
    }
  }
  walk(synced)
  const pluginFile = path.join(claude, 'plugins', 'installed_plugins.json')
  let installed: Record<string, Array<{ scope?: string; installPath?: string }>> = {}
  try { installed = JSON.parse(fs.readFileSync(pluginFile, 'utf8')).plugins ?? {} } catch { /* no plugin installs */ }
  const agents: string[] = []
  for (const [id, entries] of Object.entries(installed)) {
    // kenneth-mods plugins are not in the inventory, so no key means on through the user's enabledPlugins
    if (!id.startsWith('ecc-agents@') || p.plugins[id] === false) continue
    const list = Array.isArray(entries) ? entries.filter(Boolean) : []
    const installPath = (list.find(e => e.scope === 'user') ?? list[0])?.installPath
    if (!installPath) continue
    let files: string[] = []
    try { files = fs.readdirSync(path.join(installPath, 'agents')) } catch { continue }
    for (const file of files) {
      if (!file.endsWith('.md')) continue
      const name = file.slice(0, -3), key = `ecc-agents:${name}`
      if (!AGENT_KEEP.has(name) && precedence[key] !== 'always') agents.push(`Agent(${key})`)
    }
  }
  return { skills, agents }
}

export const profileSettings = (p: ChatProfile, claude = path.join(os.homedir(), '.claude')) => {
  const x = extraSettings(p)
  const lean = leanSettings(p, claude)
  const deny = [...new Set([...x.deny, ...lean.agents])]
  return {
    enabledPlugins: { ...p.plugins },
    skillOverrides: { ...Object.fromEntries(Object.entries(p.skills).filter(([, on]) => !on).map(([k]) => [k, 'off'])), ...lean.skills },
    ...modeWith(deny),
    ...x.rest,
  }
}

const settingsHome = (dir: string) => dir === PROFILES ? path.join(os.homedir(), '.claude') : path.resolve(dir, '../..')

const ID = /^[0-9a-f-]{8,64}$/i
const fileOf = (id: string, dir: string, ext = 'json') => {
  if (!ID.test(id)) throw new Error('Not a chat id')
  return path.join(dir, `${id}.${ext}`)
}

// --settings outranks ~/.claude/settings.json, so this turns auto-connect off for one chat and leaves the user's choice alone.
const NO_REMOTE = { remoteControlAtStartup: false }
// A 0 anywhere beats the user's 1. A chat started without Code Mode only resumes without it, and the reverse, so it is fixed at start.
const NO_CODE = { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '0' }
const withMarks = (s: Record<string, unknown>, noRemote: boolean, noCode: boolean) =>
  ({ ...s, ...(noRemote ? NO_REMOTE : {}), ...(noCode ? { env: { ...(s.env as object | undefined), ...NO_CODE } } : {}) })
const inline = (noRemote: boolean, noCode = false) => JSON.stringify({ ...(noRemote ? NO_REMOTE : {}), ...withMarks(mode(), false, noCode) })

/** Told to a chat in Code Mode, which has neither tool. */
export const CHROME_NOTE = 'Claude in Chrome and computer use do not run in Code Mode: file a step that needs them with the switchboard todo_add tool and say it needs the signed-in Chrome or computer use; Switchboard starts that chat with Code Mode off.'

/** A chat that must never connect to Remote Control (a To-do run) has an empty <id>.noremote here; every writer and reader checks it. */
export const isNoRemote = (id: string, dir = PROFILES) => ID.test(id) && fs.existsSync(fileOf(id, dir, 'noremote'))
/** A chat started without Code Mode (it needs Claude in Chrome or computer use) has an empty <id>.nocodemode. */
export const isNoCodeMode = (id: string, dir = PROFILES) => ID.test(id) && fs.existsSync(fileOf(id, dir, 'nocodemode'))
function mark(id: string, dir: string, ext: 'noremote' | 'nocodemode'): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  fs.writeFileSync(fileOf(id, dir, ext), '', { mode: 0o600 })
}

/** Writes the profile and the settings file made from it, Remote Control off for a no-remote chat; returns the settings file's path. */
export function saveProfile(id: string, p: ChatProfile, dir = PROFILES): string {
  const file = fileOf(id, dir, 'settings.json')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  // Whole files only: another window may read them meanwhile.
  writeJsonAtomic(fileOf(id, dir), p)
  writeJsonAtomic(file, withMarks(profileSettings(p, settingsHome(dir)), isNoRemote(id, dir), isNoCodeMode(id, dir)))
  return file
}

/** A new chat's --settings: its profile's file, else the mode inline, with the off switches for a no-remote or no-Code-Mode chat. Each marks the chat for good. */
export function chatSettings(id: string | undefined, p: ChatProfile | undefined, noRemote = false, dir = PROFILES, noCode = false): string {
  if (id && noRemote) mark(id, dir, 'noremote')
  if (id && noCode) mark(id, dir, 'nocodemode')
  if (id && p) return saveProfile(id, p, dir)
  return inline(noRemote || !!(id && isNoRemote(id, dir)), noCode || !!(id && isNoCodeMode(id, dir)))
}

/** A handoff's fresh chat takes the old one's tools, its Remote Control switch and its Code Mode switch. off: start it without --remote-control too. */
export function handoffSettings(from: string, to: string, p: ChatProfile | undefined, dir = PROFILES): { settings?: string; off: boolean } {
  const off = isNoRemote(from, dir)
  // A failed write still keeps off, so a To-do chat never starts on Remote Control.
  try { return { settings: chatSettings(to, p, off, dir, isNoCodeMode(from, dir)), off } } catch { return { off } }
}

/** Saved profiles by session id; ids without one are left out. */
/** The entries of a per-session map whose session is still kept; headless runs would pile up there for the window's life. */
export const onlyKept = <T>(m: Record<string, T> | undefined, keep: Set<string>): Record<string, T> => Object.fromEntries(Object.entries(m ?? {}).filter(([id]) => keep.has(id)))

export function readProfiles(ids: string[], dir = PROFILES): Record<string, ChatProfile> {
  const out: Record<string, ChatProfile> = {}
  for (const id of new Set(ids)) {
    if (!ID.test(id)) continue
    try {
      const p = JSON.parse(fs.readFileSync(fileOf(id, dir), 'utf8')) as ChatProfile
      if (p && typeof p.plugins === 'object' && typeof p.skills === 'object') out[id] = p
    } catch { /* no profile */ }
  }
  return out
}

/** The panel's saved profiles: every row's, whichever AI runs it, so a reloaded or second window sees a Codex chat's loop too. */
export const savedProfiles = (rows: { sessionId: string }[], lib: Installed[], dir = PROFILES): Record<string, ChatProfile> =>
  Object.fromEntries(Object.entries(readProfiles(rows.map(r => r.sessionId), dir)).map(([id, p]) => [id, withLibrary(p, lib)]))

/** ` --settings '<file>'` for a chat that has a profile (rewritten for the current mode), else the mode inline; '' for a bad id; with picked design references or extra (the name note), --append-system-prompt too. */
export function resumeSettingsArg(id: string, dir = PROFILES, extra = '', shell: Shell = SHELL, lib = LIBRARY): string {
  if (!ID.test(id)) return ''
  const file = fileOf(id, dir, 'settings.json')
  const has = fs.existsSync(file)
  const p = has ? savedProfile(id, dir, lib) : undefined
  const note = p ? toolsNote(p) : TOOLS_NOTE
  const append = [note === TOOLS_NOTE ? '' : note, extra].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
  if (p) saveProfile(id, p, dir)
  else if (has) remode(file)
  const settings = has ? file : inline(isNoRemote(id, dir), isNoCodeMode(id, dir))
  return ` --settings ${shellQuote(settings, shell)}${append ? ` --append-system-prompt ${shellQuote(append, shell)}` : ''}`
}

/** A settings file whose profile is unreadable keeps its tools but takes the current mode. */
function remode(file: string): void {
  try {
    const { permissions: was, skipDangerousModePermissionPrompt: _s, enableAllProjectMcpServers: _e, ...rest } = JSON.parse(fs.readFileSync(file, 'utf8'))
    fs.writeFileSync(file, `${JSON.stringify({ ...rest, ...modeWith(was?.deny), env: { ...rest.env, ...TASK_TOOLS } }, null, 2)}\n`, { mode: 0o600 })
  } catch { /* unreadable: left for the CLI to report */ }
}

/** A chat's saved profile for a resume or handoff; one from before chats started all on is rewritten all on first. */
export function savedProfile(id: string, dir = PROFILES, lib = LIBRARY): ChatProfile | undefined {
  const p = readProfiles([id], dir)[id]
  if (!p) return undefined
  let current = false
  try { current = !!JSON.parse(fs.readFileSync(fileOf(id, dir, 'settings.json'), 'utf8')).permissions } catch { /* rewrite it */ }
  if (current) return p
  const on = allOn(p, lib)
  saveProfile(id, on, dir)
  return on
}

/** A profile saved before chats started all on (its settings lack permissions): all on but FLAGGED, library copies off, other assets as saved. */
function allOn(p: ChatProfile, lib: string): ChatProfile {
  const on = (m: Record<string, boolean>, plugins = false) => Object.fromEntries(Object.keys(m).map(k => [k, !FLAGGED.includes(k) && !(plugins && short(k) === 'playwright')]))
  const brand = (k: string) => /^design-md\/([^/]+)\//.exec(k)?.[1] ?? ''
  const copies = libraryCopies(Object.keys(p.assets ?? {}).map(brand).filter(Boolean), lib)
  return { plugins: on(p.plugins, true), skills: on(p.skills), ...(p.assets ? { assets: Object.fromEntries(Object.entries(p.assets).map(([k, v]) => [k, v && !copies.has(brand(k))])) } : {}), extras: { ...p.extras, 'mcp:scrapling': p.extras?.['mcp:scrapling'] ?? false }, ...keep(p) }
}

/** How a chat that started without a built-in tool or MCP server gets it now. Bash inherits the off switch, so the call clears it first. */
function useNow(name: string): string {
  const now = BUILTINS[name]?.now
  if (now) return now
  const call = (pre: string, post: string) => `run it headless, ${pre}claude -p '<the whole task, with full paths and links>' --allowedTools '${ruleOf(name)}'${post}`
  return name === 'Artifact' ? call('env -u CLAUDE_CODE_DISABLE_ARTIFACT CLAUDE_CODE_ARTIFACT=1 ', ` --settings '{"env":{"CLAUDE_CODE_DISABLE_ARTIFACT":"0"}}'`) : call('', '')
}

/** A plugin (id or short name, either with :skill or :command), a skill, a built-in tool or an MCP server by name, on in the profile, and the file to read to use it now (next: what to do until the next start). */
export function turnOn(p: ChatProfile, inv: Installed[], name: string, cwd?: string): { profile: ChatProfile; use: string; next?: true } | undefined {
  const n = name.trim().replace(/^\//, '')
  // A workflow fans out hundreds of agents (one chat: 410, $183); only Kenneth's words (smart select) or his toggle turn it on.
  if (n === 'Workflow' && !p.extras?.Workflow) throw new Error('Workflow runs only when Kenneth asks for one in this chat. Use Agent subagents, or Jev for bulk per-item labels and checks.')
  const extra = (k: string) => inv.some(i => isExtra(i) && i.name === k) ? { profile: { ...p, extras: { ...p.extras, [k]: true } }, use: useNow(k), next: true as const } : undefined
  const exact = n.startsWith(MCP) ? extra(n) : undefined
  if (exact) return exact
  const cut = n.indexOf(':'), plug = cut < 0 ? n : n.slice(0, cut), skill = cut < 0 ? '' : n.slice(cut + 1)
  // The first file that exists; none found, the folder to look in.
  const first = (paths: string[], dir: string) => paths.find(f => fs.existsSync(f)) ?? dir
  const pl = plugins(inv).find(i => i.name === plug || short(i.name) === plug)
  if (pl?.held || skills(inv).find(i => i.name === n)?.held) throw new Error(`${pl?.name ?? n} needs approval in Switchboard (Settings, Installed) before a chat can use it`)
  if (pl) {
    const dir = pl.path
    const use = !dir ? pl.name : skill ? first([path.join(dir, 'skills', skill, 'SKILL.md'), path.join(dir, 'commands', `${skill}.md`)], dir) : dir
    return { profile: { ...p, plugins: { ...p.plugins, [pl.name]: true } }, use, ...(short(pl.name) === 'playwright' ? { next: true as const } : {}) }
  }
  const sk = skills(inv).find(i => i.name === n)
  if (!sk) return extra(n) ?? extra(MCP + n)
  const roots = [...(sk.source === 'project' && cwd ? [path.join(cwd, '.claude', 'skills'), path.join(cwd, '.agents', 'skills')] : []), path.join(os.homedir(), '.claude', 'skills')]
  return { profile: { ...p, skills: { ...p.skills, [sk.name]: true } }, use: first(roots.map(r => path.join(r, sk.name, 'SKILL.md')), roots[0]) }
}

/** The same inventory the chat started with (chatInventory), or cleanProfile drops its design references. */
export async function toolInventory(hub: HubService, session: string): Promise<Installed[]> {
  const cwd = hub.get().chats.find(c => c.sessionId === session)?.cwd
  return [...hub.get().installed, ...(cwd ? await projectInventory(cwd).catch(() => []) : []), ...await libraryInventory()]
}

/** The tool_on tool: on for the chat from now on, saved so a resume or fresh chat keeps it; answers a line for the chat. */
export async function toolOn(hub: HubService, session: string, name: string): Promise<string> {
  if (!ID.test(session)) throw new Error('this chat has no Switchboard session id')
  const cwd = hub.get().chats.find(c => c.sessionId === session)?.cwd
  const inv = await toolInventory(hub, session)
  const on = turnOn(readProfiles([session])[session] ?? defaultProfile(inv), inv, name, cwd)
  if (!on) throw new Error(`nothing installed is named ${name}`)
  const profile = cleanProfile(on.profile, inv)
  saveProfile(session, profile)
  const tools = hub.get().tools
  if (tools) hub.set({ tools: { ...tools, chats: { ...tools.chats, [session]: profile } } })
  if (on.next || short(name) === 'playwright') return short(name) === 'playwright'
    ? `${name} is on from the next start. Until then, use the agent-browser CLI.`
    : `${name} is on for this chat from its next start. Until then: ${on.use}.`
  return `${name} is on for this chat. Use it now from ${on.use}. Its slash commands and MCP tools load when the chat next starts.`
}

/** When Run indefinitely went on for a chat, from its saved profile. */
export const indefiniteOn = (id: string, dir = PROFILES): number | undefined => readProfiles([id], dir)[id]?.indefinite

const saved = (dir: string) => { try { return fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)) } catch { return [] as string[] } }
/** Rewrites the flag file from the profiles it lists and the changed one, so a profile and the file never disagree. Without changed, or with no
 * file yet, it looks through every saved profile first: half a second for thousands, so outside the lock, which others wait on for 0.1 s only. */
export function syncIndefinite(dir = PROFILES, file = INDEFINITE, changed?: string): Record<string, IndefiniteEntry> {
  const listed = () => { const v = readJsonOr(file); return isRecord(v) && !Array.isArray(v) ? Object.keys(v) : undefined }
  const found = changed && listed() ? [changed] : Object.entries(readProfiles(saved(dir), dir)).flatMap(([id, p]) => p.indefinite ? [id] : [])
  return withLock(`${file}.lock`, () => {
    const out: Record<string, IndefiniteEntry> = {}
    for (const [id, p] of Object.entries(readProfiles([...listed() ?? [], ...found], dir))) {
      if (p.indefinite) out[id] = p.budget && Object.keys(p.budget).length ? { onAt: p.indefinite, ...p.budget } : p.indefinite
    }
    writeJsonAtomic(file, out)
    return out
  })
}

/** Turns the flag off for a chat (done, switched off, handed off) and rewrites the file; the profile it leaves, if it had one. */
export function clearIndefinite(id: string, dir = PROFILES, file = INDEFINITE): ChatProfile | undefined {
  const p = readProfiles([id], dir)[id]
  let rest: ChatProfile | undefined
  if (p?.indefinite) {
    const { indefinite: _, budget: __, ...r } = p
    rest = r
    saveProfile(id, rest, dir)
  } else rest = p
  syncIndefinite(dir, file, id)
  return rest
}
