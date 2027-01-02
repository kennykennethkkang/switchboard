import { createHash } from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { GUARD } from './git-guard'

// A container chat writes anywhere in the repo it mounts. The repo's own hooks, config and modules are covered there
// (devcontainer.ts), but git on the Mac would run what any other git folder in those files names. So the check is strict
// where a container chat ran, and leaves every other setup alone.
const COMMON_DIR = 'A chat in a container may have put the file .git/commondir in this repo. Delete it, then try again'
const MOVED = 'The .git of this folder is not the one it should have. A chat in a container may have changed it. Put it back, or make the worktree again, then try again'
const LOOSE = 'A chat in a container may have put git files (HEAD, objects) in a folder of this repo. Delete them, then try again'
const OUTSIDE = 'This repo keeps its git folder outside the project folder, so a chat in a container cannot work on it. Start a normal chat here, or clone the repo into a new folder and start the container chat there'

const real = fs.realpathSync.native
// git meets these too and says it better.
const GITS_OWN = new Set(['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'])
const quiet = <T>(fn: () => T): T | undefined => {
  try { return fn() } catch (err) { if (GITS_OWN.has((err as NodeJS.ErrnoException).code ?? '')) return undefined; throw err }
}
const stat = (p: string) => quiet(() => fs.lstatSync(p, { throwIfNoEntry: false }))
/** Empty for what is not a short plain file: a pipe left there would never end. */
const read = (p: string) => { const s = stat(p); return s && (s.isFile() && s.size < 10_000 ? quiet(() => fs.readFileSync(p, 'utf8')) : '') }
/** git drops only line ends, so a space or a dot more is another path. */
const line = (s: string) => s.replace(/[\r\n]+$/, '')
const under = (p: string, dir: string) => p !== dir && p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep)

/** The folder a .git file names. */
function linkOf(dot: string): string | undefined {
  const to = /^gitdir: ([^]+)$/.exec(line(read(dot) ?? ''))?.[1]
  return to && path.resolve(path.dirname(dot), to)
}

/** Whether git takes this folder for a git folder. Anything odd is no, and then the folders above are checked too. */
function isGit(dir: string): boolean {
  const head = stat(path.join(dir, 'HEAD'))
  if (!head?.isFile() || !/^(ref: refs\/|[0-9a-f]{40})/.test(read(path.join(dir, 'HEAD')) ?? '')) return false
  return !!quiet(() => { for (const d of ['objects', 'refs']) fs.accessSync(path.join(dir, d), fs.constants.X_OK); return true })
}

const nameOf = (repo: string) => repo.replace(/[^a-zA-Z0-9]/g, '-')
const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')
const allBoxes = (home = os.homedir()) => path.join(home, '.claude', 'switchboard', 'container-git')
/** The record of the container chats in that repo: its copies of the repo's git files, and the notes openBox leaves. There once one ran. */
export const boxOf = (repo: string, home?: string) => path.join(allBoxes(home), boxName(quiet(() => real(repo)) ?? repo))
/** Two paths can read as one name, so the hash goes with it. */
const boxName = (dir: string) => `${nameOf(dir).slice(-180)}-${sha(dir).slice(0, 12)}`
/** Where it was before the hash. Another repo may have used it too. */
export const oldBoxOf = (repo: string) => path.join(allBoxes(), nameOf(quiet(() => real(repo)) ?? repo))
const NOTE = 'git.json'

/** repo: its path when a container last started. top, ino: the inodes of that folder and of its .git, which a rename keeps. */
type Note = { repo?: string; top?: number; ino?: number }
const noteAt = (at: string): Note => { const s = read(path.join(at, NOTE)); return s ? JSON.parse(s) : {} }
/** stems: the names with no hash at the end, which takes longer to make than the rest of a check. */
type Records = { key: string; stems: Set<string>; notes: [at: string, note: Note][] }
let known: Records | undefined
/** Every record, read again when one came or went. */
function records(): Records | undefined {
  const all = allBoxes(), s = stat(all), key = s && `${all} ${s.ino} ${s.ctimeMs}`
  if (!key) return undefined
  if (known?.key !== key) {
    const names = quiet(() => fs.readdirSync(all)) ?? []
    known = { key, stems: new Set(names.map(n => n.replace(/-[0-9a-f]{12}$/, ''))), notes: names.map(n => { const at = path.join(all, n); try { return [at, noteAt(at)] } catch { return [at, {}] } }) }
  }
  return known
}

