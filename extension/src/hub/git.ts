/**
 * The Git panel's buttons: plain git and gh calls with argument arrays, no shell, never a force push.
 * Only Kenneth's presses run these; chats never commit. Called from hub-panel.ts.
 */
import { execFile, spawn, spawnSync } from 'child_process'
import { createHash, randomBytes } from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { cliPath } from './ais'
import { excludeSwitchboard, excludeWorktrees } from './advanced'
import { cleanInvisible } from './clean-text'
import { boxRan, boxWrites, gitDirs, gitProblem, ONLINE } from './git-dir'
import { hold } from './idle'
import { AUTOPILOT_DIR } from './indefinite'
import { FILES_MAX, insideCwd, parseChanges, parseGitStatus, safeFile, UNTRACKED_BYTES } from './local'
import { cliCall } from './windows'
import { dropPending, leftovers, pendingAt } from './progress'
import { toLf } from './sync-core'
import type { ChangedFile, Changes, GitOp, GitState, LaneCommit, RepoFile, RepoView } from './types'
import { replaceFile, withLock } from '../fs-utils'

const QUICK = 15_000
const SLOW = 60_000
const MAIN = /^(main|master)$/
// No credential prompt, no editor, and status skips index.lock so the refresh never races an op. Pathspecs go literal per call (LIT): set globally it breaks stash -u.
// A window opened by `code` from a chat inherits its markers; the git guard would then refuse the buttons.
export const gitEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const { CLAUDECODE: _a, CLAUDE_CODE_SESSION_ID: _b, SWITCHBOARD_CHAT: _c, ...rest } = env
  return { ...rest, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_EDITOR: 'true', GH_PROMPT_DISABLED: '1', GIT_OPTIONAL_LOCKS: '0' }
}
const ENV = gitEnv(process.env)
const LIT = '--literal-pathspecs'
const FORCE = /^(--force(-with-lease|-if-includes)?(=.*)?|-[a-zA-Z]*f[a-zA-Z]*|\+.*)$/

type Ran = { ok: boolean; out: string; err: string; timedOut?: boolean; /** gitProblem: git did not run. */ refused?: true }
type Runner = typeof execFile
let runner: Runner = execFile
export const setGitRunner = (next?: Runner) => { runner = next ?? execFile }
export type GitCmd = { op: GitOp; files?: string[]; summary?: string; description?: string; branch?: string; stash?: boolean; confirmed?: boolean; /** merge-all: just this worktree. */ only?: string }
export type GitResult = { ok: boolean; text: string; open?: string; /** Worktrees a merge kept for a reason a chat can fix (a clash, failing checks). */ fix?: MergeFix[] }
export type MergeFix = { wt: string; main: string; into: string; why: string; canConfirm?: string[] }
type Status = { branch?: string; upstream?: string; ahead: number; behind: number; files: RepoFile[] }

/** input: written to stdin (hash-object --stdin, mktree). */
function exec(file: string, args: string[], timeoutMs: number, cwd?: string, input?: string | Buffer, env = ENV): Promise<Ran> {
  // gh runs git in its folder.
  const bad = cwd && gitProblem(cwd)
  if (bad) return Promise.resolve({ ok: false, out: '', err: bad, refused: true })
  const call = cliCall(file, args)
  return new Promise(resolve => {
    const c = runner(call.cmd, call.args, { windowsVerbatimArguments: call.windowsVerbatimArguments, cwd, timeout: timeoutMs, maxBuffer: 8 << 20, windowsHide: true, env }, (err, out, e) =>
      resolve({ ok: !err, out: String(out), err: err?.killed ? `${path.basename(file)} timed out` : String(e) || err?.message || '', ...(err?.killed ? { timedOut: true } : {}) }))
    if (input !== undefined) { c.stdin?.on('error', () => {}); c.stdin?.end(input) }
  })
}

// The one forced push: the to-do ref alone, leased on the commit the user saw (todo.ts replaceRemote).
const TODO_LEASE = /^--force-with-lease=refs\/switchboard\/todo:[0-9a-f]{40}$/
const todoLease = (args: string[]) => args.filter(a => FORCE.test(a)).every(a => TODO_LEASE.test(a))
  && args.filter(a => !a.startsWith('-')).join(' ') === 'push origin refs/switchboard/todo:refs/switchboard/todo'

export function git(root: string, args: string[], timeoutMs = QUICK, input?: string | Buffer): Promise<Ran> {
  const bad = gitProblem(root)
  if (bad) return Promise.resolve({ ok: false, out: '', err: bad, refused: true })
  if (verb(args)[0] === 'push' && args.some(a => FORCE.test(a)) && !todoLease(args)) return Promise.resolve({ ok: false, out: '', err: 'Switchboard never force pushes' })
  if (opens(args) && boxRan(root)) return boxedGit(root, args, timeoutMs, input)
  return opens(args) ? exec('git', ['-C', root, ...args], timeoutMs, undefined, input) : exec('git', ['-C', root, ...SAFE, ...args], timeoutMs, undefined, input, SAFE_ENV)
}

// These change files or use the network, so they keep the repo's hooks and may fetch. Every other command is a read or a write of our own.
const OPENS = new Set(['fetch', 'push', 'pull', 'clone', 'ls-remote', 'add', 'rm', 'commit', 'merge', 'switch', 'checkout', 'restore', 'reset', 'read-tree', 'apply', 'stash', 'worktree'])
/** The command and its own arguments, past the options of git itself. */
function verb(args: string[]): string[] {
  let i = 0
  while (args[i]?.startsWith('-')) i += args[i] === '-c' ? 2 : 1
  return args.slice(i)
}
const opens = (args: string[]) => { const [v, next] = verb(args); return OPENS.has(v) && next !== 'list' }

// A folder's own .git/config is not trusted to name commands.
const SAFE = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null']
// No protocol: git fetches an object a partial clone lacks through a command the repo can name.
const SAFE_ENV = { ...ENV, GIT_ALLOW_PROTOCOL: 'none' }
/** git's own calls outside git(): no hook and no watcher where a container chat ran. */
const boxSafe = (root: string) => boxRan(root) ? SAFE : []

// These look inside a folder that counts as a repo of its own, which a container chat can make of any.
const LOOKS_INSIDE = new Set(['stash', 'switch', 'pull', 'add', 'rm', 'restore'])
/** Why one of those must not run: such a folder of the index, or of a commit the command names, is one git may not run in. only: just these paths. */
async function insideProblem(root: string, commits: string[] = [], only?: string[]): Promise<string | undefined> {
  const lists = await Promise.all([['ls-files', '-s', '-z'], ...commits.map(c => ['ls-tree', '-r', '-z', '--full-tree', c])].map(a => gitBuf(['-C', root, ...a])))
  const links = new Set(lists.flatMap(l => l.out.toString().split('\0')).filter(l => l.startsWith('160000 ')).map(l => l.slice(l.indexOf('\t') + 1)))
  for (const l of links) {
    const dir = path.join(root, l)
    if ((only && !only.some(p => p === '.' || l === p || l.startsWith(p.replace(/\/$/, '') + '/'))) || !fs.lstatSync(path.join(dir, '.git'), { throwIfNoEntry: false })) continue
    if (gitProblem(dir)) return `The folder ${l} counts as a repo of its own, and a chat in a container may have changed its .git, so nothing was done. Look at ${path.join(dir, '.git')}: put it back, or delete it if you do not know it, then try again`
    const deeper = await insideProblem(dir)
    if (deeper) return deeper
  }
  return undefined
}

/** The repo's hooks folder, when a container chat can write it: one named by core.hooksPath among the files, as husky does. */
async function looseHooks(root: string): Promise<string | undefined> {
  if (!boxRan(root)) return undefined
  const named = (await exec('git', ['-C', root, 'config', '--type=path', '--get', 'core.hooksPath'], QUICK)).out.trim(), dir = path.resolve(root, named)
  return named && dir !== path.join(gitDirs(root).common, 'hooks') && (dir.startsWith(root + path.sep) || boxWrites(dir)) ? dir : undefined
}

/** git where a container chat ran: none of the files it can write makes git run a program. */
async function boxedGit(root: string, args: string[], timeoutMs: number, input?: string | Buffer): Promise<Ran> {
  const [v, ...rest] = verb(args), pop = v === 'stash' && rest[0] === 'pop', cut = rest.indexOf('--')
  if (LOOKS_INSIDE.has(v)) {
    const named = (cut < 0 ? rest : rest.slice(0, cut)).filter(a => !a.startsWith('-'))
    const bad = await insideProblem(root, [...named, ...(v === 'pull' ? ['@{u}'] : pop ? ['stash@{0}'] : [])], cut < 0 ? undefined : rest.slice(cut + 1))
    if (bad) return { ok: false, out: '', err: bad, refused: true }
  }
  const head = args.slice(0, args.length - rest.length - 1)
  // Quiet: else these two end with a look at every submodule.
  const call = ['fetch', 'pull', 'push'].includes(v) ? [v, '--recurse-submodules=no', ...rest] : v === 'switch' ? [v, '-q', ...rest] : pop ? [v, 'pop', '-q', ...rest.slice(1)] : [v, ...rest]
  return exec('git', ['-C', root, ...head, '-c', 'submodule.recurse=false', ...(await looseHooks(root) ? ['-c', 'core.hooksPath=/dev/null'] : []), ...call], timeoutMs, undefined, input)
}

/** A read with no write to the index either. */
export const safeGit = (root: string, args: string[], timeoutMs?: number) => git(root, ['-c', 'diff.autoRefreshIndex=false', '-c', 'submodule.recurse=false', ...args], timeoutMs)

const LFS = new Set(['filter.lfs.clean\ngit-lfs clean -- %f', 'filter.lfs.smudge\ngit-lfs smudge -- %f', 'filter.lfs.process\ngit-lfs filter-process'])

/** The keys like this that the repo's own config sets; undefined when it cannot be read. The user's global config is theirs. */
export async function repoKeys(root: string, like: string): Promise<string[] | undefined> {
  const keys = await configKeys(root, like)
  return Array.isArray(keys) ? keys : undefined
}
async function configKeys(root: string, like: string): Promise<string[] | Ran> {
  const r = await safeGit(root, ['config', '--includes', '--show-scope', '-z', '--get-regexp', like])
  // Exit 1 is no such key.
  if (!r.ok && !r.err.startsWith('Command failed')) return r
  // scope, then key and value, each ended by a NUL.
  const f = r.out.split('\0')
  return f.flatMap((scope, i) => i % 2 === 0 && (scope === 'local' || scope === 'worktree') && !LFS.has(f[i + 1]) ? [f[i + 1].split('\n')[0]] : [])
}
export const OWN_GIT = 'this repo sets its own git commands'
/** Keys that name a program git, or git-lfs under it (lfs.extension.<name>.clean), runs on a file's text. */
export const FILTERS = '(filter|lfs)\\..*\\.(clean|smudge|process)'

/** A read nobody pressed: the filters and merge drivers the repo itself names are off, so a file they change shows as git stores it. */
export async function readGit(root: string, args: string[], timeoutMs?: number): Promise<Ran> {
  const keys = await configKeys(root, `^(${FILTERS}|merge\\..*\\.driver)$`)
  // -c ends the key at the first =, and git-lfs does not read -c.
  if (!Array.isArray(keys) && keys.refused) return keys
  if (!Array.isArray(keys) || keys.some(k => k.includes('=') || k.startsWith('lfs.'))) return { ok: false, out: '', err: OWN_GIT }
  const off = keys.flatMap(k => k.startsWith('merge.') ? [`${k}=git merge-file -q %A %O %B`] : ['clean', 'smudge', 'process'].map(p => `${k.replace(/[^.]+$/, p)}=`).concat(k.replace(/[^.]+$/, 'required=false')))
  return safeGit(root, [...new Set(off)].flatMap(k => ['-c', k]).concat(args), timeoutMs)
}
/** For a diff: no program of the repo, and a submodule only when its commit moved, since looking inside runs git on its config. */
export const PLAIN_DIFF = ['--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty', '--submodule=short']
/** A patch that git apply reads whatever his own git config says about diffs. */
const PATCH = [...PLAIN_DIFF, '--binary', '-M', '--no-color', '--src-prefix=a/', '--dst-prefix=b/', '-U3']
/** And put on main as it is: apply.whitespace can change his text or refuse it. */
const APPLY = ['apply', '--binary', '--whitespace=nowarn']
export const STATUS = ['status', '--porcelain=v2', '--branch', '-z', '-uall', '--ignore-submodules=dirty']

/** The first line of stderr worth showing. */
export const why = (r: Ran) => r.err.split('\n').filter(l => !/^\s*hint:/i.test(l)).map(l => l.replace(/^(error|fatal|remote): /i, '').trim()).find(Boolean) ?? 'git failed'

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
const no = (text: string): GitResult => ({ ok: false, text })

/** `git status --porcelain=v2 --branch -z -uall`. */
export function parseRepoStatus(out: string): Status {
  const s: Status = { ahead: 0, behind: 0, files: [] }
  const parts = out.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const row = parts[i], f = row.split(' ')
    if (row.startsWith('# branch.head ')) { if (f[2] !== '(detached)') s.branch = row.slice(14) }
    else if (row.startsWith('# branch.upstream ')) s.upstream = row.slice(18)
    else if (row.startsWith('# branch.ab ')) { s.ahead = Math.abs(Number(f[2])) || 0; s.behind = Math.abs(Number(f[3])) || 0 }
    else if (row.startsWith('1 ')) s.files.push({ path: f.slice(8).join(' '), status: f[1].includes('D') ? 'deleted' : f[1].includes('A') ? 'added' : 'modified' })
    else if (row.startsWith('2 ')) s.files.push({ path: f.slice(9).join(' '), status: 'renamed', from: parts[++i] })
    else if (row.startsWith('u ')) s.files.push({ path: f.slice(10).join(' '), status: 'conflict' })
    else if (row.startsWith('? ')) s.files.push({ path: row.slice(2), status: 'untracked' })
  }
  return s
}

/** The one sync button: publish with no upstream, pull when behind (diverged too), push when ahead, else fetch. */
export function syncAction(s: Pick<Status, 'upstream' | 'ahead' | 'behind'> & { branch?: string }): { kind: 'publish' | 'pull' | 'push' | 'fetch'; label: string } {
  if (!s.upstream) return { kind: 'publish', label: 'Publish branch' }
  if (s.behind) return { kind: 'pull', label: `Pull ${s.behind}` }
  if (s.ahead) return { kind: 'push', label: `Push ${s.ahead}` }
  return { kind: 'fetch', label: 'Fetch' }
}

/** https://github.com/<owner>/<repo> from an https, git@ or ssh:// remote; undefined for anything else. */
export function githubRepo(url: string): string | undefined {
  const m = /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url.trim())
  if (!m || m[1].startsWith('.') || m[2].startsWith('.')) return undefined
  return `https://github.com/${m[1]}/${m[2]}`
}

