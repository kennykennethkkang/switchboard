/**
 * The Code page's data, as extension/src/hub/code-files.ts reads it (same shapes), and how to get it:
 * the panel's code-get in VS Code, else the app's /hub/code/* proxy.
 */
import { vscodeBridge } from './vscode-bridge'
import { downReason } from './hub-remote'

export type CodeFile = { path: string; secret?: boolean }
export type CodeChange = { path: string; status: string; from?: string }
/** noStatus: why changes were not read. */
export type CodeList = { files: CodeFile[]; changes: CodeChange[]; branch?: string; noStatus?: string; cut: boolean }
/** text, or note saying why there is none. diff: hunks against HEAD, left out when git could not say. */
export type CodeText = { text?: string; size?: number; mtime?: number; lines?: number; note?: string; diff?: string }
/** col: 1-based in the whole line. from: where text starts in the line. */
export type CodeHit = { path: string; line: number; col: number; from: number; text: string }
export type CodeSearch = { hits: CodeHit[]; cut: boolean; problem?: string }
export type CodeOpts = { caseSensitive?: boolean; word?: boolean; regex?: boolean }
export type CodeAsk = CodeOpts & { path?: string; q?: string }
export type CodeAnswer = { files?: CodeList; file?: CodeText; search?: CodeSearch; problem?: string }

async function load<K extends 'files' | 'file' | 'search'>(root: string, what: K, ask: CodeAsk, f: typeof fetch): Promise<NonNullable<CodeAnswer[K]> | null | string> {
  if (vscodeBridge?.isVSCode) return vscodeBridge.code(root, what, ask).then(a => a.problem ?? a[what] ?? null)
  const q = new URLSearchParams({ root })
  if (ask.path !== undefined) q.set('path', ask.path)
  if (ask.q !== undefined) q.set('q', ask.q)
  if (ask.caseSensitive) q.set('case', '1')
  if (ask.word) q.set('word', '1')
  if (ask.regex) q.set('regex', '1')
  try {
    const r = await f(`/hub/code/${what}?${q}`, { headers: { 'X-Switchboard': '1' }, cache: 'no-store' })
    return r.ok ? ((await r.json()) as NonNullable<CodeAnswer[K]>) : r.status === 404 ? null : (r.status === 400 && await r.text()) || downReason(r.status)
  } catch {
    return downReason(undefined)
  }
}

/** null: no answer for this. A string: why it could not be read. */
export const loadFiles = (root: string, f: typeof fetch = fetch) => load(root, 'files', {}, f)
export const loadFile = (root: string, path: string, f: typeof fetch = fetch) => load(root, 'file', { path }, f)
export const searchCode = (root: string, q: string, opts: CodeOpts = {}, f: typeof fetch = fetch) => load(root, 'search', { q, ...opts }, f)

/** A folder has children. */
export type CodeNode = { name: string; path: string; secret?: boolean; children?: CodeNode[] }

export function treeOf(files: CodeFile[]): CodeNode[] {
  const top: CodeNode[] = [], dirs = new Map<string, CodeNode[]>([['', top]])
  const inDir = (dir: string): CodeNode[] => {
    let kids = dirs.get(dir)
    if (!kids) {
      const cut = dir.lastIndexOf('/')
      dirs.set(dir, kids = [])
      inDir(dir.slice(0, Math.max(cut, 0))).push({ name: dir.slice(cut + 1), path: dir, children: kids })
    }
    return kids
  }
  for (const f of files) {
    const cut = f.path.lastIndexOf('/')
    inDir(f.path.slice(0, Math.max(cut, 0))).push({ name: f.path.slice(cut + 1), path: f.path, ...(f.secret ? { secret: true } : {}) })
  }
  for (const kids of dirs.values()) kids.sort((a, b) => Number(!a.children) - Number(!b.children) || a.name.localeCompare(b.name))
  return top
}

/** ranges: [start, end) in path. */
export type QuickMatch = { path: string; score: number; ranges: [number, number][] }

