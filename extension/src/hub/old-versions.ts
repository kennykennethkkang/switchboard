/** Old Switchboard folders VS Code leaves until a full restart: counted for Settings, removed only on its button. */
import * as fs from 'fs'
import * as http from 'http'
import * as path from 'path'
import { json } from 'stream/consumers'
import { readWindows, type Win } from './dev'
import { run } from './local'
import { diskVersion, newerVersion } from './self-update'
import type { HubState } from './types'

const ID = 'kennykennethkkang.switchboard'
const FOLDER = /^kennykennethkkang\.switchboard-(\d+\.\d+\.\d+)$/

/** The version an open window runs; undefined when it does not say. */
export const askVersion = (w: Win) => new Promise<string | undefined>(done => {
  http.get({ host: '127.0.0.1', port: w.port, path: '/hub/state?fields=update', agent: false, headers: { 'x-switchboard-token': w.hubToken }, signal: AbortSignal.timeout(5000) }, res => {
    json(res).then(v => done((v as HubState).update?.current), () => done(undefined))
  }).on('error', () => done(undefined))
})

/** The folders in dir safe to delete, given what the open windows run; undefined when VS Code's lists cannot be read. */
export async function removable(dir: string, running: string[]): Promise<string[] | undefined> {
  const read = (file: string) => fs.promises.readFile(path.join(dir, file), 'utf8')
  let current: string | undefined, entries: fs.Dirent[]
  try {
    current = diskVersion(await read('extensions.json'), ID)
    entries = await fs.promises.readdir(dir, { withFileTypes: true })
  } catch { return undefined }
  if (!current) return undefined
  const old: string[] = []
  // A Dirent does not follow links, so a symlink is no directory here.
  for (const e of entries) {
    const v = FOLDER.exec(e.name)?.[1]
    if (v && e.isDirectory() && newerVersion(current, v)) old.push(v)
  }
  if (!old.length) return []
  let obsolete: Record<string, unknown>
  try { obsolete = JSON.parse(await read('.obsolete')) } catch { return undefined }
  if (!obsolete || typeof obsolete !== 'object' || Array.isArray(obsolete)) return undefined
  return old.filter(v => obsolete[`${ID}-${v}`] === true && !running.includes(v)).map(v => path.join(dir, `${ID}-${v}`))
}

/** What Settings shows for the extensions folder dir; remove deletes the folders first. */
export async function oldVersions(dir: string, remove = false, windows = () => Promise.all(readWindows().map(askVersion))): Promise<NonNullable<HubState['oldVersions']>> {
  const running = (await windows()).map(v => v ?? '')
  if (running.includes('')) return { count: 0, bytes: 0, note: 'An open window did not say which version it runs, so none can be removed now.' }
  const dirs = await removable(dir, running)
  if (!dirs) return { count: 0, bytes: 0, note: 'Could not read the list of old versions, so none can be removed.' }
  if (remove && dirs.length) {
    let gone = 0
    for (const d of dirs) await fs.promises.rm(d, { recursive: true, force: true }).then(() => { gone++ }, () => undefined)
    return { ...await oldVersions(dir, false, windows), note: `Removed ${gone} old version${gone === 1 ? '' : 's'}.${gone < dirs.length ? ` ${dirs.length - gone} could not be removed.` : ''}` }
  }
  // shortcut: no du on Windows, so the row shows the count without a size there.
  const du = dirs.length ? await run('du', ['-sk', ...dirs], 60_000) : ''
  return { count: dirs.length, bytes: du.split('\n').reduce((n, l) => n + (parseInt(l) || 0), 0) * 1024 }
}
