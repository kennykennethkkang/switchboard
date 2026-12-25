import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { writeJsonAtomic } from '../fs-utils'
import { sharedRun } from './shared-run'

const CACHE_MS = 30_000
const LOW = 4, MB = 2 ** 20
const LOW_KEPT_MS = 5 * 60_000
let cached: { at: number; level: number | undefined } | undefined
let lowAt: number | undefined

/** macOS's own level, or 4 for a raised one once swap passes three quarters of the RAM: on 2026-12-24 it still read 2 while swap grew to 18.9 of 16 GB and took the Mac down. */
export const memoryPressure = (output: string, ram = os.totalmem()): number | undefined => {
  const m = /^([124])(?:\ntotal = .* used = ([\d.,]+)M .*)?$/.exec(output.trim())
  if (!m) return undefined
  const level = Number(m[1]), swap = Number((m[2] ?? '0').replace(',', '.')) * MB
  return level > 1 && swap > ram * 0.75 ? LOW : level
}

/** The computer too busy to answer right after a low reading has not recovered. */
export const keptLow = (level: number | undefined, now: number, low: number | undefined) => level ?? (low !== undefined && now - low < LOW_KEPT_MS ? LOW : undefined)

/** Windows and Linux count reclaimable cache as free, so little left there is real. */
export const freePressure = (free = os.freemem(), total = os.totalmem()) => (free < Math.max(total * 0.06, 512 * MB) ? LOW : 1)

const read = (directory?: string): Promise<number | undefined> =>
  process.platform === 'darwin' ? sharedRun('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level', 'vm.swapusage'], { ttlMs: CACHE_MS, timeoutMs: 800, directory }).then(o => memoryPressure(o))
    : Promise.resolve(freePressure())

export async function readMemoryPressure(directory = path.join(os.homedir(), '.claude', 'switchboard')): Promise<number | undefined> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.level
  const got = await read(directory)
  if (got === LOW) lowAt = Date.now()
  const level = keptLow(got, Date.now(), lowAt)
  cached = { at: Date.now(), level }
  // The usage-meter mod starts no subagent while this is fresh.
  if (level === LOW) try { fs.mkdirSync(directory, { recursive: true }); writeJsonAtomic(path.join(directory, 'memory.json'), { low: true, at: Date.now() }) } catch { /* the mod just does not hold */ }
  return level
}

/** The last reading, for callers that cannot wait on one. */
export const memoryLow = () => cached?.level === LOW && Date.now() - cached.at < 4 * CACHE_MS
