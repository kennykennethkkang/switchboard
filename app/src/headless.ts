/**
 * No editor window live: the app's own hub (the relay's hook server answers /hub/*) keeps chats,
 * projects and to-do lists current, and starts new chats in tmux or Terminal.app. Called by server.ts.
 */
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { execFile } from 'child_process'
import { hub } from '../../extension/src/hub/hub-service'
import { chatProject, claimTree } from '../../extension/src/hub/git'
import { isNemotron } from '../../extension/src/hub/nemotron'
import { AIS, readAis } from '../../extension/src/hub/ais'
import { projectFolders } from '../../extension/src/hub/local'
import { mergeProjects, newChatCommand, projectName, shellQuote, ultracodeFlags } from '../../extension/src/hub/projects'
import { loadTodos, todoFolders } from '../../extension/src/hub/todo'
import type { WebviewToExtensionMessage } from '../../extension/src/protocol'
import { ensureHookScript } from '../../extension/src/discovery'

const REPO_ROOTS = [path.join(os.homedir(), 'Documents', 'GitHub')]
const TICK_MS = 3000
const PROJECTS_MS = 60_000

const tmuxBin = () => ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux'].find(p => fs.existsSync(p))

/** argv that runs command in folder without taking focus: a detached tmux session, else a Terminal window. */
export function chatSpawn(folder: string, command: string, tmux: string | undefined, name: string): { cmd: string; args: string[] } {
  if (process.platform === 'win32') return { cmd: 'powershell.exe', args: ['-NoExit', '-Command', `Set-Location -LiteralPath ${shellQuote(folder, 'powershell')}; ${command}`] }
  // -i too: claude and codex are usually put on PATH in .zshrc.
  if (tmux) return { cmd: tmux, args: ['new-session', '-d', '-s', name, '-c', folder, process.env.SHELL || '/bin/zsh', '-lic', command] }
  const as = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  // do script without activate: the window opens behind whatever has focus.
  return { cmd: 'osascript', args: ['-e', `tell application "Terminal" to do script "${as(`cd ${shellQuote(folder, 'posix')} && ${command}`)}"`] }
}

type Start = Extract<WebviewToExtensionMessage, { type: 'hub-new-chat' }>
type Run = (cmd: string, args: string[]) => void | Promise<void>
const runDetached: Run = (cmd, args) => new Promise<void>((resolve, reject) => {
  const child = execFile(cmd, args, err => err ? reject(new Error(`${cmd} failed (${err.code ?? 'launch error'})`)) : resolve())
  // PowerShell stays open for the chat. tmux and osascript exit after launching it.
  if (process.platform === 'win32') child.once('spawn', resolve)
})

/** hub-new-chat with no editor: true when started, else why not. */
export function newChatHeadless(m: Omit<Start, 'type' | 'remote' | 'ai'> & { remote?: boolean; ai?: string }, run: Run = runDetached, tmux = tmuxBin()): true | string | Promise<true | string> {
  if (!m.path || m.repo) return 'Open an editor window to create or clone a repo.'
  // A single turn carries Smart select's learning record too.
  const mode = m.loop?.mode ?? m.smartLoop?.final ?? m.smartLoop?.pick
  const needs = mode && mode !== 'turn' ? 'a loop' : m.worktree ? 'a worktree' : m.branch ? 'a new branch'
    : m.container ? 'a container' : m.waitOn?.length ? 'a wait for another chat' : m.group ? 'a group'
    : m.workbench ? 'Workbench' : m.research ? 'research' : m.tools ? 'custom tools' : undefined
  if (needs) return `Open an editor window to start a chat with ${needs}.`
  const folder = chatProject(m.path, hub.get().projects)
  if (!hub.get().projects.some(p => p.path === folder)) return `${folder} is not in the project list`
  const ai = m.ai ?? 'claude'
  if (ai === 'nemotron' || (ai === 'codex' && isNemotron(m.model))) return 'Open an editor window to start a Nemotron chat.'
  if (ai !== 'claude' && ai !== 'codex') return `Open an editor window to start a ${ai} chat.`
  const name = projectName(folder)
  const shell = process.platform === 'win32' ? 'powershell' : 'posix'
  const { text, model, effort, advisor, ultracode } = m
  const command = ai === 'claude'
    ? (shell === 'powershell' ? "$env:CLAUDE_CODE_ENABLE_TODO_TOOLS='1'; " : 'CLAUDE_CODE_ENABLE_TODO_TOOLS=1 ') + newChatCommand({ text, name, model, advisor, remote: m.remote ? name : undefined, ...ultracodeFlags({ effort, ultracode }) }, shell)
    : AIS.codex.startCommand({ text, model, effort }, shell)
  const s = chatSpawn((folder === m.path ? undefined : claimTree(m.path)) ?? folder, command, tmux, `sb-${name.replace(/[^\w-]/g, '-')}-${Date.now().toString(36)}`)
  const started = run(s.cmd, s.args)
  return started instanceof Promise ? started.then(() => true as const, err => `Could not start the chat (${err.message})`) : true
}

/** Polls while no editor window is live; returns the stopper. */
export function startHeadless(workspace: string, editorLive: () => Promise<boolean>): () => void {
  // The installed hook.js may predate the app fallback; an editor rewrites it the same way.
  try { ensureHookScript() } catch (err) { console.log(`Hook script not updated: ${(err as Error).message}`) }
  let projectsAt = 0
  const refreshProjects = async () => {
    projectsAt = Date.now()
    const { repos, claude } = await projectFolders(REPO_ROOTS)
    hub.set({ projects: mergeProjects(repos, claude, workspace) })
  }
  hub.runner = async c => {
    if (c.type !== 'hub-new-chat') return 'Open an editor window with Switchboard for that.'
    const m = c as Start
    // Before the first scan lands, or a repo made since.
    const { projects } = hub.get()
    if (m.path && !projects.some(p => p.path === chatProject(m.path, projects))) await refreshProjects()
    return newChatHeadless(m)
  }
  let busy = false
  const tick = async () => {
    if (busy) return
    busy = true
    try {
      if (await editorLive()) return
      const { chats, ais } = await readAis()
      hub.set({ chats: chats.map(c => ({ ...c, project: projectName(c.cwd), takes: hub.takes(c, false) })), ais })
      if (Date.now() - projectsAt >= PROJECTS_MS) await refreshProjects()
      await loadTodos(todoFolders(workspace))
    } catch (err) {
      console.log(`Hub refresh failed: ${(err as Error).message}`)
    } finally { busy = false }
  }
  void tick()
  const t = setInterval(() => void tick(), TICK_MS)
  return () => clearInterval(t)
}
