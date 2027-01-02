import type { ChatRow, DroppedPrompt, HubState, IndefiniteBudget, TodoItem, TodoOpts } from './types'
import type { WebviewToExtensionMessage } from '../protocol'
import { takeSeeded } from './pipelines'
import type { PanelState } from './hub-panel-state'
import { createLogger } from '../logger'
import * as vscode from 'vscode'
import * as os from 'os'
import * as path from 'path'
import { continueText, hub, pauseText, resetMs } from './hub-service'
import { indefiniteOn, readProfiles } from './tools'
import { newestPlanFile } from './local'
import { logLoop, readSettings } from './smart-select'
import { namedPick, stopped } from './loop'
import { tuneOf } from './smart-tune'
import { autopilotPrompt, loopPrompt, setLoop, type ChatStart, codexClaims, openCodexFolders, bindCodexTerminals, codexExited, closeCodexChat, codexTied, sendToCodex, continueInFreshChat, headBranch, newChat, fixUpMerges, restartInPlace, resumeChat, indefiniteDone, noteLoopEnd, setCheckBack, noteCheckBack, type RunOpts } from './actions'
import { readDoneCheck, stampedChats } from './approve'
import { askedText } from './progress'
import { revivedChats, syncTerminals } from './terminals'
import { codexFiles, endedCodex, lastCodexPrompt, lastCodexTurn, readAis, rolloutLines } from './ais'
import { AUTOPILOT_DIR, autopilotEnd, budgetEnd, codexAutopilot, codexRound, unfinished, wrapMore, wrapRound, AUTOPILOT_DONE, goalCheck, goalFor, goalHandoffLine, roundText, runGate, usageLine, type GateExec } from './indefinite'
import { archiveRow, backAgain, codexQuit, dueForHandoff, fullCodex, idleHandedOff, readArchive, recordArchive, removeArchive } from './chains'
import { chainVersion, codexNote, handoffFile, planLabel, projectName, repoTop } from './projects'
import { execFile } from 'child_process'
import * as fs from 'fs'
import { readGroups } from './split'
import { sweepContainers } from './devcontainer'
import { autoMergeOn, chatProject, claimTree, cleanWorktree, endedMerges, endedWorktrees, gitOp, liveIn, mainOf, mergeDue, mergeOnEnd, queueEnded, realOf, startingTree, sweepChats, triedLately, worktreeDirs, type MergeClock } from './git'
import { learnTick } from './learn'
import { codexFull } from './picker'
import { CLAUDE_AFTER_MS, codexWait } from './limit-pause'
import { pausePct } from './pause-at'
import { holdForLoad, overloaded, releaseHeld } from './load'
import { RESTARTED } from './cut-off'
import { onCodex } from './nemotron'
import { redact } from './redact'
import { rememberChats } from './reap'
import { codeTask } from './smart-pick'
import { type RunLabel, nextAutoRun, autoStartPlan, changeTodo, claimTodo, holdReason, holdShown, START_GRACE_MS, clearGoneChats, loadTodos, moveTodoChat, runLabel, runMessage, runningChats, projectOf, cardTick, organizeTick, startFailed, startTodo } from './todo'
import { follow, outcomeIn } from '../../ask/chats.mjs'
import { randomUUID } from 'crypto'
import { notifyIndefiniteDone, notifyMerged } from './notify'
import { checkBackText, dueCheckBacks, hasOpenWork } from './checkback'
import { readMemoryPressure } from './memory-pressure'
import { staleCodexAsks } from './true-state'

const log = createLogger('Hub')
const HAND_AGAIN_MS = 3 * 60_000

const under = (dir: string, cwd: string) => cwd === dir || cwd.startsWith(dir + path.sep)
/** A live chat or an open Codex terminal, any window's, at or under this folder. */
export const repoInUse = (root: string, chats: ChatRow[]) => {
  const open = openCodexFolders(), dir = realOf(root)
  return !open || [...chats.filter(c => c.live), ...open].some(c => under(dir, realOf(c.cwd)))
}
export const liveWorktree = (chats: ChatRow[]) => {
  const open = openCodexFolders()
  return open ? liveIn([...chats, ...open], codexTied) : () => true
}

/** A person typed that this loop ends. Switchboard's own rounds can quote a failed check's output, so they never count. */
export function typedStop(prompt = '', autopilot: boolean): boolean {
  const asked = prompt.length <= 4000 && !/^(?:Autopilot is (?:on|stopping|still stopping)|Run indefinitely is on)\b/.test(prompt) ? askedText(prompt) : undefined
  return !!asked && (autopilot ? !!namedPick(asked, 'autopilot')?.stop : stopped(asked) === 'goal')
}

type PendingWaits = Map<string, { on: string[]; at: number }>

/** The loop text went in the first prompt, so only the pick is saved here. */
export function applyChatStart(id: string, { folder, waitOn, loop, loopAt, smartLoop }: ChatStart, pendingWaits: PendingWaits) {
  if (waitOn?.length) pendingWaits.set(id, { on: waitOn, at: Date.now() })
  if (smartLoop && tuneOf(readSettings(), 'loop').mode !== 'off') logLoop(id, folder, smartLoop)
  if (loop) void setLoop(id, loop, loopAt).catch(err => log.warn(`Loop not set for ${id.slice(0, 8)}: ${(err as Error).message}`))
}

