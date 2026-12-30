// Pure parts of the Files page (files-page.tsx).
import type { ChatRow, Project, ShipRepo } from './hub-types'
import type { CodeHit, CodeNode, CodeOpts } from './code-view'

export type Root = { path: string; key: string; name: string; group?: string; branch?: string }

/** Projects, each followed by its worktrees. key names a root in a link without the full path. */
export function codeRoots(projects: Project[], ship: ShipRepo[] = []): Root[] {
  const out: Root[] = [], used = new Set<ShipRepo>()
  const trees = (r: ShipRepo, key: string) => r.trees.forEach(t => out.push({ path: t.id, key: `${key}/${t.name}`, name: t.name, group: key, branch: t.branch }))
  for (const p of projects) {
    const repo = ship.find(r => r.id === p.path) ?? ship.find(r => r.name === p.name && !projects.some(x => x.path === r.id))
    if (repo) used.add(repo)
    out.push({ path: p.path, key: p.name, name: p.name, branch: repo?.branch })
    if (repo) trees(repo, p.name)
  }
  for (const r of ship) if (!used.has(r) && r.trees.length) trees(r, r.name)
  return out
}

/** Running chats a message reaches, working in root, the most recent first. */
export function chatsFor(chats: ChatRow[], roots: Root[], root: string, seen: (id: string) => number = () => 0): ChatRow[] {
  const under = (cwd: string, dir: string) => cwd === dir || cwd.startsWith(`${dir}/`)
  // A chat in a worktree belongs to the worktree, not to the checkout around it.
  const inner = roots.filter(r => r.path !== root && under(r.path, root))
  const at = (c: ChatRow) => Math.max(seen(c.sessionId), c.statusAt ?? 0, c.updatedAt ?? 0)
  return chats.filter(c => c.live && c.takes && under(c.cwd, root) && !inner.some(r => under(c.cwd, r.path))).sort((a, b) => at(b) - at(a))
}

/** n: line in the file now; a removed line has none. */
export type Row = { n?: number; text: string; kind?: 'a' | 'r' }

export function fileLines(text: string): string[] {
  const lines = text.split(/\r?\n/)
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

/** The file's lines with a unified diff laid over them: added ones marked, removed ones put back.
 * A hunk that no longer matches the text is left out. */
export function diffRows(lines: string[], diff = ''): Row[] {
  const hunks: { at: number; body: string[] }[] = []
  // No header: a new file, every line of it added.
  if (diff && !/^(@@ |diff )/m.test(diff)) hunks.push({ at: 1, body: [] })
  let inHunk = hunks.length > 0
  for (const l of diff.split('\n')) {
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(l)
    if (h) { hunks.push({ at: Number(h[1]) + (h[2] === '0' ? 1 : 0), body: [] }); inHunk = true }
    else if (l.startsWith('diff ')) inHunk = false
    else if (inHunk && /^[ +-]/.test(l)) hunks[hunks.length - 1].body.push(l.replace(/\r$/, ''))
  }
  const added = new Set<number>(), removed = new Map<number, string[]>()
  for (const { at, body } of hunks) {
    if (!body.filter(l => l[0] !== '-').every((l, i) => lines[at - 1 + i] === l.slice(1))) continue
    let n = at
    for (const l of body) {
      if (l[0] !== '-') { if (l[0] === '+') added.add(n); n++ }
      else { const old = removed.get(n); if (old) old.push(l.slice(1)); else removed.set(n, [l.slice(1)]) }
    }
  }
  const rows: Row[] = []
  const gone = (at: number) => removed.get(at)?.forEach(text => rows.push({ text, kind: 'r' }))
  lines.forEach((text, i) => { gone(i + 1); rows.push({ n: i + 1, text, ...(added.has(i + 1) ? { kind: 'a' as const } : {}) }) })
  gone(lines.length + 1)
  return rows
}

/** First row of each run of changed rows. */
export const changeStarts = (rows: Row[]) => rows.flatMap((r, i) => (r.kind && !rows[i - 1]?.kind ? [i] : []))

export type Mark = { kind: 'a' | 'r'; y: number; h: number; row: number }

/** Changed rows placed on a strip height px tall, joined so a long file stays cheap to draw. */
export function changeMarks(rows: Row[], at: number[], height: number): Mark[] {
  const scale = height / (at[rows.length] || 1), out: Mark[] = [], last: Partial<Record<'a' | 'r', Mark>> = {}
  rows.forEach(({ kind }, row) => {
    if (!kind) return
    const y = Math.floor(at[row] * scale), end = Math.max(y + 3, Math.ceil(at[row + 1] * scale)), m = last[kind]
    if (m && y <= m.y + m.h) m.h = Math.max(m.h, end - m.y)
    else out.push(last[kind] = { kind, y, h: end - y, row })
  })
  return out
}

/** "name:24" asks for a line; ":24" one in the open file. */
export function parseFind(input: string): { name: string; line?: number } {
  const at = /^(.*):(\d*)$/.exec(input)
  return at ? { name: at[1], line: Number(at[2]) || undefined } : { name: input }
}

/** Where each row starts, plus the total height. cols 0: no wrap. */
export function rowOffsets(rows: Row[], rowH: number, cols = 0): number[] {
  const at = [0]
  for (const r of rows) at.push(at[at.length - 1] + rowH * (cols ? Math.max(1, Math.ceil(r.text.length / cols)) : 1))
  return at
}

/** [start, end) of the rows in view, with some spare on both sides. */
export function inView(at: number[], top: number, height: number, spare = 20): [number, number] {
  const find = (y: number) => {
    let lo = 0, hi = at.length - 1
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (at[mid] <= y) lo = mid; else hi = mid - 1 }
    return lo
  }
  return [Math.max(0, find(top) - spare), Math.min(at.length - 1, find(top + height) + 1 + spare)]
}

