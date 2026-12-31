#!/usr/bin/env node
// Runs a Switchboard setup plan (JSON steps from src/hub/setup.ts) on any OS.
//   node setup-run.mjs plan.json [--dry-run]
//   node setup-run.mjs --refresh          (refresh copies and pick up synced skills at window start)
//   node setup-run.mjs --headers <name>   (the 21st headersHelper: prints {"<name>": key} from the OS store)
//   node setup-run.mjs --keyed <KEY> <cmd...>   (runs an MCP server with that saved Sign-ins key in its env)
// The 21st key comes from API_KEY_21ST in the env only, goes to the OS store by stdin or env, and is never printed.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { basename, delimiter, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SERVICE = 'switchboard-21st'
// Copied out of the extension folder, which moves on update.
const HELPER = '~/.claude/switchboard/setup-run.mjs'
const KEY_FILE = '~/.claude/switchboard/21st.key'

export const expand = (p, home = homedir()) => (p.startsWith('~/') ? join(home, p.slice(2)) : p)

/** macOS keychain, or a DPAPI file only this Windows user can read; undefined where there is no store. */
export function storeKey(key, platform = process.platform, home = homedir()) {
  // detached: no controlling terminal, else security prompts on the tty and ignores stdin.
  if (platform === 'darwin') return { cmd: 'security', args: ['add-generic-password', '-U', '-s', SERVICE, '-a', userInfo().username, '-w'], input: `${key}\n${key}\n`, detached: true }
  if (platform === 'win32') return { cmd: 'powershell', args: ['-NoProfile', '-NonInteractive', '-Command', 'ConvertTo-SecureString $env:API_KEY_21ST -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -NoNewline $env:SB_KEY_FILE'], env: { API_KEY_21ST: key, SB_KEY_FILE: expand(KEY_FILE, home) } }
  return undefined
}

export function readKey(platform = process.platform, home = homedir()) {
  if (platform === 'darwin') return { cmd: 'security', args: ['find-generic-password', '-s', SERVICE, '-w'] }
  if (platform === 'win32') return { cmd: 'powershell', args: ['-NoProfile', '-NonInteractive', '-Command', "[Net.NetworkCredential]::new('', (Get-Content $env:SB_KEY_FILE | ConvertTo-SecureString)).Password"], env: { SB_KEY_FILE: expand(KEY_FILE, home) } }
  return undefined
}

/** The server's config: a headersHelper reading the store, else ${API_KEY_21ST}, which Claude Code fills from its env. */
export function mcpConfig(url, header, platform = process.platform, home = homedir()) {
  if (!readKey(platform, home)) return { type: 'http', url, headers: { [header]: '${API_KEY_21ST}' } }
  const helper = platform === 'win32' ? expand(HELPER, home).replace(/\\/g, '/') : expand(HELPER, home)
  return { type: 'http', url, headersHelper: `node "${helper}" --headers ${header}` }
}