/** The usage hold for the next item, by its own AI's windows. Nemotron has none. */
export function todoUsage(queue: Parameters<typeof nextAutoRun>[0], s: HubState) {
  const ai = nextAutoRun(queue)?.at(-1)?.opts?.ai ?? 'claude', codex = ai === 'codex'
  if (!codex && ai !== 'claude') return { limited: false, resetAt: undefined }
  const { pauseAt, pauseAtFiveHour } = s.controls.switchboard, pause = codex ? s.codexPause : s.pause
  const windows = [...s.live.flatMap(l => l.limits), ...(codex ? s.codexKept ?? [] : [])].filter(w => !!w.kind?.startsWith('codex_') === codex)
  // A window past its reset is stale, as in usageOk.
  const full = windows.filter(w => w.percentUsed >= (pausePct(w.kind, { pauseAt, pauseAtFiveHour }) ?? 100) && !(resetMs(w.resetsAt) <= queue.now))
  const resets = full.map(w => resetMs(w.resetsAt)).filter(r => r > queue.now)
  return { limited: !!pause || full.length > 0 || (!codex && hub.retrying()), resetAt: resets.length ? Math.max(...resets) : pause?.resumeAt }
}

/** Claude's own limit, whatever AI the next to-do is on: a sort always asks Claude. */
export const claudeUsage = () => todoUsage({ todo: [], tried: new Set(), now: Date.now() }, hub.get())