/** The path itself and what each link in it leads to, the real one first. */
function hops(p: string): string[] {
  const end = quiet(() => real(p)), out = [path.resolve(p)]
  if (end === out[0]) return out
  // As many links as the system follows.
  for (let i = 0; i < 40; i++) {
    const at = out[0], parts = at.split(path.sep)
    const n = parts.findIndex((_, k) => k > 0 && stat(parts.slice(0, k + 1).join(path.sep))?.isSymbolicLink())
    const link = n > 0 ? parts.slice(0, n + 1).join(path.sep) : undefined, to = link && quiet(() => fs.readlinkSync(link))
    if (!link || !to) break
    out.unshift(path.resolve(path.dirname(link), to, ...parts.slice(n + 1)))
  }
  return end && out[0] !== end ? [end, ...out] : out
}

/** at: the record. dir: the folder it is for. ino: of the .git there when a container last started. was: the path it had then. */
type Box = { at: string; dir: string; ino?: number; was?: string }
/** The records for p, for every folder above it and for every link on the way. Without one, nobody but the user wrote a .git there. */
function boxes(p: string): Box[] {
  const all = records(), out = new Map<string, Box>()
  if (!all) return []
  for (const from of hops(p)) for (let d = from; ; d = path.dirname(d)) {
    const name = nameOf(d)
    for (const at of all.stems.has(name.slice(-180)) || all.stems.has(name) ? [path.join(allBoxes(), boxName(d)), path.join(allBoxes(), name)] : []) {
      if (out.has(at) || !stat(at)) continue
      const dir = quiet(() => real(d)) ?? d, note = noteAt(at)
      out.set(at, { at, dir, ...(note.repo === dir ? { ino: note.ino } : {}) })
    }
    // Renamed or moved since.
    const top = stat(d)?.ino, ino = stat(path.join(d, '.git'))?.ino
    for (const [at, n] of all.notes) {
      if (out.has(at) || !n.repo) continue
      if ((top && n.top === top && stat(n.repo)?.ino !== top) || (ino && n.ino === ino && stat(path.join(n.repo, '.git'))?.ino !== ino)) out.set(at, { at, dir: d, ino: n.ino, was: n.repo })
    }
    if (path.dirname(d) === d) break
  }
  return [...out.values()]
}
/** Whether a container chat could have written the repo's refs. */
export function boxRan(root: string): boolean {
  if (!records()) return false
  try { return [root, gitDirs(root).common].some(p => boxes(p).length > 0) } catch { return false }
}
/** The path the repo had when a container chat last started in it, if it was renamed since. */
export const boxedAs = (root: string) => boxes(root).find(b => b.was)?.was
/** Whether a container chat can write what is at p. */
export const boxWrites = (p: string) => boxes(p).length > 0 || shared(p)

const no = (why: string, held: Box[], box = held[0]) => {
  const at = held.filter(b => b.dir === box.dir && stat(b.at)).map(b => b.at)
  return at.length ? `${why}. If you set it up this way yourself, ${at.some(a => stat(path.join(a, 'kept'))) ? 'take what you need out of its kept folder, then ' : ''}delete the folder ${[...new Set(at)].join(' and the folder ')}. That ends this check for the repo` : why
}
/** A repo that no longer has the .git noted for it. */
function swapped(held: Box[]): string | undefined {
  const box = held.find(b => b.ino !== undefined && stat(path.join(b.dir, '.git'))?.ino !== b.ino)
  return box && no(MOVED, held, box)
}

/** Folders outside the repo that container chats write to, or that hold what one wrote. */
function shared(p: string): boolean {
  if (!records()) return false
  const claude = path.join(os.homedir(), '.claude')
  return ['projects', 'switchboard/container', 'switchboard/container-host', 'switchboard/container-git'].some(d => { const at = path.join(claude, d); return under(p, quiet(() => real(at)) ?? at) })
}

