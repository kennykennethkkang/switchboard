import type * as vscode from 'vscode'
import * as fs from 'fs'
import * as net from 'net'
import * as os from 'os'
import * as path from 'path'
import { StringDecoder } from 'string_decoder'
import { fileURLToPath } from 'url'
import { readJsonOr, readNewFileLines, withLock, writeJsonAtomic } from '../fs-utils'
import { copyChanged } from './questions'

const ESC = '\u001b'
const DIM = `${ESC}[2m`
const RESET = `${ESC}[0m`
const RED = `${ESC}[31m`
const POLL_MS = 1000
const QUIET_MS = 30 * 60_000
const CLOSE_MS = 5000
// Hook copies reach every window within milliseconds; a resume comes after the job ended.
const CLAIM_MS = 10_000
const HOLDER_MS = 2000
const CLAIMS = path.join(os.homedir(), '.claude', 'switchboard', 'codex-job-claims.json')
const roles = new Set(['engineer-codex', 'qa-codex'])
const jobs = new Map<string, Job>()

type Job = {
  run: string
  file: string
  terminal: vscode.Terminal
  output: vscode.EventEmitter<string>
  watcher?: fs.FSWatcher
  poll?: NodeJS.Timeout
  /** Codex's own screen, when the run is in codex-screen.py; the tab then shows it instead of the rollout feed. */
  screen?: net.Socket
  quiet: NodeJS.Timeout
  close?: NodeJS.Timeout
  offset: number
  brief: boolean
  cwd?: string
  closed: boolean
  opened: boolean
  pending: string[]
}

const record = (v: unknown): Record<string, any> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, any> : {}
const clean = (text: unknown) => String(text ?? '').replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '').replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
const line = (text: string) => `${text}\r\n`
const durationText = (ms: number) => {
  const secs = Math.max(0, Math.floor(ms / 1000))
  const mins = Math.floor(secs / 60)
  return mins ? `${mins} m ${secs % 60} s` : `${secs} s`
}
const secondsText = (duration: Record<string, any>) => `${((Number(duration.secs) || 0) + (Number(duration.nanos) || 0) / 1e9).toFixed(1)} s`
const pathFrom = (value: unknown) => {
  if (typeof value !== 'string' || !value) return undefined
  try { return value.startsWith('file:') ? fileURLToPath(value) : value } catch { return value }
}

function contentText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map(part => typeof part?.text === 'string' ? part.text : '').join('')
}

function firstUserText(row: Record<string, any>): string | undefined {
  const payload = record(row.payload)
  if (row.type === 'response_item' && payload.role === 'user') {
    const text = contentText(payload.content)
    return text.trimStart().startsWith('<environment_context>') ? undefined : text
  }
  return undefined
}

/** Render one Codex rollout record as terminal lines. */
export function jobLines(rawLine: string, cwd?: string): string[] {
  let row: Record<string, any>
  try { row = record(JSON.parse(rawLine)) } catch { return [] }
  const payload = record(row.payload)
  const brief = firstUserText(row)
  if (brief !== undefined) return brief.split(/\r?\n/).slice(0, 3).map((text, i) => line(`${i ? '        ' : 'brief  '}${clean(text)}`))

  if (row.type !== 'event_msg') return []
  if (payload.type === 'item_completed') {
    const item = record(payload.item)
    if (item.type === 'AgentMessage') {
      const text = Array.isArray(item.content) ? item.content.map((part: Record<string, any>) => part.type === 'Text' ? part.text : '').join('') : ''
      return text ? [line(`codex  ${clean(text)}`)] : []
    }
    if (item.type === 'CommandExecution') {
      const command = Array.isArray(item.command) ? item.command.at(-1) : item.command
      const out = typeof item.aggregated_output === 'string' ? item.aggregated_output.split(/\r?\n/).filter(Boolean).slice(-6) : []
      const exit = Number(item.exit_code) || 0
      const result = `exit ${exit}, ${secondsText(record(item.duration))}`
      return [line(`$ ${clean(command)}`), line(item.status === 'failed' || exit ? `${RED}  failed, ${result}${RESET}` : `  ${result}`), ...out.map((text: string) => line(`${DIM}${clean(text)}${RESET}`))]
    }
    if (item.type === 'FileChange') {
      return Object.entries(record(item.changes)).map(([file, change]) => {
        const kind = record(change).type
        const from = pathFrom(cwd) ?? pathFrom(item.cwd) ?? process.cwd()
        const name = clean(path.relative(from, file))
        if (item.status === 'failed') return line(`${RED}  failed to ${kind === 'add' || kind === 'delete' ? kind : 'edit'} ${name}${RESET}`)
        return line(`  ${kind === 'add' ? 'added' : kind === 'delete' ? 'deleted' : 'edited'} ${name}`)
      })
    }
  }
  if (payload.type === 'task_complete') return [line(`Job done in ${durationText(Number(payload.duration_ms) || 0)}`)]
  return []
}

