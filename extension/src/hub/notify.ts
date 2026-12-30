/**
 * What Kenneth sees when a chat finishes or asks something: a VS Code notification,
 * a macOS one with a sound (a toast on Windows), and on Done the commit message in Source Control. Best effort:
 * a failure here never touches the chat. Finished chats and AWS sign-in also go out as Web Push.
 */
import * as vscode from 'vscode'
import { execFile } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { hub } from './hub-service'
import { readArchive, trendOf } from './chains'
import { focusChat } from './actions'
import { noticeKind, noticeText } from './background'
import { phoneChange, pushText } from './phone'
import { sendPush } from './web-push'
import { desktopNotice, doneText, fillDraftBox, fillRepos, notifyStep, indefiniteText, todayText, trendText, type Box } from './progress'
import type { ChatProgress, ChatState, DailyTrend, StuckItem } from './types'

const titleOf = (p: ChatProgress) => hub.get().chats.find(c => c.sessionId === p.sessionId)?.name ?? p.cwd.split(/[\\/]/).pop() ?? 'A chat'

function mac(title: string, text: string): void {
  const n = desktopNotice(title, text)
  if (n) execFile(n.cmd, n.args, { env: { ...process.env, ...n.env }, windowsHide: true, timeout: 15_000 }, () => {})
}

/** The VS Code side of a notice: a pop-up with its button, a status bar line, or nothing when the system notice every caller sends is enough. */
function toast(warn: boolean, text: string, button?: string, act?: () => void): void {
  text = noticeText(text)
  const kind = noticeKind(hub.get().controls.switchboard)
  if (kind === 'system') return
  if (kind === 'status') { vscode.window.setStatusBarMessage(`$(bell) ${text}`, 20_000); return }
  const b = button ? [button] : []
  void (warn ? vscode.window.showWarningMessage(text, ...b) : vscode.window.showInformationMessage(text, ...b)).then(c => { if (c && act) act() })
}

// Repo root to what Switchboard last put in its box and which chat wrote what; anything else there is Kenneth's.
const boxes = new Map<string, Box>()
// Session, repo and message this window already filled, so a repeat hook on a Done chat fills nothing twice.
const filled = new Set<string>()
// Session to what it was last notified about, so a repeat Done or question shows once.
const notified = new Map<string, string>()

/** A Done chat's commit messages into the Source Control boxes of this window's open repos: the plain one to the repo holding
 * its folder, each "Commit message (<folder>)" one to that repo. Every window runs it for every chat, mirrored ones too,
 * so a repo open in another window still gets its message. Merged on top of whatever the box holds. */
const gitRepos = () => vscode.extensions.getExtension<{ getAPI(v: 1): { repositories: { rootUri: vscode.Uri; inputBox: { value: string } }[] } }>('vscode.git')?.exports?.getAPI(1)?.repositories ?? []

export function fillBoxes(p: ChatProgress | undefined): void {
  if (p?.state !== 'done') return
  try { fillRepos(gitRepos(), p, boxes, filled) } catch { /* no git extension: Copy on the card still works */ }
}

/** Write commit message's text into root's Source Control box, unless Kenneth typed there. */
export function fillDraft(root: string, text: string): 'filled' | 'typed' | 'missing' {
  try { return fillDraftBox(gitRepos(), root, text, boxes) } catch { return 'missing' }
}

export function notify(change: { from?: ChatState; to: ChatProgress }): void {
  const p = change.to
  const n = notifyStep(notified.get(p.sessionId), p)
  if (n.key === undefined) notified.delete(p.sessionId)
  else notified.set(p.sessionId, n.key)
  if (!n.show) return
  const title = titleOf(p)
  if (hub.get().controls.switchboard.phone && !(p.limited && hub.get().pause)) phoneChange(p, title)
  const push = pushText(p, hub.get().archive.find(a => a.sessionId === p.sessionId)?.approvedAt)
  if (push) void sendPush(title, push, { chat: p.sessionId })
  if (p.state === 'done') {
    fillBoxes(p)
    const what = doneText(p)
    mac(title, what)
    toast(false, `Switchboard: ${title}: ${what.replace(/[.!?]$/, '')}.`, 'Show', () => focusChat(p.sessionId))
  } else if (p.state === 'needs-you') {
    mac(title, p.question ?? 'Needs you')
    toast(true, `Switchboard: ${title}${p.limited ? ':' : ' asks:'} ${p.question ?? 'needs you'}`, p.limited ? 'Show' : 'Answer', () => focusChat(p.sessionId))
  }
}

