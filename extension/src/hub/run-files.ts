import { spawn } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import { redact } from './brain'
import type { TestLiveRun } from './types'

const TAIL = 12
const LOG_BYTES = 16_000
export const runPath = () => ['/opt/homebrew/bin', '/usr/local/bin', process.env.PATH ?? ''].join(path.delimiter)
export const runEnv = (env: Record<string, string> = {}) => ({ ...process.env, ...env, ELECTRON_RUN_AS_NODE: '1', PATH: runPath() })

/** Last lines a program printed, carriage-return progress folded to its final state; keys it printed are masked, since the run gets them in its env. */
export function tailOf(text: string, n = TAIL): string[] {
  return text.split('\n').map(l => l.split('\r').filter(Boolean).pop() ?? '').map(l => redact(l.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')).replace(/\bAIza[\w-]{30,}/g, '[removed]').trimEnd()).filter(Boolean).slice(-n)
}

export function spawnRun(dir: string, cwd: string, cmd: string, args: string[], env: Record<string, string> = {}): void {
  // sh writes the exit code once the program ends; the program gets its args as-is, never through a shell string
  const child = spawn('/bin/sh', ['-c', '"$@" > "$0/run.log" 2>&1; echo $? > "$0/exit"', dir, cmd, ...args], {
    cwd, detached: true, stdio: 'ignore',
    env: runEnv(env),
  })
  if (child.pid) fs.writeFileSync(path.join(dir, 'pid'), String(child.pid))
  child.on('error', () => {
    try { fs.writeFileSync(path.join(dir, 'exit'), '1') } catch { /* run folder gone */ }
  })
  child.unref()
}

export const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
// the end of a log only: a chatty program must not slow the 2 s tick
export const tailFile = (file: string) => {
  const fd = fs.openSync(file, 'r')
  try {
    const size = fs.fstatSync(fd).size, n = Math.min(size, LOG_BYTES), buf = Buffer.alloc(n)
    fs.readSync(fd, buf, 0, n, size - n)
    return buf.toString('utf8')
  } finally { fs.closeSync(fd) }
}

export function runStatus(dir: string, missingPid: 'running' | 'lost' = 'running') {
  const read = (f: string) => { try { return fs.readFileSync(path.join(dir, f), 'utf8') } catch { return undefined } }
  const exit = read('exit')?.trim(), pid = Number(read('pid'))
  const live = exit === undefined && pid > 1 ? (alive(pid) ? 'running' : 'lost') : missingPid
  const state: TestLiveRun['state'] = exit === undefined ? live : exit === 'stopped' ? 'stopped' : exit === '0' ? 'done' : 'failed'
  let tail: string[] = []
  try { tail = tailOf(tailFile(path.join(dir, 'run.log'))) } catch { /* no output yet */ }
  return { state, ...(exit && /^\d+$/.test(exit) ? { code: Number(exit) } : {}), tail }
}