/** claude is claude.cmd on Windows, which only runs through a shell; args with spaces or quotes are quoted for it. */
export function commandFor(cmd, args, platform = process.platform) {
  if (platform !== 'win32') return { cmd, args, shell: false }
  // Backslashes before a quote, or the closing one, double.
  return { cmd, args: args.map(a => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"` : a)), shell: true }
}

/** wait: seconds, after which a command still running is stopped and counts as done (codex mcp add waiting on a browser login). */
function run(cmd, args, quiet, wait) {
  const c = commandFor(cmd, args)
  if (quiet === 'probe') return spawnSync(c.cmd, c.args, { stdio: 'ignore', shell: c.shell, timeout: 15_000 }).status === 0
  const r = spawnSync(c.cmd, c.args, { stdio: [wait ? 'ignore' : 'inherit', quiet ? 'ignore' : 'inherit', 'inherit'], shell: c.shell, ...(wait ? { timeout: wait * 1000 } : {}) })
  return r.status === 0 || (!!wait && r.error?.code === 'ETIMEDOUT')
}

// Not through a shell: the key rides in stdin or env only. The timeout keeps a prompt from hanging Set up.
const direct = (c, stdio) => spawnSync(c.cmd, c.args, { input: c.input, env: { ...process.env, ...c.env }, stdio, encoding: 'utf8', windowsHide: true, detached: c.detached, timeout: 15_000 })

/** The key from the env, else from the plain-text header an older Set up wrote into ~/.claude.json. */
export function keyFor(k, env = process.env, home = homedir()) {
  const key = (env.API_KEY_21ST ?? '').trim()
  if (key) return key
  try {
    const v = JSON.parse(readFileSync(join(home, '.claude.json'), 'utf8')).mcpServers[k.name].headers[k.header]
    return typeof v === 'string' && !v.includes('${') ? v.trim() : ''
  } catch { return '' }
}

/** Stores the key, then replaces the server (an older Set up left the key in ~/.claude.json). false when it failed. */
function addKeyed(k, key, dry) {
  const store = storeKey(key)
  const config = JSON.stringify(mcpConfig(k.url, k.header))
  console.log(store ? `> keep the ${k.name} key in ${process.platform === 'win32' ? expand(KEY_FILE) : 'the keychain'}` : `> ${k.name}: no secret store here, so set API_KEY_21ST in your shell profile`)
  console.log(`> claude mcp remove --scope user ${k.name}`)
  console.log(`> claude mcp add-json --scope user ${k.name} ${config}`)
  if (dry) return true
  if (store) {
    mkdirSync(dirname(expand(KEY_FILE)), { recursive: true })
    cpSync(fileURLToPath(import.meta.url), expand(HELPER))
    if (direct(store, ['pipe', 'ignore', 'ignore']).status !== 0) return false
  }
  run('claude', ['mcp', 'remove', '--scope', 'user', k.name], true)
  return run('claude', ['mcp', 'add-json', '--scope', 'user', k.name, config], true)
}

const cloneUrl = repo => `https://github.com/${repo}.git`

/** '' when cloned, else git's last line. Blobless, so every old tree comes along for unedited, without the old file bodies.
 * autocrlf off: files land as committed, so an installed copy hashes like upstream's blobs. */
function gitClone(repo, dir) {
  const r = spawnSync('git', ['-c', 'core.autocrlf=false', 'clone', '-q', '--filter=blob:none', cloneUrl(repo), dir], { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, timeout: 120_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } })
  if (r.error) return r.error.message
  return r.status === 0 ? '' : (r.stderr.trim().split('\n').at(-1) || `git exited ${r.status}`)
}

/** Every object id in the clone's history, blobs included (a blobless clone prints the ones it never fetched with a leading ?). Empty when git fails. */
function historyIds(dir) {
  const r = spawnSync('git', ['-C', dir, 'rev-list', '--all', '--objects', '--missing=print'], { encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true, timeout: 120_000 })
  return new Set(r.status === 0 ? r.stdout.split('\n').map(l => l.split(' ')[0].replace(/^\?/, '')) : [])
}

// Imported when needed: the --headers copy in ~/.claude/switchboard has no sweep.mjs beside it.
const sweep = () => import('./sweep.mjs')

// What was copied last, by skill: a copy still matching its digest has no edits of its own. mirrorSkill's by name, installOwnSkills' by root/name.
const MIRRORED = '~/.claude/switchboard/codex-skills.json'
const OWN = '~/.claude/switchboard/own-skills.json'
const recorded = (map, home) => { try { return JSON.parse(readFileSync(expand(map, home), 'utf8')) ?? {} } catch { return {} } }
function record(map, n, digest, home) {
  const file = expand(map, home)
  mkdirSync(dirname(file), { recursive: true })
  // Renamed into place, so a Set up and a refresh at once never read half a file.
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify({ ...recorded(map, home), [n]: digest }, null, 1) + '\n')
  renameSync(tmp, file)
}

// Left by running a skill or opening its folder, so no edit.
const JUNK = new Set(['__pycache__', '.DS_Store'])

