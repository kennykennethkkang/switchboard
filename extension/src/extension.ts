import * as vscode from 'vscode'
import * as fs from 'fs'
import { VisualizerPanel } from './webview-provider'
import { JsonlEventSource } from './event-source'
import { WebviewToExtensionMessage } from './protocol'
import { startClaudeRuntime } from './claude-runtime'
import { startCodexRuntime } from './codex-runtime'
import { promptHookSetupIfNeeded, configureClaudeHooks, isDisable1MContext } from './hooks-config'
import { createLogger } from './logger'
import { startHub, addHubPoster, handleHubMessage, bindStatusBar, hubViewShown, resendHubState, syncedSwitches }
from './hub/hub-panel'
import { kitDir } from './constants'
import { startSelfUpdate } from './hub/self-update'
import { startSkillRefresh } from './hub/skill-refresh'
import { startSync } from './hub/sync'
import { startUpdater } from './hub/updater'
import { watchCloseForMove } from './close-for-move'
import type { AgentRuntime, AgentRuntimeMode } from './session-runtime'
import { withSkipShell } from './hub/controls'
import { orphanTab } from './orphan-tab'
import { hub } from './hub/hub-service'
import { LIBRARY, migrateResearchLibrary, readResearch, writeResearchIndexes } from './hub/research-library'
import { researchState } from './hub/research-folders'
import { ADJUSTMENTS, readAdjust } from './hub/adjustments'
import { SliceUploads, chatLabel } from './hub/uploads'
import { readGraph } from './hub/graph'
import { readCleared } from './hub/news'
import { readRuns } from './hub/runs'
import { usageHistory } from './hub/history'
import { buildFlowMap, flowChatDirs, flowLabels, flowRoots, withLimits } from './hub/flowmap'
import { readGroups } from './hub/split'
import { codeGet, UNKNOWN_FOLDER } from './hub/code-files'
import { chatOutputs, chatShot, chatTranscript, progressOutputs } from './hub/chat-view'
import { readScreenElsewhere, readWindows } from './hub/dev'
import { readScreen } from './hub/screen'
import { saveChatScreens } from './hub/terminals'

const log = createLogger('Extension')

type ConfiguredRuntimeMode = AgentRuntimeMode | 'auto'

// Time VS Code gets to revive a restored tab before it counts as left behind.
const ORPHAN_CHECK_MS = 2000

let eventSource: JsonlEventSource | undefined
let runtimes: AgentRuntime[] = []

function readConfiguredMode(): ConfiguredRuntimeMode {
  const raw = vscode.workspace.getConfiguration('agentVisualizer').get<string>('runtime', 'auto')
  return raw === 'claude' || raw === 'codex' ? raw : 'auto'
}

interface StartRuntimesResult {
  runtimes: AgentRuntime[]
  failures: AgentRuntimeMode[]
}

async function startRuntimes(
  mode: ConfiguredRuntimeMode,
  context: vscode.ExtensionContext,
): Promise<StartRuntimesResult> {
  const runtimes: AgentRuntime[] = []
  const failures: AgentRuntimeMode[] = []
  if (mode === 'claude' || mode === 'auto') {
    log.info('Starting Claude runtime...')
    try { runtimes.push(await startClaudeRuntime(context)) }
    catch (err) { log.error('Claude runtime failed to start:', err); failures.push('claude') }
  }
  if (mode === 'codex' || mode === 'auto') {
    log.info('Starting Codex runtime...')
    try { runtimes.push(startCodexRuntime(context)) }
    catch (err) { log.error('Codex runtime failed to start:', err); failures.push('codex') }
  }
  return { runtimes, failures }
}

