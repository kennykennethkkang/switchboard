import * as os from 'os'
import * as path from 'path'
import { readJsonOr, writeJsonAtomic } from '../fs-utils'
import { bornAt, readArchive } from './chains'
import { hub } from './hub-service'
import { ideaText, isIdea } from './ideas'
import { cardKey, readCards } from './item-card'
import { isLocal } from './nemotron'
import type { ArchivedChat, ChatRow, Idea, Project } from './types'

const ideasFile = () => path.join(os.homedir(), '.claude', 'switchboard', 'ideas.json')

export function readIdeas(file = ideasFile()): Idea[] {
  const list = readJsonOr(file, [])
  return Array.isArray(list) ? list.filter(isIdea) : []
}

export const writeIdeas = (list: Idea[], file = ideasFile()) => writeJsonAtomic(file, list)

export { ideaText }

// The ideas of a local chat carry the mark since 0.21.337.
const MARKED = Date.UTC(2026, 11, 31, 8), AROUND_MS = 5 * 60_000
type Known = Partial<Pick<ChatRow, 'sessionId' | 'name' | 'nemotron' | 'updatedAt'> & Pick<ArchivedChat, 'startedAt' | 'archivedAt'>>
const knownChats = (): Known[] => {
  const { chats, archive, starred } = hub.get()
  return [...chats, ...starred, ...(archive.length ? archive : readArchive(path.join(os.homedir(), '.claude', 'switchboard', 'archive.json')))]
}
/** Ideas from before the mark that a local chat saved, or may have: one with no chat name, or a name nobody knows, from while a local chat ran. Never saved: a write here would drop the rows isIdea skips. */
function held(list: Idea[], chats: () => Known[]): Idea[] {
  const unmarked = (i: Idea) => !i.local && i.at < MARKED
  if (!list.some(unmarked)) return list
  const known = chats(), local = known.filter(c => isLocal(c.nemotron))
  const named = (rows: Known[], i: Idea) => rows.some(c => i.from && c.name?.slice(0, 64) === i.from)
  const ran = (c: Known, at: number) => {
    const end = c.archivedAt ?? c.updatedAt ?? 0, start = bornAt(c.sessionId ?? '') ?? c.startedAt ?? end
    return at >= start - AROUND_MS && at <= end + AROUND_MS
  }
  return list.map(i => (unmarked(i) && (named(local, i) || (!named(known, i) && local.some(c => ran(c, i.at)))) ? { ...i, local: true as const } : i))
}

/** The board as the page gets it: with cards, and each project by its folder, since chats used to save only a name. */
export function shownIdeas(projects: Array<Pick<Project, 'name' | 'path'>> = [], file = ideasFile(), cardsFile?: string, chats = knownChats): Idea[] {
  const { cards } = readCards(cardsFile), folder = (p: string) => (path.isAbsolute(p) ? p : projects.find(x => x.name.toLowerCase() === p.toLowerCase())?.path ?? p)
  return held(readIdeas(file), chats).map(i => { const card = cards[cardKey({ text: ideaText(i) })]?.card; return { ...i, ...(i.project ? { project: folder(i.project) } : {}), ...(card ? { card } : {}) } })
}
