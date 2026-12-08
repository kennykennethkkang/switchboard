import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const KEEP = 5

/**
 * Claude's up-arrow list is kept per folder, so a new worktree chat starts with none. Copies the last KEEP prompts sent in this
 * project (its main checkout or any of its worktrees) under the worktree's path, oldest first. Answers how many it copied.
 */
export function seedHistory(project: string, wt: string, file = path.join(os.homedir(), '.claude', 'history.jsonl')): number {
  let text: string
  try { text = fs.readFileSync(file, 'utf8') } catch { return 0 }
  const trees = path.join(project, '.claude', 'worktrees') + path.sep
  const seen = new Set<string>(), picked: Record<string, unknown>[] = []
  for (const line of text.trimEnd().split('\n').reverse()) {
    if (picked.length >= KEEP) break
    let e: Record<string, unknown>
    try { e = JSON.parse(line) } catch { continue }
    const p = e.project, d = e.display
    if (typeof p !== 'string' || (p !== project && !p.startsWith(trees)) || typeof d !== 'string' || seen.has(d)) continue
    seen.add(d)
    picked.push(e)
  }
  const gap = text && !text.endsWith('\n') ? '\n' : ''
  if (picked.length) fs.appendFileSync(file, gap + picked.reverse().map(e => JSON.stringify({ ...e, project: wt }) + '\n').join(''))
  return picked.length
}