/** One notice per stuck item; the hub hands each over once (unseenStuck, dueFix). fixed: auto-fix acted on it. */
export function notifyStuck(i: StuckItem, now = Date.now(), how: 'stuck' | 'fixed' = 'stuck'): void {
  const title = hub.get().chats.find(c => c.sessionId === i.sessionId)?.name ?? 'A chat'
  const min = Math.max(1, Math.round((now - i.since) / 60_000))
  const use = [i.cpu !== undefined && `CPU ${Math.round(i.cpu)}%`, i.rss !== undefined && `${(i.rss / 1024 ** 3).toFixed(1)} GB`].filter(Boolean).join(', ')
  const text = `${how === 'fixed' ? 'Fixed' : 'Stuck'}: ${i.what} for ${min} min${use ? ` (${use})` : ''}`
  mac(title, text)
  toast(true, `Switchboard: ${title}: ${text}.`, 'Show', () => focusChat(i.sessionId))
}

/** A chat with stuck items waiting on Kenneth: nothing is fixed until he answers. */
export function notifyPaused(sessionId: string, why: string): void {
  const title = hub.get().chats.find(c => c.sessionId === sessionId)?.name ?? 'A chat'
  mac(title, `Paused, waiting on you for ${why}`)
  toast(true, `Switchboard: ${title}: paused, waiting on you for ${why}.`, 'Show', () => focusChat(sessionId))
}

/** Run indefinitely ended; the mod's usage and reason ride along. */
export function notifyIndefiniteDone(sessionId: string, usage?: string, reason?: string): void {
  const title = hub.get().chats.find(c => c.sessionId === sessionId)?.name ?? 'A chat'
  // Kept a moment before, by noteLoopEnd.
  const end = hub.get().loopEnds?.find(e => e.sessionId === sessionId && Date.now() - e.endedAt < 60_000)
  const text = indefiniteText(title, usage, reason, end)
  mac(title, text)
  void sendPush(title, text.replace(`Switchboard: ${title}: `, ''), { chat: sessionId })
  toast(false, text, 'Show', () => focusChat(sessionId))
}

/** Automatic merge-all finished: what went into main and what stayed. */
export function notifyMerged(project: string, text: string): void {
  mac(`${project}: worktrees`, text)
  toast(false, `Switchboard: ${project}: ${text}`)
}

/** An AWS session about to end, with one tap to sign in again in its Chrome profile. */
export function notifyAwsExpiry(profile: string, leftMs: number, signIn: () => void): void {
  const label = hub.get().aws.find(a => a.name === profile)?.label
  const text = `AWS sign-in for ${label ? `${label} (${profile})` : profile} ends in about ${Math.max(1, Math.round(leftMs / 60_000))} min`
  mac('AWS', text)
  void sendPush('AWS', text)
  toast(true, `Switchboard: ${text}.`, 'Sign in again', signIn)
}

/** A web login agents use landed on a sign-in page, with one tap to open its sign-in window. */
export function notifyLoginExpired(app: string, label: string, signIn: () => void): void {
  const text = `${app} ${label} needs signing in again before agents can use it`
  mac('Sign-ins', text)
  void sendPush('Sign-ins', text)
  toast(true, `Switchboard: ${text}.`, 'Sign in again', signIn)
}

// Fixed at 6 pm. One file stamps the day, so only the first window to look sends it.
const SUMMARY_HOUR = 18
const SENT = path.join(os.homedir(), '.claude', 'switchboard', 'today-sent')
/** Once a day after SUMMARY_HOUR: one notification for every chat that finished, is almost done, or needs Kenneth. */
export function dailySummary(now = Date.now()): void {
  const d = new Date(now)
  if (d.getHours() < SUMMARY_HOUR) return
  const day = d.toDateString()
  try { if (fs.readFileSync(SENT, 'utf8') === day) return } catch { /* never sent */ }
  try { fs.writeFileSync(SENT, day) } catch { return }
  const text = [todayText(hub.get().progress, titleOf, now), trendText(dailyTrend(now))].filter(Boolean).join('. ')
  if (!text) return
  mac('Switchboard today', text)
  toast(false, `Switchboard today: ${text}.`)
}

/** Yesterday's chats run, cost, approved and sent back, each against the day before and the same weekday last week (local hub archive). */
export function dailyTrend(now = Date.now()): DailyTrend {
  return trendOf(readArchive(), now)
}

/** A research run was saved: a notice that opens the hub, and a phone push when phone mode is on. */
export function notifyResearchDone(question: string): void {
  const text = `Research done: ${question}`
  toast(false, text, 'View', () => void vscode.commands.executeCommand('agentVisualizer.open'))
  if (hub.get().controls.switchboard.phone) void sendPush('Research', text)
}