/** One hash over a folder's paths (empty folders too) and bytes, links followed. copy: a link inside counts as an edit, since a copy is made without any. */
function digestOf(dir, copy = false) {
  const h = createHash('sha256')
  const walk = rel => {
    for (const f of readdirSync(join(dir, rel)).sort()) {
      if (JUNK.has(f)) continue
      const r = rel ? `${rel}/${f}` : f
      if (copy && lstatSync(join(dir, r)).isSymbolicLink()) h.update(`${r}@\0`)
      const st = statSync(join(dir, r), { throwIfNoEntry: false })
      if (st?.isDirectory()) { h.update(`${r}/\0`); walk(r); continue }
      // A dangling link has no body.
      const body = st ? readFileSync(join(dir, r)) : Buffer.alloc(0)
      h.update(`${r}\0${body.length}\0`).update(body)
    }
  }
  walk('')
  return h.digest('hex')
}

const blobId = body => createHash('sha1').update(`blob ${body.length}\0`).update(body).digest('hex')

/** True when every file in dir is one upstream once had (known: historyIds), so the copy is an older upstream one nobody edited. A link counts as an edit. */
function unedited(dir, known) {
  return readdirSync(dir).every(f => {
    const p = join(dir, f), st = lstatSync(p)
    if (st.isSymbolicLink()) return false
    return JUNK.has(f) || (st.isDirectory() ? unedited(p, known) : known.has(blobId(readFileSync(p))))
  })
}

/** Copies from over to by way of a hidden sibling, so a failed copy leaves the old one. */
function replaceDir(from, to, opts) {
  const tmp = join(dirname(to), `.${basename(to)}.sb-new-${process.pid}`), old = join(dirname(to), `.${basename(to)}.sb-old-${process.pid}`)
  try {
    mkdirSync(dirname(to), { recursive: true })
    rmSync(tmp, { recursive: true, force: true })
    cpSync(from, tmp, { recursive: true, ...opts })
    const had = existsSync(to)
    if (had) renameSync(to, old)
    // There already: another run's copy won, and it stays.
    try { renameSync(tmp, to) } catch (e) { if (had && !existsSync(to)) renameSync(old, to); throw e }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
    if (existsSync(to)) rmSync(old, { recursive: true, force: true })
  }
}

/** Codex reads ~/.agents/skills: a skill on in ~/.claude/skills (not held in skills-archive) is copied there when missing, and again when it changed
 * and the copy is as this left it (or was the same before). An edited copy, a link and a GENERIC one (installOwnSkills refreshes those) stay. existing: a missing one is not added. True when it copied. */
export function mirrorSkill(n, home = homedir(), log = () => {}, existing = false, synced) {
  if (!plainName(n)) return false
  const from = synced ?? join(home, '.claude', 'skills', n), to = join(home, '.agents', 'skills', n)
  const codexHome = process.env.CODEX_HOME || join(home, '.codex')
  if (!existsSync(join(from, 'SKILL.md')) || lstatSync(join(codexHome, 'skills', n), { throwIfNoEntry: false })) return false
  const st = lstatSync(to, { throwIfNoEntry: false })
  if (!st && existing) return false
  try {
    if (st) {
      if (!st.isDirectory() || isOurs(to)) return false
      const last = recorded(MIRRORED, home)[n]
      if (synced && !last?.sync) return false
      const had = digestOf(to, true)
      if (had === digestOf(from)) { if (!synced && last !== had) record(MIRRORED, n, had, home); return false }
      if ((last?.sync ? last.digest : last) !== had) return false
    }
    // dereference: a claude-mods link lands as a copy.
    replaceDir(from, to, { dereference: true, filter: f => !JUNK.has(basename(f)) })
    const digest = digestOf(to)
    record(MIRRORED, n, synced ? { sync: true, digest } : digest, home)
  } catch (e) { log(`${n}: could not copy for Codex (${e.message}), ${existsSync(to) ? 'the copy there stays' : 'not added'}.`); return false }
  log(`${st ? 'Updated' : 'Added'} skill ${n} for Codex`)
  return true
}

function standalone(dir) {
  return readdirSync(dir, { withFileTypes: true }).every(f => {
    if (JUNK.has(f.name)) return true
    const file = join(dir, f.name)
    return f.isDirectory() ? standalone(file) : f.isFile() && !readFileSync(file).includes('CLAUDE_PLUGIN_ROOT')
  })
}

