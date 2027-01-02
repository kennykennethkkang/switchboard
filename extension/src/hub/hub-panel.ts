/**
 * Connects the hub to every open view (editor panel and sidebar): `hub-state` pushes (at most one per 250 ms),
 * the panel's hub messages, and the Claude Code settings Controls may change. Gatherers (history,
 * plan, servers, ...) register with addRefresher and run on refreshHub().
 */
import * as vscode from 'vscode'
import * as os from 'os'
import { loadKept, saveKept, setOneWindow, tabTargets, TAB_COMMANDS, type TabKept } from './window-tabs'
import * as path from 'path'
import { cwdFromTranscript, emptyHub, hub } from './hub-service'
import { editor, shortEditor } from '../editor'
import { usageHistory } from './history'
import { readSpend, setSpend } from './spend'
import { applyPatch, codeModeOn, controlPatch, readControls } from './controls'
import type { ChatRow, DeviceAsk, GitOp, JarvisReply, RepoView, SwitchboardControls, SwitchboardKey, TodoItem, WindowColor } from './types'
import { SHADES, titleBar, titleBarColors, windowColors } from './colors'
import { FLAGGED, PROFILES, cleanName, onlyKept, readProfiles, savedProfile, savedProfiles, syncIndefinite } from './tools'
import { globalOff, readPrecedence, readSmart, setPrecedence, watchTools } from './smart-tools'
import { SECRET_FILE, connections, ensureWeb, keepWebRetrying, installed, libraryInventory, listServers, newestPlan, phoneUrls, projectFolders, readListeners, run, syncLibrary, webUrl } from './local'
import { kitDir } from '../constants'
import { newPanelState } from './hub-panel-state'
import { failed, refuse, reply, started, type HubReply } from './hub-panel-shared'
import { sweepPanel } from './hub-panel-sweep'
import { signInsPanel } from './hub-panel-signins'
import { syncHandle, type Switches } from './sync'
import { SWITCHBOARD_KEYS } from './routes'
import { claudeUsage, codexPanel, liveWorktree, repoInUse } from './hub-panel-codex'
import { devPanel } from './hub-panel-dev'
import { awsLogin, fixUpMerges, answerInTerminal, answerInCodex, openLogin, stopDev, closeCodexChat, codexClosed, followCodex, openCodexFolders, codexStarting, codexTied, sendToCodex, sendToContainer, escTerm, escTurn, continueInFreshChat, exportKit, runSetup, focusChat, newChat, openDiff, openFile, openNote, pickTools, rcServer, rcServers, resumeChat, saveChatTools, indefiniteDone, REFINE_TEXT, FINISH_TEXT, setBudget, setLoop, chatWorking } from './actions'
import { dropEffortGuard, keepEffortDefault } from './picks'
import { buildSmart, readSettings as readSmartSettings, writeSettings as writeSmartSettings } from './smart-select'
import { applySmartSet } from './smart-tune'
import { approveRefusal, approvedFields, closeApprovedRetry, idleApproved, idleResearch, staysOpenOnApprove, typedSince } from './approve'
import { openChat, tags, terminalAction, watchTerminals } from './terminals'
import { signInTerminal } from './codex-login'
import { validAiSetting } from './nemotron-provider'
import { AIS, chatTerminal, closeChatTerminal } from './ais'
import { readCodexAccount } from './codex-account'
import { touch } from './idle'
import { archiveRow, goneRow, readArchive, readChains, recordArchive, removeArchive, searchNotes } from './chains'
import { clearNews, markNews, putOff, readLater, readNews } from './news'
import { clickedChat } from './notifier'
import { PHONE_WHEN, quietSpan, stampWatching } from './tell'
import { liveRuns, readLoopEnds, reviewItem, runsAtWork, updateLoopEnd } from './loop-ends'
import { noteLoopEnd } from './actions'
import { newestNotes, readStarred, saveStar, starredRows } from './starred'
import { loopOf, type LoopPick } from './loop'
import { wrapRound } from './indefinite'
import { TypedLoops } from './typed-loop'
import { alive } from './run-files'
import { rcTargets, readChats, transcriptOf } from './sessions'
import { ask, crossNote, mergeProjects, projectName, repoPlan, repoTop, type RepoAsk } from './projects'
import { RESEARCH_ROOT, dismissOffer, isResearch } from './research'
import { listDrafts, pruneDrafts } from './research-drafts'
import { LIBRARY, addResearchAsk, archiveResearch, cancelResearchAsk, deleteResearch, listResearch, locateResearch, markSeen } from './research-library'
import { addFolder, beginOrganizeResearch, deleteFolder, FAILED_ORGANIZE, finishOrganizeResearch, moveResearch, organizePrompt, organizeResearch, parseOrganizeReply, researchState, renameFolder, setAutoResearch, toOrganize, undoOrganize } from './research-folders'
import { ADJUSTMENTS, applyStarts, readAdjust, runUndo, skipAction } from './adjustments'
import { AWS_SESSION_MS, awsProfiles, browserEnv, cacheTimes, chromeChoice, OPEN_CHROME, openChromeScript, browserFor, dueHeadsUps, parseAwsConfig, readAwsConfig, readChrome, readPrefs, readSessions, trackSessions, validProfileName, writeOpenChrome, writeSessions } from './aws'
import { execFile } from 'child_process'
import * as fs from 'fs'
import { hasSwitchboardHook, readSettingsFile, removeSwitchboardHooks, writeJsonAtomic } from '../hook-entries'
import { configureClaudeHooks, configureCodexHooks } from '../hooks-config'
import { askKeys } from './progress'
import { stillShown } from './recover-ask'
import { liveScreen } from './screen'
import { answerQuestion, choiceProblem, installAsk } from './questions'
import { installCodexScreen } from './codex-jobs'
import { claudeCall } from './setup'
import { tryHarden } from './harden'
import { quickAsk, waitsOn } from './brain'
import { MOVED, promptText, routeProject } from './route-project'
import { splitAsks } from './split'
import { escalationsByProject, excludeSwitchboard, keepSwitchboardDir, readStages, resetEscalations, setStageStatus, writeCompany } from './advanced'
import { firstRunOf } from './first-run'
import type { ExtensionToWebviewMessage, WebviewToExtensionMessage } from '../protocol'
import { createLogger } from '../logger'
import { keptSecret, newSecret, PANEL_SECRET } from './lan'
import { forgetAccessNote, syncAccessNote } from './access-note'
import { Posters, tickWork } from './posters'
import { fieldsJson } from './state-json'
import { deleteProfile, localOnly, readLab, recordPick, saveLocalOnly, saveProfile, screenProjects } from './test-lab'
import { checkDeploys, deployCommand, readDeploys } from './deploy'
import { readRuns, runMissing, sendRun, stopRun } from './test-run'
import { holdForLoad } from './load'
import { kitHash, rulesState, syncRules, type SyncResult } from './rules'
import { applyAgentBrowsers, NOTICE_KINDS, NOTICE_SPOTS, noticeSpot } from './background'
import { CLI_APPS, mergeTenants, readTenants } from './cli-logins'
import { LOGINS, pruneLinks, readLinks, readLogins, writeLogins } from './logins'
import { CODEX_EFFORTS, CODEX_MODELS, setRoleCodex, setRoleModel } from './roles'
import { installGuard } from './git-guard'
import { keyEnv, keyStatus, keyStore, reconcileKeys } from './keys'
import { autoMergeOn, chatProject, ghPath, git, gitOp, gitState, inWorktree, mainOf, mergeBusy, mergeOnEnd, FILTERS, OWN_GIT, readChanges, readRepo, realOf, repoKeys, repoReadKey, repoRoot, setAutoMerge, worktreeFolder, worktreeSince } from './git'
import { readShip, shipFolder } from './ship'
import { idleChats, idleOffer } from './idle-chats'
import { startedServer } from './reap'
import { jevProject } from './jev-project'
import { mirofishPage, savedReports } from './mirofish'
import { toEnglish } from './translate'
import { decideLearn } from './learn'
import { showSummary } from './summary'
import { draftCommit } from './commit-draft'
import { jarvis } from './jarvis'
import { installVoice, macVoice, voiceBox } from './voice'
import { installKeeper, keepApp } from './keeper'
import { acceptSuggestion, cameFrom, canAnswer, chatApproved, changeTodo, checkIdeas, checkTodo, cleanTodo, isLocalChat, queueGo, START_GRACE_MS, dismissSuggestion, editTodo, finishItem, handAdd, handMove, handStart, loadLocalTodos, loadTodos, extraTodoFolders, replaceRemoteTodo, restoreTicked, runMessage, runOrder, projectOf, setAnswer, setOnlyMe, setPilot, setRunning, setTodoSync, setWhen, unapproved, sortTodo, organizeTodo, putBack, undoOrganize as undoTodoOrganize, todoFolders, todoOpts } from './todo'
import { dailyTrend, fillDraft, notifyIndefiniteDone, notifyAwsExpiry, notifyPaused, notifyStuck } from './notify'
import { startAsked } from './smart-start'
import { listSnapshots, restoreSnapshot } from './snapshots'
import { checkHealth, fixHealth, healthDeps } from './health'
import { readSeen, updatePrompt, watchModels } from './model-watch'
import { isRecord, tryLock } from '../fs-utils'
import { listPipelines, savePipeline, seedPipeline } from './pipelines'
import { dropSubscriptions, sendPush } from './web-push'
import { STUCK, byOwner, fixText, loops, sampleDue, withoutRun, type OwnedStuck } from './stuck'
import { psCost, sampleStuck, stopStuck } from './stuck-sampler'
import { watchLoad } from './mac-load-sampler'
import { readUploads, uploadEvents } from './uploads'
import { containerAccount } from './container-login'
import { applyIdea } from './ideas'
import { readIdeas, shownIdeas, writeIdeas } from './ideas-file'
import { tidyMessage } from './tidy'
import { allowed, answerSent, bindSent } from './sent'
import { SENT_OFF, withSwitch } from './sent-kinds'
import { learnWord } from './vocab'
import { oldVersions } from './old-versions'
import { devRows, holdForRuns, knownDev, needsWindow, NEW_CHAT_MS, postLocal, postWindow, readDev, readFocused, readOwnedStuck, readWindows, sendHome, serve, setAwake, writeFocused } from './dev'

const log = createLogger('Hub')
// Off stops updates; the note stays.
const keepAccessNote = () => { if (hub.get().controls.switchboard.accessNote) void syncAccessNote(hub.get().phoneUrls ?? null).catch(err => log.warn('Access note failed:', err)) }
const SETTINGS_PATH = path.join(os.homedir(), '.claude', 'settings.json')
const PUSH_MS = 250
// After the first full read a rescan only reads appended lines, so this stays cheap.
const HISTORY_EVERY_MS = 5 * 60 * 1000
const LIVE_EVERY_MS = 15 * 1000
const WATCHED_MS = 30 * 1000
const AWS_EVERY_MS = 10 * 60 * 1000
// Probing for the standalone app's page: at most once a minute, and on a manual refresh.
const WEB_EVERY_MS = 60 * 1000
const REPOS_EVERY_MS = 60 * 1000
// An idle chat's uncommitted changes are read again at most once a minute; a busy chat's on every tick.
const CHANGES_IDLE_MS = 60 * 1000
const REPO_ROOTS = [path.join(os.homedir(), 'Documents', 'GitHub')]
// startHub fills it; New chat awaits it after making a repo.
let refreshProjects = async () => {}
// This checkout, under its old name until the folder is moved.
const APP_REPO = ['switchboard', 'agent-flow'].map(n => path.join(REPO_ROOTS[0], n)).find(p => fs.existsSync(p)) ?? path.join(REPO_ROOTS[0], 'switchboard')
// The kit's one-row status line; the Controls switch writes this command.
const STATUS_LINE = path.join(kitDir(), 'statusline.mjs')
const statusLineCommand = () => (fs.existsSync(STATUS_LINE) ? `node "${STATUS_LINE.replace(/\\/g, '/')}"` : undefined)

// Mutable state of this window's hub; startHub makes a fresh one.
let S = newPanelState()
const posters = new Posters<ExtensionToWebviewMessage>()
// Set in startHub; the bundled browser app lives under it.
let extensionPath = ''
let voice: ReturnType<typeof voiceBox> | undefined

/** A box question, typed or spoken; undefined when a newer one replaced it. */
function askJarvis(q: string): Promise<JarvisReply | undefined> {
  const at = Date.now()
  hub.set({ jarvis: { q, at, busy: true } })
  // A newer question wins; a slow brain answer for an older one is dropped.
  return jarvis(hub.get(), q, hub.stopped()).then(r => {
    if (hub.get().jarvis?.at !== at) return undefined
    hub.set({ jarvis: { ...r, at } })
    return r
  })
}
let extensionVersion = '', installedBuild = true
// Kept across windows and restarts: the fresh-chat branch choice and Switchboard's own switches.
let store: vscode.Memento | undefined
const KEEP_KEY = 'switchboard.keep'
const CONTROLS_KEY = 'switchboard.controls'
// The user's own window.nativeTabs from before One window went on.
const TABS_KEY = 'switchboard.oneWindow'
// Codex chats Switchboard already handed off, so a full chat starts one fresh chat, not one per refresh.
const HANDED_KEY = 'switchboard.codexHandedOff'
// The kit hash last synced and what that sync found, so activation writes once per kit change.
const RULES_KEY = 'switchboard.rulesSync'
// Handed-off Codex chats still open: each is closed once it is idle. Not kept across reloads: such a chat stays open (but in History) after one.
// When each full Codex chat was first seen mid-turn; its handoff waits on the turn for at most 30 minutes.
let envs: vscode.GlobalEnvironmentVariableCollection | undefined
let statusBar: vscode.StatusBarItem | undefined
// This window's colored folder name, left of the Switchboard button; the title bar keys Switchboard wrote, per workspace.
let windowItem: vscode.StatusBarItem | undefined
let windowStore: vscode.Memento | undefined
const TITLE_KEY = 'switchboard.titleBar'
const workspace = () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
// openExternal lands in Chrome's last used profile, not the folder's pick.
const openPage = (url: string) => openLogin(url, undefined, browserFor(readPrefs().browsers, workspace() ?? ''))
const { keys, handle: signInsHandle, agentTick } = signInsPanel({ refreshAws: f => refreshAws(f), refreshCli: f => refreshCli(f), projectBrowser: () => projectBrowser(), readSignIns: () => readSignIns(), workspace })
const { served, devFolders, refreshDev, runDev, handle: devHandle } = devPanel(() => refreshHub())
const { sweepState, sweepCall, handle: sweepHandle } = sweepPanel(() => refreshHub(), workspace)
const refreshers: Array<(again?: boolean) => Promise<void>> = []
let onShown = () => {}

/** fn, one run at a time: a call mid-run shares that run, and with again one more run follows it, so a change made mid-run is read. */
function single(fn: () => void | Promise<void>): (again?: boolean) => Promise<void> {
  let run: Promise<void> | undefined, rerun = false
  const go = (again = false): Promise<void> => {
    if (run) { rerun ||= again; return run }
    run = Promise.resolve().then(fn).finally(() => {
      run = undefined
      if (rerun) { rerun = false; go().catch(err => log.warn('A hub refresh failed:', err)) }
    })
    return run
  }
  return go
}

/** Returns fn as refreshHub runs it, so other callers share its one run. */
export function addRefresher(fn: () => void | Promise<void>): (again?: boolean) => Promise<void> {
  const once = single(fn)
  refreshers.push(once)
  return once
}

export function refreshHub(): void {
  for (const fn of refreshers) fn(true).catch(err => log.warn('A hub refresh failed:', err))
}

const postState = () => {
  const h = hub.get(), fields = h as unknown as Record<string, unknown>
  posters.sendState(fieldsJson(h), () => ({ type: 'hub-state', hub: h }), (set, del) => ({ type: 'hub-state', delta: { set: Object.fromEntries(set.map(k => [k, fields[k]])), del } }))
}

/** Adds an open view's sender (editor panel or sidebar), sends it the current state at once and refreshes. Returns the remover. visible: whether it is on screen. */
export function addHubPoster(send: (m: ExtensionToWebviewMessage) => void, visible?: () => boolean): () => void {
  const remove = posters.add(send, visible)
  send({ type: 'hub-state', hub: hub.get() })
  refreshHub()
  return remove
}

/** A reloaded webview lost its state; posters skip unchanged state, so send it directly. */
export function resendHubState(send: (m: ExtensionToWebviewMessage) => void): void {
  posters.forget()
  send({ type: 'hub-state', hub: hub.get() })
}

/** A hidden view was shown again: it gets the current state now, and fresh reads unless the last ones are under 15 s old. */
export function hubViewShown(): void {
  postState()
  onShown()
}

/** After an update, our running browser app still serves the old copy: restart it on the new one; a stopped app is started.
 * claude-runtime.ts calls it too when it sees a rebuild on disk, before this window reloads. */
