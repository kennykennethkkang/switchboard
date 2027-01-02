/** What Switchboard itself sends off this computer, by kind. No node here: web/lib/sent.ts reads it too. */

/**
 * Each kind and its switch. own: kept in the sentOff switch. none: he starts it himself. The rest had a switch before:
 * learn and phoneWhen in Settings, research the auto filing, sync its own row, todo one per project on Plan.
 */
export const SENT_KINDS = {
  title: 'own', tidy: 'own', split: 'own', route: 'own', pick: 'own', plan: 'own', ideas: 'own', asked: 'own', translate: 'own', models: 'own',
  learn: 'learn', push: 'phoneWhen', research: 'research', sync: 'sync', todo: 'todo',
  jarvis: 'none', summary: 'none', commit: 'none', discuss: 'none', call: 'none', lab: 'none',
} as const
export type SentKind = keyof typeof SENT_KINDS
export const ALL_SENT = Object.keys(SENT_KINDS) as SentKind[]
export const OWN_SENT = ALL_SENT.filter(k => SENT_KINDS[k] === 'own')

/** router: a model on OpenRouter. notes: the private sync repo. repo: the project's own, where its shared to-do list goes. */
export type SentTo = 'claude' | 'codex' | 'jev' | 'phone' | 'bland' | 'notes' | 'repo' | 'router'

/** length: of the whole text. ok false: no answer came back, though the text may have left. */
export type SentRow = { id: string; at: number; kind: SentKind; to: SentTo; chat?: string; project?: string; length: number; ok?: false }
/** On the first page only, today: texts per receiver; cleared: when he last cleared the list, in ms. gaps: days whose list is not whole, full or unreadable. */
export type SentPage = { rows: SentRow[]; more?: true; today?: Partial<Record<SentTo, number>>; cleared?: number; gaps?: string[] }
/** No text: that day's list was nearly full, so only the row was kept. */
export type SentText = SentRow & { text?: string; cut?: true }
export type SentAnswer = { page?: SentPage; text?: SentText; problem?: string }
export type SentAsk =
  | { type: 'hub-sent-list'; reqId: string; kind?: SentKind; before?: string }
  | { type: 'hub-sent-text'; reqId: string; id: string }
  | { type: 'hub-sent-clear'; reqId: string }

export const SENT_ID = /^(\d{4}-\d\d-\d\d)-[0-9a-f]{12}$/
export const SENT_OFF = 'Off in What leaves this computer'
/** Its kind is off, so nothing was sent. */
export class SentOff extends Error { constructor() { super(SENT_OFF) } }

/** The kinds turned off, out of the sentOff switch. */
export const offKinds = (sentOff?: string): string[] => (sentOff ?? '').split(',').filter(Boolean)
/** sentOff with one kind set; a kind only a newer version knows stays. */
export const withSwitch = (sentOff: string | undefined, kind: SentKind, on: boolean): string =>
  [...offKinds(sentOff).filter(k => k !== kind), ...(on ? [] : [kind])].sort().join()