export async function activate(context: vscode.ExtensionContext) {
  migrateResearchLibrary()
  try { writeResearchIndexes(LIBRARY) } catch (err) { log.warn('Research folder sync failed:', err) }
  hub.set(researchState(LIBRARY))
  // Workbench follows both folders: a change logged by a chat, and a report with new actions.
  let readjust: NodeJS.Timeout | undefined
  const adjust = () => { clearTimeout(readjust); readjust = setTimeout(() => { void readAdjust().then(a => hub.set({ adjust: { ...a, said: hub.get().adjust?.said } }), err => log.warn('Workbench read failed:', err)) }, 400) }
  context.subscriptions.push({ dispose: () => clearTimeout(readjust) })
  adjust()
  for (const dir of [ADJUSTMENTS, LIBRARY]) {
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
      const w = fs.watch(dir, { recursive: true }, adjust)
      context.subscriptions.push({ dispose: () => w.close() })
    } catch (err) { log.warn('Workbench watch failed:', err) }
  }
  // Another window saves, marks seen or deletes a report: relist here too.
  try {
    fs.mkdirSync(LIBRARY, { recursive: true })
    let relist: NodeJS.Timeout | undefined
    const w = fs.watch(LIBRARY, { recursive: true }, (_event, filename) => {
      const rel = filename?.toString().split(/[\\/]/)
      if (!rel || rel.length < 2 || rel[0].startsWith('.') || rel.at(-1) === 'index.md' || !rel.at(-1)?.endsWith('.md')) return
      clearTimeout(relist)
      relist = setTimeout(() => hub.set(researchState(LIBRARY)), 300)
    })
    context.subscriptions.push({ dispose: () => { clearTimeout(relist); w.close() } })
  } catch (err) { log.warn('Research library watch failed:', err) }
  log.info('Extension activated')

  // The hub and the Activity Bar view first: a click on the Switchboard icon resolves the view at once,
  // without waiting for the session runtimes below to start.
  startHub(context)
  startSelfUpdate(context, kitDir())
  startSkillRefresh(context)
  startSync(context, syncedSwitches)
  startUpdater(context)
  watchCloseForMove(context)

  // Activity Bar icon: VS Code can only open a sidebar view from it, so the view opens Switchboard as an
  // editor tab, which has the room, and closes the sidebar again.
  const openEditor = () => {
    wirePanel(VisualizerPanel.create(context.extensionUri, vscode.ViewColumn.One))
    promptHookSetupIfNeededForClaude(context)
  }
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(VisualizerPanel.sidebarViewType, {
      resolveWebviewView(view: vscode.WebviewView) {
        view.webview.html = '<p style="padding: 8px; color: var(--vscode-foreground); font-family: var(--vscode-font-family)">Switchboard opens in the editor.</p>'
        // Explorer is left as the sidebar's view, so Cmd+B opens Explorer instead of bouncing back here.
        const handOff = async () => {
          if (!view.visible) return
          await vscode.commands.executeCommand('workbench.view.explorer')
          await vscode.commands.executeCommand('workbench.action.closeSidebar')
          openEditor()
        }
        view.onDidChangeVisibility(() => void handOff())
        void handOff()
      },
    }),
  )


  const mode = readConfiguredMode()
  log.info(`Runtime mode: ${mode}`)
  const { runtimes: started, failures } = await startRuntimes(mode, context)
  runtimes = started
  log.info(`Active runtimes: ${runtimes.map(r => r.mode).join(', ') || 'none'}`)

  // Surface startup failures to the user; the log-only path leaves them
  // staring at a "disconnected" visualizer with no explanation.
  if (runtimes.length === 0 && failures.length > 0) {
    vscode.window.showWarningMessage(
      `Switchboard: ${failures.join(' and ')} runtime${failures.length > 1 ? 's' : ''} failed to start. See the Output panel for details.`,
    )
  } else if (failures.length > 0) {
    log.info(`Partial startup: ${failures.join(', ')} failed but ${runtimes.map(r => r.mode).join(', ')} active`)
  }

  // On screen unless turned off in Controls, so the panel never has to be found through the palette.
  const button = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 0)
  button.text = '$(pulse) Switchboard'
  button.tooltip = 'Open Switchboard'
  button.command = 'agentVisualizer.open'
  bindStatusBar(button)
  context.subscriptions.push(button)

  // A terminal with focus sends keys to its shell, so Cmd+Alt+A would never reach VS Code while a chat runs
  // in one. Listing the command in commandsToSkipShell (user settings, added once, others kept) lets it through.
  const term = vscode.workspace.getConfiguration('terminal.integrated')
  const skip = withSkipShell(term.inspect<string[]>('commandsToSkipShell')?.globalValue, 'agentVisualizer.open')
  if (skip) term.update('commandsToSkipShell', skip, vscode.ConfigurationTarget.Global).then(
    () => log.info('Added agentVisualizer.open to terminal.integrated.commandsToSkipShell'),
    err => log.warn('Could not update terminal.integrated.commandsToSkipShell:', err))

  // ─── Commands ──────────────────────────────────────────────────────────────

  context.subscriptions.push(
    vscode.commands.registerCommand('agentVisualizer.open', openEditor),
  )

  // The sidebar's title button: the same Switchboard, in an editor tab.
  context.subscriptions.push(vscode.commands.registerCommand('agentVisualizer.openInEditor', () => vscode.commands.executeCommand('agentVisualizer.open')))

  context.subscriptions.push(
    vscode.commands.registerCommand('agentVisualizer.openToSide', () => {
      const panel = VisualizerPanel.create(context.extensionUri, vscode.ViewColumn.Beside)
      wirePanel(panel)
      promptHookSetupIfNeededForClaude(context)
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand('agentVisualizer.connectToAgent', async () => {
      const choice = await vscode.window.showQuickPick(
        [
          { label: '$(radio-tower) Claude Code Hooks', description: 'Auto-configure hooks for live streaming', value: 'hooks' },
          { label: '$(file) Watch JSONL File', description: 'Watch a file for agent events', value: 'jsonl' },
          { label: '$(play) Mock Data', description: 'Use built-in demo scenario', value: 'mock' },
        ],
        { placeHolder: 'Select event source' },
      )

      if (!choice) { return }

      if (choice.value === 'hooks') {
        await configureClaudeHooks()
      } else if (choice.value === 'jsonl') {
        const fileUri = await vscode.window.showOpenDialog({
          canSelectFiles: true,
          canSelectFolders: false,
          canSelectMany: false,
          filters: { 'JSONL Files': ['jsonl', 'json', 'ndjson'] },
          title: 'Select agent event log file',
        })

        if (fileUri?.[0]) {
          connectToJsonl(fileUri[0].fsPath, context)
        }
      } else if (choice.value === 'mock') {
        for (const panel of VisualizerPanel.all()) {
          panel.postMessage({ type: 'config', config: { mode: 'replay', autoPlay: true, showMockData: true } })
        }
      }
    }),
  )

  context.subscriptions.push(
    vscode.commands.registerCommand('agentVisualizer.configureHooks', async () => {
      await configureClaudeHooks()
    }),
  )

  // ─── Serializer (restore panel on VS Code restart) ─────────────────────────

  vscode.window.registerWebviewPanelSerializer(VisualizerPanel.viewType, {
    async deserializeWebviewPanel(webviewPanel: vscode.WebviewPanel) {
      const panel = VisualizerPanel.revive(webviewPanel, context.extensionUri)
      if (!panel) return
      wirePanel(panel)
      promptHookSetupIfNeededForClaude(context)
    },
  })

  // Research runs show on the Research page now; a research tab left by an older build closes on reload.
  context.subscriptions.push(vscode.window.registerWebviewPanelSerializer(VisualizerPanel.researchViewType, {
    async deserializeWebviewPanel(webviewPanel: vscode.WebviewPanel) { webviewPanel.dispose() },
  }))

  // A tab left over from an earlier extension host is replaced with a live one. Checked a moment after
  // activation and after each tab switch, so a tab VS Code is still reviving gets the chance first.
  let check: NodeJS.Timeout | undefined
  const replaceOrphan = () => {
    if (check) return
    check = setTimeout(() => {
      check = undefined
      const tab = orphanTab(vscode.window.tabGroups.all.flatMap(g => g.tabs), VisualizerPanel.tabColumns())
      if (!tab) return
      log.info('Replacing a Switchboard tab left by the previous extension host')
      void vscode.window.tabGroups.close(tab).then(() => wirePanel(VisualizerPanel.create(context.extensionUri, tab.group.viewColumn, true)))
    }, ORPHAN_CHECK_MS)
  }
  replaceOrphan()
  context.subscriptions.push(vscode.window.tabGroups.onDidChangeTabs(replaceOrphan), { dispose: () => clearTimeout(check) })
}

/** Only prompt for Claude hook setup if a Claude runtime is active:
 *  otherwise a Codex-only user would see an irrelevant prompt. */
function promptHookSetupIfNeededForClaude(context: vscode.ExtensionContext): void {
  if (runtimes.some(r => r.mode === 'claude')) {
    promptHookSetupIfNeeded(context)
  }
}

function collectActiveSessions(): ReturnType<AgentRuntime['watcher']['getActiveSessions']> {
  const all: ReturnType<AgentRuntime['watcher']['getActiveSessions']> = []
  for (const r of runtimes) all.push(...r.watcher.getActiveSessions())
  // Learn runs start in this clone, so the watcher sees them. Temp chats never match a real workspace.
  return all.filter(s => !hub.isHeadless(s.id))
}

function replaySessions(sessionIds: string[]): void {
  for (const r of runtimes) {
    const ownIds = r.watcher.getActiveSessions()
      .map(s => s.id)
      .filter(id => sessionIds.includes(id))
    if (ownIds.length > 0) r.watcher.replaySessionStart(ownIds)
  }
}

function combinedConnectionStatus(): string {
  if (runtimes.length === 0) return 'disconnected'
  return runtimes.map(r => r.connectionStatus()).join(' + ')
}

function wirePanel(panel: VisualizerPanel): void {
  if (panel.isWired) { return }
  panel.markWired()
  let readyHandled = false
  // Closing the panel mid-upload drops the partial files.
  const uploads = new SliceUploads()
  panel.onDidDispose(() => uploads.abortAll())
  panel.onCommand((message: WebviewToExtensionMessage) => {
    switch (message.type) {
      case 'ready':
        if (readyHandled) { resendHubState(m => panel.postMessage(m)); return }
        readyHandled = true
        log.info('Webview ready')
        // Allow events to flow before replay; replay emits through the
        // same onEvent listener, and it's synchronous so no live events
        // can interleave. Events before this point were gated (dropped),
        // and replayExistingContent covers them from the JSONL file.
        panel.markReady()
        // Clear stale webview state from any previous panel instance
        panel.postMessage({ type: 'reset', reason: 'panel-reopened' })
        // Send environment-derived config (e.g. CLAUDE_CODE_DISABLE_1M_CONTEXT)
        if (isDisable1MContext()) {
          panel.postMessage({ type: 'config', config: { disable1MContext: true } })
        }
        // Report current connection status and replay active sessions
        // Send session list FIRST so the webview selects a session
        // before replay events arrive (otherwise they have no selected
        // session to match and are only buffered, not delivered).
        const sessions = collectActiveSessions()
        if (sessions.length > 0) {
          panel.postMessage({ type: 'session-list', sessions })
          VisualizerPanel.replayTo(panel, () => replaySessions(sessions.map(s => s.id)))
        }
        panel.setConnectionStatus('watching', combinedConnectionStatus())
        panel.onDidDispose(addHubPoster(m => panel.postMessage(m), () => panel.visible))
        // A hidden view gets no hub pushes and stops its animation; shown again, it gets the current state at once.
        panel.onDidChangeVisible(visible => {
          panel.postMessage({ type: 'hub-visible', visible })
          if (visible) hubViewShown()
        })
        break

      case 'request-connect':
        vscode.commands.executeCommand('agentVisualizer.connectToAgent')
        break

      case 'request-disconnect':
        disconnectEventSource()
        panel.setConnectionStatus('disconnected', '')
        break

      case 'open-file':
        handleOpenFile(message.filePath, message.line)
        break

      case 'log': {
        const webviewLog = createLogger('Webview')
        const logFn = message.level === 'error' ? webviewLog.error
          : message.level === 'warn' ? webviewLog.warn
          : webviewLog.info
        logFn(message.message)
        break
      }

      case 'upload-start': {
        const { id, cwd, name, session } = message
        void uploads.start(id, { cwd, name, chat: chatLabel(hub.get().chats, session) })
          .then(p => panel.postMessage({ type: 'upload-done', id, path: p }), err => panel.postMessage({ type: 'upload-done', id, problem: (err as Error).message }))
        break
      }

      case 'upload-chunk': {
        const { id, data } = message
        // A failed chunk is answered by upload-done from upload-start.
        void uploads.chunk(id, data instanceof Uint8Array ? data : new Uint8Array(data)).then(() => panel.postMessage({ type: 'upload-progress', id }), () => {})
        break
      }

      case 'upload-end':
        uploads.end(message.id)
        break

      case 'upload-abort':
        uploads.abort(message.id)
        break

      case 'graph-get': {
        const { id } = message
        void readGraph(hub.get()).then(graph => panel.postMessage({ type: 'graph', id, graph }), err => panel.postMessage({ type: 'graph', id, problem: (err as Error).message }))
        break
      }

      case 'flowmap-get': {
        const { id, cwd } = message
        void buildFlowMap(cwd, flowLabels(hub.get()), flowRoots(hub.get()), undefined, flowChatDirs(hub.get()), readGroups()).then(m => withLimits(m, hub.get().chats)).then(map => panel.postMessage({ type: 'flowmap', id, map }), err => panel.postMessage({ type: 'flowmap', id, problem: (err as Error).message }))
        break
      }

      case 'runs-get': {
        const { id, sessionId, role } = message
        void readRuns(sessionId, role).then(runs => panel.postMessage({ type: 'runs', id, runs }), err => panel.postMessage({ type: 'runs', id, problem: (err as Error).message }))
        break
      }

      case 'cleared-get':
        panel.postMessage({ type: 'cleared', id: message.id, cleared: readCleared() })
        break

      case 'usage-get': {
        const { id } = message
        void usageHistory.report().then(usage => panel.postMessage({ type: 'usage', id, usage }), err => panel.postMessage({ type: 'usage', id, problem: (err as Error).message }))
        break
      }

      case 'code-get': {
        const { id, root, what } = message
        void codeGet(hub.get(), root, what, message).then(a => panel.postMessage({ type: 'code', id, ...(a ?? { problem: UNKNOWN_FOLDER }) }), err => panel.postMessage({ type: 'code', id, problem: (err as Error).message }))
        break
      }

      case 'chat-get': {
        const { id, sessionId, what, before, path: file } = message
        // A Codex chat has no Claude transcript; its outputs come from hook progress.
        const codex = () => hub.get().progress.find(p => p.sessionId === sessionId)
        const read = what === 'outputs' ? chatOutputs(sessionId).then(o => { const p = o ? undefined : codex(); return { outputs: o ?? (p && progressOutputs(p)) } })
          : what === 'transcript' ? chatTranscript(sessionId, before).then(t => ({ transcript: t ?? (codex() ? { messages: [], before: null, transcript: 'unsupported' as const } : undefined) }))
          // The screen: this window's terminal, else whichever other window holds it. Typing stays in the real terminal next to the panel.
          : what === 'screen' ? readScreen(sessionId, true).then(async s => s ?? readScreenElsewhere(sessionId, readWindows().filter(w => w.pid !== process.pid))).then(s => ({ screen: s && { ...s, typing: false } }))
          : chatOutputs(sessionId).then(o => o ? chatShot(o.shots, file ?? '') : undefined).then(s => ({ shot: s && `data:${s.type};base64,${s.bytes.toString('base64')}` }))
        void read.then(r => panel.postMessage({ type: 'chat', id, ...r }), err => panel.postMessage({ type: 'chat', id, problem: (err as Error).message }))
        break
      }

      case 'hub-research-read': {
        const { reqId, id } = message
        try { panel.postMessage({ type: 'research-read', reqId, body: readResearch(LIBRARY, id) }) }
        catch (err) { panel.postMessage({ type: 'research-read', reqId, problem: (err as Error).message }) }
        break
      }

      default: {
        const tell = (r: boolean | string) => {
          if (typeof r === 'string') panel.postMessage({ type: 'hub-refused', command: message, why: r })
          else if (r) panel.postMessage({ type: 'hub-taken', command: message })
        }
        const r = handleHubMessage(message)
        if (r instanceof Promise) r.then(tell, err => tell((err as Error).message))
        else tell(r)
      }
    }
  })
}

// ─── JSONL Connection ──────────────────────────────────────────────────────

function connectToJsonl(filePath: string, context: vscode.ExtensionContext): void {
  disconnectEventSource()

  eventSource = new JsonlEventSource(filePath)
  context.subscriptions.push(eventSource)

  if (VisualizerPanel.all().length === 0) { return }

  eventSource.onEvent((event) => {
    for (const panel of VisualizerPanel.all()) panel.sendEvent(event)
  })

  eventSource.onStatus((status) => {
    for (const panel of VisualizerPanel.all()) {
      panel.setConnectionStatus(
        status === 'connected' ? 'watching' : 'disconnected',
        filePath,
      )
    }
  })

  eventSource.start()
}

function disconnectEventSource(): void {
  if (eventSource) {
    eventSource.dispose()
    eventSource = undefined
  }
}

// ─── File Handlers ────────────────────────────────────────────────────────

async function handleOpenFile(filePath: string, line?: number): Promise<void> {
  try {
    const uri = vscode.Uri.file(filePath)
    const doc = await vscode.workspace.openTextDocument(uri)
    const editor = await vscode.window.showTextDocument(doc, {
      viewColumn: vscode.ViewColumn.One,
      preserveFocus: false,
    })
    if (line && line > 0) {
      const pos = new vscode.Position(line - 1, 0)
      editor.selection = new vscode.Selection(pos, pos)
      editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter)
    }
  } catch (err) {
    log.error(`Failed to open file: ${filePath}`, err)
  }
}

export function deactivate(): Promise<void> {
  // Before the runtimes go, while the chat list and terminals are still there.
  const saving = Promise.race([saveChatScreens(), new Promise<void>(done => setTimeout(done, 2000).unref())]).catch(() => undefined)
  disconnectEventSource()
  for (const r of runtimes) r.dispose()
  runtimes = []
  return saving
}
