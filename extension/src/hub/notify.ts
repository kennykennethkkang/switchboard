/**
 * What Kenneth hears when a chat finishes or asks something. Every event is a row in the Notifications list (news.ts) and is told in one
 * place (tell.ts): the page he looks at, this computer, or his phone. On Done the commit message goes in Source Control too.
 * Best effort: a failure here never touches the chat.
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
import { hasPhone, sendPush } from './web-push'
import { desktopNotice, doneText, fillDraftBox, fillRepos, notifyStep, indefiniteText, todayText, trendText, type Box } from './progress'
import { codexFirst } from './ais'
import { addNews, dueAgain, dueLater, newsTitle, readLater, readNews, toldNews } from './news'
import { stampedChats } from './approve'
import { waitsFor } from './later'
import { createLogger } from '../logger'
import { projectName } from './projects'
import { editorApp, installNotifier, sendNotice } from './notifier'
import { inQuiet, isAway, isWatched, placeFor } from './tell'
import type { ChatProgress, ChatState, DailyTrend, News, StuckItem } from './types'

const log = createLogger('Notices')
const titleOf = (p: ChatProgress) => hub.get().chats.find(c => c.sessionId === p.sessionId)?.name ?? p.cwd.split(/[\\/]/).pop() ?? 'A chat'

type Event = Omit<News, 'at' | 'title' | 'told' | 'read' | 'was' | 'n'> & {
  title?: string
  /** After the title, as in "Shop checkout asks you". */
  what: string
  warn?: boolean
  /** Told in quiet hours too, without a sound. */
  urgent?: boolean
  /** Not for the phone: a call says it, or it can wait. */
  noPhone?: boolean
  /** Switchboard calls him about it; a call that fails is told as any other. */
  call?: () => Promise<{ code: number } | undefined> | undefined
  /** Nothing new to him: kept as read, told nowhere. */
  known?: boolean
  act?: { word: string; run: () => void }
}
const WAIT_MS = 60_000, SAME_MS = 30_000

function nameFor(event: Event): string {
  const { chats, progress } = hub.get()
  const chat = chats.find(c => c.sessionId === event.chat), p = progress.find(x => x.sessionId === event.chat)
  const cwd = event.cwd ?? chat?.cwd ?? p?.cwd, first = event.chat && codexFirst.get(event.chat)
  return event.title ?? newsTitle(chat?.name, chat?.project ?? (cwd && projectName(cwd)), event.chat, first ? [first] : p?.asked)
}

/** Keeps the event in the list, then tells it in one place. */
function tell(event: Event, at = Date.now()): void {
  const { what, warn: _w, urgent: _u, noPhone: _p, known, act: _a, call, title: _t, ...rest } = event, chat = hub.get().chats.find(c => c.sessionId === event.chat)
  let row: News = { ...rest, title: nameFor(event), at, ...(chat && !event.cwd ? { cwd: chat.cwd } : {}), ...(known ? { read: true, told: 'list' as const } : {}) }
  try {
    const kept = addNews(row)
    // Another window has it.
    if (!kept) return
    row = kept.row
    hub.set({ news: readNews() })
    // A loop's end and its chat's last Done come together.
    if (kept.old && at - kept.old.at < SAME_MS && [row.kind, kept.old.kind].sort().join() === 'done,loop') return
  } catch { /* not kept, still told */ }
  if (!known) deliver(row, event)
}

/** Tells a kept row in one place. text: what it says there, when not the row's own. */
function deliver(row: News, { what, warn, urgent, noPhone, act, call }: Pick<Event, 'what' | 'warn' | 'urgent' | 'noPhone' | 'act' | 'call'>, text = row.text): void {
  const send = async (again: boolean) => {
    const sb = hub.get().controls.switchboard
    const to = placeFor({ watching: isWatched(), away: await isAway().catch(() => undefined), phone: !noPhone && hasPhone(), when: sb.phoneWhen, quiet: inQuiet(sb.quietHours, Date.now()), urgent })
    // It had its minute on a page in front of him.
    if (again && to.place === 'page') return
    if (to.push) void sendPush(`${row.title} ${what}`, text, row.chat && row.kind !== 'research' ? { chat: row.chat } : { notice: row.id })
    const told = to.place === 'desk' && !desk({ ...row, text }, what, !!warn, to.sound, act) ? 'list' : to.place
    try { toldNews(row, told); hub.set({ news: readNews() }) } catch { /* the page shows no note for it */ }
    if (told === 'page') setTimeout(() => { if (open()) void send(true) }, WAIT_MS)
  }
  const open = () => readNews().some(n => n.id === row.id && n.at === row.at && !n.read)
  const rung = call?.()
  if (!rung) return void send(false)
  try { toldNews(row, 'phone'); hub.set({ news: readNews() }) } catch { /* the call still goes */ }
  void rung.then(r => { if (r && r.code !== 0 && open()) void send(false) })
}

