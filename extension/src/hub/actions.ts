/**
 * What the Hub's buttons do in VS Code: open or clone a project, start a chat,
 * run a Remote Control server, sign in to AWS. Each acts only on folders and
 * profiles the hub already lists. Called from hub-panel.ts.
 */
import * as vscode from 'vscode'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import * as crypto from 'crypto'
import { execFile, spawn } from 'child_process'
import { hub, resetMs, type Handoff } from './hub-service'
import type { AiId, ChatProfile, ChatRow, Missing, NewChatAi } from './types'
import { autoOn, autoPick, codexFull, fiveHour, keywordRole, labelTask, pickRun, scoreTask, withUltrathink, type Effort } from './picker'
import { logPick, readPick, type PickRow } from './picks'
import { ownWords } from './smart-pick'
import { logDrafts, readLearned, readSettings, smartRun, type SmartDraft } from './smart-select'
import { ensureResearchRoot, isResearch } from './research'
import { stripResearchInstructions } from './research-question'
import { RESEARCH_DONE } from './research-capture'
import { ensureWorkbench, WORKBENCH_NOTE, WORKBENCH_ROOT } from './adjustments'
import { presetFor } from './jev-project'
import { isLocal, isNemotron, nemotronSetup, onCodex, pickNemotron } from './nemotron'
import { ensureLocal, localEnv, SKIP_PROXY } from './nemotron-provider'
import { keyStore } from './keys'
import { AIS, fitHere, keptNemotron, savedNemotron, CODEX_BOOT_MS, chatTerminal, cliPath, codexFirst, codexPaste, codexReady, codexText, saveCodexOwn, shareKitWithHermes } from './ais'
import { quickAsk, withBrief } from './brain'
import { rulesState, withPointer } from './rules'
import { accountsNote, readLinks, readLogins } from './logins'
import { agentNote } from './agent-logins'
import { CLI_APPS, cliBinary, cliBusy, deviceUrl, endCli, startCli } from './cli-logins'
import { awsBinary, browserEnv, chromeCall, chromeChoice, deleteAwsProfile, loginError, moveProfile, readAwsConfig, refreshIdentity, rowText, browserFor, profileFor, readPrefs, readSessions, sameLogin, ssoProfile, validProfileName, writeOpenChrome, writePrefs, writeSessions } from './aws'
import { SHELL, ask, shellQuote, chainBase, codexArgs, codexCommand, scriptBody, scriptLine, chainVersion, freshPrompt, inWorkspace, labelNote, newChatCommand, nextChainName, projectName, repoTop, stillRunning, ultracodeFlags } from './projects'
import { codePath, codeRoot } from './code-files'
import { insideCwd, libraryInventory, projectInventory, safeFile } from './local'
import { addWorktree, fixUpDue, fixUpPrompt, git, noteFixUp, pidAlive, realOf, type GitResult } from './git'
import { writeJsonAtomic } from '../fs-utils'
import { createLogger } from '../logger'
import { seedHistory } from './prompt-history'
import { CONTAINER_SETTINGS, DATA, containerPrefix, defaultConfigFile, hasOwnConfig, openBox } from './devcontainer'
import { saveGroup } from './split'
import { matchCodexStarts, readChains, recordArchive, recordChain, type CodexStart } from './chains'
import { RC_NAME, rcRunning, rcRunningNow, rcServerCommand } from './sessions'
import { titleFor } from './title'
import { todoTitle } from './todo-title'
import { heldLabel, knowList, moveTodoChat, projectOf, todoEnv, type RunLabel } from './todo'
import { codexTrust, trustFolder, trustedWindowRoots } from './trust'
import { openChatTerminal, tags } from './terminals'
import { launchFlags } from './terminal-tags'
import { BRING_PLAN, KEY_ENV, setupPlan, setupState, setupSteps, type SetupStep, type SetupKit } from './setup'
import { withMissing } from './devices'
import { CHROME_NOTE, FLAGGED, chatSettings, cleanProfile, clearIndefinite, defaultProfile, handoffSettings, indefiniteOn, nameNote, saveProfile, savedProfile, startProfile, syncIndefinite, toolsNote, uiSdkNote } from './tools'
import { jevStart, noCodeMode, readPrecedence, saveSmartStart, withGoal } from './smart-tools'
import { newChatInputs } from './new-chat-inputs'
import { tuiEnv } from './controls'
import { EVERY, capHours, goalLine, type Every, type LoopPick, type SmartLoop } from './loop'
import { autopilotRound, timeLeft, wrapRound } from './indefinite'
import { loopEnd, readLoopEnds, saveLoopEnd, updateLoopEnd } from './loop-ends'
import { usageHistory } from './history'
import { editor } from '../editor'
import { kitDir } from '../constants'
import { readSeen } from './model-watch'

// A window opened by `code` from inside a chat inherits Claude's child marker, and a chat started
// under it saves no transcript (no --resume, no handoff). Chat terminals drop it; null unsets.
// SWITCHBOARD_CHAT: the git guard reads it (git-guard.ts); Codex has no marker of its own.
const OWN_CHAT = { CLAUDE_CODE_CHILD_SESSION: null, SWITCHBOARD_CHAT: '1' }
/** A chat terminal's env: no child marker, and the AWS profile picked for its folder (Sign-ins). */
const chatEnv = (cwd: string): Record<string, string | null> => {
  const p = profileFor(hub.get().signIns.projects, cwd), b = browserFor(hub.get().signIns.browsers ?? {}, cwd)
  return { ...OWN_CHAT, ...tuiEnv(hub.get().controls.claude.tui), ...(p &&validProfileName(p) ? { AWS_PROFILE: p } : {}), ...browserEnv(chromeChoice(undefined, b, knownChrome()).dir, writeOpenChrome()) }
}
const log = createLogger('Hub')
const HANDOFFS = path.join(os.homedir(), '.claude', 'handoffs')
/** Auto trust, only inside this window's workspace while trusted, or another live trusted window's (trust.ts). */
const trustGuard = () => ({ ask: ask.claude, trusted: vscode.workspace.isTrusted, roots: (vscode.workspace.workspaceFolders ?? []).map(f => f.uri.fsPath), others: trustedWindowRoots() })
const trustHere = (dir: string, file?: string) => trustFolder(dir, trustGuard(), file)
// A Codex chat has no pid to stop: the terminal Switchboard started it in, by session id. A terminal waits in
// codexStarts under its first message (whitespace folded), or a handoff's To: name, until
// bindCodexTerminals ties it to exactly one new rollout. Lost on reload: such a chat is then never closed by Switchboard.
const codexTerminals = new Map<string, vscode.Terminal>()
type CodexRun = { cwd: string; at: number; sessionId?: string; claim?: string }
const codexRuns = new Map<vscode.Terminal, CodexRun>()
// Every window's open Codex terminals, one file per Codex pid, so a reload or another window keeps their worktrees and knows the chat runs.
const CODEX_OPEN = path.join(os.homedir(), '.claude', 'switchboard', 'codex-open')
function noteCodexShell(t: vscode.Terminal, { cwd, sessionId, claim }: CodexRun): Promise<void> {
  return (async () => {
    const pid = await t.processId
    if (!pid) throw new Error('its terminal has no process id')
    fs.mkdirSync(CODEX_OPEN, { recursive: true })
    writeJsonAtomic(path.join(CODEX_OPEN, `${pid}.json`), { cwd, sessionId, claim })
  })().catch(err => log.warn(`Codex chat not recorded for other windows: ${(err as Error).message}`))
}
type OpenCodex = CodexRun & { pid?: number }
function sharedCodex(): OpenCodex[] {
  const gone = (e: unknown) => { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; return [] as OpenCodex[] }
  let names: string[]
  try { names = fs.readdirSync(CODEX_OPEN) } catch (e) { return gone(e) }
  const boot = Date.now() - os.uptime() * 1000
  return names.flatMap(name => {
    const pid = /^(\d+)\.json$/.exec(name)?.[1], file = path.join(CODEX_OPEN, name)
    if (!pid) return []
    try {
      // A pid from before a reboot may belong to anything now.
      if (!pidAlive(Number(pid)) || fs.statSync(file).mtimeMs <= boot) { fs.rmSync(file, { force: true }); return [] }
      // Up to 0.21.292 it held the folder alone.
      const v: unknown = JSON.parse(fs.readFileSync(file, 'utf8')), run = typeof v === 'string' ? { cwd: v } : v as CodexRun | null
      if (typeof run?.cwd !== 'string') throw new Error(`${name} names no folder`)
      return [{ ...run, at: fs.statSync(file).mtimeMs, pid: Number(pid) }]
    } catch (e) { return gone(e) }
  })
}
/** Folders with an open Codex terminal, any window's, and its session once tied: its rollout can fall out of the recent list first. Undefined when the records cannot be read: merge and remove nothing then. */
export function openCodexFolders(): (OpenCodex & { live: true })[] | undefined {
  try {
    return [...[...codexRuns].flatMap(([t, r]) => t.exitStatus === undefined ? [r] : []), ...sharedCodex()].map(r => ({ ...r, live: true }))
  } catch (err) { log.warn(`Open Codex folders not read, so no worktree is merged or removed: ${(err as Error).message}`); return undefined }
}
/** What a new chat waits on and loops by, applied once it has an id. */
export type ChatStart = { folder: string; waitOn?: string[]; loop?: LoopPick; /** When its run began, as its first prompt says. */ loopAt?: number; smartLoop?: SmartLoop; /** The stand-in chat id a To-do run claimed its items under. */ claim?: string }
let codexStarts: (CodexStart & { terminal: vscode.Terminal; group?: string; title?: string; after?: ChatStart; pick?: PickRow; handoffFrom?: string; told?: true })[] = []
/** The stand-in ids of To-do runs in open Codex terminals, any window's: items under them are in progress. Undefined when the records cannot be read: free nothing then. */
export const codexClaims = () => openCodexFolders()?.flatMap(o => o.claim ?? [])
const START_TTL_MS = 60 * 60 * 1000
const START_TELL_MS = 5 * 60 * 1000
const TEMP = /^switchboard-[0-9a-f-]{36}\.(txt|sh|ps1)$/
/** Launch files left over a day: a first message is read by its chat's shell at start, a script never ran. */
export function sweepTemp(dir = os.tmpdir(), now = Date.now()): void {
  let names: string[] = []
  try { names = fs.readdirSync(dir) } catch { return }
  for (const n of names) {
    if (!TEMP.test(n)) continue
    const f = path.join(dir, n)
    try { if (now - fs.statSync(f).mtimeMs > 86_400_000) fs.rmSync(f, { force: true }) } catch { /* gone already */ }
  }
}
/** Only he may read it: /tmp is shared on Linux. */
const OWN = { mode: 0o600, flag: 'wx' }
let swept = false
const tempFile = (ext: string) => {
  if (!swept) { swept = true; sweepTemp() }
  return path.join(os.tmpdir(), `switchboard-${crypto.randomUUID()}.${ext}`)
}
/** The first message in a temp file for newChatCommand's textFile; nothing for an empty one. */
const messageFile = (text: string) => {
  if (!text.trim()) return undefined
  const file = tempFile('txt')
  fs.writeFileSync(file, text.trim(), OWN)
  return file
}
// The full command goes in a file that removes itself; only a short line is typed (scriptLine).
const typed = (command: string) => {
  const file = tempFile(SHELL === 'posix' ? 'sh' : 'ps1')
  fs.writeFileSync(file, scriptBody(file, command, SHELL), OWN)
  return scriptLine(file, SHELL)
}
/** A research chat's system note (research mode skips the finishing steps). */
const RESEARCH_NOTE = `Research chat: look things up and answer with sources; save findings to memory; no aar, standup or Commit message unless you made a change with the adjust skill. End the report with an ## Actions section (deep-research skill, Report) when the findings make a change worth making; asked to make a change here, use the adjust skill and its End steps. Keep the deep-research live draft file filled section by section as you write (step 11). After each report, ask with AskUserQuestion: question "${RESEARCH_DONE}", options exactly "Approve" (closes this chat) and "Send back" (more questions: type them in Other). Answer each follow-up here, then ask again.`
const foldSpace = (s: string) => s.replace(/\s+/g, ' ').trim()
const waitForCodex = (terminal: vscode.Terminal, cwd: string, name: string | undefined, group?: string, title?: string, after?: ChatStart, pick?: PickRow, handoffFrom?: string) => {
  if (name) codexStarts.push({ key: Math.random().toString(36).slice(2), cwd, real: realOf(cwd), name, at: Date.now(), terminal, group, title, after, pick, handoffFrom })
}

