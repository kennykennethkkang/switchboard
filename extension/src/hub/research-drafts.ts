import * as fs from 'fs'
import * as path from 'path'
import type { HubState } from './types'

type ResearchDraft = NonNullable<HubState['researchDrafts']>[number]
const SESSION = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i
const RECENT_MS = 2 * 60 * 60_000
const PRUNE_MS = 6 * 60 * 60_000
const TEXT_MAX = 60_000

/** One session's draft, or undefined when missing, a symlink, not a uuid name or older than RECENT_MS. */
export function readDraft(dir: string, sessionId: string, now = Date.now()): ResearchDraft | undefined {
  if (!SESSION.test(sessionId)) return undefined
  try {
    // O_NOFOLLOW: a symlink fails the open itself; read at most what the cap can use.
    const file = path.join(dir, `${sessionId}.md`)
    // Windows has no O_NOFOLLOW, so check the link itself first there.
    if (!fs.constants.O_NOFOLLOW && !fs.lstatSync(file).isFile()) return undefined
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
    try {
      const stat = fs.fstatSync(fd)
      if (!stat.isFile() || now - stat.mtimeMs > RECENT_MS) return undefined
      const buf = Buffer.alloc(Math.min(stat.size, TEXT_MAX * 4))
      const n = fs.readSync(fd, buf, 0, buf.length, 0)
      return { sessionId, text: buf.toString('utf8', 0, n).slice(0, TEXT_MAX), at: stat.mtimeMs }
    } finally { fs.closeSync(fd) }
  } catch { return undefined }
}

export function listDrafts(dir: string, now = Date.now()): ResearchDraft[] {
  let names: string[]
  try { names = fs.readdirSync(dir) } catch { return [] }
  return names.filter(n => n.endsWith('.md')).flatMap(n => readDraft(dir, n.slice(0, -3), now) ?? []).sort((a, b) => b.at - a.at)
}

export function removeDraft(dir: string, sessionId: string): boolean {
  if (!SESSION.test(sessionId)) return false
  try {
    const file = path.join(dir, `${sessionId}.md`)
    if (!fs.lstatSync(file).isFile()) return false
    fs.unlinkSync(file)
    return true
  } catch { return false }
}

export function pruneDrafts(dir: string, now = Date.now()): void {
  let names: string[]
  try { names = fs.readdirSync(dir) } catch { return }
  for (const name of names) {
    if (!name.endsWith('.md') || !SESSION.test(name.slice(0, -3))) continue
    const file = path.join(dir, name)
    try {
      const stat = fs.lstatSync(file)
      if (stat.isFile() && now - stat.mtimeMs > PRUNE_MS) fs.unlinkSync(file)
    } catch { continue }
  }
}
