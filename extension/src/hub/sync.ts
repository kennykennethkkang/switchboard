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
import { runSetup, startSetup } from './actions'
import { fitHere } from './ais'
import { modelRoom } from '../../kit/model-room.mjs'
import { excludeSwitchboard } from './advanced'
import { gitProblem } from './git-dir'
import { appsOn, cloneRepos, cloneWhy, missingHere, missingKeys, parseDevice, readDevices, reposOn, thisDevice } from './devices'
import { WRONG, dropKeys, fileProblem, fresh, gather, headOf, lock, newCode, pushKeys, put, readCode, unlock, waitingKeys, type RepoApi } from './key-move'
import { keyStatus, keyStore } from './keys'
import { deviceModels, localSetup, wanted, type DeviceModels } from './local-models'
import { appInstall, modelSteps, setupPlan, setupRuns, setupState, type SetupKit } from './setup'
import { authEnv, buildMapping, noGit, runSync, syncNote } from './sync-core'
import { RESEARCH_ROOT } from './research'
import { noteSent, sendOut } from './sent'
import { ADJUSTMENTS, ELSEWHERE, hasKey, sharedRecord, skillKey } from './adjustments'
import { isRecord, readJsonOr, tryLock, withLock, writeJsonAtomic } from '../fs-utils'
import { broughtIn, changedSwitches, claudeTurn, refusedOf, switchesFile, type Refused } from './sync-switches'
import { hostId } from './todo'
import type { HubState, Missing } from './types'
import { refuse, type HubReply } from './hub-panel-shared'

const log = createLogger('Sync')
const REPO = 'switchboard-sync'
const EVERY_MS = 15 * 60_000
const DIR = path.join(os.homedir(), '.claude', 'switchboard', 'sync')
const STATE = path.join(DIR, 'state.json')
const MODEL_PLAN = setupPlan('models')
const LOCK = path.join(os.homedir(), '.claude', 'switchboard', 'sync.lock')
const BRING_LOCK = path.join(DIR, 'bring.lock')
const KEYS_LOCK = path.join(DIR, 'keys.lock')
// Switchboard's switches live in VS Code's own storage, so they travel through this copy.
const SWITCHES = path.join(os.homedir(), '.claude', 'switchboard', 'controls.json')
const CLAUDE_SETTINGS = path.join(os.homedir(), '.claude', 'settings.json')
const CLAUDE_COPY = path.join(os.homedir(), '.claude', 'switchboard', 'claude-settings.json')
const DEVICES = path.join(os.homedir(), '.claude', 'switchboard', 'devices')
const REPOS = path.join(os.homedir(), 'Documents', 'GitHub')
// The platform too: a home folder copied to another computer brings host-id along.
const deviceId = () => `${hostId()}-${process.platform}`
const run = promisify(execFile)

/** skip: missingKeys the user does not want here. setupAt: when Bring over last started Set up, for every window. models: every local model here, for while Ollama is closed. keys: the head of the locked keys on the repo. sent: the commit this computer put them in. */
type Saved = { on?: boolean; login?: string; last?: number; skip?: string[]; setupAt?: number; models?: string[]; refused?: Refused; keys?: NonNullable<HubState['sync']>['keys']; sent?: string }
const readSaved = (): Saved => { const x = readJsonOr(STATE); return isRecord(x) ? x : {} }
const patchSaved = (p: Saved) => withLock(`${STATE}.lock`, () => writeJsonAtomic(STATE, { ...readSaved(), ...p }))

const api = async (token: string, method: string, url: string, body?: unknown) => fetch('https://api.github.com' + url, {
  method, headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'switchboard' },
  body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30_000),
})

/** Errors can carry the auth header from the git command line: never log it. */
const scrub = (e: unknown, token: string) => (token ? String((e as Error)?.message ?? e).split(token).join('***') : String((e as Error)?.message ?? e)).replace(/Basic [A-Za-z0-9+/=]+/g, 'Basic ***').split('\n')[0]

async function remoteOf(folder: string): Promise<string | undefined> {
  if (gitProblem(folder)) return undefined
  try { return (await run('git', ['config', '--get', 'remote.origin.url'], { cwd: folder, windowsHide: true })).stdout.trim() } catch { return undefined }
}

const repoApi = (token: string, login: string): RepoApi => (method, url, body) => api(token, method, `/repos/${login}/${REPO}${url}`, body)
const list = (names: string[]) => new Intl.ListFormat('en').format(names)

