// Reads behind the Code page: list, read and search a known folder.
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { flowChatDirs, flowRoots } from './flowmap'
import { FILTERS, OWN_GIT, parseRepoStatus, repoKeys, safeGit, why } from './git'
import type { HubState } from './types'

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

const MAX_FILES = 20_000, MAX_BYTES = 1 << 20, MAX_HITS = 500, PER_FILE = 50, WIDTH = 300

const SECRET_DIR = /(^|\/)(\.(ssh|aws|git|kube|docker|gnupg|azure|gcloud|config\/gcloud)|gh(?=\/hosts\.yml$))\//i
const SECRET_NAME = /^(\.env([._-].*)?|.*\.(env|pem|key|p8|p12|pfx|keystore|jks|ppk|ovpn|secret|tfvars(\.json)?|wallet)|.*\.tfstate|id_(rsa|dsa|ecdsa|ed25519)(_sk)?|\.envrc|\.dev\.vars(\..*)?|\.(npmrc|pypirc|pgpass|htpasswd|git-credentials|s3cfg|boto|terraformrc)|[._]netrc|\.?credentials(\.(json|toml))?|client_secret.*\.json|application_default_credentials\.json|auth\.json|secrets\.(yml|yaml|json|toml)|kubeconfig|wallet\.(dat|json)|.*(service[-_]?account|firebase-adminsdk).*\.json)(\.(bak|backup|old|orig)|~)?$/i
// Data files only: secrets.ts is code, and tokens.json is often a design file.
const DATA = String.raw`\.(json|jsonc|ya?ml|toml|ini|cfg|conf|properties|txt|csv|plist|local)(\.(bak|backup|old|orig)|~)?`
const SECRET_WORD = new RegExp([
  String.raw`^([\w.-]*[._-])?((credentials?|secrets?)([._-][\w.-]*)?|(passwords?|passwd|token|(api)?keys?)(\.[\w.-]*)?)${DATA}$`,
  String.raw`^\.?([\w-]*[._-])?(secrets?|passwords?|passwd|token|vault_pass)$`,
  String.raw`^\.?mcp\.json$|(^|\.)env\.(local|prod|production|dev|development|staging|test)$`,
].join('|'), 'i')
const SECRET_FOLDER = new RegExp(String.raw`(^|/)(\.?secrets/.*${DATA}|\.claude/settings\.local\.json)$`, 'i')
const PLAIN = /(^|[._-])(example|sample|template|schema|public|translation)([._-]|$)/i
const PLAIN_FOLDER = /(^|\/)(\.github\/workflows|locales?|i18n|translations)\//i
/** file: from the project's root, or absolute with the root beside it: a folder above the project says nothing. */
export function isSecretFile(file: string, root = ''): boolean {
  const [p, top] = [file, root].map(x => x.replace(/\\/g, '/')), name = p.slice(p.lastIndexOf('/') + 1)
  const own = top && p.startsWith(`${top}/`) ? p.slice(top.length + 1) : p
  if (SECRET_DIR.test(p)) return true
  if (!PLAIN.test(name) && (SECRET_FOLDER.test(own) || (SECRET_WORD.test(name) && !PLAIN_FOLDER.test(own)))) return true
  return SECRET_NAME.test(name) && !/^(\.env[._-].*(example|sample|template)|(example|sample|template)\.env)$/i.test(name)
}

const real = (p: string) => fs.promises.realpath(p).catch(() => undefined)
const inside = (dir: string, p: string) => p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep)

const dotFolder = (p: string) => p.split(path.sep).join('/').replace(/\/\.claude\/worktrees\/(?=[^./])/g, '/').split('/').some(s => s.startsWith('.'))

/** root's real path when it is a project, a worktree or a chat's folder, and not the home folder, above it or in a dot folder. */
export async function codeRoot(s: HubState, root: string): Promise<string | undefined> {
  if (!path.isAbsolute(root)) return undefined
  const want = await real(root)
  if (!want) return undefined
  const home = await real(os.homedir()) ?? os.homedir()
  if (want === home || inside(want, home) || want === path.parse(want).root || dotFolder(want)) return undefined
  const known = [...flowRoots(s), ...flowChatDirs(s), ...(s.ship ?? []).flatMap(r => [r.id, ...r.trees.map(t => t.id)])]
  for (const k of known) if (path.isAbsolute(k) && await real(k) === want) return want
  return undefined
}

