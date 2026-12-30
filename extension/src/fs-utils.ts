import { randomUUID } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'

/** Read up to `length` bytes at `offset`; shorter if the file is shorter. */
export function readFileBytes(filePath: string, offset: number, length: number): Buffer {
  const fd = fs.openSync(filePath, 'r')
  try {
    const buffer = Buffer.alloc(length)
    return buffer.subarray(0, fs.readSync(fd, buffer, 0, length, offset))
  } finally {
    fs.closeSync(fd)
  }
}

/** Decode only up to the last newline. `used` is that byte count, so a
 *  half-written line (and any split multi-byte char) waits for the next read. */
export function completeLines(buf: Buffer): { lines: string[]; used: number } {
  const used = buf.lastIndexOf(0x0a) + 1
  return { lines: buf.toString('utf-8', 0, used).split(/\r?\n/).filter(Boolean), used }
}

/**
 * Read complete lines appended to a file since `lastSize` bytes.
 * newSize stops after the last newline, so a partial line is read again whole
 * next time. Null when no complete line is new. Truncation resets to 0.
 */
export function readNewFileLines(
  filePath: string,
  lastSize: number,
): { lines: string[]; newSize: number } | null {
  let stat: fs.Stats
  try {
    stat = fs.statSync(filePath)
  } catch { return null /* expected if file was removed */ }

  if (stat.size < lastSize) {
    // File was truncated
    return { lines: [], newSize: 0 }
  }
  if (stat.size <= lastSize) {
    return null
  }

  const { lines, used } = completeLines(readFileBytes(filePath, lastSize, stat.size - lastSize))
  if (used === 0) return null
  return { lines, newSize: lastSize + used }
}

/** c:\ and C:\ as one spelling, so a path used as a key does not split by who reported it. */
export const upperDrive = (p: string) => p.replace(/^[a-z]:/, d => d.toUpperCase())

/** Case-fold a path string for comparison on Windows, where the filesystem is
 *  case-insensitive and tools disagree on drive-letter case (VS Code reports
 *  `c:\...`, Claude Code and most shells report `C:\...`). Identity elsewhere. */
export function foldPathCase(p: string): string {
  return process.platform === 'win32' ? p.toLowerCase() : p
}

/** A lock file every window sees; the release, or undefined while another holder's is younger than staleMs (a crashed one's is taken over). */
export function tryLock(lock: string, staleMs = 60_000, now = Date.now()): (() => void) | undefined {
  // pid plus a nonce: two locks in one process are still told apart on release.
  const me = `${process.pid}:${randomUUID()}`
  const drop = (f: string) => { try { fs.rmSync(f, { force: true }) } catch { /* another program holds it */ } }
  // A disk that fills halfway leaves an empty file, which would read as a holder's.
  const take = () => { try { fs.writeFileSync(lock, me, { flag: 'wx' }); return true } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOSPC') drop(lock); return false } }
  const stale = (f: string, ms: number) => { try { return now - fs.statSync(f).mtimeMs >= ms } catch { return false } }
  try { fs.mkdirSync(path.dirname(lock), { recursive: true }) } catch { return undefined }
  if (!take()) {
    if (!stale(lock, staleMs)) return undefined
    // One contender at a time clears a stale file. The gate is a lock too, so one left by a crash is taken over the same way.
    const gate = tryLock(`${lock}.takeover`, 10_000)
    if (!gate) return undefined
    try {
      // Read again under the gate: only a stale file goes, never one a contender made since.
      if (stale(lock, staleMs)) {
        // Moved first, then read once more: a stall here can outlast the gate, and a new holder's file goes back.
        const old = `${lock}.${process.pid}.old`
        try { fs.renameSync(lock, old) } catch { return undefined }
        if (!stale(old, staleMs)) { try { fs.renameSync(old, lock) } catch { /* its holder ends without it */ } return undefined }
        drop(old)
      }
      if (!take()) return undefined
    } finally { gate() }
  }
  return () => { try { if (fs.readFileSync(lock, 'utf8') === me) fs.rmSync(lock) } catch { /* gone already */ } }
}

const nap = new Int32Array(new SharedArrayBuffer(4))

/** A short read-modify-write under lock, waiting up to waitMs for another window's.
 * Past that it runs unlocked, so a stuck holder never blocks the write; a lost update is the ceiling. */
export function withLock<T>(lock: string, fn: () => T, waitMs = 100): T {
  const until = Date.now() + waitMs
  // Holds last milliseconds, so a 2 s old lock is a crashed window's; the wait blocks the host, keep it short.
  let release = tryLock(lock, 2_000)
  while (!release && Date.now() < until) { Atomics.wait(nap, 0, 0, 10); release = tryLock(lock, 2_000) }
  try { return fn() } finally { release?.() }
}

/** Saves a shared map file from several windows: under lock, rereads it, keeps keys this window never saw, then writes mine.
 * seen is the keys this window last loaded or saved (kept current here): one missing from mine was removed on purpose, and
 * one of mine missing from the file was removed by another window, so it is dropped, not written back; those keys are returned. */
export function saveMerged(file: string, mine: Record<string, unknown>, seen: Set<string>): string[] {
  return withLock(`${file}.lock`, () => {
    const disk = readJsonOr(file, {}) as Record<string, unknown>
    const theirs = isRecord(disk) ? disk : {}
    const dropped = Object.keys(mine).filter(k => seen.has(k) && !(k in theirs))
    const out = Object.fromEntries(Object.entries(theirs).filter(([k]) => !seen.has(k)))
    for (const [k, v] of Object.entries(mine)) if (!dropped.includes(k)) out[k] = v
    writeJsonAtomic(file, out)
    seen.clear()
    for (const k of Object.keys(mine)) if (!dropped.includes(k)) seen.add(k)
    return dropped
  })
}

/** Parsed JSON from file, or fallback when it is missing or broken. */
export function readJsonOr(file: string, fallback?: unknown): unknown {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}

/** Moves tmp over file. Windows refuses while another program has file open: there it waits up to 0.1 s, then moves the old file aside. */
export function replaceFile(tmp: string, file: string): void {
  if (process.platform !== 'win32') return fs.renameSync(tmp, file)
  let held: unknown
  for (let i = 0; i < 10; i++) {
    try { return fs.renameSync(tmp, file) } catch (err) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes((err as NodeJS.ErrnoException).code ?? '')) throw err
      held = err
    }
    Atomics.wait(nap, 0, 0, 10)
  }
  if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) throw held
  const aside = `${file}.${randomUUID()}.old`
  fs.renameSync(file, aside)
  try { fs.renameSync(tmp, file) } catch (err) { fs.renameSync(aside, file); throw err }
  try { fs.rmSync(aside) } catch { /* its reader still holds it */ }
}

/** Write JSON via temp file + rename so a crash mid-write can't truncate the file. */
export function writeJsonAtomic(target: string, value: unknown): void {
  // Write through a symlink (dotfiles) and keep the mode, or rename replaces both; a new file is owner-only
  let filePath = target
  let mode = 0o600
  try { filePath = fs.realpathSync(target); mode = fs.statSync(filePath).mode & 0o777 } catch { /* new file */ }
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmpPath = `${filePath}.${process.pid}.tmp`
  fs.writeFileSync(tmpPath, JSON.stringify(value, null, 2) + '\n', { mode })
  fs.chmodSync(tmpPath, mode)
  replaceFile(tmpPath, filePath)
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object'
}
