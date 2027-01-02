import type { HubState, Installed, SweepRecord } from './hub-types'
import { pausePct, type PauseAt } from '../../extension/src/hub/pause-at'
import { ALL_SENT, type SentKind } from '../../extension/src/hub/sent-kinds'
import { KIND_WORDS } from './sent'

/** tips: each name's description, same order as names. */
export type GearRow = { label: string; hint: string; names: string[]; tips: (string | undefined)[]; match: boolean }
// skills: plugin:skill, the form Claude Code names them in.
type Entry = { text: string; key: string; skills?: string[]; tip?: string }

const short = (i: Installed) => i.name.split('@')[0]

// A review only counts for the files it saw, and never stands in for Approve on a hold.
const reviewed = (r: SweepRecord | undefined) => !!r?.reviewed && r.reviewed.digest === r.digest && !(r.hold && !(r.approvedAt && r.approvedDigest === r.digest))

/** A plugin's or skill's sweep badge: Clean, Review, Reviewed, Approved or Unscanned. */
export function sweepBadge(r: SweepRecord | undefined): 'Clean' | 'Review' | 'Reviewed' | 'Approved' | 'Unscanned' {
  if (r?.approvedAt && r.approvedDigest === r.digest) return 'Approved'
  if (r?.state === 'review' && reviewed(r)) return 'Reviewed'
  return r?.state === 'clean' ? 'Clean' : r?.state === 'review' ? 'Review' : 'Unscanned'
}

/** The sweep's tools still installed: a record for an uninstalled tool or an older plugin version never shows. */
export function sweptNow(hub: Pick<HubState, 'installed' | 'sweep'>): [string, SweepRecord][] {
  return Object.entries(hub.sweep?.tools ?? {}).filter(([n, r]) => hub.installed.some(i => i.name === n && (i.kind !== 'plugin' || !i.path || i.path === r.path)))
}

/** The triage verdict and why, for a tooltip, while the review counts. */
export const sweepTip = (r: SweepRecord | undefined) => (r?.reviewed && reviewed(r) ? `${r.reviewed.verdict}: ${r.reviewed.why}` : undefined)

/** The gear's lists of installed things. q is lower case; while set, a row keeps only the names that match. */
export function gearRows(hub: Pick<HubState, 'installed' | 'connections' | 'sweep'>, q: string): GearRow[] {
  const of = (kind: Installed['kind'], enabled?: boolean) => hub.installed.filter(i => i.kind === kind && (enabled === undefined || i.enabled === enabled))
  // Only plugins and skills are swept; no badge until a sweep has a result for that one.
  const badge = (i: Installed) => ((i.kind === 'plugin' || i.kind === 'skill') && hub.sweep?.tools[i.name] ? sweepBadge(hub.sweep.tools[i.name]).toLowerCase() : '')
  const tip = (i: Installed) => [i.description, sweepTip(hub.sweep?.tools[i.name])].filter(Boolean).join('. ') || undefined
  const plain = (items: Installed[]): Entry[] => items.map(i => ({ text: `${short(i)}${badge(i) ? ` (${badge(i)})` : ''}`, key: i.name, tip: tip(i) }))
  const marked = (items: Installed[]): Entry[] => items.map(i => {
    const notes = [i.skills?.length && String(i.skills.length), !i.enabled && 'off', badge(i)].filter(Boolean).join(', ')
    return { text: `${short(i)}${notes ? ` (${notes})` : ''}`, key: i.name, skills: (i.skills ?? []).map(s => `${short(i)}:${s}`), tip: tip(i) }
  })
  const mcp = [...new Set(hub.connections.filter(c => c.kind === 'mcp').map(c => c.name))]
  const lists: Array<[string, string, Entry[]]> = [
    ['Roles', 'role', plain(of('role'))],
    ['Skills', 'skill', plain(of('skill', true))],
    ['Archived skills', 'skill', plain(of('skill', false))],
    ['Plugins', 'plugin', marked(of('plugin'))],
    ['Mods', 'mod', marked(of('mod'))],
    ['MCP servers', 'server', mcp.map(n => ({ text: n, key: n }))],
    ['Jev presets', 'preset', plain(of('preset'))],
    ['Design references', 'reference', plain(of('asset'))],
  ]
  // Design references only show once a project has some.
  return lists.filter(([, word, entries]) => word !== 'reference' || entries.length).map(([label, word, entries]) => {
    const hint = `${entries.length} ${word}${entries.length === 1 ? '' : 's'}`
    const whole = `${label} ${hint}`.toLowerCase().includes(q)
    const shown = entries.flatMap(e => {
      const self = e.key.toLowerCase().includes(q) || !!q && !!e.tip?.toLowerCase().includes(q)
      const hits = q && !self ? (e.skills ?? []).filter(s => s.toLowerCase().includes(q)).map(s => s.slice(s.indexOf(':') + 1)) : []
      if (hits.length) return [{ name: `${e.text}: ${hits.join(', ')}`, tip: e.tip }]
      return whole || self ? [{ name: e.text, tip: e.tip }] : []
    })
    return { label, hint, names: shown.map(x => x.name), tips: shown.map(x => x.tip), match: whole || shown.length > 0 }
  })
}

