/** GitHub sign-in and sync of memory, the vault, projects' change notes and prefs through a private repo in the user's account. The planning is in sync-core.ts. */
import * as vscode from 'vscode'
import { execFile } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { promisify } from 'util'
import { createLogger } from '../logger'
import type { WebviewToExtensionMessage } from '../protocol'
import { emptyHub, hub } from './hub-service'
import { runSetup } from './actions'
import { excludeSwitchboard } from './advanced'
import { cloneRepos, cloneWhy, missingHere, missingKeys, readDevices, reposOn, thisDevice } from './devices'
import { setupState, type SetupKit } from './setup'
import { authEnv, buildMapping, noGit, runSync, syncNote } from './sync-core'
import { RESEARCH_ROOT } from './research'
import { ADJUSTMENTS, ELSEWHERE, hasKey, sharedRecord, skillKey } from './adjustments'
import { readJsonOr, tryLock, writeJsonAtomic } from '../fs-utils'
import { broughtIn, changedSwitches, claudeTurn, refusedOf, switchesFile, type Refused } from './sync-switches'
import { hostId } from './todo'
import type { Missing } from './types'
import { refuse, type HubReply } from './hub-panel-shared'

const log = createLogger('Sync')
const REPO = 'switchboard-sync'
const EVERY_MS = 15 * 60_000
const DIR = path.join(os.homedir(), '.claude', 'switchboard', 'sync')
const STATE = path.join(DIR, 'state.json')
const LOCK = path.join(os.homedir(), '.claude', 'switchboard', 'sync.lock')
const BRING_LOCK = path.join(DIR, 'bring.lock')
// Switchboard's switches live in VS Code's own storage, so they travel through this copy.
const SWITCHES = path.join(os.homedir(), '.claude', 'switchboard', 'controls.json')
const CLAUDE_SETTINGS = path.join(os.homedir(), '.claude', 'settings.json')
const CLAUDE_COPY = path.join(os.homedir(), '.claude', 'switchboard', 'claude-settings.json')
const DEVICES = path.join(os.homedir(), '.claude', 'switchboard', 'devices')
const REPOS = path.join(os.homedir(), 'Documents', 'GitHub')
// The platform too: a home folder copied to another computer brings host-id along.
const deviceId = () => `${hostId()}-${process.platform}`
const run = promisify(execFile)

/** skip: missingKeys the user does not want here. setupAt: when Bring over last started Set up, for every window. */
type Saved = { on?: boolean; login?: string; last?: number; skip?: string[]; setupAt?: number; refused?: Refused }
const readSaved = (): Saved => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')) } catch { return {} } }
const patchSaved = (p: Saved) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(STATE, JSON.stringify({ ...readSaved(), ...p }, null, 2)) }

const api = async (token: string, method: string, url: string, body?: unknown) => fetch('https://api.github.com' + url, {
  method, headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'switchboard' },
  body: body ? JSON.stringify(body) : undefined,
})

/** Errors can carry the auth header from the git command line: never log it. */
const scrub = (e: unknown, token: string) => (token ? String((e as Error)?.message ?? e).split(token).join('***') : String((e as Error)?.message ?? e)).replace(/Basic [A-Za-z0-9+/=]+/g, 'Basic ***').split('\n')[0]

async function remoteOf(folder: string): Promise<string | undefined> {
  try { return (await run('git', ['config', '--get', 'remote.origin.url'], { cwd: folder, windowsHide: true })).stdout.trim() } catch { return undefined }
}

async function ensureRepo(token: string, login: string): Promise<void> {
  const got = await api(token, 'GET', `/repos/${login}/${REPO}`)
  if (got.ok) {
    if ((await got.json() as { private?: boolean }).private !== true) throw new Error(`${login}/${REPO} is not private, so nothing is synced to it`)
    return
  }
  if (got.status !== 404) throw new Error(`GitHub answered ${got.status}`)
  const made = await api(token, 'POST', '/user/repos', { name: REPO, private: true, description: 'Switchboard sync' })
  if (!made.ok) throw new Error(`could not create ${REPO} (${made.status})`)
}