/** This computer, in the way he picked; false when he picked none. */
function desk(row: News, what: string, warn: boolean, sound: boolean, act?: Event['act']): boolean {
  const kind = noticeKind(hub.get().controls.switchboard)
  if (kind === 'off') return false
  if (kind === 'system') {
    const ring = !sound ? '' : warn ? 'Ping' : 'Glass', n = desktopNotice(row.title, row.text, process.platform, what, ring)
    if (n) {
      const plain = () => { execFile(n.cmd, n.args, { env: { ...process.env, ...n.env }, windowsHide: true, timeout: 15_000 }, () => {}) }
      const bin = process.platform === 'darwin' ? installNotifier(path.join(__dirname, '..', 'notifier', 'app')) : undefined
      if (bin) void sendNotice(bin, { id: row.id, title: row.title, what, text: row.text, sound: ring, app: editorApp(vscode.env.appRoot) }, plain)
      else plain()
      return true
    }
  }
  const text = noticeText(`${row.title} ${what}: ${row.text}`)
  if (kind === 'status') vscode.window.setStatusBarMessage(`$(bell) ${text}`, 20_000)
  else void (warn ? vscode.window.showWarningMessage : vscode.window.showInformationMessage)(text, ...(act ? [act.word] : [])).then(c => { if (c && act) act.run() })
  return true
}
const toChat = (id: string, word = 'Show') => ({ word, run: () => { void focusChat(id) } })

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
  if (n.show) tellChat(p)
}

/** back: a question he put off, told as new; it gets no second call. */
function tellChat(p: ChatProgress, back = false): void {
  // A usage pause rings once for all its chats.
  const calls = !back && !!hub.get().controls.switchboard.phone && !(p.limited && hub.get().pause) && !inQuiet(hub.get().controls.switchboard.quietHours, Date.now())
  const push = pushText(p, hub.get().archive.find(a => a.sessionId === p.sessionId)?.approvedAt)
  const old = back && p.state === 'needs-you' ? readNews().find(r => r.id === `chat:${p.sessionId}`) : undefined
  const row = { id: `chat:${p.sessionId}`, chat: p.sessionId, cwd: p.cwd, ...(old ? { again: old.again ?? old.at } : {}), noPhone: calls, ...(calls ? { call: () => phoneChange(p, titleOf(p)) } : {}) }
  if (p.state === 'done') {
    fillBoxes(p)
    tell({ ...row, kind: 'done', what: 'is done', text: doneText(p), known: !push, act: toChat(p.sessionId) })
  } else if (p.state === 'needs-you') tell({ ...row, kind: 'ask', what: p.limited ? 'is paused' : push ? 'waits for your Approve' : 'asks you', text: p.question ?? 'Needs you', warn: true, act: toChat(p.sessionId, p.limited ? 'Show' : 'Answer') })
}

/** A row he put off, told as new when its time comes. */
function tellBack(id: string): void {
  const s = hub.get(), chat = id.startsWith('chat:') ? id.slice(5) : undefined
  const p = s.progress.find(x => x.sessionId === chat), stuck = s.stuck?.find(i => i.sessionId === chat), loop = s.loopEnds?.find(e => e.sessionId === chat && !e.seen && e.you.length)
  if (p?.state === 'needs-you' || p?.state === 'done') return tellChat(p, true)
  if (stuck) return notifyStuck(stuck)
  const row = { id, ...(chat ? { chat, act: toChat(chat) } : {}) }, out = readNews().find(n => n.id === id && n.kind === 'signin')
  if (loop) tell({ ...row, cwd: loop.cwd, kind: 'loop', what: 'ended its run', text: `${loop.you.length} ${loop.you.length === 1 ? 'step' : 'steps'} for you` })
  else if (out) tell({ id, kind: 'signin', aws: out.aws, login: out.login, title: out.title, what: 'needs a sign-in', text: out.text, warn: true, urgent: true })
  else if (!chat) tell({ ...row, kind: 'research', title: 'A better rule to try', what: 'is ready', text: 'Look at it on Home' })
  else if (s.repo?.sessionId === chat && s.repo.ci?.conclusion === 'failure') tell({ ...row, kind: 'stuck', what: 'has failed checks', text: 'The checks on GitHub failed', warn: true })
  else tell({ ...row, kind: 'research', what: 'has an offer', text: 'A research report could settle this' })
}

