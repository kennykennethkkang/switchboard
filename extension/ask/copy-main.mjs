// Copies what the main checkout holds beyond this worktree's start into the worktree, and saves those copies as the base Ship
// merges from (startTree in src/hub/git.ts), so a later edit to them in main is no clash. The worktree's own files stay.
// Usage, inside the worktree: node copy-main.mjs [path ...]   (none: everything main changed)
// node copy-main.mjs --confirm path ...   (reviewed edits to saved copies)
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

const run = (dir, args, o = {}) => execFileSync('git', ['-C', dir, '--literal-pathspecs', ...args], { encoding: 'utf8', maxBuffer: 512 << 20, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], ...o })
const lstat = p => { try { return fs.lstatSync(p) } catch { return undefined } }
const GONE = '000000'

function copyMain(paths, tmp) {
  const [gitDir, common, wt, prefix = ''] = run('.', ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--show-toplevel', '--show-prefix']).trim().split('\n')
  if (gitDir === common) throw new Error('This is not a worktree, so there is nothing to copy in')
  const main = path.dirname(common), env = { ...process.env, GIT_INDEX_FILE: path.join(tmp, 'index') }
  const inIdx = (dir, args, input) => run(dir, args, { env, input })
  const treeOf = dir => { inIdx(dir, ['read-tree', 'HEAD']); inIdx(dir, ['add', '-A']); return inIdx(dir, ['write-tree']).trim() }
  const raw = (from, to, only) => run(wt, ['diff-tree', '-r', '-z', '--raw', '--no-renames', from, to, '--', ...only]).split('\0')
  /** Path to [mode, sha] in `to` for each file that differs from `from`. */
  const diff = (from, to, only = []) => {
    const t = raw(from, to, only)
    return new Map(Array.from({ length: t.length >> 1 }, (_, i) => { const m = t[2 * i].split(' '); return [t[2 * i + 1], [m[1], m[3]]] }))
  }
  const fork = run(main, ['merge-base', 'HEAD', run(wt, ['rev-parse', 'HEAD']).trim()]).trim()
  // Under the fork: once the worktree merges main in, the old copies say nothing about the files that merge brought.
  const ref = `refs/worktree/switchboard-base/${fork}`
  let saved = fork
  try { saved = run(wt, ['rev-parse', '-q', '--verify', `${ref}^{tree}`]).trim() } catch { /* first copy */ }
  // Path to its index entry's mtime at the copy. git checkout, restore and stash write a new one, an edit does not, so Ship can tell
  // a copy that was edited from one put back and edited.
  const noteRef = `refs/worktree/switchboard-copied/${fork}`
  let noted = {}
  try { noted = JSON.parse(run(wt, ['cat-file', 'blob', noteRef])) } catch { /* first copy */ }
  const saveNote = () => run(wt, ['update-ref', noteRef, run(wt, ['hash-object', '-w', '--stdin'], { input: JSON.stringify(noted) }).trim()])
  const confirm = paths[0] === '--confirm'
  if (confirm) paths.shift()
  const only = paths.map(p => path.posix.join(prefix, p))
  if (confirm) {
    if (!only.length) throw new Error('Name the files to confirm')
    const copied = diff(fork, saved, only), mine = treeOf(wt)
    for (const f of only) {
      if (!copied.has(f)) throw new Error(`No saved copy of ${f}`)
      // The raw header binds the confirmation to both modes and blob ids.
      const [header, file] = raw(saved, mine, [f])
      if (file !== f) throw new Error(`No edit to confirm in ${f}`)
      noted[f] = `confirmed ${header}`
    }
    saveNote()
    return `Confirmed ${only.join(', ')}`
  }
  // Read before the files, so one put back meanwhile gets an old note. 0:0 is no note: git writes it for every file it unstages.
  const entries = new Map([...run(wt, ['ls-files', '-z', '--debug']).matchAll(/([^\0]+)\0 {2}ctime: .*\n( {2}mtime: .*)\n(?: {2}.*\n){3}/g)].filter(m => !m[2].endsWith(' 0:0')).map(m => [m[1], m[2]]))

  const theirs = treeOf(main), mine = treeOf(wt)
  const fromFork = diff(fork, mine), fromSaved = diff(saved, mine), fromMain = diff(theirs, mine)
  // From saved too: main may have put back a file copied in before.
  const changed = new Map([...diff(fork, theirs, only), ...diff(saved, theirs, only)])
  if (paths.length && !changed.size) return `Main has changed none of ${paths.join(', ')}`
  const own = [], copy = [], drop = [], held = []
  let same = 0
  for (const [f, [mode, sha]] of changed) {
    // A nested repo is only a commit id here.
    if (mode === '160000') continue
    const entry = `${mode} ${sha}\t${f}\0`
    // Not saved: one the worktree wrote itself is its own work.
    if (!fromMain.has(f)) { same++; if (!fromSaved.has(f)) held.push([f]) }
    else if (fromFork.has(f) && fromSaved.has(f)) own.push(f)
    else (mode === GONE ? drop : copy).push([f, entry])
  }
  const stage = list => inIdx(wt, ['update-index', '--replace', '-z', '--index-info'], list.map(([, entry]) => entry).join(''))
  const save = () => run(wt, ['update-ref', ref, inIdx(wt, ['write-tree']).trim()])
  // Saved before a delete and after a copy, so a run cut off in between never takes a file or an edit out of main.
  inIdx(wt, ['read-tree', saved])
  stage(drop)
  save()
  for (const [f] of drop) {
    fs.rmSync(path.join(wt, f), { force: true })
    for (let d = path.dirname(f); d !== '.'; d = path.dirname(d)) try { fs.rmdirSync(path.join(wt, d)) } catch { break }
  }
  // checkout-index -f removes whatever is in the way: an ignored file, a folder, or a file or link where a folder goes.
  const inTheWay = f => {
    for (let d = path.dirname(f); d !== '.'; d = path.dirname(d)) if (lstat(path.join(wt, d))?.isDirectory() === false) return true
    return fromMain.get(f)[0] === GONE && !!lstat(path.join(wt, f))
  }
  const put = copy.filter(([f]) => !inTheWay(f) || !own.push(f))
  stage(put)
  inIdx(wt, ['checkout-index', '-f', '-z', '--stdin'], put.map(([f]) => `${f}\0`).join(''))
  save()
  for (const [f] of [...drop, ...put, ...held]) noted[f] = entries.get(f)
  saveNote()
  return `Copied ${put.length + drop.length} of main's changed files in; ${same} already matched${own.length ? `\nLeft alone, the worktree has its own:\n${own.sort().join('\n')}` : ''}`
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-copy-main-'))
try { console.log(copyMain(process.argv.slice(2), tmp)) }
catch (e) { console.error(String(e.stderr || e.message).trim()); process.exitCode = 1 }
finally { fs.rmSync(tmp, { recursive: true, force: true }) }
