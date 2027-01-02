/** Sync of memory, the vault and prefs through a private repo: pure planning plus the 3-way run. No vscode here. */
import { execFile } from 'child_process'
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { promisify } from 'util'
import { writeJsonAtomic } from '../fs-utils'

const run = promisify(execFile)
const MAX_BYTES = 5 * 1024 * 1024
const sha = (b: Buffer | string) => createHash('sha1').update(b).digest('hex')

/** github.com/owner/repo, lowercased, from an https or ssh remote; the folder name when there is none. */
export function projectKey(remote: string | undefined, folder: string): string {
  const m = remote?.trim().match(/^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^/:]+)[/:](.+?)(?:\.git)?\/?$/i)
  const key = m ? `${m[1]}/${m[2]}` : path.basename(folder)
  return key.toLowerCase().replace(/[^a-z0-9._/-]/g, '_').split('/').filter(p => p && p !== '..' && p !== '.').join('/')
}

const SECRET = /(^|\/)(\.env[^/]*|[^/]*\.(pem|key|p12|secret)|id_[^/]*|\.npmrc|\.netrc|keys\.json|logins\.json|vapid\.json|push\.json|aws-identity\.json|aws-sessions\.json|credentials[^/]*\.json|credentials)$/i
/** Notes (.md) are never skipped for their name. */
export const isSecret = (rel: string) => !/\.md$/i.test(rel) && SECRET.test(rel)

const NOT_ON_WINDOWS = /[<>:"|?*\\\x00-\x1f]|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i
/** False for a name Windows cannot hold: git there refuses the whole checkout over one. */
export const portable = (rel: string) => !rel.split('/').some(s => NOT_ON_WINDOWS.test(s))
// latin1 keeps the other bytes; a zero byte is UTF-16 or not text.
export const toLf = (b: Buffer) => (b.includes('\r\n') && !b.includes(0) ? Buffer.from(b.toString('latin1').replace(/\r\n/g, '\n'), 'latin1') : b)
/** Text travels with LF: an editor on Windows may save CRLF, and a merge would then see every line as changed. */
const lf = (rel: string, b: Buffer) => (/\.(md|json|jsonl|txt|csv|html|css|js|mjs|ts|py|sh|toml|ya?ml)$/i.test(rel) ? toLf(b) : b)
/** Is this the content of that hash, whatever its line ends? Versions up to 0.21.316 kept hashes of CRLF copies on Windows. */
const isOf = (b: Buffer, hash: string) => {
  if (sha(b) === hash) return true
  const unix = toLf(b)
  return (unix !== b && sha(unix) === hash) || (!b.includes(0) && b.includes(10) && sha(Buffer.from(unix.toString('latin1').replace(/\n/g, '\r\n'), 'latin1')) === hash)
}

export type Act = 'none' | 'push' | 'pull' | 'removeLocal' | 'removeRepo' | 'merge' | 'remoteWins'
/** Hashes of the base (last synced), local and repo copy; undefined is absent. md: union-merge, else the repo copy wins. */
export function decide(base: string | undefined, l: string | undefined, r: string | undefined, md: boolean): Act {
  if (l === r) return 'none'
  const both: Act = md ? 'merge' : 'remoteWins'
  // No base: first sight of the file, nothing is deleted.
  if (base === undefined) return l === undefined ? 'pull' : r === undefined ? 'push' : both
  if (l === base) return r === undefined ? 'removeLocal' : 'pull'
  if (r === base) return l === undefined ? 'removeRepo' : 'push'
  // Both moved: a delete loses to an edit.
  return l === undefined ? 'pull' : r === undefined ? 'push' : both
}

export type KeyedKind = 'top' | 'company' | 'ideas'
/** Rewrites absolute-path keys of a prefs json; names with no entry in map stay. */
export function rekey(kind: KeyedKind, text: string, map: (k: string) => string): string {
  try {
    const j = JSON.parse(text)
    if (kind === 'ideas') return Array.isArray(j) ? JSON.stringify(j.map(i => typeof i?.project === 'string' ? { ...i, project: map(i.project) } : i), null, 2) + '\n' : text
    // Two names that map to one key: the first takes it, the rest stay as they are.
    const swap = (o: Record<string, unknown>) => {
      const out: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(o)) {
        const n = map(k)
        out[n !== k && (n in out || Object.prototype.hasOwnProperty.call(o, n)) ? k : n] = v
      }
      return out
    }
    const out = kind === 'top' ? swap(j) : { ...j, ...(j.advancedMode && typeof j.advancedMode === 'object' ? { advancedMode: swap(j.advancedMode) } : {}) }
    return JSON.stringify(out, null, 2) + '\n'
  } catch { return text }
}

/** A settings file cut short by a crash: it must not travel. */
const broken = (b: Buffer, kind?: KeyedKind) => { try { const j = JSON.parse(b.toString('utf8')); return kind === 'ideas' ? !Array.isArray(j) : j === null } catch { return true } }

type Idea = { id: string; updatedAt?: number; local?: true }
/** Two computers' ideas as one list: of one edited on both the later edit, with the local mark of either, and none that one side deleted and the other left alone or only marked. base '' for none. */
function allIdeas(repo: string, here: string, base: string): string {
  const unmarked = (i?: Idea) => i && JSON.stringify({ ...i, local: undefined })
  const by = (t: string) => new Map((JSON.parse(t) as Idea[]).map(i => [i.id, i]))
  const r = by(repo), l = by(here), had = by(base || '[]')
  const all = [...new Set([...r.keys(), ...l.keys()])].flatMap(id => {
    const a = r.get(id), b = l.get(id)
    if (a && b) return [{ ...((b.updatedAt ?? 0) > (a.updatedAt ?? 0) ? b : a), ...(a.local || b.local ? { local: true as const } : {}) }]
    return unmarked(a ?? b) === unmarked(had.get(id)) ? [] : [(a ?? b)!]
  })
  return JSON.stringify(all, null, 2) + '\n'
}

