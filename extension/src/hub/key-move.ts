/** API keys on their way to another computer: one file locked with a code that is shown once, on its own ref of the private sync repo. */
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'crypto'
import { KEYS_META, KEY_NAMES, isKeyName, keyProblem, saveKey, type KeyStore } from './keys'
import type { ApiKeyName } from './types'

// Crockford's 32: no I, L, O or U.
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const DAY = 24 * 3_600_000
const MAX_BYTES = 64 * 1024
export const WRONG = 'That code does not open them'
const TOO_BIG = 'The locked file is too big to be one of Switchboard\'s'

/** What anyone who can read the repo sees. */
type Head = { from: string; at: number; keys: number }

export const newCode = () => Array.from(randomBytes(25), b => LETTERS[b & 31]).join('').replace(/.{5}(?=.)/g, '$&-')

export function readCode(text: string): string | undefined {
  const t = text.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  return t.length === 25 && [...t].every(c => LETTERS.includes(c)) ? t : undefined
}

const derive = (code: string, salt: Buffer) => new Promise<Buffer>((done, fail) => {
  scrypt(code.replace(/-/g, ''), salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }, (err, key) => { if (err) fail(err); else done(key) })
})
const bound = (h: Head) => Buffer.from(JSON.stringify([1, h.from, h.at, h.keys]))

export async function lock(keys: Partial<Record<ApiKeyName, string>>, code: string, head: Head): Promise<string> {
  const salt = randomBytes(16), nonce = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', await derive(code, salt), nonce, { authTagLength: 16 })
  c.setAAD(bound(head))
  const body = Buffer.concat([c.update(JSON.stringify(keys), 'utf8'), c.final()])
  const [s, n, t, b] = [salt, nonce, c.getAuthTag(), body].map(x => x.toString('base64'))
  return JSON.stringify({ head: { v: 1, from: head.from, at: head.at, keys: head.keys }, salt: s, nonce: n, tag: t, body: b })
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const parse = (file: string): Record<string, unknown> => { try { const x: unknown = JSON.parse(file); return isObject(x) ? x : {} } catch { return {} } }
const whole = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= max

/** The head once its shape holds. Not proven yet: only unlock does that. */
export function headOf(file: string): Head | undefined {
  const h = parse(file).head
  if (!isObject(h) || h.v !== 1) return undefined
  const { from, at, keys } = h
  return typeof from === 'string' && /^\P{Cc}{1,80}$/u.test(from) && whole(at, Number.MAX_SAFE_INTEGER) && whole(keys, 99) ? { from, at, keys } : undefined
}

/** Under 24 hours old. A clock a day off the other way counts as old too. */
export const fresh = (at: number, now = Date.now()) => Math.abs(now - at) < DAY

/** Why no code can open it here. */
export function fileProblem(file: string | undefined, now = Date.now()): string | undefined {
  if (file === undefined || Buffer.byteLength(file) > MAX_BYTES) return TOO_BIG
  const h = parse(file).head
  if (isObject(h) && typeof h.v === 'number' && h.v !== 1) return 'They were locked by another version of Switchboard'
  const head = headOf(file)
  return head && !fresh(head.at, now) ? 'They are older than 24 hours. Press Move keys on the other computer again' : undefined
}

export async function unlock(file: string, code: string, now = Date.now()): Promise<{ keys: unknown } | { problem: string }> {
  const problem = fileProblem(file, now)
  if (problem) return { problem }
  const x = parse(file), head = headOf(file)
  const [salt, nonce, tag, body] = [x.salt, x.nonce, x.tag, x.body].map(v => Buffer.from(typeof v === 'string' ? v : '', 'base64'))
  if (!head || salt.length !== 16 || nonce.length !== 12 || tag.length !== 16) return { problem: WRONG }
  const key = await derive(code, salt)
  try {
    const d = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 })
    d.setAAD(bound(head))
    d.setAuthTag(tag)
    return { keys: JSON.parse(Buffer.concat([d.update(body), d.final()]).toString('utf8')) }
  } catch { return { problem: WRONG } }
}