export function refreshWeb(): void {
  void keepWebRetrying(APP_REPO, { bundle: path.join(extensionPath, 'dist', 'app', 'app.js'), version: extensionVersion, rebuilds: installedBuild, installed: installedBuild })
    .then(r => { if ('problem' in r) log.warn(`Browser app not refreshed: ${r.problem}`) })
}

export function startHub(context: vscode.ExtensionContext): void {
  S = newPanelState()
  const draftsDir = path.join(RESEARCH_ROOT, '.drafts')
  try { fs.mkdirSync(draftsDir, { recursive: true }) } catch (err) { log.warn('Research drafts folder failed:', err) }
  const refreshDrafts = () => hub.set({ researchDrafts: listDrafts(draftsDir) })
  const prune = () => { pruneDrafts(draftsDir); refreshDrafts() }
  const debounce = (fileTimer?: NodeJS.Timeout) => {
    if (fileTimer) clearTimeout(fileTimer)
    return setTimeout(refreshDrafts, 300)
  }
  let draftTimer: NodeJS.Timeout | undefined
  let draftPoll: NodeJS.Timeout | undefined
  let draftWatcher: fs.FSWatcher | undefined
  const pollDrafts = () => { if (!draftPoll) draftPoll = setInterval(refreshDrafts, 30_000) }
  try {
    draftWatcher = fs.watch(draftsDir, () => { draftTimer = debounce(draftTimer) })
    draftWatcher.on('error', () => { draftWatcher?.close(); draftWatcher = undefined; pollDrafts() })
  } catch { pollDrafts() }
  prune()
  const pruneTimer = setInterval(prune, 60 * 60_000)
  context.subscriptions.push({ dispose: () => {
    draftWatcher?.close()
    if (draftTimer) clearTimeout(draftTimer)
    if (draftPoll) clearInterval(draftPoll)
    clearInterval(pruneTimer)
  } })
  editor.name = shortEditor(vscode.env.appName)
  hub.set({ editor: editor.name })
  hub.startMirofish(toEnglish)
  void usageHistory.moveOldCache()
  hub.startCrowd()
  context.subscriptions.push({ dispose: () => hub.stopMirofish() })
  const store = context.globalState
  for (const id of store.get<string[]>(HANDED_KEY) ?? []) S.handedOff.add(id)
  hub.runner = c => handleHubMessage(c as WebviewToExtensionMessage)
  hub.panelSecret = () => keptSecret(PANEL_SECRET)
  hub.set({ models: { busy: false, ...(readSeen() ?? { ids: {} }) } })
  // New model watch: a minute after the window starts, then every 6 hours; it probes only after a Claude Code update.
  if (context.extensionMode === vscode.ExtensionMode.Production) {
    const first = setTimeout(() => void updateModels(false), 60_000), every = setInterval(() => void updateModels(false), 6 * 3_600_000)
    context.subscriptions.push({ dispose: () => { clearTimeout(first); clearInterval(every) } })
  }
  if (context.extensionMode === vscode.ExtensionMode.Production) {
    const count = setTimeout(() => void showOldVersions(), 90_000)
    context.subscriptions.push({ dispose: () => clearTimeout(count) })
  }
  hub.sweep = sweepCall
  hub.voiceClip = b => voice ? voice.clip(b) : Promise.reject(new Error('Voice is not running in this window.'))
  hub.onDevice = d => {
    if ('done' in d) asking.delete(d.id)
    else { asking.set(d.id, { ...d, at: Date.now() }); setTimeout(listDevices, ASK_MS) }
    listDevices()
    promptDevices()
  }
  context.subscriptions.push(vscode.window.onDidChangeWindowState(s => { noteWatching(); if (s.focused) { promptDevices(); focused(); if (posters.shown) onShown() } }))
  if (vscode.window.state.focused) focused()
  context.subscriptions.push({ dispose: () => stampWatching(false) })
  // A stored onFull 'compact' from an older Switchboard is ignored: a full chat always continues fresh.
  const kept = store.get<{ freshBranch?: boolean }>(KEEP_KEY) ?? {}
  hub.set({ keep: { ...hub.get().keep, onFull: 'fresh', freshBranch: kept.freshBranch === true } })
  const refreshSwitches = bindSwitches(store)
  saveCompany()
  applyAsk()
  applyNoticeSpot()
  // A pick from VS Code's own bell menu sticks, so the next window does not move it back.
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e => {
    if (!e.affectsConfiguration('workbench.notifications.position')) return
    const v = vscode.workspace.getConfiguration('workbench.notifications').inspect('position')?.globalValue
    if (v === undefined || v === noticeSpot(hub.get().controls.switchboard)) return
    // Only the window Kenneth used saves it; the rest follow at their next tick, so a stale window never writes its old controls back.
    if (vscode.window.state.focused) void setSwitchboard('noticeSpot', v as string)
  }))
  applyStatusBar()
  try { const why = applyAgentBrowsers(hub.get().controls.switchboard.showBrowsers); if (why) log.warn(`Agent browsers: ${why}`) } catch (e) { log.warn(`Agent browsers: ${e}`) }
  windowStore = context.workspaceState
  windowItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 1)
  windowItem.command = 'agentVisualizer.open'
  context.subscriptions.push(windowItem,
    vscode.window.onDidChangeActiveColorTheme(() => refreshWindows()),
    vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('switchboard.colorTitleBar')) refreshWindows() }))
  refreshWindows()
  readSettings()
  rulesState.kit = path.join(context.extensionPath, 'kit')
  extensionPath = context.extensionPath
  extensionVersion = context.extension.packageJSON.version
  setRunning(extensionVersion)
  installedBuild = context.extensionMode === vscode.ExtensionMode.Production
  refreshWeb()
  // Installed build only: a dev host would take turns rewriting the agent.
  if (process.platform === 'darwin' && installedBuild) installKeeper(path.join(extensionPath, 'keeper')).catch(err => log.warn('App keeper not installed:', err))
  syncKit()
  setupAsk(context.extensionPath)
  try { installCodexScreen(context.extensionPath) } catch (err) { log.warn('Codex screen not installed:', err) }
  try { installVoice(path.join(extensionPath, 'voice')) } catch (err) { log.warn('Voice scripts not copied:', err) }
  voice = voiceBox(macVoice({ log: m => log.info(m) }), {
    show: (v, problem) => hub.set({ voice: v, ...(problem ? { jarvis: { q: 'Voice', at: Date.now(), answer: problem } } : {}) }),
    heard: text => hub.set({ heard: { text, at: Date.now() } }),
    // Straight to the views, not through hub-state: about 12 a second.
    level: level => { hub.voiceLevel = level; posters.send({ type: 'hub-voice-level', level }) },
  })
  context.subscriptions.push({ dispose: () => voice?.dispose() })
  syncLibrary(path.join(extensionPath, 'kit', 'design-md')).then(c => { if (c) log.info('Design library copied') }, err => log.warn(`Design library: could not copy (${(err as Error).message})`))
  envs = context.environmentVariableCollection
  try { reconcileKeys(keys) } catch (err) { log.warn(`API keys: could not read the store (${(err as Error).message})`) }
  readSignIns()
  let codexAccountAt = 0, codexAccountFailed = false
  addRefresher(async () => {
    if (Date.now() - codexAccountAt < 10 * 60_000) return
    codexAccountAt = Date.now()
    const status = await AIS.codex.detect()
    if (!status.installed || !status.signedIn) return
    try { hub.noteCodexAccount(await readCodexAccount()); codexAccountFailed = false }
    catch (err) { if (!codexAccountFailed) log.warn('Codex account read failed:', err); codexAccountFailed = true }
  })
  addRefresher(async () => { await usageHistory.moveOldCache(); hub.set(await usageHistory.scan()) })
  const uploadsOnce = addRefresher(async () => hub.set({ uploads: await readUploads() }))
  const onUpload = () => { uploadsOnce(true).catch(err => log.warn('Uploads: could not read INDEX.md:', err)) }
  uploadEvents.on('saved', onUpload)
  context.subscriptions.push({ dispose: () => uploadEvents.off('saved', onUpload) })
  onUpload()
  const nearOnce = addRefresher(refreshNear)
  // Tools only, no connections: the watchers below call it on every settings, profile or skills change.
  const refreshTools = single(async () => {
    const [inv, lib] = [await installed(), await libraryInventory()]
    const s = hub.get()
    const ids = [...s.chats, ...s.starred].filter(c => (c.ai ?? 'claude') === 'claude').map(c => c.sessionId)
    const chats = savedProfiles([...s.chats, ...s.starred], lib)
    // Rows, plus sessions still in progress or live (a fresh chat before its row); ended claude -p runs drop out.
    const keep = new Set([...ids, ...s.progress.map(p => p.sessionId), ...s.live.map(l => l.sessionId)])
    hub.set({ installed: inv, tools: { flagged: FLAGGED, pick: s.tools?.pick ?? null, chats: { ...onlyKept(s.tools?.chats, keep), ...chats }, smart: { ...onlyKept(s.tools?.smart, keep), ...readSmart(ids) }, globalOff: globalOff(), precedence: readPrecedence() }, sweep: sweepState(), spend: readSpend() })
  })
  const refreshInstalled = addRefresher(async () => {
    hub.set({ connections: await connections(REPO_ROOTS) })
    await refreshTools()
  })
  const home = path.join(os.homedir(), '.claude')
  context.subscriptions.push({ dispose: watchTools([path.join(home, 'settings.json'), PROFILES, path.join(home, 'skills')], () => { refreshTools().catch(err => log.warn('Tools refresh failed:', err)) }) })
  const scanRepos = single(async () => {
    const { projects } = hub.get()
    await Promise.all([
      screenProjects(projects).then(screens => hub.set({ testLab: readLab(undefined, Date.now(), screens) })),
      checkDeploys(projects).finally(() => hub.set({ deploys: readDeploys(hub.get().projects) })),
    ])
  })
  const scan = () => { void scanRepos(true).catch(err => log.warn('Project scan failed:', err)) }
  const repoTimer = setInterval(scan, REPOS_EVERY_MS)
  context.subscriptions.push({ dispose: () => clearInterval(repoTimer) })
  const guarded = new Set<string>()
  refreshProjects = async () => {
    const { repos, claude } = await projectFolders(REPO_ROOTS)
    const projects = mergeProjects(repos, claude, workspace())
    const changed = JSON.stringify(projects) !== JSON.stringify(hub.get().projects)
    hub.set({ projects })
    if (changed) scan()
    // Once per repo per window; a hook failure never touches the list.
    for (const r of repos) if (!guarded.has(r)) { guarded.add(r); try { excludeSwitchboard(r) } catch (err) { log.warn('Exclude failed:', r, err) } installGuard(r).catch(err => log.warn('Git guard failed:', r, err)) }
  }
  addRefresher(refreshProjects)
  // Smart select: reads the ledger and rewrites smart-learned.json at most every HISTORY_EVERY_MS.
  let smartAt = 0
  addRefresher(async () => {
    if (Date.now() - smartAt < HISTORY_EVERY_MS) return
    smartAt = Date.now()
    try { hub.set({ smart: await buildSmart(undefined, id => hub.get().chats.find(c => c.sessionId === id)?.name) }) } catch (err) { log.warn('Smart select failed:', err) }
  })
  // Once now as well, so New chat from the app or the phone works before the panel is ever opened.
  refreshProjects().catch(err => log.warn('Projects failed:', err))
  addRefresher(() => refreshAws())
  // Not awaited: a check can take two minutes and must not hold the hub refresh.
  addRefresher(() => { void agentTick() })
  async function refreshNear() {
    S.nearAt = Date.now()
    readSettings()
    refreshWindows()
    const ws = workspace()
    const stars = readStarred()
    const webDue = Date.now() - S.webAt >= WEB_EVERY_MS
    if (webDue) S.webAt = Date.now()
    const [plan, git, servers, notes, web] = await Promise.all([
      newestPlan(ws), gitState(ws), listServers(), newestNotes(stars.map(s => s.sessionId)), webDue ? webUrl() : hub.get().webUrl, refreshChats(),
    ])
    hub.set({ plan, git, servers, rcServers: rcServers(), archive: readArchive(), news: readNews(), later: readLater(), webUrl: web, phoneUrls: await phoneUrls(web) })
    keepAccessNote()
    await refreshDev(servers)
    hub.set({ starred: starredRows(stars, hub.get(), notes, readChains()), ideas: shownIdeas(hub.get().projects), loopEnds: readLoopEnds(), runs: liveRuns(hub.get().chats, savedProfile) })
    // Ship and the other projects' lists are several git runs per repo and worktree; Ship's own buttons read it at once.
    // A running merge, here or in another window, refreshes each tick so its steps show as they happen.
    const merging = hub.get().ship?.some(r => r.merging || mergeBusy(r.id))
    if (Date.now() - S.shipAt >= (merging ? 0 : REPOS_EVERY_MS)) await refreshShip().catch(err => log.warn('Ship list failed:', err))
    await refreshChanges(true)
    await loadTodos(todoFolders(ws)).catch(err => log.warn('To-do lists failed:', err))
    if (Date.now() - S.extraAt >= REPOS_EVERY_MS) {
      S.extraAt = Date.now()
      await loadLocalTodos(extraTodoFolders(ws)).catch(err => log.warn('Other projects to-do lists failed:', err))
    }
    hub.set({ jevProjects: Object.fromEntries(todoFolders(ws).map(f => [f, jevProject(f)])) })
  }
  const near = () => nearOnce().catch(err => log.warn('Plan, git or servers failed:', err))
  onShown = () => { if (Date.now() - S.nearAt >= LIVE_EVERY_MS) void near() }
  const slow = setInterval(() => { if (posters.shown) refreshHub() }, HISTORY_EVERY_MS)
  // Also while the standalone app reads /hub/state with no panel shown, so its chats stay current.
  // Otherwise only the chats, even with no view open, so handoffs, closing and holds still work.
  const fast = setInterval(() => {
    try { refreshSwitches() } catch (err) { log.warn('Switches failed:', err) }
    holdForRuns(runsAtWork(hub.get().chats, id => readProfiles([id])[id], Date.now()))
    noteWatching()
    const work = tickWork(posters.shown, Date.now() - hub.stateReadAt < WATCHED_MS, vscode.window.state.focused, Date.now() - S.nearAt)
    if (work === 'full') void near()
    else refreshChats().catch(err => log.warn('Chats failed:', err))
  }, LIVE_EVERY_MS)
  // ps has no -o on Windows; the stuck check runs on macOS and Linux only.
  const stuck = process.platform === 'win32' ? undefined : setInterval(() => { void checkStuck() }, STUCK.sampleMs)
  const load = watchLoad(() => hub.get(), macLoad => hub.set({ macLoad }), { codex: openCodexFolders })
  const heads = setInterval(awsHeadsUp, 5 * 60 * 1000)
  const leftOpen = setInterval(closeLeftOpen, 60_000)
  const offer = idleOffer({
    list: async () => {
      // The waits come first: the chats are judged with nothing awaited after.
      // This window listens too, so a list without it is cut short.
      if (process.platform !== 'win32' && !(await readListeners(true)).split('\n').includes(`p${process.pid}`)) return []
      const servers = await listServers()
      const state = hub.get(), todos = Object.values(state.todos ?? {}).flatMap(list => list.todo)
      return idleChats({
        chats: state.chats, progress: state.progress, todos,
        ours: id => !!tags.ourOf(id),
        holds: id => {
          const current = hub.get()
          if (hub.retryIds().includes(id) || current.pause?.chats.some(c => c.sessionId === id) || [...pendingWaits].some(([from, w]) => from === id || w.on.includes(id)) || current.waits.some(w => w.sessionId === id) || current.links?.some(l => l.from === id || l.to.includes(id)) || mergeOnEnd.has(id) || startedServer(id, servers)) return true
          // An ended worktree chat's folder is merged and removed, so it could not be resumed.
          if (inWorktree(state.chats.find(c => c.sessionId === id)?.cwd ?? '')) return true
          const profile = readProfiles([id])[id]
          return !!(profile?.checkBack || profile?.indefinite)
        },
      })
    },
    rss: async pids => {
      try {
        const out = await run('ps', ['-o', 'pid=,rss=', '-p', pids.join(',')])
        const rows = out.trim().split('\n').filter(Boolean).map(row => row.trim().split(/\s+/).map(Number))
        return new Map(rows.filter(([pid, kb]) => pid > 0 && Number.isFinite(kb)).map(([pid, kb]) => [pid, kb * 1024]))
      } catch { return new Map() }
    },
    ask: text => vscode.window.showInformationMessage(text, 'Suspend', 'Close', 'Not now'),
    suspend: suspendIdleChat,
    close: approveChat,
  })
  const idle = setInterval(() => { void offer().catch(err => log.warn('Idle chat check failed:', err)) }, 5 * 60_000)
  context.subscriptions.push({ dispose: () => { clearInterval(slow); clearInterval(fast); clearInterval(heads); clearInterval(leftOpen); clearInterval(idle); if (stuck) clearInterval(stuck); load.dispose(); holdForRuns(false) } })
  const sub = hub.onChange(() => {
    syncFirstRun()
    if (S.pending || !posters.shown) return
    S.pending = setTimeout(() => {
      S.pending = undefined
      postState()
    }, PUSH_MS)
  })
  context.subscriptions.push({ dispose: () => { sub.dispose(); if (S.pending) clearTimeout(S.pending) } })
  // Runs with or without a panel open: the hook server takes the feed either way.
  context.subscriptions.push(hub.onHandoff(h => { void continueInFreshChat(h, workspace()) }))
  // One look through every saved profile, for a flag a crash or an older window left out of the file; after this only changed ones are read.
  setTimeout(() => { try { syncIndefinite() } catch (err) { log.warn('Loop flags not checked:', err) } }, 20_000)
  context.subscriptions.push(hub.onIndefiniteDone(d => { noteLoopEnd(d); indefiniteDone(d.sessionId); notifyIndefiniteDone(d.sessionId, d.usage, d.reason) }))
  // A handed-off Claude chat runs exit; its terminal's shell would stay behind, so close that too.
  // A session can run in two processes at once (the Claude panel and a terminal), so every live one is tried.
  const livePids = (id: string) => hub.get().chats.filter(c => c.sessionId === id && c.live && c.pid).map(c => c.pid)
  hub.holds = async id => codexTied(id) || (await Promise.all(livePids(id).map(pid => chatTerminal(pid, vscode.window.terminals)))).some(Boolean)
  context.subscriptions.push(hub.onApproved(id => { approveChat(id) }))
  context.subscriptions.push(hub.onClosing(id => {
    for (const pid of livePids(id)) void closeChatTerminal(pid, vscode.window.terminals)
  }))
  // A message sent from Switchboard (panel, browser or phone): this window brings up the chat's terminal if it holds it, keeping focus where it is.
  context.subscriptions.push(hub.onPrompted(async id => {
    for (const pid of livePids(id)) (await chatTerminal(pid, vscode.window.terminals))?.show(true)
  }))
  context.subscriptions.push(hub.onDropped(checkBackDropped))
  // The chat could not run exit itself: end its process, but only while it is idle, never mid-turn.
  // nativeTabs is read once when VS Code starts, so this window's start value is what the tab buttons can do.
  hub.set({ windowTabs: { mac: process.platform === 'darwin', live: process.platform === 'darwin' && vscode.workspace.getConfiguration('window').get('nativeTabs') === true } })
  context.subscriptions.push(hub.onTab(c => { void vscode.commands.executeCommand(c) }))
  context.subscriptions.push(hub.onNoticeClick(id => { void openNotice(id) }))
  // Read fresh: the cached row may be minutes old, and its pid reused.
  // Another window asked this one to start or stop a dev server; the folder is checked again here.
  context.subscriptions.push(hub.onDev(async d => {
    await refreshChats().catch(() => {})
    const row = knownDev(devRows(devFolders(), readDev, [], null), d.folder)
    if (!row) return
    if (d.kind === 'start') runDev(row)
    else stopDev(row.project)
  }))
  // Before watchTerminals, which drops the closed terminal's tag. The wait lets its process exit.
  context.subscriptions.push(vscode.window.onDidCloseTerminal(t => { if (codexClosed(t)) setTimeout(() => { refreshChats().catch(err => log.warn('Chats failed:', err)) }, 800) }))
  context.subscriptions.push(watchTerminals(context.workspaceState))
  context.subscriptions.push(vscode.window.onDidCloseTerminal(t => {
    const s = served.get(t.name)
    if (!s) return
    served.delete(t.name)
    void serve(s.port, s.https, false).then(refreshHub)
  }))
  context.subscriptions.push(hub.onCloseFailed(async id => {
    const known = hub.get().chats.find(c => c.sessionId === id)
    const chat = (await readChats().catch(() => [])).find(c => c.sessionId === id)
    if (!known || !chat?.live || !chat.pid || chat.status !== 'idle' || chat.pid !== known.pid) return
    try { process.kill(chat.pid, 'SIGTERM') } catch { /* already gone */ }
    setTimeout(refreshHub, 800)
  }))
  // Chats and plugins once now too: handoff names, closing the old terminal, tool_on and holds need them with no panel open.
  refreshChats().then(() => refreshInstalled()).catch(err => log.warn('Chats or plugins failed:', err))
}