// A resumed or handed-off to-do chat keeps its todo-band; a handoff opens before moveTodoChat, so the old id holds it.
const heldEnv = (cwd: string, chats: string[]) => { const f = projectOf(cwd); return todoEnv(heldLabel(hub.get().todos?.[f]?.todo, f, chats)) }

/** Codex chats whose Switchboard terminal closed this run, and when; hub-panel-codex.ts archives them. */
export const codexExited = new Map<string, number>()

/** Marks a closed terminal's Codex chat as ended; false for any other terminal. After a reload only its tag names the chat. */
export function codexClosed(t: vscode.Terminal): boolean {
  const id = tags.chatOf(t)
  if (!id || hub.get().chats.find(c => c.sessionId === id)?.ai !== 'codex') return false
  codexExited.set(id, Date.now())
  return true
}

/**
 * Moves a Codex terminal's tie to the session a prompt just went to: /clear, /new, /fork and /resume switch it with no sign before
 * that prompt. True when it moved. hook.js sends no codex_pid for a codex exec inside the chat.
 */
export async function followCodex(payload: Record<string, unknown>): Promise<boolean> {
  const { session_id: id, codex_pid: pid, cwd } = payload
  if (typeof id !== 'string' || typeof pid !== 'number' || typeof cwd !== 'string' || payload.agent_id || payload.role_run) return false
  const t = await chatTerminal(pid, vscode.window.terminals), old = t && tags.chatOf(t)
  if (!t || !old || old === id || hub.get().chats.find(c => c.sessionId === old)?.ai !== 'codex') return false
  codexTerminals.delete(old)
  codexExited.set(old, Date.now())
  codexExited.delete(id)
  codexTerminals.set(id, t)
  tags.move(t, id)
  const run: CodexRun = { cwd, at: codexRuns.get(t)?.at ?? 0, sessionId: id }
  codexRuns.set(t, run)
  await noteCodexShell(t, run)
  return true
}

/** Ties started Codex terminals to their sessions; hub-panel.ts calls it with each fresh chat list. */
export function bindCodexTerminals(chats: ChatRow[], now = Date.now(), onTied?: (sessionId: string, after: ChatStart) => void): void {
  for (const t of codexRuns.keys()) if (t.exitStatus !== undefined) codexRuns.delete(t)
  for (const [id, t] of codexTerminals) if (t.exitStatus !== undefined) { codexTerminals.delete(id); codexExited.set(id, now) }
  codexStarts = codexStarts.filter(s => s.terminal.exitStatus === undefined)
  const tied = matchCodexStarts(codexStarts, chats, new Set(codexTerminals.keys()), c => codexFirst.get(c.sessionId) ?? c.name)
  for (const [key, sessionId] of tied) {
    const { terminal: t, group, title, after, pick, handoffFrom } = codexStarts.find(s => s.key === key)!
    // A Codex chat has no id until it is tied, so its pick row waits for it.
    if (pick) logPick({ ...pick, session: sessionId })
    if (group) saveGroup(sessionId, group)
    if (title) saveCodexOwn(sessionId, title)
    if (after) onTied?.(sessionId, after)
    if (handoffFrom) {
      const profile = savedProfile(handoffFrom)
      if (profile?.indefinite && profile.budget?.autopilot) {
        saveProfile(sessionId, profile)
        setChatProfile(sessionId, profile)
        syncIndefinite(undefined, undefined, sessionId)
        indefiniteDone(handoffFrom)
      }
    }
    codexTerminals.set(sessionId, t)
    tags.host(t, sessionId)
    const run = codexRuns.get(t)
    if (run) { run.sessionId = sessionId; void noteCodexShell(t, run) }
  }
  // After the match, so a long sleep between two refreshes neither drops nor warns about a chat that is there now.
  codexStarts = codexStarts.filter(s => {
    if (tied.has(s.key)) return false
    if (!s.told && now - s.at >= START_TELL_MS && (s.after?.loop || s.after?.waitOn?.length || s.after?.claim || s.group || s.handoffFrom)) {
      s.told = true
      const problem = `The Codex chat "${s.name!.slice(0, 60)}" is not linked to its terminal, so its loop, waits, group and to-do are off. Close it, and any other chat with the same first message, then start it again`
      log.warn(problem)
      void vscode.window.showWarningMessage(`${problem}.`)
    }
    return now - s.at < START_TTL_MS
  })
}

/** Answers why a Codex chat could not start. */
async function codexTerminal(title: string, cwd: string, args: string[], sessionId?: string, env?: Record<string, string>, run?: { model?: string; effort?: string }, claim?: string): Promise<vscode.Terminal | string> {
  const bin = await cliPath('codex')
  if (!bin) return 'codex is not on PATH'
  const model = run?.model
  const prefix = isNemotron(model) ? AIS.nemotron.name : AIS.codex.name
  const name = `${prefix}: ${title}`
  if (isNemotron(model)) {
    if (model.startsWith('local:')) {
      const problem = await ensureLocal(model.slice(6))
      if (problem) return problem
    } else if (!keyStore().get('NVIDIA_API_KEY')) return 'Save an NVIDIA key in Sign-ins'
  }
  const fileBacked = process.platform !== 'win32' && args[0] !== 'resume' && args[0]?.trim() ? messageFile(args[0]) : undefined
  const projects = ask.codexMode === 'ask' ? undefined : codexTrust(cwd, trustGuard())
  const commandArgs = codexArgs(fileBacked ? args.slice(1) : args, run, projects)
  const t = openChatTerminal({ name, cwd, env: { ...chatEnv(cwd), ...(isLocal(model) ? localEnv() : {}), ...env }, ...(process.platform === 'win32' ? { shellPath: bin, shellArgs: commandArgs } : {}) }, prefix, sessionId)
  const line = codexCommand(bin, commandArgs, fileBacked)
  // Nemotron's flags with a long folder pass the 1024 bytes a starting shell takes.
  if (process.platform !== 'win32') t.sendText(isNemotron(model) ? typed(isLocal(model) ? `${SKIP_PROXY}\n${line}` : line) : line)
  const started: CodexRun = { cwd, at: Date.now(), sessionId, claim }
  codexRuns.set(t, started)
  void noteCodexShell(t, started)
  return t
}

/** One terminal per name: running again replaces it, which also stops what it was running. */
function freshTerminal(name: string, cwd: string): vscode.Terminal {
  vscode.window.terminals.find(t => t.name === name)?.dispose()
  const t = vscode.window.createTerminal({ name, cwd })
  tags.own(t)
  t.show(true)
  return t
}

/** A worktree folder name from a chat title, made unique with a short suffix. */
const worktreeName = (title: string) => `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'chat'}-${crypto.randomUUID().slice(0, 4)}`

