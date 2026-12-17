import * as os from 'os'
import * as path from 'path'
import { readJsonOr, writeJsonAtomic } from '../fs-utils'
import { isIdea } from './ideas'
import type { Idea } from './types'

const FILE = path.join(os.homedir(), '.claude', 'switchboard', 'ideas.json')

export function readIdeas(file = FILE): Idea[] {
  const list = readJsonOr(file, [])
  return Array.isArray(list) ? list.filter(isIdea) : []
}

export const writeIdeas = (list: Idea[], file = FILE) => writeJsonAtomic(file, list)
