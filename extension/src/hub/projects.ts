/**
 * Projects and new chats: the folders Switchboard can open, what the clone box
 * accepts, and the command a new chat runs in its terminal. hub-panel.ts does
 * the opening, cloning and terminals.
 */
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { upperDrive, writeJsonAtomic } from '../fs-utils'
import type { AiId, Project } from './types'
import { keyCommand } from './key-command'
import { isNemotron, NVIDIA_URL, OLLAMA_URL } from './nemotron'
import { CONTEXT, HOSTED_CONTEXT, localCopy, NVIDIA, OLLAMA } from './nemotron-provider'

// Cached for the window's life, so a folder git-inited later keeps its old name until reload.
const tops = new Map<string, string | undefined>()
/** The git repo holding a folder (nearest .git dir or file), else undefined. Home never counts, so a dotfiles repo does not swallow everything. */
export function repoTop(cwd: string): string | undefined {
  if (tops.has(cwd)) return tops.get(cwd)
  let top: string | undefined
  const home = upperDrive(os.homedir())
  for (let d = upperDrive(path.resolve(cwd)); d !== home; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) { top = d; break }
    if (path.dirname(d) === d) break
  }
  // A Claude worktree (repo/.claude/worktrees/<name>) belongs to the repo it hangs off.
  const wt = top && /^(.+)[\\/]\.claude[\\/]worktrees[\\/][^\\/]+$/.exec(top)
  if (wt) top = wt[1]
  tops.set(cwd, top)
  return top
}

/** A chat's project: its repo's name, so switchboard/extension reads switchboard; else the folder's last part. */
export const projectName = (cwd: string) => path.basename(repoTop(cwd) ?? cwd) || cwd

export function mergeProjects(repos: string[], claudeDirs: string[], open?: string): Project[] {
  const seen = new Set<string>()
  const out: Project[] = []
  // One row per folder on disk: ~/.claude/projects names Switchboard as switchboard on a case-insensitive Mac.
  const real = (p: string) => { try { return fs.realpathSync.native(p) } catch { return p } }
  const openReal = open && real(open)
  const add = (given: string, kind: Project['kind']) => {
    const key = real(given)
    if (seen.has(key)) return
    seen.add(key)
    // The window's own spelling for its row, so its chats and folder still match it.
    const p = key === openReal ? open! : key
    out.push({ name: path.basename(p), path: p, kind, isOpen: key === openReal })
  }
  repos.forEach(p => add(p, 'repo'))
  claudeDirs.forEach(p => add(p, 'project'))
  return out
}

// A GitHub owner or repo: no leading dot or dash, so it can never be `..` or read as a flag.
const NAME = '[A-Za-z0-9_][A-Za-z0-9_.-]*?'
const SHORT = new RegExp(`^(${NAME})/(${NAME})$`)
const HTTPS = new RegExp(`^https://github\\.com/(${NAME})/(${NAME})(?:\\.git)?/?$`)
const SSH = new RegExp(`^git@github\\.com:(${NAME})/(${NAME})(?:\\.git)?$`)

export type Shell = 'posix' | 'powershell'
/** The shell a chat terminal runs here. */
export const SHELL: Shell = process.platform === 'win32' ? 'powershell' : 'posix'
/** One line as one argument: sh single quotes, or PowerShell's with every quote, curly ones too, doubled. */
export const shellQuote = (s: string, shell: Shell) => {
  const one = s.replace(/\s+/g, ' ').trim()
  return shell === 'posix' ? `'${one.replace(/'/g, `'\\''`)}'` : `'${one.replace(/['\u2018\u2019\u201A\u201B]/g, '$&$&')}'`
}

/** Runs a command file. Typed text arrives before the shell's line editor is up, and the tty then cuts a line past 1024 bytes.
 * PowerShell reads it through iex: the execution policy blocks a .ps1 on a stock desktop. */