/** The run's own picks from the command (hub-new-chat, hub-todo-run); unset fields are filled by the auto pick unless auto is false; no auto follows the gear's Auto pick per task. */
export type RunOpts = { model?: string; effort?: Effort; ultracode?: boolean; advisor?: string; auto?: boolean; research?: boolean; workbench?: boolean; /** Claude only: run in Switchboard's own devcontainer (devcontainer.ts). */ container?: boolean }
export type Run = { ai: AiId; model?: string; effort?: string; ultracode: boolean; ultrathink: boolean; reason?: string; row?: Omit<PickRow, 'at' | 'session' | 'project'>; /** Smart select's model and effort picks, logged once the chat has an id. */ smart?: SmartDraft[] }

/**
 * Auto becomes claude or codex; then the model, effort, ultracode and ultrathink come from the task (picker.ts pickRun),
 * with the reason for the notice. Kenneth's own picks win: the command's, else the gear's (a set model or effort in Controls,
 * Codex's from its rows). auto false (or unset with the gear's switch off), or no task yet, picks nothing. unattended: a To-do run.
 */
export async function resolveRun(want: NewChatAi, text: string | undefined, folder: string, o: RunOpts = {}, unattended = false): Promise<Run> {
  if (onCodex(want) && isNemotron(o.model)) return { ai: 'codex', model: o.model, ultracode: false, ultrathink: false }
  const goal = ownWords(text ?? ''), s = hub.get(), preset = presetFor(folder, 'route')
  const picking = autoOn(o.auto, s.controls.switchboard.autoPick) && !!goal
  // One Jev call gives the role and the difficulty.
  const labels = want === 'auto' || picking ? await labelTask(goal, preset) : {}
  const named = want === 'auto' ? await autoPick(goal, s.ais, preset, labels, codexFull([...s.live.flatMap(l => l.limits), ...(s.codexKept ?? [])], resetMs)) : undefined
  const ai: AiId = named?.ai ?? (want === 'auto' ? 'claude' : want)
  const mine = { model: o.model, effort: o.effort, ultracode: o.ultracode }
  const claude = ai === 'claude', codex = ai === 'codex'
  if (!picking || !(claude || codex)) {
    return { ai, ...mine, ultrathink: false, ultracode: !!o.ultracode, reason: named && `Auto: ${codex ? 'Codex' : 'Claude'}, because ${named.reason}` }
  }
  const gear = s.controls.claude
  const explicit = claude ? { ...mine, model: o.model ?? gear.model, effort: o.effort ?? gear.effortLevel }
    : { model: o.model ?? ask.codexModel, effort: o.effort ?? (ask.codexEffort as Effort | undefined) }
  const windows = [...s.live.flatMap(l => l.limits), ...(claude ? s.limitsKept?.windows ?? [] : s.codexKept ?? [])]
  const input = { text: goal, role: claude ? 'lead' : labels.role ?? keywordRole(goal), ai, unattended, usage5h: fiveHour(windows, claude ? 'five_hour' : 'codex_five_hour', resetMs), jevDifficulty: labels.difficulty, explicit, bases: readSeen()?.bases }
  const { run: p, drafts } = claude ? smartRun(input, pickRun(input), goal, readLearned(), readSettings()) : { run: pickRun(input), drafts: undefined }
  // The notice only when the pick filled something in.
  const filled = !explicit.model || !explicit.effort || p.ultrathink || (o.ultracode === undefined && p.ultracode)
  const shown = [p.model, p.effort, p.ultracode ? 'ultracode' : '', p.ultrathink ? 'ultrathink' : ''].filter(Boolean).join(' · ')
  const why = [named?.reason, p.reason].filter(Boolean).join('; ')
  const pinned = Object.fromEntries(Object.entries(explicit).filter(([, v]) => v !== undefined))
  return {
    ai, model: p.model, effort: p.effort, ultracode: p.ultracode, ultrathink: p.ultrathink,
    reason: named || filled ? `Auto: ${named ? `${codex ? 'Codex' : 'Claude'} ` : ''}${shown}, because ${why}` : undefined,
    row: { ai: claude ? 'claude' : 'codex', role: input.role, model: p.model, effort: p.effort, ultracode: p.ultracode, ultrathink: p.ultrathink, reason: p.reason, auto: true, features: scoreTask(input), ...(Object.keys(pinned).length ? { explicit: pinned } : {}) },
    smart: drafts,
  }
}

/**
 * A chat in its own terminal, named by a short title made from the goal (the project's name
 * with no goal). Remote Control gets the same title: its name outranks --name. Answers why it could not start.
 * ai: 'auto' picks claude or codex from the task (picker.ts) and says why in a notice.
 * id: the Claude chat's session id, when the caller tracks it (a To-do item).
 * noRemote: Remote Control stays off even when it is on at startup, so a To-do run stays in VS Code.
 * todo: a To-do run's label (runLabel): the chat is named `To-do N: <title>` and gets it as SWITCHBOARD_TODO.
 * group: a split's group id (split.ts), saved once the session id is known.
 * worktree: Claude or Codex, starts in repo/.claude/worktrees/<slug> on branch worktree-<slug>; a path: starts in that existing worktree.
 * container: Claude only, runs in Switchboard's own devcontainer (never the repo's), at the same path.
 * run: the run's own model, effort and ultracode, auto false, research (resolveRun). A To-do run counts as unattended.
 * research: starts in the research folder instead, with a note that skips the finishing steps; workbench: in its Workbench folder, to change things.
 */
export async function newChat(folder: string, text: string | undefined, remote: boolean, branch: string | undefined, want: NewChatAi = 'claude', tools?: ChatProfile, id?: string, noRemote = false, todo?: RunLabel, group?: string, after?: ChatStart, worktree: boolean | string = false, run?: RunOpts): Promise<string | undefined> {
  const project = hub.get().projects.find(p => p.path === folder)
  if (!project) return `${folder} is not in the project list yet; open Switchboard once and try again`
  if (want === 'nemotron' && !isNemotron(run?.model)) {
    const status = hub.get().ais.find(a => a.id === 'nemotron') ?? await AIS.nemotron.detect()
    const model = pickNemotron(status.models ?? [], hub.get().controls.switchboard.nemotronModel)
    if (!isNemotron(model)) return status.detail ?? nemotronSetup(await fitHere())
    run = { ...run, model }
  }
  const goal = text ? stripResearchInstructions(text) : undefined
  let where = folder
  if (run?.research) {
    try { where = run.workbench ? ensureWorkbench() : ensureResearchRoot() } catch (err) { return `could not make the research folder (${(err as Error).message})` }
  }
  const inputs = newChatInputs(want, () => resolveRun(want, text, folder, run, !!todo), () => goal ? titleFor(goal, isLocal(run?.model) ? undefined : quickAsk({ kind: 'title', project: project.name })) : Promise.resolve(project.name))
  const setup = inputs.toolPick(async () => {
    const inv = hub.get().installed.length ? await chatInventory(where) : []
    const start = startProfile(inv, tools)
    const jev = start && !tools ? await jevStart(start, text ?? '', inv, readPrecedence()) : undefined
    return { inv, start, jev }
  })
  void setup.catch(() => undefined)
  const picked = await inputs.picked
  const { ai, reason } = picked
  if (reason) void vscode.window.showInformationMessage(`${reason}`)
  const prepared = await setup
  const inv = prepared?.inv ?? []
  // Every Claude chat gets its own tool set, never the user's settings.json. Codex keeps its own.
  const named = await inputs.title
  // Prefix, not suffix: a handoff's version number has to stay at the end (projects.ts CHAIN).
  const title = todo ? `To-do ${todo.n}: ${todoTitle(todo.text, todo.short)}` : named
  // A profile the panel sent is Kenneth's pick; the default one takes what the first message names.
  const start = prepared?.start ?? startProfile(inv, tools)
  const jev = prepared?.jev
  const profile = jev?.profile ?? (start && !tools ? withGoal(start, text ?? '', inv) : start)
  const about = Object.fromEntries(inv.filter(i => i.description).map(i => [i.name, i.description!]))
  // Codex has no hook to read the brief from, so it rides in front of the first message.
  // Codex has no --append-system-prompt: Claude's system notes ride in the brief's block, which the row name skips (ais.ts withoutBrief).
  const notes = ai === 'codex' ? [profile ? toolsNote(profile, new Set(inv.filter(i => i.held).map(i => i.name)), about) : '', myName(), accountsNote(readLogins(), readLinks(), where, hub.get().signIns.chrome, browserFor(hub.get().signIns.browsers ?? {}, where)) ?? '', agentNote(readLogins()) ?? '', uiSdkNote(where) ?? '', run?.research ? (run.workbench ? WORKBENCH_NOTE : RESEARCH_NOTE) : ''].filter(Boolean).join(' ').replace(/\s*\n\s*/g, ' ') : ''
  const lead = [withBrief(hub.get(), where, undefined), notes && `Switchboard notes: ${notes}`].filter(Boolean).join('\n')
  const first = withPointer(ai === 'claude' ? '' : [lead, text].filter(Boolean).join('\n\n'), rulesState.ready[ai], rulesState.kit)
  if (ai === 'hermes') {
    const t = openChatTerminal({ name: `${AIS.hermes.name}: ${title}`, cwd: where }, AIS.hermes.name)
    t.show(true)
    t.sendText(typed(AIS.hermes.startCommand({ text: first }, SHELL)))
    return undefined
  }
  // Own worktree: made here, then a plain claude starts in it (claude --worktree makes Claude Code's guard refuse compound Bash).
  let cwd = typeof worktree === 'string' ? worktree : where
  const top = worktree === true ? repoTop(where) : undefined
  if (ai === 'claude' && run?.container) {
    if (SHELL !== 'posix') return 'Container chats need macOS or Linux for now'
    if (!await cliPath('docker')) return 'Docker is not installed. Install and start Colima or OrbStack, then try again'
  }
  if (top) {
    const made = await addWorktree(top, worktreeName(title))
    if (!made.ok) return made.error
    cwd = made.dir
    // A container chat keeps its own history in DATA.
    if (ai === 'claude' && !run?.container) { try { seedHistory(where, cwd) } catch { /* the up arrow just starts empty */ } }
  }
  if (ai === 'codex') {
    const t = await codexTerminal(title, cwd, first.trim() ? [first] : [], undefined, todoEnv(todo), { model: picked.model, effort: picked.effort }, after?.claim)
    if (typeof t === 'string') return t
    t.show(true)
    // The row is tied by the message, never the brief in front of it (ais.ts); the title is what it then shows.
    waitForCodex(t, cwd, foldSpace(first.slice(lead.length)) || undefined, group, title, after, picked.row && { ...picked.row, at: Date.now(), project: project.name })
    return undefined
  }
  let command: string
  // A picked chat always has an id, so the log row and a later handoff can find it.
  // A container chat too: its pid is not on the Mac, so only the id ties it to its terminal.
  // Containers have no Chrome to drive.
  const noCode = !run?.container && noCodeMode(text ?? '')
  const sessionId = id ?? (profile || picked.row || run?.container || noCode ? crypto.randomUUID() : undefined)
  try {
    const settings = chatSettings(sessionId, profile, noRemote, undefined, noCode)
    if (sessionId && profile) setChatProfile(sessionId, profile)
    if (sessionId && jev) saveSmartStart(sessionId, jev.why)
    // A worktree's own .git is a link into top, so the whole repo goes in.
    const box = run?.container ? top ?? repoTop(cwd) : undefined
    if (run?.container && !box) throw new Error('A container chat needs a git repo')
    if (box && hasOwnConfig(box)) void vscode.window.showInformationMessage("This repo's devcontainer.json is not used: container chats run with permissions bypassed, so they always use Switchboard's own container")
    const kept = box && openBox(box)
    if (kept) void vscode.window.showInformationMessage(`A container chat made commits in a submodule that this repo does not have. They are in ${kept}. To get them, run git fetch in the submodule, from its folder in there`)
    if (box) await knowList(box)
    const prefix = box ? containerPrefix({ repo: box, cwd, override: defaultConfigFile() }) : undefined
    const fx = ultracodeFlags({ effort: picked.effort, ultracode: picked.ultracode, settings: box ? CONTAINER_SETTINGS : settings })
    const message = picked.ultrathink ? withUltrathink(text ?? '') : text ?? ''
    command = newChatCommand({ textFile: messageFile(withPointer(message, rulesState.ready.claude, rulesState.kit)), name: title, remote: remote && !box ? title : undefined, branch, sessionId, settings: fx.settings, prefix, model: picked.model, effort: fx.effort, advisor: run?.advisor, system: [settings && profile ? toolsNote(profile, new Set(inv.filter(i => i.held).map(i => i.name)), about) : '', noCode ? '' : CHROME_NOTE, myName(), accountsNote(readLogins(), readLinks(), where, hub.get().signIns.chrome, browserFor(hub.get().signIns.browsers ?? {}, where)) ?? '', agentNote(readLogins()) ?? '', uiSdkNote(where) ?? '', run?.research ? (run.workbench ? WORKBENCH_NOTE : RESEARCH_NOTE) : ''].filter(Boolean).join(' ') || undefined }, SHELL)
  } catch (err) {
    return (err as Error).message
  }
  trustHere(where)
  // Container claude reads its own .claude.json in DATA; untrusted, it stops on the trust dialog. Plain file only: a container could plant a symlink.
  const boxConfig = path.join(DATA, '.claude.json')
  if (run?.container && fs.lstatSync(boxConfig, { throwIfNoEntry: false })?.isFile()) trustHere(where, boxConfig)
  if (group && sessionId) saveGroup(sessionId, group)
  const t = openChatTerminal({ name: `${AIS[ai].name}: ${title}`, cwd, env: { ...chatEnv(where), ...todoEnv(todo) } }, AIS[ai].name, sessionId)
  t.show(true)
  t.sendText(typed(command))
  if (picked.row) logPick({ ...picked.row, at: Date.now(), session: sessionId, project: project.name })
  logDrafts(picked.smart, sessionId, where)
  return undefined
}

