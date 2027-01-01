/** Which of Switchboard's switches travel between computers, and what a sync changed in them. No vscode here. */
import { isRecord, readJsonOr, writeJsonAtomic } from '../fs-utils'
import { readSettingsFile } from '../hook-entries'

// A window style of this Mac, a model this computer may not have, and what a chat may do without asking.
const LOCAL = new Set(['hooks', 'oneWindow', 'nemotronModel', 'askClaude', 'askCodex', 'claudeMode', 'codexMode'])
// Unset means a default for these: written as null, so clearing one travels too.
const CLEARABLE = { mainAi: null, codexModel: null, codexEffort: null, quietHours: null }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Switches the other computers set to what this version does not take. mine: what this one has instead. */
export type Refused = Record<string, { theirs: unknown; mine?: unknown }>

/** The switches as the synced file holds them. A refused one stays as the others set it, until it is changed here. */
export function switchesFile(kept: Record<string, unknown>, refused: Refused = {}): Record<string, unknown> {
  const mine: Record<string, unknown> = { ...CLEARABLE, ...Object.fromEntries(Object.entries(kept).filter(([k, v]) => !LOCAL.has(k) && v !== undefined)) }
  for (const [k, r] of Object.entries(refused)) if (!LOCAL.has(k) && same(mine[k], r.mine)) mine[k] = r.theirs
  return Object.fromEntries(Object.entries(mine).sort(([a], [b]) => (a < b ? -1 : 1)))
}

/** Of the changes just put in place, those that did not take. before: the switches when the run started, so one picked here since counts as changed. */
export function refusedOf(kept: Record<string, unknown>, changed: Record<string, unknown>, before = kept): Refused {
  const mine = switchesFile(kept), was = switchesFile(before)
  return Object.fromEntries(Object.entries(changed).filter(([k, v]) => !same(mine[k], v)).map(([k, v]) => [k, { theirs: v, mine: was[k] }]))
}

/** The switches the synced file sets differently from this computer. */
export function changedSwitches(kept: Record<string, unknown>, file: unknown): Record<string, unknown> {
  if (!isRecord(file)) return {}
  const mine = switchesFile(kept)
  return Object.fromEntries(Object.entries(file).filter(([k, v]) => !LOCAL.has(k) && !same(v, mine[k])))
}

// Of ~/.claude/settings.json: how Claude looks and its limits. Never env, hooks, permissions or a command.
const word = (v: unknown) => typeof v === 'string' && /^[\w.:[\]-]{1,80}$/.test(v)
const [num, bool] = ['number', 'boolean'].map(t => (v: unknown) => typeof v === t)
const CLAUDE: Record<string, (v: unknown) => boolean> = {
  agentPushNotifEnabled: bool, autoCompactWindow: num, autoContinueAtUsageLimit: bool, idleCompaction: bool, inputNeededNotifEnabled: bool, model: word, remoteControlAtStartup: bool,
  skillListingBudgetFraction: num, skillListingMaxDescChars: num, skillOverrides: v => isRecord(v) && Object.values(v).every(word), theme: word, tui: word,
}

/** A value that is not the kind this version sends or takes. */
const odd = (k: string, v: unknown) => v !== undefined && v !== null && !CLAUDE[k](v)

/** What travels of Claude's settings, null for one not set; undefined when none is set here, unless one was before. was: the file so far; what is odd here or there, or known only to a newer version, stays as it is in it. */
export function claudeFile(settings: Record<string, unknown>, was?: unknown): Record<string, unknown> | undefined {
  const keys = Object.keys(CLAUDE), had = isRecord(was) ? was : undefined
  // No settings at all is a lost file, not a cleared one.
  return keys.some(k => settings[k] !== undefined) || (had && Object.keys(settings).length) ? { ...had, ...Object.fromEntries(keys.map(k => [k, (odd(k, settings[k]) || odd(k, had?.[k]) ? had?.[k] : settings[k]) ?? null])) } : undefined
}

/** The Claude settings the synced file sets differently from this computer. */
export const changedClaude = (settings: Record<string, unknown>, file: unknown): Record<string, unknown> =>
  isRecord(file) ? Object.fromEntries(Object.keys(CLAUDE).filter(k => k in file && !odd(k, file[k]) && !odd(k, settings[k]) && !same(file[k], settings[k] ?? null)).map(k => [k, file[k]])) : {}

export const withClaude = (settings: Record<string, unknown>, changed: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries({ ...settings, ...changed }).filter(([k, v]) => !(k in changed && v === null)))

/** Of these changes, the ones a sync brought: before is what this computer sent. One made here during the run is not among them. */
export const broughtIn = (changed: Record<string, unknown>, before: Record<string, unknown> | undefined): Record<string, unknown> =>
  Object.fromEntries(Object.entries(changed).filter(([k, v]) => !same(v, before?.[k])))

/** What a settings.json made anew lacks: with nothing left of what the copy holds, the gaps are a loss, not settings cleared here. */
export function lostClaude(settings: Record<string, unknown>, copy: unknown): Record<string, unknown> {
  if (!isRecord(copy) || !Object.keys(settings).length) return {}
  const had = Object.keys(CLAUDE).filter(k => (copy[k] ?? null) !== null && !odd(k, copy[k])), out = had.filter(k => settings[k] === undefined)
  return out.length > 1 && had.every(k => !same(settings[k], copy[k])) ? Object.fromEntries(out.map(k => [k, copy[k]])) : {}
}

/** Claude's settings around one run: writes the copy that travels, and answers what puts the text that came in in place, false when it could not. */
export function claudeTurn(settings: string, copy: string): (text?: string) => Promise<boolean> {
  const look = () => { const r = readSettingsFile(settings); return r.ok ? r.settings : undefined }
  const file = readJsonOr(copy), found = look(), lost = found ? lostClaude(found, file) : {}
  let was = found
  if (found && Object.keys(lost).length) try { writeJsonAtomic(settings, was = { ...found, ...lost }) } catch { was = undefined }
  const sent = was && claudeFile(was, file)
  if (sent && !same(file, sent)) writeJsonAtomic(copy, sent)
  // Empty at one end only is a save halfway, as is one that does not parse.
  const whole = (now?: Record<string, unknown>) => !!was && !!now && !Object.keys(was).length === !Object.keys(now).length
  return async text => {
    if (text === undefined) return true
    for (let n = 0; n < 4 && !whole(look()); n++) await new Promise(r => setTimeout(r, 250))
    const now = look()
    if (!now || !whole(now)) return false
    try {
      const changed = broughtIn(changedClaude(now, JSON.parse(text)), sent)
      if (Object.keys(changed).length) writeJsonAtomic(settings, withClaude(now, changed))
    } catch { return false }
    return true
  }
}
