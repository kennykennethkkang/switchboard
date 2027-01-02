import type { AiId, ApiKeyName, ChatProfile, Choice, GitOp, HubState, News, SettingKey, SmartMode, SmartTunedKind, SwitchboardKey, TestProfile, TodoOpts, TodoStart } from './hub/types'
import type { MemoryGraph } from './hub/graph'
import type { RunDetail } from './hub/runs'
import type { UsageReport } from './hub/usage'
import type { FlowMap } from './hub/flowmap'
import type { CodeList, CodeSearch, CodeText } from './hub/code-files'
import type { ChatOutputs, ChatTranscript } from './hub/chat-view'
import type { ScreenSnap } from './hub/screen'
import type { LoopMode, LoopPick, SmartLoop } from './hub/loop'
import type { IdeaOp } from './hub/ideas'
import type { SentAnswer, SentKind } from './hub/sent-kinds'
/**
 * Message protocol between VS Code extension host and webview.
 *
 * Extension → Webview: agent events, state updates, connection status
 * Webview → Extension: user commands (inject, connect/disconnect)
 */

// ─── Agent Event Types (from real agent sessions) ────────────────────────────

export type AgentEventType =
  | 'agent_spawn'
  | 'agent_complete'
  | 'agent_idle'
  | 'message'
  | 'context_update'
  | 'model_detected'
  | 'tool_call_start'
  | 'tool_call_end'
  | 'subagent_dispatch'
  | 'subagent_return'
  | 'permission_requested'
  | 'error'

export interface AgentEvent {
  time: number
  type: AgentEventType
  payload: Record<string, unknown>
  sessionId?: string
}

export interface SessionInfo {
  id: string
  label: string
  status: 'active' | 'completed'
  startTime: number
  lastActivityTime: number
}

// ─── Extension → Webview Messages ────────────────────────────────────────────

export type ExtensionToWebviewMessage =
  | { type: 'research-read'; reqId: string; body?: string; problem?: string }
  | { type: 'connection-status'; status: 'connected' | 'disconnected' | 'watching'; source: string }
  | { type: 'agent-event'; event: AgentEvent }
  | { type: 'agent-event-batch'; events: AgentEvent[] }
  | { type: 'reset'; reason: string }
  | { type: 'config'; config: Partial<VisualizerConfig> }
  | { type: 'session-list'; sessions: SessionInfo[] }
  | { type: 'session-started'; session: SessionInfo }
  | { type: 'session-ended'; sessionId: string }
  | { type: 'session-updated'; sessionId: string; label: string }
  | { type: 'hub-state'; hub: HubState }
  /** A command this page sent was refused, and why. */
  | { type: 'hub-refused'; command: WebviewToExtensionMessage; why: string }
  /** One it took. */
  | { type: 'hub-taken'; command: WebviewToExtensionMessage }
  /** The fields that moved since the last one this view was sent. */
  | { type: 'hub-state'; delta: { set: Record<string, unknown>; del: string[] } }
  /** The mic's level, 0..1, about 12 a second while it listens; kept out of hub-state. */
  | { type: 'hub-voice-level'; level: number }
  /** The asks hub-split found, same reqId; [text] on timeout or error. */
  | { type: 'hub-split-result'; reqId: string; asks: string[] }
  /** hub-tidy's answer, same reqId: the tidied text, or the text kept with a note saying why and the version held back (offer). */
  | { type: 'hub-tidy-result'; reqId: string; text: string; loop?: LoopMode; note?: string; offer?: string; unknown?: string[]; learned?: string[] }
  /** hub-sent-list, hub-sent-text and hub-sent-clear's answer, same reqId. */
  | ({ type: 'hub-sent-result'; reqId: string } & SentAnswer)
  /** The view was hidden or shown: a hidden view stops its animation (VS Code keeps it alive but sets no document.hidden). */
  | { type: 'hub-visible'; visible: boolean }
  /** One 'upload-chunk' is on disk; the webview sends the next only after this. */
  | { type: 'upload-progress'; id: string }
  /** The end of an upload: where it was saved, or why not. Can come early, after any chunk. */
  | { type: 'upload-done'; id: string; path?: string; problem?: string }
  /** The answer to graph-get. */
  | { type: 'graph'; id: string; graph?: MemoryGraph; problem?: string }
  /** The answer to runs-get. */
  | { type: 'runs'; id: string; runs?: RunDetail[]; problem?: string }
  | { type: 'usage'; id: string; usage?: UsageReport; problem?: string }
  /** The answer to cleared-get. */
  | { type: 'cleared'; id: string; cleared: News[] }
  /** The answer to flowmap-get. */
  | { type: 'flowmap'; id: string; map?: FlowMap; problem?: string }
  /** The answer to code-get. */
  | { type: 'code'; id: string; files?: CodeList; file?: CodeText; search?: CodeSearch; problem?: string }
  /** The answer to chat-get: the one asked for, a shot as a data URL; none of them for an unknown chat or a screen no window holds. */
  | { type: 'chat'; id: string; outputs?: ChatOutputs; transcript?: ChatTranscript; shot?: string; screen?: ScreenSnap & { typing: boolean }; problem?: string }

