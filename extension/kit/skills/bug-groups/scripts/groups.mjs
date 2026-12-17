#!/usr/bin/env node
// Bug groups -> Switchboard to-do: gives each group a key, says which are already on the to-do list
// (open or recently done), and prints the todo_add text for the rest.
// Usage: node groups.mjs <groups.json> [project folder]   (folder defaults to the current one)
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const TEXT_MAX = 2000
const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const sha1 = s => createHash('sha1').update(s).digest('hex')

export const keyOf = g => sha1([norm(g.area), ...g.bugs.map(norm).sort()].join('\n')).slice(0, 8)
export const tagOf = g => `bug-group ${keyOf(g)}`

export function todoText(g) {
  const tail = `${g.report ? ` Report: ${g.report}.` : ''} Fix each, then rerun the tester path to confirm. ${tagOf(g)}`
  const head = `Fix and test tester bugs: ${g.title} (${g.area}), ${g.bugs.length} bug${g.bugs.length === 1 ? '' : 's'}:`
  const body = head + g.bugs.map((b, i) => ` ${i + 1}) ${String(b).trim()}`).join('')
  // shortcut: a long group is cut to fit the to-do cap, tag kept; split the group if this fires.
  const room = TEXT_MAX - tail.length - 4
  return (body.length > room ? body.slice(0, room) + ' ...' : body) + tail
}

/** The project's to-do doc: refs/switchboard/todo in its repo, else Switchboard's file for a plain folder. */
export function readTodo(folder) {
  let root
  try { root = execFileSync('git', ['-C', folder, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { /* not a repo */ }
  if (root) {
    try { return JSON.parse(execFileSync('git', ['-C', root, 'cat-file', 'blob', 'refs/switchboard/todo:todo.json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 << 20 })) } catch { return { todo: [] } }
  }
  const file = join(homedir(), '.claude', 'switchboard', 'todo', `${sha1(folder)}.json`)
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { todo: [] }
}

export function plan(groups, doc) {
  return groups.map(g => {
    if (!g?.title || !g?.area || !Array.isArray(g.bugs) || !g.bugs.length) throw new Error(`a group needs title, area and bugs: ${JSON.stringify(g).slice(0, 120)}`)
    const tag = tagOf(g)
    const open = (doc.todo ?? []).find(t => t.text.includes(tag))
    if (open) return { key: keyOf(g), title: g.title, status: 'sent', id: open.id }
    const done = (doc.ticked ?? []).find(t => t.text.includes(tag))
    if (done) return { key: keyOf(g), title: g.title, status: 'done', id: done.id }
    return { key: keyOf(g), title: g.title, status: 'new', text: todoText(g) }
  })
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, folder = process.cwd()] = process.argv.slice(2)
  if (!file) { console.error('usage: node groups.mjs <groups.json> [project folder]'); process.exit(2) }
  const rows = plan(JSON.parse(readFileSync(file, 'utf8')), readTodo(resolve(folder)))
  console.log(JSON.stringify(rows, null, 1))
  process.exit(rows.some(r => r.status === 'new') ? 1 : 0)
}