/** Each role's model as it runs: its frontmatter model, or the lead's for inherit (and no line, which Claude Code reads as inherit). */
export function roleModels(installed: Installed[], lead?: string): Record<string, string> {
  return Object.fromEntries(installed.filter(i => i.kind === 'role').map(i => [i.name, i.codex ? i.codexModel ?? 'codex default' : !i.model || i.model === 'inherit' ? lead ?? 'inherit' : i.model]))
}

/** Whether a settings search hits one of the words: whole keywords by their start, so one letter does not match everything. A phrase matches word starts in a row. */
export const keywordHit = (words: string, q: string) => !!q && ` ${words}`.includes(` ${q}`)

export const HEALTH_HINT = 'Windows, phone app, sync, hooks, sign-ins, mods, local models and disk space.'

/** What people type for a row whose own words lack it. */
export const ROW_WORDS: Record<string, string> = {
  'Notices on this computer': 'notifications alerts sounds popups banners',
  'Notices on your phone': 'notifications alerts sounds push',
  'Quiet hours': 'notifications alerts sounds mute silence night',
  'Where pop-ups show': 'notifications notices alerts popups',
  'Push to your phone': 'notifications alerts sounds',
  'Notify when a chat needs input': 'notifications notices alerts sounds',
  'Phone mode': 'notifications alerts',
  'Phone alerts': 'notifications notices sounds push',
}
/** Whether a settings search q (lower case) finds a row: any part of its own text, or the start of one of its words. */
export const rowHit = (r: { label: string; hint?: string; section: string }, q: string) => `${r.label} ${r.hint ?? ''} ${r.section}`.toLowerCase().includes(q) || keywordHit(ROW_WORDS[r.label] ?? '', q)

/** Settings blocks that are not rows, so search has to know them by name. to: the section to open; none, it sits under every page. coder: Simple view leaves it out. */
export const BLOCKS: Array<{ label: string; coder?: true; hint: string; to?: 'Accounts' | 'Installed' | 'Integrations' | 'Chats' | 'Privacy'; words: string }> = [
  { label: 'Accounts', to: 'Accounts', hint: 'AWS profiles, web app logins, and which ones each project uses.', words: 'accounts sign-ins sign in signin logins login aws web apps chrome projects' },
  { label: 'API keys', coder: true, to: 'Accounts', hint: 'Keys kept in a project\'s env file, and the AI sign-ins.', words: 'api keys key openrouter env secrets ai sign-ins sign in' },
  { label: 'Local models', to: 'Installed', hint: 'See which models run here and download the ones you need.', words: 'models ollama nemotron qwen gemma download drafts ratings' },
  { label: 'Sync', to: 'Installed', hint: 'Your other computers, what this one lacks, and Bring over.', words: 'sync github second other computer device move keys bring over backup back up' },
  { label: 'Installed', coder: true, to: 'Installed', hint: 'Every role, skill, plugin, mod and MCP server on this computer.', words: 'installed tools roles skills plugins mods mcp servers' },
  { label: 'Sweep', coder: true, to: 'Installed', hint: 'Scans plugins and skills; Fix in a chat, Rescan and Approve for the flagged ones.', words: 'sweep scan skillspector review flagged approve rescan safety' },
  { label: 'Set up', to: 'Installed', hint: 'Installs the plugins, mods, MCP servers, rules and roles Switchboard works with.', words: 'set up setup install kit' },
  { label: 'Export kit', coder: true, to: 'Installed', hint: 'Roles, skills, plugins and mods as one folder to copy to another computer.', words: 'export kit copy folder another mac windows computer backup back up' },
  { label: 'Add a plugin or skill', coder: true, to: 'Installed', hint: 'A GitHub repo, swept before it is added.', words: 'add plugin skill github repo install' },
  { label: 'Spend limits', coder: true, to: 'Integrations', hint: 'Monthly caps on paid tools, on the Usage page.', words: 'spend limits cap monthly paid dollars budget costs money prices' },
  { label: 'Check health', to: 'Chats', hint: HEALTH_HINT, words: 'check health doctor fix hooks diagnose disk space storage' },
  { label: 'What leaves this computer', to: 'Privacy', hint: 'Every text Switchboard sends by itself: what, when and to whom, with a switch for each kind.', words: 'what leaves this computer privacy private sent send sends data texts shared claude codex jev openrouter bland github tracking' },
  { label: 'Loops and Autopilot', hint: 'Not a setting: open a chat on Chats and pick one under its title, with how long it may run.', words: 'loops autopilot goal timer proactive run indefinitely rounds' },
  { label: 'Light and dark', hint: 'Not a setting: Switchboard follows the light or dark look of the device you read it on.', words: 'light dark theme mode colors appearance' },
  { label: 'About and credits', hint: 'At the bottom of every settings page.', words: 'about credits licenses license thanks' },
]
/** The blocks a settings search q (lower case) hits. */
export const blockHits = (q: string) => BLOCKS.filter(b => keywordHit(`${b.label.toLowerCase()} ${b.words}`, q))