export interface VisualizerConfig {
  mode: 'live' | 'replay'
  autoPlay: boolean
  showMockData: boolean
  disable1MContext: boolean
}

// ─── Webview → Extension Messages ────────────────────────────────────────────

export type WebviewToExtensionMessage =
  | { type: 'ready' }
  | { type: 'request-connect' }
  | { type: 'request-disconnect' }
  | { type: 'open-file'; filePath: string; line?: number }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; message: string }
  /** A file attached in the message box, sent in slices that cross as ArrayBuffers (VS Code 1.57+). Not hub-*, so /hub/command never takes them. */
  | { type: 'upload-start'; id: string; cwd: string; name: string; session?: string }
  | { type: 'upload-chunk'; id: string; data: ArrayBuffer | Uint8Array }
  | { type: 'upload-end'; id: string }
  /** The chip was removed: drop the partial file. */
  | { type: 'upload-abort'; id: string }
  /** The Memory view asks for its graph; answered by 'graph' with the same id. */
  | { type: 'graph-get'; id: string }
  /** The node drawer asks for a role's runs in a chat; answered by 'runs' with the same id. */
  | { type: 'runs-get'; id: string; sessionId: string; role: string }
  | { type: 'usage-get'; id: string }
  /** Notifications asks for what was cleared in the last 14 days; answered by 'cleared' with the same id. */
  | { type: 'cleared-get'; id: string }
  /** The Flow map asks for cwd's map; answered by 'flowmap' with the same id. */
  | { type: 'flowmap-get'; id: string; cwd: string }
  /** The Code page lists, reads or searches a folder; answered by 'code' with the same id. */
  | { type: 'code-get'; id: string; root: string; what: 'files' | 'file' | 'search'; path?: string; q?: string; caseSensitive?: boolean; word?: boolean; regex?: boolean }
  /** The chat view asks for a chat's outputs, a transcript page, one screenshot or its terminal screen; answered by 'chat' with the same id. */
  | { type: 'chat-get'; id: string; sessionId: string; what: 'outputs' | 'transcript' | 'shot' | 'screen'; before?: number; path?: string }
  | { type: 'hub-send'; sessionId: string; text: string }
  /** Ends the chat's reply and its loop; it stays open for the next message. back: its to-do items leave it, and only Start again runs them. */
  | { type: 'hub-stop'; sessionId: string; back?: boolean }
  | { type: 'hub-answer'; sessionId: string; askId: string; choice: Choice }
  | { type: 'hub-rc'; on: boolean; sessionId?: string }
  | { type: 'hub-open-url'; url: string }
  | { type: 'hub-mirofish-open'; simId?: string }
  | { type: 'hub-mirofish-report'; simId: string }
  | { type: 'hub-live-dismiss'; kind: 'mirofish' | 'crowd'; id: string }
  | { type: 'hub-smart-set'; kind?: SmartTunedKind; task?: string; mode?: SmartMode; value?: string | null; minN?: number; margin?: number; reset?: boolean }
  /** Test Lab: save one project's testing style, drop it, or record Kenneth's own pick for a finished run. */
  | { type: 'hub-test-profile'; profile: TestProfile }
  | { type: 'hub-test-local'; on: boolean }
  | { type: 'hub-test-profile-delete'; project: string }
  | { type: 'hub-test-pick'; run: string; picked: string }
  /** Live: start a crowd-ab or MiroFish run with the project's Lab profile, or stop one. */
  | { type: 'hub-test-run'; tool: 'crowd' | 'mirofish'; project: string; goal: string; options: { label: string; text: string }[] }
  | { type: 'hub-test-stop'; id: string }
  /** Ship: deploy a project's site now, or turn its auto deploy on or off; path is a project root listed in hub deploys. */
  | { type: 'hub-deploy'; path: string }
  | { type: 'hub-deploy-auto'; path: string; on: boolean }
  /** Kenneth turned down the Research mode offer for this chat. */
  | { type: 'hub-research-dismiss'; sessionId: string }
  /** The home's Research tracker: open this chat's research tab. */
  | { type: 'hub-research-reveal'; id: string }
  /** Reads a saved research run; research-read comes back with the same reqId. */
  | { type: 'hub-research-read'; reqId: string; id: string }
  /** Marks a saved research run seen, or moves it to the trash. */
  | { type: 'hub-research-seen'; id: string }
  /** Opens a PDF pinned to a report in the Mac's own viewer. */
  | { type: 'hub-research-pdf'; id: string; file: string }
  | { type: 'hub-research-delete'; id: string }
  /** Hides a saved run from the lists (on) or brings it back. */
  | { type: 'hub-research-archive'; id: string; on: boolean }
  /** Ask more: a research chat digs into text, and its report is added to this saved run. */
  | { type: 'hub-research-ask'; id: string; text: string }
  /** Folders: make, rename, or delete one (its reports go back to unfiled). */
  | { type: 'hub-research-folder'; op: 'add' | 'rename' | 'delete'; name: string; to?: string }
  /** Files runs in a folder (made when new), or unfiles them without one. */
  | { type: 'hub-research-move'; ids: string[]; folder?: string }
  /** Smart organize: files the unfiled runs (all: every run), undoes its last run, or switches filing new runs on and off. */
  | { type: 'hub-research-organize'; op: 'run' | 'all' | 'undo' | 'auto-on' | 'auto-off' }
  /** Workbench: start a chat on these actions of a saved report, undo a logged change, or hide a suggested one. */
  | { type: 'hub-adjust-apply'; report: string; keys: string[] }
  | { type: 'hub-adjust-undo'; id: string; force?: boolean }
  | { type: 'hub-adjust-skip'; report: string; key: string; back?: boolean }
  | { type: 'hub-web'; phone: boolean }
  | { type: 'hub-toggle'; kind: 'mod' | 'plugin' | 'skill'; name: string; enabled: boolean }
  | { type: 'hub-setting'; key: SettingKey; value: boolean | number | string | null }
  | { type: 'hub-switchboard'; key: SwitchboardKey; value: boolean | number | string | null }
  | { type: 'hub-compact'; sessionId: string }
  | { type: 'hub-pause'; action: 'resume' | 'cancel'; ai?: 'codex' }
  | { type: 'hub-hand-to'; sessionId: string }
  | { type: 'hub-ai-login'; ai: AiId }
  /** Container chats' Claude login: start (or start over) claude auth login in a container, then hand it the pasted code. */
  | { type: 'hub-container-login' }
  | { type: 'hub-container-code'; code: string }
  | { type: 'hub-new-chat'; path: string; text?: string; remote: boolean; branch?: string; ai?: AiId; tools?: ChatProfile; repo?: { create: string; private: boolean } | { clone: string }; waitOn?: string[]; /** Chats started from one split share it. */ group?: string; /** Claude and Codex can start in their own git worktree. */ worktree?: boolean; /** Claude only: run in the repo's devcontainer, else Switchboard's default one. */ container?: boolean; /** The run's own picks (picker.ts fills what is unset while auto is not false): Claude model alias, effort level, ultracode (at xhigh it is --effort ultracode), no auto pick, start in the research folder with the research note. */ model?: string; effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max'; ultracode?: boolean; /** Claude only: --advisor, a model Claude consults mid-task. */ advisor?: string; auto?: boolean; research?: boolean; /** With research: start in the Workbench folder with its note. */ workbench?: boolean; /** Claude and Codex can start in a Goal, Autopilot or Timer loop (loop.ts). */ loop?: LoopPick; /** New chat's loop pick for Smart select to learn from (loop.ts SmartLoop). */ smartLoop?: SmartLoop }
  /** Cut a New chat message into its separate asks; answered by hub-split-result with the same reqId. */
  | { type: 'hub-split'; reqId: string; path: string; text: string }
  /** Ideas page edits (ideas.ts). */
  | ({ type: 'hub-idea' } & IdeaOp)
  /** Finds ideas that are built, doubled or out of date: HubState.ideaOffers. */
  | { type: 'hub-ideas-check' }
  /** What leaves this computer: the list, one text, or an empty list; answered by hub-sent-result with the same reqId. before: the last id shown. */
  | { type: 'hub-sent-list'; reqId: string; kind?: SentKind; before?: string }
  | { type: 'hub-sent-text'; reqId: string; id: string }
  | { type: 'hub-sent-clear'; reqId: string }
  /** One kind of text on or off; only the kinds marked own in sent-kinds.ts. */
  | { type: 'hub-sent-switch'; kind: SentKind; on: boolean }
  /** Tidy a message box's text for Claude; answered by hub-tidy-result with the same reqId. */
  | { type: 'hub-tidy'; reqId: string; text: string }
  /** Teach Tidy what a word means; an empty meaning means never ask about it again. */
  | { type: 'hub-vocab'; word: string; means: string }
  | { type: 'hub-pick-tools'; text: string; path?: string }
  | { type: 'hub-tool-precedence'; name: string; value: 'always' | 'auto' | 'never' }
  /** Advanced mode on or off for one project (an absolute path from the project list). */
  | { type: 'hub-advanced'; path: string; on: boolean }
  /** Coder view on (every page and control) or off (the Simple view); global, kept in globalState and company.json. */
  | { type: 'hub-coder-view'; on: boolean }
  /** Hides or brings back the first-run checklist card. */
  | { type: 'hub-first-run'; dismissed: boolean }
  /** Takes an ended loop's card off Home. */
  | { type: 'hub-loop-seen'; id: string }
  /** upTo: the newest at the page showed, so one that came in since stays as it is. unread, back: the way back. */
  | { type: 'hub-news-read'; ids: string[]; upTo: number; unread?: true }
  | { type: 'hub-news-clear'; ids: string[]; upTo: number; back?: true }
  /** Puts a Needs you row off until then; with no time it comes back now. */
  | { type: 'hub-news-later'; id: string; until?: number }
  | { type: 'hub-loop-review'; id: string; /** The item's place in the end's items. */ n: number; review: 'good' | 'change' }
  /** Looks good or Redo on one stage of an Advanced mode run (a folder under <path>/.switchboard/stages). */
  | { type: 'hub-stage'; path: string; run: string; n: number; status: 'done' | 'redo' }
  /** Clears a smart model switch escalation: its model-learn.json rows go. */
  | { type: 'hub-escalation-reset'; project: string; role: string; files: string[] }
  | { type: 'hub-chat-tools'; sessionId: string; tools: ChatProfile }
  /** A chat's loop (loop.ts): turn clears Run indefinitely and the check-back, goal turns Run indefinitely on, timer sets the check-back with its prompt. */
  | { type: 'hub-loop'; sessionId: string; loop: LoopPick }
  /** Run indefinitely limits for one chat; a field set to null clears it, one left out keeps it. */
  | { type: 'hub-budget'; sessionId: string; maxHours?: number | null; maxCostUsd?: number | null; gate?: string | null }
  /** Refine now: tells the chat to run the aar skill on itself. */
  | { type: 'hub-refine'; sessionId: string }
  /** Reload HubState.snapshots. */
  | { type: 'hub-snapshots' }
  /** Put a snapshot back; the current files are snapshotted first. */
  | { type: 'hub-snapshot-restore'; id: string }
  /** Check health: fills HubState.health. */
  | { type: 'hub-health' }
  /** Update models: probe the aliases, run Check health, start the Models update chat in path. */
  | { type: 'hub-models-update'; path: string }
  /** Fix safe ones: ids limits it to those results, none fixes every fixable one. */
  | { type: 'hub-health-fix'; ids?: string[] }
  /** Save a stages run (a folder under <path>/.switchboard/stages) as a pipeline; reloads HubState.pipelines. */
  | { type: 'hub-pipeline-save'; path: string; run: string; name: string }
  | { type: 'hub-pipelines' }
  /** Seed <path>/.switchboard/stages/<run> from a saved pipeline, statuses reset to todo. */
  | { type: 'hub-pipeline-seed'; slug: string; path: string; run: string }
  /** Reload HubState.trend. */
  | { type: 'hub-trend' }
  | { type: 'hub-star'; sessionId: string; ai: AiId; on: boolean }
  | { type: 'hub-resume'; sessionId: string; ai: AiId }
  | { type: 'hub-archive'; sessionId: string }
  | { type: 'hub-unarchive'; sessionId: string }
  | { type: 'hub-approve'; sessionId: string }
  | { type: 'hub-open-note'; sessionId: string }
  | { type: 'hub-focus-chat'; sessionId: string; /** Its window comes to the front too. */ raise?: boolean }
  | { type: 'hub-open-chat'; sessionId: string }
  | { type: 'hub-terminal'; id: number; act: 'show' | 'close' }
  | { type: 'hub-keep'; onFull?: 'compact' | 'fresh'; freshBranch?: boolean }
  | { type: 'hub-aws-login'; profile: string; chrome?: string }
  | { type: 'hub-aws-rename'; profile: string; to: string }
  | { type: 'hub-aws-label'; profile: string; label: string }
  | { type: 'hub-aws-add'; profile: string; region: string; chrome?: string }
  | { type: 'hub-aws-window'; profile: string | null }
  | { type: 'hub-aws-check' }
  | { type: 'hub-aws-delete'; profile: string }
  | { type: 'hub-login-app-add'; name: string; url: string }
  | { type: 'hub-login-add'; app: string; label: string; url: string; chrome?: string; email?: string }
  | { type: 'hub-login-open'; app: string; id?: string; chrome?: string; folder?: string }
  /** login: a login id; 'off' or null drops the app from the project. */
  | { type: 'hub-login-link'; folder: string; app: string; login: string | null }
  | { type: 'hub-browser'; folder: string; chrome: string | null }
  | { type: 'hub-login-active'; app: string; id: string }
  /** email: '' clears it, none keeps it. */
  | { type: 'hub-login-rename'; app: string; id: string; label: string; email?: string }
  | { type: 'hub-login-delete'; app: string; id: string }
  | { type: 'hub-login-app-delete'; app: string }
  /** Agent access: on (check sets the page to check), off (deletes its profile), sign-in (opens its window, turning it on), check now. */
  | { type: 'hub-login-agent'; app: string; id: string; do: 'on' | 'off' | 'sign-in' | 'check'; check?: string }
  | { type: 'hub-key-save'; name: ApiKeyName; value: string }
  | { type: 'hub-key-test'; name: ApiKeyName }
  | { type: 'hub-key-remove'; name: ApiKeyName }
  | { type: 'hub-env-setup'; folder: string }
  | { type: 'hub-kit-export' }
  | { type: 'hub-sync-sign-in' }
  | { type: 'hub-sync-now' }
  | { type: 'hub-sync-off' }
  /** Installs and clones what the other synced computers have and this one lacks. */
  | { type: 'hub-sync-bring' }
  | { type: 'hub-models-get' }
  /** Leaves what is missing now off this computer, so it is not offered again; undo offers all of it again. */
  | { type: 'hub-sync-skip'; undo?: boolean }
  /** API keys to another computer, locked with a code shown once (key-move.ts): send, enter the code there, or take them back. */
  | { type: 'hub-keys-send' }
  | { type: 'hub-keys-take' }
  | { type: 'hub-keys-cancel' }
  | { type: 'hub-update-check' }
  | { type: 'hub-update-reload' }
  /** Deletes the old Switchboard versions no open window runs. */
  | { type: 'hub-old-versions' }
  /** noKey: pressed on another device, so no key box opens at the Mac. */
  | { type: 'hub-setup'; noKey?: boolean }
  | { type: 'hub-rules-sync' }
  | { type: 'hub-role-model'; role: string; model: 'inherit' | 'fable' | 'opus' | 'sonnet' | 'haiku' }
  /** A codex role's -m and reasoning effort flags; 'default' leaves a flag out. */
  | { type: 'hub-role-codex'; role: string; model: 'default' | 'gpt-6-luna' | 'gpt-6.3-astra' | 'gpt-5.6-terra' | 'gpt-5.6-luna'; effort: 'default' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'persistent' }
  | { type: 'hub-rc-server'; folder: string; on: boolean }
  | { type: 'hub-handoff'; sessionId: string }
  /** The SkillSpector sweep: name rescans one tool, none sweeps everything installed. */
  | { type: 'hub-sweep'; name?: string }
  | { type: 'hub-spend'; key: string; mode: 'provider' | 'cap' | 'ask'; monthlyUsd?: number }
  | { type: 'hub-sweep-approve'; name: string }
  /** A Learning ready card: ok applies it, false discards it. */
  | { type: 'hub-learn'; id: string; ok: boolean }
  | { type: 'hub-summary'; sessionId: string; refresh?: boolean }
  | { type: 'hub-sweep-fix'; name: string }
  /** Add a plugin or skill from GitHub: owner/repo or an https://github.com link, swept on the way in. */
  | { type: 'hub-tool-add'; repo: string }
  | { type: 'hub-dev-start'; folder: string }
  | { type: 'hub-dev-stop'; folder: string }
  | { type: 'hub-window-tab'; op: 'merge' | 'split' | 'popout' | 'show'; workspace?: string }
  | { type: 'hub-awake'; on: boolean }
  | { type: 'hub-device'; id: string; allow: boolean }
  /** Signs out every phone and laptop: the phone link and code change. */
  | { type: 'hub-devices-out' }
  /** A stuck item (HubState.stuck) by id: stop its process (re-checked under the chat's claude), or dismiss it for 30 min. */
  | { type: 'hub-stuck-stop'; sessionId: string; id: string }
  | { type: 'hub-stuck-dismiss'; sessionId: string; id: string }
  /** Fix: stop its process when it has one, then tell the chat what happened and what to do next. */
  | { type: 'hub-stuck-fix'; sessionId: string; id: string }
  /** from waits on to: told to call chats_wait and go on once to finishes clean. */
  | { type: 'hub-wait-for'; from: string; to: string }
  | { type: 'hub-unlink'; from: string; to: string }
  | { type: 'hub-changes'; sessionId: string }
  | { type: 'hub-open-diff'; sessionId: string; file: string }
  /** The Code page: open a known folder's file in the editor. */
  | { type: 'hub-open-file'; root: string; file: string; line?: number }
  | { type: 'hub-search'; q: string }
  /** A Jarvis box question; the answer, or a start to confirm with hub-new-chat, lands in HubState.jarvis. */
  | { type: 'hub-jarvis'; q: string; voice?: boolean }
  /** The Jarvis mic: on records the Mac mic, off stops it; the transcript lands in the box as HubState.heard. */
  | { type: 'hub-voice'; on: boolean }
  | { type: 'hub-git'; sessionId: string; op: GitOp; files?: string[]; summary?: string; description?: string; branch?: string; stash?: boolean; confirmed?: boolean }
  /** Ship's per-repo switch; repo is a listed ShipRepo id. */
  | { type: 'hub-auto-merge'; repo: string; on: boolean }
  | { type: 'hub-harden'; sessionId: string }
  /** One message for every uncommitted change in the chat's repo, into Source Control and RepoView.draft. */
  | { type: 'hub-draft-commit'; sessionId: string }
  | { type: 'hub-todo-add'; path: string; /** As typed, line breaks and all. */ text: string; opts?: TodoOpts; when?: TodoStart; /** Goes on top of the queue. */ next?: true; /** From a chat on a local model. */ local?: true }
  | { type: 'hub-todo-edit'; path: string; id: string; text: string; /** null clears them; left out keeps them. */ opts?: TodoOpts | null }
  /** One question of an item: an option, his own words, or null for the chat decides. */
  | { type: 'hub-todo-answer'; path: string; id: string; q: string; a: string | null }
  | { type: 'hub-todo-remove'; path: string; id: string }
  /** Puts back an item a chat ticked off. */
  | { type: 'hub-todo-restore'; path: string; id: string }
  /** A suggestion a finished chat left: into the to-do, or gone. */
  | { type: 'hub-todo-accept'; path: string; id: string }
  | { type: 'hub-todo-dismiss'; path: string; id: string }
  | { type: 'hub-todo-move'; path: string; ids: string[] }
  /** Items and their open prerequisites, in a new chat or sent to a running one (to). */
  | { type: 'hub-todo-run'; path: string; ids: string[]; to?: string; /** Any pick here replaces the item's own opts whole; none: the item's own, else Claude. */ ai?: AiId; worktree?: boolean; container?: boolean; loop?: LoopPick; /** The run's own picks (picker.ts fills what is unset while auto is not false): Claude model alias, effort level, ultracode (at xhigh it is --effort ultracode), no auto pick, start in the research folder with the research note. */ model?: string; effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max'; ultracode?: boolean; /** Claude only: --advisor, a model Claude consults mid-task. */ advisor?: string; auto?: boolean; research?: boolean }
  | { type: 'hub-todo-sync'; path: string; on: boolean }
  | { type: 'hub-todo-only'; path: string; on: boolean }
  | { type: 'hub-todo-pilot'; path: string; on?: boolean; paused?: boolean; max?: number; smart?: boolean }
  /** Smart order: sorts the project's queue once, now. */
  | { type: 'hub-todo-sort'; path: string }
  /** Auto organize, once and now. */
  | { type: 'hub-todo-organize'; path: string }
  /** Takes one of its changes back; id is the entry's. */
  | { type: 'hub-todo-organize-undo'; path: string; id: string }
  /** Clean up: looks for finished, repeated and outdated rows and lists them as offers; changes nothing. */
  | { type: 'hub-todo-check'; path: string }
  /** Takes the offered rows off, each with an Undo in keep. */
  | { type: 'hub-todo-clean'; path: string; ids: string[] }
  /** Smart start: puts now and next in the queue in that order, then starts each of now in its own chat. */
  | { type: 'hub-todo-go'; path: string; now: string[]; next: string[] }
  /** Replaces when the items start, whole; null: plain items of the queue again. */
  | { type: 'hub-todo-when'; path: string; ids: string[]; when: TodoStart | null }
  | { type: 'hub-todo-replace'; path: string; remote: string }

// ─── Transcript Types (from Claude Code JSONL files) ─────────────────────────

export interface TranscriptEntry {
  sessionId: string
  type: string
  uuid?: string
  message: {
    role: string
    model?: string
    content: Array<TranscriptContentBlock> | string
  }
}

export interface ToolUseBlock {
  type: 'tool_use'
  name: string
  id: string
  input: Record<string, unknown>
}

export interface ToolResultBlock {
  type: 'tool_result'
  tool_use_id: string
  content: string | Array<{ text?: string; type?: string }>
}

export interface ThinkingBlock {
  type: 'thinking'
  thinking: string
}

export interface TextBlock {
  type: 'text'
  text: string
}

export type TranscriptContentBlock =
  | ToolUseBlock
  | ToolResultBlock
  | ThinkingBlock
  | TextBlock
  | { type: string; [key: string]: unknown }

// ─── Shared Helpers ─────────────────────────────────────────────────────────

/** Minimal emitter interface used by {@link emitSubagentSpawn}. */
export interface AgentEventEmitter {
  emit(event: AgentEvent, sessionId?: string): void
  elapsed(sessionId?: string): number
}

/**
 * Emit the paired subagent_dispatch + agent_spawn events.
 *
 * This two-event sequence is required every time a subagent is spawned and was
 * previously duplicated in SessionWatcher and TranscriptParser.
 */
export function emitSubagentSpawn(
  emitter: AgentEventEmitter,
  parent: string,
  child: string,
  task: string,
  sessionId?: string,
): void {
  emitter.emit({
    time: emitter.elapsed(sessionId),
    type: 'subagent_dispatch',
    payload: { parent, child, task },
  }, sessionId)
  emitter.emit({
    time: emitter.elapsed(sessionId),
    type: 'agent_spawn',
    payload: { name: child, parent, task },
  }, sessionId)
}

// ─── Shared Internal Types ───────────────────────────────────────────────────

/** A tool call that has started but not yet received its result */
export interface PendingToolCall {
  name: string
  args: string
  filePath?: string
  /** WebFetch only: the end event carries it so parallel fetches close the right source. */
  url?: string
  startTime: number
}

// ─── Session Types ──────────────────────────────────────────────────────────

export interface SubagentState {
  watcher: import('fs').FSWatcher | null
  fileSize: number
  agentName: string
  pendingToolCalls: Map<string, PendingToolCall>
  seenToolUseIds: Set<string>
  permissionTimer: NodeJS.Timeout | null
  permissionEmitted: boolean
  spawnEmitted: boolean
}

/** State tracked for a single watched Claude Code session */
export interface WatchedSession {
  sessionId: string
  filePath: string
  fileWatcher: import('fs').FSWatcher | null
  pollTimer: NodeJS.Timeout | null
  fileSize: number
  sessionStartTime: number
  pendingToolCalls: Map<string, PendingToolCall>
  seenToolUseIds: Set<string>
  seenMessageHashes: Set<string>
  sessionDetected: boolean
  sessionCompleted: boolean
  lastActivityTime: number
  inactivityTimer: NodeJS.Timeout | null
  subagentWatchers: Map<string, SubagentState>
  /** Names of subagents already spawned (by transcript parser or file watcher); prevents duplicate spawns */
  spawnedSubagents: Set<string>
  /** Subagent names currently receiving inline progress events; file watcher skips these */
  inlineProgressAgents: Set<string>
  subagentsDirWatcher: import('fs').FSWatcher | null
  subagentsDir: string | null
  label: string
  labelSet: boolean
  model: string | null
  /** Maps agent names to their last emitted model ID; re-emits on model change */
  modelDetectedAgents: Map<string, string>
  permissionTimer: NodeJS.Timeout | null
  permissionEmitted: boolean
  contextBreakdown: {
    systemPrompt: number
    userMessages: number
    toolResults: number
    reasoning: number
    subagentResults: number
  }
}

// ─── Claude Settings Types ──────────────────────────────────────────────────

export interface ClaudeHookDef {
  type?: string
  url?: string
  command?: string
  timeout?: number
}

export interface ClaudeHookEntry {
  hooks?: ClaudeHookDef[]
}