async function ensureRepo(token: string, login: string): Promise<void> {
  const got = await api(token, 'GET', `/repos/${login}/${REPO}`)
  if (got.ok) {
    const repo = await got.json() as { private?: boolean; owner?: { login?: string; id?: number } }
    if (repo.private !== true) throw new Error(`${login}/${REPO} is not private, so nothing is synced to it`)
    // GitHub answers for a repo that moved, too. Another name is fine when it is the user's new one.
    if (repo.owner?.login?.toLowerCase() === login.toLowerCase()) return
    const me = await api(token, 'GET', '/user')
    if (!me.ok || !repo.owner?.id || (await me.json() as { id?: number }).id !== repo.owner.id) throw new Error(`${REPO} belongs to ${repo.owner?.login ?? 'someone else'} now, so nothing is synced to it`)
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
  let busy = false, moving = false
  let problem: string | undefined, bringing: string | undefined
  let ext: vscode.ExtensionContext | undefined, setupTerminal: vscode.Terminal | undefined
  let models: DeviceModels | undefined
  const ownRecord = () => path.join(DEVICES, `${deviceId()}.json`)
  const lastModels = () => { const pull = parseDevice(readJsonOr(ownRecord()))?.models ?? {}; return { names: readSaved().models ?? Object.keys(pull), pull } }
  /** Here or in another window. */
  const downloading = () => { try { return setupRuns(fs.statSync(MODEL_PLAN + '.pid').mtimeMs, MODEL_PLAN) } catch { return false } }
  const refreshModels = async () => {
    const ollama = appsOn().includes('ollama')
    models = await deviceModels(ollama ? models ?? lastModels() : undefined)
    if (models.names.join() !== readSaved().models?.join()) patchSaved({ models: models.names })
    if (!ollama && !appInstall('ollama', process.platform)) {
      if (hub.get().localSetup) hub.set({ localSetup: undefined })
      return
    }
    const setup = { ...localSetup(ollama, models, wanted(os.totalmem() / 2 ** 30, await fitHere())), ...(downloading() ? { busy: true as const } : {}) }
    if (JSON.stringify(setup) !== JSON.stringify(hub.get().localSetup)) hub.set({ localSetup: setup })
    return setup
  }
  const getModels = async () => {
    const setup = await refreshModels()
    if (!setup?.missing.length || !ext) return refuse('No local models to download')
    const problem = modelRoom(setup.missing.reduce((sum, m) => sum + m.bytes, 0))
    if (problem && !downloading()) return refuse(problem)
    fs.mkdirSync(path.dirname(MODEL_PLAN), { recursive: true, mode: 0o700 })
    const release = tryLock(MODEL_PLAN + '.lock')
    const mine = release && !downloading()
    // Empty until the runner puts its pid there, so no other window starts too.
    if (mine) fs.writeFileSync(MODEL_PLAN + '.pid', '')
    release?.()
    if (!mine) return refuse('The models are downloading in the editor window\'s terminal')
    startSetup(ext.extensionPath, MODEL_PLAN, modelSteps(setup.ollama, setup.missing), 'Switchboard local models')
    hub.set({ localSetup: { ...setup, busy: true } })
    return true
  }
  const lacks = (skip = readSaved().skip): Missing | undefined => {
    const id = deviceId(), devices = readDevices(DEVICES)
    return missingHere(devices.filter(d => d.id !== id), { ...setupState(os.homedir()), repos: reposOn(REPOS, hub.get().projects.map(p => p.path)), root: REPOS, models: (models ?? lastModels()).names }, skip)
  }
  const needsSetup = (m: Missing) => m.plugins.length || m.mcps.length || m.apps?.length || m.models?.length
  const settingUp = (m?: Missing) => !!m && !!needsSetup(m) && setupRuns(readSaved().setupAt ?? 0)
  const show = () => {
    const s = readSaved(), id = deviceId()
    const devices = s.on ? readDevices(DEVICES).map(({ id: i, name, os: o, day, version }) => ({ id: i, name, os: o, day, version, ...(i === id ? { me: true as const } : {}) })) : []
    const missing = devices.length ? lacks() : undefined, all = s.skip?.length && devices.length ? lacks([]) : undefined
    const skipped = all ? missingKeys(all).length - (missing ? missingKeys(missing).length : 0) : 0
    const step = bringing ?? (settingUp(missing) ? 'Installing in the terminal' : undefined)
    hub.set({ sync: { on: s.on === true, login: s.login, last: s.last, busy, note: problem, ...(devices.length ? { devices, missing } : {}), ...(skipped ? { skipped } : {}), ...(step ? { bringing: step } : {}), ...(s.on && s.keys && fresh(s.keys.at) ? { keys: s.keys } : {}) } })
  }
  const session = (create: boolean) => vscode.authentication.getSession('github', ['repo'], create ? { createIfNone: true } : { silent: true })

  /** One sync, or nothing when another is running here or in another window. auto: skipped while a recent one stands. */
  async function syncNow(auto: boolean, create = false): Promise<string | undefined> {
    const saved = readSaved()
    if (!saved.on || busy) return undefined
    const recent = auto && saved.last && Date.now() - saved.last < EVERY_MS - 60_000
    const release = recent ? undefined : tryLock(LOCK, 10 * 60_000)
    // Another window has the turn: show what it saved.
    if (!release) { show(); return undefined }
    busy = true
    show()
    let token = ''
    try {
      const s = await session(create)
      if (!s) return 'Sign in with GitHub first'
      token = s.accessToken
      const login = s.account.label
      await ensureRepo(token, login)
      await lookForKeys(repoApi(token, login)).catch(err => log.warn('Waiting keys not read:', scrub(err, token)))
      const projects = await Promise.all(hub.get().projects.map(async p => ({ path: p.path, remote: await remoteOf(p.path) })))
      const home = os.homedir()
      await refreshModels()
      const mine = { ...thisDevice({ id: deviceId(), name: await computerName(), os: process.platform, day: new Date().toISOString().slice(0, 10), version: String(ext?.extension.packageJSON.version ?? ''), home, root: REPOS, projects }), models: models?.pull ?? {} }
      const record = ownRecord()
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
        sending: files => noteSent({ kind: 'sync', to: 'notes', text: files }),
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
      if (hub.get().sync?.missing?.models?.length) await refreshModels()
      const m = lacks()
      if (!m) return 'Nothing is missing here'
      if (m.repos.length) {
        const s = await session(false).then(x => x, () => undefined)
        if (!s) return 'Sign in with GitHub first'
        token = s.accessToken
      }
      let setupError: string | undefined
      if (needsSetup(m) && ext) {
        patchSaved({ setupAt: Date.now() })
        try { setupTerminal = await runSetup(ext.extensionPath, true, m, readSaved().skip) }
        catch (err) { patchSaved({ setupAt: 0 }); setupError = `Set up failed (${(err as Error).message})` }
      }
      if (!m.repos.length) return setupError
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
      return setupError
    } finally { if (!cloning) { bringing = undefined; release() } show() }
  }

  /** What waits on the repo, for the Sync row; after a day it goes. */
  async function lookForKeys(repo: RepoApi): Promise<void> {
    const was = readSaved().keys, got = await waitingKeys(repo)
    let head = got?.file === undefined ? undefined : headOf(got.file)
    if (got && head && !fresh(head.at)) { await dropKeys(repo, got.sha); head = undefined }
    // Another window sent or took them meanwhile.
    if (moving || readSaved().keys?.at !== was?.at) return
    patchSaved({ keys: head && { ...head, ...(was?.mine && was.at === head.at ? { mine: true as const } : {}) } })
  }

  /** The code is shown here and kept nowhere. */
  async function sendKeys(repo: RepoApi, ready: () => Promise<void>): Promise<string | undefined> {
    const keys = gather(keyStore()), names = Object.keys(keys)
    if (!names.length) return 'No API key is saved here'
    const go = await vscode.window.showWarningMessage(`Move ${names.length} API key${names.length === 1 ? '' : 's'}?`,
      { modal: true, detail: `${list(names)}. They are locked with a code before they leave this computer, then wait up to 24 hours in your private ${REPO} repo on GitHub.` }, 'Lock and send')
    if (!go) return undefined
    if (!readSaved().on) return 'Sync was turned off, so nothing was sent'
    await ready()
    const code = newCode(), head = { from: (await computerName()).slice(0, 80), at: Date.now(), keys: names.length }
    patchSaved({ sent: await sendOut({ kind: 'sync', to: 'notes', text: `${list(names)}, locked with a code` }, async () => pushKeys(repo, await lock(keys, code, head))), keys: { ...head, mine: true } })
    show()
    const copy = await vscode.window.showInformationMessage(code, { modal: true, detail: 'Type this on the other computer within 24 hours. It is shown once.' }, 'Copy')
    if (copy) await vscode.env.clipboard.writeText(code)
    return undefined
  }

  async function takeKeys(repo: RepoApi): Promise<string | undefined> {
    const got = await waitingKeys(repo)
    if (!got) { patchSaved({ keys: undefined }); return 'No keys are waiting' }
    const bad = fileProblem(got.file)
    if (bad || got.file === undefined) return bad
    for (let left = 5; left > 0; left--) {
      const typed = await vscode.window.showInputBox({
        title: 'Enter the code', ignoreFocusOut: true, password: false,
        prompt: left === 5 ? 'The 25 letters and digits your other computer showed' : `${WRONG}. ${left === 1 ? '1 try' : `${left} tries`} left.`,
      })
      if (typed === undefined) return undefined
      const code = readCode(typed), r = code ? await unlock(got.file, code) : { problem: WRONG }
      if ('problem' in r) { if (r.problem === WRONG) continue; return r.problem }
      const { saved, kept, failed, unknown } = put(r.keys, keyStore())
      hub.set({ signIns: { ...hub.get().signIns, keys: keyStatus() } })
      if (failed.length) return `Could not save ${list(failed)}, so the keys still wait`
      if (!saved.length && !kept.length) return 'This version of Switchboard knows none of those keys'
      const said = [saved.length && `Saved ${list(saved)}.`, kept.length && `Kept the ${list(kept)} this computer already had.`].filter(Boolean).join(' ')
      if (unknown) return `${said} ${unknown} more need${unknown === 1 ? 's' : ''} a newer Switchboard here, so the locked file still waits`
      void vscode.window.showInformationMessage(said)
      await dropKeys(repo, got.sha)
      patchSaved({ keys: undefined })
      return undefined
    }
    return WRONG
  }

  /** One at a time: a second code would undo the first while it is on screen. */
  async function moveKeys(type: 'hub-keys-send' | 'hub-keys-take' | 'hub-keys-cancel'): Promise<string | undefined> {
    const release = moving ? undefined : tryLock(KEYS_LOCK, 3 * 60_000)
    if (!release) return 'Finish the key dialog in the editor window first'
    moving = true
    // A dialog can stay open for long; a window that closed under it stops this.
    const held = setInterval(() => { try { fs.utimesSync(KEYS_LOCK, new Date(), new Date()) } catch { /* taken over */ } }, 60_000).unref()
    let token = ''
    try {
      const s = readSaved().on || type === 'hub-keys-cancel' ? await session(false) : undefined
      if (!s) return 'Sign in with GitHub first'
      token = s.accessToken
      const login = s.account.label, repo = repoApi(token, login), ready = () => ensureRepo(token, login)
      if (type === 'hub-keys-send') return await sendKeys(repo, ready)
      await ready()
      if (type === 'hub-keys-take') return await takeKeys(repo)
      await dropKeys(repo, readSaved().sent)
      patchSaved({ keys: undefined })
      return undefined
    } catch (err) {
      const msg = scrub(err, token)
      log.warn('Moving keys stopped:', msg)
      return `Moving keys stopped (${msg})`
    } finally { clearInterval(held); moving = false; release(); show() }
  }

  function handle(m: WebviewToExtensionMessage): HubReply | undefined {
    switch (m.type) {
      case 'hub-keys-send':
      case 'hub-keys-take':
      case 'hub-keys-cancel': return moveKeys(m.type).then(p => (p ? refuse(p) : true))
      case 'hub-sync-sign-in': return signIn().then(p => (p ? refuse(p) : true))
      case 'hub-sync-now': return syncNow(false).then(p => (p ? refuse(p) : true))
      case 'hub-sync-off': {
        const mine = readSaved().keys?.mine
        patchSaved({ on: false })
        show()
        if (!mine) return true
        // With sync off no one here would delete them after a day.
        return moveKeys('hub-keys-cancel').then(p => (p ? refuse(`Sync is off, but the locked keys still wait on GitHub. Turn sync on again to take them back: ${p}`) : true))
      }
      case 'hub-models-get': return getModels()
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
    const checkModels = () => refreshModels().catch(err => log.warn('Local models:', err))
    void checkModels()
    context.subscriptions.push(vscode.commands.registerCommand('agentVisualizer.syncNow', async () => {
      if (!readSaved().on) { const p = await signIn(); if (p) refuse(p); return }
      const p = await syncNow(false); if (p) refuse(p)
    }))
    const first = setTimeout(() => void syncNow(true), 45_000)
    const timer = setInterval(() => void (readSaved().on ? syncNow(true) : checkModels()), EVERY_MS)
    // Set up runs in a terminal, so what it added shows a little later.
    const look = setInterval(async () => {
      const missing = hub.get().sync?.missing
      if (busy) return
      if (missing?.models?.length || hub.get().localSetup?.busy) await checkModels()
      if (missing) show()
    }, 30_000)
    context.subscriptions.push(vscode.window.onDidCloseTerminal(t => { if (t === setupTerminal) { patchSaved({ setupAt: 0 }); show() } }), { dispose: () => { clearTimeout(first); clearInterval(timer); clearInterval(look) } })
  }

  return { handle, start }
}

export const { handle: syncHandle, start: startSync } = syncPanel()