/** Opens or closes a code block; one opened and closed on its line does neither. */
const FENCE = /^\s*(```|~~~)(?!.*\1)/m
/** Two computers' design rounds: every entry whole under its own heading, where a line by line merge can mix two. One deleted on one side and left alone on the other stays deleted. */
function joinRounds(repo: string, here: string, base: string): string {
  const by = (t: string) => {
    const m = new Map<string, string>()
    let h = '', code = false
    for (const s of t.trimEnd().split('\n')) {
      if (FENCE.test(s)) code = !code
      if (!code && s.startsWith('## ')) h = s.trim()
      m.set(h, m.has(h) ? `${m.get(h)}\n${s}` : s)
    }
    return new Map([...m].map(([k, v]) => [k, v.trimEnd()] as const).filter(([, v]) => v))
  }
  const r = by(repo), l = by(here), had = by(base)
  return [...new Set([...(l.has('') ? [''] : []), ...r.keys(), ...l.keys()])].flatMap(h => {
    const a = r.get(h), b = l.get(h), was = had.get(h)
    if (a === undefined || b === undefined) return (a ?? b) === was ? [] : [(a ?? b)!]
    if (a === b || b === was) return [a]
    if (a === was) return [b]
    // Two new rounds of one name; one that holds the other came from a run whose push failed. shortcut: with a code block both stay whole, so each edit on both sides doubles the entry; merge by block if it shows up.
    if ((was === undefined && h) || FENCE.test(`${a}\n${b}`)) return a.includes(b) ? [a] : b.includes(a) ? [b] : [a, b]
    const [A, B, W] = [a, b, was ?? ''].map(t => new Set(t.split('\n')))
    return [[...a.split('\n').filter(s => !s.trim() || B.has(s) || !W.has(s)), ...b.split('\n').filter(s => s.trim() && !A.has(s) && !W.has(s))].join('\n')]
  }).join('\n\n') + '\n'
}

const offList = (v: unknown) => new Set(typeof v === 'string' ? v.split(',').filter(Boolean) : [])
/** Two computers' switches, each by itself: one the repo's side left alone takes this computer's. base '' for a first sync, where one at its default counts as left alone.
 * sentOff holds many switches: a kind turned off on either side stays off, until one that had it turns it on. */
function joinSwitches(repo: string, here: string, base: string, defaults: Record<string, unknown>): string {
  const r = JSON.parse(repo), l = JSON.parse(here), was = base ? JSON.parse(base) : undefined
  const left = (k: string) => JSON.stringify(r[k]) === JSON.stringify(was ? was[k] : defaults[k] ?? null)
  const all = { ...r, ...Object.fromEntries(Object.entries(l).filter(([k]) => (!was && !(k in r)) || left(k))) }
  if (r.sentOff && l.sentOff || was?.sentOff) {
    const a = offList(r.sentOff), b = offList(l.sentOff), had = offList(was?.sentOff)
    all.sentOff = [...new Set([...a, ...b])].filter(k => (a.has(k) && b.has(k)) || !had.has(k)).sort().join()
  }
  return JSON.stringify(all, null, 2) + '\n'
}

/** own: made on this computer, so it is only ever sent. send: what may leave this computer; undefined holds the file back. */
export type Local = { abs: string; root: string; keyed?: KeyedKind; own?: boolean; send?: (text: string) => string | undefined; /** The repo's and this computer's copy as one; base '' for a first sync. */ join?: (repo: string, here: string, base: string) => string }
export type Mapping = { list(): Map<string, Local>; resolve(rel: string): Local | undefined; toKey(p: string): string; toPath(k: string): string; /** key -> memory dir, notes/key -> .switchboard and when it was made: a project deleted and cloned again has a new one, which was never in step */ dirs: Record<string, string> }
export type MapInput = { projects: { path: string; remote?: string }[]; claudeProjects: string; vault: string; sbDir: string; jev?: string; /** The research library; sbDir/research when unset. */ research?: string; /** Workbench's change records, those of other computers in elsewhere; send: the part that travels, undefined for one that holds a secret. */ adjustments?: { dir: string; elsewhere: string; send: (text: string) => string | undefined }; /** Skill folders of ~/.claude/skills; kit: those Set up installs, in lower case, left out, as are tests: a made-up key in one would hold it back. */ skills?: { dir: string; kit: string[]; keyless: (text: string, file: string) => boolean }; /** False for a project's change note or design rounds with a key in it; unset, none travel. */ notes?: (text: string, file: string) => boolean; /** False for a text that holds a key. */ keyless?: (text: string) => boolean; /** Of the switches in controls.json. */ defaults?: Record<string, unknown>; /** The computers' records (devices.ts), id being this one's. */ devices?: { dir: string; id: string } }

const PLAIN = ['claude-settings.json', 'groups.json', 'smart-learned.json', 'vocab.json', 'testing/profiles.json']
const RESEARCH_STATE = new Set(['.folders.json', '.asks.json', '.seen.json', '.claims', '.trash'])
const hidden = (rel: string) => rel.split(/[\\/]/).some(s => s.startsWith('.'))
/** Reports and their state only: research chats also leave PDFs and pages in the library. */
const researchFile = (f: string) => { const top = f.split('/')[0]; return RESEARCH_STATE.has(top) ? !hidden(f.slice(1)) : !hidden(f) && /^[^/]+\/(?!index\.md$)[^/]+\.md$/.test(f) }
const KEYED: Record<string, KeyedKind> = { 'colors.json': 'top', 'todo-sync.json': 'top', 'company.json': 'company', 'controls.json': 'company', 'ideas.json': 'ideas' }
// Typed by hand, so a pasted key is checked for.
const TYPED = new Set(['ideas.json', 'vocab.json', 'testing/profiles.json'])
const born = (dir: string) => fs.statSync(dir, { throwIfNoEntry: false })?.birthtimeMs ?? 0
const slugOf = (p: string) => p.replace(/[^a-zA-Z0-9]/g, '-')

/** keep: hidden names at the top of base that travel too. */
function walk(dir: string, base = dir, keep?: Set<string>): string[] {
  let out: string[] = []
  let ents: fs.Dirent[]
  try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const e of ents) {
    if (e.name.endsWith('.lock') || e.name.endsWith('.tmp') || (e.name.startsWith('.') && !(dir === base && keep?.has(e.name)))) continue
    const f = path.join(dir, e.name)
    if (e.isDirectory()) out = out.concat(walk(f, base, keep))
    else if (e.isFile() && fs.statSync(f).size <= MAX_BYTES) out.push(path.relative(base, f).split(path.sep).join('/'))
  }
  return out
}

export function buildMapping(o: MapInput): Mapping {
  const research = o.research ?? path.join(o.sbDir, 'research')
  const onDisk = (() => { try { return fs.readdirSync(o.claudeProjects) } catch { return [] as string[] } })()
  const memory = new Map<string, string>() // key -> memory dir
  const pathKey = new Map<string, string>()
  // The main checkout (its .git is a folder) owns a shared key, else the shortest path; so the owner does not depend on list order.
  const isMain = (p: string) => { try { return fs.statSync(path.join(p, '.git')).isDirectory() } catch { return false } }
  const ordered = [...o.projects].sort((a, b) => Number(isMain(b.path)) - Number(isMain(a.path)) || a.path.length - b.path.length || (a.path < b.path ? -1 : 1))
  for (const p of ordered) {
    const key = projectKey(p.remote, p.path)
    pathKey.set(p.path, key)
    if (memory.has(key)) continue
    const slug = slugOf(p.path)
    memory.set(key, path.join(o.claudeProjects, onDisk.find(d => d.toLowerCase() === slug.toLowerCase()) ?? slug, 'memory'))
  }
  // Folders no project names: keyed by the folder's own name.
  const known = new Set([...memory.values()].map(d => d.toLowerCase()))
  for (const d of onDisk) {
    const mem = path.join(o.claudeProjects, d, 'memory')
    if (!known.has(mem.toLowerCase()) && walk(mem).length) memory.set(projectKey(undefined, d), mem)
  }
  // The owner is the first path of a key in the sorted list; other paths of the key keep their absolute name both ways.
  const owner = new Map<string, string>()
  for (const p of ordered) { const k = pathKey.get(p.path)!; if (!owner.has(k)) owner.set(k, p.path) }
  // Change notes and design rounds live in the project itself, so only in one that is here, and only its main checkout.
  const notes = new Map<string, string>() // key -> its .switchboard
  if (o.notes) for (const [k, p] of owner) {
    const dir = path.join(p, '.switchboard')
    if (isMain(p) && !fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) notes.set(k, dir)
  }
  const safe = (r: string) => !/^([a-zA-Z]:|[\\/])/.test(r) && !r.split(/[\\/]/).some(s => s === '..' || s === '' || /^[a-zA-Z]:/.test(s)) && !isSecret(r)
  const resolve = (rel: string): Local | undefined => {
    if (!safe(rel)) return undefined
    if (rel.startsWith('vault/')) return hidden(rel) ? undefined : { abs: path.join(o.vault, rel.slice(6)), root: o.vault }
    // Jev presets name private projects, so they travel here instead of the public kit
    if (rel.startsWith('jev/')) return o.jev && !hidden(rel) ? { abs: path.join(o.jev, rel.slice(4)), root: o.jev } : undefined
    if (rel.startsWith('skills/')) {
      const s = o.skills, [, name, ...rest] = rel.split('/')
      if (!s || !rest.length || hidden(rel) || s.kit.includes(name.toLowerCase()) || rest.some(p => /^(node_modules|__pycache__)$|\.test\.\w+$/.test(p))) return undefined
      return { abs: path.join(s.dir, name, ...rest), root: s.dir, send: t => (s.keyless(t, rel) ? t : undefined) }
    }
    if (rel.startsWith('prefs/')) {
      const n = rel.slice(6)
      if (n.startsWith('adjustments/')) {
        // The record only: the file copies beside it are for an undo on the computer that made the change.
        const a = o.adjustments
        if (!a || !/^adjustments\/[a-z0-9-]+\/record\.json$/.test(n)) return undefined
        const id = n.split('/')[1], root = fs.existsSync(path.join(a.dir, id)) ? a.dir : a.elsewhere
        return { abs: path.join(root, id, 'record.json'), root, ...(root === a.dir ? { own: true, send: a.send } : {}) }
      }
      if (n.startsWith('devices/')) {
        const d = o.devices
        if (!d || !/^devices\/[a-z0-9-]+\.json$/.test(n)) return undefined
        return { abs: path.join(d.dir, n.slice(8)), root: d.dir, ...(n === `devices/${d.id}.json` ? { own: true, send: t => o.keyless?.(t) === false ? undefined : t } : {}) }
      }
      if (n.startsWith('research/')) return researchFile(n.slice(9)) ? { abs: path.join(research, n.slice(9)), root: research } : undefined
      if (!PLAIN.includes(n) && !KEYED[n]) return undefined
      return { abs: path.join(o.sbDir, n), root: o.sbDir, keyed: KEYED[n], ...(TYPED.has(n) ? { send: t => o.keyless?.(t) === false ? undefined : t } : {}), ...(n === 'controls.json' && o.defaults ? { join: (r: string, l: string, b: string) => joinSwitches(r, l, b, o.defaults!) } : {}), ...(n === 'claude-settings.json' ? { join: (r: string, l: string, b: string) => joinSwitches(r, l, b, {}) } : {}) }
    }
    if (rel.startsWith('notes/')) {
      const [, key, f] = rel.match(/^notes\/(.+?)\/(design-rounds\.md|changes\/[^/.][^/]*\.md)$/) ?? [], root = key && notes.get(key)
      return root ? { abs: path.join(root, f!), root, send: t => (o.notes!(t, rel) ? t : undefined), ...(f === 'design-rounds.md' ? { join: joinRounds } : {}) } : undefined
    }
    if (rel.startsWith('memory/')) {
      const key = [...memory.keys()].filter(k => rel.startsWith(`memory/${k}/`)).sort((a, b) => b.length - a.length)[0]
      return key && !hidden(rel.slice(8 + key.length)) ? { abs: path.join(memory.get(key)!, rel.slice(8 + key.length)), root: memory.get(key)! } : undefined
    }
  }
  const list = () => {
    const m = new Map<string, Local>()
    const add = (rel: string) => { const l = resolve(rel); if (l) m.set(rel, l) }
    for (const [key, dir] of memory) walk(dir).forEach(f => add(`memory/${key}/${f}`))
    walk(o.vault).forEach(f => add(`vault/${f}`))
    for (const [key, dir] of notes) {
      walk(path.join(dir, 'changes')).forEach(f => add(`notes/${key}/changes/${f}`))
      if (fs.existsSync(path.join(dir, 'design-rounds.md'))) add(`notes/${key}/design-rounds.md`)
    }
    if (o.jev) walk(o.jev).forEach(f => add(`jev/${f}`))
    if (o.skills) walk(o.skills.dir).forEach(f => add(`skills/${f}`))
    if (o.adjustments) for (const d of [o.adjustments.elsewhere, o.adjustments.dir]) walk(d).forEach(f => add(`prefs/adjustments/${f}`))
    if (o.devices) walk(o.devices.dir).forEach(f => add(`prefs/devices/${f}`))
    walk(research, undefined, RESEARCH_STATE).forEach(f => add(`prefs/research/${f}`))
    for (const n of [...PLAIN, ...Object.keys(KEYED)]) if (fs.existsSync(path.join(o.sbDir, n))) add(`prefs/${n}`)
    for (const rel of [...m.keys()]) { try { if (fs.lstatSync(m.get(rel)!.abs).isSymbolicLink()) m.delete(rel) } catch { m.delete(rel) } }
    return m
  }
  return { list, resolve, toKey: p => { const k = pathKey.get(p); return k !== undefined && owner.get(k) === p ? k : p }, toPath: k => owner.get(k) ?? k, get dirs() { return Object.fromEntries([...memory, ...[...notes].map(([k, d]) => [`notes/${k}`, `${d} ${born(d)}`])]) } }
}

/** files: hashes of what both this computer and the repo held when last in step. at: the commit with that content, for a file the last run left alone. */
export type SyncState = { lastCommit?: string; last?: number; files: Record<string, string>; remote?: string; dirs?: Record<string, string>; at?: Record<string, string>; /** The same for the kinds in NEWER, and in NOTES. */ newer?: Pick<SyncState, 'lastCommit' | 'files' | 'at'>; notes?: SyncState['newer'] }
/** Kinds 0.21.316 does not know. It keeps a hash of every file in the repo, so also of these, which it never put here. */
const NEWER = /^(skills|prefs\/devices)\/|^prefs\/claude-settings\.json$/
/** Apart from those: 0.21.324 knows these no more than 0.21.316 did, and writes newer without them. */
const NOTES = /^notes\//
const only = (kind: RegExp, o: Record<string, string> = {}) => Object.fromEntries(Object.entries(o).filter(([f]) => kind.test(f)))
/** The token for GitHub alone, through env so it never shows in a process list. */
export const authEnv = (token: string) => ({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraHeader', GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}` })
export type SyncOpts = { repoDir: string; remote: string; authEnv?: Record<string, string>; map: Mapping; stateFile: string; backupDir: string; host: string; now?: () => Date; /** Told what a push is about to send; call what it gives back when the push failed. */ sending?: (files: string) => () => void; /** Settings files that are a copy of something used elsewhere, each with what puts the text that came in to use, if any did; false when it could not. */ apply?: Record<string, (text?: string) => Promise<boolean>> }
/** held: files that stayed here for a key in them. failed: those that could not be opened, left for the next run. badNames: see portable. */
export type SyncResult = { pushed: number; pulled: number; merged: number; removed: number; committed: boolean; held: string[]; failed: string[]; badNames: string[] }

