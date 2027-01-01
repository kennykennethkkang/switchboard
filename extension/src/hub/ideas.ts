/**
 * The Ideas page: things to add to a project later, and ideas for new projects.
 * Pure, so the web demo runs the same edits; ideas-file.ts keeps the list on disk.
 */
import type { Idea, IdeaStatus } from './types'

export const IDEA_STATUSES: readonly IdeaStatus[] = ['new', 'soon', 'someday', 'done']
export const IDEA_MAX = { title: 200, note: 4000, link: 2000, count: 1000 }

/** One flat shape so the hub's command check can see every field. edit and delete need id; on edit, project null
 *  moves it to New projects and note or link '' clears it. */
export type IdeaOp = { op: 'add' | 'edit' | 'delete'; id?: string; title?: string; note?: string; link?: string; project?: string | null; status?: IdeaStatus }

export const isIdea = (v: unknown): v is Idea => {
  const i = v as Idea
  const optStr = (s: unknown) => s === undefined || typeof s === 'string'
  return !!i && typeof i.id === 'string' && typeof i.title === 'string' && IDEA_STATUSES.includes(i.status) && typeof i.at === 'number'
    && typeof i.updatedAt === 'number' && optStr(i.note) && optStr(i.link) && optStr(i.project) && optStr(i.from)
}

/** An idea as one text: what its card and the check are made from, and what a Plan item or a new chat gets. */
export const ideaText = (i: Pick<Idea, 'title' | 'note' | 'link'>) => [i.title, i.note, i.link].filter(Boolean).join('\n')

const cut = (s: string | undefined, max: number) => s?.trim().slice(0, max) || undefined

/** list after one edit; a bad edit (empty title, unknown id, full list) leaves it as it was. */
export function applyIdea(list: Idea[], c: IdeaOp, now = Date.now(), id = now.toString(36) + Math.random().toString(36).slice(2, 6)): Idea[] {
  if (c.op === 'delete') return list.filter(i => i.id !== c.id)
  if (c.op === 'add') {
    const title = cut(c.title, IDEA_MAX.title)
    if (!title || list.length >= IDEA_MAX.count) return list
    const idea: Idea = { id, title, status: c.status ?? 'new', at: now, updatedAt: now }
    const note = cut(c.note, IDEA_MAX.note), link = cut(c.link, IDEA_MAX.link), project = cut(c.project ?? undefined, IDEA_MAX.link)
    return [{ ...idea, ...(note && { note }), ...(link && { link }), ...(project && { project }) }, ...list]
  }
  const old = list.find(i => i.id === c.id)
  if (!old) return list
  const next: Idea = { ...old, updatedAt: now }
  if (c.title !== undefined) { const t = cut(c.title, IDEA_MAX.title); if (!t) return list; next.title = t }
  if (c.status) next.status = c.status
  for (const [k, max] of [['note', IDEA_MAX.note], ['link', IDEA_MAX.link]] as const) {
    if (c[k] === undefined) continue
    const v = cut(c[k], max)
    if (v) next[k] = v; else delete next[k]
  }
  if (c.project === null) delete next.project
  else if (c.project !== undefined) { const p = cut(c.project, IDEA_MAX.link); if (p) next.project = p }
  return list.map(i => (i.id === c.id ? next : i))
}