/** One message to codex-screen.py: a type byte, the body length, the body. */
function screenFrame(kind: 'i' | 'r', body: Buffer): Buffer {
  const head = Buffer.alloc(5)
  head.write(kind)
  head.writeUInt32BE(body.length, 1)
  return Buffer.concat([head, body])
}

const sizeFrame = (d: { columns: number; rows: number }) => {
  const body = Buffer.alloc(4)
  body.writeUInt16BE(d.columns)
  body.writeUInt16BE(d.rows, 2)
  return screenFrame('r', body)
}

/** Every window hears of a run: the first to claim it opens its tab. */
export function claimCodexJob(file: string, run: string, now = Date.now()): boolean {
  return withLock(`${file}.lock`, () => {
    const held = Object.entries(record(readJsonOr(file, {}))).filter(([, at]) => now - Number(at) < CLAIM_MS)
    if (held.some(([key]) => key === run)) return false
    try { writeJsonAtomic(file, Object.fromEntries([...held, [run, now]])) } catch { /* open it anyway */ }
    return true
  })
}

/** The window with the lead chat's terminal claims first and the others wait; with no terminal anywhere, one of them opens the tab. */
export async function winCodexJob(holds: Promise<boolean>, claim: () => boolean, waitMs = HOLDER_MS): Promise<boolean> {
  if (!await holds.catch(() => false)) await new Promise(done => setTimeout(done, waitMs))
  return claim()
}

function closeJob(job: Job): void {
  if (job.closed) return
  job.closed = true
  job.watcher?.close()
  job.screen?.destroy()
  clearInterval(job.poll)
  clearTimeout(job.quiet)
  if (job.close) clearTimeout(job.close)
  job.output.dispose()
  job.terminal.dispose()
  jobs.delete(job.run)
}

function write(job: Job, text: string): void {
  if (job.opened) job.output.fire(text)
  else job.pending.push(text)
}

function closeAfter(job: Job): void {
  clearTimeout(job.close)
  job.close = setTimeout(() => closeJob(job), CLOSE_MS)
}

function finish(job: Job, message: string): void {
  if (job.closed) return
  write(job, line(message))
  closeAfter(job)
}

function touch(job: Job): void {
  clearTimeout(job.quiet)
  job.quiet = setTimeout(() => closeJob(job), QUIET_MS)
}

function read(job: Job, cwd?: string): void {
  const added = readNewFileLines(job.file, job.offset)
  if (!added) return
  job.offset = added.newSize
  touch(job)
  for (const raw of added.lines) {
    try {
      const row = record(JSON.parse(raw))
      if (row.type === 'session_meta') job.cwd = pathFrom(record(row.payload).cwd)
    } catch { /* malformed records have no cwd */ }
    const lines = jobLines(raw, job.cwd ?? cwd)
    const isBrief = lines.some(text => text.startsWith('brief  '))
    if (isBrief && job.brief) continue
    if (isBrief) job.brief = true
    for (const text of lines) write(job, text)
    try {
      const row = record(JSON.parse(raw)), payload = record(row.payload)
      if (row.type === 'event_msg' && payload.type === 'task_complete') closeAfter(job)
    } catch { /* jobLines ignores malformed records */ }
  }
}