/** The number line n of old has in now: counted from the end that did not change, else moved as most of the lines around it moved. */
export function lineNow(old: string[], now: string[], n: number): number {
  let top = 0, end = 0
  while (top < Math.min(old.length, now.length) && old[top] === now[top]) top++
  while (end < Math.min(old.length, now.length) - top && old[old.length - 1 - end] === now[now.length - 1 - end]) end++
  const shift = now.length - old.length, i = n - 1
  if (n <= top) return n
  if (n > old.length - end) return n + shift
  const alike = (by: number) => { let hits = 0; for (let k = i - 20; k <= i + 20; k++) if (old[k] !== undefined && old[k] === now[k + by]) hits++; return hits }
  // Text that repeats fits in many places: the change right here, then all of it moved as one, win a tie.
  const moves = new Set(n === top + 1 ? [0, shift] : [shift, 0]), here = new Map<string, number>()
  for (let k = Math.max(0, i - 3); k <= Math.min(old.length - 1, i + 3); k++) if (old[k].trim()) here.set(old[k], k)
  now.forEach((text, k) => { const was = here.get(text); if (was !== undefined) moves.add(k - was) })
  let best = 0, most = -1
  for (const by of moves) { const hits = alike(by); if (hits > most) { best = by; most = hits } }
  return Math.max(1, Math.min(now.length, n + best))
}

export type TreeRow = { node: CodeNode; depth: number }

export function treeRows(nodes: CodeNode[], open: ReadonlySet<string>, depth = 0, out: TreeRow[] = []): TreeRow[] {
  for (const node of nodes) {
    out.push({ node, depth })
    if (node.children && open.has(node.path)) treeRows(node.children, open, depth + 1, out)
  }
  return out
}

export const foldersOf = (path: string) => path.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))

export function groupHits(hits: CodeHit[]): [string, CodeHit[]][] {
  const by = new Map<string, CodeHit[]>()
  for (const h of hits) { const g = by.get(h.path); if (g) g.push(h); else by.set(h.path, [h]) }
  return [...by]
}

/** The match inside a hit's text, or nothing when the pattern cannot be built here. */
export function hitRange(hit: CodeHit, q: string, opts: CodeOpts): [number, number] | undefined {
  try {
    const src = opts.regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(opts.word ? `\\b(?:${src})\\b` : src, opts.caseSensitive ? 'g' : 'gi')
    re.lastIndex = Math.max(0, hit.col - 1 - hit.from)
    const m = re.exec(hit.text)
    return m && m[0] ? [m.index, m.index + m[0].length] : undefined
  } catch {
    return undefined
  }
}

export const sizeText = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`)

/** The files left open in this project, from what the page stored; nothing for another project or a damaged value. */
export function keptTabs(raw: string | null, root: string): { tabs: string[]; path?: string } | undefined {
  try {
    const v = JSON.parse(raw ?? '')
    if (v?.root !== root || !Array.isArray(v.tabs)) return undefined
    const tabs = v.tabs.filter((t: unknown): t is string => typeof t === 'string').slice(-5)
    return { tabs, ...(tabs.includes(v.path) ? { path: v.path } : {}) }
  } catch { return undefined }
}