const startsWord = (s: string, i: number) => i === 0 || /[\/\-_. ]/.test(s[i - 1]) || (/[a-z0-9]/.test(s[i - 1]) && /[A-Z]/.test(s[i]))

/** The query's letters in order from `from`, taking a word start over an earlier middle letter. */
function match(path: string, lower: string, q: string, from: number): { score: number; at: number[] } | undefined {
  const at: number[] = []
  let i = from, score = 0
  for (let k = 0; k < q.length; k++) {
    let hit = lower.indexOf(q[k], i)
    if (hit < 0) return undefined
    const run = at.length && hit === at[at.length - 1] + 1
    if (!run && !startsWord(path, hit)) {
      // Jump ahead to a word start only if the rest still fits after it.
      for (let j = lower.indexOf(q[k], hit + 1); j >= 0; j = lower.indexOf(q[k], j + 1)) {
        if (!startsWord(path, j)) continue
        let rest = j
        for (let m = k + 1; m < q.length && rest >= 0; m++) rest = lower.indexOf(q[m], rest + 1)
        if (rest >= 0) hit = j
        break
      }
    }
    score += at.length && hit === at[at.length - 1] + 1 ? 5 : startsWord(path, hit) ? 4 : 1
    at.push(hit)
    i = hit + 1
  }
  return { score, at }
}

export function quickOpen(files: (CodeFile | string)[], query: string, limit = 50): QuickMatch[] {
  const q = query.replace(/\s+/g, '').toLowerCase()
  const out: QuickMatch[] = []
  for (const f of files) {
    const path = typeof f === 'string' ? f : f.path, lower = path.toLowerCase()
    if (!q) { out.push({ path, score: 0, ranges: [] }); if (out.length === limit) break; continue }
    const name = path.lastIndexOf('/') + 1
    const inName = match(path, lower, q, name), m = inName ?? match(path, lower, q, 0)
    if (!m) continue
    const ranges: [number, number][] = []
    for (const i of m.at) if (ranges.length && ranges[ranges.length - 1][1] === i) ranges[ranges.length - 1][1]++; else ranges.push([i, i + 1])
    // Shorter paths win a tie.
    out.push({ path, score: m.score + (inName ? 100 : 0) - path.length / 1000, ranges })
  }
  return q ? out.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, limit) : out
}

/** The message sent to a chat about picked lines. */
export function noteForLines(path: string, from: number, to: number, text: string, note: string): string {
  let fence = '```'
  while (text.includes(fence)) fence += '`'
  const where = from === to ? `line ${from}` : `lines ${from}-${to}`
  const block = `${path} ${where}:\n${fence}${langOf(path)}\n${text.replace(/\n$/, '')}\n${fence}`
  return note.trim() ? `${note.trim()}\n\n${block}` : block
}

export type Lang = 'ts' | 'tsx' | 'js' | 'jsx' | 'json' | 'css' | 'html' | 'md' | 'py' | 'sh' | 'yaml' | 'toml' | 'go' | 'rust' | 'swift' | 'java' | 'c' | 'cpp' | 'sql' | ''

const EXT: Record<string, Lang> = {
  ts: 'ts', mts: 'ts', cts: 'ts', tsx: 'tsx', js: 'js', mjs: 'js', cjs: 'js', jsx: 'jsx', json: 'json', jsonc: 'json', css: 'css', scss: 'css',
  html: 'html', htm: 'html', svg: 'html', xml: 'html', md: 'md', mdx: 'md', py: 'py', sh: 'sh', bash: 'sh', zsh: 'sh', zshrc: 'sh', bashrc: 'sh',
  yaml: 'yaml', yml: 'yaml', toml: 'toml', go: 'go', rs: 'rust', swift: 'swift', java: 'java', kt: 'java', c: 'c', h: 'c', m: 'c',
  cc: 'cpp', cpp: 'cpp', hpp: 'cpp', sql: 'sql',
}

export const langOf = (path: string): Lang => {
  const name = path.slice(path.lastIndexOf('/') + 1), dot = name.lastIndexOf('.')
  return dot < 0 ? '' : EXT[name.slice(dot + 1).toLowerCase()] ?? ''
}
