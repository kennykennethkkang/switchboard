import { after, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { TerminalTags } from '../src/hub/terminal-tags'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-follow-'))
process.env.HOME = process.env.USERPROFILE = home
after(() => fs.rmSync(home, { recursive: true, force: true }))
const state = { chats: [] as object[], starred: [], archive: [], progress: [], projects: [], controls: { switchboard: {}, claude: {} }, signIns: { projects: {}, chrome: [] } }
type Term = { name: string; exitStatus: unknown; processId: Promise<number>; show(): void; sendText(): void; dispose(): void }
const terminals: Term[] = [], tags = new TerminalTags<Term>()
const Module = require('module') as { _load: (...args: any[]) => any }
const original = Module._load
Module._load = function (name, ...args) {
  if (name === 'vscode') return { window: { terminals }, workspace: { isTrusted: true, workspaceFolders: [] } }
  if (!args[0].filename.endsWith('actions.ts')) return original.call(this, name, ...args)
  if (name === './hub-service') return { hub: { get: () => state } }
  if (name === './ais') return { ...original.call(this, name, ...args), cliPath: async () => 'codex' }
  if (name === './terminals') return { tags, openChatTerminal: ({ name }: { name: string }, prefix: string, chat?: string) => {
    // Switchboard starts Codex with exec, so the terminal's pid is Codex's own.
    const t: Term = { name, exitStatus: undefined, processId: Promise.resolve(process.pid), show() {}, sendText() {}, dispose() {} }
    terminals.push(t)
    tags.own(t, prefix, chat)
    return t
  } }
  return original.call(this, name, ...args)
}
const { followCodex, resumeChat, codexTied, closeCodexChat, codexExited, openCodexFolders } = require('../src/hub/actions') as typeof import('../src/hub/actions')
Module._load = original

let old = '', next = ''
const prompt = (o: object = {}) => ({ hook_event_name: 'UserPromptSubmit', session_id: next, turn_id: 't', cwd: home, codex_pid: process.pid, ...o })
const record = () => JSON.parse(fs.readFileSync(path.join(home, '.claude', 'switchboard', 'codex-open', `${process.pid}.json`), 'utf8'))
beforeEach(async () => {
  terminals.length = 0
  codexExited.clear()
  old = randomUUID(); next = randomUUID()
  state.chats = [{ sessionId: old, cwd: home, ai: 'codex', live: true }]
  assert.equal(await resumeChat(old, 'codex'), undefined)
})

test('a prompt after /clear or /new ties the terminal to the new session and ends the old chat', async () => {
  assert.equal(await followCodex(prompt()), true)
  assert.equal(codexTied(next), true)
  assert.equal(codexTied(old), false)
  assert.equal(tags.chatOf(terminals[0]), next)
  assert.ok(codexExited.has(old))
  assert.equal(record().sessionId, next)
  assert.ok(!openCodexFolders()!.some(o => o.sessionId === old))
  assert.ok(openCodexFolders()!.some(o => o.sessionId === next && o.pid === process.pid))
  assert.equal(closeCodexChat(old), false)
})

test('/resume back to the first chat ties it again', async () => {
  await followCodex(prompt())
  state.chats.push({ sessionId: next, cwd: home, ai: 'codex', live: true })
  assert.equal(await followCodex(prompt({ session_id: old })), true)
  assert.equal(codexTied(old), true)
  assert.equal(codexTied(next), false)
  assert.equal(codexExited.has(old), false)
})

test('after a window reload, with only the saved terminal tag left, the tie still moves', async () => {
  terminals.length = 0
  const t: Term = { name: 'Codex: Fix', exitStatus: undefined, processId: Promise.resolve(process.pid), show() {}, sendText() {}, dispose() {} }
  terminals.push(t)
  tags.seen(t, true, { sessionId: old, at: 1 })
  assert.equal(await followCodex(prompt()), true)
  assert.equal(tags.ourOf(next), t)
  assert.equal(codexTied(next), true)
  assert.equal(record().sessionId, next)
})

test('the new session is followed into the folder it runs in', async () => {
  const tree = path.join(home, 'tree')
  await followCodex(prompt({ cwd: tree }))
  assert.equal(record().cwd, tree)
})

test('the same session, a sub-agent, a role run and a Claude chat leave the tie alone', async () => {
  for (const o of [{ session_id: old }, { agent_id: 'a' }, { role_run: 'qa-codex' }, { codex_pid: undefined }]) assert.equal(await followCodex(prompt(o)), false)
  state.chats = [{ sessionId: old, cwd: home, ai: 'claude', live: true }]
  assert.equal(await followCodex(prompt()), false)
  assert.equal(codexTied(old), true)
})