/** Skills Set up installs, and Claude Code's own folder; undefined when the list cannot be read, as all of them would be sent. */
function kitSkills(ext: string): string[] | undefined {
  const kit = readJsonOr(path.join(ext, 'kit', 'setup.json')) as SetupKit | undefined
  return kit && ['synced', ...kit.own ?? [], ...(kit.skills ?? []).flatMap(s => s.names), ...(kit.tools ?? []).flatMap(t => t.skill?.name ?? [])].map(n => n.toLowerCase())
}

export type Switches = { read: () => Record<string, unknown>; apply: (changed: Record<string, unknown>) => Promise<void>; refreshProjects: () => Promise<void> }

/** The name in System Settings on a Mac, whose hostname changes with the network; the hostname elsewhere. */
const computerName = async () => (process.platform === 'darwin' ? await run('scutil', ['--get', 'ComputerName'], { timeout: 5000 }).then(r => r.stdout.trim(), () => '') : '') || os.hostname().split('.')[0]

export function syncPanel() {
  let switches: Switches | undefined
  let busy = false
  let problem: string | undefined, bringing: string | undefined
  let ext: vscode.ExtensionContext | undefined, setupTerminal: vscode.Terminal | undefined
  const lacks = (skip = readSaved().skip): Missing | undefined => {
    const id = deviceId()
    return missingHere(readDevices(DEVICES).filter(d => d.id !== id), { ...setupState(os.homedir()), repos: reposOn(REPOS, hub.get().projects.map(p => p.path)), root: REPOS }, skip)
  }
  /** Set up is still at it: nothing says when it ends, so until nothing is missing, its terminal is closed or 10 minutes passed. */
  const settingUp = (m?: Missing) => !!m && m.plugins.length + m.mcps.length > 0 && Date.now() - (readSaved().setupAt ?? 0) < 10 * 60_000
  const show = () => {
    const s = readSaved(), id = deviceId()
    const devices = s.on ? readDevices(DEVICES).map(({ id: i, name, os: o, day, version }) => ({ id: i, name, os: o, day, version, ...(i === id ? { me: true as const } : {}) })) : []
    const missing = devices.length ? lacks() : undefined, all = s.skip?.length && devices.length ? lacks([]) : undefined
    const skipped = all ? missingKeys(all).length - (missing ? missingKeys(missing).length : 0) : 0
    const step = bringing ?? (settingUp(missing) ? 'Installing in the terminal' : undefined)
    hub.set({ sync: { on: s.on === true, login: s.login, last: s.last, busy, note: problem, ...(devices.length ? { devices, missing } : {}), ...(skipped ? { skipped } : {}), ...(step ? { bringing: step } : {}) } })
  }
  const session = (create: boolean) => vscode.authentication.getSession('github', ['repo'], create ? { createIfNone: true } : { silent: true })

  /** One sync, or nothing when another is running here or in another window. auto: skipped while a recent one stands. */
  async function syncNow(auto: boolean, create = false): Promise<string | undefined> {
    const saved = readSaved()
    if (!saved.on || busy) return undefined
    if (auto && saved.last && Date.now() - saved.last < EVERY_MS - 60_000) return undefined
    const release = tryLock(LOCK, 10 * 60_000)
    if (!release) return undefined
    busy = true
    show()
    let token = ''
    try {
      const s = await session(create)
      if (!s) return 'Sign in with GitHub first'
      token = s.accessToken
      const login = s.account.label
      await ensureRepo(token, login)
      const projects = await Promise.all(hub.get().projects.map(async p => ({ path: p.path, remote: await remoteOf(p.path) })))
      const home = os.homedir()
      const mine = thisDevice({ id: deviceId(), name: await computerName(), os: process.platform, day: new Date().toISOString().slice(0, 10), version: String(ext?.extension.packageJSON.version ?? ''), home, root: REPOS, projects })
      const record = path.join(DEVICES, `${mine.id}.json`)
      if (JSON.stringify(readJsonOr(record)) !== JSON.stringify(mine)) { fs.mkdirSync(DEVICES, { recursive: true }); writeJsonAtomic(record, mine) }
      // A computer where nothing was switched yet has nothing to say to the others.
      const set = switches?.read() ?? {}, refused = saved.refused ?? {}, sent = Object.keys(set).length ? switchesFile(set, refused) : undefined
      if (sent && JSON.stringify(readJsonOr(SWITCHES)) !== JSON.stringify(sent)) writeJsonAtomic(SWITCHES, sent)
      const putClaude = claudeTurn(CLAUDE_SETTINGS, CLAUDE_COPY), kit = ext && kitSkills(ext.extensionPath)
      const skills = kit ? { dir: path.join(home, '.claude', 'skills'), kit, keyless: (t: string, f: string) => !skillKey(t, f) } : undefined
      // Notes that come in must not show up as changes in the project.
      for (const p of projects) try { excludeSwitchboard(p.path) } catch (err) { log.warn('Exclude failed:', err) }
      const r = await runSync({
        repoDir: path.join(DIR, 'repo'), remote: `https://github.com/${login}/${REPO}.git`,
        authEnv: authEnv(token),
        map: buildMapping({ projects, claudeProjects: path.join(home, '.claude', 'projects'), vault: path.join(home, 'Documents', 'vault'), sbDir: path.join(home, '.claude', 'switchboard'), jev: path.join(home, '.claude', 'jev-presets'), research: RESEARCH_ROOT, adjustments: { dir: ADJUSTMENTS, elsewhere: ELSEWHERE, send: sharedRecord }, devices: { dir: DEVICES, id: mine.id }, skills, notes: (t, f) => !skillKey(t, f), keyless: t => !hasKey(JSON.parse(t)), defaults: { ...emptyHub().controls.switchboard } }),
        stateFile: path.join(DIR, 'files.json'), backupDir: path.join(home, '.claude', 'switchboard', 'backups', 'sync'), host: os.hostname(),
        apply: {
          'prefs/claude-settings.json': putClaude,
          'prefs/controls.json': async text => {
            if (!switches) return false
            // A refused one is tried each time: this version may be newer by now.
            const before = sent && Object.fromEntries(Object.entries(sent).filter(([k]) => !(k in refused)))
            const changed = broughtIn(changedSwitches(switches.read(), text === undefined ? readJsonOr(SWITCHES) : JSON.parse(text)), before)
            try { if (Object.keys(changed).length) await switches.apply(changed) } catch (err) { log.warn('Switches failed:', err); return false }
            patchSaved({ refused: refusedOf(switches.read(), changed, set) })
            return true
          },
        },
      })
      patchSaved({ login, last: Date.now() })
      problem = syncNote(r)
      const left = [...r.held, ...r.failed, ...r.badNames]
      log.info(`Synced: ${r.pushed} up, ${r.pulled} down, ${r.merged} merged, ${r.removed} removed${left.length ? `, held back: ${left.join(', ')}` : ''}`)
      return undefined
    } catch (err) {
      const msg = noGit(err) ? 'Git is not installed here: get it from git-scm.com, then restart VS Code' : scrub(err, token)
      log.warn('Sync failed:', msg)
      problem = msg
      return `Sync failed (${msg})`
    } finally { busy = false; release(); show() }
  }

  async function signIn(): Promise<string | undefined> {
    try {
      const s = await session(true)
      if (!s) return 'Sign in cancelled'
      patchSaved({ on: true, login: s.account.label })
      show()
    } catch (err) { return `Sign in failed (${scrub(err, '')})` }
    return syncNow(false, true)
  }

  /** Installs what the other computers have through Set up, in its terminal, and clones their repos; answers once started. */
  async function bring(): Promise<string | undefined> {
    if (bringing || settingUp(lacks())) return 'Already bringing things over'
    // Every step says it is alive; a clone gives up after 20 minutes.
    const release = tryLock(BRING_LOCK, 25 * 60_000)
    if (!release) return 'Another window is bringing things over'
    bringing = 'Starting'
    let cloning = false, token = ''
    try {
      const m = lacks()
      if (!m) return 'Nothing is missing here'
      if (m.repos.length) {
        const s = await session(false).then(x => x, () => undefined)
        if (!s) return 'Sign in with GitHub first'
        token = s.accessToken
      }
      if ((m.plugins.length || m.mcps.length) && ext) {
        patchSaved({ setupAt: Date.now() })
        void runSetup(ext.extensionPath, true, m, readSaved().skip).then(t => { setupTerminal = t }).catch(err => { patchSaved({ setupAt: 0 }); show(); refuse(`Set up failed (${(err as Error).message})`) })
      }
      if (!m.repos.length) return undefined
      cloning = true
      const step = (t: string) => { bringing = t; try { fs.utimesSync(BRING_LOCK, new Date(), new Date()) } catch { /* taken over */ } show() }
      const tmp = path.join(DIR, 'clones')
      void (async () => {
        // Left by a window that closed midway; the lock says none is at it now.
        fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 })
        const failed = await cloneRepos(m.repos, { root: REPOS, tmp, env: authEnv(token), step })
        await switches?.refreshProjects().catch(err => log.warn('Projects failed:', err))
        // The new repos' memory has a place now.
        const said = await syncNow(false)
        if (failed.length) problem = `Could not clone ${failed.map(f => `${f.folder} (${scrub(cloneWhy(f.err), token)})`).join(', ')}`
        else if (said) problem = said
      })().catch(err => { problem = scrub(err, token) }).finally(() => { bringing = undefined; release(); show() })
      return undefined
    } finally { if (!cloning) { bringing = undefined; release() } show() }
  }

  function handle(m: WebviewToExtensionMessage): HubReply | undefined {
    switch (m.type) {
      case 'hub-sync-sign-in': return signIn().then(p => (p ? refuse(p) : true))
      case 'hub-sync-now': return syncNow(false).then(p => (p ? refuse(p) : true))
      case 'hub-sync-off': patchSaved({ on: false }); show(); return true
      case 'hub-sync-bring': return bring().then(p => (p ? refuse(p) : true))
      case 'hub-sync-skip': {
        const left = m.undo ? undefined : lacks()
        if (m.undo || left) patchSaved({ skip: left ? [...new Set([...readSaved().skip ?? [], ...missingKeys(left)])] : [] })
        show()
        return true
      }
    }
    return undefined
  }

  function start(context: vscode.ExtensionContext, own?: Switches): void {
    switches = own
    ext = context
    show()
    context.subscriptions.push(vscode.commands.registerCommand('agentVisualizer.syncNow', async () => {
      if (!readSaved().on) { const p = await signIn(); if (p) refuse(p); return }
      const p = await syncNow(false); if (p) refuse(p)
    }))
    const first = setTimeout(() => void syncNow(true), 45_000)
    const timer = setInterval(() => void syncNow(true), EVERY_MS)
    // Set up runs in a terminal, so what it added shows a little later.
    const look = setInterval(() => { if (hub.get().sync?.missing && !busy) show() }, 30_000)
    context.subscriptions.push(vscode.window.onDidCloseTerminal(t => { if (t === setupTerminal) { patchSaved({ setupAt: 0 }); show() } }), { dispose: () => { clearTimeout(first); clearInterval(timer); clearInterval(look) } })
  }

  return { handle, start }
}

export const { handle: syncHandle, start: startSync } = syncPanel()