/** A clicked Mac notice: its chat in the window that holds it, else its row on this window's page. */
async function openNotice(id: string): Promise<void> {
  const chat = clickedChat(readNews().find(n => n.id === id), hub.get().chats)
  if (chat && await handleHubMessage({ type: 'hub-focus-chat', sessionId: chat, raise: true }) === true) return
  hub.set({ openNotice: { id, at: Date.now() } })
  await vscode.commands.executeCommand('agentVisualizer.open')
  await vscode.commands.executeCommand(TAB_COMMANDS.show)
}

let stuckBusy = false, stuckAt: number | undefined
/** A stuck sample every 30 s while some chat works, every 5 min while all are idle; process hogs of idle chats stay listed. */
// Every open window samples every chat, one ps each; a chat's items then come from the window that owns it, so all panels agree.
async function checkStuck(force = false): Promise<void> {
  const now = Date.now()
  if (stuckBusy || !(force || sampleDue(stuckAt, hub.get().progress.some(p => p.state === 'working'), now))) return
  stuckBusy = true
  stuckAt = now
  try {
    // The window that owns a chat decides its stuck items; the rest are read from it.
    const [mine, others] = await Promise.all([sampleStuck(), Promise.all(readWindows().filter(w => w.pid !== process.pid).map(w => readOwnedStuck(w)))])
    hub.setStuck(byOwner(mine, id => hub.owns(id), others.filter((o): o is OwnedStuck => !!o)))
    if (psCost.runs === 1 || psCost.runs % 120 === 0) log.info(`Stuck check: ps took ${psCost.lastMs.toFixed(0)} ms (mean ${(psCost.ms / psCost.runs).toFixed(0)} ms over ${psCost.runs})`)
    for (const i of hub.unseenStuck()) notifyStuck(i)
    const due = hub.dueFix()
    // Waiting on Kenneth: no message to the chat, one notice per wait.
    for (const { sessionId, why } of due.paused) notifyPaused(sessionId, why)
    if (hub.get().controls.switchboard.autoFix !== false) for (const i of due.fix) {
      void fixStuck(i.sessionId, i.id, true).then(r => { if (r === true) notifyStuck(i, Date.now(), 'fixed'); else log.warn(`Auto-fix of ${i.id} failed: ${r}`) })
    }
  } catch (err) { log.warn('Stuck check failed:', err) } finally { stuckBusy = false }
}

/** The ask tool's server into ~/.claude/switchboard/ask, registered with claude once; never blocks activation. */
function setupAsk(ext: string): void {
  try {
    installAsk(path.join(ext, 'ask'), os.homedir(), server => {
      const c = claudeCall(['mcp', 'add', '--scope', 'user', 'switchboard', '--', 'node', server])
      execFile(c.cmd, c.args, { timeout: 30_000, shell: c.shell, windowsHide: true, windowsVerbatimArguments: c.windowsVerbatimArguments }, err => {
        if (err) log.warn('Ask tool not registered:', err.message)
        else log.info(`Ask tool registered: ${server}`)
      })
    })
  } catch (err) {
    log.warn('Ask tool not installed:', err)
  }
}

/** Bundled rules and roles into ~/.claude and ~/.codex. force (Re-sync now) writes even with the switch off. */
function syncKit(force = false): void {
  const on = hub.get().controls.switchboard.syncRules
  const write = on || force
  let note: string
  try {
    const hash = kitHash(rulesState.kit)
    const last = store?.get<SyncResult & { hash: string }>(RULES_KEY)
    const r = !force && on && last?.hash === hash ? last : syncRules({ home: os.homedir(), kit: rulesState.kit, write })
    if (write) void store?.update(RULES_KEY, { hash, note: r.note, ready: r.ready, changed: [] })
    rulesState.ready = r.ready
    note = write ? r.note : 'Rules and roles: sync off'
    if (write && r.changed.length) log.info(r.note)
  } catch (err) {
    note = `Rules and roles: could not sync (${(err as Error).message})`
    log.warn(note)
  }
  hub.set({ controls: { ...hub.get().controls, rulesNote: note } })
}

/** AWS statuses at most every ten minutes (each is an STS call), unless forced after a change; Chrome profiles and picks every time. */
async function refreshAws(force = false): Promise<void> {
  readSignIns()
  if (!force && Date.now() - S.awsAt < AWS_EVERY_MS) return
  S.awsAt = Date.now()
  const rows = await awsProfiles()
  const was = readSessions(), s = trackSessions(was, rows, Date.now(), cacheTimes(parseAwsConfig(readAwsConfig())))
  if (JSON.stringify(s) !== JSON.stringify(was)) writeSessions(s)
  hub.set({ aws: rows.map(r => (s[r.name] ? { ...r, expiresAt: s[r.name].at + AWS_SESSION_MS } : r)) })
  void refreshCli()
}

let cliAt = 0
/** CLI tenants (Auth0) into the saved logins, on AWS's cadence or forced after a sign-in. Merged onto a fresh read, so edits made meanwhile stay. */
async function refreshCli(force = false): Promise<void> {
  if (!force && Date.now() - cliAt < AWS_EVERY_MS) return
  cliAt = Date.now()
  for (const id of Object.keys(CLI_APPS)) {
    const got = await readTenants(id)
    if (!got) continue
    const apps = readLogins(), links = readLinks(LOGINS, apps)
    const next = apps.map(a => (a.id === id ? mergeTenants(a, got.domains, got.status) : a))
    if (JSON.stringify(next) === JSON.stringify(apps)) continue
    writeLogins(next, LOGINS, links)
    hub.set({ signIns: { ...hub.get().signIns, apps: next, links: pruneLinks(links, next) } })
  }
}

/** Counts what old versions take, or removes them first. */
async function showOldVersions(remove = false): Promise<void> {
  const was = hub.get().oldVersions
  if (was?.busy) { if (remove) throw new Error('Already removing old versions'); return }
  if (remove) hub.set({ oldVersions: { count: was?.count ?? 0, bytes: was?.bytes ?? 0, busy: true } })
  try { hub.set({ oldVersions: await oldVersions(path.dirname(extensionPath), remove) }) }
  catch (err) { hub.set({ oldVersions: was }); if (remove) throw err; log.warn('Old versions failed:', err) }
}

/** This window's project browser, the fallback for sign-ins with no Chrome pick of their own. */
const projectBrowser = () => browserFor(readPrefs().browsers, workspace() ?? '')

/** One heads-up per AWS session, about 30 min before it ends, with Sign in again. The file stamp keeps other windows quiet. */
function awsHeadsUp(): void {
  const s = readSessions(), now = Date.now()
  const due = dueHeadsUps(s, now).filter(n => { const r = hub.get().aws.find(a => a.name === n); return !r || r.status === 'signed-in' })
  if (!due.length) return
  writeSessions({ ...s, ...Object.fromEntries(due.map(n => [n, { ...s[n], warned: s[n].at }])) })
  for (const name of due) notifyAwsExpiry(name, s[name].at + AWS_SESSION_MS - now, () => {
    const why = validProfileName(name) ? awsLogin(name, undefined, () => { void refreshAws(true) }, projectBrowser()) : 'Not a profile name'
    if (why) void vscode.window.showWarningMessage(`Could not sign in to ${name}: ${why}`)
  })
}

/** Every live window with its color, and this window's status bar item and title bar in its color. */
function ownWorkspace(): string | undefined {
  const ws = workspace()
  try { return ws && fs.realpathSync(ws) } catch { return ws /* keep the path as VS Code has it */ }
}

function refreshWindows(): void {
  const own = ownWorkspace()
  const live = [...new Set([...readWindows().map(w => w.workspace), ...(own ? [own] : [])])]
  const colors = windowColors(live)
  const last = readFocused()
  hub.set({ windows: live.map(w => ({ workspace: w, name: path.basename(w), color: colors[w] })), thisWindow: own, lastWindow: last && live.includes(last) ? last : undefined })
  if (own) paintWindow(own, colors[own])
}

function focused(): void {
  void checkGh()
  const own = ownWorkspace()
  if (own) { writeFocused(own); refreshWindows() }
}

function paintWindow(own: string, color: WindowColor): void {
  if (windowItem) {
    const light = [vscode.ColorThemeKind.Light, vscode.ColorThemeKind.HighContrastLight].includes(vscode.window.activeColorTheme.kind)
    windowItem.text = `$(circle-filled) ${path.basename(own)}`
    windowItem.color = SHADES[color][light ? 'light' : 'dark']
    windowItem.tooltip = `${path.basename(own)} window: open Switchboard`
    windowItem.show()
  }
  if (!windowStore) return
  // Merged into the workspace's colorCustomizations; a key set by hand is never touched (colors.ts titleBar).
  const on = vscode.workspace.getConfiguration('switchboard').get('colorTitleBar', true)
  const config = vscode.workspace.getConfiguration('workbench')
  const r = titleBar(config.inspect<Record<string, unknown>>('colorCustomizations')?.workspaceValue, windowStore.get<Record<string, string>>(TITLE_KEY) ?? {}, on ? titleBarColors(color) : {})
  if (!r) return
  config.update('colorCustomizations', Object.keys(r.next).length ? r.next : undefined, vscode.ConfigurationTarget.Workspace).then(
    () => windowStore?.update(TITLE_KEY, r.wrote),
    err => log.warn('Could not color the title bar:', err))
}

/** Chrome profiles, the profile picked per project, and this window's AWS_PROFILE for its terminals. */
function readSignIns(): void {
  const { projects, browsers } = readPrefs()
  const { errors, notes, busy, agentBusy, container } = hub.get().signIns ?? {}
  // waiting and url only while a sign-in runs; the last run's error stays until a run ends well.
  const acct = containerAccount()
  hub.set({ signIns: { container: container?.waiting ? { ...container, ...acct } : { ...acct, ...(container?.error ? { error: container.error } : {}) }, chrome: readChrome(), projects, browsers, ...(workspace() ? { window: workspace() } : {}), apps: readLogins(), links: readLinks(), keys: keyStatus(), ...(errors ? { errors } : {}), ...(notes ? { notes } : {}), ...(busy?.length ? { busy } : {}), ...(agentBusy?.length ? { agentBusy } : {}) } })
  applyWindowAws(projects, browsers)
}

/** Each workspace folder's terminals get AWS_PROFILE for the profile picked for it; Use default takes it away. */
function applyWindowAws(projects: Record<string, string>, browsers: Record<string, string>): void {
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    const scoped = envs?.getScoped({ workspaceFolder: folder })
    const p = projects[folder.uri.fsPath]
    if (!scoped) continue
    // CLI sign-ins (aws login, gh auth, vercel login) open in Chrome through BROWSER: the project's profile, else the last used.
    const b = chromeChoice(undefined, browserFor(browsers, folder.uri.fsPath), hub.get().signIns.chrome.map(c => c.dir)).dir
    if (openChromeScript() && (scoped.get('BROWSER')?.value !== OPEN_CHROME || scoped.get('SWITCHBOARD_CHROME_DIR')?.value !== b)) {
      for (const [k, v] of Object.entries(browserEnv(b, writeOpenChrome()))) scoped.replace(k, v)
    }
    if (p && validProfileName(p)) {
      scoped.description = `Switchboard: AWS profile ${p} for this window`
      if (scoped.get('AWS_PROFILE')?.value !== p) scoped.replace('AWS_PROFILE', p)
    } else if (scoped.get('AWS_PROFILE')) scoped.delete('AWS_PROFILE')
  }
}


// The chat, or the Ship repo or worktree, whose changes a panel asked for: one for all views, the last asked wins. Make it per view if two views ever disagree.
let watched: string | undefined

const underDir = (dir: string, cwd?: string) => !!cwd && (cwd === dir || cwd.startsWith(dir + path.sep))

/** Where a chat's, or a listed repo's or worktree's, git commands run. Anything else from the page: undefined. */
const gitFolder = (id: string): string | undefined => hub.get().chats.find(c => c.sessionId === id)?.cwd ?? shipFolder(hub.get().ship, id)

/** Ship's list: every known project's repo and every chat's, with their worktrees. */
async function refreshShip(): Promise<void> {
  const h = hub.get()
  // Before the projects are listed the read is only the chats' repos, so it does not count.
  if (h.projects.length) S.shipAt = Date.now()
  const roots = [...h.projects.map(p => p.path), ...h.chats.flatMap(c => repoTop(c.cwd) ?? [])]
  const queued = new Set([...mergeOnEnd.values()].flatMap(c => { const wt = worktreeFolder(c); return wt ? [realOf(wt)] : [] }))
  const list = await readShip(roots, liveWorktree(h.chats))
  hub.set({ ship: list.map(r => ({ ...r, trees: r.trees.map(t => (queued.has(realOf(t.id)) ? { ...t, queued: true } : t)) })) })
}

