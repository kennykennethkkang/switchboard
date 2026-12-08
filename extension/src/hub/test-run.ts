import { spawn } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { redact } from './brain'
import type { TestLiveRun } from './types'

const LIVE = path.join(os.homedir(), '.claude', 'switchboard', 'testing', 'live')
const CROWD = path.join(os.homedir(), '.claude', 'skills', 'crowd-ab', 'scripts', 'crowd-ab.mjs')
const PILOT = path.join(os.homedir(), 'Documents', 'GitHub', 'MiroFish', 'sb-pilot.py')
const TAIL = 12
const KEEP = 8
const LOG_BYTES = 16_000

export type RunAsk = { tool: 'crowd' | 'mirofish'; project: string; goal: string; options: { label: string; text: string }[] }

/** The command for one run: crowd-ab and sb-pilot read the project's Lab profile themselves. */
export function runArgs(ask: RunAsk, dir: string, files: string[], node = process.execPath): { cmd: string; args: string[] } {
  const project = ask.project === '*' ? [] : ['--project', ask.project]
  if (ask.tool === 'crowd') return {
    cmd: node,
    args: [CROWD, '--goal', ask.goal, ...files.flatMap(f => ['--option', `@${f}`]), ...ask.options.flatMap(o => ['--label', o.label]), '--out', dir, ...project],
  }
  // --goal=: argparse would read a goal starting with a dash as a flag
  return { cmd: 'python3', args: [PILOT, ...files, `--goal=${ask.goal}`, '--out', dir, ...project] }
}

/** Last lines a program printed, carriage-return progress folded to its final state; keys it printed are masked, since the run gets them in its env. */
export function tailOf(text: string, n = TAIL): string[] {
  return text.split('\n').map(l => l.split('\r').filter(Boolean).pop() ?? '').map(l => redact(l.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')).replace(/\bAIza[\w-]{30,}/g, '[removed]').trimEnd()).filter(Boolean).slice(-n)
}

/** Why a run cannot start, checked before a load hold so a held run never fails unseen. */
export const runMissing = (tool: RunAsk['tool']) => tool === 'crowd' ? (fs.existsSync(CROWD) ? undefined : 'crowd-ab is not installed: run Set up first.') : (fs.existsSync(PILOT) ? undefined : 'MiroFish is not set up: sb-pilot.py is missing.')

export function startRun(ask: RunAsk, env: Record<string, string> = {}, root = LIVE, now = Date.now()): string {
  const missing = runMissing(ask.tool)
  if (missing) throw new Error(missing)
  const id = `${ask.tool}-${now.toString(36)}`, dir = path.join(root, id)
  fs.mkdirSync(dir, { recursive: true })
  const files = ask.options.map((o, i) => {
    const f = path.join(dir, ask.tool === 'crowd' ? `option-${i + 1}.txt` : `seed-${i + 1}.md`)
    fs.writeFileSync(f, o.text)
    return f
  })
  const { cmd, args } = runArgs(ask, dir, files)
  fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify({ id, tool: ask.tool, project: ask.project, goal: ask.goal, labels: ask.options.map(o => o.label), at: now }))
  // sh writes the exit code once the program ends; the program gets its args as-is, never through a shell string
  const child = spawn('/bin/sh', ['-c', '"$@" > "$0/run.log" 2>&1; echo $? > "$0/exit"', dir, cmd, ...args], {
    cwd: dir, detached: true, stdio: 'ignore',
    env: { ...process.env, ...env, ELECTRON_RUN_AS_NODE: '1', PATH: ['/opt/homebrew/bin', '/usr/local/bin', process.env.PATH ?? ''].join(path.delimiter) },
  })
  if (child.pid) fs.writeFileSync(path.join(dir, 'pid'), String(child.pid))
  child.unref()
  return id
}

const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
// the end of a log only: a chatty program must not slow the 2 s tick
const tailFile = (file: string) => {
  const fd = fs.openSync(file, 'r')
  try {
    const size = fs.fstatSync(fd).size, n = Math.min(size, LOG_BYTES), buf = Buffer.alloc(n)
    fs.readSync(fd, buf, 0, n, size - n)
    return buf.toString('utf8')
  } finally { fs.closeSync(fd) }
}

export function stopRun(id: string, root = LIVE): void {
  const dir = path.join(root, path.basename(id))
  if (fs.existsSync(path.join(dir, 'exit'))) return
  let pid = 0
  try { pid = Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8')) } catch { /* no pid file */ }
  // a finished run's pid may belong to someone else by now
  if (!(pid > 1) || !alive(pid)) throw new Error('That run is not running.')
  try { process.kill(-pid, 'SIGTERM') } catch { /* already gone */ }
  fs.writeFileSync(path.join(dir, 'exit'), 'stopped')
}


/** Runs started from Live, newest first, each with the last lines its program printed. */
export function readRuns(root = LIVE): TestLiveRun[] {
  let ids: string[] = []
  // ids end in the start time in base 36, so the newest are known before any file is read
  try { ids = fs.readdirSync(root).sort((a, b) => parseInt(b.split('-').pop() ?? '', 36) - parseInt(a.split('-').pop() ?? '', 36)).slice(0, KEEP * 2) } catch { return [] }
  const runs: TestLiveRun[] = []
  for (const id of ids) {
    const dir = path.join(root, id)
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(dir, 'run.json'), 'utf8')) as Omit<TestLiveRun, 'tail' | 'state'>
      const read = (f: string) => { try { return fs.readFileSync(path.join(dir, f), 'utf8') } catch { return undefined } }
      const exit = read('exit')?.trim(), pid = Number(read('pid'))
      const state: TestLiveRun['state'] = exit === undefined ? (pid > 1 && !alive(pid) ? 'lost' : 'running') : exit === 'stopped' ? 'stopped' : exit === '0' ? 'done' : 'failed'
      runs.push({ ...meta, state, ...(exit && /^\d+$/.test(exit) ? { code: Number(exit) } : {}), tail: tailOf((() => { try { return tailFile(path.join(dir, 'run.log')) } catch { return '' } })()) })
    } catch { /* half-written run folder */ }
  }
  return runs.sort((a, b) => b.at - a.at).slice(0, KEEP)
}