/** A worktree a merge kept for a fixable reason gets a fix-up chat in it (fixUpDue caps them); when that chat ends the merge runs again. Answers what could not start. */
export async function fixUpMerges(r: GitResult): Promise<string[]> {
  const problems: string[] = []
  for (const f of r.fix ?? []) {
    if (!fixUpDue(f.wt)) continue
    noteFixUp(f.wt)
    // Main's own checks: the chat runs in the main checkout itself.
    const problem = await newChat(f.main, fixUpPrompt(f), false, undefined, 'claude', undefined, undefined, true, undefined, undefined, undefined, f.wt === f.main ? false : f.wt)
    if (problem) problems.push(`${path.basename(f.wt)}: ${problem}`)
  }
  return problems
}

const devName = (project: string) => `Dev: ${project}`
const devTerminal = (project: string) => vscode.window.terminals.find(t => t.name === devName(project) && t.exitStatus === undefined)

/**
 * A project's dev server as its terminal's own process, like a Codex chat: Ctrl+C, a crash or Stop ends the
 * terminal too. A second press brings the running one up. False when it was already running.
 * Found by name, so two projects with one folder name share a terminal.
 */
export function startDev(folder: string, project: string, command: string): boolean {
  const open = devTerminal(project)
  if (open) { open.show(true); return false }
  const win = process.platform === 'win32'
  const t = vscode.window.createTerminal({ name: devName(project), cwd: folder, env: chatEnv(folder),
    shellPath: win ? process.env.ComSpec ?? 'cmd.exe' : process.env.SHELL || '/bin/zsh', shellArgs: win ? ['/d', '/c', command] : ['-lc', command] })
  tags.own(t)
  t.show(true)
  return true
}

/** Ends this window's dev terminal for the project; false when it has none. */
export function stopDev(project: string): boolean {
  const t = devTerminal(project)
  t?.dispose()
  return !!t
}

/** The user's plugins and skills plus the project's own skills and design references. */
const chatInventory = async (folder: string | undefined) => [...hub.get().installed, ...(folder ? await projectInventory(folder).catch(() => []) : []), ...await libraryInventory()]

const myName = () => nameNote(hub.get().controls.switchboard.name) ?? ''

const toolsState = () => hub.get().tools ?? { flagged: FLAGGED, pick: null, chats: {} }
/** Shows a chat's saved profile in the panel at once, before the next refresh reads it back. */
export const setChatProfile = (sessionId: string, p: ChatProfile) => hub.set({ tools: { ...toolsState(), chats: { ...toolsState().chats, [sessionId]: p } } })

/** The New chat form's Pick tools: the same Jev pick a new chat gets, as chips to toggle before Start; with the folder, its project skills and design references too. */
export async function pickTools(goal: string, folder?: string): Promise<void> {
  const inv = await chatInventory(folder)
  const { profile } = await jevStart(defaultProfile(inv), goal, inv, readPrecedence())
  hub.set({ tools: { ...toolsState(), pick: { goal, folder, profile } } })
}

/** A chat's tools changed in the panel: saved now, used when it is resumed. */
export async function saveChatTools(sessionId: string, p: ChatProfile): Promise<string | undefined> {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) return 'Not a chat id'
  // The chat's own folder, so its project skills and design references survive the save.
  const profile = cleanProfile(p, await chatInventory(hub.get().chats.find(c => c.sessionId === sessionId)?.cwd))
  // Run indefinitely is set by its own command; an edit of the tools keeps it as saved.
  const was = savedProfile(sessionId)
  delete profile.indefinite
  if (was?.indefinite) profile.indefinite = was.indefinite
  if (was?.budget) profile.budget = was.budget
  if (was?.checkBack) profile.checkBack = was.checkBack
  saveProfile(sessionId, profile)
  setChatProfile(sessionId, profile)
  return undefined
}

/** Sent to a chat when Run indefinitely goes on; the mod's Stop block and question denials do the rest. */
export const INDEFINITE_TEXT = 'Run indefinitely is on for this chat. Ask every question you need now, in one AskUserQuestion round; after that you will not be able to ask. Then keep building and checking on your own: audit for bugs, errors, user problems and hard-to-use parts, fix them, add components that would help, run the checks and the risk-assess skill, repeat. Never commit. When nothing is left you can improve, end with the line `Run indefinitely: done`.'

/** Run indefinitely on or off for one chat: the flag lives in its saved profile and in indefinite.json. True when it just went on. */
export async function setIndefinite(sessionId: string, on: boolean): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new Error('Not a chat id')
  if (!on) {
    const rest = clearIndefinite(sessionId)
    if (rest) setChatProfile(sessionId, rest)
    return false
  }
  if (indefiniteOn(sessionId)) return false
  const base = savedProfile(sessionId) ?? (hub.get().installed.length ? defaultProfile(await chatInventory(hub.get().chats.find(c => c.sessionId === sessionId)?.cwd)) : { plugins: {}, skills: {} })
  const profile = { ...base, indefinite: Date.now() }
  saveProfile(sessionId, profile)
  setChatProfile(sessionId, profile)
  syncIndefinite(undefined, undefined, sessionId)
  return true
}

/** Sent to a chat by Refine now. */
export const REFINE_TEXT = 'Run the aar skill now on this chat so far, then carry on.'

/** A chat's saved profile, else the all-on defaults. */
async function baseProfile(sessionId: string): Promise<ChatProfile> {
  return savedProfile(sessionId) ?? (hub.get().installed.length ? defaultProfile(await chatInventory(hub.get().chats.find(c => c.sessionId === sessionId)?.cwd)) : { plugins: {}, skills: {} })
}

/** Saves a changed profile: the file, the chat's state and, for a budget, indefinite.json. */
function commit(sessionId: string, profile: ChatProfile): void {
  saveProfile(sessionId, profile)
  setChatProfile(sessionId, profile)
  syncIndefinite(undefined, undefined, sessionId)
}