/** The watched chat's changes, read again with each near refresh (onTick); an idle chat's (or repo's) at most once a minute. */
async function refreshChanges(onTick = false): Promise<void> {
  const id = watched
  const chat = id ? hub.get().chats.find(c => c.sessionId === id) : undefined
  const cwd = id ? gitFolder(id) : undefined
  if (!id || (!chat && !cwd)) { if (hub.get().changes) hub.set({ changes: null }); return }
  if (!cwd || !fs.existsSync(cwd)) {
    const problem = cwd ? `The ${chat ? 'chat\'s ' : ''}folder is gone.` : 'This chat has no folder.'
    if (hub.get().changes?.sessionId !== id || hub.get().changes?.problem !== problem) hub.set({ changes: { sessionId: id, cwd: cwd ?? '', files: [], at: Date.now(), problem } })
    return
  }
  const idle = chat ? !chat.live || chat.status === 'idle' : !hub.get().chats.some(c => c.live && c.status !== 'idle' && underDir(cwd, c.cwd))
  if (onTick && idle && hub.get().changes?.sessionId === id && Date.now() - S.changesAt < CHANGES_IDLE_MS) return
  S.changesAt = Date.now()
  const root = await repoRoot(cwd)
  let problem: string | undefined
  const repo = root ? await readRepo(root, await ghPath()).catch((err: Error) => {
    if (err.message !== OWN_GIT) throw err
    problem = `Changes were not read: ${OWN_GIT}`
    return undefined
  }) : undefined
  // The key holds the HEAD and branches of both the copy and its main checkout, so a moved base misses too.
  const key = root ? repoReadKey(root) : undefined
  const fileCache = changesByCwd.get(cwd)
  const hit = key && fileCache?.key === key ? fileCache : undefined
  let files = hit?.files, since = hit?.since
  if (!files) {
    try {
      since = repo?.worktree ? await worktreeSince(cwd).catch(() => undefined) : undefined
      files = await readChanges(cwd, since?.base)
      if (key) { changesByCwd.delete(cwd); changesByCwd.set(cwd, { key, files, since }); if (changesByCwd.size > 3) changesByCwd.delete([...changesByCwd.keys()][0]) }
    } catch (err) {
      problem = `Git could not read the changes: ${err instanceof Error ? err.message : String(err)}`
      files = []
    }
  }
  if (!problem && files.length && root && (await repoKeys(root, `^(${FILTERS})$`))?.length) problem = 'This repo filters files through its own program, and Switchboard does not run it just to look. Some files here may not have changed.'
  if (watched !== id) return
  const was = hub.get().repo
  const keep = was?.sessionId === id ? { busy: was.busy, result: was.result } : {}
  shownRoot = root
  // A commit made anywhere since the draft took its changes.
  if (root && repo && drafts.has(root) && !drafts.get(root)!.busy && draftHead.get(root) !== (repo.log[0]?.hash ?? '')) drafts.delete(root)
  const draft = root ? drafts.get(root) : undefined
  hub.set({ changes: { sessionId: id, cwd, files, at: Date.now(), ...(since ? { since } : {}), ...(problem ? { problem } : {}) }, repo: repo ? { ...repo, sessionId: id, ...keep, ...(draft ? { draft } : {}) } : null })
}

const changesByCwd = new Map<string, { key: string; files: Awaited<ReturnType<typeof readChanges>>; since: Awaited<ReturnType<typeof worktreeSince>> }>()

// One git op per repo at a time.
const gitBusy = new Set<string>()

// What may run while a worktree merges into the checkout: the rest would move files under its checks or its undo.
const MERGE_SAFE: ReadonlySet<GitOp> = new Set<GitOp>(['push', 'pr', 'rerun', 'merge-back', 'merge-all'])

/** A Git panel button: the repo comes from the chat's own folder or the Ship list, never from the page. */
async function runGit(m: Extract<WebviewToExtensionMessage, { type: 'hub-git' }>): Promise<boolean | string> {
  const cwd = gitFolder(m.sessionId)
  const root = cwd && fs.existsSync(cwd) ? await repoRoot(cwd) : undefined
  if (!cwd || !root) return refuse('that folder is not in a git repo')
  // A worktree merged from its repo's Ship page shows the outcome there.
  const main = worktreeFolder(cwd) ? mainOf(worktreeFolder(cwd)!) : undefined
  const mark = (patch: object) => { const r = hub.get().repo; if (r && (r.sessionId === m.sessionId || r.sessionId === main)) hub.set({ repo: { ...r, ...patch } }) }
  const chat = hub.get().chats.find(c => c.sessionId === m.sessionId) ?? hub.get().chats.find(c => c.live && inWorktree(cwd) && underDir(cwd, c.cwd))
  if (m.op === 'merge-back' && m.confirmed && chat?.live && inWorktree(chat.cwd)) {
    mergeOnEnd.set(chat.sessionId, chat.cwd)
    mark({ result: { text: 'Merges as soon as its chat ends', ok: true, at: Date.now() } })
    void refreshShip().catch(err => log.warn('Ship list failed:', err))
    return true
  }
  if (gitBusy.has(root)) return refuse('another git command is still running in this repo')
  if (!MERGE_SAFE.has(m.op) && mergeBusy(root)) {
    mark({ result: { text: 'A worktree is merging here; wait for its checks to finish', ok: false, at: Date.now() } })
    return refuse('a worktree is merging into this repo; wait for its checks to finish')
  }
  gitBusy.add(root)
  mark({ busy: m.op })
  try {
    const { sessionId: _s, type: _t, ...cmd } = m
    const r = await gitOp(root, cmd, await ghPath(), repoInUse(root, hub.get().chats), wt => liveWorktree(hub.get().chats)(wt))
    const problem = r.open && await openPage(r.open)
    void fixUpMerges(r).then(p => { if (p.length) log.warn(`Merge fix-up chat not started: ${p.join('; ')}`) }).catch(err => log.warn('Merge fix-up failed:', err))
    mark({ busy: undefined, result: { text: r.text, ok: r.ok, at: Date.now() } })
    return problem ? refuse(problem) : r.ok || refuse(r.text)
  } catch (err) {
    mark({ busy: undefined, result: { text: (err as Error).message, ok: false, at: Date.now() } })
    return refuse((err as Error).message)
  } finally {
    gitBusy.delete(root)
    // Pressed on Ship: the repo's page stays, and takes over from a worktree that is gone. A chat's page keeps its chat.
    const onShip = main && m.sessionId === cwd && shipFolder(hub.get().ship, main)
    watched = onShip && (watched === main || !fs.existsSync(cwd)) ? main : m.sessionId
    void refreshShip().catch(err => log.warn('Ship list failed:', err))
    void refreshChanges().catch(err => log.warn('Changes failed:', err))
    refreshHub()
  }
}

// One Write commit message per repo at a time; it reads git only, so it never waits on gitBusy.
const drafting = new Set<string>()
// Per repo root, so every chat in the repo shows it; shownRoot: the repo hub.repo holds now.
const drafts = new Map<string, NonNullable<RepoView['draft']>>()
const draftHead = new Map<string, string>()
let shownRoot: string | undefined

/** Write commit message: Haiku over the repo's whole git status and the finished chats' messages, into Source Control and RepoView.draft. */
async function runDraft(sessionId: string): Promise<boolean | string> {
  const cwd = gitFolder(sessionId)
  const root = cwd && fs.existsSync(cwd) ? await repoRoot(cwd) : undefined
  if (!root) return refuse('that folder is not in a git repo')
  if (drafting.has(root)) return true
  drafting.add(root)
  const mark = (draft: NonNullable<RepoView['draft']>) => {
    drafts.set(root, draft)
    const r = hub.get().repo
    if (r && shownRoot === root) hub.set({ repo: { ...r, draft } })
  }
  mark({ busy: true, at: Date.now() })
  draftHead.set(root, (await git(root, ['log', '-1', '--no-show-signature', '--format=%h'])).out.trim())
  try {
    const d = await draftCommit(root)
    mark({ ...d, ...(d.text ? { box: fillDraft(root, d.text) } : {}), at: Date.now() })
  } finally { drafting.delete(root) }
  return true
}

// One harden check per repo at a time, sharing gitBusy so neither runs over the other.
async function runHarden(sessionId: string): Promise<boolean | string> {
  if (!hub.get().controls.switchboard.hardenBuild) return refuse('Harden build check is off in settings')
  const cwd = gitFolder(sessionId)
  const root = cwd && fs.existsSync(cwd) ? await repoRoot(cwd) : undefined
  if (!root) return refuse('that folder is not in a git repo')
  if (gitBusy.has(root)) return refuse('another command is still running in this repo')
  gitBusy.add(root)
  const mark = (patch: object) => { const r = hub.get().repo; if (r?.sessionId === sessionId) hub.set({ repo: { ...r, ...patch } }) }
  mark({ busy: 'harden' })
  try {
    const r = await tryHarden(root, { enabled: true })
    mark({ busy: undefined, result: { text: r.text, ok: r.ok, at: Date.now() } })
    return r.ok || refuse(r.text)
  } catch (err) {
    mark({ busy: undefined, result: { text: (err as Error).message, ok: false, at: Date.now() } })
    return refuse((err as Error).message)
  } finally {
    gitBusy.delete(root)
    refreshHub()
  }
}

/** Smart start: the queue in its new order, then a chat for each of now, one after the other. */
async function goTodo(folder: string, now: string[], next: string[]): Promise<void> {
  // Another computer may have started one since the last sync; offline this goes on with the list as it is here.
  if (now.length) await loadTodos([folder], true).catch(err => log.warn('Smart start could not sync first:', err))
  const rows = () => hub.get().todos?.[folder]?.todo ?? []
  const may = (asked: { now: string[]; next: string[] }) => {
    const lists = hub.get().todos ?? {}, at = Date.now()
    // A chat that was just claimed is not live yet.
    const live = new Set([...hub.get().chats.filter(c => c.live).map(c => c.sessionId), ...Object.values(lists).flatMap(l => l.todo.flatMap(t => (t.chat && at - t.at <= START_GRACE_MS ? [t.chat] : [])))])
    return startAsked(lists, folder, asked, at, c => !!c && live.has(c))
  }
  const { now: first, next: after } = may({ now, next })
  if (!first.length && !after.length) throw new Error('those to-do items are gone, running already or have to wait')
  await changeTodo(folder, d => queueGo(d, [...first, ...after]))
  const failed: string[] = []
  for (const id of first) {
    // Held back or taken off the queue while the one before it started.
    if (rows().find(t => t.id === id)?.when?.parked || !may({ now: [id], next: [] }).now.length) continue
    const items = runOrder(rows(), [id]), look = unapproved(items, first), sent = look ? lookFirst(look) : items.length ? await runInNewChat(folder, items, true) : true
    // false: a chat took it meanwhile, by auto-run or another window.
    if (typeof sent === 'string') failed.push(`${items.at(-1)!.short ?? items.at(-1)!.text}: ${sent}`)
  }
  if (failed.length) throw new Error(`Could not start ${failed.join('; ')}`)
}

const LISTED = 'that is on the list already'
/** The last answer being saved: a start right after it waits, so the chat gets it. */
let answering: Promise<unknown> = Promise.resolve()
const lookFirst = (t: TodoItem) => `"${t.short ?? t.text}" has to run first and came from ${cameFrom(t)}. Look at it and approve it, then start this one`
/** A to-do change, only for a project the panel lists; run starts a chat on the items or sends them to one. */
async function todoCommand(m: Extract<WebviewToExtensionMessage, { type: `hub-todo-${string}` }>): Promise<boolean | string> {
  if (m.type === 'hub-todo-run' || m.type === 'hub-todo-go') await answering
  const sent = ((m.type === 'hub-todo-run' && !m.to) || (m.type === 'hub-todo-go' && m.now.length > 0)) && await inHome(m.path, m)
  if (sent) return sent
  const list = hub.get().todos?.[m.path]
  // The panel offers an empty list before a chat's project has loaded one; the first item starts it.
  if (!list && m.type === 'hub-todo-add' && todoFolders(workspace()).includes(projectOf(m.path))) {
    try { return await handAdd(projectOf(m.path), m) || refuse(LISTED) } catch (err) { return refuse(`could not change the to-do list (${(err as Error).message})`) }
  }
  if (!list) return refuse('that project has no to-do list here')
  try {
    if (m.type === 'hub-todo-add') return await handAdd(m.path, m) || refuse(LISTED)
    else if (m.type === 'hub-todo-edit') {
      let on = false
      await changeTodo(m.path, d => { on = d.todo.some(t => t.id === m.id); return editTodo(d, m.id, m.text, undefined, m.opts) })
      if (!on) return refuse('that item is no longer on the list')
    }
    else if (m.type === 'hub-todo-answer') {
      let on = false
      const saved = changeTodo(m.path, d => { on = canAnswer(d, m.id, m.q); return on ? setAnswer(d, m.id, m.q, m.a) : d })
      answering = saved.catch(() => {})
      await saved
      if (!on) return refuse('that question is no longer open on the item')
    }
    else if (m.type === 'hub-todo-remove') await changeTodo(m.path, d => finishItem(d, m.id))
    else if (m.type === 'hub-todo-restore') await changeTodo(m.path, d => restoreTicked(d, m.id))
    else if (m.type === 'hub-todo-accept') await changeTodo(m.path, d => acceptSuggestion(d, m.id))
    else if (m.type === 'hub-todo-dismiss') await changeTodo(m.path, d => dismissSuggestion(d, m.id))
    else if (m.type === 'hub-todo-move') await handMove(m.path, m.ids)
    else if (m.type === 'hub-todo-sort') return started(sortTodo(m.path, claudeUsage))
    else if (m.type === 'hub-todo-organize') return started(organizeTodo(m.path, claudeUsage))
    else if (m.type === 'hub-todo-check') return started(checkTodo(m.path, claudeUsage))
    else if (m.type === 'hub-todo-clean') return await cleanTodo(m.path, m.ids) || refuse('those rows changed since the check, so they stay')
    else if (m.type === 'hub-todo-go') return started(goTodo(m.path, m.now, m.next))
    else if (m.type === 'hub-todo-organize-undo') {
      const why = await undoTodoOrganize(m.path, m.id)
      if (why) return refuse(why)
    }
    else if (m.type === 'hub-todo-sync') await setTodoSync(m.path, m.on)
    else if (m.type === 'hub-todo-only') await setOnlyMe(m.path, m.on)
    else if (m.type === 'hub-todo-pilot') await changeTodo(m.path, d => setPilot(d, m))
    else if (m.type === 'hub-todo-when') await changeTodo(m.path, d => setWhen(d, m.ids, m.when))
    else if (m.type === 'hub-todo-replace') {
      const why = await replaceRemoteTodo(m.path, m.remote)
      if (why) return refuse(`could not replace the remote list (${why})`)
    }
    else {
      const items = runOrder(list.todo, m.ids)
      if (!items.length) return refuse('those to-do items are gone')
      const first = unapproved(items, m.ids)
      if (first) return refuse(lookFirst(first))
      const text = runMessage(items)
      if (m.to) {
        if (text.length > 4000) return refuse(`${items.length > 1 ? 'too many items' : 'that item is too long'} for one message; start it in a new chat`)
        const sent = await sendToChat(m.to, text)
        if (sent !== true) return sent
        const chat = m.to
        await changeTodo(m.path, d => handStart(d, items.map(t => t.id), chat))
        return true
      }
      return await runInNewChat(m.path, items, true, todoOpts(m)) || refuse('those to-do items are already running in a chat')
    }
    return true
  } catch (err) {
    return refuse(`could not change the to-do list (${(err as Error).message})`)
  }
}

/** Everything the Hub shows from Claude Code's settings; also run on refresh, so edits made elsewhere show up. */
function readSettings(): void {
  const read = readSettingsFile(SETTINGS_PATH)
  if (!read.ok) return
  const s = read.settings
  const controls = hub.get().controls
  hub.set({
    rc: { ...hub.get().rc, atStartup: s.remoteControlAtStartup === true && !codeModeOn(s) },
    keep: { ...hub.get().keep, autoCompact: s.autoCompactEnabled !== false, window: typeof s.autoCompactWindow === 'number' ? s.autoCompactWindow : undefined, autoContinue: s.autoContinueAtUsageLimit === true },
    controls: { ...controls, claude: readControls(s), switchboard: { ...controls.switchboard, hooks: hasSwitchboardHook(s) }, statusLineReady: statusLineCommand() !== undefined },
  })
}

