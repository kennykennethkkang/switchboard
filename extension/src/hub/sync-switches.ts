/** Which of Switchboard's switches travel between computers, and what a sync changed in them. No vscode here. */
import { isRecord } from '../fs-utils'

// A window style of this Mac, a model this computer may not have, and what a chat may do without asking.
const LOCAL = new Set(['hooks', 'oneWindow', 'nemotronModel', 'askClaude', 'askCodex', 'claudeMode', 'codexMode'])
// Unset means a default for these: written as null, so clearing one travels too.
const CLEARABLE = { mainAi: null, codexModel: null, codexEffort: null }

/** The switches as the synced file holds them. */
export const switchesFile = (kept: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries({ ...CLEARABLE, ...kept }).filter(([k, v]) => !LOCAL.has(k) && v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)))

/** The switches the synced file sets differently from this computer. */
export function changedSwitches(kept: Record<string, unknown>, file: unknown): Record<string, unknown> {
  if (!isRecord(file)) return {}
  const mine = switchesFile(kept)
  return Object.fromEntries(Object.entries(file).filter(([k, v]) => !LOCAL.has(k) && JSON.stringify(v) !== JSON.stringify(mine[k])))
}
