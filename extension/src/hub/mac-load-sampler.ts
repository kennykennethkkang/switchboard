/**
 * The looks behind mac-load.ts: ps, each process's ended children through proc_pid_rusage (macOS), heat, memory and the cores in use.
 * One window looks (every 15 s while a chat works, else every 60 s) and writes ~/.claude/switchboard/load/load.json; the others read it.
 */
import { execFile } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { readJsonOr, tryLock, writeJsonAtomic } from '../fs-utils'
import { codexRoots, type CodexPid } from './ais'
import { foldLoad, GAP_MS, lookDue, parseRows, sortRows, usedSince, withKids, withResults, type LoadFile, type Look, type Row } from './mac-load'
import { sharedRun } from './shared-run'
import type { ChatProgress, ChatRow, LoadJob, MacLoad } from './types'

const TICK_MS = 5000
const mac = process.platform === 'darwin'

const run = (file: string, args: string[], timeout: number) => new Promise<string>((resolve, reject) =>
  execFile(file, args, { timeout, maxBuffer: 32 << 20, env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } }, (err, out) => (err ? reject(err) : resolve(String(out)))))

// Heat first, then per pid the bytes of rusage_info_v2 from ri_user_time to ri_child_system_time.
const READ = 'ObjC.import("Foundation");ObjC.bindFunction("proc_pid_rusage",["int",["int","int","void *"]]);function run(pids){'
  + 'const d=$.NSMutableData.dataWithLength(512),r=$.NSMakeRange(16,96),out=[$.NSProcessInfo.processInfo.thermalState];'
  + 'for(const p of pids)if($.proc_pid_rusage(+p,2,d.mutableBytes)===0)out.push(p+" "+ObjC.unwrap(d.subdataWithRange(r).base64EncodedStringWithOptions(0)));return out.join("\\n")}'

/** What READ printed. ticks: per second of the processor's clock. */
export function parseKids(out: string, ticks: number): { heat?: number; read: Map<number, [number, number]> } {
  const [heat, ...lines] = out.trim().split('\n')
  return { ...(/^[0-3]$/.test(heat) ? { heat: Number(heat) } : {}), read: new Map(lines.map(l => {
    const [pid, b64] = l.split(' '), b = Buffer.from(b64, 'base64'), sum = (at: number) => Number(b.readBigUInt64LE(at) + b.readBigUInt64LE(at + 8)) / ticks
    return [Number(pid), [sum(0), sum(80)]]
  })) }
}

/** kern.memorystatus_level, vm.swapusage and hw.tbfrequency, one per line. */
export function parseMemory(out: string): { memFree?: number; swapUsed?: number; ticks: number } {
  const [free, swap = '', ticks] = out.trim().split('\n'), used = /used = ([\d.,]+)M/.exec(swap)?.[1]
  return { ...(/^\d+$/.test(free) ? { memFree: Number(free) } : {}), ...(used ? { swapUsed: Math.round(Number(used.replace(',', '.')) * 2 ** 20) } : {}), ticks: Number(ticks) || (process.arch === 'arm64' ? 24e6 : 1e9) }
}

type Cpu = { idle: number; total: number }
const cpuNow = (): Cpu => os.cpus().reduce((n, { times }) => ({ idle: n.idle + times.idle, total: n.total + Object.values(times).reduce((a, b) => a + b, 0) }), { idle: 0, total: 0 })