/** A quick check; git check-ref-format has the last word. */
export function branchProblem(name: string): string | undefined {
  if (!name || name.length > 200) return 'Give a branch name'
  if (name === '@') return '"@" is not a valid branch name'
  if (/^[-+]/.test(name) || /[\s~^:?*[\\]|\.\.|@\{/.test(name)) return `"${name}" is not a valid branch name`
  return undefined
}

export function commitArgs(summary: string, description: string): string[] | string {
  const s = summary.trim(), d = description.trim()
  if (!s) return 'Write a commit summary first'
  return d ? ['commit', '-m', s, '-m', d] : ['commit', '-m', s]
}

/** Only files git status lists, by their exact repo-relative path; a string says why not. */
export function pickFiles(listed: RepoFile[], asked: string[]): RepoFile[] | string {
  if (!asked.length) return 'Check at least one file'
  const got: RepoFile[] = []
  for (const p of new Set(asked)) {
    const f = listed.find(x => x.path === p)
    if (!f || !insideCwd('/r', p) || (f.from && !insideCwd('/r', f.from))) return `${p} is not in this repo's changes`
    got.push(f)
  }
  return got
}

/** read: git for a button press, which runs the repo's filters like the commit after it. */
export const status = async (root: string, read: typeof git = readGit) => {
  const r = await read(root, STATUS)
  if (!r.ok) throw new Error(why(r))
  return parseRepoStatus(r.out)
}
const config = async (root: string, key: string) => (await git(root, ['config', '--get', key])).out.trim()
const branches = async (root: string) => (await git(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads'])).out.split('\n').filter(Boolean)

/** Where a push goes: the branch's own upstream, or origin when it has none yet (publish). Never another remote by default. */
async function pushTarget(root: string, s: Status): Promise<{ remote: string; name: string; publish: boolean }> {
  const b = s.branch ?? ''
  if (!s.upstream) return { remote: 'origin', name: b, publish: true }
  const merge = await config(root, `branch.${b}.merge`)
  const remote = (await config(root, `branch.${b}.remote`)) || 'origin', name = merge.replace(/^refs\/heads\//, '') || b
  // A feature branch made with --track origin/main publishes under its own name instead.
  if (MAIN.test(name) && !MAIN.test(b)) return { remote, name: b, publish: true }
  return { remote, name, publish: false }
}

// HEAD:refs/heads/<name> so a branch name can never read as a flag or a +force refspec.
const push = async (root: string, t: { remote: string; name: string; publish: boolean }) =>
  await noRemote(root, t.remote) ?? git(root, ['push', ...(t.publish ? ['-u'] : []), t.remote, `HEAD:refs/heads/${t.name}`], SLOW)

/** Where a container chat ran: git also takes a folder for the remote, or an address from an old file in .git, and a push runs the hooks there. */
async function noRemote(root: string, remote: string): Promise<Ran | undefined> {
  if (!boxRan(root) || ONLINE.test(remote) || await config(root, `remote.${remote}.url`)) return undefined
  return { ok: false, out: '', err: `This repo has no remote named ${remote}, so there is nowhere to push to. Add it first: git remote add ${remote} <address>` }
}

let ghAt: string | undefined
/** VS Code's PATH often lacks Homebrew's bin. A miss is not cached, so installing gh later works. */
export const ghPath = async () => (ghAt ??= (await cliPath('gh')) ?? ['/opt/homebrew/bin/gh', '/usr/local/bin/gh', path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'GitHub CLI', 'gh.exe')].find(f => fs.existsSync(f)))

const prs = new Map<string, { at: number; pr?: RepoView['pr'] }>()
const PR_MS = 2 * 60_000
async function prFor(root: string, repo: string, branch: string, gh: string): Promise<RepoView['pr']> {
  const key = `${repo}\n${branch}`, hit = prs.get(key)
  if (hit && Date.now() - hit.at < PR_MS) return hit.pr
  const r = await exec(gh, ['pr', 'view', branch, '--repo', repo.replace('https://github.com/', ''), '--json', 'url,state,title,number,additions,deletions,baseRefName'], QUICK, root)
  let pr: RepoView['pr']
  try {
    const j = JSON.parse(r.out)
    if (typeof j.url === 'string') pr = { url: j.url, state: String(j.state), title: String(j.title), number: Number(j.number) || undefined, additions: Number(j.additions) || 0, deletions: Number(j.deletions) || 0, base: typeof j.baseRefName === 'string' ? j.baseRefName : undefined }
  } catch { /* none, or gh not signed in */ }
  prs.set(key, { at: Date.now(), pr })
  return pr
}

type Ci = NonNullable<RepoView['ci']>
const RUN_MS = 30_000
const FAILED = new Set(['failure', 'timed_out', 'startup_failure'])
const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined)

/** `gh run list --json ...` and `gh run view --json jobs` as the CI card's run; undefined with no run. */
export function parseRun(list: string, view?: string): Ci | undefined {
  let r: Record<string, unknown> | undefined, jobs: unknown[] = []
  try { r = JSON.parse(list)[0] } catch { return undefined }
  if (!r || typeof r.databaseId !== 'number' || !text(r.url)) return undefined
  try { jobs = view ? JSON.parse(view).jobs ?? [] : [] } catch { /* none yet */ }
  const conclusion = text(r.conclusion)
  return {
    id: r.databaseId, workflow: text(r.workflowName) ?? 'Workflow', status: String(r.status), ...(conclusion ? { conclusion } : {}), url: String(r.url),
    sha: String(r.headSha ?? '').slice(0, 7), at: Date.parse(String(r.updatedAt)) || 0,
    jobs: (Array.isArray(jobs) ? jobs : []).map(j => {
      const o = j as { name?: unknown; status?: unknown; conclusion?: unknown; steps?: { name?: unknown; conclusion?: unknown }[] }
      const c = text(o.conclusion), step = c && FAILED.has(c) ? text(o.steps?.find(st => FAILED.has(String(st.conclusion)))?.name) : undefined
      return { name: text(o.name) ?? 'job', status: String(o.status), ...(c ? { conclusion: c } : {}), ...(step ? { step } : {}) }
    }),
  }
}

const runs = new Map<string, { at: number; ci?: Ci }>()
/** The branch's newest Actions run; cached shorter while it runs. */
async function runFor(root: string, repo: string, branch: string, gh: string): Promise<Ci | undefined> {
  const key = `${repo}\n${branch}`, hit = runs.get(key)
  if (hit && Date.now() - hit.at < (hit.ci && hit.ci.status !== 'completed' ? RUN_MS : PR_MS)) return hit.ci
  const R = ['--repo', repo.replace('https://github.com/', '')]
  const l = await exec(gh, ['run', 'list', ...R, '--branch', branch, '--limit', '1', '--json', 'databaseId,status,conclusion,workflowName,url,headSha,updatedAt'], QUICK, root)
  const first = l.ok ? parseRun(l.out) : undefined
  // Jobs for the dots row: one more call only when the run changed.
  const same = !!first && hit?.ci?.id === first.id && hit.ci.at === first.at
  const ci = same ? hit!.ci : first && parseRun(l.out, (await exec(gh, ['run', 'view', String(first.id), ...R, '--json', 'jobs'], QUICK, root)).out)
  runs.set(key, { at: Date.now(), ci })
  return ci
}

type Merge = NonNullable<RepoView['merge']>
const CUT = 120

/** The branch a PR would merge into: the PR's base, else origin/HEAD's, else main or master. ref prefers the remote-tracking one. */
export function pickBase(prBase: string | undefined, originHead: string, refs: string[], remote: string): { name: string; ref: string } | undefined {
  const names = prBase ? [prBase] : [originHead.startsWith(`${remote}/`) ? originHead.slice(remote.length + 1) : '', 'main', 'master'].filter(Boolean)
  for (const name of names) {
    if (branchProblem(name)) continue
    const ref = [`${remote}/${name}`, name].find(r => refs.includes(r))
    if (ref) return { name, ref }
  }
  return undefined
}

/** `git merge-tree --write-tree -z --name-only --no-messages`: the merged tree, then each conflicted path. undefined when git is too old (< 2.38). */
export function parseMergeTree(out: string): { tree: string; files: string[] } | undefined {
  const [tree, ...rest] = out.split('\0')
  if (!/^[0-9a-f]{40,64}$/.test(tree)) return undefined
  return { tree, files: [...new Set(rest.filter(Boolean))] }
}

/** The first conflict hunk in a merged file: the first line where the two sides differ, numbered as in ours. */
export function firstConflict(text: string): { line: number; ours: string; theirs: string } | undefined {
  const lines = text.split(/\r?\n/)
  const start = lines.findIndex(l => l.startsWith('<<<<<<<'))
  if (start < 0) return undefined
  const ours: string[] = [], theirs: string[] = []
  let side: string[] | undefined = ours
  for (const l of lines.slice(start + 1)) {
    if (l.startsWith('>>>>>>>')) break
    if (l.startsWith('|||||||')) side = undefined
    else if (l === '=======') side = theirs
    else side?.push(l)
  }
  let k = 0
  while (k < ours.length && k < theirs.length && ours[k] === theirs[k]) k++
  if (k >= ours.length && k >= theirs.length) k = 0
  const cut = (s = '') => s.trim().slice(0, CUT)
  return { line: start + 1 + k, ours: cut(ours[k]), theirs: cut(theirs[k]) }
}

const SIDE: Record<string, LaneCommit['side']> = { '>': 'head', '<': 'base', '-': 'fork' }

/** `git log --format=%h%x00%an%x00%ae%x00%ct` rows, plus `%x00%m%x00%s` for the card's lanes; my own email reads as You. */
export function parseCommits(out: string, me: string): LaneCommit[] {
  return out.split('\n').filter(Boolean).map(l => {
    const [hash, name, email, ct, mark, subject] = l.split('\0')
    const c: LaneCommit = { hash, author: me && email?.toLowerCase() === me.toLowerCase() ? 'You' : name, at: Number(ct) * 1000 }
    if (subject !== undefined) c.subject = subject
    if (mark && SIDE[mark]) c.side = SIDE[mark]
    return c
  })
}

/** `git diff --numstat -z`; a rename counts under its new path, a binary as 0 and 0. */
export function parseNumstat(out: string): { path: string; added: number; removed: number }[] {
  const parts = out.split('\0'), got: { path: string; added: number; removed: number }[] = []
  for (let i = 0; i < parts.length; i++) {
    const m = /^(-|\d+)\t(-|\d+)\t(.*)$/.exec(parts[i])
    if (!m) continue
    const p = m[3] || (i += 2, parts[i])
    got.push({ path: p, added: Number(m[1]) || 0, removed: Number(m[2]) || 0 })
  }
  return got
}

// Kept out of Commit & push: agent files never get committed, wherever they sit.
const AGENT = /(^|\/)(\.claude|\.superpowers|\.playwright-mcp|docs\/superpowers)(\/|$)|(^|\/)(CLAUDE(\.local)?\.md|AGENTS\.md|skills-lock\.json|\.mcp\.json)$/
export const agentPath = (p: string) => AGENT.test(p)

/** Commit & push's split of git status. A rename touching an agent file stays out whole.
 *  held: deleted in the index but still on disk (untracked on purpose): the deletion ships, the file stays untracked. */
export function shipFiles(listed: RepoFile[]): { take: RepoFile[]; kept: RepoFile[]; held: Set<string> } {
  const held = new Set(listed.filter(f => f.status === 'deleted' && listed.some(u => u.status === 'untracked' && u.path === f.path)).map(f => f.path))
  const rest = listed.filter(f => !(f.status === 'untracked' && held.has(f.path)))
  const out = (f: RepoFile) => agentPath(f.path) || (!!f.from && agentPath(f.from))
  return { take: rest.filter(f => !out(f)), kept: rest.filter(out), held }
}
const shown = (f: RepoFile) => (f.from ? `${f.from} → ${f.path}` : f.path)
const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join('\0') === [...b].sort().join('\0')
const isLink = (p: string) => { try { return fs.lstatSync(p).isSymbolicLink() } catch { return false } }

// Never rewritten: binaries and lockfiles.
const RAW = /\.(vsix|png|jpe?g|gif|webp|ico|pdf|zip|gz|tgz|woff2?|ttf|otf|mp[34]|mov|wasm|exe|dll|so|dylib)$|(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock)$/i

type Scrubbed = { n: number; saved: Map<string, Buffer> }

/** Strips invisible characters from the lines this commit adds (lines already in HEAD stay as they are), in the working tree before staging.
 *  Skips symlinks, files with a NUL in the first 8 KB, and anything not plain UTF-8. saved: originals, for putBack. */
async function scrub(root: string, files: RepoFile[]): Promise<Scrubbed> {
  const got: Scrubbed = { n: 0, saved: new Map() }
  for (const f of files) {
    if (f.status === 'deleted' || RAW.test(f.path)) continue
    const full = path.join(root, f.path)
    if (!(await fs.promises.lstat(full).catch(() => undefined))?.isFile()) continue
    const buf = await fs.promises.readFile(full)
    if (buf.subarray(0, 8192).includes(0)) continue
    const raw = buf.toString('utf8')
    if (!Buffer.from(raw).equals(buf)) continue
    // ponytail: line multiset, not a real diff; a moved line counts as old.
    const head = await git(root, ['show', `HEAD:${f.from ?? f.path}`])
    const old = new Map<string, number>()
    if (head.ok) for (const l of head.out.split('\n')) old.set(l, (old.get(l) ?? 0) + 1)
    let count = 0
    const text = raw.split('\n').map((l, i) => {
      const k = old.get(l)
      if (k) { old.set(l, k - 1); return l }
      const c = cleanInvisible(l, i === 0)
      count += c.count
      return c.text
    }).join('\n')
    if (!count) continue
    got.saved.set(full, buf)
    await fs.promises.writeFile(full, text)
    got.n += count
  }
  return got
}

/** A failed add or commit: restore what scrub changed and stage it as it was. */
async function putBack(root: string, s: Scrubbed, paths: string[], err: string): Promise<GitResult> {
  if (!s.saved.size) return no(err)
  for (const [full, buf] of s.saved) await fs.promises.writeFile(full, buf)
  await stage(root, paths)
  return no(`${err}; cleaned files were put back`)
}
const removed = (n: number) => (n ? `. Removed ${plural(n, 'invisible character')}` : '')

/** git add -A on the paths git can match: a staged rename's old path is gone from disk and index, and add fails on it. */
async function stage(root: string, paths: string[]): Promise<Ran> {
  if (!paths.length) return { ok: true, out: '', err: '' }
  const indexed = new Set((await git(root, [LIT, 'ls-files', '-z', '--', ...paths])).out.split('\0'))
  const real = paths.filter(p => indexed.has(p) || fs.existsSync(path.join(root, p)) || isLink(path.join(root, p)))
  return real.length ? git(root, [LIT, 'add', '-A', '--', ...real]) : { ok: true, out: '', err: '' }
}

/** Unstages everything but keep, so a commit with no pathspec records just those and hooks write the real index. */
async function stageOnly(root: string, keep: string[]): Promise<Ran & { extra: string[] }> {
  const d = await git(root, [LIT, 'diff', '--cached', '--no-renames', '--name-only', '-z'])
  if (!d.ok) return { ...d, extra: [] }
  const k = new Set(keep), extra = d.out.split('\0').filter(p => p && !k.has(p))
  return { ...(extra.length ? await git(root, [LIT, 'reset', '-q', '--', ...extra]) : d), extra }
}

/** After a commit: puts the unstaged paths back as tree had them, skipping any the commit or a hook touched. */
async function restage(root: string, tree: string | undefined, paths: string[]): Promise<void> {
  if (!tree || !paths.length) return
  const names = async (args: string[]) => (await git(root, [LIT, ...args])).out.split('\0')
  const [made, now] = await Promise.all([names(['diff-tree', '--root', '--no-commit-id', '--no-renames', '-r', '--name-only', '-z', 'HEAD']), names(['diff', '--cached', '--no-renames', '--name-only', '-z'])])
  const touched = new Set([...made, ...now])
  const back = paths.filter(p => !touched.has(p))
  if (back.length) await git(root, [LIT, 'reset', '-q', tree, '--', ...back])
}

/** The message without attribution trailers. */
export const cleanMessage = (text: string) => text.split('\n').filter(l => !/^\s*(co-authored-by|claude-session):/i.test(l)).join('\n').trim()

const LANE_FORMAT = '--format=%h%x00%an%x00%ae%x00%ct%x00%m%x00%s'

/** HEAD against ref on two lanes, newest first, with the merge base they split at. */
async function readLanes(root: string, ref: string, me: string): Promise<NonNullable<RepoView['lanes']>> {
  const [log, fork] = await Promise.all([
    git(root, ['log', '-12', '--no-show-signature', '--left-right', LANE_FORMAT, `${ref}...HEAD`]),
    git(root, ['merge-base', 'HEAD', ref]),
  ])
  const at = fork.out.trim()
  const base = at ? parseCommits((await git(root, ['log', '-1', '--no-show-signature', LANE_FORMAT, at])).out, me)[0] : undefined
  return { against: ref, ...(base ? { fork: { ...base, side: 'fork' as const } } : {}), commits: parseCommits(log.out, me) }
}

// Keyed by both tips, so a refresh with nothing new runs no merge-tree.
const merges = new Map<string, { key: string; merge: Merge }>()

/** The PR card's data: how this branch stands against its base. Read only: merge-tree writes objects, never the worktree, index, HEAD or refs. */
export async function readMerge(root: string, branch: string, remote: string, prBase?: string): Promise<Merge | undefined> {
  const [head, refs, me] = await Promise.all([
    git(root, ['symbolic-ref', '-q', '--short', `refs/remotes/${remote}/HEAD`]),
    git(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads', `refs/remotes/${remote}`]),
    config(root, 'user.email'),
  ])
  const base = pickBase(prBase, head.out.trim(), refs.out.split('\n').filter(Boolean), remote)
  if (!base || base.name === branch) return undefined
  const tips = await git(root, ['rev-parse', 'HEAD', base.ref])
  if (!tips.ok) return undefined
  const key = `${base.ref} ${tips.out} ${me}`, hit = merges.get(root)
  if (hit?.key === key) return hit.merge
  const [log, count] = await Promise.all([
    git(root, ['log', '-8', '--no-show-signature', '--format=%h%x00%an%x00%ae%x00%ct', `${base.ref}...HEAD`]),
    git(root, ['rev-list', '--count', `HEAD..${base.ref}`]),
  ])
  const merge: Merge = { base: base.name, behind: Number(count.out.trim()) || 0, files: 0, conflicts: [], commits: parseCommits(log.out, me) }
  // Only a base that moved past the merge-base can conflict.
  if (merge.behind) {
    const t = parseMergeTree((await readGit(root, ['merge-tree', '--write-tree', '-z', '--name-only', '--no-messages', 'HEAD', base.ref])).out)
    if (!t) merge.conflicts = undefined
    else {
      merge.files = t.files.length
      merge.conflicts = await Promise.all(t.files.slice(0, 5).map(async p => {
        const [blob, by] = await Promise.all([
          git(root, ['cat-file', 'blob', `${t.tree}:${p}`]),
          git(root, [LIT, 'log', '-1', '--no-show-signature', '--format=%h%x00%an%x00%ae%x00%ct', `HEAD..${base.ref}`, '--', p]),
        ])
        return { path: p, by: parseCommits(by.out, me)[0]?.author ?? base.name, ...firstConflict(blob.out) }
      }))
    }
  }
  merges.set(root, { key, merge })
  return merge
}

export async function gitState(workspace: string | undefined): Promise<GitState | null> {
  if (!workspace) return null
  const { ok, out } = await readGit(workspace, ['status', '--porcelain=v2', '--branch', '--ignore-submodules=dirty'], 5000)
  return ok && out ? parseGitStatus(out) : null
}

/** Changes below the chat folder, including untracked files. */
export async function readChanges(cwd: string, base = 'HEAD'): Promise<ChangedFile[]> {
  const read = async (...args: string[]) => (await readGit(cwd, ['-c', 'core.quotePath=false', ...args], 10_000)).out
  const [numstat, diff, others] = await Promise.all([
    read('diff', base, ...PLAIN_DIFF, '--relative', '--no-renames', '--numstat'),
    read('diff', base, ...PLAIN_DIFF, '--relative', '--no-renames', '--no-color'),
    read('ls-files', '--others', '--exclude-standard'),
  ])
  const untracked = await Promise.all(others.split('\n').filter(f => f && insideCwd(cwd, f)).slice(0, FILES_MAX).map(async f => {
    try {
      const full = await safeFile(cwd, f)
      if (!full) return { path: f, link: true }
      const { size, mtimeMs } = await fs.promises.stat(full), rev = `${size}:${mtimeMs}`
      if (size > UNTRACKED_BYTES) return { path: f, rev }
      const buf = await fs.promises.readFile(full)
      return buf.includes(0) ? { path: f, rev, binary: true } : { path: f, rev, text: buf.toString('utf8') }
    } catch { return { path: f } }
  }))
  return parseChanges(numstat, diff, untracked)
}

const roots = new Map<string, string>()
export const repoRoot = async (cwd: string) => {
  const hit = roots.get(cwd)
  if (hit && fs.existsSync(path.join(hit, '.git')) && !(cwd !== hit && fs.existsSync(path.join(cwd, '.git')))) return hit
  roots.delete(cwd)
  const r = await git(cwd, ['rev-parse', '--show-toplevel'])
  if (!r.ok) return undefined
  const root = r.out.trim()
  roots.set(cwd, root)
  return root
}

/** The worktree's folder and its main checkout, or undefined in a plain checkout (git dir equals the common dir). */
async function worktreeOf(root: string): Promise<{ wt: string; main: string } | undefined> {
  const r = await git(root, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--show-toplevel'])
  const [dir, common, top] = r.out.trim().split('\n')
  return r.ok && top && dir !== common && path.basename(common) === '.git' ? { wt: top, main: path.dirname(common) } : undefined
}

const WT_DIR = /^(.*[\\/]\.claude[\\/]worktrees[\\/][^\\/]+)/

const WT_IDLE_MS = 10 * 60_000
const WT_FAST_MS = 2 * 60_000
const wasLive = new WeakMap<Map<string, number | undefined>, Set<string>>()
export const realOf = (p: string) => { try { return fs.realpathSync.native(p) } catch { return p } }

/**
 * Worktree folders that have had no live chat for 10 minutes straight. seen carries the state between calls:
 * a worktree maps to when it was first seen without a live chat, or undefined while one is live. Keys are real paths.
 * fast collects the ones a chat was seen live in that have had none for 2 minutes, so a live flag that blinks off for a refresh
 * or two never removes a folder under a running chat. Never seen live: the 10 minutes.
 */
export function endedWorktrees(seen: Map<string, number | undefined>, chats: { live: boolean; cwd: string }[], now = Date.now(), onDisk: string[] = [], fast: string[] = []): string[] {
  const live = new Set(chats.flatMap(c => { const w = c.live ? WT_DIR.exec(c.cwd)?.[1] : undefined; return w ? [realOf(w)] : [] }))
  // Left over from before a reload, or from a chat that moved in after starting: start its clock now.
  for (const w of onDisk.map(realOf)) if (!live.has(w) && !seen.has(w)) seen.set(w, now)
  const ended: string[] = []
  for (const [w, since] of seen) {
    if (live.has(w)) continue
    const had = wasLive.get(seen) ?? wasLive.set(seen, new Set()).get(seen)!
    if (since === undefined) { seen.set(w, now); had.add(w) }
    else if (now - since >= WT_IDLE_MS) { ended.push(w); seen.delete(w); had.delete(w) }
    else if (had.has(w) && now - since >= WT_FAST_MS) { fast.push(w); had.delete(w) }
  }
  for (const w of live) seen.set(w, undefined)
  return ended
}

/** Chats for the sweep: a chat killed without SessionEnd (a window reload) keeps its progress row, so its worktree counts as live until a resume or the row goes stale. */
export const sweepChats = (chats: { live: boolean; cwd: string }[], progress: { cwd: string }[]) => [...chats, ...progress.map(p => ({ live: true, cwd: p.cwd }))]

/** Folders under <repo>/.claude/worktrees for the repos these chats run in, plus any other repo roots given (every known project). */
export function worktreeDirs(cwds: string[], extra: string[] = []): string[] {
  const roots = new Set([...cwds.map(c => WT_DIR.exec(c)?.[1].replace(/[\\/]\.claude[\\/]worktrees[\\/][^\\/]+$/, '') ?? c), ...extra])
  return [...roots].flatMap(r => { const d = path.join(r, '.claude', 'worktrees'); try { return fs.readdirSync(d).map(n => path.join(d, n)) } catch { return [] } })
}

/** repo/.claude/worktrees/<slug> on branch worktree-<slug>, from the repo's HEAD, so the chat starts in it as a plain checkout. */
export async function addWorktree(repo: string, slug: string): Promise<{ ok: true; dir: string } | { ok: false; error: string }> {
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(slug)) return { ok: false, error: 'Not a usable worktree name' }
  // No commit yet: nothing to branch from, so the chat runs in the main checkout.
  if (!(await git(repo, ['rev-parse', '--verify', '-q', 'HEAD'])).ok) return { ok: true, dir: repo }
  const dir = path.join(repo, '.claude', 'worktrees', slug)
  const r = await git(repo, ['worktree', 'add', '-q', '-b', `worktree-${slug}`, dir, 'HEAD'], SLOW)
  if (!r.ok) return { ok: false, error: `Could not create the worktree: ${why(r)}` }
  // Where it starts, for otherFork; the reflog says so too but expires.
  const start = (await git(dir, ['rev-parse', 'HEAD'])).out.trim()
  if (start) await git(repo, ['config', `branch.worktree-${slug}.switchboardFork`, start])
  excludeWorktrees(repo)
  await bringNotes(repo, dir)
  return { ok: true, dir }
}

/** Where a worktree keeps each Autopilot note as it last matched the project's: in its git dir, so it goes with the worktree. */
async function notesBase(wt: string): Promise<string> {
  const r = await git(wt, ['rev-parse', '--absolute-git-dir'])
  if (!r.ok) throw new Error(why(r))
  return path.join(r.out.trim(), 'switchboard-autopilot')
}

/** Copies what an Autopilot round reads first into a new worktree, since git leaves .switchboard out. If that fails the chat still starts. */
async function bringNotes(main: string, wt: string): Promise<void> {
  try {
    excludeSwitchboard(main)
    const start = await notesBase(wt)
    fs.mkdirSync(start, { recursive: true })
    for (const f of ['backlog.md', 'log.md', 'for-you.md']) {
      const from = path.join(main, AUTOPILOT_DIR, f), own = path.join(wt, AUTOPILOT_DIR, f), has = fs.existsSync(from)
      // Where git tracks or would show them they are its to carry.
      if (!(await git(wt, ['check-ignore', '-q', own])).ok) continue
      if (has) {
        fs.mkdirSync(path.dirname(own), { recursive: true })
        fs.copyFileSync(from, own)
      }
      // The base goes last: with a base and no copy, the run's first line would replace the project's whole file.
      fs.writeFileSync(path.join(start, f), has ? fs.readFileSync(own) : '', { mode: 0o600 })
    }
  } catch { /* returnNotes merges a note without a base whole */ }
}

/** Both sides' lines of a note, less the table rows that one side removed, edited or moved and the other side's edit next to them would bring back. */
function unionNote(to: string, base: string, own: string, was?: Buffer): Buffer {
  // --diff3 keeps what each side added in one piece. With no base every line counts as added, so there the default style finds the common ones.
  const r = spawnSync('git', ['-c', 'merge.conflictStyle=merge', 'merge-file', '-p', '--union', ...(was ? ['--diff3'] : []), to, base, own], { timeout: SLOW, maxBuffer: 64 << 20, windowsHide: true, env: ENV })
  if (r.status !== 0) throw new Error(`could not merge ${path.basename(to)}`)
  if (!was) return r.stdout
  // latin1: every byte comes back as it was.
  const lines = (b: Buffer) => b.toString('latin1').split('\n')
  // Each line counts for the file and for its heading: an item moved from Next to Done is gone from one and new in the other.
  const count = (ls: string[]) => {
    const n = new Map<string, number>()
    let head = ''
    for (const l of ls) {
      if (l.startsWith('#')) head = l
      for (const k of [l, `${head}\n${l}`]) n.set(k, (n.get(k) ?? 0) + 1)
    }
    return n
  }
  const out = lines(r.stdout), left = count(out)
  const sides = [fs.readFileSync(to), fs.readFileSync(own), was].map(b => count(lines(b)))
  const of = (k: string) => { const [m, t, o] = sides.map(s => s.get(k) ?? 0); return { gone: m < o || t < o, due: Math.max(m + t - o, Math.min(m, t)) } }
  let head = ''
  return Buffer.from(out.filter(l => {
    if (l.startsWith('#')) head = l
    const k = `${head}\n${l}`
    if (!l.startsWith('|') || !of(k).gone || [l, k].some(x => left.get(x)! <= of(x).due)) return true
    for (const x of [l, k]) left.set(x, left.get(x)! - 1)
    return false
  }).join('\n'), 'latin1')
}

/** Brings a worktree's Autopilot notes back into the project: new files are copied, and a note both sides changed keeps the lines of both. Throws when one cannot be written. */
async function returnNotes(main: string, wt: string): Promise<void> {
  if (!fs.existsSync(path.join(wt, AUTOPILOT_DIR))) return
  // Only what git leaves out: the merge itself carries the rest.
  const start = await notesBase(wt), ls = await git(wt, [LIT, 'ls-files', '-o', '-i', '--exclude-standard', '-z', '--', AUTOPILOT_DIR])
  if (!ls.ok) throw new Error(why(ls))
  const read = (f: string) => fs.existsSync(f) ? fs.readFileSync(f) : undefined
  for (const file of ls.out.split('\0').filter(Boolean)) {
    const own = path.join(wt, file), f = path.relative(AUTOPILOT_DIR, file), base = path.join(start, f)
    // last-run.json: every run's name before 0.21.318, so a run going in the project would read it as its own.
    if (f === 'last-run.json' || !fs.lstatSync(own).isFile()) continue
    let to = path.join(main, file)
    try { to = fs.realpathSync(to) } catch { /* new there */ }
    const theirs = fs.readFileSync(own), was = read(base)
    if (was?.equals(theirs)) continue
    for (const d of [to, base]) fs.mkdirSync(path.dirname(d), { recursive: true })
    // Other worktrees of the project may close right now, here or in another window: no await from the read to the write.
    withLock(`${to}.lock`, () => {
      const mine = read(to), tmp = `${to}.${process.pid}.tmp`, nextBase = `${base}.tmp`
      // An emptied note counts as deleted there: the project keeps its own.
      if (mine && !theirs.toString('latin1').trim()) return
      let next: Buffer | undefined = mine?.equals(theirs) ? undefined : theirs
      if (next && mine && !was?.equals(mine)) {
        // The project's stays; the worktree's is in .git/switchboard-merged with its other ignored files.
        if (!f.endsWith('.md')) return
        if (!was) fs.writeFileSync(nextBase, '')
        next = unionNote(to, was ? base : nextBase, own, was)
      }
      // A worktree that stays after all brings back only what is new since. Written before the note: a retry with the old base would add it again.
      fs.writeFileSync(nextBase, theirs, { mode: 0o600 })
      if (next) {
        try {
          fs.writeFileSync(tmp, next, { mode: fs.statSync(mine ? to : own).mode & 0o777 })
          replaceFile(tmp, to)
        } finally { fs.rmSync(tmp, { force: true }) }
      }
      replaceFile(nextBase, base)
    }, 1_000)
  }
}

/** returnNotes, answering why they did not go back, if so. */
const notesLost = (main: string, wt: string) => returnNotes(main, wt).then(() => undefined, (err: Error) => `its Autopilot notes did not go back to the project (${err.message})`)

/** The branch's PR state on GitHub when its head is exactly this commit; undefined with no gh, no GitHub remote or another head. */
async function prState(main: string, branch: string, sha: string): Promise<string | undefined> {
  const gh = await ghPath()
  const repo = githubRepo((await git(main, ['remote', 'get-url', 'origin'])).out)
  if (!gh || !repo) return undefined
  const r = await exec(gh, ['pr', 'view', branch, '--repo', repo.replace('https://github.com/', ''), '--json', 'state,headRefOid'], QUICK, main)
  try { const j = JSON.parse(r.out); return j.headRefOid === sha ? String(j.state) : undefined } catch { return undefined }
}

export const pidAlive = (pid: number) => { try { process.kill(pid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' } }

/** Unlocks a worktree whose lock names a pid that is no longer running (Claude Code locks its own). False while it stays locked. */
async function unlockStale(main: string, wt: string): Promise<boolean> {
  const block = (await git(main, ['worktree', 'list', '--porcelain'])).out.split('\n\n').find(b => b.split('\n')[0] === `worktree ${wt}`)
  const lock = block?.split('\n').find(l => l === 'locked' || l.startsWith('locked '))
  if (lock === undefined) return true
  const pid = /\bpid (\d+)/.exec(lock)?.[1]
  if (!pid || pidAlive(Number(pid))) return false
  return (await git(main, ['worktree', 'unlock', wt])).ok
}

/**
 * Removes a worktree with no changes once its work is merged: its branch is in the main checkout's HEAD, or its PR is merged
 * on GitHub with that very head (a squash never makes an ancestor, so the branch goes with -D). Anything else stays.
 * Its gitignored files are copied to .git/switchboard-merged first; if that fails it stays.
 */
export async function cleanWorktree(wt: string, pr: (main: string, branch: string, sha: string) => Promise<string | undefined> = prState): Promise<boolean> {
  const w = await worktreeOf(wt)
  if (!w || !fs.existsSync(wt)) return false
  const branch = (await git(wt, ['rev-parse', '--abbrev-ref', 'HEAD'])).out.trim()
  if (!branch || branch === 'HEAD') return false
  if ((await status(wt)).files.length) return false
  const ancestor = (await git(w.main, ['merge-base', '--is-ancestor', branch, 'HEAD'])).ok
  if (!ancestor && await pr(w.main, branch, (await git(wt, ['rev-parse', 'HEAD'])).out.trim()) !== 'MERGED') return false
  if (!(await unlockStale(w.main, w.wt))) return false
  const kept = keptDir(w.main, w.wt)
  try { await saveIgnored(w.wt, path.join(kept, 'ignored')) } catch { fs.rmSync(kept, { recursive: true, force: true }); return false }
  if (!(await removeTree(w.main, w.wt)).ok) { fs.rmSync(kept, { recursive: true, force: true }); return false }
  await git(w.main, ['branch', ancestor ? '-d' : '-D', branch])
  return true
}

// A new chat's worktree exists seconds before its claude shows up live; a merge then would pull the folder out from under it.
const STARTING_MS = 5 * 60_000
/** True while a worktree is younger than STARTING_MS (git writes its .git file once, at add). */
export const startingTree = (wt: string, now = Date.now()) => { try { return now - fs.statSync(path.join(wt, '.git')).mtimeMs < STARTING_MS } catch { return false } }

/** True for a worktree folder (real path) that a live chat runs in, or one just made for a chat still starting. held: counts a chat the live flag misses (a Codex terminal still open). */
export const liveIn = (chats: { live: boolean; cwd: string; sessionId?: string }[], held: (sessionId: string) => boolean = () => false) => (wt: string) =>
  startingTree(wt) || chats.some(c => { if (!c.live && !(c.sessionId && held(c.sessionId))) return false; const d = realOf(c.cwd); return d === wt || d.startsWith(wt + path.sep) })

/** Worktree chats (sessionId to cwd) that merge back once the chat ends: queued by Approve, or by Merge into main while the chat runs. A reload drops it; Merge all picks those up. */
export const mergeOnEnd = new Map<string, string>()
export const inWorktree = (cwd: string) => WT_DIR.test(cwd)
/** Takes the queued worktrees whose chat has ended off the queue and returns [sessionId, folder] pairs. */
export function endedMerges(queue: Map<string, string>, live: (wt: string) => boolean): [string, string][] {
  const out: [string, string][] = []
  for (const [id, cwd] of queue) {
    const wt = WT_DIR.exec(cwd)?.[1]
    if (!wt || !fs.existsSync(wt)) { queue.delete(id); continue }
    if (live(realOf(wt))) continue
    queue.delete(id)
    out.push([id, wt])
  }
  return out
}

const RETRY_MS = 10 * 60_000
/** The worktree folder a path is in, if any. */
export const worktreeFolder = (cwd: string) => WT_DIR.exec(cwd)?.[1]
/** The checkout a worktree folder hangs off. */
export const mainOf = (wt: string) => wt.replace(/[\\/]\.claude[\\/]worktrees[\\/][^\\/]+$/, '')
/** The project a new chat asked for in this folder belongs to: a worktree's checkout, unless the worktree is listed itself. */
export const chatProject = (folder: string, projects: { path: string }[]) => projects.some(p => p.path === folder) ? folder : mainOf(worktreeFolder(folder) ?? folder)
/** The worktree this folder is in, while it exists. Marked as just made (startingTree), so no merge takes it before its new chat is live. */
export function claimTree(folder: string): string | undefined {
  const wt = worktreeFolder(folder), now = new Date()
  if (!wt) return undefined
  try { fs.utimesSync(path.join(wt, '.git'), now, now); return wt } catch { return undefined }
}
/** Auto merge: queues a worktree whose chat ended, keyed by its folder. Not while Approve already queued it or any window tried it in the last 10 minutes. */
export function queueEnded(queue: Map<string, string>, wt: string, on = true, now = Date.now()): void {
  if (!on || [...queue.values()].some(c => { const q = worktreeFolder(c); return !!q && realOf(q) === realOf(wt) })) return
  if (!triedLately(wt, now)) queue.set(wt, wt)
}
/** Auto merge gave up on this very folder: a new worktree under the old name is made after the mark, so it starts fresh. */
const gaveUpOn = (n: MergeNote | undefined, wt: string) => { try { return (n?.gaveUp?.[path.basename(wt)] ?? 0) > fs.statSync(wt).birthtimeMs } catch { return false } }
/** Any window tried this worktree in the last 10 minutes, or auto merge gave up on it. */
export const triedLately = (wt: string, now = Date.now()) => {
  const n = mergeNote(mainOf(wt)), k = path.basename(wt), at = n?.tried?.[k] ?? 0
  if (gaveUpOn(n, wt)) return true
  // A fix-up chat since the last try: merge again as soon as it ends. Not in its first minutes: other windows do not see it live yet and would merge again.
  const fix = n?.fixups?.[k]?.at ?? -1
  return now - at < retryGap(n?.fails?.[k]) && !(fix >= at && now - fix >= FIXUP_START_MS)
}
const FIXUP_START_MS = 2 * 60_000
const FIXUPS = 2
/** A kept worktree gets at most FIXUPS fix-up chats, counted across windows in the merge note. The main checkout (wt === main) gets one until its checks pass again.
 * None while the last one is in its first minutes: another window's merge can clash again before it sees that chat live. */
export const fixUpDue = (wt: string, now = Date.now()) => {
  const f = mergeNote(mainOf(wt))?.fixups?.[path.basename(wt)]
  return (f?.n ?? 0) < (mainOf(wt) === wt ? 1 : FIXUPS) && !(f && now - f.at < FIXUP_START_MS)
}
export function noteFixUp(wt: string, now = Date.now()): void {
  const main = mainOf(wt), k = path.basename(wt), n = mergeNote(main) ?? { text: '', ok: false, at: now }
  const fixups = { ...n.fixups, [k]: { n: (n.fixups?.[k]?.n ?? 0) + 1, at: now } }
  try { fs.writeFileSync(noteFile(main), JSON.stringify({ ...n, fixups })) } catch { /* only the count is lost */ }
}
/** The first message of a fix-up chat, started in the kept worktree. */
export const fixUpPrompt = (f: MergeFix) => f.wt === f.main ? [
  `Switchboard merges no worktree into ${f.into} in ${f.main}, because ${f.why} before any worktree is merged.`,
  'Fix the main checkout so its checks pass:',
  '- First check the to-do and the live chats; if one is already fixing these checks, leave it to that chat and end.',
  "- Run the checks, find the cause and change only what they need. Other chats may be editing this checkout: if the cause is a live chat's work, message that chat instead of editing its files.",
  '- A test that passes alone but fails in the full run still needs a fix, so it no longer depends on load or timing.',
  'Do not commit, push or touch .claude/worktrees. Switchboard merges again once the checks pass.',
].join('\n') : f.canConfirm ? [
  `Switchboard could not merge this worktree (${f.wt}) into ${f.into} in ${f.main}: ${f.why}.`,
  "Every clashing file in main still matches the copy saved by copy-main.mjs. Do not write to main or other worktrees.",
  `Review the lines this worktree removed from those copies. If the removals were intentional, run node ~/.claude/switchboard/ask/copy-main.mjs --confirm ${f.canConfirm.map(p => /[^\w./@+-]/.test(p) ? `'${p.replace(/'/g, `'\\''`)}'` : p).join(' ')} here, with the reviewed files only. Put lines that went by accident back in this worktree's file first.`,
  'Do not commit, push or remove the worktree. Switchboard merges again when this chat ends.',
].join('\n') : [
  `Switchboard could not merge this worktree (${f.wt}) into ${f.into} in ${f.main}: ${f.why}.`,
  'Fix it so the next merge goes through:',
  `- Each file that clashes: write one copy that keeps both the main checkout's current changes and this worktree's, and save it to both ${f.main}/<file> and this worktree's <file>, byte for byte. The merge skips a file that already matches.`,
  "- A file that merges clean but that a merged copy needs (it uses a symbol only that file adds): write its git merge-file result to both trees too, so main's checks stay green until the merge.",
  `- Each file you write to ${f.main}: give the same bytes to every other worktree in ${f.main}/.claude/worktrees that still holds main's old copy (compare before you write), or it clashes next. If a chat is live in that worktree, message it the file list instead.`,
  "- Checks that fail with this worktree merged: find the cause with main's current files and fix it in this worktree.",
  'Do not commit, push or remove the worktree, and leave the rest of the main checkout alone. Switchboard merges again when this chat ends.',
].join('\n')
/** 10 minutes, doubled for each try in a row that kept the worktree, up to 160. */
const retryGap = (fails = 0) => RETRY_MS * 2 ** Math.min(Math.max(fails - 1, 0), 4)

/** timedOut: hit CHECK_MS, which a busy Mac does to a good tree, so it is no fault of the worktree's. */
export type Check = (dir: string) => Promise<{ ok: boolean; text: string; timedOut?: boolean }>
/** The first n failing test names from node --test output; its "failing tests:" summary lists leaves only, so read from there when present. */
export const failedTests = (out: string, n = 3) =>
  [...new Set([...out.split('✖ failing tests:').at(-1)!.matchAll(/^\s*✖ (.+?)(?: \([\d.]+m?s\))?$/gm)].map(m => m[1]))].slice(0, n)
const CHECK_MS = 10 * 60_000

export const checkCommand = (bin: string, script: string, platform = process.platform): [string, string[]] =>
  platform === 'darwin' ? ['/usr/bin/caffeinate', ['-i', '-s', bin, 'run', script]] : [bin, ['run', script]]

export function runCheck(bin: string, script: string, dir: string, timeoutMs = CHECK_MS): Promise<Ran> {
  const [file, args] = checkCommand(bin, script)
  if (process.platform === 'win32') return exec(file, args, timeoutMs, dir)
  return new Promise(resolve => {
    // execFile's timeout stops only the launcher. Give each check its own process group.
    const child = spawn(file, args, { cwd: dir, env: ENV, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const stop = () => {
      if (child.pid) try { process.kill(-child.pid, 'SIGKILL') } catch { /* already gone */ }
      // A helper in a group of its own outlives that and holds them open, and close would wait for it.
      child.stdout?.destroy(); child.stderr?.destroy()
    }
    let timedOut = false, problem = ''
    const timer = setTimeout(() => { timedOut = true; stop() }, timeoutMs)
    // Out of file handles there are no pipes, and close never comes.
    child.on('error', e => { clearTimeout(timer); resolve({ ok: false, out: '', err: e.message, timedOut }) })
    const collect = (stream: NodeJS.ReadableStream | null | undefined) => {
      const chunks: Buffer[] = []
      let bytes = 0
      stream?.on('data', (chunk: Buffer) => {
        if (problem) return
        bytes += chunk.length
        if (bytes > 8 << 20) { problem = 'check output too large'; stop() }
        else chunks.push(chunk)
      })
      return () => Buffer.concat(chunks).toString()
    }
    const out = collect(child.stdout), err = collect(child.stderr)
    child.on('close', code => {
      clearTimeout(timer)
      resolve({ ok: code === 0 && !problem && !timedOut, out: out(), err: problem || err(), timedOut })
    })
  })
}

/** The repo's own checks: the root package.json's typecheck and test scripts, run with the lockfile's package manager. No package.json: nothing to run. */
export const repoChecks: Check = async dir => {
  let scripts: Record<string, string>
  try { scripts = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts ?? {} } catch { return { ok: true, text: 'no checks found' } }
  const pm = fs.existsSync(path.join(dir, 'pnpm-lock.yaml')) ? 'pnpm' : fs.existsSync(path.join(dir, 'yarn.lock')) ? 'yarn' : 'npm'
  const bin = await cliPath(pm) ?? pm
  const run = ['typecheck', 'test'].filter(s => scripts[s])
  for (const s of run) {
    const r = await runCheck(bin, s, dir)
    if (r.timedOut) return { ok: false, timedOut: true, text: `${pm} run ${s} timed out after ${CHECK_MS / 60_000} min` }
    if (!r.ok) { const names = failedTests(r.out + r.err); return { ok: false, text: `${pm} run ${s} failed${names.length ? ` (${names.join(', ')})` : ''}` } }
  }
  return { ok: true, text: run.length ? `${run.join(' and ')} passed` : 'no checks found' }
}

/** The branch a worktree merges into: whatever the repo's checkout is on. undefined on a detached HEAD. */
export const checkoutBranch = async (main: string) => (await git(main, ['symbolic-ref', '-q', '--short', 'HEAD'])).out.trim() || undefined

/** Where the worktree's branch was made, when the checkout has since moved to a branch without that commit; else undefined. */
async function otherFork(main: string, wt: string): Promise<string | undefined> {
  const branch = (await git(wt, ['symbolic-ref', '-q', 'HEAD'])).out.trim()
  if (!branch) return undefined
  // Saved when Switchboard made it; else the reflog's first entry (one cut short by expiry is not the start, so it does not count).
  const saved = await config(wt, `${branch.replace(/^refs\/heads\//, 'branch.')}.switchboardFork`)
  const [first, how] = (await git(wt, ['log', '-g', '--no-show-signature', '--format=%H%x09%gs', branch, '--'])).out.trim().split('\n').at(-1)!.split('\t')
  const sha = saved || (/^branch: Created from/.test(how ?? '') ? first : '')
  if (!sha) return undefined
  if ((await git(main, ['merge-base', '--is-ancestor', sha, 'HEAD'])).ok) return undefined
  return (await git(wt, ['merge-base', '--is-ancestor', sha, 'HEAD'])).ok ? sha : undefined
}

type Copies = Map<string, { mode: string; sha: string }>

/**
 * fork, but with main's uncommitted copy of each file that copy-main.mjs (extension/ask) brought in, so those copies are not the
 * worktree's own edits. It saves them as a tree under the fork they were copied at. A file the worktree edited has its copy as base
 * only when confirmed or built on that copy: main's change is whole in it, or git never wrote the file again since, by the note
 * copy-main.mjs keeps of its index entry. One put back to fork and edited again was not, and a patch from the copy would take
 * main's change out.
 */
async function startTree(wt: string, fork: string, tree: string, inIdx: (args: string[], input?: string) => Promise<Ran>, unconfirmed: Copies): Promise<string> {
  const saved = (await git(wt, ['rev-parse', '-q', '--verify', `refs/worktree/switchboard-base/${fork}^{tree}`])).out.trim()
  if (!saved) return fork
  const diff = (...args: string[]) => inIdx([LIT, 'diff-tree', '-r', '--no-renames', '--no-ext-diff', ...args])
  const [copied, ...stats] = await Promise.all([diff('-z', '--raw', fork, saved), diff('-z', '--numstat', fork, tree), diff('-z', '--numstat', saved, tree)])
  if (![copied, ...stats].every(r => r.ok)) return fork
  let noted: Record<string, string> = {}
  try { noted = JSON.parse((await git(wt, ['cat-file', 'blob', `refs/worktree/switchboard-copied/${fork}`])).out) } catch { /* copied in by a copy-main.mjs that kept no note */ }
  // Lines changed by file. A binary one counts none ("-"), so only an untouched copy of it is taken.
  const [toFork, toSaved] = stats.map(r => new Map(r.out.split('\0').filter(Boolean).map(l => { const [a, d, ...f] = l.split('\t'); return [f.join('\t'), a === '-' ? Infinity : Number(a) + Number(d)] as const })))
  /** A -U0 diff's hunks: the lines each takes out and puts in, and its span of saved's lines, on the diff's old (1) or new (3) side, as gaps between lines; a pure insert or delete is one gap. */
  const hunks = (out: string, side: 1 | 3) => out.split('\n@@ ').slice(1).map(h => {
    const lines = h.split('\n'), m = /^-(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(lines[0])!, at = Number(m[side]), n = Number(m[side + 1] ?? 1)
    const by = (sign: string) => lines.filter((l, i) => i && l[0] === sign).map(l => l.slice(1))
    return { from: n ? at - 1 : at, to: n ? at - 1 + n : at, gone: by('-'), came: by('+') }
  })
  const builtOn = async (f: string, isNew: boolean, chmod: boolean) => {
    const note = noted[f]
    if (typeof note === 'string' && note.startsWith('confirmed ')) {
      const raw = await diff('-z', '--raw', saved, tree, '--', f)
      if (raw.ok && note === `confirmed ${raw.out.split('\0')[0]}`) return true
    }
    const [theirs, own] = await Promise.all([diff('-p', '-U0', fork, saved, '--', f), diff('-p', '-U0', saved, tree, '--', f)])
    if (!theirs.ok || !own.ok || (chmod && /^old mode /m.test(own.out))) return false
    // Edits that only touch main's count too: repeated lines slide.
    const mine = hunks(own.out, 1), met = hunks(theirs.out, 3).flatMap(h => mine.filter(k => k.from <= h.to && h.from <= k.to).map(k => ({ h, k })))
    // A file new in main has no fork to go back to, so being mostly the copy is enough.
    if (isNew || !met.length) return toSaved.get(f)! < (toFork.get(f) ?? 0)
    // Put back by hand leaves the index alone, but brings main's old lines back or takes its new ones out.
    if (met.some(({ h, k }) => k.came.length ? k.came.some(l => /[\p{L}\p{N}]/u.test(l) && h.gone.includes(l)) : k.from <= h.from && h.to <= k.to)) return false
    const entry = /^ {2}mtime: .*$/m.exec((await git(wt, [LIT, 'ls-files', '--debug', '--', f])).out)?.[0]
    return !!entry && entry === noted[f]
  }
  const raw = copied.out.split('\0'), take: string[] = []
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const [was, mode, , sha] = raw[i].split(' '), f = raw[i + 1]
    if (!toSaved.has(f) || await builtOn(f, was === ':000000', was !== `:${mode}`)) take.push(`${mode} ${sha}\t${f}\0`)
    else unconfirmed.set(f, { mode, sha })
  }
  for (const [args, input] of [[['read-tree', fork]], [['update-index', '--replace', '-z', '--index-info'], take.join('')]] as [string[], string?][]) if (!(await inIdx(args, input)).ok) return fork
  const r = await inIdx(['write-tree'])
  return r.ok ? r.out.trim() : fork
}

/** Where a worktree's work starts and its commits since; undefined in a plain checkout and for a copy with none. */
export async function worktreeSince(cwd: string): Promise<Changes['since']> {
  const w = await worktreeOf(cwd)
  if (!w) return undefined
  const head = (await git(w.wt, ['rev-parse', '--verify', 'HEAD'])).out.trim()
  if (!head) return undefined
  const common = await git(w.main, ['merge-base', 'HEAD', head])
  if (!common.ok || common.out.trim() === head) return undefined
  const base = await otherFork(w.main, w.wt) ?? common.out.trim()
  if (base === head || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(base)) return undefined
  const count = await git(w.wt, ['rev-list', '--count', `${base}..${head}`])
  const commits = Number(count.out)
  return count.ok && commits > 0 ? { base, commits } : undefined
}

/** The worktree's work as one binary patch against where it forked from main's HEAD (or started, see otherFork and startTree): its commits plus every uncommitted and new file. */
async function worktreePatch(main: string, wt: string): Promise<Ran & { raw?: Buffer; base?: string; unconfirmed?: Copies }> {
  const head = (await git(wt, ['rev-parse', 'HEAD'])).out.trim()
  const base = await otherFork(main, wt) ?? (await git(main, ['merge-base', 'HEAD', head])).out.trim()
  if (!head || !base) return { ok: false, out: '', err: 'no common commit with main' }
  // A throwaway index, so the worktree's own index is never touched.
  const idx = path.join(os.tmpdir(), `sb-merge-${process.pid}-${Date.now()}`)
  // raw: the patch as git wrote it; out is for reading only, since a string drops the bytes of a file that is not UTF-8.
  const inIdx = (args: string[], input?: string) => new Promise<Ran & { raw: Buffer }>(done => {
    const bad = gitProblem(wt)
    if (bad) return done({ ok: false, out: '', raw: Buffer.alloc(0), err: bad })
    const c = execFile('git', ['-C', wt, ...boxSafe(wt), ...args], { encoding: 'buffer', timeout: SLOW, maxBuffer: 512 << 20, windowsHide: true, env: { ...ENV, GIT_INDEX_FILE: idx } },
      (err, raw, e) => done({ ok: !err, out: String(raw), raw, err: String(e) || err?.message || '' }))
    if (input !== undefined) { c.stdin?.on('error', () => {}); c.stdin?.end(input) }
  })
  try {
    const read = await inIdx(['read-tree', 'HEAD']), list = read.ok ? await inIdx(['ls-files', '-s', '-z']) : read
    if (!list.ok) return list
    // add -A runs git status in every repo inside, and that runs what its config names; update-index only reads which commit it is on.
    const inner = list.out.split('\0').filter(l => l.startsWith('160000 ')).map(l => l.slice(l.indexOf('\t') + 1))
    for (const args of [['add', '-A', '--', '.', ...inner.map(f => `:(exclude,literal)${f}`)], ...(inner.length ? [['update-index', '--add', '--remove', '--', ...inner]] : [])]) { const r = await inIdx(args); if (!r.ok) return r }
    const tree = await inIdx(['write-tree'])
    if (!tree.ok) return tree
    const unconfirmed: Copies = new Map()
    const from = await startTree(wt, base, tree.out.trim(), inIdx, unconfirmed)
    // inIdx, not git(): a big patch overflows git()'s 8 MB buffer.
    return { ...await inIdx(['diff', ...PATCH, from, tree.out.trim()]), base: from, unconfirmed }
  } finally { fs.rmSync(idx, { force: true }) }
}

async function mainStillMatches(main: string, files: string[], copies?: Copies): Promise<boolean> {
  for (const f of files) {
    const copy = copies?.get(f)
    if (!copy) return false
    const stat = fs.lstatSync(path.join(main, f), { throwIfNoEntry: false })
    if (!stat?.isFile() || copy.mode !== (stat.mode & 0o111 ? '100755' : '100644')) return false
    const hash = await git(main, ['hash-object', '--', f])
    if (!hash.ok || hash.out.trim() !== copy.sha) return false
  }
  return files.length > 0
}

// Buffers, not git(): its utf8 string would mangle any file that is not utf8.
const gitBuf = (args: string[]) => new Promise<{ code: number; out: Buffer }>(done => args[0] === '-C' && gitProblem(args[1]) ? done({ code: -1, out: Buffer.alloc(0) }) : execFile('git', args[0] === '-C' ? ['-C', args[1], ...boxSafe(args[1]), ...args.slice(2)] : args, { encoding: 'buffer', timeout: SLOW, maxBuffer: 64 << 20, windowsHide: true, env: ENV },
  (err, out) => done({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, out })))

const CRLF = '\r\n'
const fileAt = (p: string) => { try { return fs.lstatSync(p).isFile() ? fs.readFileSync(p) : undefined } catch { return undefined } }
const toCrlf = (b: Buffer) => Buffer.from(b.toString('latin1').replace(/\n/g, CRLF), 'latin1')

/** The files with CRLF that git keeps with LF (core.autocrlf, .gitattributes), so their CRLF is no change of anybody's. */
async function storedLf(dir: string, files: Map<string, Buffer>): Promise<string[]> {
  const some = [...files.keys()].filter(f => !/^"|\n/.test(f) && files.get(f)!.includes(CRLF))
  if (!some.length) return []
  const r = await git(dir, ['hash-object', '--stdin-paths'], SLOW, some.map(f => `${f}\n`).join(''))
  const shas = r.ok ? r.out.trim().split('\n') : []
  return some.filter((f, i) => {
    const lf = toLf(files.get(f)!)
    return shas[i] === createHash(shas[i]?.length === 64 ? 'sha256' : 'sha1').update(`blob ${lf.length}\0`).update(lf).digest('hex')
  })
}

/** After a git apply on main: a file that had LF (like) and that core.autocrlf gave CRLF gets its LF back, unless the repo asks for CRLF there. */
async function keepLf(main: string, like: Map<string, Buffer | undefined>): Promise<void> {
  const now = new Map<string, Buffer>()
  for (const [f, b] of like) { const n = b && !b.includes(CRLF) ? fileAt(path.join(main, f)) : undefined; if (n) now.set(f, n) }
  const lf = await storedLf(main, now)
  if (!lf.length) return
  // -z answers path, attribute, value.
  const eol = (await git(main, ['check-attr', '-z', '--stdin', 'eol'], SLOW, lf.map(f => `${f}\0`).join(''))).out.split('\0')
  for (const f of lf) {
    const p = path.join(main, f), n = now.get(f)!
    // Read again: an edit saved in the meantime stays.
    if (!eol.some((v, i) => i % 3 === 2 && v === 'crlf' && eol[i - 2] === f) && fileAt(p)?.equals(n)) try { fs.writeFileSync(p, toLf(n)) } catch { /* read only: git's line ends stay */ }
  }
}

/** The patch on main and off it again, each file with the line ends it had. names: old and new name of each file in it. */
function patchMain(main: string, wt: string, raw: Buffer, names: [string, string][], skip: string[]) {
  const args = skip.map(f => `--exclude=${f}`), at = (f: string) => fileAt(path.join(main, f))
  const files = names.filter(([a, b]) => !skip.includes(a) && !skip.includes(b)), was = new Map<string, Buffer | undefined>(), left = new Map<string, Buffer | undefined>()
  return {
    put: async (): Promise<Ran> => {
      for (const [a] of files) was.set(a, at(a))
      const r = await git(main, [...APPLY, ...args], SLOW, raw)
      if (!r.ok) return r
      await keepLf(main, new Map(files.map(([a, b]) => [b, was.get(a) ?? fileAt(path.join(wt, b))])))
      for (const [, b] of files) left.set(b, at(b))
      return r
    },
    undo: async (): Promise<Ran> => {
      const now = new Map(files.map(([, b]) => [b, at(b)]))
      const r = await git(main, [...APPLY, '-R', ...args], SLOW, raw)
      if (!r.ok) return r
      // A file main changed while the checks ran keeps that change; the others go back byte for byte.
      const edited = files.filter(([, b]) => { const n = now.get(b), l = left.get(b); return n && l ? !n.equals(l) : n !== l })
      await keepLf(main, new Map(edited.map(([a, b]) => [a, now.get(b)])))
      for (const [a] of files.filter(f => !edited.includes(f))) {
        const w = was.get(a), n = at(a)
        if (w && n && !n.equals(w) && toLf(n).equals(toLf(w))) try { fs.writeFileSync(path.join(main, a), w) } catch { /* read only: git's line ends stay */ }
      }
      return r
    },
  }
}

/**
 * For a patch that clashes with main: each file merged three-way from base with git merge-file, all or nothing. Renames, mode changes,
 * binaries and links are left to a person. Returns how to put main's copies back, or the files that conflict. dry: writes nothing.
 */
async function mergeThreeWay(main: string, wt: string, base: string, patch: string, skip: string[], dry = false): Promise<{ undo: () => Promise<Ran> } | { clash: string[]; err?: string }> {
  if (/^(rename from|copy from|old mode|new mode|GIT binary patch)/m.test(patch)) return { clash: [] }
  const list = await git(main, [...APPLY, '--numstat', '-z', ...skip.map(f => `--exclude=${f}`)], SLOW, patch)
  if (!list.ok) return { clash: [] }
  const files = list.out.split('\0').filter(Boolean).map(r => r.split('\t').slice(2).join('\t'))
  const read = (p: string) => {
    let s: fs.Stats
    try { s = fs.lstatSync(p) } catch { return undefined }
    return s.isFile() ? { buf: fs.readFileSync(p), mode: s.mode } : 'other' as const
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-merge3-'))
  const plan: { f: string; was?: { buf: Buffer; mode: number }; next?: { buf: Buffer; mode: number } }[] = [], clash: string[] = []
  try {
    for (const f of files) {
      const mine = read(path.join(main, f)), theirs = read(path.join(wt, f))
      if (mine === 'other' || theirs === 'other') { clash.push(f); continue }
      const b = await gitBuf(['-C', main, 'cat-file', 'blob', `${base}:${f}`])
      const was = b.code ? undefined : b.out
      // Line ends git does not keep would make every line differ from base.
      const plain = async (dir: string, buf: Buffer) => was && !was.includes(CRLF) && (await storedLf(dir, new Map([[f, buf]]))).length ? toLf(buf) : buf
      const ours = mine && await plain(main, mine.buf)
      if (!theirs) {
        // Deleted in the worktree: only if main still has base's copy.
        if (mine && was && ours!.equals(was)) plan.push({ f, was: mine })
        else if (mine) clash.push(f)
        continue
      }
      if (!mine) { if (was) clash.push(f); else plan.push({ f, next: theirs }); continue }
      // Added on both sides: main's copy is its own work, even when empty.
      if (!was) { clash.push(f); continue }
      const work = await plain(wt, theirs.buf)
      if (mine.buf.equals(was)) { plan.push({ f, was: mine, next: { buf: work, mode: mine.mode } }); continue }
      const [o, a, t] = ['main', 'base', 'worktree'].map(n => path.join(tmp, n))
      // Only a copy that is CRLF all through can go back to that after the merge, and only when the worktree's side has none left.
      const crlf = ours !== mine.buf && !work.includes(CRLF) && toCrlf(ours!).equals(mine.buf)
      fs.writeFileSync(o, crlf ? ours! : mine.buf); fs.writeFileSync(a, was); fs.writeFileSync(t, work)
      // Exit code = conflict count.
      let m = await gitBuf(['merge-file', '-p', o, a, t])
      // Every chat bumps the version and tops the changelog, so parallel chats always clash there: keep both entries and the higher version.
      if (m.code && /^changelog\.md$/i.test(path.basename(f))) m = await gitBuf(['merge-file', '-p', '--union', o, a, t])
      else if (m.code && /^(package|plugin)\.json$/.test(path.basename(f))) m = higherVersion(m.out)
      if (m.code) clash.push(f)
      else plan.push({ f, was: mine, next: { buf: crlf ? toCrlf(m.out) : m.out, mode: mine.mode } })
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }) }
  if (clash.length || !plan.length) return { clash }
  if (dry) return { undo: async () => ({ ok: true, out: '', err: '' }) }
  const put = (f: string, v?: { buf: Buffer; mode: number }) => {
    const p = path.join(main, f)
    if (!v) { fs.rmSync(p, { force: true }); return }
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, v.buf)
    fs.chmodSync(p, v.mode & 0o7777)
  }
  const same = (p: string, v?: { buf: Buffer; mode: number }) => { const x = read(p); return v ? typeof x === 'object' && x.buf.equals(v.buf) && (x.mode & 0o7777) === (v.mode & 0o7777) : x === undefined }
  // Checks take minutes: a file main edited since the merge wrote it keeps that edit.
  const undo = async (): Promise<Ran> => {
    const left: string[] = []
    try {
      for (const s of plan) {
        const p = path.join(main, s.f)
        if (same(p, s.next)) put(s.f, s.was); else if (!same(p, s.was)) left.push(s.f)
      }
    } catch (err) { return { ok: false, out: '', err: (err as Error).message } }
    return left.length ? { ok: false, out: '', err: `main changed ${left.join(', ')} after the merge, so those were left as they are` } : { ok: true, out: '', err: '' }
  }
  try { for (const s of plan) put(s.f, s.next) } catch (err) { const back = await undo(); return { clash: [], err: `could not write the merge (${(err as Error).message})${back.ok ? '' : `, and putting main back failed (${back.err}); check main`}` } }
  return { undo }
}

const newer = (a: string, b: string) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0) ? a : b; return a }
/** A package.json or plugin.json merge whose only conflicts are the version line on both sides, settled to the higher version; code 1 if anything else clashes. */
function higherVersion(out: Buffer): { code: number; out: Buffer } {
  const v = /^\s*"version": "([\d.]+)",?\n/
  const text = out.toString('utf8').replace(/^<{7} .*\n(.*\n)(?:\|{7} .*\n[\s\S]*?)?={7}\n(.*\n)>{7} .*\n/gm, (hunk, mine: string, theirs: string) => {
    const a = v.exec(mine)?.[1], b = v.exec(theirs)?.[1]
    return a && b ? (newer(a, b) === a ? mine : theirs) : hunk
  })
  return /^<{7} /m.test(text) ? { code: 1, out } : { code: 0, out: Buffer.from(text) }
}

/** Gitlinks (nested repos) in the patch that main does not track as one: the patch carries only their commit id, and removing the folder deletes them. */
async function newGitlinks(main: string, patch: string): Promise<string[]> {
  const links = new Set<string>()
  let file = ''
  for (const l of patch.split('\n')) {
    const d = /^diff --git a\/.* b\/(.*)$/.exec(l)
    if (d) file = d[1]
    else if (/^(new file mode|new mode|index \S+) 160000$/.test(l)) links.add(file)
  }
  const out: string[] = []
  for (const f of links) if (!(await git(main, [LIT, 'ls-files', '-s', '--', f])).out.startsWith('160000')) out.push(f)
  return out
}

/** Patch files the main checkout already holds byte for byte (copied in by hand), so the apply skips them instead of clashing. all: it holds every one. */
function sameInMain(main: string, wt: string, patch: string): { skip: string[]; all: boolean; names: [string, string][] } {
  // lstat, so a link is compared as a link and a dangling one is not "missing"; mode counts too.
  const sig = (f: string) => {
    let s: fs.Stats
    try { s = fs.lstatSync(f) } catch { return 'none' }
    if (s.isSymbolicLink()) return `link:${fs.readlinkSync(f)}`
    if (!s.isFile()) return undefined
    return `file:${s.mode & 0o111 ? 'x' : '-'}:${fs.readFileSync(f).toString('base64')}`
  }
  // git C-quotes names with non-ASCII bytes or odd characters: "caf\303\251".
  const unq = (s: string) => {
    if (!s.startsWith('"')) return s
    const esc: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13 }
    const b: number[] = []
    for (let i = 1; i < s.length - 1; i++) {
      if (s[i] !== '\\') { b.push(...Buffer.from(s[i])); continue }
      const o = /^[0-7]{3}/.exec(s.slice(i + 1))
      if (o) { b.push(parseInt(o[0], 8)); i += 3 } else { i++; b.push(esc[s[i]] ?? s.charCodeAt(i)) }
    }
    return Buffer.from(b).toString('utf8')
  }
  const files: { a?: string; b?: string; ren?: boolean }[] = []
  for (const l of patch.split('\n')) {
    if (l.startsWith('diff --git ')) {
      // Backreference: only an unrenamed file has the same name twice, so spaces in it cannot mislead the split.
      const d = /^diff --git (?:"a\/(.*)" "b\/\1"|a\/(.*) b\/\2)$/.exec(l)
      const f = d ? (d[1] !== undefined ? unq(`"${d[1]}"`) : d[2]) : undefined
      files.push({ a: f, b: f })
    }
    const r = /^rename (from|to) (.*)$/.exec(l)
    if (r && files.length) Object.assign(files[files.length - 1], { [r[1] === 'from' ? 'a' : 'b']: unq(r[2]), ren: true })
  }
  const out: string[] = []
  let same = 0
  for (const { a, b, ren } of files) {
    // Glob characters would make --exclude skip other files too.
    if (!a || !b || (ren ? a === b : a !== b) || /[*?[\\]/.test(a + b)) continue
    const s = sig(path.join(main, b))
    if (s === undefined || s !== sig(path.join(wt, b))) continue
    // A rename is merged only once the old name is gone from main too; -R matches the old name, so exclude both.
    if (ren && (sig(path.join(main, a)) !== 'none' || sig(path.join(wt, a)) !== 'none')) continue
    out.push(...(ren ? [a, b] : [b]))
    same++
  }
  return { skip: out, all: same > 0 && same === files.length, names: files.flatMap(({ a, b }) => a && b ? [[a, b] as [string, string]] : []) }
}

const mergeLock = (main: string) => path.join(main, '.git', 'switchboard-merge.lock')
const ranFile = (main: string) => path.join(main, '.git', 'switchboard-merge-ran')
// Touched before every step, so only a lock nobody touched for longer than one worktree's checks is from a crash.
const LOCK_STALE_MS = 2 * CHECK_MS + 5 * 60_000
/** One merge-all per repo across every window. The token lets a run drop only its own lock. */
function takeLock(main: string): string | undefined {
  const f = mergeLock(main), token = `${process.pid}-${Math.random().toString(36).slice(2)}`
  try { if (Date.now() - fs.statSync(f).mtimeMs > LOCK_STALE_MS) fs.rmSync(f, { force: true }) } catch { /* none */ }
  try { fs.writeFileSync(f, token, { flag: 'wx' }); return token } catch { return undefined }
}
const touchLock = (main: string) => { try { const t = new Date(); fs.utimesSync(mergeLock(main), t, t) } catch { /* gone */ } }
function dropLock(main: string, token: string): void {
  try { if (fs.readFileSync(mergeLock(main), 'utf8') === token) fs.rmSync(mergeLock(main), { force: true }) } catch { /* gone */ }
}
/** Why removing this worktree would lose work in a repo inside it: its files are not in the patch, and its commits may be nowhere else. */
async function insideWork(wt: string): Promise<string | undefined> {
  const lists = await Promise.all([['ls-files', '-s', '-z'], ['ls-tree', '-r', '-z', 'HEAD']].map(a => gitBuf(['-C', wt, ...a])))
  if (lists.some(l => l.code)) return 'its files could not be listed'
  const links = new Map(lists.flatMap(l => l.out.toString().split('\0')).filter(l => l.startsWith('160000 ')).map(l => [l.slice(l.indexOf('\t') + 1), /[0-9a-f]{40,64}/.exec(l)![0]] as const))
  for (const [f, commit] of links) {
    const dir = path.join(wt, f), s = fs.lstatSync(dir, { throwIfNoEntry: false })
    if (!s) continue
    if (!s.isDirectory() || !fs.existsSync(path.join(dir, '.git'))) {
      if (s.isDirectory() && !fs.readdirSync(dir).length) continue
      return `${f} was a repo of its own and holds plain files now, which a merge would lose: commit them in the worktree, then merge again`
    }
    const st = await readGit(dir, ['status', '--porcelain', '--ignore-submodules=dirty']), own = await readGit(dir, ['rev-list', '-n', '1', 'HEAD', '--branches', '--glob=refs/stas[h]', '--not', '--remotes', commit])
    if (!st.ok || !own.ok) return `${f} is a repo of its own and could not be read (${why(st.ok ? own : st)}), so look at it before you merge`
    if (st.out.trim()) return `${f} is a repo of its own with changes that are not committed, which a merge would lose: commit and push them there, then merge again`
    if (own.out.trim()) return `${f} is a repo of its own with commits that are only there, which a merge would lose: push them from there, then merge again`
    const deeper = await insideWork(dir)
    if (deeper) return `${f}/${deeper}`
  }
  return undefined
}

/** True while any window merges a worktree into this repo. */
export const mergeBusy = (main: string) => { try { return Date.now() - fs.statSync(mergeLock(main)).mtimeMs < LOCK_STALE_MS && pidAlive(parseInt(fs.readFileSync(mergeLock(main), 'utf8'), 10)) } catch { return false } }
const autoOff = (main: string) => path.join(main, '.git', 'switchboard-no-auto-merge')
/** Whether a container chat ran in this checkout or one of its worktrees. The checks run the repo's own scripts, so nothing merges there without a press. */
export const boxedRepo = (main: string) => boxRan(main) || worktreeDirs([], [main]).some(boxRan)
/** Worktrees of this repo merge on their own unless turned off on Ship; a file in .git, so every window reads the same. */
export const autoMergeOn = (main: string) => !fs.existsSync(autoOff(main)) && !boxedRepo(main)
export function setAutoMerge(main: string, on: boolean): void {
  if (on) fs.rmSync(autoOff(main), { force: true })
  else fs.writeFileSync(autoOff(main), '')
  repoCache.clear()
}
const noteFile = (main: string) => path.join(main, '.git', 'switchboard-merge-note')
export type MergeNote = { text: string; ok: boolean; at: number; /** Worktree name to when it was last tried. */ tried?: Record<string, number>; /** Worktree name to how many tries in a row kept it. */ fails?: Record<string, number>
  /** Worktree name to fix-up chats started for it, and when the last one started. */ fixups?: Record<string, { n: number; at: number }>
  /** Worktree name to when auto merge gave up on it (could not read it, half removed, merged before); only its own Merge tries again. */ gaveUp?: Record<string, number> }
/** The last worktree merge in this repo, by any window. */
export function mergeNote(main: string): MergeNote | undefined {
  try { const n = JSON.parse(fs.readFileSync(noteFile(main), 'utf8')) as MergeNote; return typeof n.text === 'string' && typeof n.at === 'number' ? n : undefined } catch { return undefined }
}
/** slow: checks timed out; not a fail, so its retry gap and fix-ups stay as they were. */
function noteMerge(main: string, r: GitResult, names: string[], failed: string[], stuck: string[] = [], mainOk = false, slow: string[] = [], now = Date.now()): void {
  const n = mergeNote(main)
  const old = Object.entries(n?.tried ?? {}).filter(([k, at]) => now - at < retryGap(n?.fails?.[k]))
  const tried = Object.fromEntries([...old, ...names.map(k => [k, now] as const)])
  const fails = Object.fromEntries([...Object.entries(n?.fails ?? {}).filter(([k]) => k in tried && (!names.includes(k) || slow.includes(k))), ...failed.filter(k => !slow.includes(k)).map(k => [k, (n?.fails?.[k] ?? 0) + 1] as const)])
  // A merged worktree is gone, so its fix-up count goes too.
  const fixups = Object.fromEntries(Object.entries(n?.fixups ?? {}).filter(([k]) => k === path.basename(main) ? !mainOk : !names.includes(k) || failed.includes(k)))
  const gaveUp = Object.fromEntries([...Object.entries(n?.gaveUp ?? {}).filter(([k]) => !names.includes(k) && fs.existsSync(path.join(main, '.claude', 'worktrees', k))), ...stuck.map(k => [k, now] as const)])
  try { fs.writeFileSync(noteFile(main), JSON.stringify({ text: r.text, ok: r.ok, at: now, tried, ...(failed.length || Object.keys(fails).length ? { fails } : {}), ...(Object.keys(fixups).length ? { fixups } : {}), ...(Object.keys(gaveUp).length ? { gaveUp } : {}) })) } catch { /* only the note is lost */ }
}
const stepFile = (main: string) => path.join(main, '.git', 'switchboard-merge-step')
/** What a running merge in this repo is doing now, by any window. done: worktrees finished of total; tree: the one it is on. */
export type MergeStep = { text: string; done: number; total: number; tree?: string; at: number }
export function mergeStep(main: string): MergeStep | undefined {
  try { const s = JSON.parse(fs.readFileSync(stepFile(main), 'utf8')) as MergeStep; return typeof s.text === 'string' && typeof s.done === 'number' && typeof s.total === 'number' ? s : undefined } catch { return undefined }
}
/** When any window last finished a merge-all in this repo (0: never). */
export const lastMergeRun = (main: string) => { try { return fs.statSync(ranFile(main)).mtimeMs } catch { return 0 } }

// Rebuilt by an install, so not worth a copy.
const REBUILT = new Set(['node_modules', '.next', 'dist', 'build', 'out', '.turbo', 'coverage'])
const keptDir = (main: string, wt: string) => path.join(main, '.git', 'switchboard-merged', `${path.basename(wt)}-${Date.now()}-${randomBytes(4).toString('hex')}`)
/** Copies the worktree's gitignored files (env files, local settings, notes) next to its patch, since the patch leaves them out. */
async function saveIgnored(wt: string, dir: string): Promise<void> {
  const r = await git(wt, ['ls-files', '-o', '-i', '--exclude-standard', '--directory', '-z'])
  if (!r.ok) throw new Error(why(r))
  for (const f of r.out.split('\0').filter(Boolean)) {
    if (f.replace(/\/$/, '').split('/').some(p => REBUILT.has(p))) continue
    fs.cpSync(path.join(wt, f), path.join(dir, f), { recursive: true })
  }
}

/** Why to keep a worktree merged before (a copy in .git/switchboard-merged made after its folder), if it was. */
async function mergedBefore(main: string, wt: string): Promise<string | undefined> {
  const name = path.basename(wt), at = (d: string) => Number(d.slice(name.length + 1).split('-')[0])
  let copy: string | undefined
  try {
    const born = fs.statSync(wt).birthtimeMs
    copy = fs.readdirSync(path.join(main, '.git', 'switchboard-merged')).find(d => d.startsWith(`${name}-`) && at(d) > born)
  } catch { return undefined }
  if (!copy) return undefined
  // Its patch would carry the merged work again, so new files there are named for a hand fold, never removed.
  // Deletions cannot be dated and a cut-off removal makes them too, so they never count as new work.
  const st = await readGit(wt, ['status', '--porcelain', '-z', '-uall', '--ignore-submodules=dirty'])
  if (!st.ok) return `already merged (.git/switchboard-merged/${copy}), its changes were not read: look before you remove its folder by hand`
  const newer = st.out.split('\0').filter(Boolean).filter(e => { try { return fs.statSync(path.join(wt, e.slice(3))).mtimeMs > at(copy!) } catch { return false } }).length
  return `already merged (.git/switchboard-merged/${copy}), ${newer ? `${plural(newer, 'file')} changed since: fold ${newer === 1 ? 'it' : 'them'} into main by hand` : 'remove its folder by hand'}`
}

const TRASH_KEEP_MS = 10 * 60_000
/** git still has a record for the worktree this folder was (its .git file names an admin dir that exists). Any relative path is gone after a move, so only the id counts. */
const stillListed = (main: string, dir: string) => {
  try { return fs.existsSync(path.join(main, '.git', 'worktrees', path.basename(/^gitdir: (.*)$/m.exec(fs.readFileSync(path.join(dir, '.git'), 'utf8'))![1].trim()))) } catch { return false }
}
/**
 * Removes a worktree whole or not at all: one rename moves the folder into .git/switchboard-trash, git drops its record, then the copy
 * is deleted. A kill mid delete (the old 15 s timeout on node_modules) used to leave it registered and half empty. Callers check it
 * is clean or saved first. Its Autopilot notes go back to the project before that. force: skip git's submodule refusal (merge-all checks nested repos itself).
 * read: as in status.
 */
export async function removeTree(main: string, wt: string, force = false, read: typeof git = readGit): Promise<Ran> {
  const bin = path.join(main, '.git', 'switchboard-trash'), to = path.join(bin, `${path.basename(wt)}-${Date.now()}`)
  if (!force) {
    // What git remove without --force refuses, since the move skips its checks: changed files, and submodules whose commits may live only in there.
    // gitBuf: a big index passes git()'s 8 MB cap.
    const [dir, stage, st] = await Promise.all([git(wt, ['rev-parse', '--absolute-git-dir']), gitBuf(['-C', wt, 'ls-files', '-s', '-z']), read(wt, ['status', '--porcelain', '--ignore-submodules=dirty'])])
    const bad = [dir, st].find(r => !r.ok)
    if (bad) return bad
    if (stage.code) return { ok: false, out: '', err: 'could not list its files' }
    // Like git: only a checked-out submodule counts. Status looks into none, since that runs what its config names.
    const sub = stage.out.toString().split('\0').some(l => l.startsWith('160000 ') && fs.existsSync(path.join(wt, l.slice(l.indexOf('\t') + 1), '.git')))
    if (fs.existsSync(path.join(dir.out.trim(), 'modules')) || sub) return { ok: false, out: '', err: 'working trees containing submodules cannot be moved or removed' }
    if (st.out.trim()) return { ok: false, out: '', err: `${path.basename(wt)} has modified or untracked files` }
  }
  const lost = await notesLost(main, wt)
  if (lost) return { ok: false, out: '', err: lost }
  try {
    fs.mkdirSync(bin, { recursive: true })
    // Left by a kill mid delete: old enough that no window is between its rename and git, and git no longer knows it.
    // One git still knows lost its way back (a failed move back, a kill before git): it stays for a person.
    for (const old of fs.readdirSync(bin)) if (Date.now() - Number(/-(\d+)$/.exec(old)?.[1]) > TRASH_KEEP_MS && !stillListed(main, path.join(bin, old))) void fs.promises.rm(path.join(bin, old), { recursive: true, force: true }).catch(() => undefined)
    fs.renameSync(wt, to)
  } catch (err) { return { ok: false, out: '', err: (err as Error).message } }
  const rm = await git(main, ['worktree', 'remove', '--force', wt])
  if (!rm.ok) {
    try { fs.renameSync(to, wt) } catch (err) { return { ...rm, err: `${why(rm)}, and moving it back failed (${(err as Error).message}): it is in ${to}` } }
    return rm
  }
  await fs.promises.rm(to, { recursive: true, force: true }).catch(() => undefined)
  return rm
}

/** The repo's Switchboard worktrees on disk, as real paths. */
export const worktreesOf = async (main: string) => (await git(main, ['worktree', 'list', '--porcelain'])).out.split('\n\n').map(b => b.split('\n')[0].replace(/^worktree /, ''))
  .filter(w => WT_DIR.test(w) && fs.existsSync(w)).map(realOf)

/**
 * Merge all: every worktree under <main>/.claude/worktrees with no live chat goes into the branch the main checkout is on, as uncommitted
 * changes, so Kenneth commits it like any other work. Checks run on main first, then after each worktree; one that breaks them, does not apply
 * cleanly or changes while its checks run is undone and kept. A merged worktree is removed; its patch and gitignored files stay in
 * .git/switchboard-merged. live is asked again before each removal. Never commits, never pushes. only: just that worktree (Merge back).
 */
export async function mergeWorktrees(root: string, live: (wt: string) => boolean, check: Check = repoChecks, only?: string): Promise<GitResult> {
  const main = (await worktreeOf(root))?.main ?? root
  const all = (await worktreesOf(main)).filter(w => !only || w === realOf(only))
  const busy = all.filter(w => live(w)).length, note = mergeNote(main)
  const idle = all.filter(w => !live(w) && (only || !gaveUpOn(note, w)))
  if (!idle.length) return no(!all.length ? 'No worktrees to merge' : `Every worktree still has a chat running in it${busy < all.length ? ' or waits for its own Merge' : ''}`)
  const token = takeLock(main)
  if (!token) return no('A merge is already running for this repo')
  const into = await checkoutBranch(main) ?? 'the main checkout'
  const step = (text: string, done: number, tree?: string) => {
    touchLock(main)
    try { fs.writeFileSync(stepFile(main), JSON.stringify({ text, done, total: idle.length, ...(tree ? { tree } : {}), at: Date.now() })) } catch { /* only the progress line is lost */ }
  }
  let last: GitResult | undefined, mainOk = false
  const merged: string[] = [], kept: string[] = [], fix: MergeFix[] = [], stuck: string[] = [], slow: string[] = []
  try {
    // Main's checks run once, just before the first patch that applies, so a run where every worktree clashes costs only git.
    let first: Awaited<ReturnType<Check>> | undefined
    const undo = async (name: string, rev: () => Promise<Ran>, why1: string) => {
      const back = await rev()
      kept.push(back.ok ? `${name}: ${why1}, undone` : `${name}: ${why1}, and undoing it failed (${why(back)}); check main`)
    }
    for (const [i, wt] of idle.entries()) {
      const name = path.basename(wt)
      step(`Reading ${name}`, i, name)
      // Its work is already in main; a folder left behind would only take back what main changed since.
      const was = await mergedBefore(main, wt)
      if (was) {
        const lost = await notesLost(main, wt)
        kept.push(`${name}: ${was}${lost ? `; ${lost}` : ''}`)
        stuck.push(name)
        continue
      }
      if (!(await unlockStale(main, wt))) { kept.push(`${name}: a chat holds it`); continue }
      const p = await worktreePatch(main, wt)
      if (!p.ok) { kept.push(`${name}: ${why(p)}`); stuck.push(name); continue }
      // A worktree remove cut off partway leaves it registered with most files gone; its patch would delete them from main.
      const gone = (p.out.match(/^deleted file mode /gm) ?? []).length
      const tracked = gone && (await git(main, ['ls-tree', '-r', '--name-only', '-z', p.base!])).out.split('\0').filter(Boolean).length
      if (gone * 2 > tracked) { kept.push(`${name}: its patch deletes ${gone} of ${tracked} tracked files, so it looks half removed; check it by hand`); stuck.push(name); continue }
      const nested = await newGitlinks(main, p.out)
      if (nested.length) { kept.push(`${name}: holds a nested git repo (${nested.join(', ')}) that would be lost`); continue }
      const inside = await insideWork(wt)
      if (inside) { kept.push(`${name}: ${inside}`); continue }
      const { skip, all: had, names } = sameInMain(main, wt, p.out)
      // Nothing to apply means nothing to test: a busy Mac must not fail checks on content main already holds.
      const work = !had && !!p.out.trim()
      const patch = patchMain(main, wt, p.raw!, names, skip)
      let rev = patch.undo
      const clashed = async (m: { clash: string[]; err?: string }, r: Ran) => {
        const text = `clashes with ${into} (${m.clash.length ? `both changed the same lines in ${m.clash.join(', ')}` : m.err ?? why(r)})`
        kept.push(`${name}: ${text}`)
        // No names with a rename, mode change or binary in the patch: git's own errors have them.
        const files = m.clash.length ? m.clash : [...r.err.matchAll(/^error: (?!patch failed: )(.+): [^:]+$/gm)].map(x => x[1])
        fix.push({ wt, main, into, why: `it ${text}`, ...(await mainStillMatches(main, files, p.unconfirmed) ? { canConfirm: files } : {}) })
      }
      if (work) {
        const excl = skip.map(f => `--exclude=${f}`)
        const fits = await git(main, [...APPLY, '--check', ...excl], SLOW, p.raw)
        const dry: Awaited<ReturnType<typeof mergeThreeWay>> | undefined = fits.ok ? undefined : p.base ? await mergeThreeWay(main, wt, p.base, p.out, skip, true) : { clash: [] }
        if (dry && 'clash' in dry) { await clashed(dry, fits); continue }
        if (!first) {
          step(`Running the checks on ${into} before merging`, i, name)
          first = await check(main)
          if (first.timedOut) { slow.push(...idle.slice(i).map(w => path.basename(w))); return last = { ...no(`Checks on ${into} timed out (${first.text}), so nothing was merged; it tries again when the Mac is less busy`), ...(fix.length ? { fix } : {}) } }
          if (!first.ok) return last = { ...no(`Checks already fail in the main checkout (${first.text}), so nothing was merged`), fix: [...fix, { wt: main, main, into, why: `its own checks fail (${first.text})` }] }
          mainOk = true
        }
        step(`Merging ${name} into ${into}`, i, name)
        const a = await patch.put()
        if (!a.ok) {
          const m: Awaited<ReturnType<typeof mergeThreeWay>> = p.base ? await mergeThreeWay(main, wt, p.base, p.out, skip) : { clash: [] }
          if ('clash' in m) { await clashed(m, a); continue }
          rev = m.undo
        }
        step(`Running the checks with ${name} merged`, i, name)
        const c = await check(main).catch((err: Error) => ({ ok: false, text: `the checks could not start (${err.message})`, timedOut: false }))
        touchLock(main)
        if (c.timedOut) { await undo(name, rev, `${c.text} (the Mac was busy; it tries again later)`); slow.push(name); continue }
        if (!c.ok) { await undo(name, rev, c.text); fix.push({ wt, main, into, why: `with it merged, ${c.text}` }); continue }
      }
      // Anything written there while the checks ran would go with the folder.
      const again = await worktreePatch(main, wt)
      if (live(wt) || !again.ok || !again.raw!.equals(p.raw!) || await insideWork(wt)) {
        const reason = live(wt) ? 'a chat started in it' : 'it changed while merging'
        if (work) await undo(name, rev, reason); else kept.push(`${name}: ${reason}`)
        continue
      }
      const dir = path.join(main, '.git', 'switchboard-merged', `${name}-${Date.now()}`)
      try {
        fs.mkdirSync(dir, { recursive: true })
        if (p.out.trim()) fs.writeFileSync(path.join(dir, 'work.patch'), p.raw!)
        await saveIgnored(wt, path.join(dir, 'ignored'))
      } catch (err) {
        merged.push(`${name} (folder stayed: could not copy its ignored files, ${(err as Error).message})`)
        continue
      }
      const branch = (await git(wt, ['rev-parse', '--abbrev-ref', 'HEAD'])).out.trim()
      // Forced: its work is in main and its ignored files are copied. The branch goes only if git sees it merged, so unmerged commits keep a ref.
      const rm = await removeTree(main, wt, true)
      if (rm.ok && branch && branch !== 'HEAD') await git(main, ['branch', '-d', branch])
      // git apply passes over a submodule.
      const subs = [...p.out.matchAll(/^diff --git a\/(.+) b\/\1\n(?:(?:new|deleted) file mode 160000\nindex \S+|index \S+ 160000)$/gm)].map(m => m[1])
      merged.push(rm.ok ? had ? `${name} (main already had it)` : subs.length ? `${name} (without the change to the submodule ${subs.join(', ')}: check it here yourself)` : name : `${name} (folder stayed: ${why(rm)})`)
    }
    const text = [merged.length ? `Merged ${merged.join(', ')} into ${into} as uncommitted changes${first ? `; ${first.text}` : ''}` : 'Nothing merged',
      kept.length ? `Kept ${kept.join('; ')}` : '', busy ? `${plural(busy, 'worktree')} with a running chat left alone` : '',
      all.length - busy > idle.length ? `${plural(all.length - busy - idle.length, 'worktree')} that failed before left for its own Merge` : '']
    return last = { ok: merged.length > 0, text: text.filter(Boolean).join('. ') + '. Nothing was committed or pushed', ...(fix.length ? { fix } : {}) }
  } finally {
    const names = idle.map(w => path.basename(w))
    if (last) noteMerge(main, last, names, names.filter(n => !merged.some(m => m === n || m.startsWith(`${n} (`))), stuck, mainOk, slow)
    fs.rmSync(stepFile(main), { force: true })
    // One worktree's merge is not the quiet sweep.
    if (!only) try { fs.writeFileSync(ranFile(main), String(Date.now())) } catch { /* next run just repeats */ }
    dropLock(main, token)
  }
}

export const QUIET_MS = 15 * 60_000
export type MergeClock = { seen: Set<string>; since: Map<string, number>; fired: Map<string, number> }
/**
 * Repo roots due an automatic merge-all: worktrees on disk and 15 minutes since the last chat this window had not seen started there.
 * After a reload every chat is new, so the clock starts over. One run per quiet spell, in any window (ranAt: the repo's last run).
 */
export function mergeDue(m: MergeClock, chats: { sessionId: string; cwd: string }[], roots: string[], now = Date.now(),
  dirsOf = (r: string) => worktreeDirs([], [r]), ranAt: (r: string) => number = lastMergeRun): string[] {
  for (const c of chats) {
    if (m.seen.has(c.sessionId)) continue
    m.seen.add(c.sessionId)
    const r = roots.find(r => c.cwd === r || c.cwd.startsWith(r + path.sep))
    if (r) m.since.set(r, now)
  }
  return roots.filter(r => {
    const since = m.since.get(r) ?? m.since.set(r, now).get(r)!
    if (now - since < QUIET_MS || ranAt(r) >= since || m.fired.get(r) === since || !dirsOf(r).length) return false
    m.fired.set(r, since)
    return true
  })
}

type RepoCache = { at: number; key: string; view: Omit<RepoView, 'sessionId' | 'busy' | 'result'>; dirs: string[] }
// Under a minute, so an idle chat's once-a-minute read is a full one.
const KEEP_READ_MS = 45_000
const repoCache = new Map<string, RepoCache>()
let repoClock = () => Date.now()
export const setRepoClock = (clock?: () => number) => { repoClock = clock ?? (() => Date.now()) }
export const repoReadKey = (root: string) => { const hit = repoCache.get(root); return hit ? `${hit.at}\n${hit.key}` : undefined }
const statKey = (file: string) => { try { const s = fs.lstatSync(file); return `${s.mtimeMs}:${s.size}` } catch { return '' } }
function cacheKey(root: string, out: string, dirs: string[]): string {
  const status = parseRepoStatus(out)
  const files = status.files.flatMap(f => [f.path, ...(f.from ? [f.from] : [])]).map(f => `${f}:${statKey(path.join(root, f))}`)
  const meta = dirs.flatMap(d => {
    const refs: string[] = []
    const walk = (refdir: string) => {
      try {
        for (const name of fs.readdirSync(refdir)) {
          const file = path.join(refdir, name)
          refs.push(path.relative(d, file))
          if (fs.lstatSync(file).isDirectory()) walk(file)
        }
      } catch { /* no refs */ }
    }
    walk(path.join(d, 'refs/remotes'))
    walk(path.join(d, 'refs/heads'))
    return ['HEAD', 'index', 'packed-refs', 'logs/HEAD', 'FETCH_HEAD', 'config', 'refs/stash', 'switchboard-no-auto-merge', ...refs].map(f => `${d}/${f}:${statKey(path.join(d, f))}`)
  })
  return `${out}\n${files.join('|')}\n${meta.join('|')}`
}
const statusHead = (out: string) => { const head = out.split('\0').find(line => line.startsWith('# branch.oid '))?.slice(13); return head && head !== '(initial)' ? head : undefined }
export async function readRepo(root: string, gh?: string): Promise<Omit<RepoView, 'sessionId' | 'busy' | 'result'>> {
  const check = await readGit(root, STATUS)
  if (!check.ok) throw new Error(why(check))
  let cached = repoCache.get(root)
  if (!cached) {
    const dirs = await git(root, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'])
    cached = { at: 0, key: '', view: undefined as never, dirs: dirs.out.trim().split('\n').filter(Boolean) }
  }
  const key = cacheKey(root, check.out, cached.dirs)
  if (cached.at && repoClock() - cached.at < KEEP_READ_MS && key === cached.key) {
    const view = { ...cached.view, at: Date.now() }
    return withPending(root, statusHead(check.out), view)
  }
  const [s, heads, log, stash] = await Promise.all([Promise.resolve(parseRepoStatus(check.out)), branches(root), git(root, ['log', '-15', '--no-show-signature', '--format=%h%x09%s%x09%ar']), git(root, ['stash', 'list', '--no-show-signature', '--format=%gd'])])
  const remote = (s.branch && (await config(root, `branch.${s.branch}.remote`))) || 'origin'
  const github = githubRepo((await git(root, ['remote', 'get-url', remote])).out)
  const pr = github && gh && s.branch && s.upstream ? await prFor(root, github, (await pushTarget(root, s)).name, gh) : undefined
  const merge = s.branch ? await readMerge(root, s.branch, remote, pr?.base).catch(() => undefined) : undefined
  // The card's lanes: a branch against its base (the remote one when there is one), main against its upstream.
  const baseRef = merge && ((await git(root, ['rev-parse', '--verify', '-q', `${remote}/${merge.base}`])).ok ? `${remote}/${merge.base}` : merge.base)
  const against = baseRef ?? s.upstream
  const me = await config(root, 'user.email')
  const lanes = against ? await readLanes(root, against, me).catch(() => undefined) : undefined
  const sent = s.upstream ?? baseRef
  const outgoing = sent ? parseNumstat((await git(root, [LIT, 'diff', '--numstat', '-z', `${sent}...HEAD`])).out) : undefined
  const ci = github && gh && s.branch && s.upstream ? await runFor(root, github, (await pushTarget(root, s)).name, gh).catch(() => undefined) : undefined
  const ship = (({ take, kept }) => ({ files: take.map(f => f.path), kept: kept.map(shown) }))(shipFiles(s.files))
  const view = {
    merge, ...(lanes ? { lanes } : {}), ...(outgoing ? { outgoing } : {}), ship,
    ...await (async () => { const w = await worktreeOf(root), into = w && await checkoutBranch(w.main); return w ? { worktree: true, auto: autoMergeOn(w.main), ...(into ? { into } : {}) } : {} })(),
    name: path.basename(root), branch: s.branch, upstream: s.upstream, ahead: s.ahead, behind: s.behind, files: s.files, branches: heads, sync: syncAction(s),
    log: log.out.split('\n').filter(Boolean).map(l => { const [hash, subject, when] = l.split('\t'); return { hash, subject: subject ?? '', when: when ?? '' } }),
    stashes: stash.out.split('\n').filter(Boolean).length, github, pr, ...(ci ? { ci } : {}), at: Date.now(),
  }
  repoCache.set(root, { at: repoClock(), key, view, dirs: cached.dirs })
  return withPending(root, statusHead(check.out), view)
}
const withPending = (root: string, head: string | undefined, view: Omit<RepoView, 'sessionId' | 'busy' | 'result'>) => {
  const p = pendingAt(root, head)
  return { ...view, ...(p ? { pending: { text: leftovers(p.text, view.ship?.files ?? []), last: p.last, at: p.at } } : {}) }
}

/** Deletes untracked files one by one, only plain paths whose folder stays inside the repo. */
async function removeUntracked(root: string, files: RepoFile[]): Promise<string | undefined> {
  const top = await fs.promises.realpath(root)
  for (const f of files) {
    const full = path.join(root, f.path)
    const dir = await fs.promises.realpath(path.dirname(full)).catch(() => '')
    if (dir !== top && !dir.startsWith(top + path.sep)) return `${f.path} leads outside the repo, so it was left alone`
    if ((await fs.promises.lstat(full)).isDirectory()) return `${f.path} is a folder, so it was left alone`
    await fs.promises.unlink(full)
  }
  return undefined
}

type Parked = { file: string; temp: string; dir: string }
async function parkFiles(root: string, files: RepoFile[]): Promise<Parked[]> {
  const moved: Parked[] = []
  try {
    for (const f of files) {
      const file = path.join(root, f.path), dir = await fs.promises.mkdtemp(path.join(path.dirname(file), '.switchboard-'))
      const temp = path.join(dir, path.basename(file))
      try { await fs.promises.rename(file, temp) } catch (err) { await fs.promises.rmdir(dir); throw err }
      moved.push({ file, temp, dir })
    }
    return moved
  } catch (err) {
    await unparkFiles(moved)
    throw err
  }
}
async function unparkFiles(moved: Parked[]): Promise<void> {
  for (const { file, temp, dir } of moved.reverse()) {
    await fs.promises.rename(temp, file)
    await fs.promises.rmdir(dir)
  }
}

/** One button press. Refuses rather than guesses; confirmed comes from the in-page confirm. */
/** Holds off an update reload while the op runs. */
/** inUse: a live chat runs in this folder (merge-back then keeps the worktree). */
/** live: which worktrees a running chat holds, for merge-all and an uncommitted merge-back. */
export async function gitOp(root: string, c: GitCmd, gh?: string, inUse = false, live: (wt: string) => boolean = () => true): Promise<GitResult> {
  const release = hold()
  try {
    const r = await runOp(root, c, gh, inUse, live), hooks = /^(Committed|Published|Pushed) /.test(r.text) ? await looseHooks(root) : undefined
    return hooks ? { ...r, text: `${r.text}. The hooks in ${hooks.replace(root + path.sep, '')} did not run, because a chat in a container can change them` } : r
  } finally { repoCache.delete(root); release() }
}

async function runOp(root: string, c: GitCmd, gh: string | undefined, inUse: boolean, live: (wt: string) => boolean): Promise<GitResult> {
  // Any op may change the branch's PR and run; look again after it.
  prs.clear()
  runs.clear()
  const s = await status(root, git)
  // The page lists files with the repo's filters off, so it can name some that did not change.
  if (c.files?.some(p => !s.files.some(f => f.path === p))) {
    const shownToo = new Set((await status(root)).files.map(f => f.path))
    c = { ...c, files: c.files.filter(p => s.files.some(f => f.path === p) || !shownToo.has(p)) }
    if (!c.files?.length && c.op !== 'ship') return no('None of these files changed')
  }
  const pushConfirm = (t: { remote: string; name: string }) => (MAIN.test(t.name) && !c.confirmed ? `Confirm the push to ${t.remote}/${t.name} first` : undefined)
  switch (c.op) {
    case 'commit':
    case 'commit-push': {
      const sum = cleanInvisible(c.summary ?? '', false), desc = cleanInvisible(cleanMessage(c.description ?? ''), false)
      const args = commitArgs(sum.text, desc.text)
      if (typeof args === 'string') return no(args)
      if (!s.branch) return no('Not on a branch (detached HEAD), so nothing was committed')
      const files = pickFiles(s.files, c.files ?? [])
      if (typeof files === 'string') return no(files)
      const t = await pushTarget(root, s)
      const ask = c.op === 'commit-push' ? pushConfirm(t) : undefined
      if (ask) return no(ask)
      const paths = files.flatMap(f => (f.from ? [f.from, f.path] : [f.path]))
      // Agent files the user checked still go in, untouched.
      const sc = await scrub(root, shipFiles(files).take)
      const gone = sum.count + desc.count + sc.n
      // Anything else already staged stays out, and goes back after. No pathspec: a pathspec commit uses a temp index that hooks' git add never leaves.
      const tree = (await git(root, ['write-tree'])).out.trim() || undefined
      const only = await stageOnly(root, paths)
      if (!only.ok) return putBack(root, sc, paths, why(only))
      const add = await stage(root, paths)
      if (!add.ok) return putBack(root, sc, paths, why(add))
      // Hooks may run, hence the long timeout.
      const made = await git(root, [LIT, ...args], SLOW)
      if (!made.ok) {
        const out = await putBack(root, sc, paths, why(made))
        // Nothing was recorded, so the index goes back exactly as the user had it.
        if (tree) await git(root, [LIT, 'read-tree', tree])
        return out
      }
      await restage(root, tree, only.extra)
      dropPending(root)
      const done = `Committed ${plural(files.length, 'file')} to ${s.branch}`
      if (c.op === 'commit') return { ok: true, text: done + removed(gone) }
      const p = await push(root, t)
      return p.ok ? { ok: true, text: `${done} and pushed to ${t.remote}/${t.name}${removed(gone)}` } : no(`${done}, but the push failed: ${why(p)}${removed(gone)}`)
    }
    case 'ship': {
      // The card's one press: every change but agent files, then push. Never pulls, never forces.
      if (!c.confirmed) return no('Confirm the commit and push first')
      if (!s.branch) return no('Not on a branch (detached HEAD), so nothing was committed')
      if (s.files.some(f => f.status === 'conflict')) return no('Resolve the conflicts first')
      const { take, kept, held } = shipFiles(s.files)
      if (!sameSet(c.files ?? [], take.map(f => f.path))) return no('Changed since you confirmed; review again')
      const t = await pushTarget(root, s)
      if (s.behind && !t.publish) return no(`Pull first: ${s.upstream} has ${plural(s.behind, 'commit')} this branch does not`)
      const m = await readMerge(root, s.branch, t.remote).catch(() => undefined)
      if (m?.files) return no(`Merge ${m.base} first: ${plural(m.files, 'file')} would conflict`)
      if (!take.length && !s.ahead && !t.publish) return no(kept.length ? `Only agent files changed (${kept.map(shown).join(', ')}), so nothing was committed` : 'Nothing to commit or push')
      // Reach the remote before committing, and catch a push made since the last fetch.
      if (!(await git(root, ['remote', 'get-url', t.remote])).ok || await noRemote(root, t.remote)) return no(`There is no remote named ${t.remote}, so nothing was committed`)
      const ls = await git(root, ['ls-remote', t.remote, `refs/heads/${t.name}`])
      if (!ls.ok) return no(`Can't reach ${t.remote} (${why(ls)}), so nothing was committed`)
      const tip = ls.out.split('\t')[0].trim()
      if (tip && !(await git(root, ['merge-base', '--is-ancestor', tip, 'HEAD'])).ok) return no(`Pull first: ${t.remote}/${t.name} has commits this branch does not`)
      let done = '', gone = 0
      if (take.length) {
        const sum = cleanInvisible(c.summary ?? '', false), desc = cleanInvisible(cleanMessage(c.description ?? ''), false)
        const args = commitArgs(sum.text, desc.text)
        if (typeof args === 'string') return no(args)
        // Index holds only the confirmed paths (agent files and anything staged since out), then commit it with no pathspec.
        const commitPaths = take.flatMap(f => f.from ? [f.from, f.path] : [f.path])
        const tree = (await git(root, ['write-tree'])).out.trim() || undefined
        const only = await stageOnly(root, commitPaths)
        if (!only.ok) return no(why(only))
        const ship = take.filter(f => !held.has(f.path))
        const sc = await scrub(root, ship), shipPaths = ship.flatMap(f => f.from ? [f.from, f.path] : [f.path])
        const parked = await parkFiles(root, take.filter(f => held.has(f.path)))
        gone = sum.count + desc.count + sc.n
        const add = await stage(root, shipPaths)
        if (!add.ok) { await unparkFiles(parked); return putBack(root, sc, shipPaths, why(add)) }
        const made = await git(root, [LIT, ...args], SLOW)
        await unparkFiles(parked)
        if (!made.ok) {
          const out = await putBack(root, sc, shipPaths, why(made))
          if (tree) await git(root, [LIT, 'read-tree', tree])
          return out
        }
        dropPending(root)
        done = `Committed ${plural(take.length, 'file')} to ${s.branch}`
      }
      const p = await push(root, t)
      const left = kept.length ? `; left out ${kept.map(shown).join(', ')}` : ''
      if (!p.ok) return no(`${done ? `${done}, but the push failed` : 'The push failed'}: ${why(p)}${removed(gone)}`)
      return { ok: true, text: `${done ? `${done} and pushed` : `Pushed ${s.branch}`} to ${t.remote}/${t.name}${left}${removed(gone)}` }
    }
    case 'push': {
      // The phone's push: the current branch to its own upstream, fast-forward only (git refuses anything else without force).
      if (!s.branch) return no('Not on a branch (detached HEAD)')
      const t = await pushTarget(root, s)
      if (!t.publish && !s.ahead) return no('Nothing to push')
      if (s.behind && !t.publish) return no(`Pull first: ${s.upstream} has ${plural(s.behind, 'commit')} this branch does not`)
      const ask = pushConfirm(t)
      if (ask) return no(ask)
      const p = await push(root, t)
      if (!p.ok) return no(why(p))
      return { ok: true, text: t.publish ? `Published ${s.branch} to ${t.remote}/${t.name}` : `Pushed ${plural(s.ahead, 'commit')} to ${t.remote}/${t.name}` }
    }
    case 'sync': {
      if (!s.branch) return no('Not on a branch (detached HEAD)')
      const kind = syncAction(s).kind
      if (kind === 'push' || kind === 'publish') {
        const t = await pushTarget(root, s)
        const ask = pushConfirm(t)
        if (ask) return no(ask)
        const p = await push(root, t)
        if (!p.ok) return no(why(p))
        return { ok: true, text: kind === 'publish' ? `Published ${s.branch} to ${t.remote}/${t.name}` : `Pushed ${plural(s.ahead, 'commit')} to ${t.remote}/${t.name}` }
      }
      if (kind === 'pull') {
        const p = await git(root, ['pull', '--ff-only'], SLOW)
        return p.ok ? { ok: true, text: `Pulled ${plural(s.behind, 'commit')} into ${s.branch}` } : no(why(p))
      }
      const f = await git(root, ['fetch'], SLOW)
      if (!f.ok) return no(why(f))
      const after = await status(root, git)
      return { ok: true, text: after.behind ? `Fetched: ${plural(after.behind, 'commit')} to pull` : 'Fetched: up to date' }
    }
    case 'undo': {
      if (!c.confirmed) return no('Confirm the undo first')
      if (!(await git(root, ['rev-parse', '--verify', '-q', 'HEAD~1'])).ok) return no('There is no earlier commit to go back to')
      if ((await git(root, ['branch', '-r', '--contains', 'HEAD'])).out.trim()) return no('The last commit is already pushed, so it stays')
      const subject = (await git(root, ['log', '-1', '--format=%s'])).out.trim()
      const r = await git(root, ['reset', '--soft', 'HEAD~1'])
      return r.ok ? { ok: true, text: `Undid "${subject}": its changes are staged again` } : no(why(r))
    }
    case 'discard': {
      if (!c.confirmed) return no('Confirm the discard first')
      const files = pickFiles(s.files, c.files ?? [])
      if (typeof files === 'string') return no(files)
      const tracked = files.filter(f => f.status !== 'untracked').flatMap(f => (f.from ? [f.from, f.path] : [f.path]))
      const added = files.filter(f => f.status === 'added').map(f => f.path)
      if (added.length) {
        const r = await git(root, [LIT, 'rm', '--force', '--', ...added])
        if (!r.ok) return no(why(r))
      }
      const restore = tracked.filter(p => !added.includes(p))
      if (restore.length) {
        const r = await git(root, [LIT, 'restore', '--source=HEAD', '--staged', '--worktree', '--', ...restore])
        if (!r.ok) return no(why(r))
      }
      const problem = await removeUntracked(root, files.filter(f => f.status === 'untracked'))
      return problem ? no(problem) : { ok: true, text: `Discarded ${plural(files.length, 'file')}` }
    }
    case 'switch': {
      const b = c.branch ?? ''
      // A ref made outside git branch can look like a flag (--orphan=x).
      if (branchProblem(b)) return no(`Switchboard won't switch to ${b}`)
      if (!(await branches(root)).includes(b)) return no(`There is no local branch named ${b}`)
      if (b === s.branch) return no(`Already on ${b}`)
      // Before the stash, so a refusal leaves the changes where they are.
      const bad = boxRan(root) ? await insideProblem(root, [b]) : undefined
      if (bad) return no(bad)
      if (s.files.length) {
        if (!c.stash) return no('Commit or stash the changes first')
        const st = await git(root, ['stash', 'push', '-u', '-m', `Switchboard: before switching to ${b}`])
        if (!st.ok) return no(why(st))
      }
      const r = await git(root, ['switch', b])
      return r.ok ? { ok: true, text: `Switched to ${b}${s.files.length ? '; the changes are in the stash' : ''}` } : no(why(r))
    }
    case 'create': {
      const b = c.branch?.trim() ?? ''
      const bad = branchProblem(b)
      if (bad) return no(bad)
      if (!(await git(root, ['check-ref-format', '--branch', b])).ok) return no(`"${b}" is not a valid branch name`)
      if ((await branches(root)).includes(b)) return no(`${b} already exists`)
      const r = await git(root, ['switch', '-c', b])
      return r.ok ? { ok: true, text: `Created ${b} and switched to it` } : no(why(r))
    }
    case 'delete-branch': {
      const b = c.branch ?? ''
      if (!c.confirmed) return no('Confirm the delete first')
      if (branchProblem(b)) return no(`Switchboard won't delete ${b}`)
      if (MAIN.test(b)) return no(`${b} is never deleted from here`)
      if (b === s.branch) return no('That is the current branch')
      if (!(await branches(root)).includes(b)) return no(`There is no local branch named ${b}`)
      // -d, not -D: git keeps a branch with unmerged commits.
      const r = await git(root, ['branch', '-d', b])
      return r.ok ? { ok: true, text: `Deleted ${b}` } : no(why(r))
    }
    case 'merge-back': {
      if (!c.confirmed) return no('Confirm the merge first')
      const w = await worktreeOf(root)
      if (!w) return no('This is not a worktree, so there is nothing to merge back')
      // A branch made off another one would bring that branch's commits along in a git merge.
      if (s.files.length || await otherFork(w.main, w.wt)) {
        // Uncommitted work goes the Merge all way (commits ride along in its patch), never while a chat can still write there.
        if (!WT_DIR.test(realOf(w.wt))) return no('Only Switchboard worktrees under .claude/worktrees merge back from here')
        if (inUse || live(realOf(w.wt))) return no('A chat is still running in it; Merge back once it ends')
        return mergeWorktrees(root, live, repoChecks, w.wt)
      }
      if (!s.branch) return no('The worktree is on a detached HEAD, so nothing was merged')
      const head = (await git(w.main, ['rev-parse', '--abbrev-ref', 'HEAD'])).out.trim()
      if (!head || head === 'HEAD') return no('The main checkout is on a detached HEAD, so nothing was merged')
      const token = takeLock(w.main)
      if (!token) return no('A merge is already running for this repo')
      const m = await git(w.main, ['merge', '--no-edit', s.branch], SLOW)
      if (!m.ok) await git(w.main, ['merge', '--abort'])
      dropLock(w.main, token)
      if (!m.ok) {
        const conflict = /CONFLICT/.test(m.out)
        return no(conflict ? `Merge conflict merging ${s.branch} into ${head}. Nothing was changed; merge ${head} into the worktree branch and fix it there first` : why(m))
      }
      // A chat still running there would lose its cwd, so the worktree and branch stay until it ends.
      if (inUse || startingTree(w.wt)) return { ok: true, text: `Merged; worktree kept while the chat runs. ${s.branch} went into ${head}, nothing was pushed` }
      try { await saveIgnored(w.wt, path.join(keptDir(w.main, w.wt), 'ignored')) } catch (err) {
        return { ok: true, text: `Merged ${s.branch} into ${head}, but the worktree stayed: could not copy its ignored files (${(err as Error).message})` }
      }
      // A worktree that will not go stays, with the merge already done.
      await unlockStale(w.main, w.wt)
      const rm = await removeTree(w.main, w.wt, false, git)
      if (!rm.ok) return { ok: true, text: `Merged ${s.branch} into ${head}, but the worktree stayed: ${why(rm)}` }
      await git(w.main, ['branch', '-d', s.branch])
      noteMerge(w.main, { ok: true, text: `Merged ${s.branch} into ${head}. Nothing was pushed` }, [path.basename(w.wt)], [])
      return { ok: true, text: `Merged ${s.branch} into ${head} and removed the worktree. Nothing was pushed` }
    }
    case 'merge-all': return c.confirmed ? mergeWorktrees(root, live, repoChecks, c.only) : no('Confirm the merge first')
    case 'stash': {
      if (!s.files.length) return no('Nothing to stash')
      const r = await git(root, ['stash', 'push', '-u', '-m', `Switchboard ${new Date().toISOString().slice(0, 16)}`])
      return r.ok ? { ok: true, text: `Stashed ${plural(s.files.length, 'file')}` } : no(why(r))
    }
    case 'pop': {
      const r = await git(root, ['stash', 'pop'])
      return r.ok ? { ok: true, text: 'Popped the last stash' } : no(why(r))
    }
    case 'rerun': {
      // The run is looked up here, never taken from the page.
      if (!gh || !s.branch || !s.upstream) return no('No GitHub Actions run to re-run')
      const t = await pushTarget(root, s)
      const repo = githubRepo((await git(root, ['remote', 'get-url', t.remote])).out)
      const ci = repo && await runFor(root, repo, t.name, gh)
      if (!repo || !ci || ci.status !== 'completed' || !FAILED.has(ci.conclusion ?? '')) return no('The last run did not fail, so nothing was re-run')
      const r = await exec(gh, ['run', 'rerun', String(ci.id), '--failed', '--repo', repo.replace('https://github.com/', '')], QUICK, root)
      runs.clear()
      return r.ok ? { ok: true, text: `Re-running the failed jobs in ${ci.workflow}` } : no(why(r))
    }
    case 'pr': {
      if (!s.branch || !s.upstream) return no('Publish the branch first')
      const t = await pushTarget(root, s)
      const repo = githubRepo((await git(root, ['remote', 'get-url', t.remote])).out)
      if (!repo) return no(`${t.remote} is not a GitHub remote`)
      const compare = `${repo}/compare/${t.name.split('/').map(encodeURIComponent).join('/')}?expand=1`
      if (!gh) return { ok: true, text: 'Opened the compare page (gh is not installed)', open: compare }
      if (!(await exec(gh, ['auth', 'status'], QUICK, root)).ok) return { ok: true, text: 'gh is not signed in (run gh auth login), so the compare page opened', open: compare }
      // gh asks git for the changes here, and that looks inside too.
      const bad = boxRan(root) ? await insideProblem(root) : undefined
      if (bad) return no(bad)
      // --repo pins the base to this branch's remote, never another one gh might pick.
      const r = await exec(gh, ['pr', 'create', '--repo', repo.replace('https://github.com/', ''), '--head', t.name, '--fill', '--web'], SLOW, root)
      return r.ok ? { ok: true, text: 'Opened the new pull request in your browser' } : { ok: true, text: `gh said: ${why(r)}; the compare page opened`, open: compare }
    }
  }
}
