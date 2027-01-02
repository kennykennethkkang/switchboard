'use client'
import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { readStore, writeStore } from '@/lib/store'
import { nemotronLabel, type NemotronRef } from '@/lib/nemotron'
import { useHub, type Did } from '@/hooks/use-hub'
import { chatProjects, hideDone, inProjects, liveChats, projectName } from '@/lib/archive'
import { editorName } from '@/lib/editor'
import { ApproveBar } from './approve'
import { approveBlock, reviewQueue } from '@/lib/approve'
import { saysItself } from '@/lib/said'
import { defaultCommands, helpCommands, switcherItems, type SwitchItem } from '@/lib/switcher'
import { chatShown, isBusy } from '@/lib/chat-state'
import { CODER_PAGES, isMap, pageOf, pageTitle, pageBlurb, type Page } from '@/lib/route'
import { dayNumbers, hubCounts, nowLanes, picked } from '@/lib/now'
import { todayView } from '@/lib/today'
import { projectOf } from '@/lib/flow-map'
import { byNeed, taskTotals } from '@/lib/progress'
import { roleModels } from '@/lib/gear-rows'
import { limitMeters } from '@/lib/limits'
import { boxNote } from '@/lib/message-box'
import { dockWord } from '@/lib/dock'
import { useDock } from '@/hooks/use-dock'
import { tuckNext } from '@/lib/tuck'
import { ChatCards, History, ProjectFilter, type Card } from './chat-cards'
import { ChatPicture } from './chat-picture'
import { StopChat } from './stop-chat'
import { MessageBox } from './message-box'
import { ChangesPanel } from './changes'
import { GitPanel } from './git-panel'
import { ShipCard } from './ship-card'
import { TodoPanel } from './todo-panel'
import { busiestTodo, finishUp, openCount, planFolder, todoChips, upNext, withHome } from '@/lib/todo'
import { holdsItem, titleOf } from '@/lib/todo-view'
import { planCount } from '@/lib/todo-layout'
import { planShown } from '@/lib/ask'
import { JevCard } from './jev-card'
import { LivePage, liveCount } from './live-page'
import { Switcher } from './switcher'
import { TodayCard } from './today'
import { Snapshots } from './snapshots'
import { NewChat } from './new-chat'
import { vscodeBridge, type HubCommand } from '@/lib/vscode-bridge'
import { demoCleared, demoSplit, demoTidy } from '@/lib/hub-demo'
import { offKinds, SENT_OFF } from '../../../extension/src/hub/sent-kinds'
import { Gear, type Section } from './gear'
import { showNvidiaKey } from './sign-ins'
import { PhoneAddress, PhoneMail, PhoneQr } from './phone-qr'
import { DevRows, onMac } from './dev-rows'
import { Terminals } from './terminals'
import { PLAN_TAB_KEY, PlanPage } from './plan-page'
import { showRow } from './todo-rows'
import { IdeasPage } from './ideas-page'
import { UsagePage } from './usage-page'
import { ShipPage } from './ship-page'
import { FilesPage } from './files-page'
import { isTold, RefusedNotes, tellRefusal } from './refused-note'
import { SaidNote } from './said-note'
import { Flash, NewsNotes, Notes } from './notes'
import { opensHere } from './notice-open'
import { markRead, NoticeBell, NoticePanel, nextWord, useDidList, type NoticesProps } from './notices'
import { signedOut, viewNotices, type Notice } from '@/lib/notices'
import { loadCleared } from '@/lib/cleared'
import { offIds, withoutLater } from '../../../extension/src/hub/later'
import { isShipId, shipCount, shipOf, shipPick, shipRows } from '@/lib/ship-list'
import { StuckStrip } from './stuck-strip'
import { Jarvis } from './jarvis'
import { ChatMenu } from './chat-menu'
import { PauseBanner } from './pause-banner'
import { linkChips, needsProjectReveal, waitTargets } from '@/lib/wait-links'
import { ChatView } from './chat-view'
import { placeOf } from '@/lib/look'
import { copyText } from '@/lib/copy'
import { useDismiss } from './use-popover'
import { MapBar, Nav } from './nav'
import { NowPage } from './now-page'
import { NowLayouts } from './now-board'
import { AwayCard } from './away-card'
import { useAway } from '@/hooks/use-away'
import { HomeFocus } from './home-focus'
import { SignedOut } from './signed-out'
import { StatusBar } from './status-bar'
import { UsageDialog } from './usage-dialog'
import './needs.css'
import './look.css'
import './ion.css'
import { CardStages } from './stages'
import { FirstRunCard, ViewChoice, type Step } from './simple-home'
import { Guide, showGuide } from './guide'
import { phoneAlertsShown } from './phone-alerts'
import { LoopEnds } from './loop-end'
import { PastRuns, RunReport } from './run-report'
import { reportOf } from '@/lib/run-report'
import type { ChatRow, TodoItem } from '@/lib/hub-types'
import { busyLine } from '@/lib/eta'
import { StartedNote, freshCard, useStarted } from './started-note'
import { useNextFocus } from '@/hooks/use-next-focus'
import { guidedHome, readyChat, ticked } from '@/lib/simple-home'
import { follows } from '@/lib/open-chat'
import { getDraft, setDraft } from '@/lib/drafts'
import { ResearchOffers, ResearchTracker } from './research-offer'
import { ResearchPanel } from './research-panel'
import { ResearchPage, ResearchSignal } from './research-library'
import { liveDrafts, startsAsResearch } from '@/lib/research-draft'
import { openReport, set as setResearch } from './research-state'
import { Workbench, WorkbenchSignal } from './workbench'
import { useShortcuts } from '@/hooks/use-shortcuts'
// Its own chunk with three in it, loaded on the first open.
const MemoryView = lazy(() => import('./memory').then(m => ({ default: m.MemoryView })))
const FlowMapView = lazy(() => import('./flow-map').then(m => ({ default: m.FlowMapView })))
const BoardView = lazy(() => import('./board').then(m => ({ default: m.BoardView })))

const PROJECTS_KEY = 'switchboard.projects'
const CHAT_KEY = 'switchboard.chat'
const PLAN_KEY = 'switchboard.plan'
const CLICKED_KEY = 'switchboard.clicked'
const HOME_KEY = 'switchboard.home'
const isMac = () => typeof navigator !== 'undefined' && /Mac|iP/.test(navigator.platform)
const NARROW = '(max-width: 760px)'

const Ic = ({ d }: { d: string }) => <svg className="hub-ic" aria-hidden width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
const PLUS = 'M8 3v10M3 8h10'
const FIND = 'M7 12.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11ZM11 11l3.5 3.5'

const NO_ADJUST = { device: '', changes: [], suggestions: [] }