/** One whitelisted change to Claude Code's settings, written whole and atomically. */
function writeSetting(key: string, value: unknown): true | string {
  const patch = controlPatch(key, value, statusLineCommand())
  if (!patch) return refuse(`Check the setting name and value for ${key} in Claude Code settings`)
  const read = readSettingsFile(SETTINGS_PATH)
  if (!read.ok) return refuse(`Could not read ${SETTINGS_PATH}. Fix the file and try again`)
  if (key === 'effortLevel') dropEffortGuard()
  writeJsonAtomic(SETTINGS_PATH, applyPatch(read.settings, patch))
  readSettings()
  return true
}

/** extension.ts hands over its status bar button; the Controls switch shows or hides it. */
export function bindStatusBar(item: vscode.StatusBarItem): void {
  statusBar = item
  applyStatusBar()
}

/** A page of Switchboard is in front of Kenneth: this window's, or the app's, which asks every 2 s while it shows. */
const noteWatching = () => stampWatching((posters.shown > 0 && vscode.window.state.focused) || Date.now() - hub.stateReadAt < 6000)

/** Moves VS Code toasts to Kenneth's pick (top right by default); writes user settings only when it differs. */
function applyNoticeSpot(): void {
  const cfg = vscode.workspace.getConfiguration('workbench.notifications')
  const want = noticeSpot(hub.get().controls.switchboard)
  if (cfg.inspect('position')?.globalValue !== want) void Promise.resolve(cfg.update('position', want, true)).catch(e => log.warn(`Notice position: ${e}`))
}

function applyStatusBar(): void {
  if (hub.get().controls.switchboard.statusBar) statusBar?.show()
  else statusBar?.hide()
}

/** Ask before actions, for the command builders; keepApp lives in app.nokeep, which the keeper reads. */
function applyAsk(): void {
  const sb = hub.get().controls.switchboard
  const mode = sb.claudeMode ?? (sb.askClaude ? 'ask' : 'bypass')
  Object.assign(ask, { claude: mode === 'ask', auto: mode === 'auto', codexMode: sb.codexMode ?? (sb.askCodex ? 'ask' : 'bypass'), codexModel: sb.codexModel, codexEffort: sb.codexEffort })
}

const COMPANY_FILE = path.join(os.homedir(), '.claude', 'switchboard', 'company.json')
const LEARN_FILE = path.join(path.dirname(COMPANY_FILE), 'model-learn.json')

/** usage-meter reads smart model switch and Advanced mode from company.json. */
function saveCompany(): void {
  const sb = readSwitches()
  try { writeCompany(COMPANY_FILE, { smartModelSwitch: sb.smartModelSwitch !== false, advancedMode: sb.advancedMode ?? {}, coderView: sb.coderView, codexFirst: sb.codexFirst !== false }) } catch (err) { log.warn('company.json not written:', err) }
}

let readSwitches = () => hub.get().controls.switchboard

export function bindSwitches(globalState: vscode.Memento): () => void {
  store = globalState
  // Cleared models disappear from the store. Only hooks belong to this window's settings.
  const defaults = emptyHub().controls.switchboard
  readSwitches = () => ({ ...defaults, ...syncedSwitches.read(), hooks: hub.get().controls.switchboard.hooks })
  hub.limitSwitches = readSwitches
  bindSent(readSwitches)
  hub.set({ controls: { ...hub.get().controls, switchboard: readSwitches() } })
  return () => applySwitches(readSwitches())
}

function saveSwitches(switchboard: SwitchboardControls, key?: SwitchboardKey) {
  const { hooks: _fromSettings, ...kept } = switchboard
  const saved = store?.update(CONTROLS_KEY, kept)
  applySwitches(switchboard, key)
  return saved
}

const FIRST_RUN_KEY = 'switchboard.firstRunDismissed'
let ghSignedIn = false
/** gh auth status, rechecked on focus until it passes. */
async function checkGh(): Promise<void> {
  if (ghSignedIn) return
  const gh = await ghPath()
  if (!gh) return
  ghSignedIn = await new Promise<boolean>(r => execFile(gh, ['auth', 'status'], { timeout: 10_000, windowsHide: true }, err => r(!err)))
  syncFirstRun()
}
/** Recomputed on every state change; set only when a step flips, so it never loops. */
function syncFirstRun(): void {
  const s = hub.get()
  const next = firstRunOf(s, ghSignedIn, store?.get<boolean>(FIRST_RUN_KEY) === true)
  if (JSON.stringify(next) !== JSON.stringify(s.firstRun)) hub.set({ firstRun: next })
}

/** Advanced mode for one project: on makes its .switchboard folder, kept out of git. */
async function setAdvanced(folder: string, on: boolean): Promise<string | undefined> {
  if (!hub.get().projects.some(p => p.path === folder)) return `${folder} is not in the project list`
  if (on) { try { keepSwitchboardDir(folder) } catch (err) { return `could not make ${folder}/.switchboard (${(err as Error).message})` } }
  const current = readSwitches()
  const { [folder]: _was, ...rest } = current.advancedMode ?? {}
  await saveSwitches({ ...current, advancedMode: on ? { ...rest, [folder]: true } : rest }, 'advancedMode')
  return undefined
}

/** Stage runs for Advanced mode projects, and model-learn escalations, into hub state. */
function refreshStages(chats: ChatRow[]): void {
  const on = Object.entries(hub.get().controls.switchboard.advancedMode ?? {}).filter(([, v]) => v).map(([p]) => p)
  const stages = Object.fromEntries(on.map(p => [p, readStages(p, chats.filter(c => c.cwd === p || c.cwd.startsWith(p + path.sep)).map(c => c.sessionId))]))
  hub.set({ stages, escalations: escalationsByProject(LEARN_FILE) })
}

/** Switchboard's own switches. Hooks live in Claude Code's settings; the rest in globalState. */
async function setSwitchboard(key: SwitchboardKey, value: boolean | number | string | null | undefined): Promise<string | undefined> {
  if (key === 'hooks') {
    configureCodexHooks(value === true)
    if (value === true) await configureClaudeHooks()
    else {
      const read = readSettingsFile(SETTINGS_PATH)
      if (!read.ok) return `Could not read ${SETTINGS_PATH}. Fix the file and try again`
      writeJsonAtomic(SETTINGS_PATH, removeSwitchboardHooks(read.settings))
    }
    readSettings()
    return
  }
  if (key === 'name') value = cleanName(value)
  const valid = key === 'mainAi' || key === 'nemotronModel' ? validAiSetting(key, value)
    : key === 'idleMinutes' ? value === null || [5, 15, 30, 60].includes(value as number) : key === 'pauseAt' || key === 'pauseAtFiveHour' ? (value === null && key === 'pauseAt') || (typeof value === 'number' && Number.isInteger(value) && value >= 50 && value <= 100) : key === 'codexModel' ? value === null || (CODEX_MODELS as readonly unknown[]).includes(value) : key === 'codexEffort' ? value === null || (CODEX_EFFORTS as readonly unknown[]).includes(value) : key === 'notices' ? (NOTICE_KINDS as readonly unknown[]).includes(value) : key === 'noticeSpot' ? (NOTICE_SPOTS as readonly unknown[]).includes(value) : key === 'phoneWhen' ? (PHONE_WHEN as readonly unknown[]).includes(value) : key === 'quietHours' ? value === null || !!quietSpan(value) : key === 'sentOff' ? typeof value === 'string' && /^[a-z,-]{0,400}$/.test(value) : key === 'claudeMode' || key === 'codexMode' ? value === 'bypass' || value === 'ask' || value === 'auto' : key === 'name' || typeof value === 'boolean'
  if (!valid) return `Switchboard cannot use that value for ${key}`
  if ((key === 'codexModel' || key === 'codexEffort' || key === 'mainAi' || key === 'nemotronModel' || key === 'quietHours') && value === null) value = undefined
  if (key === 'oneWindow') {
    if (process.platform !== 'darwin') return 'One window works only on a Mac'
    // Before one-window.json the kept value lived in this window's globalState; read it once, then drop it.
    saveKept(await setOneWindow(vscode.workspace.getConfiguration('window'), value === true, loadKept() ?? store?.get<TabKept>(TABS_KEY)))
    void store?.update(TABS_KEY, undefined)
    void vscode.window.showInformationMessage(`One window is ${value ? 'on' : 'off'}. Quit and reopen ${editor.name} for it to take effect.`)
  }
  await saveSwitches({ ...readSwitches(), [key]: value }, key)
}

function applySwitches(switchboard: SwitchboardControls, key?: SwitchboardKey): void {
  const controls = hub.get().controls, previous = controls.switchboard
  if (!key && JSON.stringify(previous) === JSON.stringify(switchboard)) return
  const changed = (k: SwitchboardKey) => key === k || previous[k] !== switchboard[k]
  const advanced = key === 'advancedMode' || JSON.stringify(previous.advancedMode) !== JSON.stringify(switchboard.advancedMode)
  hub.set({ controls: { ...controls, switchboard } })
  if (changed('statusBar')) applyStatusBar()
  if (changed('noticeSpot')) applyNoticeSpot()
  if (changed('smartModelSwitch') || changed('codexFirst') || changed('coderView') || advanced) saveCompany()
  if (advanced) refreshStages(hub.get().chats)
  if (changed('askClaude') || changed('claudeMode') || changed('askCodex') || changed('codexMode') || changed('codexModel') || changed('codexEffort')) applyAsk()
  if (changed('keepApp')) keepApp(switchboard.keepApp !== false)
  // Not in the other windows: one still on an older version would put its own rules back.
  if (key === 'syncRules') syncKit()
  if (changed('showBrowsers')) { const why = applyAgentBrowsers(switchboard.showBrowsers); if (why) log.warn(`Agent browsers: ${why}`) }
  // Turning it back on rewrites the note, so one deleted by hand comes back.
  if (key === 'accessNote' && switchboard.accessNote) { forgetAccessNote(); keepAccessNote() }
}

/** Writes remoteControlAtStartup; on, connects every live chat that is not connected yet. Off leaves connected chats alone. */
/** The switches as sync.ts carries them to other computers. */
export const syncedSwitches: Switches = {
  // From the store: another window may have changed one since this one started.
  read: () => store?.get<Record<string, unknown>>(CONTROLS_KEY) ?? {},
  refreshProjects: () => refreshProjects(),
  async apply(changed) {
    const switchboard = readSwitches()
    if (typeof changed.coderView === 'boolean') switchboard.coderView = changed.coderView
    if (isRecord(changed.advancedMode)) {
      // Kept whole: a project not on this computer yet must not drop out for the others.
      switchboard.advancedMode = changed.advancedMode as Record<string, boolean>
      for (const p of hub.get().projects) if (changed.advancedMode[p.path] === true) try { keepSwitchboardDir(p.path) } catch (err) { log.warn(`could not make ${p.path}/.switchboard:`, err) }
    }
    await saveSwitches(switchboard)
    for (const key of SWITCHBOARD_KEYS) if (key in changed) await setSwitchboard(key, changed[key] as boolean | number | string | null)
    saveCompany()
  },
}

export function setRemoteControl(on: boolean): string | undefined {
  const read = readSettingsFile(SETTINGS_PATH)
  if (!read.ok) return `could not read ${SETTINGS_PATH} (${read.error}), so it was left alone`
  if (on && codeModeOn(read.settings)) return 'Remote Control does not work in Code Mode; take CLAUDE_CODE_EXPERIMENTAL_CODE_MODE out of ~/.claude/settings.json first'
  writeJsonAtomic(SETTINGS_PATH, { ...read.settings, remoteControlAtStartup: on })
  const targets = on ? rcTargets(hub.get().chats) : []
  for (const id of targets) hub.queue(id, { kind: 'rc' })
  hub.set({ rc: { atStartup: on, requestedAt: on ? Date.now() : undefined } })
  log.info(`Remote Control at startup ${on ? 'on' : 'off'}; connecting ${targets.length} chat(s)`)
  return undefined
}

// Per chat, the idle spell already closed; a follow-up starts a new one that closes again.
const closed = new Map<string, number | undefined>()
/**
 * Research chats need no Approve: the Research window, which holds their terminals, closes each one left idle.
 * An approved chat closes at its last Stop; a missed one, or a reload before it, leaves it open and its worktree unmerged.
 */
export function closeLeftOpen(): void {
  const { chats, progress } = hub.get()
  for (const id of closed.keys()) if (!chats.some(c => c.sessionId === id && c.live)) closed.delete(id)
  const spell = (id: string) => chats.find(c => c.sessionId === id)?.updatedAt
  const left = chats.filter(({ sessionId: id }) => !closed.has(id) || closed.get(id) !== spell(id))
  if (isResearch(ownWorkspace())) for (const id of new Set(idleResearch(left, progress))) { closed.set(id, spell(id)); approveChat(id) }
  // One waiting on its usage reset would come back after it.
  const ours = (id: string) => !!tags.ourOf(id) && !hub.retryIds().includes(id)
  const mine = left.filter(c => c.live && ours(c.sessionId))
  if (!mine.length) return
  // Asked last, and the read is big, so once per spell whatever it says.
  const typed = (c: ChatRow, since: number) => { closed.set(c.sessionId, spell(c.sessionId)); return typedSince(transcriptOf(c), since) }
  // From the file: with no view open the hub's own list stays empty.
  for (const id of new Set(idleApproved(mine, progress, readArchive(), { ours, typed }))) closeApprovedChat(id)
}

/** Approve: History gets it with an approved stamp and its commit, then an idle chat exits and its Switchboard terminal closes. */
function approveChat(id: string): true | string {
  const s = hub.get(), chat = s.chats.find(c => c.sessionId === id), p = s.progress.find(x => x.sessionId === id)
  if (!chat && !p) return refuse('that chat is not listed')
  // The closing question is answered mid-turn; its final standup lands at the next Stop, which approves again.
  const report = p?.report ?? s.archive.find(a => a.sessionId === id)?.report
  recordArchive({ ...archiveRow(chat ?? p!, p?.startedAt), ...approvedFields(id, p?.commit), ...(report ? { report } : {}) })
  hub.set({ archive: readArchive() })
  hub.dropRetry(id)
  // The window that runs the chat keeps its resume.
  tellWindows({ kind: 'retry-drop', id })
  // The worktree's work goes into the checkout's branch once the chat ends (hub-panel-codex runs the queue), unless Ship turned that off for the repo.
  queueMergeBack(id, (chat ?? p!).cwd)
  void chatApproved(id, (chat ?? p!).cwd).catch(err => log.warn('Clearing the approved chat\'s missed rows failed:', err))
  // Mid-turn it keeps running; it shows in History and is closed by hand. A needs-you chat with a prompt waiting keeps running too; one with none closes.
  // waiting: the lead's turn ended and only background jobs or subagents keep it marked working.
  if (staysOpenOnApprove(p)) return true
  if (chat?.ai === 'codex') { closeCodexChat(id); return true }
  closeApprovedTerminals(id)
  return true
}

function queueMergeBack(id: string, cwd: string): void {
  const wt = worktreeFolder(cwd)
  if (wt && autoMergeOn(mainOf(wt))) mergeOnEnd.set(id, cwd)
}

function closeApprovedTerminals(id: string): void {
  closeChatTerminals(id, hub.get().chats.filter(c => c.sessionId === id && c.live && c.pid).map(c => c.pid), 'Could not close the approved chat; close its terminal by hand.')
}

/** Approve's close for a chat approved earlier, so its row keeps that time. The merge queue is lost on a reload. */
function closeApprovedChat(id: string): void {
  const chat = hub.get().chats.find(c => c.sessionId === id)
  if (chat) queueMergeBack(id, chat.cwd)
  closeApprovedTerminals(id)
}

function suspendIdleChat(id: string): void {
  const s = hub.get(), chat = s.chats.find(c => c.sessionId === id)
  if (!chat) return
  const p = s.progress.find(x => x.sessionId === id)
  recordArchive(archiveRow(chat, p?.startedAt, true))
  hub.set({ archive: readArchive() })
  closeChatTerminals(id, s.chats.filter(c => c.sessionId === id && c.live && c.pid).map(c => c.pid), 'Could not close the suspended chat; close its terminal by hand.')
}

function closeChatTerminals(id: string, pids: number[], warning: string): void {
  if (!pids.length) return
  hub.queue(id, { kind: 'close' })
  void closeApprovedRetry(pids, vscode.window.terminals, undefined, t => tags.ownerOf(t) === 'switchboard')
    .then(ok => { if (!ok) void vscode.window.showWarningMessage(warning) })
    .catch(err => log.warn('Closing the chat failed:', err))
}

const tellWindows = (body: { kind: string; id: string }) => { for (const w of readWindows()) if (w.pid !== process.pid) void postWindow(w, body) }

function snoozeEverywhere(id: string): void {
  hub.snooze(id)
  tellWindows({ kind: 'stuck-snooze', id })
}