export const scriptLine = (file: string, shell: Shell) => shell === 'posix' ? `. ${shellQuote(file, shell)}` : `iex (Get-Content -Raw ${shellQuote(file, shell)})`

/** The command file's text: it deletes itself first, since it holds the system prompt. */
export const scriptBody = (file: string, command: string, shell: Shell) =>
  `${shell === 'posix' ? `rm -f -- ${shellQuote(file, shell)}` : `Remove-Item -LiteralPath ${shellQuote(file, shell)} -ErrorAction SilentlyContinue`}\n${command}\n`

/** A GitHub repo from owner/repo, its https URL or its ssh address; anything else is refused. */
export function cloneTarget(input: string): { url: string; name: string } | undefined {
  const s = input.trim()
  const ssh = SSH.exec(s)
  if (ssh) return { url: `git@github.com:${ssh[1]}/${ssh[2]}.git`, name: ssh[2] }
  const m = SHORT.exec(s) ?? HTTPS.exec(s)
  return m ? { url: `https://github.com/${m[1]}/${m[2]}.git`, name: m[2] } : undefined
}

/** New chat's repo step: a new GitHub repo, or one to clone. */
export type RepoAsk = { create: string; private: boolean } | { clone: string }
// GitHub's repo name rule, plus no leading dot or dash.
const REPO_NAME = /^(?![.-])[A-Za-z0-9_.-]{1,100}$/
const keys = (v: object, ks: string[]) => Object.keys(v).sort().join() === ks.join()
export const isRepoAsk = (v: unknown): v is RepoAsk => typeof v === 'object' && v !== null && (
  keys(v, ['create', 'private']) ? typeof (v as { create: unknown }).create === 'string' && REPO_NAME.test((v as { create: string }).create) && typeof (v as { private: unknown }).private === 'boolean'
    : keys(v, ['clone']) && typeof (v as { clone: unknown }).clone === 'string' && !!cloneTarget((v as { clone: string }).clone))

/** The folder a repo lands in under root and the command (execFile, no shell) that makes it; a string is why not. */
export function repoPlan(repo: RepoAsk, root: string, gh: string | undefined): { folder: string; file: string; args: string[]; cwd: string } | string {
  if (!isRepoAsk(repo)) return 'that is not a GitHub repo name'
  const name = 'create' in repo ? repo.create : cloneTarget(repo.clone)!.name
  const folder = path.join(root, name)
  if (fs.existsSync(folder)) return `${folder} already exists`
  if ('clone' in repo) return { folder, file: 'git', args: ['clone', cloneTarget(repo.clone)!.url, folder], cwd: root }
  if (!gh) return 'gh is not installed (brew install gh, then gh auth login)'
  return { folder, file: gh, args: ['repo', 'create', name, repo.private ? '--private' : '--public', '--clone'], cwd: root }
}

// Quoted for the shell, so git judges the rest of the name itself; only a flag, an empty name or whitespace is refused here.
const BRANCH = /^(?!-)[^\s\x00-\x1f]+$/

/** Where the Claude toggle goes for bash-approve (claude-mods), which keeps core's Bash prompt while it is on. Tests point file at a temp path. */
export const askMode: { file?: string } = { file: path.join(os.homedir(), '.claude', 'switchboard', 'ask-mode.json') }

let askClaude = false
/** Settings, Ask before actions: on brings the CLI's own approval prompts back for new and resumed chats. hub-panel sets it at start and on change. */
export const ask = {
  codexMode: 'bypass' as 'bypass' | 'ask' | 'auto',
  /** Codex chat model and effort from the gear; undefined leaves them to config.toml. */
  codexModel: undefined as string | undefined,
  codexEffort: undefined as string | undefined,
  /** Auto: chats start in permissions.defaultMode auto (a classifier approves calls). Ask wins when both are set. */
  auto: false,
  get claude() { return askClaude },
  set claude(on: boolean) {
    askClaude = on
    if (askMode.file) try { writeJsonAtomic(askMode.file, { claude: on }) } catch { /* bash-approve then allows as before */ }
  },
}

