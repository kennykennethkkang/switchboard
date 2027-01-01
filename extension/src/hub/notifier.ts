/** The small Mac app that shows Switchboard's notices, so a click comes back here (osascript's opens Script Editor). Source: extension/notifier. */
import { execFile } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { withLock } from '../fs-utils'
import type { News } from './types'

// One place for every version of the extension: macOS ties the user's Allow to the app.
const DIR = path.join(os.homedir(), '.claude', 'switchboard', 'notifier')
// main.swift's exit code when the user turned Switchboard's notices off in System Settings.
const REFUSED = 3
// The first notice waits on the user's Allow. The helper is never stopped for it: macOS would keep that as a no.
const OLD_WAY_MS = 15_000

const plist = (app: string) => { try { return fs.readFileSync(path.join(app, 'Contents', 'Info.plist'), 'utf8') } catch { return undefined } }

/** Copies the helper out of the extension when it is new or changed; its program, or undefined when there is none. */
export function installNotifier(from: string, dir = DIR): string | undefined {
  const app = path.join(dir, 'Switchboard.app'), bin = path.join(app, 'Contents', 'MacOS', 'Switchboard')
  const want = plist(from)
  if (!want) return undefined
  if (plist(app) === want) return bin
  const next = path.join(dir, `next-${process.pid}`)
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.cpSync(from, next, { recursive: true })
    withLock(app + '.lock', () => {
      if (plist(app) === want) return
      fs.rmSync(app, { recursive: true, force: true })
      fs.renameSync(next, app)
    })
    return bin
  } catch { return undefined } finally { fs.rmSync(next, { recursive: true, force: true }) }
}

export type Notice = { id: string; title: string; what: string; text: string; sound: string; app?: string }

/** The text rides in env: arguments show in the process list, and AppKit reads them as files to open. old: the notice without the helper. */
export function sendNotice(bin: string, n: Notice, old: () => void, waitMs = OLD_WAY_MS): Promise<void> {
  return new Promise(resolve => {
    let shown = false
    const plain = () => { if (!shown) old(); shown = true }
    const late = setTimeout(plain, waitMs)
    execFile(bin, [], { env: { ...process.env, SWITCHBOARD_NOTICE: JSON.stringify(n) } }, err => {
      clearTimeout(late)
      if (err && err.code !== REFUSED) plain()
      resolve()
    })
  })
}

/** The .app this editor runs from (vscode.env.appRoot). */
export const editorApp = (appRoot: string): string | undefined => /^.*?\.app(?=\/)/.exec(appRoot)?.[0]

/** The chat a clicked notice goes to; undefined: its row in the list. */
export function clickedChat(row: Pick<News, 'kind' | 'chat'> | undefined, chats: { sessionId: string; live?: boolean; ai?: string }[]): string | undefined {
  if (!row?.chat || row.kind === 'research') return undefined
  return chats.some(c => c.sessionId === row.chat && (c.live || c.ai === 'codex')) ? row.chat : undefined
}