/** Fix: a job or process is stopped first (stopStuck's checks), then the chat is told what happened and what to do. A string is why not. */
async function fixStuck(sessionId: string, id: string, auto = false): Promise<true | string> {
  const item = hub.get().stuck?.find(i => i.id === id && i.sessionId === sessionId)
  if (!item) return auto ? 'that item is gone' : refuse('that item is gone')
  const waits = hub.waitsOnUser(sessionId)
  if (waits) return auto ? `it waits on you for ${waits}` : refuse(`that chat waits on you for ${waits}; answer it first`)
  const stop = item.kind !== 'agent' && item.pid !== undefined
  if (stop) {
    const problem = await stopStuck(sessionId, id, openCodexFolders())
    if (problem) return auto ? problem : refuse(problem)
    setTimeout(() => { void checkStuck(true) }, STUCK.stopWaitMs + 1000)
  }
  const sent = await sendToChat(sessionId, fixText(item, Date.now(), stop, loops(hub.get().progress.find(p => p.sessionId === sessionId))))
  if (sent !== true) return sent
  // Nothing was stopped, so the item would sit there until the chat acts.
  if (!stop) snoozeEverywhere(id)
  log.info(`${auto ? 'Auto-fixed' : 'Fixed'} ${id}${stop ? ' (stopped)' : ''}`)
  return true
}

/** A prompt for a running chat: queued for its usage mod, or typed into Codex. */
function sendToChat(sessionId: string, message: string): true | string | Promise<true | string> {
  const text = message.trim().slice(0, 4000)
  const chat = hub.get().chats.find(c => c.sessionId === sessionId)
  if (!text || !chat) return refuse(text ? 'that chat is not running' : 'the message is empty')
  if (!chat.live) return refuse('that chat is not running')
  if (chat.ai === 'codex') return sendToCodex(chat, text).then(problem => (problem ? refuse(problem) : true))
  if (chat.container) { const problem = sendToContainer(chat, text); return problem ? refuse(problem) : true }
  if (!hub.takes(chat, false)) return refuse('that chat is not collecting messages (it is not running, or has no usage-meter mod); type in its terminal')
  hub.queue(chat.sessionId, { kind: 'prompt', text })
  return true
}

/** Stop: ends the chat's turn and its loop. The chat stays open and takes the next message. */
async function stopChat(m: { type: 'hub-stop'; sessionId: string; back?: boolean }): Promise<true | string> {
  const id = m.sessionId, chat = hub.get().chats.find(c => c.sessionId === id)
  if (!chat?.live) return refuse('that chat is not running')
  // A question or permission prompt on screen is still inside the turn.
  const p = hub.get().progress.find(p => p.sessionId === id), busy = chatWorking(id) || !!p?.waiting || (p?.state === 'needs-you' && chat.status === 'waiting')
  const typed = chat.ai === 'codex' || !!chat.container
  if (busy && !typed && hub.takes(chat, false) && !hub.stoppable.has(id)) return refuse('that chat runs an older kit, so Stop reaches it once it is reopened; press Esc in its terminal')
  // Between two rounds the chat is idle and its loop still on, so it would go on without a stop.
  const loop = loopOf(savedProfile(id)) === 'turn' ? undefined : await startLoop(id, { mode: 'turn', now: true })
  if (loop) return loop
  if (busy) {
    const t = typed ? escTerm(chat) : undefined
    if (typed ? !t : !hub.takes(chat, false)) {
      const sent = await sendHome(chat.cwd, m)
      return sent === true || refuse(sent || 'no window here reaches that chat; press Esc in its terminal')
    }
    if (t) {
      await escTurn(t)
      // Its rollout says when the turn is over; Esc may have closed a menu instead.
      for (let i = 0; i < 5 && hub.get().chats.find(c => c.sessionId === id)?.status === 'busy'; i++) { await refreshChats(); await new Promise(r => setTimeout(r, 1000)) }
      if (hub.get().chats.find(c => c.sessionId === id)?.status === 'busy') return refuse('that chat still works; press Esc in its terminal')
      hub.hook({ session_id: id, cwd: chat.cwd, hook_event_name: 'SwitchboardStopped' }, Date.now(), true)
    } else {
      const ended = await hub.stopTurn(id)
      if (!ended) return refuse(ended === undefined ? 'that chat did not answer; press Esc in its terminal' : 'that chat could not end its reply; press Esc in its terminal')
    }
  }
  // At rest it may still owe a resume at the end of a usage pause.
  else if (p?.state === 'idle') {
    if (typed) hub.hook({ session_id: id, cwd: chat.cwd, hook_event_name: 'SwitchboardStopped' }, Date.now(), true)
    else if (hub.takes(chat, false)) await hub.stopTurn(id)
  }
  if (m.back) for (const [folder, l] of Object.entries(hub.get().todos ?? {})) if (l.todo.some(i => i.chat === id)) await changeTodo(folder, d => putBack(d, id))
  return true
}

const CARD_LINK = 'Kenneth linked these in Switchboard'

// New chats from New chat that wait on others: sent once the chat runs and takes messages, which waitFor needs.
const pendingWaits = new Map<string, { on: string[]; at: number }>()
const MODELS_LOCK = path.join(os.homedir(), '.claude', 'switchboard', 'model-watch.lock')
/** The new model watch and the gear's Update models: probe the aliases; on a new model (or force) run Check health and start the Models update chat. */
async function updateModels(force: boolean, folder?: string): Promise<void> {
  // One window probes at a time; the rest see the written file and skip.
  const release = tryLock(MODELS_LOCK, 10 * 60_000)
  if (!release) { if (force) throw new Error('Another window is checking the models'); return }
  const was = hub.get().models ?? { busy: false, ids: {} }
  hub.set({ models: { ...was, busy: true } })
  try {
    const r = await watchModels(force)
    let note = r.run ? undefined : !allowed('models') ? SENT_OFF : r.seen ? 'No new model' : 'Could not reach Claude; tries again after the next Claude Code update'
    if (r.run) {
      hub.set({ health: { busy: true, results: hub.get().health?.results ?? [] } })
      void checkHealth(healthDeps(hub.get())).then(results => hub.set({ health: { busy: false, at: Date.now(), results } })).catch(() => hub.set({ health: { busy: false, results: [] } }))
      const folders = (vscode.workspace.workspaceFolders ?? []).map(f => f.uri.fsPath), projects = hub.get().projects
      const to = folder ?? (projects.find(p => folders.includes(p.path)) ?? projects[0])?.path
      const problem = to ? await newChat(to, updatePrompt(r.news, r.seen?.ids ?? {}), false, undefined) : 'No project to start the Models update chat in'
      note = problem ?? (r.news.length ? `Started the Models update: ${r.news.join('; ')}` : 'Started the Models update')
    }
    hub.set({ models: { ...(r.seen ?? was), busy: false, note } })
  } catch (err) {
    hub.set({ models: { ...was, busy: false, note: (err as Error).message } })
  } finally { release() }
}

// startChat is in hub-panel-codex.ts: to-do runs start through it too.
function startWaits(now = Date.now()): void {
  for (const [id, w] of pendingWaits) {
    if (now - w.at > START_GRACE_MS) { pendingWaits.delete(id); log.warn(`Chat ${id.slice(0, 8)} never started, so its waits were dropped`); continue }
    if (codexStarting(id, now) || !hub.get().chats.some(c => c.sessionId === id && c.live && c.takes)) continue
    pendingWaits.delete(id)
    for (const to of w.on) void Promise.resolve(waitFor(id, to)).then(r => { if (r !== true) log.warn(`Chat ${id.slice(0, 8)} could not wait on ${to.slice(0, 8)}: ${r}`) })
  }
}

/** A link made on the cards: recorded once the waiting chat has the message. */
function waitFor(from: string, to: string): true | string | Promise<true | string> {
  const target = hub.get().chats.find(c => c.sessionId === to)
  if (from === to) return refuse('a chat cannot wait on itself')
  if (!target?.live) return refuse('that chat is not running')
  const who = target.name ?? to
  if (waitsOn(hub.get().links, to, from)) return refuse(`${who} already waits on this chat, so both would wait forever`)
  // The id, not the name: two chats can share a name.
  const text = `Switchboard: Kenneth wants you to wait for ${who}. Call chats_wait with chats ["${to}"] and reason "${CARD_LINK}". When it finishes clean, continue on your own; otherwise stop and ask Kenneth.`
  const record = (r: true | string) => { if (r === true) hub.link({ from, to: [to], reason: CARD_LINK, auto: false, since: Date.now() }); return r }
  const sent = sendToChat(from, text)
  return typeof sent === 'object' ? sent.then(record) : record(sent)
}

/** Handles the panel's hub messages; false for anything else, a string for why it was refused. */
export function handleHubMessage(m: WebviewToExtensionMessage): HubReply {
  try {
    const result = dispatch(m)
    if (!(result instanceof Promise)) return result
    const answer = result.catch(failed)
    // A modal can outlast the relay's two minutes.
    const waiting = m.type === 'hub-setup' ? 'Finish Set up in the editor window'
      : m.type === 'hub-dev-stop' ? 'Check the stop prompt in the editor window'
      : m.type === 'hub-keys-send' || m.type === 'hub-keys-take' ? 'Finish moving the keys in the editor window'
      : m.type === 'hub-web' ? 'The browser app is still starting. Check Phone in the editor window' : undefined
    if (!waiting) return answer
    return Promise.race([answer, new Promise<string>(done => { setTimeout(done, 105_000, waiting).unref() })])
  } catch (err) { return failed(err) }
}