// Like Claude chats in bypassPermissions: no approval prompt and no sandbox; resume takes the flags after its name.
// Codex runs a hooks.json hook only with a trust hash it computes itself, so ours (hooks-config.ts) need the trust bypass even when asking.
/** Codex profile (~/.codex/switchboard.config.toml, setup.ts writeCodexProfile) every Switchboard Codex run loads: GATED plugins off. */
export const CODEX_PROFILE = 'switchboard'
export const CODEX_NO_UPDATE = 'check_for_update_on_startup=false'
/** Table names in Codex's config.toml: [plugins."id"], [mcp_servers.name], not their subtables. */
export function codexTables(config: string, key: string): string[] {
  // Text inside a multi-line string can look like a table.
  const toml = config.replace(/"""(?:\\[\s\S]|[^\\])*?"""(?!")|'''[\s\S]*?'''(?!')|#.*|"(?:\\.|[^"\\\n])*"|'[^'\n]*'/g, m => /^("""|''')/.test(m) ? '""' : m[0] === '#' ? '' : m)
  const ID = `("(?:[^"\\\\\\n]|\\\\.)+"|'[^'\\n]+'|[\\w-]+)`, name = `${key}\\s*\\.\\s*${ID}\\s*`
  // Dotted keys count above the first table only: under one they belong to it.
  const top = toml.split(/^\s*\[/m, 1)[0]
  // [mcp_servers] on its own, with name = { ... } lines under it.
  const under = toml.split(/^[ \t]*(?=\[)/m).filter(t => new RegExp(`^\\[\\s*${key}\\s*\\]`).test(t)).join('\n')
  const found = [...top.matchAll(new RegExp(`^\\s*${name}[.=]`, 'gm')), ...under.matchAll(new RegExp(`^[ \\t]*${ID}\\s*[.=]`, 'gm')), ...toml.matchAll(new RegExp(`^[ \\t]*\\[\\s*${name}\\]\\s*(?:#.*)?$`, 'gm'))].map(([, k]) => {
    if (!/^["']/.test(k)) return k
    // TOML has escapes JSON lacks. A name read wrong would be a new, broken table to Codex, so it is left out.
    try { return k[0] === '"' ? JSON.parse(k) as string : k.slice(1, -1) } catch { return '' }
  })
  return [...new Set(found)].filter(Boolean)
}

/** The system prompt of a Nemotron chat (ask/nemotron.md, copied there at start). Codex's own for a model it does not know names an apply_patch tool it then does not give. */
export const NEMOTRON_PROMPT = path.join(os.homedir(), '.claude', 'switchboard', 'ask', 'nemotron.md')
/**
 * Codex sends every tool with each message to a provider that is not OpenAI: the ChatGPT apps alone can pass 100,000 tokens.
 * Code mode adds a tool of type custom, and NVIDIA answers that with a 400.
 * A model on this machine also goes without plugins, subagents and every MCP server but ours, or its window is full at the start.
 */
function nemotronStart(local: boolean): string[] {
  const flags = ['features.apps=false', 'features.code_mode=false']
  if (local) {
    let toml = ''
    try { toml = fs.readFileSync(path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'config.toml'), 'utf8') } catch { /* none yet */ }
    flags.push('features.plugins=false', 'features.multi_agent=false')
    // One table: Codex takes no quoted name in a dotted -c key.
    const servers = codexTables(toml, 'mcp_servers').filter(n => n !== 'switchboard').map(n => `${/^[\w-]+$/.test(n) ? n : JSON.stringify(n)}={enabled=false}`)
    if (servers.length) flags.push(`mcp_servers={${servers.join(',')}}`)
  }
  if (fs.existsSync(NEMOTRON_PROMPT)) flags.push('model_instructions_file=' + JSON.stringify(NEMOTRON_PROMPT))
  return flags.flatMap(c => ['-c', c])
}
// run: this chat's own pick (picker.ts), which beats the gear's; a resume keeps to the gear, Codex restores the session's own model.
const codexFlags = (run: { model?: string; effort?: string } = {}, projects?: string) => {
  const model = run.model ?? ask.codexModel, effort = run.effort ?? ask.codexEffort
  const permissions = ask.codexMode === 'bypass' ? ['--dangerously-bypass-approvals-and-sandbox'] : ['-a', 'on-request', '-s', 'workspace-write', ...(ask.codexMode === 'auto' ? ['-c', 'approvals_reviewer=auto_review'] : [])]
  const flags = [...permissions, '--dangerously-bypass-hook-trust', '-p', CODEX_PROFILE, '-c', CODEX_NO_UPDATE, ...(projects ? ['-c', projects] : [])]
  if (isNemotron(run.model)) {
    const local = run.model.startsWith('local:'), provider = local ? OLLAMA : NVIDIA, key = keyCommand('NVIDIA_API_KEY')
    const table = local ? `{name="Ollama",base_url="${OLLAMA_URL}/v1",wire_api="responses"}`
      : `{name="NVIDIA",base_url="${NVIDIA_URL}",wire_api="responses",auth={command=${JSON.stringify(key.command)},args=${JSON.stringify(key.args)}}}`
    const id = local ? localCopy(run.model.slice(6)) : run.model.replace('nvidia:', 'nvidia/')
    return [...flags, '-c', `model_providers.${provider}=${table}`, '-c', `model_provider=${provider}`, '-c', `model_context_window=${local ? CONTEXT : HOSTED_CONTEXT}`,
      // OpenAI runs this tool on its own servers; nobody would answer it here.
      '-c', 'web_search="disabled"', ...nemotronStart(local),
      // config.toml may hold an effort only OpenAI knows, such as xhigh.
      '-c', 'model_reasoning_effort=high', '-m', id]
  }
  return [...flags, ...(model ? ['-m', model] : []), ...(effort ? ['-c', `model_reasoning_effort=${effort}`] : [])]
}
export const codexArgs = (args: string[], run?: { model?: string; effort?: string }, projects?: string) => args[0] === 'resume' ? ['resume', ...codexFlags(isNemotron(run?.model) ? run : undefined, projects), ...args.slice(1)] : [...codexFlags(run, projects), ...args]
export const codexCommand = (bin: string, args: string[], textFile?: string, shell: Shell = SHELL) =>
  `${shell === 'posix' ? 'exec ' : ''}${[bin, ...args].map(a => shellQuote(a, shell)).join(' ')}${textFile ? ` "$(cat ${shellQuote(textFile, shell)})"` : ''}`

const MODEL = /^[\w.[\]:-]{1,80}$/
const EFFORT_ARGS = new Set(['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'])

/**
 * What Claude Code gets for ultracode. At xhigh it is `--effort ultracode` (on, and the level set to xhigh); at any other effort
 * it is the `ultracode` key of the --settings value (inline JSON, a settings file, or none), so the level stays as picked.
 */
export function ultracodeFlags(o: { effort?: string; ultracode?: boolean; settings?: string }): { effort?: string; settings?: string } {
  if (!o.ultracode) return { effort: o.effort, settings: o.settings }
  if (o.effort === 'xhigh') return { effort: 'ultracode', settings: o.settings }
  const s = o.settings
  if (s && !s.trimStart().startsWith('{')) {
    writeJsonAtomic(s, { ...JSON.parse(fs.readFileSync(s, 'utf8')), ultracode: true })
    return { effort: o.effort, settings: s }
  }
  return { effort: o.effort, settings: JSON.stringify({ ...(s ? JSON.parse(s) : {}), ultracode: true }) }
}

/**
 * `claude` with the first message, Remote Control under a name (the flag takes an
 * optional name, so without one it would swallow the message), after a new branch.
 * textFile, when given, carries the message instead: a line typed into a starting shell
 * is cut at 1024 bytes on macOS, which left long messages at a `quote>` prompt.
 */
export function newChatCommand(o: { text?: string; textFile?: string; remote?: string; branch?: string; name?: string; sessionId?: string; settings?: string; system?: string; model?: string; effort?: string; advisor?: string; /** Runs claude through it (devcontainer.ts containerPrefix). */ prefix?: string }, shell: Shell): string {
  const quote = (s: string) => shellQuote(s, shell)
  let claude = `${o.prefix ?? ''}claude`
  if (o.name) claude += ` --name ${quote(o.name)}`
  if (o.sessionId !== undefined) {
    if (!/^[0-9a-f-]{36}$/i.test(o.sessionId)) throw new Error('Not a session id')
    claude += ` --session-id ${o.sessionId}`
  }
  if (o.model !== undefined) {
    if (!MODEL.test(o.model)) throw new Error('Not a model')
    claude += ` --model ${quote(o.model)}`
  }
  if (o.effort !== undefined) {
    if (!EFFORT_ARGS.has(o.effort)) throw new Error('Not an effort level')
    claude += ` --effort ${quote(o.effort)}`
  }
  if (o.advisor !== undefined) {
    if (!MODEL.test(o.advisor)) throw new Error('Not a model')
    claude += ` --advisor ${quote(o.advisor)}`
  }
  if (o.settings) claude += ` --settings ${quote(o.settings)}`
  if (o.system) claude += ` --append-system-prompt ${quote(o.system)}`
  if (o.remote) claude += ` --remote-control ${quote(o.remote)}`
  if (o.textFile) claude += shell === 'posix' ? ` "$(cat ${quote(o.textFile)})"` : ` (Get-Content -Raw ${quote(o.textFile)})`
  else if (o.text?.trim()) claude += ` ${quote(o.text)}`
  if (o.branch === undefined) return claude
  if (!BRANCH.test(o.branch)) throw new Error(`Not a usable branch name: ${o.branch}`)
  const b = quote(o.branch)
  return shell === 'posix' ? `git switch -c ${b} && ${claude}` : `git switch -c ${b}; if ($?) { ${claude} }`
}

/** Handoffs only start chats in this window's folder or below it. */
export function inWorkspace(cwd: string, workspace: string | undefined): boolean {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '')
  if (!workspace) return false
  const ws = norm(workspace), c = norm(cwd)
  return c === ws || c.startsWith(`${ws}/`)
}

const MAX_NAME = 60
const words = (s: string) => s.split(/[\s_-]+/).filter(Boolean).slice(0, 3).join(' ')
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

/** What a chat is on: the plan's first three words (no date), else the task's, else continued. */
export function planLabel(plan?: string, task?: string): string {
  const fromPlan = plan ? words(path.basename(plan).replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/\.md$/, '')) : ''
  const label = fromPlan || words(task ?? '')
  return label ? cap(label) : 'continued'
}

/** `Project · Label`, at most 60 characters. */
export const chatLabel = (project: string, plan?: string, task?: string) => `${project} · ${planLabel(plan, task)}`.slice(0, MAX_NAME).trim()

// `Origin vN`, or the older `Origin · N`. A name that ends in ` v18` of its own reads as a version; tag handoff names if that bites.
const CHAIN = /^(.+?)(?: v| · )(\d+)$/
/** The origin chat a name continues, without its ` vN`; undefined for an origin itself. */
export const chainBase = (name?: string) => (name ? CHAIN.exec(name.trim())?.[1] : undefined)
/** Which chat of its chain a name is: the origin is v1. */
export const chainVersion = (name?: string) => Number((name && CHAIN.exec(name.trim())?.[2]) || 1)

/** A handed-off chat's name: its origin with the next version (`Fix login v3`); a chat with no name starts from its plan or task. */
export function nextChainName(old: string | undefined, project: string, plan?: string, task?: string): string {
  const origin = chainBase(old) ?? (old?.trim() || chatLabel(project, plan, task))
  const end = ` v${chainVersion(old) + 1}`
  return `${origin.slice(0, MAX_NAME - end.length).trim()}${end}`
}

/** n: the fresh chat's version; base: the origin. */
export type NoteHeader = { n: number; base: string; from: string; id8: string; to: string; branch: string; plan: string }

/** The note with a header naming both chats; a note that already has one (either scheme) is left as is. */
export function labelNote(note: string, h: NoteHeader): string {
  if (/^# Handoff v?\d/.test(note)) return note
  return `# Handoff v${h.n} · ${h.base}\nFrom: ${h.from} (${h.id8})\nTo:   ${h.to}\nBranch: ${h.branch} · Plan: ${h.plan}\n\n${note}`
}

/** The fresh chat's first prompt; usage-meter knows a fresh chat by its `Continue from <note>.md: read it first` start. */
export const freshPrompt = (note: string) =>
  `Continue from ${note}: read it first, recreate every open task in it with the task tools before any other work, then carry on.`

/** The note with the subagents the wait cap left running, if any. */
export function stillRunning(note: string, running: string[] | undefined): string {
  if (!running?.length) return note
  const lines = running.map(r => `- ${r}: output in subagents/agent-${r.split(' ').pop()}.jsonl next to the old transcript; check it, redo the work if it is cut off`)
  return `${note.replace(/\n+$/, '')}\n\n## Still running at the 30 minute wait cap\n\n${lines.join('\n')}\n`
}

/** The fresh chat's name from a note's `To:` line. */
export const noteTo = (note: string) => /^To:\s+(.+)$/m.exec(note)?.[1].trim() || undefined

const stamp = (now: number) => new Date(now).toISOString().slice(0, 16)

/** `YYYY-MM-DD-HHMM-<project>-<label>-<id8>.md`, UTC, the name usage-meter gives its notes. */
export const handoffFile = (project: string, label: string, sessionId: string, now = Date.now()) =>
  `${stamp(now).replace('T', '-').replace(':', '')}-${slug(project)}-${slug(label)}-${sessionId.slice(0, 8)}.md`

const AI_NAME: Record<AiId, string> = { claude: 'Claude', codex: 'Codex', nemotron: 'Nemotron', hermes: 'Hermes' }
const EDITS = /^(Edit|Write|MultiEdit|NotebookEdit|apply_patch)$/

/** The first message of a chat handed to the other AI: goal, last summary, files touched. */
export function crossNote(o: { from: AiId; project: string; cwd: string; asked?: string[]; done?: string[]; tools?: { tool: string; target?: string }[] }): string {
  const files = [...new Set((o.tools ?? []).filter(t => EDITS.test(t.tool) && t.target).map(t => t.target!))].slice(-20)
  return [
    `Handoff from ${AI_NAME[o.from]} in ${o.project} (${o.cwd}).`, '',
    `Goal: ${o.asked?.at(-1)?.slice(0, 500) ?? '(not recorded)'}`, '',
    'Last summary:', ...(o.done?.length ? o.done.map(d => `- ${d}`) : ['(none)']), '',
    `Files touched: ${files.join(', ') || '(none recorded)'}`, '',
    'Read the repo state, check the work so far, then carry on.',
  ].join('\n')
}

/** The note Switchboard writes for a full Codex chat, which has no usage mod to write one. */
export function codexNote(o: { project: string; cwd: string; branch: string; plan?: string; prompt?: string; why?: string }, now = Date.now()): string {
  return [
    `# Handoff: ${o.project}, ${stamp(now).replace('T', ' ')} UTC`, '',
    `Folder: ${o.cwd}`, `Branch: ${o.branch}`, `Plan: ${o.plan ?? 'none'}`, '',
    '## Last prompt', '', (o.prompt ?? '(none found)').slice(0, 500), '',
    o.why ?? 'The old Codex chat filled its context. Read the plan and the repo state, then carry on with the open tasks.', '',
  ].join('\n')
}