/** Local skills take precedence over claude.ai sync, and one held in skills-archive is not taken from it. Never adopt an existing folder as a sync copy.
 * existing (a window start, which nobody clicked): a copy the user deleted stays gone. */
export function mirrorAllSkills(home = homedir(), log = () => {}, existing = false) {
  const root = join(home, '.claude', 'skills')
  const local = existsSync(root) ? readdirSync(root) : []
  const changed = local.filter(n => !n.startsWith('.') && mirrorSkill(n, home, log, existing))
  const sync = join(home, '.claude', 'plugins', 'synced')
  const config = join(process.env.CODEX_HOME || join(home, '.codex'), 'config.toml')
  const dirs = dir => lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()
    ? readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.')).map(d => d.name) : []
  const keep = new Set(local), archive = join(home, '.claude', 'skills-archive')
  try {
    const toml = existsSync(config) ? readFileSync(config, 'utf8') : ''
    const plugins = new Set([...toml.matchAll(/^\[plugins\."([^"@]+)@[^"]+"\]/gm)].map(m => m[1]))
    for (const account of dirs(sync)) for (const plugin of dirs(join(sync, account))) {
      if (plugins.has(plugin.replace(/~g\d+$/, ''))) continue
      const skills = join(sync, account, plugin, 'skills')
      for (const n of dirs(skills)) {
        if (!plainName(n) || keep.has(n) || plugins.has(n) || lstatSync(join(archive, n), { throwIfNoEntry: false })) continue
        const from = join(skills, n)
        if (!existsSync(join(from, 'SKILL.md'))) continue
        keep.add(n)
        if (standalone(from) && mirrorSkill(n, home, log, existing && Object.hasOwn(recorded(MIRRORED, home), n), from)) changed.push(n)
      }
    }
    for (const [n, last] of Object.entries(recorded(MIRRORED, home))) {
      if (!last?.sync || !plainName(n) || keep.has(n)) continue
      const to = join(home, '.agents', 'skills', n)
      const st = lstatSync(to, { throwIfNoEntry: false })
      // A copy the user deleted keeps its record, so it stays gone if the source comes back.
      if (!st?.isDirectory() || digestOf(to, true) !== last.digest) continue
      rmSync(to, { recursive: true })
      record(MIRRORED, n, undefined, home)
    }
  } catch (e) { log(`Could not refresh synced skills for Codex (${e.message}).`) }
  return changed
}

/** Clones the repo and sweeps each named skill (by its SKILL.md name, under k.path, default skills) before copying it into ~/.claude/skills.
 * k.file, when given, is read and copied as SKILL.md. These are kit skills (setup.json), so a flagged one is still copied in on, listed in flagged for review.
 * One already on is replaced only when it differs and holds nothing upstream never had; an edited, linked or archived one is the user's and stays.
 * Then each one on is mirrored for Codex (codex lists those), which carries an update to a Codex copy mirrorSkill made. */