const limit = (v: number | null | undefined, max: number) => (typeof v === 'number' && v > 0 ? Math.min(v, max) : undefined)

/** Run indefinitely limits for one chat: a field null clears it, one left out keeps it. maxHours up to a week, maxCostUsd up to 10000. */
export async function setBudget(sessionId: string, b: { maxHours?: number | null; maxCostUsd?: number | null; gate?: string | null }): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new Error('Not a chat id')
  const base = await baseProfile(sessionId)
  const next = { ...base.budget }
  if (b.maxHours !== undefined) { const v = limit(b.maxHours, 168); if (v) next.maxHours = v; else delete next.maxHours }
  if (b.maxCostUsd !== undefined) { const v = limit(b.maxCostUsd, 10_000); if (v) next.maxCostUsd = v; else delete next.maxCostUsd }
  if (b.gate !== undefined) { const v = b.gate?.trim().slice(0, 500); if (v) next.gate = v; else delete next.gate }
  // Codex reports no cost, so a cost cap could never apply.
  if (hub.get().chats.find(c => c.sessionId === sessionId)?.ai === 'codex') delete next.maxCostUsd
  const { budget: _, ...rest } = base
  commit(sessionId, Object.keys(next).length ? { ...rest, budget: next } : rest)
}

/** Check-back on at everyMin (the count starts over), with the Timer's own prompt when given, or off. */
export async function setCheckBack(sessionId: string, everyMin: Every | null, text?: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new Error('Not a chat id')
  if (everyMin !== null && !EVERY.includes(everyMin)) throw new Error('Not a timer interval')
  const { checkBack: _, ...rest } = await baseProfile(sessionId)
  const prompt = text?.trim().slice(0, 500)
  commit(sessionId, everyMin ? { ...rest, checkBack: { everyMin, count: 0, ...(prompt ? { text: prompt } : {}) } } : rest)
}

/** What a Goal loop tells the chat: the Run indefinitely note when it just went on, and the goal when one was given. */
export const loopPrompt = (fresh: boolean, doneWhen?: string) => [fresh ? INDEFINITE_TEXT : '', doneWhen?.trim() ? goalLine(doneWhen) : ''].filter(Boolean).join('\n\n') || undefined

export const AUTOPILOT_TEXT = 'Autopilot is on for this chat. The user is away and will not answer questions. Work in rounds; each Stop starts the next one. Start round 1 now.'
/** at: when the run began, which names its file. */
export const autopilotPrompt = (hours: number | undefined, at: number) => `${AUTOPILOT_TEXT}\n\n${autopilotRound(1, timeLeft({ maxHours: hours }, 0, 0), at)}`

export const chatWorking = (sessionId: string) => hub.get().progress.some(p => p.sessionId === sessionId && p.state === 'working')
  || hub.get().chats.some(c => c.sessionId === sessionId && c.status === 'busy')

/** Goal or Autopilot switched off in the middle of a turn: the item it was on still gets finished. */
export const FINISH_TEXT = 'The loop is off. Finish the item you were on and everything that belongs to it: what it depends on, and what it changed or broke elsewhere. Run the project checks and fix what fails, then stop and start nothing new. If nothing is half done, say so in one line.'

/** One loop for a chat, the others off; answers the text to send it, if any. at: when a new chat's first prompt said its run began. */
export async function setLoop(sessionId: string, loop: LoopPick, at = Date.now()): Promise<string | undefined> {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new Error('Not a chat id')
  if (loop.mode === 'autopilot') {
    const { checkBack, ...base } = await baseProfile(sessionId)
    const running = base.indefinite && base.budget?.autopilot
    const budget = { ...base.budget, autopilot: true as const }
    if (loop.stop) {
      if (!running || budget.stopAt !== undefined) return
      budget.stopAt = Date.now()
      commit(sessionId, { ...base, budget })
      return chatWorking(sessionId) ? undefined : wrapRound('stopped by you', base.indefinite!)
    }
    const now = Date.now(), maxHours = capHours(loop, now, running ? { onAt: base.indefinite!, maxHours: budget.maxHours } : undefined)
    if (maxHours === undefined) delete budget.maxHours
    else budget.maxHours = maxHours
    delete budget.stopAt
    if (running) budget.setAt = now
    else delete budget.setAt
    commit(sessionId, { ...base, indefinite: running ? base.indefinite : at, budget })
    return running ? undefined : autopilotPrompt(loop.hours, at)
  }
  if (loop.mode !== 'goal') await setIndefinite(sessionId, false)
  else {
    const base = savedProfile(sessionId)
    if (base?.budget?.autopilot) {
      const { autopilot, stopAt, setAt, ...budget } = base.budget
      commit(sessionId, { ...base, budget: Object.keys(budget).length ? budget : undefined })
    }
  }
  // Only a set check-back is cleared, so a plain chat does not get a saved profile out of it.
  if (loop.mode === 'timer') await setCheckBack(sessionId, loop.everyMin ?? null, loop.text)
  else if (savedProfile(sessionId)?.checkBack) await setCheckBack(sessionId, null)
  return loop.mode === 'goal' ? loopPrompt(await setIndefinite(sessionId, true), loop.doneWhen) : undefined
}

/** One check-back went out (step 1), or its send failed (step -1: count back, lastAt kept so it waits a full interval). */
export function noteCheckBack(sessionId: string, now = Date.now(), step: 1 | -1 = 1): void {
  const p = savedProfile(sessionId)
  if (p?.checkBack) commit(sessionId, { ...p, checkBack: { ...p.checkBack, count: Math.max(0, p.checkBack.count + step), lastAt: step > 0 ? now : p.checkBack.lastAt } })
}

// The chat's last message reaches progress through its own hook, a moment before or after the end does.
const LAST_WORD_MS = 3_000
/** Keeps the card of a loop that ends now; called before the flag goes, which says when the loop began. */
export function noteLoopEnd(d: { sessionId: string; usage?: string; reason?: string }): void {
  const profile = savedProfile(d.sessionId), chat = hub.get().chats.find(c => c.sessionId === d.sessionId), at = Date.now()
  if (!chat) return
  let saved = false
  const save = () => {
    const end = loopEnd(d, chat, profile, hub.get().progress.find(p => p.sessionId === d.sessionId), at)
    if (!end) return
    try { (saved ? updateLoopEnd : saveLoopEnd)(end); saved = true } catch (err) { log.warn('Loop card not saved:', err) }
    hub.set({ loopEnds: readLoopEnds() })
  }
  save()
  const codex = chat.ai === 'codex', s = hub.get()
  const w = (codex ? s.codexKept : s.limitsKept?.windows)?.find(l => l.kind === (codex ? 'codex_five_hour' : 'five_hour'))
  const addShare = async () => {
    if (!w || chat.nemotron || !profile?.indefinite) return
    // A run that moved to a fresh chat counts the chats before it too.
    const base = chainBase(chat.name), before = base ? Object.entries(readChains()).filter(([, b]) => b === base).map(([id]) => id) : []
    const pct = await usageHistory.limitShare([d.sessionId, ...before], codex ? 'codex' : 'claude', profile.indefinite, at, { percentUsed: w.percentUsed, resetsAt: resetMs(w.resetsAt) })
    if (pct === undefined) return
    updateLoopEnd({ id: `${d.sessionId}-${profile.indefinite}`, limitPct: pct })
    hub.set({ loopEnds: readLoopEnds() })
  }
  setTimeout(() => { save(); addShare().catch(err => log.warn('Loop card has no limit figure:', err)) }, LAST_WORD_MS)
}

/** The mod saw the closing line: the flag goes, here and in the file. */
export function indefiniteDone(sessionId: string): void {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) return
  const rest = clearIndefinite(sessionId)
  if (rest) setChatProfile(sessionId, rest)
}

/** Ends a Codex chat Switchboard started, by closing the terminal tied to its session; false when none is. Called only once the chat is idle. */
export function closeCodexChat(sessionId: string): boolean {
  const t = codexTerm(sessionId)
  codexTerminals.delete(sessionId)
  t?.dispose()
  return !!t
}

// After a window reload the map is empty; the pid memo in terminals.ts still knows the chat's terminal.
const codexTerm = (sessionId: string) => codexTerminals.get(sessionId) ?? tags.ourOf(sessionId)

/** Whether a live terminal is tied to this Codex chat, so the message box can type into it. */
export const codexTied = (sessionId: string) => { const t = codexTerm(sessionId); return !!t && t.exitStatus === undefined }

/** A Codex terminal opened too recently to type into. */
export const codexStarting = (id: string, now: number) => {
  const t = codexTerminals.get(id), run = t && codexRuns.get(t)
  return !!run && now - run.at < CODEX_BOOT_MS
}

const typing = new WeakMap<vscode.Terminal, Promise<void>>()
/** Terminals whose Codex was busy when Switchboard last typed a message, so it may still be queued. */
const queued = new WeakSet<vscode.Terminal>()
const beat = (ms = 150) => new Promise<void>(r => setTimeout(r, ms))
/** One at a time per terminal, or two pastes land in one prompt. */
function inTurn<T>(t: vscode.Terminal, type: () => Promise<T>): Promise<T> {
  const turn = (typing.get(t) ?? Promise.resolve()).then(type)
  typing.set(t, turn.then(() => {}, () => {}))
  return turn
}

/**
 * Types a message into a Codex chat's terminal; the submit key goes a beat later so Codex reads the paste first. Tab, never Enter:
 * both send, but Enter on an open permission prompt approves the command. The last space closes the /command and @file menus, which take Tab;
 * the first one keeps a leading ! from being run as a shell command.
 */