const some = (l: string[]) => l.slice(0, 3).join(', ') + (l.length > 3 ? ` and ${l.length - 3} more` : '')
/** What a run left out, for the Sync row; undefined when nothing the user can change. */
export function syncNote(r: Pick<SyncResult, 'held' | 'failed' | 'badNames'>): string | undefined {
  const typed = r.held.filter(f => !f.startsWith('prefs/adjustments/')).map(f => f.replace(/^prefs\//, ''))
  return [
    typed.length ? `Not synced, a key seems to be in it: ${some(typed)}` : '',
    r.failed.length ? `Could not open, the next sync tries again: ${some(r.failed)}` : '',
    r.badNames.length ? `Not synced, Windows cannot hold the name: ${some(r.badNames)}` : '',
  ].filter(Boolean).join('. ') || undefined
}
/** Git is not part of Windows, so a new computer may lack it. */
export const noGit = (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'ENOENT' && /^spawn git\b/.test((e as Error).message)

const readState = (f: string): SyncState => { try { return { files: {}, ...JSON.parse(fs.readFileSync(f, 'utf8')) } } catch { return { files: {} } } }
/** undefined only for a file that is not there: one another program holds open must not count as deleted. */
const read = (f: string) => {
  try { return fs.readFileSync(f) } catch (e) {
    if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes((e as NodeJS.ErrnoException).code ?? '')) return undefined
    throw Object.assign(e as Error, { path: f })
  }
}
/** Not there, as against there but shut. */
const gone = (f: string) => { try { fs.statSync(f); return false } catch (e) { return ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '') } }
const NAME_TAKEN = new Set(['EISDIR', 'ENOTDIR', 'EEXIST'])
/** Empty folders where a file goes, left when their files were deleted. */
const freeName = (f: string) => { try { if (fs.lstatSync(f).isDirectory()) { for (const n of fs.readdirSync(f)) freeName(path.join(f, n)); fs.rmdirSync(f) } } catch { /* not there or not empty */ } }
// maxRetries: Windows refuses while a virus scanner reads the file.
const RM = { recursive: true, force: true, maxRetries: 5 }

function wipe(dir: string) { for (const n of fs.readdirSync(dir)) if (n !== '.git') fs.rmSync(path.join(dir, n), RM) }

export async function runSync(o: SyncOpts, retry = true): Promise<SyncResult> {
  const own = path.join(o.repoDir, '.git')
  // The ceiling: with a .git it cannot read, git would take a repo further up.
  const git = async (args: string[], net = false, cwd = o.repoDir) => (await run('git', args, { cwd, maxBuffer: 64 << 20, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CEILING_DIRECTORIES: path.dirname(o.repoDir), ...(net ? o.authEnv : {}) } })).stdout
  // By its address and from outside, so it answers whatever state the repo here is in.
  const heads = () => git(['-c', 'credential.helper=', 'ls-remote', '--heads', o.remote, 'main'], true, path.dirname(o.repoDir))
  const open = async () => {
    fs.mkdirSync(o.repoDir, { recursive: true })
    const made = !fs.existsSync(own)
    if (made) await git(['init', '-q', '-b', 'main'])
    const has = new Map((await git(['config', '--local', '--list', '-z'])).split('\0').map(l => { const [k, ...v] = l.split('\n'); return [k, v.join('\n')] as const }))
    // Without the index the reset below writes every file again: an older version may have checked them out with CRLF.
    if (!made && has.get('core.autocrlf') !== 'false') fs.rmSync(path.join(own, 'index'), RM)
    // An empty hooks dir: Switchboard's chat guard never lands in or blocks this repo.
    const hooks = path.join(own, 'no-hooks')
    fs.mkdirSync(hooks, { recursive: true })
    // New ones go in with one write: a git start each took longer than the rest of the sync.
    let add = ''
    for (const [k, v] of [['core.hooksPath', hooks], ['core.symlinks', 'false'], ['core.autocrlf', 'false'], ['core.eol', 'lf'], ['core.longpaths', 'true'], ['core.excludesFile', ''], ['credential.helper', ''], ['user.name', 'Switchboard'], ['user.email', 'switchboard@localhost'], ['commit.gpgsign', 'false'], ['remote.origin.url', o.remote]]) {
      const was = has.get(k.toLowerCase()), [, section, sub, name] = /^(\w+)(?:\.(\w+))?\.(\w+)$/.exec(k)!
      if (was === undefined) add += `[${section}${sub ? ` "${sub}"` : ''}]\n\t${name} = ${JSON.stringify(v)}\n`
      else if (was !== v) await git(['config', k, v])
    }
    if (add) fs.appendFileSync(path.join(own, 'config'), add)
    if (remoteHas) {
      const at = path.join(own, 'refs', 'remotes', 'origin', 'main')
      if (!fs.existsSync(at) || !news.startsWith(`${fs.readFileSync(at, 'utf8').trim()}\t`)) await git(['fetch', '-q', 'origin', '+main:refs/remotes/origin/main'], true)
      await git(['reset', '-q', '--hard', 'origin/main']); await git(['clean', '-qfd'])
    } else { wipe(o.repoDir); await git(['update-ref', '-d', 'HEAD']).catch(() => '') }
  }
  // Left by a run that was killed: only one sync runs at a time.
  if (fs.existsSync(own)) for (const f of fs.readdirSync(own, { recursive: true, encoding: 'utf8' })) if (f.endsWith('.lock')) fs.rmSync(path.join(own, f), RM)
  fs.mkdirSync(o.repoDir, { recursive: true })
  const news = await heads(), remoteHas = news.trim() !== ''
  // Half there after a kill: it holds nothing of its own, so it is made anew. Not when the network went away.
  await open().catch(async e => { if (noGit(e)) throw e; await heads(); fs.rmSync(o.repoDir, RM); await open() })

  const state = readState(o.stateFile), inHistory = (c: string) => git(['merge-base', '--is-ancestor', c, 'origin/main']).then(() => true, () => git(['rev-parse', '-q', '--verify', 'origin/main']).then(() => false))
  // A new or empty remote is a first sync: no base, so nothing is deleted.
  if (!remoteHas || state.remote !== o.remote) { state.files = {}; state.at = {}; state.lastCommit = undefined }
  // The last synced commit must be in the remote's history; a repo recreated at the same url is a first sync.
  if (remoteHas && state.lastCommit && !(await inHistory(state.lastCommit))) { state.files = {}; state.at = {}; state.lastCommit = undefined }
  const dirs = o.map.dirs
  const forget = (rels: string[]) => { for (const f of rels) { delete state.files[f]; delete state.at?.[f] } }
  forget(Object.keys({ ...only(NEWER, state.files), ...only(NOTES, state.files) }))
  for (const kept of [state.newer, state.notes]) if (state.lastCommit && kept?.lastCommit && (kept.lastCommit === state.lastCommit || await inHistory(kept.lastCommit))) for (const [f, hash] of Object.entries(kept.files)) { state.files[f] = hash; (state.at ??= {})[f] = kept.at?.[f] ?? kept.lastCommit }
  // Notes with a new place on this computer were never in step with it: nothing in them counts as deleted here.
  const moved = Object.keys(dirs).filter(k => state.dirs?.[k]?.toLowerCase() !== dirs[k].toLowerCase())
  const keyOf = (rel: string) => Object.keys(dirs).filter(k => rel.startsWith(k.startsWith('notes/') ? `${k}/` : `memory/${k}/`)).sort((a, b) => b.length - a.length)[0]
  const drop = Object.keys(state.files).filter(f => moved.includes(keyOf(f)))
  // Nor when the folder is gone or lost all its files, or most of many: it was moved, or is on a drive that is off. Change and computer records are apart, each computer sends its own again.
  const roots = new Map<string, string[]>()
  for (const f of Object.keys(state.files)) {
    const l = /^prefs\/(adjustments|devices)\//.test(f) ? undefined : o.map.resolve(f)
    if (l) roots.set(l.root, [...(roots.get(l.root) ?? []), f])
  }
  for (const [root, had] of roots) {
    // A skill is a whole folder, so it counts as one.
    const skills = had[0].startsWith('skills/'), size = (l: string[]) => new Set(skills ? l.map(f => f.split('/')[1]) : l).size
    const all = size(had), lost = all - size(had.filter(f => !gone(o.map.resolve(f)!.abs)))
    // An edit to a skill that is still here stays an edit: skills are not merged.
    if (gone(root) || (lost > 1 && lost === all) || (lost > (skills ? 3 : 10) && lost * 2 > all)) drop.push(...(skills ? had.filter(f => gone(o.map.resolve(f)!.abs)) : had))
  }
  // One that still is what was synced moved along, so it is in step.
  forget(drop.filter(f => { const l = o.map.resolve(f); try { return !l || !isOf(fs.readFileSync(l.abs), state.files[f]) } catch { return true } }))
  const apart = (s: SyncState, kind: RegExp) => ({ lastCommit: s.lastCommit, files: only(kind, s.files), at: only(kind, s.at) })
  const save = (s: SyncState) => writeJsonAtomic(o.stateFile, { ...s, newer: apart(s, NEWER), notes: apart(s, NOTES) })
  const repoFiles = walkAll(o.repoDir), inRepo = new Set(remoteHas ? (await git(['ls-files', '-z'])).split('\0') : [])
  // Another window took over a lock that ran out and made the folder anew: what is missing in it was not deleted.
  const intact = (rel: string) => { if (!fs.existsSync(path.join(own, 'HEAD')) || (inRepo.has(rel) && !fs.existsSync(path.join(o.repoDir, rel)))) throw new Error('The sync folder changed during the sync') }
  const local = o.map.list()
  // A skill deleted on one side and edited on the other comes back whole: half of one does not run.
  const skills = new Map<string, Set<string>>()
  for (const f of [...Object.keys(state.files), ...repoFiles, ...local.keys()]) if (f.startsWith('skills/') && o.map.resolve(f)) { const n = f.split('/')[1]; skills.set(n, (skills.get(n) ?? new Set()).add(f)) }
  for (const files of skills.values()) {
    // One that never travels is no edit.
    const mine = (f: string) => { const l = o.map.resolve(f)!, b = portable(f) ? read(l.abs) : undefined; return b && l.send && l.send(b.toString('utf8')) === undefined ? undefined : b }
    const [here, there] = [mine, (f: string) => read(path.join(o.repoDir, f))].map(get => {
      const now = [...files].flatMap(f => { try { const b = get(f); return b ? [!!state.files[f] && isOf(b, state.files[f])] : [] } catch { return [true] } })
      return { gone: !now.length, edited: now.includes(false) }
    })
    if ((here.gone && there.edited) || (there.gone && here.edited)) { const l = [...files].filter(f => state.files[f]); drop.push(...l); forget(l) }
  }
  // Before the first file is put back: a run cut off midway must not leave the old hashes beside half a folder.
  if (drop.length) save(state)
  const day = (o.now?.() ?? new Date()).toISOString().slice(0, 10)
  const backup = (abs: string, rel: string) => {
    // Beside an earlier one of the day, unless it is the same text.
    const put = (to: string, n = 0): void => {
      const f = n ? `${to}.${n}` : to, was = fs.statSync(f, { throwIfNoEntry: false })
      if (was?.isFile()) { if (!fs.readFileSync(f).equals(fs.readFileSync(abs))) put(to, n + 1); return }
      fs.mkdirSync(path.dirname(f), { recursive: true }); fs.copyFileSync(abs, f)
    }
    // A folder and a file of one name on the same day: the later goes beside it.
    try { put(path.join(o.backupDir, day, rel)) } catch { put(path.join(o.backupDir, day, rel.replace(/\//g, '__'))) }
  }
  const res: SyncResult = { pushed: 0, pulled: 0, merged: 0, removed: 0, committed: false, held: [], failed: [], badNames: [] }
  /** What both held when last in step; empty when git no longer has it. */
  const baseText = async (rel: string, base?: string) => {
    // Both: an older version's round moves the hash along and leaves at as it was.
    for (const c of base ? new Set([state.at?.[rel], state.lastCommit]) : []) {
      const b = c && await run('git', ['show', `${c}:${rel}`], { cwd: o.repoDir, encoding: 'buffer', maxBuffer: 64 << 20, windowsHide: true }).then(r => r.stdout, () => undefined)
      if (b && isOf(b, base!)) return toLf(b)
    }
    return Buffer.alloc(0)
  }

  // Nothing is read or written through a symlink, in the file or any folder between it and its root.
  const clear = (l: Local) => {
    for (let p = l.abs; p !== l.root && !path.relative(l.root, p).startsWith('..') && path.dirname(p) !== p; p = path.dirname(p)) {
      try { if (fs.lstatSync(p).isSymbolicLink()) return false } catch { /* not there yet */ }
    }
    return true
  }
  // What came in: for a file in apply its text, written once it is in use; for the rest the hash of the repo's side, which this computer now holds.
  const came = new Map<string, { text: string; write: () => void }>(), got = new Map<string, string>()
  /** False when this computer and the repo may still differ after it. */
  const one = async (rel: string): Promise<boolean> => {
    const rp = path.join(o.repoDir, rel)
    if (!portable(rel)) { fs.rmSync(rp, RM); if (local.has(rel)) res.badNames.push(rel); return true }
    const loc = local.get(rel) ?? o.map.resolve(rel)
    if (!loc || !clear(loc)) return false
    const toRepo = (t: Buffer) => { fs.mkdirSync(path.dirname(rp), { recursive: true }); freeName(rp); fs.writeFileSync(rp, t) }
    // Renamed into place: a full disk must not leave half a note for the next run to send.
    const asHere = (t: Buffer) => (loc.keyed ? rekey(loc.keyed, t.toString('utf8'), o.map.toPath) : t)
    const toLocal = (t: Buffer) => { if (o.apply?.[rel]) came.set(rel, { text: asHere(t).toString(), write: () => write(t) }); else { write(t); got.set(rel, sha(lf(rel, rBuf!))) } }
    // What was written to it since it was read is in neither text: the second round takes it along.
    const still = () => { intact(rel); const now = read(loc.abs); if (here ? !now?.equals(here) : now) throw Object.assign(new Error('changed during the sync'), { path: loc.abs }) }
    const write = (t: Buffer) => {
      still()
      if (rel.startsWith('notes/') && !fs.existsSync(path.dirname(loc.root))) throw new Error('A project folder changed during the sync')
      const dir = path.dirname(loc.abs), part = path.join(dir, `.${process.pid}.tmp`)
      fs.mkdirSync(dir, { recursive: true })
      try {
        fs.writeFileSync(part, asHere(t), { mode: (fs.statSync(loc.abs, { throwIfNoEntry: false })?.mode ?? (t.subarray(0, 2).toString() === '#!' ? 0o755 : 0o644)) & 0o777 })
        freeName(loc.abs); fs.renameSync(part, loc.abs)
      } catch (e) { fs.rmSync(part, { force: true }); throw e }
    }
    // Here first: when that fails the repo still has what it had, so the next run merges the same two texts.
    const both = (t: Buffer) => { backup(loc.abs, rel); toLocal(t); toRepo(t); res.merged++ }
    const here = read(loc.abs), rBuf = read(rp)
    if (!rBuf) intact(rel)
    const json = rel.startsWith('prefs/') && rel.endsWith('.json'), badRepo = json && !!rBuf && broken(rBuf, loc.keyed)
    if (json && here && broken(here, loc.keyed)) {
      if (!rBuf || badRepo || loc.own) return false
      backup(loc.abs, rel); toLocal(rBuf); res.pulled++
      return true
    }
    const text = here?.toString('utf8'), sent = text !== undefined ? loc.send?.(text) : undefined
    if (here && loc.send && sent === undefined) { res.held.push(rel); return false }
    // The bytes as they are when nothing was taken out: a picture is not text.
    const raw = here && (sent === undefined || sent === text ? here : Buffer.from(sent))
    const lBuf = raw && lf(rel, loc.keyed ? Buffer.from(rekey(loc.keyed, raw.toString('utf8'), o.map.toKey)) : raw)
    if (badRepo) { if (lBuf) { toRepo(lBuf); res.pushed++ } return !!lBuf }
    const base = state.files[rel]
    const hash = (b?: Buffer) => b && (base && isOf(b, base) ? base : sha(lf(rel, b)))
    const act = loc.own ? (lBuf && !(rBuf && lBuf.equals(rBuf)) ? 'push' : 'none') : decide(base, hash(lBuf), hash(rBuf), rel.endsWith('.md') && !rel.startsWith('skills/'))
    if (act === 'push') { toRepo(lBuf!); res.pushed++ }
    else if (act === 'pull') { if (here && json) backup(loc.abs, rel); toLocal(rBuf!); res.pulled++ }
    else if (act === 'removeLocal') { backup(loc.abs, rel); still(); fs.rmSync(loc.abs); res.removed++ }
    else if (act === 'removeRepo') { fs.rmSync(rp); res.removed++ }
    else if (act !== 'none' && (loc.keyed === 'ideas' || loc.join)) {
      const [r, l, b] = [rBuf!, lBuf!, await baseText(rel, base)].map(t => t.toString('utf8'))
      both(Buffer.from((loc.join ?? allIdeas)(r, l, b)))
    }
    else if (act === 'remoteWins') { backup(loc.abs, rel); toLocal(rBuf!); res.merged++ }
    else if (act === 'merge') {
      // shortcut: with no base the union keeps both copies whole, so shared lines can double; upgrade if it shows up.
      const tmp = fs.mkdtempSync(path.join(o.repoDir, '.git', 'merge-'))
      fs.writeFileSync(path.join(tmp, 'l'), lBuf!); fs.writeFileSync(path.join(tmp, 'b'), await baseText(rel, base)); fs.writeFileSync(path.join(tmp, 'r'), lf(rel, rBuf!))
      // merge-file exits with the conflict count, which --union resolves; from 128 it could not merge at all (UTF-16).
      const out = await run('git', ['merge-file', '--union', '-p', path.join(tmp, 'l'), path.join(tmp, 'b'), path.join(tmp, 'r')], { encoding: 'buffer', maxBuffer: 64 << 20, windowsHide: true })
        .then(r => r.stdout, (e: { code?: unknown; stdout?: Buffer }) => { if (typeof e.code !== 'number') throw e; return e.code < 128 ? e.stdout : undefined })
        .finally(() => fs.rmSync(tmp, RM))
      if (out) both(out)
      else { backup(loc.abs, rel); toLocal(rBuf!); res.merged++ }
    }
    return true
  }
  const done = new Set<string>()
  // A second round for what failed: a file can take the name of a folder that was emptied only later in the first.
  let left = [...new Set([...repoFiles, ...local.keys(), ...Object.keys(state.files)])]
  for (let round = 0; round < 2 && left.length; round++) {
    res.failed = []
    for (const rel of left) {
      try { if (await one(rel)) done.add(rel) } catch (e) {
        // One file that will not open, here or for its name in the repo. Anything else stops the run before the commit.
        const { path: at, code } = e as NodeJS.ErrnoException
        if (!at || !(path.relative(o.repoDir, at).startsWith('..') || NAME_TAKEN.has(code ?? ''))) throw e
        res.failed.push(rel)
      }
    }
    left = res.failed
  }

  // Deleted or cloned again while this ran: its missing notes are no deletes. One this run made had no time before.
  const now = o.map.dirs
  if (Object.keys(dirs).some(k => k.startsWith('notes/') && dirs[k] !== now[k] && !dirs[k].endsWith(' 0'))) throw new Error('A project folder changed during the sync')
  await git(['add', '-A'])
  const dirty = (await git(['status', '--porcelain'])).trim() !== ''
  if (dirty) { await git(['commit', '-q', '--no-verify', '-m', `sync from ${o.host}`]); res.committed = true }
  const head = (await git(['rev-parse', 'HEAD']).catch(() => '')).trim()
  if (head && (dirty || !remoteHas)) {
    if (got.size) {
      // Should the push fail, what came in is not a change made here.
      const from = (await git(['rev-parse', 'origin/main'])).trim()
      save({ ...state, dirs: { ...state.dirs, ...now }, remote: o.remote, lastCommit: state.lastCommit ?? from, files: { ...state.files, ...Object.fromEntries(got) }, at: { ...state.at, ...Object.fromEntries([...got.keys()].map(f => [f, from])) } })
    }
    const names = o.sending && await git(['-c', 'core.quotePath=false', ...(remoteHas ? ['diff', '--name-status', '--no-renames', 'origin/main', 'HEAD'] : ['ls-tree', '-r', '--name-only', 'HEAD'])]).catch(() => '')
    const failed = o.sending?.(names || '')
    try { await git(['push', '-q', '--no-verify', 'origin', 'HEAD:main'], true) } catch (err) {
      failed?.()
      if (retry) return runSync(o, false)
      throw err
    }
  }
  const keep = () => {
    const files: Record<string, string> = {}, at: Record<string, string> = {}
    for (const f of done) { const b = read(path.join(o.repoDir, f)); if (b) files[f] = sha(lf(f, b)) }
    // Not in step, so what comes in the meantime still counts as news for it.
    for (const [f, hash] of Object.entries(state.files)) if (!done.has(f)) { files[f] = hash; const c = state.at?.[f] ?? state.lastCommit; if (c) at[f] = c }
    save({ ...state, lastCommit: head || undefined, last: Date.now(), files, remote: o.remote, dirs: { ...state.dirs, ...o.map.dirs }, at })
  }
  const waiting = Object.entries(o.apply ?? {}).filter(([rel]) => done.delete(rel))
  keep()
  for (const [rel, use] of waiting) {
    const news = came.get(rel)
    // The copy comes last: one that is ahead of what is in use here would go out again as a change made here.
    if (await use(news?.text).catch(() => false) || !news) try { news?.write(); done.add(rel); keep(); continue } catch { /* held open by another program */ }
    res.failed.push(rel)
  }
  return res
}

function walkAll(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.name === '.git' ? [] : e.isDirectory() ? walkAll(path.join(dir, e.name)).map(f => `${e.name}/${f}`) : [e.name])
}