export function gather(store: KeyStore): Partial<Record<ApiKeyName, string>> {
  const out: Partial<Record<ApiKeyName, string>> = {}
  for (const n of KEY_NAMES) { const v = store.get(n); if (v && !keyProblem(n, v)) out[n] = v }
  return out
}

/** Saves what this computer lacks. kept: another value is here already. unknown: how many this version cannot take. Names only. */
export function put(keys: unknown, store: KeyStore, file = KEYS_META) {
  const out: Record<'saved' | 'kept' | 'failed', ApiKeyName[]> & { unknown: number } = { saved: [], kept: [], failed: [], unknown: 0 }
  // Read back: security -i can answer 0 for a line it refused.
  const adding: KeyStore = { ...store, set: (n, v) => { store.set(n, v, true); if (store.get(n) !== v) throw new Error('it is not there') } }
  for (const [name, value] of Object.entries(isObject(keys) ? keys : {})) {
    if (!isKeyName(name) || typeof value !== 'string' || keyProblem(name, value)) { out.unknown++; continue }
    const here = store.get(name)
    if (here) out[here === value ? 'saved' : 'kept'].push(name)
    else out[saveKey(adding, name, value, file) ? 'failed' : 'saved'].push(name)
  }
  return out
}

/** One request to the sync repo; url starts after its name. */
export type RepoApi = (method: string, url: string, body?: unknown) => Promise<Response>
const REF = 'switchboard/keys'
const FILE = 'keys.json'

async function bodyOf(r: Response): Promise<Record<string, unknown>> {
  if (!r.ok) throw new Error(r.status === 409 ? 'the sync repo is still empty: press Sync now first' : `GitHub answered ${r.status}`)
  const x: unknown = await r.json()
  return isObject(x) ? x : {}
}
function shaOf(x: unknown): string {
  const sha = isObject(x) ? x.sha : undefined
  if (typeof sha !== 'string' || !/^[0-9a-f]{40,64}$/.test(sha)) throw new Error('GitHub sent no id')
  return sha
}
async function tip(api: RepoApi): Promise<string | undefined> {
  const r = await api('GET', `/git/ref/${REF}`)
  // 409: a repo with nothing in it yet
  return r.status === 404 || r.status === 409 ? undefined : shaOf((await bodyOf(r)).object)
}

/** One commit with no parent, in place of any before it; its id. */
export async function pushKeys(api: RepoApi, file: string): Promise<string> {
  const made = async (kind: string, body: unknown) => shaOf(await bodyOf(await api('POST', `/git/${kind}`, body)))
  const blob = await made('blobs', { content: file, encoding: 'utf-8' })
  const tree = await made('trees', { tree: [{ path: FILE, mode: '100644', type: 'blob', sha: blob }] })
  const sha = await made('commits', { message: 'Locked API keys', tree, parents: [] })
  // The first time there is no ref to move.
  if (!(await api('PATCH', `/git/refs/${REF}`, { sha, force: true })).ok) await bodyOf(await api('POST', '/git/refs', { ref: `refs/${REF}`, sha }))
  return sha
}

/** file is left out when it is too big to be ours. */
export async function waitingKeys(api: RepoApi): Promise<{ sha: string; file?: string } | undefined> {
  const sha = await tip(api)
  if (!sha) return undefined
  const get = async (url: string) => bodyOf(await api('GET', url))
  const { tree } = await get(`/git/trees/${shaOf((await get(`/git/commits/${sha}`)).tree)}`)
  const entry: unknown = Array.isArray(tree) ? tree.find(t => isObject(t) && t.path === FILE) : undefined
  if (!isObject(entry) || !whole(entry.size, MAX_BYTES)) return { sha }
  const { content } = await get(`/git/blobs/${shaOf(entry)}`)
  return typeof content === 'string' ? { sha, file: Buffer.from(content, 'base64').toString('utf8') } : { sha }
}

/** only: leave a newer file that took its place. */
export async function dropKeys(api: RepoApi, only?: string): Promise<void> {
  const sha = await tip(api)
  if (!sha || (only && sha !== only)) return
  const r = await api('DELETE', `/git/refs/${REF}`)
  // 422: another computer was first
  if (!r.ok && r.status !== 422) throw new Error(`GitHub answered ${r.status}`)
}