export async function sendToCodex(chat: ChatRow, text: string): Promise<string | undefined> {
  const paste = codexPaste(`${codexText(text)} `)
  if (!paste) return 'the message has control characters in it, so it was not typed into Codex'
  const t = codexTerm(chat.sessionId)
  const problem = await codexReady({ terminal: t, live: chat.live, startedAt: (t && codexRuns.get(t)?.at) ?? 0, now: Date.now() })
  if (problem || !t) return problem
  const p = hub.get().progress.find(x => x.sessionId === chat.sessionId)
  if (p?.ask?.codex) return 'Codex asked for permission: answer that first. If you did, send this again when its command ends'
  return inTurn(t, async () => {
    if (t.exitStatus !== undefined) return 'that Codex chat has quit, so the message was not sent'
    t.show(true)
    t.sendText(paste, false)
    await beat()
    t.sendText('\t', false)
    if (chat.status === 'busy' || p?.state === 'working') queued.add(t)
    await beat()
    return undefined
  })
}

/** Types a message into a container chat's terminal: no host mods run in there, so nothing polls the hub for it. */
export function sendToContainer(chat: ChatRow, text: string): string | undefined {
  // Enter would pick the highlighted answer.
  if (chat.status === 'waiting') return 'that chat has a question open: answer it in its terminal first'
  const paste = codexPaste(text)
  if (!paste) return 'the message has control characters in it, so it was not typed into the chat'
  const t = tags.ourOf(chat.sessionId)
  if (!t || t.exitStatus !== undefined) return `that container chat runs outside this ${editor.name} window; type in its terminal`
  t.show(true)
  t.sendText(paste, false)
  setTimeout(() => t.sendText('\r', false), 150)
  return undefined
}

/** The terminal Esc stops this chat in: Codex and container chats have no mod to ask. */
export const escTerm = (chat: ChatRow) => {
  const t = chat.ai === 'codex' ? codexTerm(chat.sessionId) : tags.ourOf(chat.sessionId)
  return t?.exitStatus === undefined ? t : undefined
}
/** Esc ends the turn there. An idle chat would take it as something else, so only for a working one. */
export const escTurn = (t: vscode.Terminal) => inTurn(t, async () => { queued.delete(t); t.sendText('\x1b', false); await beat(1000) })

/** Opens a listed file inside the chat's folder against the base shown in Changes. */
export async function openDiff(sessionId: string, file: string): Promise<string | undefined> {
  const c = hub.get().changes
  const f = c?.sessionId === sessionId ? c.files.find(x => x.path === file) : undefined
  if (!c || !f || !insideCwd(c.cwd, file)) return 'That file is not in this chat\'s changes'
  // A deleted file has nothing on disk; any other must be a plain file whose real path stays in the folder (no symlinks).
  const real = f.status === 'deleted' ? path.join(c.cwd, file) : await safeFile(c.cwd, file)
  if (!real) return 'That file is a symlink or leads outside the chat\'s folder, so it is not opened'
  const right = vscode.Uri.file(real)
  if (f.status === 'untracked' || f.status === 'added') { await vscode.window.showTextDocument(right, { preview: true }); return undefined }
  type GitApi = { toGitUri(uri: vscode.Uri, ref: string): vscode.Uri; openRepository?(root: vscode.Uri): Promise<unknown> }
  const ext = vscode.extensions.getExtension<{ getAPI(v: 1): GitApi }>('vscode.git')
  const api = (ext?.isActive ? ext.exports : await ext?.activate())?.getAPI(1)
  if (!api) { if (f.status !== 'deleted') await vscode.window.showTextDocument(right, { preview: true }); return api ? undefined : `${editor.name}'s Git extension is off` }
  await api.openRepository?.(vscode.Uri.file(c.cwd))
  const base = c.since?.base ?? 'HEAD'
  const left = api.toGitUri(right, base)
  if (f.status === 'deleted') await vscode.window.showTextDocument(left, { preview: true })
  else await vscode.commands.executeCommand('vscode.diff', left, right, `${file} (${base.slice(0, 7)} vs working tree)`)
  return undefined
}

/** The Code page's open in editor. Secret files are fine here: they open on the user's own Mac. */
export async function openFile(root: string, file: string, line?: number): Promise<string | undefined> {
  const dir = await codeRoot(hub.get(), root)
  if (!dir) return 'That folder is not a known project'
  const p = await codePath(dir, file)
  if (p.file === undefined) return p.problem
  const at = new vscode.Position(Math.max(0, Math.floor(line ?? 1) - 1), 0)
  await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(p.file), line ? { selection: new vscode.Range(at, at) } : {})
  return undefined
}

/** Opens a closed chat's handoff note in the editor; only a note under ~/.claude/handoffs. */
export async function openNote(sessionId: string): Promise<string | undefined> {
  const note = hub.get().archive.find(a => a.sessionId === sessionId)?.note
  const full = note ? path.resolve(note) : ''
  if (!full.startsWith(HANDOFFS + path.sep) || !fs.existsSync(full)) return 'That chat\'s handoff note is gone'
  await vscode.window.showTextDocument(vscode.Uri.file(full), { preview: true })
  return undefined
}

/** Shows the terminal a chat runs in, found by its name; false when none matches. */
export function focusChat(sessionId: string): boolean {
  // Name matching misses chats not started from Switchboard; match by pid (the chat is a child of the terminal's shell) if that matters.
  const name = hub.get().chats.find(c => c.sessionId === sessionId)?.name
  const t = tags.of(sessionId) ?? (name ? vscode.window.terminals.find(x => x.name.endsWith(`: ${name}`)) : undefined)
  // Only a click (Focus chat, a toast's Show) lands here, so this one takes focus; agent-started terminals use show(true).
  t?.show()
  return !!t
}

/** Types a prompt's answer into the chat's terminal, one key at a time; 300ms apart was checked to land. */
/** claim runs once the terminal is known, before any key goes out, so a refused answer leaves the prompt showing; false: a second tap got there first. */
export async function answerInTerminal(pid: number, keys: string[], claim: () => boolean): Promise<string | undefined> {
  const t = await chatTerminal(pid, vscode.window.terminals)
  if (!t) return `that chat runs outside this ${editor.name} window, so answer it in its terminal`
  if (!claim()) return 'that prompt is already answered or gone'
  for (const [i, k] of keys.entries()) {
    if (i) await new Promise(r => setTimeout(r, 300))
    t.sendText(k, false)
  }
  return undefined
}

/** Types a Codex permission answer into the terminal tied to the chat. */
export async function answerInCodex(sessionId: string, keys: string[], claim: () => boolean): Promise<string | undefined> {
  const t = codexTerm(sessionId)
  if (!t || t.exitStatus !== undefined) return `that Codex chat has no terminal in this ${editor.name} window`
  if (!claim()) return 'that prompt is already answered or gone'
  for (const [i, k] of keys.entries()) {
    if (i) await new Promise(r => setTimeout(r, 300))
    t.sendText(k, false)
  }
  // No ends the turn, and Codex puts a queued message back in its box: send it on. Tab on an empty box does nothing.
  if (keys.at(-1) === '\x1b' && queued.delete(t)) void inTurn(t, async () => { await beat(1000); if (t.exitStatus === undefined) t.sendText('\t', false); await beat() })
  return undefined
}

/** Reopens a chat by its id in a new terminal in the chat's folder (known, else folder). prompt: the first message (Claude and Codex). */
export async function resumeChat(sessionId: string, ai: AiId, prompt?: string, folder?: string): Promise<string | undefined> {
  // The id goes into a shell line: only the hex and dashes a session id has.
  if (!/^[0-9a-f-]{8,64}$/i.test(sessionId)) return 'Not a chat id'
  const s = hub.get()
  const cwd = [...s.chats, ...s.starred, ...s.archive].find(c => c.sessionId === sessionId)?.cwd ?? folder
  if (!cwd || !fs.existsSync(cwd)) return 'That chat\'s folder is gone'
  const title = projectName(cwd), name = `${AIS[ai].name}: ${title}`
  if (onCodex(ai)) {
    const chat = s.chats.find(c => c.sessionId === sessionId)
    const model = chat ? chat.nemotron : await savedNemotron(sessionId) ?? keptNemotron(s, sessionId)
    if (ai === 'nemotron' && !model) return 'Could not find the Nemotron model for this chat'
    const t = await codexTerminal(title, cwd, ['resume', sessionId, ...(prompt ? [prompt] : [])], sessionId, undefined, { model })
    if (typeof t === 'string') return t
    t.show(true)
    codexTerminals.set(sessionId, t)
    return undefined
  }
  if (ai === 'hermes') {
    const t = openChatTerminal({ name, cwd }, AIS.hermes.name, sessionId)
    t.show(true)
    t.sendText(typed(AIS.hermes.resumeCommand(sessionId)))
    return undefined
  }
  trustHere(cwd)
  const t = openChatTerminal({ name, cwd, env: { ...chatEnv(cwd), ...heldEnv(cwd, [sessionId]) } }, AIS[ai].name, sessionId)
  t.show(true)
  t.sendText(typed(AIS[ai].resumeCommand(sessionId, myName()) + (prompt ? ` ${shellQuote(prompt, SHELL)}` : '')))
  return undefined
}

/** Runs a live Claude chat again in its own terminal with --resume, its model and effort: after a window reload the old
 * command has no screen copy, so Switchboard's Terminal view stays empty and typing is off; a fresh command has one. */