let last: { at: number; rows: Row[]; cpu: Cpu; kids: boolean } | undefined
/** What changed since the last look; undefined the first time and after a sleep, with nothing near enough to compare. */
async function look(chats: ChatRow[], jobs: LoadJob[], codex: CodexPid[] = []): Promise<Look | undefined> {
  // shortcut: Windows shows totals only, since its ps has no -o; read Win32_Process there when someone needs it.
  const listed = process.platform === 'win32' ? [] : parseRows(await run('ps', ['-A', '-o', 'pid=,ppid=,uid=,rss=,time=,lstart=,command='], 10_000))
  const memory = mac ? parseMemory(await sharedRun('sysctl', ['-n', 'kern.memorystatus_level', 'vm.swapusage', 'hw.tbfrequency'], { ttlMs: 10_000, timeoutMs: 3000 }).catch(() => '')) : undefined
  const me = process.getuid?.(), asked = new Set(mac ? listed.filter(r => r.uid === me && !/^(?:\/System\/|\/usr\/libexec\/|\()/.test(r.command)).map(r => r.pid) : [])
  // The clock goes with the counters read next, however late their answer is picked up.
  const at = Date.now(), cpu = cpuNow()
  const kids = mac ? await run('osascript', ['-l', 'JavaScript', '-e', READ, ...[...asked].map(String)], 20_000).then(out => parseKids(out, memory!.ticks), () => undefined) : undefined
  const rows = kids ? withKids(listed, asked, kids.read) : listed, was = last
  last = { at, rows, cpu, kids: !!kids }
  // With the children's time in one look only, hours of it would land on this one.
  if (!was || was.kids !== last.kids || at - was.at > GAP_MS || at - was.at < 1000 || cpu.total <= was.cpu.total) return undefined
  const sec = (at - was.at) / 1000, used = new Map([...usedSince(was.rows, rows)].map(([pid, u]) => [pid, { own: u.own / sec, quick: u.quick / sec }]))
  const busy = Math.round(os.cpus().length * (1 - (cpu.idle - was.cpu.idle) / (cpu.total - was.cpu.total)) * 100) / 100
  const { by, ...sorted } = sortRows(rows, codexRoots(chats, codex, rows), used, jobs), rest = Math.round((busy - Object.values(by).reduce((a, b) => a + b, 0)) * 100) / 100
  return {
    at, busy, load: Math.round(os.loadavg()[0] * 10) / 10, ...(kids?.heat !== undefined ? { heat: kids.heat } : {}), ...(mac ? (memory!.memFree !== undefined ? { memFree: memory!.memFree } : {}) : { memFree: Math.round((os.freemem() / os.totalmem()) * 100) }),
    ...(memory?.swapUsed !== undefined ? { swapUsed: memory.swapUsed } : {}), ...(listed.length ? {} : { blind: true as const }), ...sorted, by: { ...by, ...(rest > 0.05 ? { rest } : {}) },
  }
}

const FILE = path.join(os.homedir(), '.claude', 'switchboard', 'load', 'load.json')
/** The shared file, or undefined when it is missing, broken or from another version. */
export function readLoad(file = FILE): LoadFile | undefined {
  const f = readJsonOr(file) as LoadFile | undefined, l = f?.load, has = (x: unknown) => !!x && typeof x === 'object'
  const lists = has(l) && [l!.jobs, l!.past, l!.hour].every(a => Array.isArray(a) && a.every(has)) && [l!.by, l!.chats, l!.names, f!.usual].every(has)
  return lists && l!.hour.every(p => has(p.by) && has(p.chats)) && [...l!.jobs, ...l!.past].every(j => typeof j.name === 'string' && typeof j.kind === 'string') ? f : undefined
}

/** Looks when it is this window's turn, else reads what another one wrote. */
export function watchLoad(get: () => { chats: ChatRow[]; progress: ChatProgress[] }, set: (load: MacLoad) => void, o: { file?: string; look?: typeof look; codex?: () => CodexPid[] | undefined } = {}): { tick: () => Promise<void>; dispose: () => void } {
  const file = o.file ?? FILE
  let busy = false, seen: number | undefined, wrote: number | undefined
  const stamp = () => { try { return fs.statSync(file).mtimeMs } catch { return undefined } }
  const tick = async () => {
    if (busy) return
    busy = true
    try {
      const { chats, progress } = get(), at = stamp()
      const release = lookDue(at, at !== undefined && at === wrote, progress.some(p => p.state === 'working'), Date.now()) ? tryLock(`${file}.lock`, 60_000) : undefined
      if (release) try {
        const was = readLoad(file), l = await (o.look ?? look)(chats, was?.load.jobs ?? [], o.codex?.())
        if (l) {
          const next = foldLoad(was, l, { cores: os.cpus().length, ram: os.totalmem() })
          writeJsonAtomic(file, { ...next, load: withResults(next.load, progress, chats) })
          wrote = stamp()
        }
      } finally { release() }
      const now = stamp()
      if (now === undefined || now === seen) return
      seen = now
      const f = readLoad(file)
      if (f) set(f.load)
    } finally { busy = false }
  }
  const t = setInterval(() => { void tick().catch(() => { /* the next tick looks again */ }) }, TICK_MS)
  return { tick, dispose: () => clearInterval(t) }
}
