import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { redact } from './redact'
import { alive, runStatus, spawnRun } from './run-files'
import { noteSent } from './sent'
import type { SentTo } from './sent-kinds'
export { tailOf } from './run-files'
import type { TestLiveRun } from './types'

const LIVE = path.join(os.homedir(), '.claude', 'switchboard', 'testing', 'live')
const CROWD = path.join(os.homedir(), '.claude', 'skills', 'crowd-ab', 'scripts', 'crowd-ab.mjs')
const PILOT = path.join(os.homedir(), 'Documents', 'GitHub', 'MiroFish', 'sb-pilot.py')
const KEEP = 8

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
  spawnRun(dir, dir, cmd, args, env)
  return id
}

/** Starts a run he asked for, keys cut out, and notes it for each place its texts go. local: Local models only is on; a crowd's panel asks Claude either way. */
export function sendRun(ask: RunAsk, local: boolean, env: Record<string, string> = {}, root = LIVE): string {
  const cut = { ...ask, goal: redact(ask.goal), options: ask.options.map(o => ({ label: redact(o.label), text: redact(o.text) })) }, id = startRun(cut, env, root)
  const text = [cut.goal, ...cut.options.map(o => `${o.label}:\n${o.text}`)].join('\n\n'), project = ask.project === '*' ? undefined : path.basename(ask.project)
  const to: SentTo[] = ask.tool === 'crowd' ? ['claude'] : []
  if (!local) to.push(ask.tool === 'crowd' ? 'jev' : 'router')
  for (const t of to) noteSent({ kind: 'lab', to: t, project, text })
  return id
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
      runs.push({ ...meta, ...runStatus(dir) })
    } catch { /* half-written run folder */ }
  }
  return runs.sort((a, b) => b.at - a.at).slice(0, KEEP)
}