// Other words people type for a kind.
const KIND_ALSO: Partial<Record<SentKind, string>> = { title: 'chat titles', pick: 'auto pick', learn: 'learn automatically', push: 'phone notices notifications', todo: 'to-do list', lab: 'crowd a/b test mirofish vote', jarvis: 'questions', call: 'call me bland' }
/** Each kind on What leaves this computer, for both searches. */
export const SENT_NAMES = ALL_SENT.map(kind => ({ kind, label: KIND_WORDS[kind].name, hint: KIND_WORDS[kind].what, words: `${KIND_WORDS[kind].name.toLowerCase()} ${KIND_ALSO[kind] ?? ''}` }))

/** What Models > Test models types into its new chat. */
export const benchPrompt = 'Run the model-bench skill: benchmark each role on the current Claude models, then show me the results and a recommended model per role.'

/** Models > Update models hint: what each alias runs now, when it was checked, and the last outcome. */
export function modelsLine(m: HubState['models'], now = Date.now()): string {
  const ids = Object.entries(m?.ids ?? {}).map(([a, id]) => `${a} ${id}`).join(', ')
  const when = m?.at ? `, checked ${Math.max(0, Math.round((now - m.at) / 3_600_000))}h ago` : ''
  const head = ids ? `Runs ${ids}${when}.` : 'Not checked yet.'
  return `${head} Runs doctor and Check health, benches the models, and updates the role and Auto picks. Runs by itself after a Claude Code update brings a new model.${m?.note ? ` Last: ${m.note}.` : ''}`
}

/** The pause-at value a switch sets: on brings back the last % (50 to 100), else 99; off is null. */
export const pauseValue = (on: boolean, last?: number) => (on ? (last !== undefined && last >= 50 && last <= 100 ? last : 99) : null)

/** The settings a new pause % saves. Until the 5-hour one has its own it follows a low weekly one, so the % shown is saved when that would move it. */
export function pauseEdit(key: 'pauseAt' | 'pauseAtFiveHour', pct: number, saved: PauseAt): Array<['pauseAt' | 'pauseAtFiveHour', number]> {
  const five = pausePct('five_hour', saved)
  return key === 'pauseAt' && five !== null && pausePct('five_hour', { ...saved, pauseAt: pct }) !== five ? [['pauseAtFiveHour', five], [key, pct]] : [[key, pct]]
}

/** 0 as 12 AM, 22 as 10 PM. */
export const clockHour = (h: string) => `${Number(h) % 12 || 12} ${Number(h) < 12 ? 'AM' : 'PM'}`

// The Chats pane's headings and the rows under each; a row in no list (Advanced mode for one project) joins Advanced.
const CHAT_GROUPS: Array<[string, string[]]> = [
  ['Chats', ['Continue at usage limit', 'Auto resume after usage limit', 'Pause near the limit', 'Auto-start chats', 'Claude chat permissions', 'Codex chat permissions', 'Main AI', 'Nemotron model', 'Your name', 'Hide done chats', 'Fresh branch for new chats', 'Brief for new chats']],
  ['Notices', ['Notices on this computer', 'Notices on your phone', 'Tell me again after 10 minutes', 'Quiet hours', 'Where pop-ups show', 'Push to your phone', 'Notify when a chat needs input']],
  ['Windows and phone', ['Phone mode', 'Phone alerts', 'Keep phone access in Apple Notes', 'Show agent browsers', 'One window', 'Keep Switchboard app running']],
  ['Advanced', ['Fix stuck items', 'Learn automatically', 'Stop dev servers and close tabs when a chat ends', 'Test anti-copy hardening (experimental)', 'Old Switchboard versions']],
]
/** Simple view shows these rows only. */
export const SIMPLE_ROWS = ['Your name', 'Main AI', 'Nemotron model', 'Continue at usage limit', 'Auto resume after usage limit', 'Pause near the limit', 'Notices on this computer', 'Notices on your phone', 'Tell me again after 10 minutes', 'Quiet hours', 'Phone mode', 'Phone alerts', 'Updates']
/** The settings Find offers by name; Settings' own search has them all. */
export const SETTING_NAMES = [...CHAT_GROUPS.flatMap(([, rows]) => rows), 'Updates']
export function chatGroups<T extends { label: string }>(rows: T[]) {
  const known = (l: string) => CHAT_GROUPS.some(([, ls]) => ls.includes(l))
  return CHAT_GROUPS.map(([head, ls]) => [head, rows.filter(r => ls.includes(r.label) || (head === 'Advanced' && !known(r.label)))] as const).filter(([, r]) => r.length)
}