/** The real path of rel under root, or why not. Secret files pass: callers that return text check for themselves. */
export async function codePath(root: string, rel: string): Promise<{ file: string; problem?: undefined } | { problem: string; file?: undefined }> {
  if (!rel || rel.includes('\0') || path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..')) return { problem: 'Not a path inside the folder' }
  const base = await real(root), file = await real(path.join(root, rel))
  if (!base || !file) return { problem: 'No such file' }
  return inside(base, file) ? { file } : { problem: 'That file leads outside the folder' }
}

async function walk(root: string, max: number): Promise<string[]> {
  const out: string[] = [], dirs = ['']
  // Folders count too, so an empty tree cannot walk forever.
  for (let i = 0; i < dirs.length && out.length <= max && i <= max; i++) {
    for (const e of await fs.promises.readdir(path.join(root, dirs[i]), { withFileTypes: true }).catch(() => [])) {
      const rel = dirs[i] ? `${dirs[i]}/${e.name}` : e.name
      if (!e.isDirectory()) out.push(rel)
      else if (e.name !== 'node_modules' && !e.name.startsWith('.')) dirs.push(rel)
    }
  }
  return out
}

/** root's path inside its repo; undefined when git may not read the index here: no repo, a partial clone, or core.worktree points away from root. */
async function repoPrefix(root: string): Promise<string | undefined> {
  const r = await safeGit(root, ['rev-parse', '--show-toplevel', '--show-prefix'])
  if (!r.ok) return undefined
  const [top, prefix] = r.out.split('\n')
  const [t, base] = await Promise.all([real(top), real(root)])
  return t && base && (t === base || inside(t, base)) && !await isPartial(root) ? prefix ?? '' : undefined
}

const repoSets = async (root: string, key: string) => (await repoKeys(root, key))?.length !== 0
// status and diff would run these.
const repoRuns = (root: string) => repoSets(root, `^(${FILTERS})$`)
// Any read of the index can fetch what a partial clone lacks, through a command the repo names.
const isPartial = (root: string) => repoSets(root, '^(extensions\\.partialclone|remote\\..*\\.(promisor|partialclonefilter))$')

export async function codeList(root: string, max = MAX_FILES): Promise<CodeList> {
  const prefix = await repoPrefix(root)
  let paths: string[], changes: CodeChange[] = [], branch: string | undefined, short = false, noStatus: string | undefined
  if (prefix !== undefined) {
    if (await repoRuns(root)) noStatus = OWN_GIT
    const [all, gone, status] = await Promise.all([
      safeGit(root, ['ls-files', '-co', '--exclude-standard', '-z'], 10_000),
      safeGit(root, ['ls-files', '-d', '-z'], 10_000),
      // Submodules are not entered: their configs can name filters too.
      noStatus ? safeGit(root, ['symbolic-ref', '-q', '--short', 'HEAD']) : safeGit(root, ['status', '--porcelain=v2', '--branch', '-z', '-uall', '--ignore-submodules=all', '--', '.'], 10_000),
    ])
    const deleted = new Set(gone.out.split('\0'))
    // Output past git()'s buffer is cut mid name, so the last entry goes.
    const listed = all.out.split('\0').slice(0, -1)
    short = !all.ok
    paths = [...new Set(listed)].filter(p => !p.endsWith('/') && !deleted.has(p))
    const s = parseRepoStatus(noStatus ? '' : status.out), cut = prefix.length
    branch = noStatus ? status.out.trim() || undefined : s.branch
    if (!status.ok && !noStatus) noStatus = why(status)
    changes = s.files.slice(0, max).map(f => ({ path: f.path.slice(cut), status: f.status, ...(f.from ? { from: f.from.slice(cut) } : {}) }))
  } else {
    paths = await walk(root, max)
    if (await isPartial(root)) {
      noStatus = OWN_GIT
      branch = (await safeGit(root, ['symbolic-ref', '-q', '--short', 'HEAD'])).out.trim() || undefined
    }
  }
  paths.sort()
  return { files: paths.slice(0, max).map(p => isSecretFile(p) ? { path: p, secret: true } : { path: p }), changes, ...(branch ? { branch } : {}), ...(noStatus ? { noStatus } : {}), cut: short || paths.length > max }
}

/** What changed in rel since HEAD, from the first @@; undefined when git could not say. */
async function codeDiff(root: string, rel: string): Promise<string | undefined> {
  if (await repoPrefix(root) === undefined || await repoRuns(root)) return undefined
  const r = await safeGit(root, ['-c', 'diff.suppressBlankEmpty=false', '--literal-pathspecs', 'diff', 'HEAD', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', '--ignore-submodules=all', '--', rel])
  if (!r.ok || /^Binary files /m.test(r.out)) return undefined
  const from = r.out.indexOf('\n@@ ')
  return from < 0 ? '' : r.out.slice(from + 1)
}

export async function codeRead(root: string, rel: string): Promise<CodeText> {
  const { file, problem } = await codePath(root, rel)
  if (file === undefined) return { note: problem }
  if (isSecretFile(rel) || isSecretFile(file, await real(root))) return { note: 'This looks like a secret file, so it is not shown here. Open it in the editor.' }
  try {
    const st = await fs.promises.stat(file), meta = { size: st.size, mtime: st.mtimeMs }
    if (!st.isFile()) return { note: st.isDirectory() ? 'That is a folder' : 'Not a regular file' }
    if (st.size > MAX_BYTES) return { ...meta, note: 'Over 1 MB, open it in the editor' }
    const buf = await fs.promises.readFile(file)
    if (buf.subarray(0, 8192).includes(0)) return { ...meta, note: 'A binary file' }
    const text = buf.toString('utf8')
    const diff = await codeDiff(root, rel)
    return { ...meta, text, lines: text ? text.split('\n').length - (text.endsWith('\n') ? 1 : 0) : 0, ...(diff === undefined ? {} : { diff }) }
  } catch (err) {
    return { note: `Could not read it (${(err as NodeJS.ErrnoException).code})` }
  }
}

export async function codeSearch(root: string, q: string, o: CodeOpts = {}): Promise<CodeSearch> {
  if (!q) return { hits: [], cut: false }
  if (q.length > 500 || /[\n\0]/.test(q)) return { hits: [], cut: false, problem: 'Search one line, up to 500 characters' }
  const base = await real(root) ?? root
  const prefix = await repoPrefix(root), repo = prefix !== undefined
  const r = await safeGit(root, ['grep', repo ? '--untracked' : '--no-index', '-n', '--column', '-I', '-z', ...(repo ? ['--full-name'] : []), '--no-color', `--max-count=${PER_FILE + 1}`,
    ...(o.caseSensitive ? [] : ['-i']), ...(o.word ? ['-w'] : []), o.regex ? '-E' : '-F', '-e', q, '--',
    '.', ...(repo ? [] : [':(exclude,glob)**/node_modules/**', ':(exclude,glob)**/.*/**'])], 10_000)
  // Exit 1 with nothing said is no match.
  if (!r.ok && !r.out && !r.timedOut && !r.err.startsWith('Command failed')) return { hits: [], cut: false, problem: why(r) }
  // --full-name gives paths from the repo's top.
  const skip = prefix?.length ?? 0
  const hits: CodeHit[] = [], seen: Record<string, number> = {}
  let cut = !!r.timedOut || (!r.ok && !!r.out)
  const rows = r.out.matchAll(/([^\0]+)\0(\d+)\0(\d+)\0([^\n]*)\n/g)
  for (const [, name, line, byte, full] of rows) {
    const rel = name.slice(skip)
    if (isSecretFile(path.join(base, rel), base)) continue
    seen[rel] = (seen[rel] ?? 0) + 1
    if (seen[rel] > PER_FILE) { cut = true; continue }
    if (hits.length === MAX_HITS) { cut = true; break }
    const col = Buffer.from(full).subarray(0, Number(byte) - 1).toString().length + 1
    const from = Math.max(0, Math.min(col - 101, full.length - WIDTH))
    hits.push({ path: rel, line: Number(line), col, from, text: full.slice(from, from + WIDTH) })
  }
  return { hits, cut }
}

export const UNKNOWN_FOLDER = 'Switchboard does not know this folder'

/** One of the three reads; undefined when the folder is not one Switchboard knows. */
export async function codeGet(s: HubState, root: string, what: 'files' | 'file' | 'search', ask: CodeAsk = {}): Promise<CodeAnswer | undefined> {
  const dir = await codeRoot(s, root)
  if (!dir) return undefined
  if (what === 'files') return { files: await codeList(dir) }
  if (what === 'file') return { file: await codeRead(dir, ask.path ?? '') }
  return { search: await codeSearch(dir, ask.q ?? '', ask) }
}