function dispatch(m: WebviewToExtensionMessage): HubReply {
  const taken = sweepHandle(m) ?? devHandle(m) ?? signInsHandle(m) ?? syncHandle(m)
  if (taken !== undefined) return taken
  switch (m.type) {
    case 'hub-send':
      touch()
      // Claude Code saves a chat's /effort as the default for new chats; this one is for the chat only.
      if (m.text.startsWith('/effort ')) keepEffortDefault(SETTINGS_PATH)
      return sendToChat(m.sessionId, m.text)
    case 'hub-stop':
      touch()
      return stopChat(m)
    case 'hub-answer': {
      const chat = hub.get().chats.find(c => c.sessionId === m.sessionId)
      const ask = hub.get().progress.find(p => p.sessionId === m.sessionId)?.ask
      // The ask tool's question takes its answer over the hub, wherever the chat runs.
      if (ask?.via === 'hub' && ask.id === m.askId) {
        const problem = choiceProblem(ask, m.choice)
        if (problem) return refuse(problem)
        if (!answerQuestion(ask.id, m.choice)) return refuse('that prompt is already answered or gone')
        hub.answered(m.sessionId, ask.id)
        return true
      }
      // A Codex row's live only means a recent rollout write; answerInCodex checks its terminal.
      if (!chat || (!chat.live && chat.ai !== 'codex')) return refuse('answer that chat in its terminal')
      if (!ask || ask.id !== m.askId) return refuse('that prompt is already answered or gone')
      const keys = askKeys(ask, m.choice)
      if (typeof keys === 'string') return refuse(keys)
      const claim = () => {
        if (hub.get().progress.find(p => p.sessionId === chat.sessionId)?.ask?.id !== ask.id) return false
        // Esc on Codex's approval ends its turn, and no hook follows.
        if (ask.codex && keys[0] === '\x1b') hub.hook({ session_id: chat.sessionId, cwd: chat.cwd, hook_event_name: 'Stop' }, Date.now(), true)
        else hub.answered(chat.sessionId, ask.id)
        return true
      }
      if (chat.ai === 'codex') return ask.codex
        ? answerInCodex(chat.sessionId, keys, claim).then(problem => problem ? refuse(problem) : true)
        : refuse('answer that chat in its terminal')
      const type = () => answerInTerminal(chat.pid, keys, claim).then(problem => (problem ? refuse(problem) : true))
      // A card read off the screen types only while that same dialog still shows.
      if (!ask.id.startsWith('screen_')) return type()
      return liveScreen(chat.sessionId).catch(() => undefined).then(snap => stillShown(ask, snap?.text) ? type() : refuse('that prompt is no longer on its screen; answer in its terminal'))
    }
    case 'hub-rc': {
      if (m.sessionId) {
        // The chat's rc command toggles, so a chat already in the asked state is left alone.
        const row = hub.get().chats.find(x => x.sessionId === m.sessionId)
        if (!(row && !!row.bridgeId === m.on)) hub.queue(m.sessionId, { kind: 'rc' })
        return true
      }
      const problem = setRemoteControl(m.on)
      return problem ? refuse(`Remote Control ${problem}`) : true
    }
    case 'hub-rc-server': {
      return rcServer(m.folder, m.on).then(problem => {
        setTimeout(refreshHub, 800)
        return problem ? refuse(problem) : true
      })
    }
    case 'hub-open-url':
      return openPage(m.url).then(reply)
    case 'hub-update-check':
      return Promise.resolve(vscode.commands.executeCommand('agentVisualizer.checkForUpdates', true)).then(() => true)
    case 'hub-update-reload':
      if (hub.get().update?.state !== 'installed') return refuse('Check for and install an update before reloading.')
      return Promise.resolve(vscode.commands.executeCommand('workbench.action.reloadWindow')).then(() => true)
    case 'hub-old-versions':
      return showOldVersions(true).then(() => true)
    case 'hub-mirofish-report': {
      // A saved report opens as a Markdown preview; the id names a file in the reports folder only.
      const file = savedReports().find(r => r.simId === m.simId)?.file
      if (!file) return refuse('That MiroFish report is not saved.')
      return Promise.resolve(vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.file(file))).then(() => true)
    }
    case 'hub-live-dismiss':
      hub.dismissLive(m.kind, m.id)
      return true
    case 'hub-smart-set':
      try {
        const settings = applySmartSet(readSmartSettings(), m)
        writeSmartSettings(settings)
        hub.set({ smart: { ...(hub.get().smart ?? { picks: [], rates: [] }), settings } })
        return true
      } catch (err) { return refuse((err as Error).message) }
    case 'hub-test-profile':
      try { hub.set({ testLab: saveProfile(m.profile) }); return true } catch (err) { return refuse((err as Error).message) }
    case 'hub-test-local':
      try { hub.set({ testLab: saveLocalOnly(m.on) }); return true } catch (err) { return refuse((err as Error).message) }
    case 'hub-test-profile-delete':
      try { hub.set({ testLab: deleteProfile(m.project) }); return true } catch (err) { return refuse((err as Error).message) }
    case 'hub-test-pick':
      try { hub.set({ testLab: recordPick(m.run, m.picked) }); return true } catch (err) { return refuse((err as Error).message) }
    case 'hub-deploy':
    case 'hub-deploy-auto':
      return deployCommand(hub.get().deploys ?? [], m)
        .finally(() => hub.set({ deploys: readDeploys(hub.get().projects) }))
        .then(() => true, err => refuse((err as Error).message))
    case 'hub-test-run':
      if (m.tool === 'crowd' && m.options.length < 2) return refuse('A crowd test needs 2 to 4 options.')
      {
        const missing = runMissing(m.tool)
        if (missing) return refuse(missing)
        const start = () => { sendRun(m, localOnly(), keyEnv(keyStore(), process.env)); hub.set({ testRuns: readRuns() }) }
        try { if (!holdForLoad('Test run', () => { try { start() } catch (err) { log.warn('Held test run failed:', err) } })) start(); return true } catch (err) { return refuse((err as Error).message) }
      }
    case 'hub-test-stop':
      try { stopRun(m.id); hub.set({ testRuns: readRuns() }); return true } catch (err) { return refuse((err as Error).message) }
    case 'hub-research-dismiss':
      dismissOffer(hub, m.sessionId)
      return true
    case 'hub-research-reveal':
      return Promise.resolve(vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(locateResearch(LIBRARY, m.id)))).then(() => true)
    case 'hub-research-ask': {
      const question = m.text.trim()
      if (!question || question.length > 2000) return refuse('Ask more needs a question under 2000 characters')
      try {
        const item = listResearch(LIBRARY).find(x => x.id === m.id)
        if (!item) return refuse('that report is not saved')
        addResearchAsk(LIBRARY, m.id, question)
        const text = `/deep-research ${question}\n[adds to research: ${m.id}]\nThis follows up the saved report at ${path.join(LIBRARY, m.id)}, titled "${item.question}". Read it first; do not repeat what it covers. Report only what is new, with its own Sources section. If something changes an earlier statement, say so on a line starting "Changes the earlier report:". Do not edit the file; Switchboard adds the report to it.`
        const chat = { type: 'hub-new-chat', path: RESEARCH_ROOT, text, remote: hub.get().rc.atStartup, research: true } as const
        return Promise.resolve(handleHubMessage(chat)).then(result => {
          if (result !== true) cancelResearchAsk(LIBRARY, m.id, question)
          return result
        })
      } catch (err) { return refuse((err as Error).message) }
    }
    case 'hub-research-folder':
      try {
        if (m.op === 'add') addFolder(LIBRARY, m.name)
        else if (m.op === 'rename') renameFolder(LIBRARY, m.name, m.to ?? '')
        else deleteFolder(LIBRARY, m.name)
        hub.set(researchState(LIBRARY))
      } catch (err) { return refuse((err as Error).message) }
      return true
    case 'hub-research-move':
      try { moveResearch(LIBRARY, m.ids, m.folder); hub.set(researchState(LIBRARY)) } catch (err) { return refuse((err as Error).message) }
      return true
    case 'hub-research-organize': {
      if (m.op === 'auto-on' || m.op === 'auto-off') { setAutoResearch(LIBRARY, m.op === 'auto-on'); hub.set(researchState(LIBRARY)); return true }
      if (m.op === 'undo') { undoOrganize(LIBRARY); hub.set(researchState(LIBRARY)); return true }
      if (!beginOrganizeResearch(LIBRARY)) return refuse('research is already being organized')
      hub.set(researchState(LIBRARY))
      void (async () => {
        try {
          const state = researchState(LIBRARY), rows = toOrganize(state, m.op === 'all', isLocalChat)
          if (!rows.length) {
            finishOrganizeResearch(LIBRARY)
            hub.set(researchState(LIBRARY))
            return
          }
          const raw = await quickAsk({ kind: 'research' })(organizePrompt(state, rows), 60_000)
          const { assignments, created } = parseOrganizeReply(raw, rows, state.researchFolders.names)
          if (!Object.keys(assignments).length) {
            finishOrganizeResearch(LIBRARY, FAILED_ORGANIZE)
            hub.set(researchState(LIBRARY))
            return
          }
          const moved = organizeResearch(LIBRARY, assignments, created)
          finishOrganizeResearch(LIBRARY, moved ? undefined : FAILED_ORGANIZE)
          hub.set(researchState(LIBRARY))
        } catch {
          finishOrganizeResearch(LIBRARY, FAILED_ORGANIZE)
          hub.set(researchState(LIBRARY))
        }
      })()
      return true
    }
    case 'hub-research-pdf':
      try {
        if (!listResearch(LIBRARY).find(x => x.id === m.id)?.pdfs?.includes(m.file)) return refuse('That PDF is not pinned to this report')
        // a local file, so not the Chrome pick web links take
        return new Promise<boolean | string>(done => {
          execFile(process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open', [m.file], err => done(err ? failed(err) : true))
        })
      } catch (err) { return refuse((err as Error).message) }
    case 'hub-research-seen':
    case 'hub-research-archive':
    case 'hub-research-delete': {
      try {
        if (m.type === 'hub-research-seen') markSeen(LIBRARY, m.id)
        else if (m.type === 'hub-research-archive') archiveResearch(LIBRARY, m.id, m.on)
        else deleteResearch(LIBRARY, m.id)
        hub.set(researchState(LIBRARY))
      } catch (err) { return refuse((err as Error).message) }
      return true
    }
    case 'hub-adjust-apply': {
      const starts = applyStarts(m.report, m.keys, hub.get().projects.map(p => p.path))
      return Promise.all(starts.map(handleHubMessage)).then(results => results.find(r => r !== true) ?? true)
    }
    case 'hub-adjust-undo':
      return runUndo(m.id, m.force).then(async problem => {
        hub.set({ adjust: { ...await readAdjust(), said: problem ? { id: m.id, text: problem } : undefined } })
        return problem ? refuse(problem) : true
      })
    case 'hub-adjust-skip':
      try { skipAction(ADJUSTMENTS, m.report, m.key, m.back) } catch (err) { return refuse((err as Error).message) }
      return readAdjust().then(a => { hub.set({ adjust: { ...a, said: hub.get().adjust?.said } }); return true })
    case 'hub-mirofish-open':
      return mirofishPage(m.simId).then(r => 'url' in r ? openPage(r.url).then(reply) : refuse(r.problem), err => refuse(`Could not open MiroFish: ${(err as Error).message}`))
    case 'hub-web':
      // Starts the browser app (the vsix's copy, else the switchboard checkout's) when it is not running, with --lan for Phone; phone only wants the QR link.
      return ensureWeb(APP_REPO, m.phone === true, { bundle: path.join(extensionPath, 'dist', 'app', 'app.js'), version: extensionVersion, rebuilds: installedBuild }).then(async r => {
        if ('problem' in r) return refuse(r.problem)
        hub.set({ webUrl: r.url, phoneUrls: await phoneUrls(r.url) })
        keepAccessNote()
        return m.phone ? true : openPage(r.url).then(reply)
      })
    case 'hub-setting':
      return writeSetting(m.key, m.value)
    case 'hub-switchboard':
      return setSwitchboard(m.key, m.value).then(reply)
    case 'hub-sent-switch':
      return setSwitchboard('sentOff', withSwitch(readSwitches().sentOff, m.kind, m.on)).then(reply)
    case 'hub-sent-list':
    case 'hub-sent-text':
    case 'hub-sent-clear':
      return answerSent(m).then(r => { posters.send({ type: 'hub-sent-result', reqId: m.reqId, ...r }); return true })
    case 'hub-advanced':
      return setAdvanced(m.path, m.on).then(reply)
    case 'hub-coder-view':
      return Promise.resolve(saveSwitches({ ...readSwitches(), coderView: m.on }, 'coderView')).then(() => true)
    case 'hub-first-run':
      return Promise.resolve(store?.update(FIRST_RUN_KEY, m.dismissed).then(syncFirstRun)).then(() => true)
    case 'hub-news-read':
    case 'hub-news-clear':
      if (m.type === 'hub-news-read') markNews(m.ids, m.upTo, m.unread)
      else clearNews(m.ids, m.upTo, m.back)
      hub.set({ news: readNews() })
      return true
    case 'hub-news-later': {
      const problem = putOff(hub.get(), m.id, m.until)
      if (problem) return refuse(problem)
      hub.set({ news: readNews(), later: readLater() })
      return true
    }
    case 'hub-loop-seen':
      updateLoopEnd({ id: m.id, seen: true })
      hub.set({ loopEnds: readLoopEnds() })
      return true
    case 'hub-loop-review':
      reviewItem(m.id, m.n, m.review)
      hub.set({ loopEnds: readLoopEnds() })
      return true
    case 'hub-stage': {
      if (!hub.get().projects.some(p => p.path === m.path)) return refuse(`${m.path} is not in the project list`)
      if (hub.get().controls.switchboard.advancedMode?.[m.path] !== true) return refuse(`Advanced mode is off for ${m.path}`)
      let problem: string | undefined
      try { problem = setStageStatus(m.path, m.run, m.n, m.status) } catch (err) { problem = `stage not saved (${(err as Error).message})` }
      if (problem) return refuse(problem)
      refreshStages(hub.get().chats)
      return true
    }
    case 'hub-escalation-reset':
      try { resetEscalations(LEARN_FILE, m.project, m.role, m.files) } catch (err) { return refuse(`model-learn.json not written (${(err as Error).message})`) }
      refreshStages(hub.get().chats)
      return true
    case 'hub-compact':
      hub.queue(m.sessionId, { kind: 'compact' })
      return true
    case 'hub-pause':
      if (m.ai === 'codex') hub.endCodexPause(m.action === 'resume')
      else hub.endPause(m.action === 'resume')
      return true
    case 'hub-keep': {
      // onFull is taken from older clients and ignored: a full chat always continues fresh.
      if (m.freshBranch === undefined) return true
      const saved = store?.update(KEEP_KEY, { freshBranch: m.freshBranch })
      hub.set({ keep: { ...hub.get().keep, freshBranch: m.freshBranch } })
      return Promise.resolve(saved).then(() => true)
    }
    case 'hub-new-chat': {
      // A window opened for a new repo can get this before its own project scan lists the folder.
      // Research chats start in the Research folder's own window, so its watcher follows them and its tab sits beside the projects.
      const home = () => chatProject(m.path, hub.get().projects)
      // A Claude chat's id is picked in startChat so its waits and group can find it; a new Codex chat's id is only known once it runs.
      const made = m.repo ? startInNewRepo(m.repo, m)
        : (hub.get().projects.some(p => p.path === home()) ? Promise.resolve() : refreshProjects().catch(() => undefined)).then(() => inHome(m.research ? RESEARCH_ROOT : home(), m)).then(sent => sent === true ? undefined : sent || startChat(m.path, m))
      // Never a blank reason: another window reads that as "not mine" and starts the chat too.
      const answer = made.then(problem => problem ? refuse(problem) : true, err => refuse((err as Error).message || String(err)))
      return Promise.race([answer, new Promise<boolean>(done => { setTimeout(done, NEW_CHAT_MS, true).unref() })])
    }
    case 'hub-idea':
      writeIdeas(applyIdea(readIdeas(), m))
      hub.set({ ideas: shownIdeas(hub.get().projects) })
      return true
    case 'hub-ideas-check':
      void checkIdeas(claudeUsage)
      return true
    case 'hub-tidy':
      return tidyMessage(m.text, quickAsk({ kind: 'tidy' }), hub.get().projects.map(p => p.name)).then(r => { posters.send({ type: 'hub-tidy-result', reqId: m.reqId, ...r }); return true })
    case 'hub-vocab':
      learnWord(m.word, m.means)
      return true
    case 'hub-split':
      return splitAsks(m.text, quickAsk({ kind: 'split', project: projectName(m.path) })).then(asks => { posters.send({ type: 'hub-split-result', reqId: m.reqId, asks }); return true })
    case 'hub-pick-tools': {
      if (m.path && !hub.get().projects.some(p => p.path === m.path)) return refuse(`${m.path} is not in the project list`)
      // The set no longer depends on the goal, so an empty one is fine.
      return pickTools(m.text.trim().slice(0, 2000), m.path).then(() => true)
    }
    case 'hub-tool-precedence': {
      const precedence = setPrecedence(m.name, m.value)
      const tools = hub.get().tools
      if (tools) hub.set({ tools: { ...tools, precedence } })
      return true
    }
    case 'hub-chat-tools':
      return saveChatTools(m.sessionId, m.tools).then(reply, err => refuse(`could not save the chat's tools (${(err as Error).message})`))
    case 'hub-loop':
      return startLoop(m.sessionId, m.loop).then(problem => problem ?? true)
    case 'hub-budget':
      return setBudget(m.sessionId, m).then(() => true, err => refuse(`could not set the budget (${(err as Error).message})`))
    case 'hub-refine':
      return sendToChat(m.sessionId, REFINE_TEXT)
    case 'hub-snapshots':
    case 'hub-snapshot-restore':
      try {
        const undone = m.type === 'hub-snapshot-restore' ? restoreSnapshot(m.id) : undefined
        const skipped = undone?.skipped ?? []
        // The undo's own "before" snapshot carries the skipped paths so the list can say so inline.
        hub.set({ snapshots: listSnapshots().map(s => (undone && skipped.length && s.id === undone.id ? { ...s, skipped } : s)) })
        if (skipped.length) return refuse(`Undo skipped ${skipped.length} file${skipped.length === 1 ? '' : 's'} outside your home folder: ${skipped.map(p => p.replace(/ \(outside home\)$/, '')).join(', ')}`)
      } catch (err) { return refuse((err as Error).message) }
      return true
    case 'hub-health':
    case 'hub-health-fix': {
      const was = hub.get().health
      if (was?.busy) return refuse('a health check is already running')
      hub.set({ health: { busy: true, results: was?.results ?? [], ...(was?.at ? { at: was.at } : {}) } })
      const deps = healthDeps(hub.get())
      const job = (m.type === 'hub-health' ? checkHealth(deps) : fixHealth(m.ids ?? [], deps))
        .then(results => hub.set({ health: { busy: false, at: Date.now(), results } }))
        .catch(err => {
          const prior = was?.results.filter(r => r.id !== 'error') ?? []
          hub.set({ health: { busy: false, results: [{ id: 'error', label: 'Health check failed', status: 'fail', detail: err.message, fixable: false }, ...prior] } })
          throw err
        })
      return m.type === 'hub-health-fix' ? started(job) : job.then(() => true)
    }
    case 'hub-models-update':
      return started(updateModels(true, m.path))
    case 'hub-pipeline-save':
    case 'hub-pipelines':
    case 'hub-pipeline-seed':
      if (m.type !== 'hub-pipelines' && !hub.get().projects.some(p => p.path === m.path)) return refuse(`${m.path} is not in the project list`)
      try {
        if (m.type === 'hub-pipeline-save') savePipeline(m.path, m.run, m.name)
        else if (m.type === 'hub-pipeline-seed') seedPipeline(m.slug, m.path, m.run)
        hub.set({ pipelines: listPipelines() })
      } catch (err) { return refuse((err as Error).message) }
      return true
    case 'hub-trend':
      try { hub.set({ trend: dailyTrend() }) } catch (err) { return refuse((err as Error).message) }
      return true
    case 'hub-focus-chat': {
      const raise = () => { if (m.raise) void vscode.commands.executeCommand(TAB_COMMANDS.show) }
      if (focusChat(m.sessionId)) { raise(); return true }
      const s = hub.get(), chat = s.chats.find(c => c.sessionId === m.sessionId && c.live) ?? s.chats.find(c => c.sessionId === m.sessionId)
      const gone = () => {
        // No process (killed with no SessionEnd), never listed or deleted: an ended row takes it off the board; resuming it brings it back.
        const row = goneRow(s, m.sessionId)
        if (row) recordArchive(row)
        hub.set({ archive: readArchive() })
        return refuse('that chat is no longer running, so it moved to History')
      }
      // Running, or a Codex chat (live only means its rollout moved lately): a terminal here by pid, else the window that holds its folder.
      if (!chat?.live && chat?.ai !== 'codex') return gone()
      return (chat.pid ? chatTerminal(chat.pid, vscode.window.terminals) : Promise.resolve(undefined)).then(async t => {
        if (t) { t.show(); raise(); return true }
        const sent = await sendHome(chat.cwd, m)
        if (sent) return sent
        // A quiet Codex rollout may still sit open in an unmatched terminal, with no pid to prove it ended: warn, never archive.
        return chat.pid ? refuse(`that chat runs outside this ${editor.name} window`) : refuse('no terminal here holds that Codex chat; archive it from its menu if it has ended')
      })
    }
    case 'hub-open-chat':
      openChat(m.sessionId, true)
      return true
    case 'hub-terminal': {
      const problem = terminalAction(m.id, m.act)
      return reply(problem)
    }
    case 'hub-star': {
      const s = hub.get()
      const chat = s.chats.find(c => c.sessionId === m.sessionId) ?? s.starred.find(c => c.sessionId === m.sessionId)
      saveStar({ sessionId: m.sessionId, ai: m.ai, nemotron: chat && 'nemotron' in chat ? chat.nemotron : undefined, name: chat?.name ?? m.sessionId.slice(0, 8), cwd: chat?.cwd ?? '' }, m.on)
      refreshHub()
      return true
    }
    case 'hub-open-note':
      return openNote(m.sessionId).then(reply)
    case 'hub-resume': {
      const s = hub.get()
      // A reload can drop a cut-off chat from every list; its transcript still names the folder.
      const cwd = [...s.chats, ...s.starred, ...s.archive].find(c => c.sessionId === m.sessionId)?.cwd ?? cwdFromTranscript(path.join(os.homedir(), '.claude', 'projects'), m.sessionId)
      return inHome(cwd, m).then(sent => sent === true ? undefined : sent || resumeChat(m.sessionId, m.ai, undefined, cwd)).then(problem => {
        if (problem) return refuse(problem)
        // Back among the live chats: History stops hiding it. The home window may have done it already.
        removeArchive(m.sessionId)
        hub.set({ archive: readArchive() })
        return true
      })
    }
    case 'hub-archive': {
      const s = hub.get(), chat = s.chats.find(c => c.sessionId === m.sessionId)
      if (!chat) return refuse('that chat is not listed')
      recordArchive(archiveRow(chat, s.progress.find(p => p.sessionId === m.sessionId)?.startedAt))
      hub.set({ archive: readArchive() })
      return true
    }
    case 'hub-approve': {
      const why = approveRefusal(hub.get().progress.find(p => p.sessionId === m.sessionId))
      return why ? refuse(why) : approveChat(m.sessionId)
    }
    case 'hub-unarchive':
      removeArchive(m.sessionId)
      hub.set({ archive: readArchive() })
      return true
    case 'hub-changes':
      watched = m.sessionId
      return refreshChanges().then(() => true)
    case 'hub-git':
      return runGit(m)
    case 'hub-auto-merge':
      if (!hub.get().ship?.some(r => r.id === m.repo)) return refuse('that repo is not listed')
      try { setAutoMerge(m.repo, m.on) } catch (err) { return refuse(`could not save the switch (${(err as Error).message})`) }
      hub.set({ ship: hub.get().ship!.map(r => (r.id === m.repo ? { ...r, auto: m.on } : r)) })
      return true
    case 'hub-harden':
      return runHarden(m.sessionId)
    case 'hub-draft-commit':
      return runDraft(m.sessionId)
    case 'hub-open-diff':
      return openDiff(m.sessionId, m.file).then(reply)
    case 'hub-open-file':
      return openFile(m.root, m.file, m.line).then(problem => problem ? refuse(problem) : true, err => refuse((err as Error).message))
    case 'hub-search': {
      const q = m.q.trim().slice(0, 100)
      hub.set({ search: q ? { q, hits: searchNotes(hub.get().archive, q) } : null })
      return true
    }
    case 'hub-jarvis': {
      const q = m.q.trim()
      if (!q) { hub.set({ jarvis: null }); return true }
      const reply = askJarvis(q)
      if (m.voice) voice?.answer(reply)
      return true
    }
    case 'hub-voice':
      voice?.toggle(m.on)
      return true
    case 'hub-kit-export': {
      const problem = exportKit(REPO_ROOTS[0])
      return problem ? refuse(problem) : true
    }
    case 'hub-setup':
      syncKit(true)
      return runSetup(extensionPath, m.noKey).then(t => t ? true : refuse('Set up cancelled'), err => refuse(`Set up failed (${(err as Error).message})`))
    case 'hub-rules-sync':
      syncKit(true)
      return true
    case 'hub-role-model': {
      const problem = setRoleModel(path.join(os.homedir(), '.claude', 'agents'), m.role, m.model)
      if (problem) return refuse(problem)
      return installed().then(i => { hub.set({ installed: i }); return true })
    }
    case 'hub-role-codex': {
      const problem = setRoleCodex(path.join(os.homedir(), '.claude', 'agents'), m.role, m.model, m.effort)
      if (problem) return refuse(problem)
      return installed().then(i => { hub.set({ installed: i }); return true })
    }
    case 'hub-hand-to': {
      const s = hub.get()
      const chat = s.chats.find(c => c.sessionId === m.sessionId)
      if (!chat) return refuse('That chat is no longer in the list')
      // newChat wants a listed project; a chat in a subfolder goes to the deepest one holding it.
      const proj = s.projects.filter(p => chat.cwd === p.path || chat.cwd.startsWith(p.path + path.sep)).sort((a, b) => b.path.length - a.path.length)[0]
      if (!proj) return refuse(`${chat.cwd} is not in the project list`)
      const from = chat.nemotron ? 'nemotron' : chat.ai ?? 'claude'
      const p = s.progress.find(x => x.sessionId === m.sessionId)
      const note = crossNote({ from, project: proj.name, cwd: chat.cwd, asked: p?.asked ?? (chat.name ? [chat.name] : undefined), done: p?.report?.done, tools: p?.tools })
      return newChat(proj.path, note, false, undefined, from === 'claude' ? 'codex' : 'claude').then(reply)
    }
    case 'hub-ai-login':
      return signInTerminal(m.ai, refreshHub) || refuse(`${AIS[m.ai]?.name ?? m.ai} has no sign-in command`)
    case 'hub-handoff':
      hub.handoffNow(m.sessionId)
      return true
    case 'hub-spend':
      setSpend(m.key, m.mode, m.monthlyUsd)
      hub.set({ spend: readSpend() })
      return true
    case 'hub-learn':
      return decideLearn(m.id, m.ok).then(reply)
    case 'hub-summary':
      return started(showSummary(m.sessionId, m.refresh))
    case 'hub-window-tab': {
      if (!hub.get().windowTabs?.live) return refuse(`One window is off: turn it on in Settings, then quit and reopen ${editor.name}`)
      const t = tabTargets(readWindows(), process.pid, m.op, m.workspace)
      if (!t.here && !t.send.length) return refuse(`No open window for ${m.workspace ?? 'that'}`)
      const sent = t.send.map(w => postWindow(w, { kind: 'window-tab', command: TAB_COMMANDS[m.op] }))
      if (t.here) sent.push(Promise.resolve(vscode.commands.executeCommand(TAB_COMMANDS[m.op])).then(() => true))
      return Promise.all(sent).then(results => results.every(Boolean) || refuse('an editor window did not answer'))
    }
    case 'hub-awake':
      return setAwake(m.on).then(problem => {
        if (problem) return refuse(problem)
        hub.set({ awake: m.on })
        return true
      })
    case 'hub-device':
      return answerDevice(m.id, m.allow)
    case 'hub-devices-out':
      newSecret(SECRET_FILE)
      dropSubscriptions()
      return phoneUrls(hub.get().webUrl).then(urls => { hub.set({ phoneUrls: urls }); keepAccessNote(); return true })
    case 'hub-stuck-stop':
      return stopStuck(m.sessionId, m.id, openCodexFolders()).then(problem => {
        if (problem) return refuse(problem)
        // Past the SIGKILL step, so the item goes once its process has.
        setTimeout(() => {
          const macLoad = withoutRun(hub.get().macLoad, m.id, alive)
          if (macLoad) hub.set({ macLoad })
          void checkStuck(true)
        }, STUCK.stopWaitMs + 1000)
        return true
      })
    case 'hub-stuck-dismiss':
      snoozeEverywhere(m.id)
      return true
    case 'hub-stuck-fix':
      return fixStuck(m.sessionId, m.id)
    case 'hub-wait-for':
      return waitFor(m.from, m.to)
    case 'hub-unlink':
      hub.unlink(m.from, [m.to])
      return true
    case 'hub-todo-add':
    case 'hub-todo-edit':
    case 'hub-todo-answer':
    case 'hub-todo-remove':
    case 'hub-todo-restore':
    case 'hub-todo-accept':
    case 'hub-todo-dismiss':
    case 'hub-todo-move':
    case 'hub-todo-run':
    case 'hub-todo-sync':
    case 'hub-todo-only':
    case 'hub-todo-pilot':
    case 'hub-todo-when':
    case 'hub-todo-sort':
    case 'hub-todo-organize':
    case 'hub-todo-organize-undo':
    case 'hub-todo-check':
    case 'hub-todo-clean':
    case 'hub-todo-go':
    case 'hub-todo-replace':
      return todoCommand(m)
    default:
      return false
  }
}

