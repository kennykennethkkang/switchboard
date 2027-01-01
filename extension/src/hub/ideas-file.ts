import * as os from 'os'
import * as path from 'path'
import { readJsonOr, writeJsonAtomic } from '../fs-utils'
import { ideaText, isIdea } from './ideas'
import { cardKey, readCards } from './item-card'
import type { Idea, Project } from './types'

const ideasFile = () => path.join(os.homedir(), '.claude', 'switchboard', 'ideas.json')

export function readIdeas(file = ideasFile()): Idea[] {
  const list = readJsonOr(file, [])
  return Array.isArray(list) ? list.filter(isIdea) : []
}

export const writeIdeas = (list: Idea[], file = ideasFile()) => writeJsonAtomic(file, list)

export { ideaText }

/** The board as the page gets it: with cards, and each project by its folder, since chats used to save only a name. */
export function shownIdeas(projects: Array<Pick<Project, 'name' | 'path'>> = [], file = ideasFile(), cardsFile?: string): Idea[] {
  const { cards } = readCards(cardsFile), folder = (p: string) => (path.isAbsolute(p) ? p : projects.find(x => x.name.toLowerCase() === p.toLowerCase())?.path ?? p)
  return readIdeas(file).map(i => { const card = cards[cardKey({ text: ideaText(i) })]?.card; return { ...i, ...(i.project ? { project: folder(i.project) } : {}), ...(card ? { card } : {}) } })
}