export async function restartInPlace(t: vscode.Terminal, c: ChatRow): Promise<void> {
  if (!/^[0-9a-f-]{8,64}$/i.test(c.sessionId) || c.pid <= 0) return
  const args = await new Promise<string>(ok => execFile('ps', ['-ww', '-o', 'args=', '-p', String(c.pid)], (err, out) => ok(err ? '' : String(out))))
  // A reused pid is not this chat.
  if (!args.includes(c.sessionId)) return
  try { process.kill(c.pid, 'SIGTERM') } catch { return }
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 250))
    try { process.kill(c.pid, 0) } catch {
      const notes = [myName(), isResearch(c.cwd) ? RESEARCH_NOTE : '', isResearch(c.cwd, WORKBENCH_ROOT) ? WORKBENCH_NOTE : ''].filter(Boolean).join(' ')
      const flags = launchFlags(args).map(([f, v]) => ` ${f} ${shellQuote(v, SHELL)}`).join('')
      t.sendText(typed(AIS.claude.resumeCommand(c.sessionId, notes) + flags))
      return
    }
  }
}

/** A name git does not have yet: the name, then name-2 up to name-9. */
async function freeBranch(cwd: string, name: string): Promise<string> {
  const taken = async (b: string) => (await git(cwd, ['rev-parse', '--verify', '--quiet', `refs/heads/${b}`])).ok
  for (let i = 1; i <= 9; i++) {
    const b = i === 1 ? name : `${name}-${i}`
    if (!(await taken(b))) return b
  }
  return `${name}-${Date.now().toString(36)}`
}

/** The checked-out branch from .git/HEAD, without running git. */
export function headBranch(cwd: string): string | undefined {
  try { return /^ref: refs\/heads\/(.+)$/m.exec(fs.readFileSync(path.join(cwd, '.git', 'HEAD'), 'utf8'))?.[1].trim() } catch { return undefined }
}

/**
 * A full chat's handoff: the note gets a header naming both chats, the old chat is
 * recorded in its chain and archived for History, and a fresh chat named `<origin> vN`
 * starts in the same folder on the note. The old chat is closed by hub-service.ts
 * (Claude) or hub-panel.ts (Codex) once it is safe to.
 */
export async function continueInFreshChat(h: Handoff, workspace: string | undefined): Promise<boolean> {
  if (!inWorkspace(h.cwd, workspace)) return false
  const name = projectName(h.cwd)
  const fresh = nextChainName(h.name, name, h.plan, h.task)
  const base = chainBase(fresh) ?? fresh
  const ai = h.ai ?? 'claude'
  try {
    const note = fs.readFileSync(h.note, 'utf8')
    fs.writeFileSync(h.note, labelNote(stillRunning(note, h.running), {
      n: chainVersion(fresh), base, from: h.name || name, id8: h.sessionId.slice(0, 8), to: fresh,
      branch: h.branch || headBranch(h.cwd) || 'unknown', plan: h.plan ? path.relative(h.cwd, h.plan) : 'none',
    }))
    recordChain(h.sessionId, base)
  } catch (err) { void vscode.window.showWarningMessage(`Could not label the handoff note (${(err as Error).message}).`) }
  if (h.stopping) await setLoop(h.sessionId, { mode: 'autopilot', stop: true }).catch(err => log.warn(`Stop not carried over: ${(err as Error).message}`))
  const text = withPointer(freshPrompt(h.note), rulesState.ready[ai], rulesState.kit)
  const codex = onCodex(ai)
  const nemotron = codex && hub.get().chats.find(c => c.sessionId === h.sessionId)?.nemotron
  // The fresh chat keeps the old one's tool set; one started outside Switchboard gets the defaults.
  const carried = codex ? undefined : savedProfile(h.sessionId)
    ?? (hub.get().installed.length ? defaultProfile(await chatInventory(h.cwd)) : undefined)
  // Always an id for a Claude chat, so a To-do item in progress follows it.
  const freshId = codex ? undefined : crypto.randomUUID()
  // A To-do chat stays off Remote Control in every version of it.
  let settings: string | undefined, off = false
  try { if (freshId) ({ settings, off } = handoffSettings(h.sessionId, freshId, carried)) } catch { /* starts with the user's defaults */ }
  // Run indefinitely moves to the fresh chat: its profile holds the flag now, the old one lets go.
  if (carried?.indefinite && freshId) {
    try { setChatProfile(freshId, carried); syncIndefinite(undefined, undefined, freshId); indefiniteDone(h.sessionId) } catch { /* the flag stays with the old chat */ }
  }
  const system = [settings && carried ? toolsNote(carried) : '', myName(), uiSdkNote(h.cwd) ?? ''].filter(Boolean).join(' ') || undefined
  // The fresh chat runs on the old one's pick; it is not picked again.
  const was = readPick(h.sessionId)
  const kept = was?.ai === ai ? was : undefined
  let fx: { effort?: string; settings?: string } = { settings }
  try { if (!codex) fx = ultracodeFlags({ effort: kept?.effort, ultracode: kept?.ultracode, settings }) } catch { /* starts without ultracode */ }
  const tools = { ...(fx.settings ? { settings: fx.settings } : {}), system }
  const claude = (branch?: string) => newChatCommand({ textFile: messageFile(text), name: fresh, remote: hub.get().rc.atStartup && !off ? fresh : undefined, branch, sessionId: freshId, model: kept?.model, effort: fx.effort, ...tools }, SHELL)
  let command = ''
  try {
    // Codex has no --name and no hook to read the brief from: the brief rides in front, the name lives in the note.
    if (!codex) {
      const branch = h.branch ? await freeBranch(h.cwd, h.branch) : undefined
      try { command = claude(branch) } catch {
        // A branch the shell line cannot carry: the fresh chat starts on the current branch instead, and says so.
        command = claude()
        void vscode.window.showWarningMessage(`${fresh} starts on the current branch; "${h.branch}" is not a usable branch name.`)
      }
    }
  } catch (err) {
    void vscode.window.showWarningMessage(`${(err as Error).message}.`)
    return false
  }
  if (!codex) trustHere(h.cwd)
  const t = codex
    ? await codexTerminal(fresh, h.cwd, [withBrief(hub.get(), h.cwd, text)], undefined, undefined, nemotron ? { model: nemotron } : kept && { model: kept.model, effort: kept.effort })
    : openChatTerminal({ name: `Claude: ${fresh}`, cwd: h.cwd, env: { ...chatEnv(h.cwd), ...heldEnv(h.cwd, [h.sessionId]) } }, 'Claude', freshId)
  if (typeof t === 'string') {
    void vscode.window.showWarningMessage(`${t}.`)
    return false
  }
  t.show(true)
  if (codex) waitForCodex(t, h.cwd, fresh, undefined, undefined, undefined, kept && { ...kept, at: Date.now(), kept: true }, h.sessionId)
  else t.sendText(typed(command))
  // Only now that the fresh chat runs: the old chat moves to History and is closed once the fresh one posts.
  try {
    recordArchive({
      sessionId: h.sessionId, ai, ...(nemotron ? { nemotron } : {}), name: h.name || base, origin: base, version: chainVersion(fresh) - 1, cwd: h.cwd, project: name,
      note: h.note, startedAt: hub.get().progress.find(p => p.sessionId === h.sessionId)?.startedAt, archivedAt: Date.now(),
    })
  } catch (err) { void vscode.window.showWarningMessage(`Could not move the old chat to History (${(err as Error).message}).`) }
  if (kept && freshId) logPick({ ...kept, at: Date.now(), session: freshId, kept: true })
  if (!codex) hub.closeAfterFresh(h.sessionId, h.cwd)
  if (freshId) void moveTodoChat(h.cwd, h.sessionId, freshId).catch(() => {})
  return true
}

/** Refreshes the portable kit from this machine, in a terminal so the result shows. Answers why it could not. */
export function exportKit(root: string): string | undefined {
  const setup = path.join(kitDir(root), 'setup.mjs')
  if (!fs.existsSync(setup)) return `no kit at ${setup}`
  freshTerminal('Kit: export', path.dirname(setup)).sendText(`node "${setup}" --export`)
  return undefined
}

/** Set up: asks for the 21st key (empty skips; noKey: pressed on another device, so not asked), then runs the missing install steps in a terminal. The key rides in the env only. extra: what another computer has (sync.ts), installed too. skip: what was left off here. */
export async function runSetup(ext: string, noKey = false, extra?: Missing, skip?: string[]): Promise<vscode.Terminal | undefined> {
  const key = noKey ? '' : await vscode.window.showInputBox({ title: 'Switchboard setup', prompt: '21st.dev API key for Magic (from 21st.dev/mcp). Leave empty to skip.', password: true, ignoreFocusOut: true })
  if (key === undefined) return undefined
  const own = JSON.parse(fs.readFileSync(path.join(ext, 'kit', 'setup.json'), 'utf8')) as SetupKit
  const kit = extra ? withMissing(own, extra, skip) : own
  const steps = setupSteps(kit, { ...setupState(os.homedir()), key21st: !!key.trim(), modsDir: path.join(ext, 'kit', 'mods'), skillsDir: path.join(ext, 'kit', 'skills'), keys: hub.get().signIns.keys })
  const plan = extra ? BRING_PLAN : setupPlan('setup')
  shareKitWithHermes() // no-op without ~/.hermes
  return startSetup(ext, plan, steps, 'Switchboard setup', key)
}

export function startSetup(ext: string, plan: string, steps: SetupStep[], name: string, key = '') {
  fs.mkdirSync(path.dirname(plan), { recursive: true, mode: 0o700 })
  fs.writeFileSync(plan, JSON.stringify(steps), { mode: 0o600 })
  vscode.window.terminals.find(t => t.name === name)?.dispose()
  const t = vscode.window.createTerminal({ name, cwd: os.homedir(), env: key.trim() ? { [KEY_ENV]: key.trim() } : undefined })
  tags.own(t)
  t.show(true)
  // Same line in sh, cmd and PowerShell.
  t.sendText(`node "${path.join(ext, 'kit', 'setup-run.mjs')}" "${plan}"`)
  return t
}

/** Where the one Remote Control server runs: phone chats start here and can work in any repo under it. */
const RC_ROOT = () => path.join(os.homedir(), 'Documents', 'GitHub')
const RC_TERMINAL = `RC ${RC_NAME}`