async function start(payload: Record<string, unknown>): Promise<void> {
  const run = String(payload.codex_run ?? ''), chatId = String(payload.session_id ?? '')
  const role = String(payload.role_run ?? ''), file = String(payload.transcript_path ?? '')
  const screen = typeof payload.role_screen === 'string' && path.isAbsolute(payload.role_screen) ? payload.role_screen : undefined
  if (!run || !chatId || !file || !roles.has(role)) return
  // codex exec resume: the same rollout keeps its tab, even one about to close; a new screen gets a new tab.
  const old = jobs.get(run)
  if (old?.file === file && !screen && !old.screen) { claimCodexJob(CLAIMS, run); clearTimeout(old.close); old.close = undefined; touch(old); return }
  if (old) closeJob(old)

  const vscode = require('vscode') as typeof import('vscode')
  const hub = require('./hub-service').hub as { get(): { chats: Array<{ sessionId: string; name?: string }> }; holds?: (sessionId: string) => Promise<boolean> }
  const chat = hub.get().chats.find(row => row.sessionId === chatId)
  if (!await winCodexJob(hub.holds?.(chatId) ?? Promise.resolve(false), () => claimCodexJob(CLAIMS, run))) return
  const output = new vscode.EventEmitter<string>()
  // Not "Codex: ": that prefix marks a chat terminal (terminal-tags CHAT_PREFIX).
  const title = `Codex ${role.replace(/-codex$/, '')} · ${(chat?.name ?? chatId).slice(0, 30)}`
  let job: Job
  const pty: vscode.Pseudoterminal = {
    onDidWrite: output.event,
    open: size => {
      job.opened = true
      for (const text of job.pending.splice(0)) output.fire(text)
      if (size) job.screen?.write(sizeFrame(size))
    },
    close: () => closeJob(job),
    handleInput: data => { job.screen?.write(screenFrame('i', Buffer.from(data))) },
    setDimensions: size => { job.screen?.write(sizeFrame(size)) },
  }
  const terminal = vscode.window.createTerminal({ name: title, pty, isTransient: true, iconPath: new vscode.ThemeIcon('terminal') })
  job = { run, file, terminal, output, offset: 0, brief: false, closed: false, opened: false, pending: [], quiet: setTimeout(() => closeJob(job), QUIET_MS) }
  jobs.set(run, job)
  terminal.show(true)
  if (screen) {
    const decoder = new StringDecoder('utf8')
    job.screen = net.createConnection(screen)
    job.screen.on('data', bytes => { touch(job); write(job, decoder.write(bytes)) })
    // The screen keeps its last frame; the tab closes like a finished feed.
    job.screen.on('close', () => closeAfter(job))
    job.screen.on('error', () => { /* close follows */ })
    return
  }
  job.poll = setInterval(() => read(job, vscode.workspace.workspaceFolders?.[0]?.uri.fsPath), POLL_MS)
  const watchDir = path.dirname(file)
  try { job.watcher = fs.watch(watchDir, (_event, name) => { if (!name || String(name) === path.basename(file)) read(job, vscode.workspace.workspaceFolders?.[0]?.uri.fsPath) }) } catch { /* polling waits for the rollout file */ }
  read(job, vscode.workspace.workspaceFolders?.[0]?.uri.fsPath)
}

/** Open and update one terminal for each Codex role run. */
export async function codexJobHook(payload: Record<string, unknown>): Promise<void> {
  const event = String(payload.hook_event_name ?? '')
  const run = String(payload.codex_run ?? '')
  if (event === 'SessionStart') return start(payload)
  const job = jobs.get(run)
  if (!job) return
  touch(job)
  // Codex's own screen shows these; a line written into it would break the frame.
  if (job.screen) return
  if (event === 'PreToolUse' && payload.tool_name === 'Bash') {
    const command = record(payload.tool_input).command
    if (typeof command === 'string') write(job, line(`> running: ${clean(command)}`))
  }
  if (event === 'Stop') finish(job, 'Job stopped')
}

/** Copies codex-screen.py, which the engineer-codex and qa-codex roles run Codex through, to ~/.claude/switchboard. */
export function installCodexScreen(ext: string, home = os.homedir()): void {
  copyChanged(path.join(ext, 'codex'), path.join(home, '.claude', 'switchboard'), ['codex-screen.py'])
  fs.chmodSync(path.join(home, '.claude', 'switchboard', 'codex-screen.py'), 0o755)
}

export function disposeCodexJobs(): void {
  for (const job of [...jobs.values()]) closeJob(job)
}