/** What a plain file holds, links followed; undefined for none. */
const content = (file: string) => quiet(() => { const s = fs.statSync(file, { throwIfNoEntry: false }); return s?.isFile() && s.size < 1 << 20 ? fs.readFileSync(file) : undefined })
/** What a git settings file sets, as git reads it. undefined: git may read it another way. */
export function settingsIn(text: string): [key: string, value: string][] | undefined {
  const s = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'), out: [string, string][] = []
  let section = '', at = 0
  const take = (re: RegExp) => { re.lastIndex = at; const m = re.exec(s); if (m) at = re.lastIndex; return m }
  for (;;) {
    take(/(?:\s|[#;][^\n]*)*/y)
    if (at === s.length) return out
    const head = take(/\[([\w.-]+)(?:\s+"((?:[^"\\\n]|\\[^\n])*)")?\]/y)
    if (head) { section = head[1].toLowerCase() + (head[2] === undefined ? '' : `.${head[2].replace(/\\(.)/g, '$1')}`); continue }
    const set = take(/([a-z][\w-]*)[ \t]*(?:=((?:[^\\"#;\n]|\\[^]|"(?:[^"\\\n]|\\[^])*")*)(?:[#;][^\n]*)?)?(?:\n|$)/iy)
    if (!set) return undefined
    out.push([`${section}.${set[1].toLowerCase()}`, (set[2] ?? '').replace(/\\\n/g, '').trim().replace(/"|\\(.)/g, (_, c?: string) => c ?? '')])
  }
}

/** Settings that name a program, or a file or folder that can. */
const RUNS = /^(core\.(fsmonitor|hookspath|sshcommand|askpass|gitproxy|worktree|alternaterefscommand)|(filter|includeif|url|hook|protocol|lfs\.(extension|customtransfer))\..+|lfs\.(.+\.)?standalonetransferagent|include\.path|(diff|merge)\.(external|.+\.(command|textconv|driver))|gpg\.(.+\.)?(program|defaultkeycommand)|credential\.(.+\.)?helper|remote\..+\.(uploadpack|receivepack|vcs)|gc\.recentobjectshook|submodule\.(recurse|.+\.update))$/
/** An address on another machine. Any other can be a folder here, whose own hooks a push runs, or a helper program. */
export const ONLINE = /^((https?|ssh|git):\/\/|[\w.-]+@[\w.-]+:)/i
const leads = (from: string, p: string) => path.resolve(from, p.replace(/^~(?=\/|$)/, os.homedir()))

/** The settings and hooks of a git folder that run a program, each with a hash. include: a file it loads that a container chat can write. */
function runsIn(git: string, box: Box): { has: string[]; include?: string } {
  const has: string[] = [], writes = (p: string) => hops(p).some(h => under(h, box.dir)) || boxWrites(p)
  for (const f of ['config', 'config.worktree']) {
    const text = content(path.join(git, f))
    if (!text) continue
    for (const [key, value] of settingsIn(text.toString()) ?? [['(a line that cannot be read)', text.toString()]]) {
      if (/^include(if\..+)?\.path$/.test(key) && writes(leads(git, value))) return { has, include: value }
      // Hooks kept there never run from here (git.ts looseHooks).
      if (key === 'core.hookspath' && (!/^[~/]/.test(value) || writes(leads(git, value)))) continue
      // Git's own watcher, or none.
      if (key === 'core.fsmonitor' && /^(|true|false|yes|no|on|off|\d+)$/i.test(value)) continue
      if (key === 'core.worktree') { const own = linkOf(path.join(path.resolve(git, value), '.git')); if (own && quiet(() => real(own)) === git) continue }
      const where = /^(remote\..+\.(push)?url|branch\..+\.(push)?remote|remote\.pushdefault)$/.test(key)
      if (where ? !ONLINE.test(value) && (key.endsWith('url') || /[/:\\]/.test(value)) : RUNS.test(key) || !key.includes('.')) has.push(`${key} ${sha(value)}`)
    }
  }
  for (const h of quiet(() => fs.readdirSync(path.join(git, 'hooks'))) ?? []) {
    const file = path.join(git, 'hooks', h), body = h.endsWith('.sample') ? undefined : content(file)
    if (body && body.toString() !== GUARD) has.push(`hook ${h} ${sha(body)}${quiet(() => fs.accessSync(file, fs.constants.X_OK) ?? true) ? ' on' : ''}`)
  }
  return { has }
}

/** Written beside and renamed: other windows read it at any time. */
function save(file: string, value: unknown): void {
  fs.writeFileSync(`${file}.${process.pid}`, JSON.stringify(value)); fs.renameSync(`${file}.${process.pid}`, file)
}
/** By path too, since a record from before the hash can be for two repos. */
const settingsOf = (box: Box) => path.join(box.at, `settings-${sha(box.was ?? box.dir).slice(0, 12)}.json`)
const noted = (box: Box): Record<string, string[]> | undefined => { const s = content(settingsOf(box)); return s && JSON.parse(s.toString()) }
/** Notes what the repo and its submodules run. One noted before gains nothing here: only the user's own delete of the file takes what is new. */
function noteSettings(box: Box): void {
  const top = real(path.join(box.dir, '.git')), old = noted(box) ?? noted({ ...box, at: oldBoxOf(box.dir) }), all: Record<string, string[]> = {}
  const add = (git: string) => { const rel = path.relative(top, git), { has } = runsIn(git, box); all[rel] = old ? has.filter(h => old[rel]?.includes(h)) : has }
  const walk = (dir: string): void => {
    for (const e of quiet(() => fs.readdirSync(dir, { withFileTypes: true })) ?? []) {
      if (!e.isDirectory()) continue
      const git = path.join(dir, e.name), own = isGit(git)
      if (own) add(git)
      walk(own ? path.join(git, 'modules') : git)
    }
  }
  if (fs.statSync(top).isDirectory()) { add(top); walk(path.join(top, 'modules')) }
  save(settingsOf(box), all)
}

const verdicts = new Map<string, { key: string; bad?: string }>()
/** Why git must not run on these settings: they or the hooks run a program they did not when a container chat started. The mounts cover
 * .git/config by that name alone, and on a disk that ignores case .git/CONFIG is the same file. */
function changed(git: string, held: Box[], box: Box): string | undefined {
  const file = settingsOf(box), hooks = path.join(git, 'hooks')
  const sig = (f: string) => { const s = quiet(() => fs.statSync(f, { throwIfNoEntry: false })); return s ? `${s.ino}:${s.size}:${s.ctimeMs}:${s.mode}` : '' }
  const files = [file, path.join(git, 'config'), path.join(git, 'config.worktree'), hooks, ...(quiet(() => fs.readdirSync(hooks)) ?? []).filter(h => !h.endsWith('.sample')).map(h => path.join(hooks, h))]
  const key = [known?.key, ...files.map(sig)].join('\n'), hit = verdicts.get(git)
  if (hit?.key === key) return hit.bad
  const { has, include } = runsIn(git, box), was = noted(box)
  // A record without one is from an older version, or the user deleted it to take what is there now.
  if (!was && !include && stat(box.at)) { quiet(() => noteSettings(box)); return undefined }
  const fresh = (was ? has : []).filter(h => !was![path.relative(real(path.join(box.dir, '.git')), git)]?.includes(h)).map(h => h.startsWith('hook ') ? `the hook ${h.split(' ')[1]}` : `the setting ${h.replace(/ [0-9a-f]+$/, '')}`).map(h => h.replace(/[^ -~]/g, '?').slice(0, 80))
  const bad = include ? no(`The git settings of this repo load the file ${include}, and a chat in a container can write that file. Move it out of the repo and put its new place in ${path.join(git, 'config')}, then try again`, held, box)
    : fresh.length ? `A chat in a container may have changed what git runs in this repo. New or changed: ${[...new Set(fresh)].join(', ')}. If that was not you, take it out of ${path.join(git, fresh.some(f => f.startsWith('the setting')) ? 'config' : 'hooks')}, then try again. If it was you, delete the file ${file}. Then what is there now counts as yours` : undefined
  verdicts.set(git, { key, bad })
  return bad
}

/** Lines that git and people write to the settings of one worktree. Any other could name a program, or another folder to work in. */
const PLAIN = /^\s*(\[(core|index|user)\]|(sparsecheckout|sparsecheckoutcone|sparse|bare|name|email)\s*=[^\\]*|[#;].*)?\s*$/i

/** Whether p is among the files of a repo that holds dir. A container chat never mounts home, nor what holds it. */
function amongFiles(p: string, dir: string): boolean {
  const home = quiet(() => real(os.homedir())) ?? os.homedir()
  for (let d = dir; d !== home && !under(home, d); d = path.dirname(d)) {
    if (under(p, d) && (d === dir || stat(path.join(d, '.git')))) return true
    if (path.dirname(d) === d) break
  }
  return false
}

/** A .git file: a worktree's leads to <main>/.git/worktrees/<name>, a submodule's to <super>/.git/modules/<name>. */
function linkProblem(dir: string, dot: string, above: Box[]): string | undefined {
  const named = linkOf(dot), at = named && quiet(() => real(named))
  // git follows some that read as none here, a very long one too.
  if (!at) return above[0] && no(MOVED, above)
  const held = [...above, ...boxes(named)], moved = held[0] && no(MOVED, held), swap = swapped(held)
  if (swap) return swap
  if (shared(at)) return moved ?? MOVED
  const [, repo, kind] = /^(.+?)[\\/]\.git[\\/](worktrees(?=[\\/][^\\/]+$)|modules[\\/])/.exec(at) ?? []
  if (!repo) return moved
  const common = read(path.join(at, 'commondir')), tree = common !== undefined && path.basename(path.dirname(at)) === 'worktrees'
  if (tree ? line(common) !== '../..' : kind === 'worktrees' || common !== undefined) return `A chat in a container may have changed the file commondir in ${at}. In a worktree it holds only ../.. and a submodule has none. Put it back, then try again`
  // A submodule lies in its own repo; a worktree of one may not.
  if ((!tree && !under(dir, repo)) || amongFiles(repo, dir) || held.some(b => under(repo, b.dir))) return moved
  const main = /^(.+?)[\\/]\.claude[\\/]worktrees[\\/]/.exec(dir)?.[1]
  if (main && repo !== main && stat(path.join(main, '.git'))?.isDirectory()) return moved
  const own = path.join(at, 'config.worktree'), plain = () => (read(own) || '?').split('\n').every(l => PLAIN.test(l))
  if (held[0] && stat(own)?.size && !plain()) return no(`A chat in a container may have changed ${own}. Delete what you did not set there, then try again`, held)
  const box = held.find(b => b.dir === repo)
  return box && changed(tree ? path.dirname(path.dirname(at)) : at, held, box)
}

/** Notes the repo as it is now, for gitProblem. Throws, with nothing written, where a container chat cannot start. */
export function noteBox(repo: string): string {
  const at = boxOf(repo), dir = real(repo), dot = fs.lstatSync(path.join(dir, '.git')).ino
  // Else a .git a chat put there would become the noted one.
  const bad = gitProblem(repo) ?? gitProblem(repo, { at, dir, ino: dot })
  if (bad) throw new Error(bad === MOVED ? OUTSIDE : bad)
  fs.mkdirSync(at, { recursive: true })
  // No device number: it can change when the Mac restarts.
  save(path.join(at, NOTE), { repo: dir, top: fs.statSync(dir).ino, ino: dot })
  noteSettings({ at, dir })
  // For records() in every window.
  fs.utimesSync(allBoxes(), new Date(), new Date())
  return at
}

/** Why git must not run in this folder, before any git on the Mac does. Only small reads: these calls run often. as: a record that is not there yet. */
export function gitProblem(folder: string, as?: Box): string | undefined {
  try {
    const from = quiet(() => real(folder))
    if (!from) return undefined
    const held = [...boxes(folder), ...(as ? [as] : [])], moved = held[0] && no(MOVED, held), swap = swapped(held)
    if (swap) return swap
    let loose = false
    for (let d = from; ; d = path.dirname(d)) {
      const dot = path.join(d, '.git'), st = stat(dot)
      if (st && loose && held[0]) return no(LOOSE, held)
      const link = st?.isSymbolicLink(), to = link ? quiet(() => real(dot)) : dot, kind = link && to ? stat(to) : st
      if (st && to && shared(to)) return moved ?? MOVED
      if (link && moved && (!to || amongFiles(to, d) || !held.some(b => b.dir === d && b.ino !== undefined))) return moved
      if (kind?.isFile()) return linkProblem(d, to!, held)
      if (kind?.isDirectory()) {
        if (stat(path.join(to!, 'commondir'))) return COMMON_DIR
        // A chat can make one anywhere below the top, and only the top's own hooks and config are covered.
        if (held.some(b => under(d, b.dir))) return moved
        const box = held.find(b => b.dir === d)
        if (isGit(to!)) return box && changed(to!, held, box)
      } else if (st && moved) return moved
      else if (stat(path.join(d, 'HEAD')) && (stat(path.join(d, 'objects')) || stat(path.join(d, 'commondir')))) loose = true
      if (path.dirname(d) === d) return undefined
    }
  } catch { return MOVED }
}

/** A checkout's git folder, and the one it shares with every worktree of the repo. */
export function gitDirs(root: string): { dir: string; common: string } {
  const dot = path.join(root, '.git')
  const dir = fs.statSync(dot).isDirectory() ? dot : linkOf(dot) ?? dot
  const common = read(path.join(dir, 'commondir'))
  return { dir, common: common === undefined ? dir : path.resolve(dir, common.trim()) }
}