export function Switchboard() {
  const { hub, send: rawSend, upload, isDemo, isVSCode, isLive, problem, did, down, inert, refused } = useHub()
  const started = useStarted(hub, rawSend), send = started.send
  const fresh = started.fresh.map(c => c.sessionId)
  const notStarted = problem?.for?.type === 'hub-new-chat' && started.start && problem.at >= started.start.at ? problem.text.replace(/^\S+ failed: /, '') : undefined
  // A refusal told by RefusedNotes ends the start, or its note comes back with the next problem.
  const told = !!notStarted && isTold(problem?.for)
  useEffect(() => { if (told) started.clear() }, [told]) // eslint-disable-line react-hooks/exhaustive-deps
  useNextFocus()
  // location only exists in the browser; reading it during render made the server and client markup differ
  const [mac, setMac] = useState(false)
  useEffect(() => setMac(onMac()), [])
  // The proxy refuses Mac-only git ops from the phone, so their buttons stay off there.
  const onPhone = !isDemo && !isVSCode && !mac
  const sendRef = useRef(send)
  sendRef.current = send
  const [pick, setPick] = useState<{ id?: string; key: boolean }>({ key: false })
  // The open chat outlives a reload; a gone id falls back to the first chat.
  useEffect(() => { const id = readStore(CHAT_KEY); if (id) setPick({ id, key: true }) }, [])
  const [panel, setPanel] = useState<'none' | 'new'>('none')
  // Phone: the floating New chat pill steps aside while you scroll down through content.
  const [tucked, setTucked] = useState(false), [boxSeen, setBoxSeen] = useState(false)
  useEffect(() => {
    const narrow = matchMedia(NARROW)
    let prev = scrollY
    const on = () => { const y = scrollY, from = prev; prev = y; setTucked(t => narrow.matches && tuckNext(from, y, t)) }
    addEventListener('scroll', on, { passive: true })
    return () => removeEventListener('scroll', on)
  }, [])
  // The page lives in the hash; a map's Back returns to the last page that was not a map.
  const [page, setPage] = useState<Page>('now')
  const back = useRef<Page>('now')
  // Coder view's Home: the queue, or the four lane board.
  const [board, setBoard] = useState(false)
  useEffect(() => setBoard(readStore(HOME_KEY) === 'board'), [])
  const pickBoard = (on: boolean) => { setBoard(on); writeStore(HOME_KEY, on ? 'board' : 'queue') }
  useEffect(() => {
    const read = () => setPage(pageOf(location.hash, location.search))
    read()
    addEventListener('hashchange', read)
    return () => removeEventListener('hashchange', read)
  }, [])
  useEffect(() => { if (!isMap(page)) back.current = page }, [page])
  const sb = hub.controls.switchboard
  const coder = sb.coderView === true
  const didList = useDidList(did), notices = useMemo(() => viewNotices(hub), [hub])
  const away = useAway(hub, send, isDemo)
  const [bell, setBell] = useState<boolean | /** Its row opens too. */ string>(false)
  const bellBtn = useRef<HTMLButtonElement>(null)
  // Simple view opens Live only from Home's line about a busy computer.
  const [peek, setPeek] = useState(false)
  // The hash keeps the page, so turning Coder view back on returns to it.
  const view: Page = !coder && CODER_PAGES.includes(page) && !(peek && page === 'live') || page === 'notices' ? 'now' : page
  // Its link opens the panel over Home.
  useEffect(() => { if (page === 'notices') { setBell(true); location.hash = 'now' } }, [page])
  const go = (p: Page) => { if (p === 'notices') return setBell(true); if (location.hash !== `#${p}`) location.hash = p; setPage(p); if (!isMap(p)) window.scrollTo({ top: 0 }) }
  const shortcuts = useShortcuts({ go, enabled: coder, onNew: () => { setPanel('new'); window.scrollTo({ top: 0 }) } })
  const [gearAt, setGearAt] = useState<{ at: Section; find?: string; n: number }>({ at: 'Chats', n: 0 })
  const [finding, setFinding] = useState(false)
  const [phone, setPhone] = useState(false)
  const phoneWrap = useRef<HTMLSpanElement>(null)
  useDismiss(phone, phoneWrap, () => setPhone(false))
  const [reveal, setReveal] = useState<{ chain?: string; at: number }>()
  const [reading, setReading] = useState<{ id: string; name: string; cwd?: string; model?: string; costUsd?: number; state?: 'working' | 'done' | 'needs-you' | 'idle'; tab?: 'outputs' | 'screen' }>()
  // The project filter is this device's own, like the tool-calls toggle.
  const [projects, setProjects] = useState<string[]>([])
  useEffect(() => { try { const v = JSON.parse(readStore(PROJECTS_KEY) ?? '[]'); if (Array.isArray(v)) setProjects(v.filter(p => typeof p === 'string')) } catch { /* no storage: show all */ } }, [])
  const pickProjects = (next: string[]) => { setProjects(next); writeStore(PROJECTS_KEY, JSON.stringify(next)) }
  const cards: Card[] = useMemo(() => byNeed(liveChats(hub.chats, hub.archive ?? [])
    .map(chat => ({ chat, progress: hub.progress.find(p => p.sessionId === chat.sessionId) }))), [hub.chats, hub.archive, hub.progress])
  // The rail shows the picked projects only, and hides chats done past the setting (the picked one stays); Find still reaches every chat.
  const shown = useMemo(() => cards.filter(c => inProjects(c.chat, projects)), [cards, projects])
  const projectChips = useMemo(() => chatProjects(cards.map(c => c.chat), projects), [cards, projects])
  const idleMinutes = hub.controls.switchboard.idleMinutes
  const rail = useMemo(() => hideDone(shown, idleMinutes, pick.id), [shown, idleMinutes, pick.id])
  // The chat opened last in a terminal or on another page shows here too, once this page is not in use.
  const followed = useRef(0)
  useEffect(() => {
    const follow = () => {
      const o = hub.openChat
      if (!follows(o, followed.current, document.hasFocus(), id => shown.some(c => c.chat.sessionId === id))) return
      followed.current = o.at
      setPick({ id: o.sessionId, key: true })
      writeStore(CHAT_KEY, o.sessionId)
    }
    follow()
    addEventListener('blur', follow)
    return () => removeEventListener('blur', follow)
  }, [hub.openChat, shown])
  // Not from a phone: a pick there would switch the terminal under someone typing on the Mac.
  const pickChat = (id: string, key: boolean) => {
    setPick({ id, key })
    writeStore(CHAT_KEY, id)
    followed.current = Date.now()
    if (!onPhone) send({ type: 'hub-open-chat', sessionId: id })
  }
  const current = shown.find(c => c.chat.sessionId === pick.id) ?? rail[0] ?? shown[0]
  const currentId = current?.chat.sessionId
  const dock = useDock(view === 'chats' && !!current), word = current && dock.phone ? dockWord(current.chat, current.progress) : undefined
  // The extension reads the shown chat's changes, then again with each refresh; asked again only when the chat or the connection changes.
  // On Ship it reads the picked repo or worktree instead, chat or no chat.
  const [shipAt, setShipAt] = useState<string>()
  // Simple view has no Ship page, so See changes opens them under the chat's worktree line.
  const [diffAt, setDiffAt] = useState<string>()
  const shipList = useMemo(() => shipRows(hub.ship ?? [], projects), [hub.ship, projects])
  const shipping = shipPick(hub.ship ?? [], shipList, shipAt, current?.chat.cwd)
  const shipId = shipping && (shipping.tree?.id ?? shipping.repo.id)
  const readId = view === 'ship' ? shipId : currentId
  useEffect(() => { if (readId) sendRef.current({ type: 'hub-changes', sessionId: readId }) }, [readId, isDemo, isVSCode, isLive])
  useEffect(() => { sendRef.current({ type: 'hub-trend' }) }, [isDemo, isVSCode, isLive])
  // Cmd+K (Ctrl+K elsewhere), caught before VS Code's webview takes it as the start of a chord.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || e.altKey || e.shiftKey || !(isMac() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)) return
      e.preventDefault(); e.stopPropagation()
      setFinding(f => !f)
    }
    document.addEventListener('keydown', down, true)
    return () => document.removeEventListener('keydown', down, true)
  }, [])
  const ready = hub.repo && (hub.repo.files.length > 0 || hub.repo.ahead > 0) ? hub.repo : undefined
  const phoneOn = hub.controls.switchboard.phone === true
  const items = useMemo(() => (finding ? switcherItems(cards, hub.archive ?? [], [...defaultCommands({ cards, repoChanges: !!ready, vscode: isVSCode, awake: hub.awake, calls: phoneOn, simple: !coder }), ...helpCommands(!!coder).filter(c => c.id !== 'set:Phone alerts' || phoneAlertsShown())], hub.stuck) : []),
    [finding, cards, hub.archive, ready, isVSCode, hub.awake, phoneOn, coder])
  // On a phone the chat page sits below the whole rail, so a tap brings it up.
  const select = (id: string, key: boolean) => {
    if (needsProjectReveal(id, shown.map(c => c.chat.sessionId))) pickProjects([])
    pickChat(id, key)
    // From the keyboard, focus goes into the chat; Shift+Tab reaches Back to chats.
    if (key) requestAnimationFrame(() => document.getElementById('pic-name')?.focus())
    if (!matchMedia(NARROW).matches) return
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches
    requestAnimationFrame(() => document.querySelector('.hub-chat-main')?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' }))
  }
  // Phone: back up to the picked card in the rail.
  const toRail = () => {
    // Touch phone shows the list or the chat, so back means close the chat.
    const card = document.querySelector<HTMLElement>('.hub-rail .hub-card[aria-pressed="true"]')
    if (matchMedia(`${NARROW} and (pointer: coarse)`).matches) { setPick({ key: false }); window.scrollTo({ top: 0 }); requestAnimationFrame(() => card?.focus({ preventScroll: true })); return }
    const to = card ?? document.querySelector<HTMLElement>('.hub-rail')
    to?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
    card?.focus({ preventScroll: true })
  }
  // A jump to a chat the filter hides clears the filter first.
  const jump = (id: string) => { go('chats'); select(id, false) }
  // A tapped phone alert names its chat: in the link when it opens the app, by message when the app is open.
  const [alerted, setAlerted] = useState<{ id: string; at: number }>()
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('chat')
    const notice = new URLSearchParams(location.search).get('notice')
    if (id || notice) window.history.replaceState(null, '', location.pathname + location.hash)
    if (id) setAlerted({ id, at: Date.now() })
    else if (notice) setBell(notice)
    const sw = navigator.serviceWorker
    const heard = (e: MessageEvent) => { if (typeof e.data?.chat === 'string') setAlerted({ id: e.data.chat, at: Date.now() }); else if (typeof e.data?.notice === 'string') setBell(e.data.notice) }
    sw?.addEventListener('message', heard)
    return () => sw?.removeEventListener('message', heard)
  }, [])
  // A Mac notice clicked just now, also when the click opened this page.
  useEffect(() => {
    const n = hub.openNotice
    if (!n || Date.now() - n.at > 30_000 || readStore(CLICKED_KEY) === String(n.at)) return
    writeStore(CLICKED_KEY, String(n.at))
    setBell(n.id)
  }, [hub.openNotice?.at])
  // An app back from the background still has its old list, so a chat not in it gets 30 s to come in.
  useEffect(() => {
    if (!alerted) return
    if (Date.now() - alerted.at > 30_000) setAlerted(undefined)
    else if (cards.some(c => c.chat.sessionId === alerted.id)) { setAlerted(undefined); jump(alerted.id) }
    // Closed since: its row still says what it did.
    else if (hub.archive?.some(a => a.sessionId === alerted.id)) { setAlerted(undefined); setBell(`chat:${alerted.id}`) }
  }, [alerted, cards, hub.archive])
  const command = (id: string) => {
    if (id.startsWith('go:')) return go(pageOf(id.slice(3)))
    if (id.startsWith('set:')) return openGear('Chats', id.slice(4))
    if (id.startsWith('sent:')) return openGear('Privacy', id)
    if (id.startsWith('how:')) return showGuide(id.split(':')[1])
    if (id.startsWith('do:approve:')) return send({ type: 'hub-approve', sessionId: id.slice(11) })
    if (id === 'do:new') { setPanel('new'); window.scrollTo({ top: 0 }) }
    else if (id === 'do:check-updates') send({ type: 'hub-update-check' })
    else if (id === 'do:sign-in') send({ type: 'hub-sync-sign-in' })
    else if (id === 'do:commit' && ready) { send({ type: 'hub-draft-commit', sessionId: ready.sessionId }); toGit() }
    else if (id === 'do:push' && ready) toGit()
    else if (id === 'do:open-diff' && ready) {
      const file = hub.changes?.sessionId === ready.sessionId ? hub.changes.files[0]?.path : ready.files[0]?.path
      if (file) send({ type: 'hub-open-diff', sessionId: ready.sessionId, file })
      else { send({ type: 'hub-changes', sessionId: ready.sessionId }); toGit() }
    }
    else if (id === 'do:awake') send({ type: 'hub-awake', on: !hub.awake })
    else if (id === 'do:calls') send({ type: 'hub-switchboard', key: 'phone', value: !phoneOn })
    else if (id === 'do:phone') { send({ type: 'hub-web', phone: true }); setPhone(true) }
  }
  const choose = (item: SwitchItem) => {
    setFinding(false)
    if (item.kind === 'command') return command(item.id)
    // A history pick shows on Chats; a live pick too, unless a map is up.
    if (item.kind === 'history' || !isMap(page)) go('chats')
    // A Find pick outside the filter clears it, so the chat shows. A History chain key starts with its folder.
    if (item.kind === 'live') { select(item.id, true); if (!shown.some(c => c.chat.sessionId === item.id)) pickProjects([]) }
    else { setReveal({ chain: item.chain, at: Date.now() }); const cwd = item.chain.split('\n')[0]; if (!inProjects(hub.archive?.find(a => a.cwd === cwd) ?? { cwd }, projects)) pickProjects([]) }
  }
  const openGear = (at: Section = 'Chats', find?: string) => { setGearAt(g => ({ at, find, n: g.n + 1 })); go('settings') }
  const toSignIns = () => { setPanel('none'); openGear('Accounts'); showNvidiaKey(hub) }
  // The To-do lists follow this window, or in the browser app the window used last, else the picked chat. Not the rail's top chat: that reorders as chats change state.
  // A project with none gets an empty one to add the first item to.
  const pickedCwd = cards.find(c => c.chat.sessionId === pick.id)?.chat.cwd
  const here = hub.thisWindow ?? hub.lastWindow
  const todos = useMemo(() => withHome(hub.todos, here ?? pickedCwd), [hub.todos, pickedCwd, here])
  // A project picked by hand (or the Board's Open to-do) holds, across reloads too, until the followed project changes (another window gets focus).
  const [planPick, setPlanPick] = useState<{ at: string; folder: string }>()
  useEffect(() => { try { const v = JSON.parse(readStore(PLAN_KEY) ?? 'null'); if (typeof v?.at === 'string' && typeof v?.folder === 'string') setPlanPick(v) } catch { /* no storage */ } }, [])
  const plan = planFolder(Object.keys(todos), pickedCwd, here, planPick)
  const todoAt = plan.at
  const pickPlan = (folder: string) => { if (!todoAt) return; const v = { at: todoAt, folder }; setPlanPick(v); writeStore(PLAN_KEY, JSON.stringify(v)) }
  const putOff = offIds(hub), putOffKey = [...putOff].join()
  const today = useMemo(() => todayView(cards, hub.history, Date.now(), hub.archive, hub.stuck, id => putOff.has(`chat:${id}`)), [cards, hub.history, hub.archive, hub.stuck, putOffKey])
  const tasks = useMemo(() => taskTotals(cards), [cards])
  const models = useMemo(() => roleModels(hub.installed, hub.controls.claude.model), [hub.installed, hub.controls.claude.model])
  // Redraws the countdown every 30 s while a limit or pause shows one.
  const [, tick] = useState(0)
  const counting = !!hub.pause || !!hub.limitsKept?.out
  useEffect(() => { if (!counting) return; const t = setInterval(() => tick(n => n + 1), 30_000); return () => clearInterval(t) }, [counting])
  const [usage, setUsage] = useState(false)
  const meters = limitMeters(hub.live, Date.now(), hub.limitsKept, hub.codexKept)
  const web = hub.webUrl
  // The QR takes the Mac's name when there is one, since it outlasts an IP change; the IP stays listed below it.
  const pu = hub.phoneUrls
  const phoneLinks = ([['Wi-Fi', pu?.wifiName, pu?.wifi], ['Tailscale', pu?.tailscaleName, pu?.tailscale]] as [string, string | undefined, string | undefined][])
    .flatMap(([name, byName, byIp]) => (byName ?? byIp ? [{ name, url: (byName ?? byIp)!, ip: byName ? byIp : undefined }] : []))
  const windows = hub.windows ?? []
  const starred = useMemo(() => hub.starred.map(s => s.sessionId), [hub.starred])
  // A project's window: the window holding any chat of that project.
  const projectTint = (name: string) => placeOf(cards.find(c => projectName(c.chat) === name)?.chat.cwd, windows)?.color
  const itemTint = (item: SwitchItem) => item.kind === 'command' ? undefined : placeOf(item.kind === 'live' ? cards.find(c => c.chat.sessionId === item.id)?.chat.cwd : item.chain.split('\n')[0], windows)?.color
  const read = (chat: Card['chat'], tab?: 'outputs' | 'screen') => () => {
    const live = hub.live.find(s => s.sessionId === chat.sessionId)
    setReading({ id: chat.sessionId, name: chat.name || projectName(chat), cwd: chat.cwd, model: live?.model ?? (chat.nemotron && nemotronLabel(chat.nemotron as NemotronRef)), costUsd: live?.costUsd ?? chat.costUsd, state: hub.progress.find(p => p.sessionId === chat.sessionId)?.state, tab })
  }
  const waitProps = (chat: Card['chat']) => ({ targets: waitTargets(hub.chats, chat, hub.links), problem, onWait: (to: string) => send({ type: 'hub-wait-for', from: chat.sessionId, to }) })
  const chipsOf = (id: string) => linkChips(hub.links, hub.chats, id)
  const held = hub.pause || hub.codexPause ? [...hub.pause?.chats ?? [], ...hub.codexPause?.chats ?? []].map(c => c.sessionId) : undefined
  const phoneHint = phoneOn && <p className="hub-phone-mode"><i aria-hidden />Phone mode: questions, stuck and finished chats ring your phone</p>
  const pauseBanner = <>
    <PauseBanner pause={hub.pause} onResume={() => send({ type: 'hub-pause', action: 'resume' })} onCancel={() => send({ type: 'hub-pause', action: 'cancel' })} />
    <PauseBanner pause={hub.codexPause} onResume={() => send({ type: 'hub-pause', action: 'resume', ai: 'codex' })} onCancel={() => send({ type: 'hub-pause', action: 'cancel', ai: 'codex' })} />
  </>
  const menu = (chat: Card['chat']) => <ChatMenu chat={chat} starred={starred.includes(chat.sessionId)} send={send} onMac={isVSCode} onRead={read(chat)} {...waitProps(chat)} />
  // Matches the panel: open items plus the ones only Kenneth can do, in the project the panel shows.
  const planList = plan.folder ? todos[plan.folder] : undefined
  const todoCount = (planList && openCount(planList) + finishUp(planList).length) || 0
  const files = hub.changes?.sessionId === currentId ? hub.changes?.files.length ?? 0 : 0

  const scrollTo = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }))
  const toGit = () => {
    if (ready) setShipAt(isShipId(ready.sessionId) ? ready.sessionId : cards.find(c => c.chat.sessionId === ready.sessionId)?.chat.cwd)
    go('ship'); scrollTo('hub-git')
  }
  const phonePop = (
            <div role="dialog" aria-label="Open Switchboard on your phone" className="hub-pop">
              {phoneLinks.map(({ name, url, ip }) => <Fragment key={name}>
                <PhoneQr url={url} label={`QR code that opens Switchboard on your phone (${name})`} />
                <span style={{ font: '400 12px/1 var(--hub-sans)', color: 'var(--hub-mute)' }}>{name}</span>
                <PhoneAddress url={url} ip={ip} onCopy={copyText} />
              </Fragment>)}
              {phoneLinks.length > 0 && hub.phoneUrls?.code && <span style={{ display: 'grid', gap: 4, justifyItems: 'center', paddingTop: 8, borderTop: '1px solid var(--hub-hair)', width: '100%' }}>
                <span style={{ font: '600 18px/1.2 var(--hub-mono)', color: 'var(--hub-ink)', letterSpacing: '0.08em' }}>Code {hub.phoneUrls.code.slice(0, 3)} {hub.phoneUrls.code.slice(3)}</span>
                <span style={{ font: '400 12px/1.4 var(--hub-sans)', color: 'var(--hub-mute)' }}>Type an address, then this code</span>
              </span>}
              {phoneLinks.length > 0 && <PhoneMail url={(phoneLinks.find(l => l.name === 'Tailscale') ?? phoneLinks[0]).url} />}
              {phoneLinks.length > 0 && <button type="button" className="hub-btn" title="For a lost phone. Every phone and laptop has to sign in again, and the code above changes." onClick={() => send({ type: 'hub-devices-out' })}>Sign out all devices</button>}
              {phoneLinks.some(l => l.url.startsWith('http:')) && <span style={{ font: '400 12px/1.5 var(--hub-sans)', color: 'var(--hub-ash)', maxWidth: 220 }}>
                Copy buttons on the phone need HTTPS. Turn on HTTPS Certificates in the Tailscale admin console, DNS page.</span>}
              {!phoneLinks.length && <span style={{ font: '400 12px/1.5 var(--hub-sans)', color: 'var(--hub-ash)' }}>{
                hub.phoneUrls ? hub.phoneUrls.problem ?? 'Checking Tailscale on this Mac…'
                  : web ? 'The running browser app has no phone access (started without --lan). Stop it, then press Phone again.' : 'Starting the browser app…'}</span>}
            </div>
  )
  const shipChip = ready && <button type="button" className="hub-ship-chip" title={`${ready.name} is ready to ship: uncommitted files in the whole repo, from every chat. Open the Git card`} onClick={toGit}>
        <i aria-hidden /><span className="hub-ship-name">{ready.name}: </span>{[ready.ahead > 0 && ready.sync.label, ready.files.length > 0 && `${ready.files.length} uncommitted in repo`].filter(Boolean).join(' · ')}
      </button>
  const header = (
    <header className="hub-top">
      <div className="hub-page-head"><h1 className="hub-page-title">{!coder && view === 'now' ? 'Home' : pageTitle(view)}</h1><p className="hub-page-sub">{pageBlurb(view)}</p></div>
      {isDemo && <span className="hub-note" title="Sample data: no editor window is connected">Sample data</span>}
      {down && !isDemo && <span role="status" className="hub-note" style={{ color: 'var(--hub-yellow)' }}>Not live, retrying: {down}</span>}
      <span className="hub-top-acts">
        <button type="button" className="hub-btn hub-top-find" aria-label="Find" aria-haspopup="dialog" onClick={() => setFinding(true)}><Ic d={FIND} /></button>
        <NoticeBell ref={bellBtn} rows={notices} open={!!bell} onOpen={() => go('notices')} />
        <button type="button" className="hub-btn primary hub-new" data-tuck={(tucked || boxSeen || dock.seen) && panel !== 'new' ? '' : undefined} aria-expanded={panel === 'new'} onClick={() => setPanel(panel === 'new' ? 'none' : 'new')}><Ic d={PLUS} />New chat</button>
      </span>
    </header>
  )
  // Asking for the link also starts the app when it is not running.
  const phoneButton = isVSCode && <span ref={phoneWrap} className="sb-phone" style={{ position: 'relative' }}>
    <button type="button" className="sb-btn" aria-haspopup="dialog" aria-expanded={phone} onClick={() => { if (!phone) send({ type: 'hub-web', phone: true }); setPhone(!phone) }}>Phone</button>
    {phone && phonePop}
  </span>
  const devices = isVSCode && hub.devices?.map(d => (
    <div key={d.id} role="alert" className="hub-device">
      <span style={{ flex: 1, minWidth: 200 }}>A device wants to open Switchboard: {d.ua} at {d.ip} ({d.network})</span>
      <button type="button" className="hub-btn primary" onClick={() => send({ type: 'hub-device', id: d.id, allow: true })}>Allow</button>
      <button type="button" className="hub-btn" onClick={() => send({ type: 'hub-device', id: d.id, allow: false })}>Deny</button>
    </div>
  ))
  const chatName = (id: string) => { const c = cards.find(x => x.chat.sessionId === id)?.chat; return c ? c.name || projectName(c) : 'A chat' }
  const jarvis = <Jarvis reply={hub.jarvis} voice={hub.voice} heard={hub.heard} mic={isDemo || isVSCode || mac} demo={isDemo} send={send} />
  const due = withoutLater(hub), ci = due.repo?.ci, waits = new Set(due.progress.map(p => p.sessionId))
  // A repo picked on Ship belongs to no chat, so it asks nothing here.
  const allFails = ci?.conclusion === 'failure' && hub.repo && !isShipId(hub.repo.sessionId) ? [{ sessionId: hub.repo.sessionId, url: ci.url, what: `CI failed: ${ci.workflow}${ci.jobs.find(j => j.step)?.step ? ` at ${ci.jobs.find(j => j.step)!.step}` : ''}` }] : []
  // Now follows the project filter; the nav count does not, so a pick never hides an ask.
  const fails = picked(allFails, cards, projects)
  const pickedStuck = picked(due.stuck ?? [], cards, projects)
  const asksOf = (all: Card[]) => all.filter(c => c.progress?.state === 'needs-you' && waits.has(c.chat.sessionId)).map(c => ({ sessionId: c.chat.sessionId, question: c.progress?.question, plan: planShown(c.progress), at: c.progress?.at, ask: c.chat.ai === 'codex' ? undefined : c.progress?.ask, check: hub.doneChecks?.[c.chat.sessionId], block: approveBlock(c.progress) }))
  const doneOf = (all: Card[]) => all.filter(c => c.progress?.state === 'done' && waits.has(c.chat.sessionId)).map(c => c.chat.sessionId)
  const asking = asksOf(shown), approvals = doneOf(shown)
  const approveBar = (id: string, small?: boolean, noLabel?: boolean) => <ApproveBar sessionId={id} check={hub.doneChecks?.[id]} block={approveBlock(hub.progress.find(p => p.sessionId === id))} send={send} small={small} noLabel={noLabel} why={noLabel} simple={!coder} />
  const chatDiff = (id: string) => { const c = cards.find(x => x.chat.sessionId === id); return c && <ChangesPanel key={id} editor={editorName(hub)} changes={hub.changes} repo={hub.repo} sessionId={id} cwd={c.chat.cwd} commit={c.progress?.commit} onCopy={copyText} onOpen={file => send({ type: 'hub-open-diff', sessionId: id, file })} onNote={text => send(saysItself({ type: 'hub-send', sessionId: id, text }))} /> }
  const strip: ComponentProps<typeof StuckStrip> = {
    stuck: pickedStuck, learning: due.learnReady, needs: asking, fails, links: hub.links, chats: hub.chats, approvals, review: reviewQueue(shown.flatMap(c => c.progress ? [c.progress] : [])), approve: id => approveBar(id, true, true), name: chatName, send, onCopy: copyText, onJump: jump, bare: true, simple: !coder,
    tint: id => placeOf(cards.find(c => c.chat.sessionId === id)?.chat.cwd, windows)?.color,
    diff: chatDiff,
    onDiff: id => { const to = id ?? currentId; if (to) send({ type: 'hub-changes', sessionId: to }) },
    onAnswer: (sessionId, askId, choice) => send({ type: 'hub-answer', sessionId, askId, choice }),
  }
  const stuck = <StuckStrip {...strip} />
  // Split check: the editor answers, from VS Code or the phone; the demo fakes one.
  const split = isDemo ? (_: string, t: string) => new Promise<string[]>(r => setTimeout(() => r(demoSplit(t)), 600)) : vscodeBridge ? vscodeBridge.split.bind(vscodeBridge) : undefined
  const tidy = isDemo ? (t: string) => new Promise<{ text: string; note?: string }>(r => setTimeout(() => r(offKinds(hub.controls.switchboard.sentOff).includes('tidy') ? { text: t, note: `${SENT_OFF}, so only spacing was tidied.` } : demoTidy(t)), 700)) : vscodeBridge ? vscodeBridge.tidy.bind(vscodeBridge) : undefined
  const newChat = <NewChat key={panel} hub={hub} send={send} upload={upload} split={split} simple={!coder} researchFirst={startsAsResearch(view)} onDone={() => setPanel('none')} onSignIns={toSignIns} tidy={tidy} />
  const gear = <Gear key={gearAt.n} hub={hub} send={send} start={gearAt.at} find={gearAt.find} problem={problem} folder={todoAt} demo={isDemo} />
  const filter = (projectChips.length > 1 || projects.length > 0) && <ProjectFilter projects={projectChips} picked={projects} tint={projectTint} busy={name => cards.filter(c => isBusy(chatShown(c.progress, hub.stuck, c.chat.sessionId)) && projectName(c.chat) === name).length} onChange={pickProjects} />
  useEffect(() => {
    const row = document.querySelector<HTMLElement>('.hub-page .hub-filter')
    if (!row) return
    const updateEdges = () => {
      const max = row.scrollWidth - row.clientWidth
      const left = String(row.scrollLeft > 0), right = String(row.scrollLeft < max - 1)
      if (row.dataset.fadeLeft !== left) row.dataset.fadeLeft = left
      if (row.dataset.fadeRight !== right) row.dataset.fadeRight = right
    }
    updateEdges()
    row.addEventListener('scroll', updateEdges, { passive: true })
    const resize = new ResizeObserver(updateEdges)
    resize.observe(row)
    const mutation = new MutationObserver(updateEdges)
    mutation.observe(row, { childList: true, subtree: true, characterData: true })
    return () => { row.removeEventListener('scroll', updateEdges); resize.disconnect(); mutation.disconnect() }
  }, [view, projectChips.length])
  const dev = <DevRows dev={(hub.dev ?? []).filter(d => inProjects({ cwd: d.folder, project: d.repo }, projects))} tailscale={hub.tailscale} isVSCode={isVSCode} send={send} />
  const chatCards = <ChatCards simple={!coder} profiles={hub.tools?.chats} editor={editorName(hub)} cards={rail} all={hub.progress} stuck={hub.stuck} cache={hub.cache} waits={hub.waits} todoChips={id => todoChips(hub.todos ?? {}, id)} held={held} links={chipsOf} onUnlink={(from, to) => send({ type: 'hub-unlink', from, to })} selected={currentId} fresh={fresh} windows={windows} here={hub.thisWindow} onSelect={select} starred={starred} menu={menu}
    top={c => coder && <CardStages hub={hub} sessionId={c.chat.sessionId} send={send} />}
    extra={c => c.progress?.state === 'done' && approveBar(c.chat.sessionId, true)}
    summaries={hub.summaries} onSummary={(sessionId, refresh) => send({ type: 'hub-summary', sessionId, ...(refresh ? { refresh } : {}) })} onCopy={copyText}
    tabs={hub.windowTabs} onTab={!isDemo && (isVSCode || mac) ? (op, workspace) => send({ type: 'hub-window-tab', op, ...(workspace ? { workspace } : {}) }) : undefined}
    empty={cards.length ? 'No chats in the picked projects. Clear the filter to see every chat.' : undefined} send={send} />
  const archived = (hub.archive ?? []).filter(a => inProjects(a, projects))
  const history = <History archive={archived} chats={cards.map(c => c.chat)} search={hub.search} reveal={reveal}
    onSearch={q => send({ type: 'hub-search', q })}
    onNote={sessionId => send({ type: 'hub-open-note', sessionId })} onResume={(sessionId, ai) => send({ type: 'hub-resume', sessionId, ai })} running={hub.chats.filter(c => c.live).map(c => c.sessionId)} onBack={sessionId => send({ type: 'hub-unarchive', sessionId })} onRead={(id, name) => setReading({ id, name, state: 'done' })} />
  const list = todoAt ? todos[todoAt] : undefined
  // A many-line item shows by its title; its text runs the lines together.
  const lineOf = (t?: TodoItem) => t && titleOf(t)
  const next = list && { you: lineOf(finishUp(list)[0]), up: lineOf(upNext(list, id => holdsItem(hub, id))) }
  const todayCard = <TodayCard today={today} tasks={tasks} next={next} trend={hub.trend} needsCount={hubCounts(hub, projects).needs} />
  const todo = plan.folder && <TodoPanel onSeen={setBoxSeen} folder={plan.folder} todos={todos} chats={hub.chats} windows={windows} archive={hub.archive} autoStart={hub.controls.switchboard.autoStart} starting={hub.starting} send={send} hub={hub} upload={upload} onSignIns={toSignIns} />
  // The project the to-do follows gets its Jev card too.
  const jev = todoAt && <JevCard key={`jev-${todoAt}`} folder={todoAt} jev={hub.jevProjects?.[todoAt]} send={send} />
  const place = placeOf(current?.chat.cwd, windows)
  const stop = current && <StopChat key={current.chat.sessionId} sessionId={current.chat.sessionId} name={current.chat.name ?? projectName(current.chat)} state={current.progress?.state} held={Object.values(todos).some(l => l.todo.some(t => t.chat === current.chat.sessionId))} send={send} />
  const message = current && ((tools: ReactNode) => {
    const box = <MessageBox key={current.chat.sessionId} dock={word} chat={current.chat} dropped={hub.dropped} send={send} upload={upload} problem={problem} tools={tools} tidy={tidy} />
    return word ? dock.slot && createPortal(box, dock.slot) : box
  })
  const say = (chat: ChatRow, text: string, by = send) => by(boxNote(chat) ? { type: 'hub-new-chat', path: chat.cwd, text, remote: false } : { type: 'hub-send', sessionId: chat.sessionId, text })
  const tell = (c: HubCommand) => send(tellRefusal(c))
  const review = (id: string, n: number, review: 'good' | 'change') => send({ type: 'hub-loop-review', id, n, review })
  const report = current && reportOf(hub, current.chat, hub.tools?.chats[current.chat.sessionId], Date.now())
  const picture = current
    ? <ChatPicture report={report && <RunReport key={`rr-${current.chat.sessionId}`} {...report} agents={busyLine(current.progress)} sendText={boxNote(current.chat) ? 'Send to a new chat' : undefined} onReview={(n, r) => report.end && review(report.end.id, n, r)} onSend={text => say(current.chat, text, tell)} />}
        changed={hub.changes?.sessionId === currentId ? files : shipOf(hub.ship ?? [], current.chat.cwd)?.tree?.files} changes={!coder && diffAt === current.chat.sessionId && chatDiff(diffAt)} onChanges={() => { if (!coder) return setDiffAt(diffAt === current.chat.sessionId ? undefined : current.chat.sessionId); setShipAt(current.chat.cwd); go('ship'); scrollTo('hub-git') }} simple={!coder} chat={current.chat} progress={current.progress} stuckItems={hub.stuck} all={hub.progress} live={hub.live.find(l => l.sessionId === current.chat.sessionId)} instant={pick.key} models={models} demo={isDemo} repo={hub.repo} links={chipsOf(current.chat.sessionId)}
        profile={hub.tools?.chats[current.chat.sessionId]} flagged={hub.tools?.flagged} smart={hub.tools?.smart?.[current.chat.sessionId]} globalOff={hub.tools?.globalOff} onProfile={tools => send({ type: 'hub-chat-tools', sessionId: current.chat.sessionId, tools })} onCommand={send}
        place={place} message={message} stop={stop} menu={<><button type="button" className="hub-btn" onClick={read(current.chat, 'outputs')} title="What this chat produced, and its transcript">Outputs</button><ChatMenu chat={current.chat} starred={starred.includes(current.chat.sessionId)} send={send} onMac={isVSCode} inPicture {...waitProps(current.chat)} /></>}
        installed={hub.installed} connections={hub.connections} onInstalled={() => openGear('Installed')}
        onFocus={() => send({ type: 'hub-focus-chat', sessionId: current.chat.sessionId })} onScreen={vscodeBridge?.isVSCode ? undefined : read(current.chat, 'screen')}
        onAnswer={(askId, choice) => send({ type: 'hub-answer', sessionId: current.chat.sessionId, askId, choice })} onCopy={copyText}
        block={approveBlock(current.progress)} approve={current.progress?.state === 'done' ? approveBar(current.chat.sessionId) : undefined}
        check={current.progress?.state === 'needs-you' ? hub.doneChecks?.[current.chat.sessionId] : undefined}
        limits={current.chat.ai === 'codex' ? hub.codexKept ?? [] : hub.live.flatMap(l => l.limits)} autoContinue={hub.keep.autoContinue} autoResume={hub.controls.switchboard.autoResume !== false}
        docked={!!word} onBack={dock.phone ? toRail : undefined}
        onSend={text => say(current.chat, text)} />
    : <section style={{ padding: 20, color: 'var(--hub-ash)' }}>No chat open. Pick one from the list, or press New chat to start one.</section>
  // The newest chat in the shown folder that finished: its commit message and test run go on the Ship card.
  const shipper = shipping && cards.filter(c => { const at = shipOf([shipping.repo], c.chat.cwd); return c.progress?.state === 'done' && at && at.tree?.id === shipping.tree?.id })
    .sort((a, b) => (b.progress?.finishedAt ?? 0) - (a.progress?.finishedAt ?? 0))[0]
  const recipients = shipId ? hub.chats.filter(c => c.cwd === shipId && c.live && c.takes) : []
  const recipient = recipients.length === 1 ? recipients[0].sessionId : undefined
  const changes = shipId && <ChangesPanel editor={editorName(hub)} key={shipId} changes={hub.changes} repo={hub.repo} sessionId={shipId} cwd={shipId} commit={shipper?.progress?.commit}
    recipient={recipient} onNote={recipient ? text => send(saysItself({ type: 'hub-send', sessionId: recipient, text })) : undefined}
    onCopy={copyText} onOpen={file => send({ type: 'hub-open-diff', sessionId: shipId, file })} />
  // A worktree's work goes out through its repo, so no Commit and push card there.
  const ship = shipId && !shipping.tree && shipper?.progress && <ShipCard key={`ship-${shipId}`} repo={hub.repo} progress={shipper.progress} sessionId={shipId} send={send} onCopy={copyText} phone={onPhone} harden={!!hub.controls.switchboard.hardenBuild} />
  const git = shipId && <>{ship}<GitPanel key={`git-${shipId}`} repo={hub.repo} sessionId={shipId} cwd={shipId} chat={shipper?.chat} commit={shipper?.progress?.commit} isVSCode={isVSCode} send={send} shipping={!!ship} phone={onPhone} merging={shipping.repo.merging && !shipping.tree} /></>
  const switcher = finding && <Switcher items={items} tint={itemTint} onPick={choose} onSettings={q => { setFinding(false); openGear('Chats', q) }} onClose={() => setFinding(false)} />
  const chatView = reading && <ChatView key={reading.id} nemotron={!!hub.chats.find(c => c.sessionId === reading.id)?.nemotron} sessionId={reading.id} name={reading.name} cwd={reading.cwd} model={reading.model} costUsd={reading.costUsd} state={reading.state} tab={reading.tab} demo={isDemo ? hub : undefined} onCopy={copyText} onClose={() => setReading(undefined)} />
  const mapLoading = <div className="map-loading" role="status"><i className="hub-spin" aria-hidden />Loading map</div>
  const mapView = !coder ? null : page === 'map-memory' ? <Suspense fallback={mapLoading}><MemoryView isDemo={isDemo} onClose={() => go(back.current)} /></Suspense>
    : page === 'map-flow' ? <Suspense fallback={mapLoading}><FlowMapView isDemo={isDemo} cwds={hub.projects.map(p => p.path)} here={projectOf(hub.projects.map(p => p.path), hub.thisWindow)} cwd={projectOf(hub.projects.map(p => p.path), current?.chat.cwd)} hub={hub} onClose={() => go(back.current)} /></Suspense>
    : page === 'map-board' && <Suspense fallback={mapLoading}><BoardView hub={hub} isDemo={isDemo} send={send} onClose={() => go(back.current)}
      onNew={() => { go(back.current); setPanel('new') }} onTodo={() => { if (!todoCount) { const b = busiestTodo(todos); if (b) pickPlan(b) } go('plan'); scrollTo('hub-todo') }} onChanges={() => { go('ship'); scrollTo('hub-git') }} onMemory={() => go('map-memory')} onFlow={() => go('map-flow')}
      onLimits={() => setUsage(true)} todoCount={todoCount} files={files} chat={pick.id} onChat={id => pickChat(id, false)}
      onSummary={(sessionId, refresh) => send({ type: 'hub-summary', sessionId, ...(refresh ? { refresh } : {}) })} onCopy={copyText} /></Suspense>
  const lanes = nowLanes(shown, (hub.archive ?? []).filter(a => inProjects(a, projects)))
  const needsCount = hubCounts(hub, projects).needs
  const needsAll = hubCounts(hub).needs
  const openChat = (id: string) => { go('chats'); select(id, false) }
  const onDone = (a: { cwd: string; origin: string }) => { go('chats'); setReveal({ chain: `${a.cwd}\n${a.origin}`, at: Date.now() }) }
  const tintOf = (cwd: string) => placeOf(cwd, windows)?.color
  const doneRow = (id?: string) => hub.archive?.find(a => a.sessionId === id)
  const seeWord = (d: Did) => d.page ? (d.page === view ? undefined : `Open ${pageTitle(d.page)}`) : d.item ? view === 'plan' ? 'Show it' : 'Open Plan'
    : !d.chat || view === 'chats' && currentId === d.chat || !cards.some(c => c.chat.sessionId === d.chat) && !doneRow(d.chat) ? undefined : 'Open chat'
  const seeDid = (d: Did) => {
    if (d.page || d.item && view !== 'plan') return go(d.page ?? 'plan')
    if (d.item) {
      const row = document.querySelector<HTMLElement>(`[data-item="${CSS.escape(d.item)}"]`)
      for (let f = row?.closest('details'); f; f = f.parentElement?.closest('details')) f.open = true
      row?.scrollIntoView({ block: 'center' })
      return row?.querySelector<HTMLElement>('button, a, summary')?.focus({ preventScroll: true })
    }
    const gone = !cards.some(c => c.chat.sessionId === d.chat) && doneRow(d.chat)
    if (gone) onDone(gone); else openChat(d.chat!)
  }
  const saidProps = { did, send, onSee: seeDid, seeWord }
  const onNext = (n: Notice) => {
    if (n.next === 'Sign in again') toSignIns()
    else if (n.research) { openReport(n.research); go('research') }
    else if (n.next === 'Open Ship') go('ship')
    else if (n.next === 'Open Usage') go('usage')
    else if (n.chat) seeDid({ text: '', at: 0, chat: n.chat })
    else go('now')
  }
  const noticeProps: NoticesProps = { hub, send, rows: notices, coder, onNext, did: didList, onSee: seeDid, seeWord, cleared: isDemo ? async () => demoCleared(hub) : loadCleared }
  const toQueue = () => {
    const h = document.querySelector<HTMLElement>('.hf-what, [data-lane="call"] button')
    h?.scrollIntoView({ block: 'center' })
    h?.focus({ preventScroll: true })
  }
  const awayCard = away.view && <AwayCard view={away.view} needs={needsCount} word={l => nextWord(l, coder)} onNeeds={toQueue} onDone={away.done} onSeen={setBoxSeen}
    onOpen={l => { send(markRead(l)); onNext(l) }} />
  const run = ticked(hub.firstRun, hub)
  const step = (s: Step) => {
    if (s === 'claude') openGear('Accounts')
    else if (s === 'project') { setPanel('new'); window.scrollTo({ top: 0 }) }
    // Coder view's Home has no task box, so it opens New chat.
    else if (s === 'chat') { if (coder) { setPanel('new'); window.scrollTo({ top: 0 }) } else { go('now'); requestAnimationFrame(() => document.getElementById('sh-ask')?.focus()) } }
  }
  const hideRun = () => send({ type: 'hub-first-run', dismissed: true })
  const toApprove = readyChat(hub)
  const loopProps = { ends: (due.loopEnds ?? []).filter(e => !e.seen && inProjects({ cwd: e.cwd }, projects)), onOpen: openChat, onSeen: (id: string) => send({ type: 'hub-loop-seen', id }) }
  // hubCounts counts ended loops with steps and research offers, so the Board draws them in its Needs you lane.
  const needsWith = <>{stuck}<LoopEnds {...loopProps} ends={loopProps.ends.filter(e => e.you.length)} /><ResearchOffers hub={due} send={send} /></>
  const loopEnds = <LoopEnds {...loopProps} ends={loopProps.ends.filter(e => !e.you.length)} />, outs = <SignedOut outs={signedOut(due)} onSignIn={toSignIns} />
  // A live chat that cannot be written to gets a new one too, as on its own page.
  const reach = (id: string) => hub.chats.find(c => c.sessionId === id && c.live && !boxNote(c))
  const pastRuns = <PastRuns ends={(hub.loopEnds ?? []).filter(e => e.id !== (report && report.end?.id) && inProjects({ cwd: e.cwd }, projects))} live={id => !!reach(id)} onReview={review}
    onSend={(e, text) => { const chat = reach(e.sessionId); tell(chat ? { type: 'hub-send', sessionId: chat.sessionId, text } : { type: 'hub-new-chat', path: e.cwd, text, remote: false }) }} />
  const showNew = (id: string) => {
    const card = freshCard()
    if (!card) { go('chats'); return select(id, true) }
    card.scrollIntoView({ block: 'center' })
    card.focus({ preventScroll: true })
    // A new chat can move down the list while its first steps come in.
    setTimeout(() => {
      const now = freshCard(), r = now?.getBoundingClientRect()
      if (now && r && now === document.activeElement && (r.top < 0 || r.bottom > innerHeight - 80)) now.scrollIntoView({ block: 'center' })
    }, 2000)
  }
  const setup = run && !run.dismissed && <FirstRunCard run={run} onStep={step} onHide={hideRun} compact ready={toApprove && { name: toApprove.name, open: () => openChat(toApprove.id) }} />
  const homeBar = coder && <div className="hf-bar">{filter}<div className="hf-switch" role="group" aria-label="Home layout">
    {(['Queue', 'Board'] as const).map(w => <button key={w} type="button" className="hub-btn sm" aria-pressed={board === (w === 'Board')} onClick={() => pickBoard(w === 'Board')}>{w}</button>)}
  </div></div>
  const nowProps: ComponentProps<typeof NowPage> = { day: dayNumbers(today, tasks), needs: needsWith, needsCount, working: lanes.working, done: lanes.done, jarvis, filter: homeBar, stuck: hub.stuck, onOpen: openChat, onDone, tint: tintOf }
  const todoHere = todoAt ? { folder: todoAt, list } : undefined
  const choice = sb.coderView === undefined && <ViewChoice onPick={on => send({ type: 'hub-coder-view', on })} />
  // A Research-space run shows on the Research page; a project chat's research shows under its chat.
  const openResearch = (id: string) => { if (liveDrafts(hub).some(d => d.sessionId === id)) { setResearch({ live: id }); go('research') } else openChat(id) }
  const tracker = <ResearchTracker hub={hub} onOpen={openChat} onResearch={openResearch} />
  const filesProps = { hub, send, problem, demo: isDemo, onPhone, onChat: openChat, here: here ?? pickedCwd }
  const pages: Record<Exclude<Page, `map-${string}` | 'notices'>, ReactNode> = {
    now: <>{choice}{coder && board ? <NowLayouts fresh={fresh} hub={hub} send={send} projects={projects} todo={todoHere} onPlan={() => go('plan')} ended={loopEnds} away={awayCard} setup={<>{setup}{outs}</>} page={<NowPage {...nowProps} />} />
      : <HomeFocus onSignIn={toSignIns} coder={coder} strip={strip} hub={hub} send={send} tidy={tidy} onProject={() => step('project')} asking={panel !== 'none'} jarvis={jarvis} filter={homeBar} working={lanes.working} done={lanes.done} fresh={fresh} onOpen={openChat} onDone={onDone} tint={tintOf}
        loops={loopProps} setup={setup} away={awayCard} guided={guidedHome(run)} problem={problem} todo={todoHere} onPlan={() => go('plan')} onLive={() => { setPeek(true); go('live') }} />}</>,
    chats: <div className="hub-chats" data-open={pick.id && current?.chat.sessionId === pick.id ? '' : undefined}>
      <aside className="hub-rail" aria-label="Chats">{!!archived.length && <button type="button" className="hub-link" onClick={() => setReveal({ at: Date.now() })}>History</button>}{filter}{chatCards}{history}{pastRuns}{coder && <Snapshots hub={hub} send={send} />}</aside>
      <div className="hub-chat-main">{current && !dock.phone && <button type="button" className="hub-btn cp-back" onClick={toRail}>‹ Back to chats</button>}{picture}{current && <ResearchPanel key={`rp-${current.chat.sessionId}`} sessionId={current.chat.sessionId} hub={hub} inline />}</div>
    </div>,
    plan: <PlanPage hub={hub} folder={plan.folder} todo={todo} today={todayCard} jev={coder && jev} />,
    ideas: <IdeasPage hub={hub} send={send} onShow={id => { writeStore(PLAN_TAB_KEY, 'queue'); go('plan'); showRow(id, 60) }}
      onStart={text => { const had = getDraft('newchat').trim(); setDraft('newchat', had ? `${had}\n\n${text}` : text); setPanel('new'); window.scrollTo({ top: 0 }) }} />,
    live: <LivePage macLoad={hub.macLoad} version={hub.update?.current} onChat={openChat} smart={hub.smart} mirofish={hub.mirofish} localModels={hub.localModels} crowd={hub.crowdAb} reports={hub.mirofishReports} sourceChecks={hub.sourceChecks} lab={hub.testLab} projects={hub.projects} testRuns={hub.testRuns} controls={hub.controls.switchboard} send={send} />,
    ship: <ShipPage hub={hub} cards={cards} rows={shipList} pick={shipping} onPick={setShipAt} onChat={openChat} phone={onPhone} send={send}
      dev={dev} terminals={<Terminals hub={hub} send={send} />} tracker={tracker} changes={changes} git={git} />,
    files: <FilesPage {...filesProps} />,
    settings: gear,
    // #lab links from before Lab moved into Live open Live's Setup tab
    lab: <LivePage macLoad={hub.macLoad} version={hub.update?.current} onChat={openChat} smart={hub.smart} mirofish={hub.mirofish} localModels={hub.localModels} crowd={hub.crowdAb} reports={hub.mirofishReports} sourceChecks={hub.sourceChecks} lab={hub.testLab} projects={hub.projects} testRuns={hub.testRuns} tab="setup" controls={hub.controls.switchboard} send={send} />,
    research: <ResearchPage onChat={openChat} hub={hub} />,
    workbench: <Workbench onChat={openChat} />,
    usage: <UsagePage hub={hub} isDemo={isDemo} meters={meters} send={send} onOpen={openChat} live={id => cards.some(c => c.chat.sessionId === id)} />,
  }

  return (
    <div className="hub hub-shell" data-page={view} data-map={isMap(view) || undefined} style={{ background: 'var(--hub-surface)', color: 'var(--hub-body)', font: '400 14px/1.6 var(--hub-sans)' }}>
      {shortcuts}
      <Nav page={view} go={go} onFind={() => setFinding(true)} findKey={isMac() ? '⌘K' : 'Ctrl K'} simple={!coder} onCoder={on => send({ type: 'hub-coder-view', on })}
        counts={{ needs: needsAll, chats: cards.length, plan: planCount(hub, Date.now()), live: liveCount(hub), ship: shipCount(hub.ship) }} />
      <div className="hub-col">
        {header}
        {phoneHint}
        {pauseBanner}
        {hub.loadHeld && <p className="hub-load-held" role="status">{hub.loadHeld}</p>}
        {devices}
        {panel !== 'none' && newChat}
        <main className="hub-page" id="hub-main" tabIndex={-1} aria-label={view}>{isMap(view) ? null : pages[view as keyof typeof pages]}</main>
        <Notes>
          <RefusedNotes problem={problem} dropped={hub.dropped} name={chatName} send={send} onCopy={copyText} />
          <NewsNotes hub={hub} rows={notices} demo={isDemo} send={send} onNext={n => opensHere(n) ? setBell(n.id) : onNext(n)} word={n => nextWord(n, coder)}
            hide={n => !!bell || view === 'now' && !!away.view?.ids.includes(n.id) || (n.group === 'needs' ? view === 'now' : !!n.research && view === 'research') || !!n.chat && !n.research && (reading?.id === n.chat || view === 'chats' && currentId === n.chat)} />
          {started.start && !told && <StartedNote key={started.start.at} start={started.start} fresh={started.fresh} problem={notStarted} onShow={showNew} onClose={started.clear} />}
          <SaidNote {...saidProps} />
          <Flash text={inert && 'Only works inside VS Code'} />
          <Flash text={refused} />
        </Notes>
        {word && view === 'chats' && <div ref={dock.setSlot} className="cdk-slot" hidden={!dock.seen} />}
        <StatusBar simple={!coder} meters={meters} dev={coder ? (hub.dev ?? []).map(d => ({ running: d.port ? 1 : 0, label: `${d.repo} :${d.port}` })) : []} onDev={() => go('ship')}
          awake={hub.awake} onAwake={on => send({ type: 'hub-awake', on })} calls={phoneOn} onCalls={on => send({ type: 'hub-switchboard', key: 'phone', value: on })}
          phone={phoneButton} ship={coder && shipChip} />
      </div>
      {bell && <NoticePanel {...noticeProps} at={typeof bell === 'string' ? bell : undefined} strip={{ ...strip, stuck: due.stuck, needs: asksOf(cards), fails: allFails, approvals: doneOf(cards) }} loops={{ ...loopProps, ends: (due.loopEnds ?? []).filter(e => !e.seen) }} problem={problem} onClose={() => { setBell(false); bellBtn.current?.focus() }} />}
      {switcher}
      {usage && <UsageDialog meters={meters} pause={hub.pause} onClose={() => setUsage(false)} />}
      {mapView}
      {coder && isMap(page) && <MapBar page={page} go={go} onBack={() => go(back.current)} />}
      {chatView}
      <Guide page={view} go={go} coder={!!coder} />
      <WorkbenchSignal adjust={isDemo ? undefined : hub.adjust ?? NO_ADJUST} path={hub.projects[0]?.path} />
      <ResearchSignal items={hub.research} folders={hub.researchFolders} send={send} />
    </div>
  )
}