/** Rows whose time is here, and questions that got no answer. In quiet hours the questions wait until those end. */
export function noticeTick(): void {
  try {
    const back = dueLater(hub)
    if (back.length) hub.set({ later: readLater(), news: readNews() })
    back.forEach(tellBack)
    const sb = hub.get().controls.switchboard
    if (sb.askAgain === false || inQuiet(sb.quietHours, Date.now())) return
    const rows = dueAgain(hub), closing = new Set(stampedChats(hub.get().progress))
    if (rows.length) hub.set({ news: readNews() })
    for (const r of rows) deliver(r, { what: closing.has(r.chat!) ? 'waits for your Approve' : 'asks you', warn: true, act: toChat(r.chat!, 'Answer') }, `${waitsFor(r.at - r.again!)}: ${r.text}`)
  } catch (err) { log.warn('Notices not looked at:', err) }
}

/** One notice per stuck item; the hub hands each over once (unseenStuck, dueFix). fixed: auto-fix acted on it. */
export function notifyStuck(i: StuckItem, now = Date.now(), how: 'stuck' | 'fixed' = 'stuck'): void {
  const min = Math.max(1, Math.round((now - i.since) / 60_000))
  const use = [i.cpu !== undefined && `CPU ${Math.round(i.cpu)}%`, i.rss !== undefined && `${(i.rss / 1024 ** 3).toFixed(1)} GB`].filter(Boolean).join(', ')
  const text = `${how === 'fixed' ? 'Fixed' : 'Stuck'}: ${i.what} for ${min} min${use ? ` (${use})` : ''}`
  tell({ id: `chat:${i.sessionId}`, kind: 'stuck', chat: i.sessionId, what: how === 'fixed' ? 'was stuck' : 'seems stuck', text, warn: true, urgent: how === 'stuck', act: toChat(i.sessionId) }, now)
}

/** A chat with stuck items waiting on Kenneth: nothing is fixed until he answers. */
export function notifyPaused(sessionId: string, why: string): void {
  tell({ id: `chat:${sessionId}`, kind: 'stuck', chat: sessionId, what: 'is paused', text: `Waiting on you for ${why}`, warn: true, urgent: true, act: toChat(sessionId) })
}

/** Run indefinitely ended; the mod's usage and reason ride along. */
export function notifyIndefiniteDone(sessionId: string, usage?: string, reason?: string): void {
  // Kept a moment before, by noteLoopEnd.
  const end = hub.get().loopEnds?.find(e => e.sessionId === sessionId && Date.now() - e.endedAt < 60_000)
  const text = indefiniteText('', usage, reason, end).replace(/^[\s:]*(?:Switchboard)?[\s:]*/, '')
  tell({ id: `chat:${sessionId}`, kind: 'loop', chat: sessionId, cwd: end?.cwd, what: 'ended its run', text, act: toChat(sessionId) })
}

/** Automatic merge-all finished: what went into main and what stayed. */
export function notifyMerged(project: string, text: string): void {
  tell({ id: `merge:${project}`, kind: 'merge', title: project, what: 'worktrees', text, noPhone: true })
}

/** An AWS session about to end, with one tap to sign in again in its Chrome profile. */
export function notifyAwsExpiry(profile: string, leftMs: number, signIn: () => void): void {
  const label = hub.get().aws.find(a => a.name === profile)?.label
  const text = `AWS sign-in for ${label ? `${label} (${profile})` : profile} ends in about ${Math.max(1, Math.round(leftMs / 60_000))} min`
  tell({ id: `aws:${profile}`, kind: 'signin', aws: profile, title: 'AWS', what: 'needs a sign-in', text, warn: true, urgent: true, act: { word: 'Sign in again', run: signIn } })
}

/** A web login agents use landed on a sign-in page, with one tap to open its sign-in window. */
export function notifyLoginExpired(app: string, id: string, name: string, label: string, signIn: () => void): void {
  const body = `${label} needs signing in again before agents can use it`
  tell({ id: `login:${app}/${id}`, kind: 'signin', login: { app, id }, title: name, what: 'needs a sign-in', text: body, warn: true, urgent: true, act: { word: 'Sign in again', run: signIn } })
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
  tell({ id: 'day', kind: 'day', title: 'Today', what: 'in short', text, noPhone: true }, now)
}

/** Yesterday's chats run, cost, approved and sent back, each against the day before and the same weekday last week (local hub archive). */
export function dailyTrend(now = Date.now()): DailyTrend {
  return trendOf(readArchive(), now)
}

/** A research run was saved; its notice opens the hub. added: Ask more put a part in a report he has. */
export function notifyResearchDone(question: string, research: string, chat: string, cwd?: string, added?: boolean): void {
  tell({ id: `research:${research}`, kind: 'research', research, chat, cwd, what: added ? 'added to your report' : 'finished a report', text: added ? `Added to your report: ${question}` : question, act: { word: 'View', run: () => { void vscode.commands.executeCommand('agentVisualizer.open') } } })
}