// Devices asking in through the browser app's sign-in page. Every window lists them in its panel;
// the prompt shows in the focused window, or in the next one to get focus, so a background window stays quiet.
const ASK_MS = 2 * 60_000
const asking = new Map<string, DeviceAsk & { port: number; at: number; shown?: boolean }>()

function listDevices(): void {
  for (const [id, d] of asking) if (Date.now() - d.at >= ASK_MS) asking.delete(id)
  hub.set({ devices: [...asking.values()].map(({ id, ip, ua, network }) => ({ id, ip, ua, network })) })
}

function promptDevices(): void {
  if (!vscode.window.state.focused) return
  listDevices()
  for (const d of asking.values()) {
    if (d.shown) continue
    d.shown = true
    void vscode.window.showInformationMessage(`A device wants to open Switchboard: ${d.ua} at ${d.ip} (${d.network})`, 'Allow', 'Deny')
      .then(pick => { if (pick) void answerDevice(d.id, pick === 'Allow') })
  }
}

/** Tells the browser app on loopback; it checks the token against the window files. */
async function answerDevice(id: string, allow: boolean): Promise<boolean | string> {
  const d = asking.get(id)
  if (!d) return refuse('that device was already answered, or gave up')
  asking.delete(id)
  listDevices()
  try {
    const r = await postLocal(d.port, '/device/answer', { id, allow, token: hub.token }, 3000)
    return r.ok || refuse(r.status === 409 ? 'that device was already answered, or gave up' : 'the browser app did not take the answer')
  } catch { return refuse('the browser app is not answering') }
}

// Dev terminals this window started and the tailscale serve each got, by terminal name; turned off when either ends.

/** A chat opens in the window that has its folder open, so each project's chats stay in its own window.
 * False when that is this window, no window holds the folder, or it did not take the command; a string when it refused. */
const inHome = async (folder: string | undefined, m: { type: string }) => {
  let sent = folder ? await sendHome(folder, m) : false
  // No window has the project: open one for it rather than start the chat in this other project's window.
  // Listed projects only: a resume of a chat in /tmp or home stays here.
  if (!sent && folder && hub.get().projects.some(p => p.path === folder) && needsWindow(readWindows(), folder)) {
    void vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(folder), { forceNewWindow: true })
    sent = await sendHome(folder, m, process.pid, undefined, 500, NEW_WINDOW_MS)
  }
  if (sent === true) vscode.window.setStatusBarMessage(`Switchboard: opened in the ${projectName(folder!)} window`, 5000)
  return sent
}

// SessionStart ids not yet prompted, in the window that owns the chat (hooks never mirror here).
const unprompted = new Set<string>()

/** Switches a chat's loop and sends it the loop's own text. */
async function startLoop(sessionId: string, loop: LoopPick): Promise<void | string> {
  const chat = hub.get().chats.find(c => c.sessionId === sessionId)
  try {
    const was = loopOf(savedProfile(sessionId)), working = chatWorking(sessionId)
    const reach = !!chat?.live && (chat.ai === 'codex' ? codexTied(sessionId) : hub.takes(chat, false))
    // Out of a loop, a chat is told to finish. Another window may hold it, and can tell it.
    const ends = !loop.now && ['goal', 'autopilot'].includes(was) && (loop.stop || ['turn', 'timer'].includes(loop.mode))
    const m = { type: 'hub-loop', sessionId, loop }
    if (ends && chat?.live && !reach && !savedProfile(sessionId)?.budget?.stopAt) {
      const sent = await sendHome(chat.cwd, m)
      if (sent) return sent === true ? undefined : refuse(sent)
    }
    if (was === 'autopilot' && (loop.stop || (loop.mode === 'turn' && !loop.now))) {
      if (chat?.live && savedProfile(sessionId)?.budget?.stopAt) return
      // Switched off, Autopilot finishes its item first. A chat nothing can reach just ends; a working Claude chat has the mod for it.
      loop = chat?.live && (reach || (working && chat.ai !== 'codex')) ? { mode: 'autopilot', stop: true } : { mode: 'turn' }
    }
    if (loop.stop && was !== 'autopilot') return
    // Out of a loop mid-turn, a Claude chat hears it once the turn ends.
    const off = ends && working && reach && !loop.stop
    const began = savedProfile(sessionId)?.indefinite
    const text = (await setLoop(sessionId, loop)) ?? (off ? FINISH_TEXT : loop.stop && working && reach && chat?.ai !== 'codex' && began !== undefined ? wrapRound('stopped by you', began) : undefined)
    if (!text || !chat) return
    // Codex has no mod to queue through: type it into the terminal, if this window holds it.
    if (chat.ai === 'codex') {
      if (!codexTied(chat.sessionId)) return refuse('the loop is on, but its text was not sent: this window does not hold the Codex terminal')
      if (loop.stop) await sendCodexWrap(chat, 'stopped by you')
      else { const problem = await sendToCodex(chat, text); if (problem) return refuse(problem) }
    } else if (chat.live && hub.takes(chat, false)) {
      const say = () => hub.queue(sessionId, { kind: 'prompt', text }), on = savedProfile(sessionId)?.indefinite
      // Mid-turn the usage-meter mod starts the rounds at the turn's Stop, and a queued prompt would wait until after the last one.
      if (loop.doneWhen || off || !chatWorking(sessionId)) say()
      // That Stop may have come just before the loop was on: Claude Code's own status tells.
      else setTimeout(() => {
        void readChats().then(rows => { if (['idle', 'shell'].includes(rows.find(c => c.sessionId === sessionId)?.status ?? '') && savedProfile(sessionId)?.indefinite === on && loopOf(savedProfile(sessionId)) === loop.mode && (!loop.stop || savedProfile(sessionId)?.budget?.stopAt)) say() })
      }, 5_000)
    } else return refuse('the loop is on, but its text was not sent: the chat is not running in this window')
  } catch (err) { return refuse(`could not change the loop (${(err as Error).message})`) }
}

const typedLoops = new TypedLoops(id => {
  const c = hub.get().chats.find(x => x.sessionId === id)
  // The box types into a container's terminal, so its prompts would look typed there.
  return c && (c.ai ?? 'claude') === 'claude' && !c.container ? transcriptOf(c) : undefined
}, id => loopOf(savedProfile(id)), async (id, loop) => { await startLoop(id, loop) })
/** A time or loop named in a Claude chat's own terminal; only in the window that owns the chat, so it counts once. */
export const typedLoop = (payload: Record<string, unknown>) => typedLoops.hook(payload)

/** A prompt typed after /clear or /new in a Codex terminal: the list follows it to the new chat. */
export const codexPrompted = async (payload: Record<string, unknown>): Promise<void> => { if (await followCodex(payload)) await refreshChats() }

/** Smart switch: a chat typed in one project's window whose first prompt is about another listed project starts there instead. */
export async function smartSwitch(payload: Record<string, unknown>): Promise<void> {
  const id = String(payload.session_id ?? ''), cwd = String(payload.cwd ?? '')
  if (!id || !cwd || payload.agent_id) return
  if (payload.hook_event_name === 'SessionStart') { if (payload.source === 'startup') unprompted.add(id); return }
  if (payload.hook_event_name === 'SessionEnd') { unprompted.delete(id); return }
  if (payload.hook_event_name !== 'UserPromptSubmit' || !unprompted.delete(id)) return
  await refreshChats().catch(() => undefined)
  const rows = hub.get().chats.filter(c => c.sessionId === id && c.live)
  // A named chat was started by Switchboard (new chat, handoff, To-do) in a project picked on purpose.
  if (!rows.length || rows.some(c => c.name || (c.ai ?? 'claude') !== 'claude')) return
  // Only chats in this window's terminals: one in the Claude panel or another app stays put.
  const terms = await Promise.all(rows.map(c => chatTerminal(c.pid, vscode.window.terminals)))
  if (terms.some(t => !t)) return
  const prompt = promptText(String(payload.prompt ?? ''))
  const to = await routeProject(prompt, cwd, hub.get().projects, quickAsk({ kind: 'route', chat: id, project: projectName(cwd) }))
  if (!to) return
  // Close the wrong chat first so it stops working in the wrong folder. Another window can take the move and still
  // fail to start it, so the prompt goes on the clipboard first and is never lost.
  await vscode.env.clipboard.writeText(prompt).then(undefined, () => undefined)
  for (const t of terms) t!.dispose()
  const from = projectName(cwd), text = `${MOVED} ${from}.\n\n${prompt}`, remote = hub.get().rc.atStartup
  const m = { type: 'hub-new-chat', path: to, text, remote }
  const sent = await inHome(to, m), problem = sent === true ? undefined : sent || await newChat(to, text, remote, undefined)
  if (problem) {
    void vscode.window.showWarningMessage(`that chat was about ${projectName(to)} but could not start there (${problem}). Your prompt is on the clipboard.`)
    return log.warn(`Smart switch to ${to} failed: ${problem}`)
  }
  void vscode.window.showInformationMessage(`that chat was about ${projectName(to)}, so it moved there from ${from}. Your prompt is also on the clipboard.`)
}


/** New chat in a repo made first: gh repo create or git clone under ~/Documents/GitHub. A string is why not. */
async function startInNewRepo(repo: RepoAsk, m: Extract<WebviewToExtensionMessage, { type: 'hub-new-chat' }>): Promise<string | undefined> {
  const plan = repoPlan(repo, REPO_ROOTS[0], 'create' in repo ? await ghPath() : undefined)
  if (typeof plan === 'string') return plan
  const failed = await new Promise<string | undefined>(done => execFile(plan.file, plan.args, { cwd: plan.cwd, timeout: 10 * 60_000, windowsHide: true }, (err, _out, stderr) =>
    done(err ? `${'create' in repo ? 'gh repo create (the empty GitHub repo may exist now)' : 'git clone'} failed: ${String(stderr).trim().split('\n').pop() || err.message}` : undefined)))
  if (failed) {
    // The dialog closed and the draft is gone when this runs, so the phone gets the message back too.
    void sendPush('Switchboard', `${failed}. Your message: ${(m.text ?? '').slice(0, 300)}`)
    return failed
  }
  await refreshProjects().catch(err => log.warn('Projects failed:', err))
  // Its own window, like every project's chats; Kenneth pressed Start, so it may come to the front.
  // A window that never lists itself (restricted mode, slow start) leaves the chat here.
  const { repo: _made, ...start } = m
  void vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(plan.folder), { forceNewWindow: true })
  const there: typeof start = { ...start, path: plan.folder }
  const sent = await sendHome(plan.folder, there, process.pid, undefined, 500, NEW_WINDOW_MS)
  return sent === true ? undefined : sent || startChat(plan.folder, m)
}
const NEW_WINDOW_MS = 60_000

// After every function it takes, so the consts it reads are set when it is built.
const { refreshChats, startChat, runInNewChat, sendCodexWrap, checkBackDropped } = codexPanel({
  state: () => S, store: () => store, workspace, pendingWaits, refuse, sendToChat, startWaits, refreshStages, controlsKey: CONTROLS_KEY, handedKey: HANDED_KEY,
})