/** The machine's one Remote Control server, in its own long-lived terminal, unless the kit's LaunchAgent runs it. */
export async function rcServer(folder: string, on: boolean): Promise<string | undefined> {
  if (folder !== RC_ROOT()) return `Remote Control runs only in ${RC_ROOT()}`
  const open = vscode.window.terminals.find(t => t.name === RC_TERMINAL)
  if (!on) {
    if (!open && await rcRunningNow()) return `the Remote Control server was started by the kit's login item (LaunchAgent com.kenneth.switchboard.rc, or switchboard-rc.vbs in the Windows Startup folder), so turn it off there`
    open?.sendText('\x03', false)
    open?.dispose()
    return undefined
  }
  // The kit's LaunchAgent may already run one outside VS Code; a second would clash with it.
  if (open || await rcRunningNow()) return undefined
  if (!fs.existsSync(RC_ROOT())) return `no ${RC_ROOT()} folder`
  trustHere(RC_ROOT())
  freshTerminal(RC_TERMINAL, RC_ROOT()).sendText(rcServerCommand())
  return undefined
}

export const rcServers = () => [{ folder: RC_ROOT(), name: RC_NAME, on: vscode.window.terminals.some(t => t.name === RC_TERMINAL) || rcRunning() }]

const LOGIN_MS = 5 * 60 * 1000

/** A sign-in's failure or fallback note on its row (aws:<profile>, login:<app>:<id>); no text clears it. */
function rowSet(slot: 'errors' | 'notes', key: string, text?: string): void {
  const si = hub.get().signIns
  const next = rowText(si[slot], key, text)
  if (next) hub.set({ signIns: { ...si, [slot]: next } })
}
export const signInError = (key: string, text?: string) => rowSet('errors', key, text)
const signInNote = (key: string, text?: string) => rowSet('notes', key, text)

/** Chrome's profile folders, and the row note when a pick was skipped for being deleted from Chrome. */
const knownChrome = () => hub.get().signIns.chrome.map(c => c.dir)
function goneNote(gone: string[], dir: string): string | undefined {
  if (!gone.length) return undefined
  const to = dir ? `Chrome: ${hub.get().signIns.chrome.find(c => c.dir === dir)?.name ?? dir}` : 'Chrome, last used profile'
  return `Chrome no longer has ${gone.join(' or ')}, so this opened in ${to}.`
}

/**
 * `aws login --profile <p>` (`aws sso login` for single sign-on) with no stdin, opened in Chrome: the profile's own pick (chrome, else the saved one),
 * else the project's browser, else Chrome's last used profile; a pick Chrome no longer lists is skipped, with a note.
 * Python's webbrowser runs BROWSER, a fixed script; the Chrome folder rides in the env. The own pick is kept per
 * profile, a deleted one dropped. done: called when it ends, signed in or not.
 */
export function awsLogin(profile: string, chrome: string | undefined, done: () => void, project?: string, added = false): string | undefined {
  if (!validProfileName(profile)) return 'Not a profile name'
  const prefs = readPrefs()
  const own = chrome ?? prefs.chrome[profile] ?? ''
  const { dir, gone } = chromeChoice(own, project, knownChrome())
  writePrefs({ ...prefs, chrome: { ...prefs.chrome, [profile]: gone.includes(own) ? '' : own } })
  const key = `aws:${profile}`
  signInError(key)
  signInNote(key, goneNote(gone, dir))
  const env: NodeJS.ProcessEnv = { ...process.env }
  // A script that fails (no Chrome) makes webbrowser fall back to the default browser.
  const script = writeOpenChrome()
  if (script) { env.BROWSER = script; env.SWITCHBOARD_CHROME_PICK = dir }
  const sso = ssoProfile(profile), args = [...(sso ? ['sso'] : []), 'login'], cmd = `aws ${args.join(' ')}`
  const child = spawn(awsBinary(), [...args, '--profile', profile], { stdio: ['ignore', 'pipe', 'pipe'], env, windowsHide: true })
  let out = ''
  const keep = (b: Buffer) => { out = (out + b.toString()).slice(-4000) }
  child.stdout.on('data', keep); child.stderr.on('data', keep)
  const timer = setTimeout(() => child.kill(), LOGIN_MS)
  let ended = false
  child.on('error', err => {
    if (ended) return
    ended = true; clearTimeout(timer); signInError(key, `${cmd} could not start: ${err.message}`); done()
  })
  child.on('close', code => {
    if (ended) return
    ended = true
    clearTimeout(timer)
    if (code === 0) {
      // A just-added profile that signed in as a user already there folds into that one; a re-sign-in only refreshes.
      let kept = profile
      // A throw here (config backup, prefs write) must not skip done(); the sign-in itself worked.
      try {
        const twin = added ? sameLogin(readAwsConfig(), profile) : undefined
        if (twin && !deleteAwsProfile(profile)) kept = twin
        if (kept !== profile) writePrefs(moveProfile(readPrefs(), profile, kept))
        const { [profile]: _gone, ...sessions } = readSessions()
        if (!sso) writeSessions({ ...(kept === profile ? readSessions() : sessions), [kept]: { at: Date.now() } })
      } catch (err) { signInNote(key, `Signed in, but Switchboard could not update its own files: ${(err as Error).message}`) }
      void vscode.window.showInformationMessage(kept === profile ? `Signed in to AWS as ${profile}.` : `Signed in to AWS as ${kept}; ${profile} was the same login, so it was folded into ${kept}.`)
      // The row's name and email follow whoever just signed in.
      void refreshIdentity(kept).catch(() => undefined).finally(done)
      return
    } else {
      const why = code === null ? `No sign-in within ${LOGIN_MS / 60_000} minutes, so ${cmd} was stopped.` : loginError(out) || `${cmd} exited with code ${code}.`
      signInError(key, why)
      void vscode.window.showWarningMessage(`${cmd} --profile ${profile} did not finish: ${why.split('\n').pop()}`)
    }
    done()
  })
  return undefined
}

/** A device sign-in page in the picked Chrome profile, behind the front window (the BROWSER script's -g). */
function openDevice(url: string, dir: string, key: string): void {
  const script = writeOpenChrome()
  const fail = (err: Error | null) => { if (err) signInError(key, `Could not open Chrome: ${err.message}`) }
  if (script) { execFile(script, [url], { timeout: 10_000, env: { ...process.env, SWITCHBOARD_CHROME_PICK: dir } }, fail); return }
  const c = knownChrome().length ? chromeCall(url, dir) : undefined
  if (!c) { void vscode.env.openExternal(vscode.Uri.parse(url)); return }
  execFile(c.cmd, c.args, { timeout: 10_000, windowsHide: true }, fail)
}

/**
 * A CLI web app's login (CLI_APPS, Auth0 now) with no stdin: its device page opens in Chrome as awsLogin picks
 * (own, project, last used). key: the row for notes and errors. done: called when it ends, signed in or not.
 */
export function cliLogin(app: string, own: string | undefined, project: string | undefined, key: string, done: () => void): string | undefined {
  const c = CLI_APPS[app]
  if (!c) return 'that app has no CLI sign-in'
  if (!startCli(app)) { signInNote(key, 'Sign-in already open in Chrome; approve it there or wait for it to time out.'); return undefined }
  const busy = () => hub.set({ signIns: { ...hub.get().signIns, busy: cliBusy() } })
  busy()
  let ended = false
  const finish = () => { if (ended) return; ended = true; endCli(app); busy(); done() }
  const { dir, gone } = chromeChoice(own, project, knownChrome())
  signInError(key)
  signInNote(key, goneNote(gone, dir))
  const script = writeOpenChrome()
  let child: ReturnType<typeof spawn>
  try { child = spawn(cliBinary(c), c.login, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...browserEnv(dir, script), SWITCHBOARD_CHROME_PICK: dir }, windowsHide: true }) } catch (err) { finish(); return `${c.login[0]} could not start: ${(err as Error).message}` }
  let out = '', opened = false
  const keep = (b: Buffer) => {
    out = (out + b.toString()).slice(-8000)
    const url = opened ? undefined : deviceUrl(out)
    if (url) { opened = true; openDevice(url, dir, key) }
  }
  child.stdout?.on('data', keep); child.stderr?.on('data', keep)
  // The kill fires close, which frees the slot.
  const timer = setTimeout(() => child.kill(), LOGIN_MS)
  child.on('error', err => { clearTimeout(timer); signInError(key, `${c.login[0]} could not start: ${err.message}`); finish() })
  child.on('close', code => {
    clearTimeout(timer)
    if (code !== 0) signInError(key, code === null ? `No sign-in within ${LOGIN_MS / 60_000} minutes, so the login was stopped.` : loginError(out) || `login exited with code ${code}.`)
    finish()
  })
  return undefined
}

/** A saved web login's URL in Chrome, picked as awsLogin picks (own, project, last used). key: its row for notes and errors. */
export async function openLogin(url: string, own: string | undefined, project: string | undefined, key?: string): Promise<string | undefined> {
  if (!/^https?:\/\//.test(url)) return 'Not a web address'
  const known = knownChrome()
  const { dir, gone } = chromeChoice(own, project, known)
  const c = known.length ? chromeCall(url, dir) : undefined
  if (key) { signInError(key); signInNote(key, goneNote(gone, dir)) }
  let why: string | undefined
  if (!c) why = await vscode.env.openExternal(vscode.Uri.parse(url)) ? undefined : 'Could not open the browser'
  else why = await new Promise<string | undefined>(resolve => {
    execFile(c.cmd, c.args, { timeout: 10_000, windowsHide: true }, (err, _out, stderr) =>
      resolve(err ? `Could not open Chrome: ${loginError(String(stderr)) || err.message}` : undefined))
  })
  if (key && why) signInError(key, why)
  return why
}