export async function installSkills(k, { home = homedir(), clone = gitClone, log = console.log, scan } = {}) {
  const { intakeSkill } = await sweep()
  const tmp = mkdtempSync(join(tmpdir(), 'sb-skills-'))
  const out = { added: [], refreshed: [], flagged: [], kept: [], missing: [], refused: [], codex: [] }
  const file = k.file ?? 'SKILL.md'
  const intake = async (n, verb) => {
    let r
    try { r = await intakeSkill(found[n], n, { home, hold: false, ...(scan ? { scan } : {}) }) } catch (e) { out.refused.push(n); log(`${k.repo}: ${e.message}.`); return false }
    if (r.state === 'review' && !r.approvedAt) { out.flagged.push(n); log(`${verb} skill ${n}; the sweep flagged it (${r.severity}, ${r.issues} issues), review it in Switchboard, Settings, Installed.`) }
    else log(`${verb} skill ${n}${r.state === 'unscanned' ? ` (not swept: ${r.reason})` : ''}`)
    return true
  }
  const found = {}
  try {
    const repo = join(tmp, 'repo')
    const err = clone(k.repo, repo)
    if (err) { log(`${k.repo}: could not fetch (${err}), skipped.`); return { ...out, error: err } }
    const root = join(repo, k.path ?? 'skills')
    for (const d of existsSync(root) ? readdirSync(root) : []) {
      const md = join(root, d, file)
      // A linked skill folder is refused by its folder name; existsSync would follow it.
      if (lstatSync(join(root, d)).isSymbolicLink()) { if (k.names.includes(d)) found[d] = join(root, d); continue }
      const name = existsSync(md) && /^name:\s*["']?([^"'\s]+)/m.exec(readFileSync(md, 'utf8'))?.[1]
      if (name) found[name] = join(root, d)
    }
    let known
    for (const n of k.names) {
      const mine = join(home, '.claude', 'skills', n)
      const had = lstatSync(mine, { throwIfNoEntry: false })
      if (existsSync(join(home, '.claude', 'skills-archive', n)) || (had && !found[n])) { out.kept.push(n); continue }
      if (!found[n]) { out.missing.push(n); log(`${k.repo}: no skill named ${n}, skipped.`); continue }
      const linked = lstatSync(found[n]).isSymbolicLink()
      if (!linked) {
        // Without .git, so its digest matches a copy made from it.
        const staged = join(tmp, 'staged', n)
        cpSync(found[n], staged, { recursive: true, filter: f => basename(f) !== '.git' })
        if (file !== 'SKILL.md') cpSync(join(staged, file), join(staged, 'SKILL.md'))
        found[n] = staged
      }
      if (!had) { if (await intake(n, 'Added')) out.added.push(n); continue }
      if (linked || !had.isDirectory() || digestOf(mine, true) === digestOf(found[n])) { out.kept.push(n); continue }
      if (!unedited(mine, known ??= historyIds(repo))) { out.kept.push(n); log(`${n}: has files upstream never had, kept.`); continue }
      const aside = join(dirname(mine), `.${n}.sb-old-${process.pid}`)
      renameSync(mine, aside)
      if (await intake(n, 'Updated')) { out.refreshed.push(n); rmSync(aside, { recursive: true, force: true }); continue }
      rmSync(mine, { recursive: true, force: true })
      renameSync(aside, mine)
    }
    for (const n of k.names) if (mirrorSkill(n, home, log)) out.codex.push(n)
    return out
  } finally { rmSync(tmp, { recursive: true, force: true }) }
}

// esbuild.js ends each bundled SKILL.md with it: a copy carrying it came from Switchboard.
const GENERIC = '<!-- switchboard generic copy -->'
const isOurs = dir => existsSync(join(dir, 'SKILL.md')) && readFileSync(join(dir, 'SKILL.md'), 'utf8').includes(GENERIC)

const plainName = n => typeof n === 'string' && n !== '' && n !== '.' && n !== '..' && !/[\\/]/.test(n)

/** Copies Switchboard's own skills from the bundle into ~/<root> (~/.claude/skills, or ~/.agents/skills for Codex): a missing one is added, a copy of ours that differs is replaced.
 * existing (a window start, which nobody clicked): none is added, and one edited since it was copied stays.
 * A symlink (a claude-mods clone) and a copy without GENERIC (the user's own) are never touched. Each goes to a hidden sibling first,
 * so a failed copy leaves the old one; failed lists those, and the rest still run. */
export function installOwnSkills(k, { home = homedir(), log = console.log, root = join('.claude', 'skills'), existing = false } = {}) {
  const out = { added: [], refreshed: [], kept: [], linked: [], failed: [] }
  for (const n of k.names) {
    if (!plainName(n)) { out.failed.push(n); log(`${JSON.stringify(n)}: not a plain folder name, skipped.`); continue }
    const from = join(k.from, n), to = join(home, root, n)
    try {
      if (!existsSync(join(from, 'SKILL.md'))) { log(`${n}: not in this build, skipped.`); continue }
      const st = lstatSync(to, { throwIfNoEntry: false })
      if (st?.isSymbolicLink()) { out.linked.push(n); continue }
      if (st ? !isOurs(to) : existing) { out.kept.push(n); continue }
      const key = join(root, n)
      if (st) {
        const had = digestOf(to, true), last = recorded(OWN, home)[key]
        if (had === digestOf(from)) { if (last !== had) record(OWN, key, had, home); out.kept.push(n); continue }
        if (existing && last !== had) { out.kept.push(n); continue }
      }
      replaceDir(from, to)
      record(OWN, key, digestOf(to), home)
      if (st) { out.refreshed.push(n); log(`Updated skill ${n}`) } else { out.added.push(n); log(`Added skill ${n}`) }
    } catch (e) {
      out.failed.push(n); log(`${n}: could not copy (${e.message}), ${existsSync(to) ? 'the old copy stays' : 'not added'}.`)
    }
  }
  return out
}

// Claude's and Codex's, in the order mirrorAllSkills wants them.
const OWN_ROOTS = [join('.claude', 'skills'), join('.agents', 'skills')]

/** On a machine whose mods come from a claude-mods clone, unmarked copies in ~/.claude/skills follow its committed kit/skills. None is added;
 * an edited copy stays, and so does one whose source has uncommitted changes. */
function followClone(home, log) {
  let clone
  try { clone = JSON.parse(readFileSync(join(home, '.claude', 'plugins', 'known_marketplaces.json'), 'utf8'))['kenneth-mods'].source.path } catch { return }
  const src = typeof clone === 'string' && join(clone, 'kit', 'skills')
  if (!src || !existsSync(src)) return
  let known
  for (const n of readdirSync(src).sort()) {
    const from = join(src, n), to = join(home, '.claude', 'skills', n), key = join('.claude', 'skills', n)
    try {
      if (!existsSync(join(from, 'SKILL.md')) || !lstatSync(to, { throwIfNoEntry: false })?.isDirectory() || isOurs(to)) continue
      const had = digestOf(to, true), last = recorded(OWN, home)[key]
      if (had === digestOf(from)) { if (last !== had) record(OWN, key, had, home); continue }
      const dirty = spawnSync('git', ['--no-optional-locks', '-C', clone, 'status', '--porcelain', '--', `kit/skills/${n}`, ':(exclude)*/__pycache__/*'], { encoding: 'utf8', windowsHide: true, timeout: 15_000 })
      if (dirty.status !== 0 || dirty.stdout) continue
      if (last !== had && !unedited(to, known ??= historyIds(clone))) { log(`${n}: has edits claude-mods never had, kept.`); continue }
      replaceDir(from, to, { filter: f => !JUNK.has(basename(f)) })
      record(OWN, key, digestOf(to), home)
      log(`Updated skill ${n} from claude-mods`)
    } catch (e) { log(`${n}: could not copy from claude-mods (${e.message}), the old copy stays.`) }
  }
}

/** A window start: refresh unedited copies and add synced skills not copied before. */
export function refreshSkills(kit = dirname(fileURLToPath(import.meta.url)), home = homedir(), log = console.log) {
  const names = JSON.parse(readFileSync(join(kit, 'setup.json'), 'utf8')).own ?? []
  for (const root of OWN_ROOTS) installOwnSkills({ from: join(kit, 'skills'), names }, { home, log, root, existing: true })
  followClone(home, log)
  mirrorAllSkills(home, log, true)
}

/** After a kit plugin install: swept and badged, left on (setup.json is the curated list). Our own mods are not swept. */
export async function sweepPlugin(id, { intake } = {}) {
  if (id.endsWith('@kenneth-mods')) return undefined
  const intakePlugin = intake ?? (await sweep()).intakePlugin
  const r = await intakePlugin(id, { hold: false, set: async (p, on) => run('claude', ['plugin', on ? 'enable' : 'disable', p], true) })
  if (r?.state === 'review' && !r.approvedAt) console.log(`  ${id}: the sweep flagged it (${r.severity}, ${r.issues} issues); it stays on, review it in Switchboard, Settings, Installed.`)
  else if (r?.state === 'unscanned') console.log(`  ${id} not swept: ${r.reason}`)
  return r
}

const installers = { brew: 'Homebrew from https://brew.sh', winget: 'App Installer from https://aka.ms/getwinget', npm: 'Node.js with npm from https://nodejs.org' }
async function installedModels(url) {
  try {
    const r = await fetch(url + '/api/tags', { signal: AbortSignal.timeout(1000) })
    if (r.ok) return new Set((await r.json()).models.map(m => m.name.replace(/:latest$/, '')))
  } catch { /* Ollama may still be starting */ }
}

async function main(planFile, dry) {
  const steps = JSON.parse(readFileSync(planFile, 'utf8'))
  if (process.platform === 'win32' && process.env.LOCALAPPDATA && steps.some(s => s.ollama)) {
    process.env.PATH += delimiter + join(process.env.LOCALAPPDATA, 'Programs', 'Ollama')
  }
  // Switchboard reads it to know when this ends (setupRuns).
  if (!dry) {
    writeFileSync(planFile + '.pid', String(process.pid))
    process.on('exit', () => writeFileSync(planFile + '.pid', 'done'))
  }
  const modelsOnly = steps.some(s => s.ollama) && steps.every(s => s.program || s.ollama || s.bytes)
  const again = modelsOnly ? 'Download' : 'Bring over'
  const claude = modelsOnly || dry || run('claude', ['--version'], true)
  const failed = claude ? [] : ['Plugins and MCP servers: install Claude Code first (https://claude.com/claude-code)']
  const has = {}, said = new Set()
  let installed
  for (const s of steps) {
    const bring = s.program || s.ollama || s.bytes
    if (!claude && !bring) continue
    if (s.say !== undefined) { console.log(s.say); continue }
    if (s.ifExists && !existsSync(expand(s.ifExists))) continue
    if (s.ifRuns && !run(s.ifRuns[0], s.ifRuns.slice(1), true)) continue
    if (s.ollama && !dry) {
      installed = await installedModels(s.ollama)
      if (installed || !run('ollama', ['--version'], 'probe')) continue
      if (s.run && run(s.run[0], ['--version'], 'probe')) {
        console.log(`> ${s.run.join(' ')}`)
        if (!run(s.run[0], s.run.slice(1))) failed.push(s.label)
      }
      for (let i = 0; i < 10 && !installed; i++) {
        await new Promise(resolve => setTimeout(resolve, 1000))
        installed = await installedModels(s.ollama)
      }
      if (!installed) console.log(`Ollama is not open, so no model was downloaded. Open it, then press ${again} again.`)
      continue
    }
    const gone = (s.needs ?? []).find(c => !dry && !(has[c] ??= run(c, ['--version'], bring ? 'probe' : true)))
    if (gone) {
      if (!said.has(gone)) {
        said.add(gone)
        console.log(bring ? `Get ${installers[gone]}, then press ${again} again.` : `${gone} is not installed, so its steps are skipped (${s.label} and on).`)
      }
      continue
    }
    if (s.bytes && !dry) {
      if (!installed || installed.has(s.label.replace(/:latest$/, ''))) continue
      const problem = (await import('./model-room.mjs')).modelRoom(s.bytes)
      if (problem) { console.log(`${s.label}: ${problem}, skipped.`); continue }
    }
    const version = s.unless === 'ffmpeg' ? '-version' : s.unless === 'whisper-cli' ? '--help' : '--version'
    if (s.unless && !dry && run(s.unless, [version], bring ? 'probe' : true)) { console.log(`${s.label}: already installed`); continue }
    if (s.key) {
      const key = keyFor(s.key)
      if (!key) console.log(`${s.label}: no key in the env, skipped.`)
      else if (addKeyed(s.key, key, dry)) { if (!dry) console.log(`Added ${s.label}`) }
      else failed.push(s.label)
      continue
    }
    if (s.skills) {
      console.log(`> git clone --filter=blob:none ${cloneUrl(s.skills.repo)}, copy ${s.skills.names.join(' ')} to ~/.claude/skills and ~/.agents/skills, where missing or an older upstream copy nobody edited`)
      if (!dry && (await installSkills(s.skills)).error) failed.push(s.label)
      continue
    }
    if (s.own) {
      console.log(`> copy ${s.own.names.join(' ')} from ${expand(s.own.from)} to ~/.claude/skills and ~/.agents/skills, where missing or an older copy of ours`)
      if (!dry && OWN_ROOTS.map(root => installOwnSkills(s.own, { root })).some(r => r.failed.length)) failed.push(s.label)
      continue
    }
    if (s.copy) {
      const from = expand(s.copy.from), to = expand(s.copy.to)
      console.log(`> copy ${from} to ${to}`)
      if (!dry) { mkdirSync(dirname(to), { recursive: true }); rmSync(to, { recursive: true, force: true }); cpSync(from, to, { recursive: true }) }
    }
    if (!s.run) continue
    const args = s.run.slice(1).map(a => expand(a))
    console.log(`> ${s.quiet ? s.label : [s.run[0], ...args].join(' ')}`)
    if (dry) continue
    if (run(s.run[0], args, s.quiet, s.wait)) {
      if (s.then && !run(s.then[0], s.then.slice(1).map(a => expand(a)))) failed.push(`${s.label} (${s.then.join(' ')})`)
      if (s.quiet) console.log(`Added ${s.label}`)
      if (s.run[0] === 'claude' && s.run[1] === 'plugin' && s.run[2] === 'install') await sweepPlugin(s.run[3])
    } else failed.push(s.label)
  }
  if (!dry && claude && !modelsOnly) mirrorAllSkills(homedir(), console.log)
  if (!claude) process.exitCode = 1
  if (failed.length) console.log(`\nDid not finish, ${modelsOnly ? 'press Download again' : 'run Set up again or try by hand'}:\n  ${failed.join('\n  ')}`)
}

function headers(name) {
  const c = readKey()
  const r = c && direct(c, ['ignore', 'pipe', 'ignore'])
  const key = r?.status === 0 ? r.stdout.trim() : ''
  if (!key) process.exit(1)
  process.stdout.write(JSON.stringify({ [name]: key }))
}

function keyed(name, [cmd, ...args]) {
  // npx looks for packages and .npmrc in the working folder and accepts project settings from npm.
  const cwd = homedir()
  const env = { ...process.env, PWD: cwd }
  for (const k of Object.keys(env)) {
    if (/^(INIT_CWD$|npm_config_)/i.test(k)) delete env[k]
    if (/^path$/i.test(k)) env[k] = env[k].split(delimiter).filter(p => !/(^|[\\/])node_modules[\\/]\.bin[\\/]*$/i.test(p)).join(delimiter)
  }
  let key = ''
  if (process.platform === 'darwin') {
    const r = spawnSync('security', ['find-generic-password', '-s', 'switchboard', '-a', name, '-w'], { cwd, env, encoding: 'utf8' })
    if (r.status === 0) key = r.stdout.trim()
  } else {
    try { key = readFileSync(join(cwd, '.claude', 'switchboard', 'keys', name), 'utf8').trim() } catch { /* not saved */ }
  }
  if (!key) { console.error(`${name} is not saved. Paste it in Switchboard: Settings, Accounts, API keys.`); process.exit(1) }
  const c = commandFor(cmd, args)
  env[name] = key
  // Becomes the server, so no 40 MB wrapper stays beside it in every chat. Node before 22.15 has no execve.
  if (process.platform !== 'win32' && process.execve) {
    process.chdir(cwd)
    process.execve('/bin/sh', ['sh', '-c', 'exec "$@"', 'sh', c.cmd, ...c.args], env)
  }
  const r = spawnSync(c.cmd, c.args, { cwd, stdio: 'inherit', shell: c.shell, windowsHide: true, env })
  if (r.error) console.error(r.error.message)
  process.exit(r.status ?? 1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--headers') headers(process.argv[3])
  else if (process.argv[2] === '--keyed') keyed(process.argv[3], process.argv.slice(4))
  else if (process.argv[2] === '--refresh') refreshSkills()
  else main(process.argv[2], process.argv.includes('--dry-run')).catch(err => { console.log(`Set up stopped: ${err.message}`); process.exit(1) })
}