/** The chats (every AI) and what follows from them: Codex terminals, indefinite rounds, check-backs, keep going and Codex handoffs. */
export function codexPanel(d: {
  state: () => PanelState; store: () => vscode.Memento | undefined; workspace: () => string | undefined
  pendingWaits: PendingWaits; refuse: (problem: string) => string
  sendToChat: (sessionId: string, message: string) => true | string | Promise<true | string>
  startWaits: () => void; refreshStages: (chats: ChatRow[]) => void; controlsKey: string; handedKey: string
}) {
  const { workspace, pendingWaits, refuse, sendToChat, startWaits, refreshStages } = d
  hub.codexOwns = codexTied
  /** The chats (every AI), and what follows from them: Codex terminals, closing handed-off Codex chats, Codex handoffs. */
  async function refreshChats(): Promise<void> {
    const { chats: listed, ais } = await readAis(new Set([...codexExited.keys(), ...openCodexFolders()?.flatMap(o => o.sessionId ?? []) ?? []]))
    const moves: Promise<void>[] = []
    bindCodexTerminals(listed, Date.now(), (id, after) => {
      applyChatStart(id, after, pendingWaits)
      if (after.claim) moves.push(moveTodoChat(after.folder, after.claim, id).catch(err => log.warn(`To-do not moved to Codex ${id.slice(0, 8)}:`, err)))
    })
    // A rollout goes quiet between turns; like Claude's, a Codex chat runs while its process does.
    const open = openCodexFolders(), opened = new Map(open?.map(o => [o.sessionId, o.at]))
    const claims = heldClaims()
    const chats = listed.map(c => {
      const openedAt = opened.get(c.sessionId)
      if (openedAt !== undefined) return { ...c, live: true, openedAt }
      return open && codexQuit(c, codexExited.get(c.sessionId), hub.get().archive) ? { ...c, live: false } : c
    })
    void rememberChats(chats).catch(err => log.warn('Chat processes failed:', err))
    const doneChecks = Object.fromEntries(stampedChats(hub.get().progress).flatMap(id => { const d = readDoneCheck(id); return d ? [[id, d]] : [] }))
    const groups = readGroups()
    const now = Date.now(), profiles = hub.get().tools?.chats ?? {}
    hub.set({ chats: chats.map(c => {
      const p = hub.get().progress.find(x => x.sessionId === c.sessionId), cost = hub.get().live.find(x => x.sessionId === c.sessionId)?.costUsd, prof = profiles[c.sessionId]
      return { ...c, project: projectName(c.cwd), takes: hub.takes(c, codexTied(c.sessionId)), ...(groups[c.sessionId] ? { group: groups[c.sessionId] } : {}),
        ...(p ? { elapsedMs: Math.max(0, now - p.startedAt) } : {}), ...(cost === undefined ? {} : { costUsd: cost }), ...(prof?.budget ? { budget: prof.budget } : {}), ...(prof?.checkBack ? { checkBack: prof.checkBack } : {}) }
    }), ais, doneChecks, ...(claims ? { starting: claims } : {}) })
    // The plan reads the chat list, so after it; clearGoneChats would free items still under a claim, so before that.
    await Promise.all(moves)
    hub.trueUp()
    for (const c of staleCodexAsks(chats, hub.get().progress)) hub.hook({ session_id: c.sessionId, cwd: c.cwd, hook_event_name: 'Stop' }, Date.now(), true)
    startWaits()
    // Every known repo is scanned, a chat or not; a worktree whose chat ended (SessionEnd) goes at once, others after 10 idle minutes.
    // One that still holds work is queued to merge; triedLately spaces out the tries for one that keeps failing.
    const auto = hub.get().controls.switchboard.autoMerge !== false
    const fast: string[] = []
    const roots = hub.get().projects.map(p => p.path)
    const held = chats.filter(c => c.ai === 'codex' && !c.live && codexTied(c.sessionId))
    // A chat a crash cut off is not done: its worktree is neither merged nor removed until it is back.
    const cut = hub.waitingFolders().map(cwd => ({ cwd, live: true }))
    if (open) for (const w of [...endedWorktrees(wtSeen, sweepChats(chats, [...hub.get().progress, ...held, ...open, ...cut]), Date.now(), worktreeDirs(chats.map(c => c.cwd), roots), fast), ...fast]) {
      if (startingTree(w)) continue
      void cleanWorktree(w).then(gone => { if (gone) log.info(`Removed merged worktree ${w}`); else queueEnded(mergeOnEnd, w, auto && autoMergeOn(mainOf(w))) }).catch(err => log.warn('Worktree cleanup failed:', err))
    }
    if (Date.now() - boxSweptAt > 30_000) {
      boxSweptAt = Date.now()
      void sweepContainers(boxSeen).then(gone => { if (gone.length) log.info(`Removed ended chat containers ${gone.join(', ')}`) }).catch(err => log.warn('Container cleanup failed:', err))
    }
    for (const [id, wt] of endedMerges(mergeOnEnd, liveWorktree(chats))) {
      // Another window may have tried it while this one waited on the lock.
      if (id === wt && (triedLately(wt) || !auto || !autoMergeOn(mainOf(wt)))) continue
      // Its checks would hit CHECK_MS under this load and keep a good worktree.
      if (holdForLoad(`Merge of ${path.basename(wt)}`, () => mergeOnEnd.set(id, wt))) continue
      // Auto merge (keyed by folder) always lands uncommitted; Approve and the button take Merge back.
      void gitOp(id === wt ? mainOf(wt) : wt, id === wt ? { op: 'merge-all', only: wt, confirmed: true } : { op: 'merge-back', confirmed: true }, undefined, false, w => liveWorktree(hub.get().chats)(w))
        .then(m => {
          // Another merge holds the repo: try again next tick.
          if (/^A merge is already running/.test(m.text)) { mergeOnEnd.set(id, wt); return }
          log.info(`Merge back of ${wt}: ${m.text}`); notifyMerged(projectName(wt), m.text)
          return fixUpMerges(m).then(p => { if (p.length) log.warn(`Merge fix-up chat not started: ${p.join('; ')}`) })
        })
        .catch(err => log.warn('Merge back failed:', err))
    }
    if (auto && !overloaded()) {
      for (const r of mergeDue(mergeClock, chats, roots.filter(autoMergeOn))) {
        void gitOp(r, { op: 'merge-all', confirmed: true }, undefined, false, wt => liveWorktree(hub.get().chats)(wt) || liveIn(cut)(wt))
          .then(m => {
            log.info(`Auto merge in ${r}: ${m.text}`); if (m.ok || !/^(No worktrees|Every worktree|A merge is already running)/.test(m.text)) notifyMerged(projectName(r), m.text)
            return fixUpMerges(m).then(p => { if (p.length) log.warn(`Merge fix-up chat not started: ${p.join('; ')}`) })
          })
          .catch(err => log.warn('Auto merge failed:', err))
      }
    }
    refreshStages(chats)
    const ws = workspace(), home = ws && projectOf(ws)
    hub.noteOpen(chats.filter(c => c.live && !c.container && (c.kind ?? 'interactive') === 'interactive' && !hub.get().archive.some(a => a.sessionId === c.sessionId) && projectOf(c.cwd) === home)
      .map(c => ({ sessionId: c.sessionId, cwd: c.cwd, ...(onCodex(c.ai) ? { ai: 'codex' as const } : {}), ...(c.status === 'idle' ? {} : { busy: true as const }) })))
    void syncTerminals(chats).then(() => revivedChats(chats)).then(list => { for (const [t, c] of list) void restartInPlace(t, c) })
      .catch(err => log.warn('Terminal list failed:', err))
    const archived = (c: ChatRow) => hub.get().archive.some(a => a.sessionId === c.sessionId)
    const quit = endedCodex(chats, codexTied, codexExited)
    // Codex sends no SessionEnd, so its progress goes here. During a pause only the window it closed in knows whether it resumes.
    const drop = new Set(quit.filter(c => c.nemotron || !hub.get().codexPause || codexExited.has(c.sessionId)).map(c => c.sessionId))
    // An approved chat keeps its row, so its mark goes once the rollout is quiet too.
    for (const c of listed) if (!c.live && archived(c)) codexExited.delete(c.sessionId)
    const ended = quit.filter(c => !archived(c))
    for (const c of ended) {
      try { recordArchive(archiveRow(c, undefined, true)) } catch (err) { log.warn('Archive failed:', err) }
      codexExited.delete(c.sessionId)
    }
    if (ended.length) hub.set({ archive: readArchive() })
    // A chat waiting on a usage limit keeps its progress: that holds the worktree its retry resumes in.
    for (const id of hub.retryIds()) drop.delete(id)
    const { progress } = hub.get(), stay = progress.filter(p => p.limited || !drop.has(p.sessionId))
    if (stay.length < progress.length) hub.set({ progress: stay })
    const back = backAgain(hub.get().archive, chats)
    if (back.length) { for (const id of back) removeArchive(id); hub.set({ archive: readArchive() }) }
    void (claims ? clearGoneChats([...hub.retryIds(), ...resumedIds(), ...claims]) : Promise.resolve()).then(keepGoing).catch(err => log.warn('To-do lists failed:', err))
    for (const c of idleHandedOff(chats, d.state().closingCodex)) {
      d.state().closingCodex.delete(c.sessionId)
      if (!closeCodexChat(c.sessionId)) log.info(`No terminal is tied to the handed-off Codex chat ${c.sessionId.slice(0, 8)}; it stays open`)
    }
    void indefiniteRounds(chats).catch(err => log.warn('Run indefinitely failed:', err))
    // Only a fresh stop counts: one from before a reload was handled then.
    void codexLimits(listed).catch(err => log.warn('Codex limit check failed:', err))
    void checkBacks().catch(err => log.warn('Check-back failed:', err))
    await codexHandoffs(chats)
  }

  // Codex has no StopFailure hook: a live turn that ended on usage_limit_exceeded feeds the same one, once per turn; a window that does not own the terminal mirrors it.
  const limitRead = new Map<string, number>()
  async function codexLimits(chats: ChatRow[]): Promise<void> {
    for (const c of chats) {
      const file = codexFiles.get(c.sessionId)
      if (c.ai !== 'codex' || c.nemotron || !c.live || c.status !== 'idle' || c.updatedAt === undefined || !file || limitRead.get(c.sessionId) === c.updatedAt) continue
      limitRead.set(c.sessionId, c.updatedAt)
      const { limit } = lastCodexTurn(await rolloutLines(file, c.updatedAt))
      if (!limit || d.state().handedOff.has(c.sessionId)) continue
      hub.hook({ session_id: c.sessionId, cwd: c.cwd, hook_event_name: 'StopFailure', error: 'rate_limit', last_assistant_message: limit, ai: 'codex' }, Date.now(), !codexTied(c.sessionId))
      // A long wait for the reset: Claude finishes the task instead of the chat sitting on Codex.
      const wait = codexWait(limit, hub.get().codexKept ?? [], resetMs)
      if (!codexTied(c.sessionId) || (wait !== undefined && wait <= CLAUDE_AFTER_MS)) continue
      await handCodexOff(c, 'claude', "The old Codex chat stopped on Codex's usage limit. Read the plan and the repo state, then finish its task here.")
    }
  }

  // Run indefinitely for Codex chats this window holds: the usage-meter mod does it for Claude (Stop block), Codex has no such hook.
  const roundSent = new Map<string, number>()
  // Wrap-up turns sent, for the run that began at on.
  const wraps = new Map<string, { on: number; n: number }>()
  const wrapsOf = (id: string, on: number) => (wraps.get(id)?.on === on ? wraps.get(id)!.n : 0)
  /** The first wrap-up goes out once, however many ask for it; more: the last wrap-up turn ended unfinished. */
  async function sendCodexWrap(c: ChatRow, end: string, on = indefiniteOn(c.sessionId), more = false) {
    if (on === undefined) return
    const n = wrapsOf(c.sessionId, on)
    if (n && !more) return
    wraps.set(c.sessionId, { on, n: n + 1 })
    if (c.updatedAt !== undefined) roundSent.set(c.sessionId, c.updatedAt)
    try {
      const problem = await sendToCodex(c, n ? wrapMore(end) : wrapRound(end, on))
      if (problem) throw new Error(problem)
    } catch (err) {
      wraps.set(c.sessionId, { on, n })
      roundSent.delete(c.sessionId)
      throw err
    }
  }

  async function indefiniteRounds(chats: ChatRow[]): Promise<void> {
    for (const c of chats) {
      if (c.ai !== 'codex' || !codexTied(c.sessionId)) continue
      const { indefinite: on, budget } = readProfiles([c.sessionId])[c.sessionId] ?? {}
      if (on === undefined) continue
      const file = codexFiles.get(c.sessionId)
      const lines = file && c.updatedAt !== undefined ? await rolloutLines(file, c.updatedAt) : []
      if (!budget?.stopAt && typedStop(lastCodexPrompt(lines, budget?.setAt ?? on), !!budget?.autopilot)) {
        if (!budget?.autopilot) {
          finishCodexRun(c, on, 'stopped by you')
          continue
        }
        await setLoop(c.sessionId, { mode: 'autopilot', stop: true })
        budget.stopAt = Date.now()
      }
      // A stop typed mid-turn counts at once: a long turn pushes it out of the part of the file that is read.
      if (c.status !== 'idle') continue
      const turn = lastCodexTurn(lines)
      const held = d.state().closingCodex.has(c.sessionId) || !!hub.get().pause || (!c.nemotron && !!hub.get().codexPause) || hub.get().archive.some(a => a.sessionId === c.sessionId)
      const end = budget?.autopilot ? autopilotEnd(budget, on, Date.now(), c.costUsd) : undefined
      // More time was given after the wrap-up went out.
      if (budget?.autopilot && !end) wraps.delete(c.sessionId)
      const act = codexRound(c, hub.get().progress.find(p => p.sessionId === c.sessionId), {
        on, held, ...turn, autopilot: budget?.autopilot, end, wraps: wrapsOf(c.sessionId, on),
      }, roundSent)
      // A goal Check must pass too: the done line alone sends it through the gate.
      const goalGate = act === 'done' && !budget?.autopilot && !budget?.gate && goalCheck(goalFor(c.cwd, c.sessionId)?.text ?? '')
      if (act === 'done' && !goalGate) finishCodexRun(c, on, end && !AUTOPILOT_DONE.test(turn.answer ?? '') ? unfinished(end) : end)
      else if (act === 'send' || goalGate) {
        roundSent.set(c.sessionId, c.updatedAt!)
        void codexNextRound(c, on, budget, end)
      }
    }
  }

  // Ends a Codex run through the same path the mod's finish uses: the flag off, then the notice with the usage line.
  function finishCodexRun(c: ChatRow, on: number, reason?: string): void {
    wraps.delete(c.sessionId)
    const usage = usageLine(on, Date.now(), c.costUsd)
    noteLoopEnd({ sessionId: c.sessionId, usage, reason })
    indefiniteDone(c.sessionId)
    notifyIndefiniteDone(c.sessionId, usage, reason)
  }

  const sh: GateExec = (cmd, cwd, timeout) => new Promise(resolve =>
    execFile('/bin/sh', ['-c', cmd], { cwd, timeout, maxBuffer: 4_000_000, windowsHide: true }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === 'number' ? (err as { code: number }).code : 1) : 0
      resolve({ code, out: `${stdout}\n${stderr}${err && code === 1 && !stdout && !stderr ? err.message : ''}` })
    }))

  // One gate at a time per chat.
  const gating = new Set<string>()
  async function codexNextRound(c: ChatRow, on: number, budget?: IndefiniteBudget, wrap?: string): Promise<void> {
    // Mid-gate: forget the send so a later poll tries this turn again.
    if (gating.has(c.sessionId)) { roundSent.delete(c.sessionId); return }
    gating.add(c.sessionId)
    try {
      if (wrap) { await sendCodexWrap(c, wrap, on, true); return }
      let failed = ''
      const goal = budget?.autopilot ? undefined : goalFor(c.cwd, c.sessionId)
      const check = budget?.gate ? undefined : goal && goalCheck(goal.text)
      const gate = budget?.gate ?? check
      if (gate) {
        const g = await runGate(gate, check ? goal!.dir : c.cwd, sh)
        if (g.ok && !budget?.autopilot) { finishCodexRun(c, on, `gate passed: ${gate}`); return }
        if (!g.ok) failed = g.out
      }
      if (budget?.maxCostUsd !== undefined && c.costUsd === undefined) log.info(`Run indefinitely: no cost known for ${c.sessionId.slice(0, 8)}, cost cap skipped`)
      let text: string
      if (budget?.autopilot) {
        const file = path.join(repoTop(c.cwd) ?? c.cwd, AUTOPILOT_DIR, 'log.md')
        const rounds = await fs.promises.readFile(file, 'utf8').catch(() => undefined)
        const current = readProfiles([c.sessionId])[c.sessionId]
        if (current?.indefinite !== on || !current.budget?.autopilot || wrapsOf(c.sessionId, on)) return
        const end = autopilotEnd(current.budget, on, Date.now(), c.costUsd)
        if (end) { await sendCodexWrap(c, end, on); return }
        text = codexAutopilot(rounds, current.budget, on, Date.now(), failed)
      } else {
        const end = budgetEnd(budget, on, Date.now(), c.costUsd)
        if (end) { finishCodexRun(c, on, end); return }
        text = roundText(gate, failed, goal?.file)
      }
      const problem = await sendToCodex(c, text)
      if (problem) { roundSent.delete(c.sessionId); log.warn(`Run indefinitely round not sent to ${c.sessionId.slice(0, 8)}: ${problem}`) }
    } catch (err) {
      roundSent.delete(c.sessionId)
      log.warn(`Run indefinitely round failed for ${c.sessionId.slice(0, 8)}: ${(err as Error).message}`)
    } finally { gating.delete(c.sessionId) }
  }

  // A check-back the chat turned down does not use up a turn.
  const checkSent = new Map<string, string>()
  const checkBackDropped = (d: DroppedPrompt) => { if (checkSent.get(d.sessionId) === d.text) { checkSent.delete(d.sessionId); noteCheckBack(d.sessionId, Date.now(), -1) } }

  // Check-back: one owner per chat, the window whose hub takes its messages (hub.takes), so no two windows both send.
  // The profile on disk holds the setting and count; noteCheckBack writes before the send, so a slow send is not repeated.
  async function checkBacks(): Promise<void> {
    const s = hub.get(), mine = s.chats.filter(c => c.takes)
    const settings = readProfiles(mine.map(c => c.sessionId))
    const cb = Object.fromEntries(Object.entries(settings).flatMap(([id, p]) => (p.checkBack ? [[id, p.checkBack]] : [])))
    const view = mine.map(c => ({ sessionId: c.sessionId, status: c.status, updatedAt: c.updatedAt && Math.max(c.updatedAt, c.openedAt ?? 0), takes: c.takes, open: hasOpenWork(s.progress.find(p => p.sessionId === c.sessionId)), stopped: s.archive.some(a => a.sessionId === c.sessionId) }))
    for (const id of dueCheckBacks(Date.now(), view, cb)) {
      noteCheckBack(id)
      const text = checkBackText(cb[id]).trim()
      checkSent.set(id, text)
      const sent = await sendToChat(id, text)
      if (sent !== true) { noteCheckBack(id, Date.now(), -1); log.warn(`Check-back not sent to ${id.slice(0, 8)}: ${sent}`) }
    }
    // Approved or ended chats drop the setting.
    for (const c of mine) if (cb[c.sessionId] && s.archive.some(a => a.sessionId === c.sessionId)) void setCheckBack(c.sessionId, null).catch(() => undefined)
  }

  // Worktree folders with a live chat, so one that ends is cleaned up.
  const wtSeen = new Map<string, number | undefined>()
  const boxSeen = new Set<string>()
  let boxSweptAt = 0
  // Merge all on its own after 15 quiet minutes per repo (mergeDue).
  const mergeClock: MergeClock = { seen: new Set(), since: new Map(), fired: new Map() }

  // To-do items started in this window (auto or Run), never auto-started again: a chat that keeps failing to start would loop.
  const autoTried = new Set<string>()
  let autoBusy = false
  // Chats resumed after a usage limit, by session id: their project counts as busy, and their items stay theirs, until live or past the grace.
  const resumed = new Map<string, { at: number; folder: string }>()
  // When a folder's last auto claim failed (offline, origin rejecting, taken): autoStartPlan waits SYNC_MS, a success clears it.
  const claimFailed = new Map<string, number>()
  const resumedIds = (now = Date.now()) => {
    for (const [id, r] of resumed) if (now - r.at > START_GRACE_MS) resumed.delete(id)
    return [...resumed.keys()]
  }

  const liveIds = () => new Set([...hub.get().chats.filter(c => c.live).map(c => c.sessionId), ...heldClaims() ?? hub.get().starting ?? []])
  // Claimed, terminal not open yet.
  const preparing = new Set<string>()
  const heldClaims = () => { const open = codexClaims(); return open && [...new Set([...preparing, ...open])] }
  const prepare = (id: string, on: boolean) => { if (on) preparing.add(id); else preparing.delete(id); hub.set({ starting: heldClaims() ?? hub.get().starting }) }

  /** The inputs autoStartPlan and holdReason share for one folder. resumed, failed and tried starts belong to this window, so only its own folder gets them. */
  function gateFor(folder: string, on: boolean, own: boolean, pressure?: number) {
    const s = hub.get(), now = Date.now(), chats = s.chats
    const queue = {
      todo: s.todos?.[folder]?.todo ?? [], tried: own ? autoTried : new Set<string>(), now,
      trees: s.ship?.flatMap(r => r.trees.map(t => t.name)),
    }
    const started = own ? [...resumed.values()].filter(r => r.folder === folder).map(r => r.at) : []
    return {
      // The project's own pilot wins over the global switch; other chats in the project no longer hold it.
      on, pilot: s.todos?.[folder]?.pilot, sync: s.todos?.[folder]?.sync, folder, ...queue,
      live: liveIds(),
      ...(pressure === undefined ? {} : { memory: { level: pressure, chats: chats.filter(c => c.live).length } }),
      ...todoUsage(queue, s),
      resumed: started.length ? Math.max(...started) : undefined,
      failedAt: own ? claimFailed.get(folder) : undefined,
      links: s.links, label: (id: string) => chats.find(c => c.sessionId === id)?.name ?? id.slice(0, 8),
      // A wait on a finished chat is dropped; a handoff is followed to the chat that took over.
      open: (id: string) => { const t = follow(s, id); return outcomeIn(s, t, now).finished ? undefined : t },
    }
  }

  /** Every folder's hold from the shared state, so windows that see the same state show the same text; set only when it changed. */
  function showHolds(on: boolean, own?: string, pressure?: number): void {
    for (const folder of Object.keys(hub.get().todos ?? {})) {
      const hold = holdReason(gateFor(folder, on, folder === own, pressure)) ?? null
      if (JSON.stringify(hub.get().todos?.[folder]?.plan?.hold ?? null) !== JSON.stringify(hold)) holdShown(folder, hold)
    }
  }

  /** Chats that ended on a usage limit come back once it resets; with Auto-start on, an idle project starts its next to-do item. */
  async function keepGoing(): Promise<void> {
    const s = hub.get()
    const pressure = await readMemoryPressure()
    // A tied Codex terminal takes its continue typed in, so it counts as gone here; after a crash it is just running.
    const live = (id: string, restarted: boolean) => s.chats.some(c => c.sessionId === id && c.live) && (restarted || !codexTied(id))
    hub.pauseTick()
    releaseHeld()
    void learnTick()
    for (const r of hub.goneDue(live, Date.now(), hub.reopening() && holdForLoad('Reopening your chats'))) {
      if (r.restarted && approved(r.sessionId)) continue
      const text = r.restarted ? (r.restarted === 'busy' ? RESTARTED : undefined) : (r.paused ? pauseText : continueText)(r.agents), chat = s.chats.find(c => c.sessionId === r.sessionId)
      if (text && r.ai === 'codex' && chat && codexTied(r.sessionId)) {
        void sendToCodex(chat, text).then(problem => { if (problem) log.warn(`Could not continue Codex ${r.sessionId.slice(0, 8)} after its usage limit: ${problem}`) })
        continue
      }
      resumed.set(r.sessionId, { at: Date.now(), folder: projectOf(r.cwd) })
      void resumeChat(r.sessionId, r.ai ?? 'claude', text, r.cwd).then(problem => { if (problem) log.warn(`Could not resume ${r.sessionId.slice(0, 8)} after ${r.restarted ? 'the restart' : 'its usage limit'}: ${problem}`) })
    }
    // Read fresh: another window may have turned it off since this one started.
    const on = d.store()?.get<{ autoStart?: boolean }>(d.controlsKey)?.autoStart !== false
    const ws = workspace()
    // Holds show for every folder, with or without a window of its own; only the own folder auto-starts.
    const own = ws ? projectOf(ws) : undefined
    showHolds(on, own, pressure)
    if (autoBusy || !ws || !own) return
    const folder = own
    // newChat refuses a folder the project list does not have yet; wait for it rather than burn the item.
    if (folder === os.homedir() || folder === path.parse(folder).root || !s.projects.some(p => p.path === folder)) return
    // Not awaited: the next start never waits for a sort.
    void organizeTick(folder, claudeUsage).catch(err => log.warn('Auto organize failed:', err))
    void cardTick(claudeUsage)
    autoBusy = true
    try {
      if (!s.todos?.[folder]) await loadTodos([folder])
      const plan = autoStartPlan({ ...gateFor(folder, on, true, pressure), busy: false })
      if (!plan) return
      log.info(`Auto-start in ${folder}: ${plan.items.map(t => t.id).join(', ')}`)
      if (await runInNewChat(plan.folder, plan.items)) claimFailed.delete(folder)
      else claimFailed.set(folder, Date.now())
    } finally { autoBusy = false }
  }

  /** Claude gets its id here. Codex gets one when the terminal is tied to a rollout. */
  async function startChat(asked: string, m: Extract<WebviewToExtensionMessage, { type: 'hub-new-chat' }>, todo?: { claim: string; label?: RunLabel; code: boolean; beside: boolean }): Promise<string | undefined> {
    const folder = todo ? asked : chatProject(asked, hub.get().projects), tree = folder === asked || m.research ? undefined : claimTree(asked)
    const ai = m.ai ?? 'claude', claude = ai === 'claude', codex = onCodex(ai)
    const loop = (claude || codex) && m.loop?.mode !== 'turn' ? m.loop : undefined
    const at = Date.now(), after = { folder, waitOn: m.waitOn, loop, loopAt: at, smartLoop: m.smartLoop, ...(todo ? { claim: todo.claim } : {}) }
    const id = todo?.claim ?? (claude && (m.waitOn?.length || m.group || loop || m.smartLoop) ? randomUUID() : undefined)
    const prompt = loop?.mode === 'autopilot' ? autopilotPrompt(loop.hours, at) : loop?.mode === 'goal' ? loopPrompt(true, loop.doneWhen)
      : codex && loop?.mode === 'timer' && loop.text && !m.text?.trim() ? loop.text : ''
    const text = [m.text, !todo && takeSeeded(folder), prompt].filter(Boolean).join('\n\n') || m.text
    if (codex && !text?.trim() && (loop || m.waitOn?.length || m.group)) return 'a Codex chat needs a first message before it can loop, wait or join a group'
    // Beside another to-do chat it never shares the checkout; newChat leaves a folder with no repo as it is.
    const worktree = tree ?? m.worktree ?? (!!todo?.beside || hub.get().controls.switchboard.codeWorktrees !== false && (loop?.mode === 'autopilot' ? !m.research : !!todo?.code))
    const { model, effort, ultracode, advisor, auto, research, workbench } = m
    const picks = { model, effort, ultracode, advisor, auto, research, workbench, container: claude ? m.container : undefined }
    const run: RunOpts = Object.fromEntries(Object.entries(picks).filter(([, v]) => v !== undefined))
    const problem = await newChat(folder, text, m.remote, m.branch, ai, m.tools, id, !!todo, todo?.label, m.group, codex ? after : undefined, worktree, Object.keys(run).length ? run : undefined)
    if (!problem && claude && id) applyChatStart(id, after, pendingWaits)
    return problem
  }

  /**
   * Claims the items for a fresh chat id on the stored list before it starts, so two windows or taps cannot both start
   * them; false when they were taken meanwhile. manual: the Run button (claimItems). A chat that cannot start frees them.
   * A Codex chat takes the claim over once it has an id.
   */
  async function runInNewChat(folder: string, items: TodoItem[], manual = false, picked?: TodoOpts): Promise<boolean | string> {
    const sessionId = randomUUID()
    const live = liveIds()
    // On before the claim shows, so no page calls the item stopped.
    prepare(sessionId, true)
    const ids = items.map(t => t.id)
    const claimed = await claimTodo(folder, ids, sessionId, live, manual, undefined, autoTried).catch(err => {
      prepare(sessionId, false)
      startFailed(folder, ids, 'Could not update the to-do list.')
      throw err
    })
    if (!claimed) { prepare(sessionId, false); return false }
    const unmark = () => changeTodo(folder, d => items.reduce((out, t) => (d.todo.find(x => x.id === t.id)?.chat === sessionId ? startTodo(out, t.id, undefined) : out), d))
    // The claim gave them a run number; read them back for the chat's label.
    const fresh = hub.get().todos?.[folder]?.todo ?? []
    const claimedItems = items.map(t => fresh.find(x => x.id === t.id) ?? t)
    const label = runLabel(claimedItems, folder)
    const opts = picked ?? claimedItems.at(-1)?.opts
    // The prompt's own wording ("add it to the to-do") reads as code work.
    const code = codeTask(claimedItems.map(t => t.text).join('\n'))
    const others = runningChats(fresh, live, Date.now())
    others.delete(sessionId)
    const result = startChat(folder, { type: 'hub-new-chat', path: folder, remote: false, text: runMessage(claimedItems), ...opts }, { claim: sessionId, label, code, beside: others.size > 0 }).catch(err => (err as Error).message).then(async problem => {
      prepare(sessionId, false)
      if (!problem) return true
      await unmark().catch(err => log.warn('Could not release the to-do claim:', err))
      startFailed(folder, ids, redact(problem))
      return refuse(problem)
    })
    return manual ? result : true
  }

  /**
   * A full Codex chat has no usage mod to write its note: Switchboard writes one (folder,
   * branch, plan, last prompt) and starts the next Codex chat on it, once per chat.
   */
  async function codexHandoffs(chats: ChatRow[]): Promise<void> {
    const ws = workspace()
    const due = dueForHandoff(chats, d.state().handedOff, ws, Date.now(), d.state().codexBusySince)
    const held = fullCodex(chats, d.state().handedOff, ws).filter(c => !due.includes(c) && !approved(c.sessionId))
    hub.setCodexWaits(held.map(c => ({ sessionId: c.sessionId, tasks: 1, next: `v${chainVersion(c.name) + 1}`, since: d.state().codexBusySince.get(c.sessionId) ?? Date.now() })))
    for (const c of due) {
      d.state().codexBusySince.delete(c.sessionId)
      // A full context with Codex near its limit too: the fresh chat would stop on the limit, so Claude takes it.
      await handCodexOff(c, !c.nemotron && codexFull([...hub.get().live.flatMap(l => l.limits), ...(hub.get().codexKept ?? [])], resetMs) ? 'claude' : 'codex')
    }
  }

  // Approved is done: no fresh chat. Read from disk, as another window may have taken the approval.
  const approved = (id: string) => readArchive().some(a => a.sessionId === id && a.approvedAt)

  const handAgainAt = new Map<string, number>()
  /** Continues a Codex chat in a fresh chat on ai from a handoff note; the old one closes once idle. */
  async function handCodexOff(c: ChatRow, ai: 'codex' | 'claude', why?: string): Promise<boolean> {
    // The context-full and limit paths both run each refresh: the first one wins.
    if (d.state().handedOff.has(c.sessionId)) return false
    if (approved(c.sessionId) || (handAgainAt.get(c.sessionId) ?? 0) > Date.now()) return false
    const mark = (on: boolean) => {
      if (on) d.state().handedOff.add(c.sessionId)
      else d.state().handedOff.delete(c.sessionId)
      void d.store()?.update(d.handedKey, [...d.state().handedOff].slice(-200))
    }
    mark(true)
    const project = projectName(c.cwd)
    const plan = await newestPlanFile(c.cwd)
    const file = codexFiles.get(c.sessionId)
    const prompt = file ? lastCodexPrompt(await rolloutLines(file)) : undefined
    const note = path.join(os.homedir(), '.claude', 'handoffs', project, handoffFile(project, planLabel(plan), c.sessionId))
    try {
      await fs.promises.mkdir(path.dirname(note), { recursive: true })
      const goal = readProfiles([c.sessionId])[c.sessionId]?.budget?.autopilot ? undefined : goalFor(c.cwd, c.sessionId)
      await fs.promises.writeFile(note, codexNote({ project, cwd: c.cwd, branch: headBranch(c.cwd) ?? 'unknown', plan, prompt, why }) + (goal ? `\n${goalHandoffLine(goal)}\n` : ''))
    } catch (err) {
      // Unmarked, so the next refresh tries again.
      mark(false)
      log.warn('A Codex handoff note could not be written:', err)
      return false
    }
    const started = await continueInFreshChat({ sessionId: c.sessionId, cwd: c.cwd, note, plan, name: c.name, ai }, workspace()).catch(err => {
      log.warn('A Codex handoff could not start its fresh chat:', err)
      return false
    })
    if (!started) {
      // Ollama off or a key removed: tried again later, not on every refresh, as each try shows its warning.
      handAgainAt.set(c.sessionId, Date.now() + HAND_AGAIN_MS)
      mark(false)
      return false
    }
    d.state().closingCodex.add(c.sessionId)
    // A retry would resume the old chat at the reset and run the task twice.
    hub.dropRetry(c.sessionId)
    return true
  }
  return { refreshChats, startChat, runInNewChat, sendCodexWrap, checkBackDropped }
}
