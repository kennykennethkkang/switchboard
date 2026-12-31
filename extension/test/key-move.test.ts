/** API keys to another computer: the lock, what the other side accepts, and the three commands against a fake GitHub. */
import './temp-home'
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { hub } from '../src/hub/hub-service'
import { WRONG, gather, headOf, lock, newCode, pushKeys, put, readCode, unlock, waitingKeys } from '../src/hub/key-move'
import { KEYS_META, keyStatus, keyStore, type KeyStore } from '../src/hub/keys'
import type { ApiKeyName } from '../src/hub/types'

const HOUR = 3_600_000
const GEMINI = 'FAKEgeminiFAKEgemini0001', ZEP = 'FAKEzep.' + 'z'.repeat(200), MINE = 'FAKEmineFAKEmineFAKE0002'
const KEYS = { GEMINI_API_KEY: GEMINI, ZEP_API_KEY: ZEP }
const head = (at = Date.now()) => ({ from: 'MacBook', at, keys: 2 })
const files = (init: Partial<Record<ApiKeyName, string>> = {}): KeyStore => {
  const s = keyStore({ platform: 'linux', dir: fs.mkdtempSync(path.join(os.homedir(), 'store-')) })
  for (const n of ['GEMINI_API_KEY', 'ZEP_API_KEY', 'OPENROUTER_API_KEY'] as const) { const v = init[n]; if (v) s.set(n, v) }
  return s
}

describe('the code', () => {
  it('is five groups of five from the 32 letters, new each time', () => {
    const a = newCode()
    assert.match(a, /^([0-9A-HJKMNP-TV-Z]{5}-){4}[0-9A-HJKMNP-TV-Z]{5}$/)
    assert.notEqual(a, newCode())
    assert.equal(readCode(a), a.replaceAll('-', ''))
  })
  it('forgives case, spaces, dashes and look-alikes', () => {
    assert.equal(readCode(' abcde-fghjk mnpqr stvwx yzoil '), 'ABCDEFGHJKMNPQRSTVWXYZ011')
    for (const bad of ['', 'A'.repeat(24), 'A'.repeat(26), 'U'.repeat(25), 'A'.repeat(24) + '!']) assert.equal(readCode(bad), undefined, bad)
  })
})

describe('the lock', async () => {
  const code = 'ABCDEFGHJKMNPQRSTVWXYZ011'
  const file = await lock(KEYS, code, head())
  const changed = (f: (x: Record<string, any>) => void) => { const x = JSON.parse(file); f(x); return JSON.stringify(x) }
  const flip = (s: string) => { const b = Buffer.from(s, 'base64'); b[0] ^= 1; return b.toString('base64') }

  it('opens with its code and holds nothing readable', async () => {
    assert.deepEqual(await unlock(file, code), { keys: KEYS })
    for (const s of [GEMINI, ZEP, code, 'GEMINI']) assert.ok(!file.includes(s))
    assert.deepEqual(headOf(file), { from: 'MacBook', at: JSON.parse(file).head.at, keys: 2 })
  })
  it('answers a wrong code and any changed part the same', async () => {
    assert.deepEqual(await unlock(file, 'B' + code.slice(1)), { problem: WRONG })
    const parts: Record<string, (x: Record<string, any>) => void> = {
      from: x => { x.head.from = 'Other' }, at: x => { x.head.at -= 1 }, count: x => { x.head.keys = 3 },
      salt: x => { x.salt = flip(x.salt) }, nonce: x => { x.nonce = flip(x.nonce) }, tag: x => { x.tag = flip(x.tag) }, body: x => { x.body = flip(x.body) },
      'short tag': x => { x.tag = Buffer.from(x.tag, 'base64').subarray(0, 4).toString('base64') }, 'no salt': x => { delete x.salt }, 'number body': x => { x.body = 7 },
    }
    for (const [name, f] of Object.entries(parts)) assert.deepEqual(await unlock(changed(f), code), { problem: WRONG }, name)
    for (const bad of ['', '[]', 'null', '{"head":null}']) assert.deepEqual(await unlock(bad, code), { problem: WRONG }, bad)
  })
  it('refuses a big file, another version and an old one, and takes no scrypt numbers from the file', async () => {
    assert.match(JSON.stringify(await unlock(file + ' '.repeat(64 * 1024), code)), /too big/)
    assert.match(JSON.stringify(await unlock(changed(x => { x.head.v = 2 }), code)), /another version/)
    assert.match(JSON.stringify(await unlock(file, code, Date.now() + 25 * HOUR)), /older than 24 hours/)
    assert.match(JSON.stringify(await unlock(file, code, Date.now() - 25 * HOUR)), /older than 24 hours/)
    assert.deepEqual(await unlock(changed(x => { x.N = 2; x.head.N = 2 }), code), { keys: KEYS })
  })
  it('shows no head that is not one', () => {
    const at = Date.now()
    for (const h of [null, {}, { v: 2, from: 'a', at, keys: 1 }, { v: 1, from: '', at, keys: 1 }, { v: 1, from: 'a'.repeat(81), at, keys: 1 }, { v: 1, from: 'a\nb', at, keys: 1 },
      { v: 1, from: 7, at, keys: 1 }, { v: 1, from: 'a', at: '1', keys: 1 }, { v: 1, from: 'a', at: -1, keys: 1 }, { v: 1, from: 'a', at, keys: 1.5 }, { v: 1, from: 'a', at, keys: 0 }, { v: 1, from: 'a', at, keys: 1e6 }])
      assert.equal(headOf(JSON.stringify({ head: h })), undefined, JSON.stringify(h))
    assert.deepEqual(headOf(JSON.stringify({ head: { v: 1, from: 'a', at, keys: 1, note: 'x' } })), { from: 'a', at, keys: 1 })
    assert.equal(headOf('nope'), undefined)
  })
})

describe('gather and put', () => {
  const meta = () => path.join(fs.mkdtempSync(path.join(os.homedir(), 'meta-')), 'keys.json')
  it('gathers saved keys only', () => {
    assert.deepEqual(gather(files({ GEMINI_API_KEY: GEMINI, OPENROUTER_API_KEY: 'broken paste' })), { GEMINI_API_KEY: GEMINI })
  })
  it('saves what is new, keeps what differs and answers names', () => {
    const store = files({ GEMINI_API_KEY: MINE, OPENROUTER_API_KEY: MINE }), m = meta()
    const r = put({ ...KEYS, OPENROUTER_API_KEY: MINE }, store, m)
    assert.deepEqual(r, { saved: ['ZEP_API_KEY', 'OPENROUTER_API_KEY'], kept: ['GEMINI_API_KEY'], failed: [], unknown: 0 })
    assert.deepEqual([store.get('GEMINI_API_KEY'), store.get('ZEP_API_KEY')], [MINE, ZEP])
    assert.deepEqual(keyStatus(m).filter(k => k.saved).map(k => k.name), ['ZEP_API_KEY'])
  })
  it('takes nothing from a hostile payload', () => {
    const dir = fs.mkdtempSync(path.join(os.homedir(), 'store-')), store = keyStore({ platform: 'linux', dir })
    for (const bad of [{ PATH: GEMINI, '../x': GEMINI, __proto__: { GEMINI_API_KEY: GEMINI } }, { GEMINI_API_KEY: GEMINI + '\n' }, { GEMINI_API_KEY: 'a"; b' }, { GEMINI_API_KEY: [GEMINI] }, { GEMINI_API_KEY: 'x'.repeat(65 * 1024) }, null, 7, [GEMINI], 'x'])
      { const { unknown, ...r } = put(bad, store, meta()); assert.deepEqual(r, { saved: [], kept: [], failed: [] }, JSON.stringify(bad)?.slice(0, 60)) }
    assert.deepEqual(fs.readdirSync(dir), [])
  })
  it('names a key the Keychain refused', () => {
    const store: KeyStore = { get: () => undefined, set: () => { throw new Error('no') }, remove() {} }
    assert.deepEqual(put({ GEMINI_API_KEY: GEMINI }, store, meta()), { saved: [], kept: [], failed: ['GEMINI_API_KEY'], unknown: 0 })
  })
  it('never replaces a key it could not read', () => {
    for (const long of [false, true]) {
      const name = long ? 'ZEP_API_KEY' : 'GEMINI_API_KEY', items = new Map([[name as string, MINE]])
      let locked = true
      // Like security: locked on the first look, and an add without -U refuses a second item.
      const run = (_: string, args: string[], input = '') => {
        if (args[0] === 'find-generic-password') { const was = locked; locked = false; return was ? { code: 36, out: '' } : { code: 0, out: items.get(name)! } }
        const line = args[0] === '-i' ? input : args.join(' ')
        if (items.has(name) && !line.includes(' -U ')) return { code: 45, out: '' }
        items.set(name, 'replaced')
        return { code: 0, out: '' }
      }
      const store = keyStore({ platform: 'darwin', run })
      assert.deepEqual(put({ [name]: KEYS[name as keyof typeof KEYS] }, store, meta()).failed, [name])
      assert.equal(items.get(name), MINE)
      assert.deepEqual(put({ [name]: KEYS[name as keyof typeof KEYS] }, store, meta()).kept, [name])
    }
    const dir = fs.mkdtempSync(path.join(os.homedir(), 'store-')), store = keyStore({ platform: 'linux', dir })
    store.set('GEMINI_API_KEY', MINE)
    assert.deepEqual(put({ GEMINI_API_KEY: GEMINI }, { ...store, get: () => undefined }, meta()).failed, ['GEMINI_API_KEY'])
    assert.equal(store.get('GEMINI_API_KEY'), MINE)
  })
  it('shows no last four of a key that was not saved', () => {
    // security -i can answer 0 for a line it refused.
    const m = meta(), store: KeyStore = { get: () => undefined, set() {}, remove() {} }
    assert.deepEqual(put({ GEMINI_API_KEY: GEMINI }, store, m).failed, ['GEMINI_API_KEY'])
    assert.ok(!keyStatus(m).some(k => k.saved))
  })
  it('leaves no cut key behind when the disk fills up', () => {
    const dir = fs.mkdtempSync(path.join(os.homedir(), 'store-')), store = keyStore({ platform: 'linux', dir }), real = fs.writeFileSync
    const fsx = require('fs')
    fsx.writeFileSync = (f: string | number, v: string, o?: object) => { if (typeof f !== 'number' && !f.startsWith(dir)) return real(f, v, o); real(f, v.slice(0, 5), o); throw Object.assign(new Error('no space'), { code: 'ENOSPC' }) }
    try { assert.deepEqual(put({ GEMINI_API_KEY: GEMINI }, store, meta()).failed, ['GEMINI_API_KEY']) } finally { fsx.writeFileSync = real }
    assert.deepEqual(fs.readdirSync(dir), [])
  })
  it('keeps its own key when no file can be opened', () => {
    const dir = fs.mkdtempSync(path.join(os.homedir(), 'store-')), store = keyStore({ platform: 'linux', dir })
    store.set('GEMINI_API_KEY', MINE)
    const fsx = require('fs'), full = () => { throw Object.assign(new Error('too many open files'), { code: 'EMFILE' }) }
    const real = { readFileSync: fsx.readFileSync, writeFileSync: fsx.writeFileSync, openSync: fsx.openSync }, m = meta()
    const mine = (name: keyof typeof real) => (f: unknown, ...a: unknown[]) => (String(f).startsWith(dir) ? full() : real[name](f, ...a))
    for (const n of ['readFileSync', 'writeFileSync', 'openSync'] as const) fsx[n] = mine(n)
    try { assert.deepEqual(put({ GEMINI_API_KEY: GEMINI }, store, m).failed, ['GEMINI_API_KEY']) } finally { Object.assign(fsx, real) }
    assert.equal(store.get('GEMINI_API_KEY'), MINE)
  })
})

// A GitHub with one private repo, and an editor whose dialogs are answered from here.
const TOKEN = 'gho_' + 'x'.repeat(20), REF = 'refs/switchboard/keys', REPO = '/repos/kenneth/switchboard-sync'
const gh = { private: true, owner: 'Kenneth', ownerId: 7, hang: false, fail: 0, asked: [] as string[], objects: new Map<string, any>(), refs: new Map<string, string>() }
const say = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status })
globalThis.fetch = async (input, init) => {
  const url = String(input), method = init?.method ?? 'GET', body = typeof init?.body === 'string' ? init.body : ''
  if (url === 'https://api.github.com/user') return say(200, { login: 'kenneth-new', id: 7 })
  assert.ok(url.startsWith('https://api.github.com' + REPO), url)
  gh.asked.push(`${method} ${url} ${body}`)
  const at = url.slice(('https://api.github.com' + REPO).length), sent = body ? JSON.parse(body) : undefined
  if (!at) return say(200, { private: gh.private, owner: { login: gh.owner, id: gh.ownerId } })
  if (gh.hang) return new Promise((_, no) => { init?.signal?.addEventListener('abort', () => no(new Error('timed out'))) })
  if (gh.fail) return say(gh.fail, { message: 'broken' })
  const made = /^\/git\/(blobs|trees|commits)$/.exec(at), got = /^\/git\/(blobs|trees|commits)\/([0-9a-f]{40})$/.exec(at), ref = /^\/git\/refs?\/(.+)$/.exec(at)
  if (made && method === 'POST') { const sha = String(gh.objects.size + 1).padStart(40, '0'); gh.objects.set(sha, sent); return say(201, { sha }) }
  if (got && method === 'GET') {
    const o = gh.objects.get(got[2])
    if (got[1] === 'blobs') return say(200, { encoding: 'base64', content: Buffer.from(o.content).toString('base64').replace(/.{60}/g, '$&\n') })
    if (got[1] === 'trees') return say(200, { tree: o.tree.map((t: any) => ({ ...t, size: Buffer.byteLength(gh.objects.get(t.sha).content) })) })
    return say(200, { tree: { sha: o.tree }, parents: [] })
  }
  if (at === '/git/refs' && method === 'POST') { if (gh.refs.has(sent.ref)) return say(422); gh.refs.set(sent.ref, sent.sha); return say(201, {}) }
  if (ref) {
    const name = 'refs/' + ref[1], sha = gh.refs.get(name)
    if (!sha) return say(method === 'GET' ? 404 : 422, { message: 'Reference does not exist' })
    if (method === 'GET') return say(200, { ref: name, object: { type: 'commit', sha } })
    if (method === 'PATCH') { assert.equal(sent.force, true); gh.refs.set(name, sent.sha); return say(200, {}) }
    if (method === 'DELETE') { gh.refs.delete(name); return say(204) }
  }
  return say(500)
}
const api = (method: string, url: string, body?: unknown) => fetch('https://api.github.com' + REPO + url, { method, body: body === undefined ? undefined : JSON.stringify(body) })

type Dialog = { text: string; detail?: string; buttons: string[] }
let modals: Dialog[] = [], notes: string[] = [], typed: Array<string | undefined> = [], copied: string[] = [], boxes = 0, store = files()
let press = (d: Dialog): string | undefined => d.buttons[0]
const show = async (text: string, o?: { modal?: boolean; detail?: string } | string, ...buttons: string[]) => {
  if (typeof o !== 'object' || !o.modal) { notes.push(text); return undefined }
  const d = { text, detail: o.detail, buttons }
  modals.push(d)
  return press(d)
}
const Module = require('module'), load = Module._load
Module._load = (name: string, ...args: unknown[]) => {
  if (name === 'vscode') return {
    window: { terminals: [], onDidCloseTerminal: () => ({ dispose() {} }), showWarningMessage: show, showInformationMessage: show, showInputBox: async (o: { ignoreFocusOut?: boolean; password?: boolean }) => { boxes++; assert.deepEqual([o.ignoreFocusOut, !!o.password], [true, false]); return typed.shift() } },
    env: { clipboard: { writeText: async (t: string) => { copied.push(t) } } }, workspace: {}, commands: { registerCommand: () => ({ dispose() {} }) },
    authentication: { getSession: async () => ({ accessToken: TOKEN, account: { label: 'kenneth' } }) },
  }
  const mod = load(name, ...args)
  if (name === './keys') return { ...mod, keyStore: () => store }
  if (name === './sync-core') return { ...mod, runSync: async () => ({ pushed: 0, pulled: 0, merged: 0, removed: 0, committed: false, held: [], failed: [], badNames: [] }) }
  if (name === './local-models') return { ...mod, deviceModels: async () => ({ names: [], pull: {} }) }
  return mod
}
const { syncPanel } = require('../src/hub/sync') as typeof import('../src/hub/sync')
Module._load = load

const STATE = path.join(os.homedir(), '.claude', 'switchboard', 'sync', 'state.json')
const out: string[] = []
for (const k of ['log', 'warn', 'error', 'info'] as const) console[k] = (...a: unknown[]) => { out.push(a.map(String).join(' ')) }
const states: string[] = []
hub.onChange(() => { states.push(JSON.stringify(hub.get())) })
const run = async (type: 'hub-keys-send' | 'hub-keys-take' | 'hub-keys-cancel' | 'hub-sync-now') => syncPanel().handle({ type })
const waiting = () => hub.get().sync?.keys
/** Another computer: its own store and no memory of having sent. */
const otherComputer = (s: KeyStore) => { store = s; fs.rmSync(KEYS_META, { force: true }); fs.writeFileSync(STATE, '{"on":true}') }

beforeEach(() => {
  Object.assign(gh, { private: true, owner: 'Kenneth', ownerId: 7, hang: false, fail: 0, asked: [], objects: new Map(), refs: new Map([['refs/heads/main', 'f'.repeat(40)]]) })
  modals = []; notes = []; typed = []; copied = []; boxes = 0
  press = d => d.buttons[0]
  fs.mkdirSync(path.dirname(STATE), { recursive: true })
  otherComputer(files(KEYS))
  out.length = states.length = 0
})

describe('the commands', () => {
  it('moves the keys with a code shown once, and leaves nothing behind', async () => {
    assert.equal(await run('hub-keys-send'), true)
    assert.equal(modals[0].text, 'Move 2 API keys?')
    assert.match(modals[0].detail ?? '', /GEMINI_API_KEY and ZEP_API_KEY.*They are locked with a code before they leave this computer, then wait up to 24 hours in your private switchboard-sync repo on GitHub/)
    assert.deepEqual(modals[0].buttons, ['Lock and send'])
    assert.match(modals[1].detail ?? '', /Type this on the other computer within 24 hours\. It is shown once\./)
    const code = modals[1].text
    assert.deepEqual([modals[1].buttons, copied], [['Copy'], [code]])
    assert.deepEqual([...gh.refs.keys()], ['refs/heads/main', REF])
    assert.equal(gh.refs.get('refs/heads/main'), 'f'.repeat(40))
    assert.deepEqual(gh.objects.get(gh.refs.get(REF)!).parents, [])
    assert.deepEqual([waiting()?.keys, waiting()?.mine], [2, true])

    const other = files({ GEMINI_API_KEY: MINE })
    otherComputer(other)
    await run('hub-sync-now')
    assert.deepEqual([waiting()?.keys, waiting()?.mine], [2, undefined])
    typed = [newCode(), 'too short', code.toLowerCase().replaceAll('-', ' ')]
    assert.equal(await run('hub-keys-take'), true)
    assert.equal(boxes, 3)
    assert.deepEqual([other.get('GEMINI_API_KEY'), other.get('ZEP_API_KEY')], [MINE, ZEP])
    assert.deepEqual(notes, ['Saved ZEP_API_KEY. Kept the GEMINI_API_KEY this computer already had.'])
    assert.equal(gh.refs.has(REF), false)
    assert.equal(waiting(), undefined)
    assert.deepEqual(hub.get().signIns.keys?.filter(k => k.saved).map(k => k.name), ['ZEP_API_KEY'])

    assert.ok(states.length > 2 && gh.asked.some(a => a.startsWith('POST') && a.includes('/git/blobs')))
    const seen = [...out, ...states, ...gh.asked, ...notes, fs.readFileSync(STATE, 'utf8'), modals[0].detail].join('\n')
    for (const secret of [code, code.replaceAll('-', ''), GEMINI, ZEP, MINE, TOKEN]) assert.ok(!seen.includes(secret), secret.slice(0, 8))
  })

  it('a new code replaces the old one', async () => {
    await run('hub-keys-send'); await run('hub-keys-send')
    const [old, fresh] = [modals[1].text, modals[3].text]
    otherComputer(files())
    typed = [old, fresh]
    assert.equal(await run('hub-keys-take'), true)
    assert.equal(boxes, 2)
    assert.equal(store.get('GEMINI_API_KEY'), GEMINI)
  })

  it('sends nothing when the dialog is closed, or no key is saved', async () => {
    press = () => undefined
    assert.equal(await run('hub-keys-send'), true)
    store = files()
    assert.match(String(await run('hub-keys-send')), /No API key is saved here/)
    assert.deepEqual([gh.objects.size, modals.length], [0, 1])
  })

  it('gives up after five wrong codes and keeps the keys waiting', async () => {
    await pushKeys(api, await lock(KEYS, readCode(newCode())!, head()))
    otherComputer(files())
    typed = Array.from({ length: 9 }, newCode)
    assert.equal(await run('hub-keys-take'), WRONG)
    assert.deepEqual([boxes, gh.refs.has(REF), store.get('GEMINI_API_KEY')], [5, true, undefined])
  })

  it('keeps the locked file when the Keychain refused a key', async () => {
    await run('hub-keys-send')
    typed = [modals[1].text]
    otherComputer({ get: () => undefined, set: () => { throw new Error('no') }, remove() {} })
    assert.match(String(await run('hub-keys-take')), /Could not save GEMINI_API_KEY and ZEP_API_KEY/)
    assert.equal(gh.refs.has(REF), true)
  })

  it('does not delete a newer file that came in while the code was typed', async () => {
    await run('hub-keys-send')
    const code = modals[1].text
    otherComputer(files())
    const file = await lock(KEYS, readCode(newCode())!, head())
    typed = [code]
    const real = typed.shift.bind(typed)
    typed.shift = () => { void pushKeys(api, file); return real() }
    assert.equal(await run('hub-keys-take'), true)
    assert.equal(gh.refs.has(REF), true)
  })

  it('refuses a public repo before anything is uploaded', async () => {
    gh.private = false
    for (const type of ['hub-keys-send', 'hub-keys-take', 'hub-keys-cancel'] as const) assert.match(String(await run(type)), /not private/, type)
    assert.ok(gh.asked.every(a => a.startsWith('GET ')))
  })

  it('refuses a repo that is someone else\'s now', async () => {
    Object.assign(gh, { owner: 'other-org', ownerId: 8 })
    assert.match(String(await run('hub-keys-send')), /belongs to other-org/)
    assert.ok(gh.asked.every(a => a.startsWith('GET ')))
  })

  it('goes on when the account has a new name', async () => {
    gh.owner = 'kenneth-new'
    assert.equal(await run('hub-sync-now'), true)
    assert.equal(await run('hub-keys-send'), true)
  })

  it('sends nothing when sync was turned off under the dialog', async () => {
    press = d => { fs.writeFileSync(STATE, '{"on":false}'); return d.buttons[0] }
    assert.match(String(await run('hub-keys-send')), /Sync was turned off/)
    assert.equal(gh.refs.has(REF), false)
  })

  it('leaves the file when it holds a key this version does not know', async () => {
    await pushKeys(api, await lock({ ...KEYS, GROQ_API_KEY: GEMINI } as typeof KEYS, 'ABCDEFGHJKMNPQRSTVWXYZ011', { ...head(), keys: 3 }))
    otherComputer(files())
    typed = ['ABCDEFGHJKMNPQRSTVWXYZ011']
    assert.match(String(await run('hub-keys-take')), /Saved GEMINI_API_KEY and ZEP_API_KEY\. 1 more needs a newer Switchboard/)
    assert.deepEqual([store.get('ZEP_API_KEY'), gh.refs.has(REF)], [ZEP, true])
  })

  it('takes them back when sync is turned off', async () => {
    await run('hub-keys-send')
    assert.equal(await syncPanel().handle({ type: 'hub-sync-off' }), true)
    assert.equal(gh.refs.has(REF), false)
    assert.equal(JSON.parse(fs.readFileSync(STATE, 'utf8')).on, false)
    fs.writeFileSync(STATE, '{"on":true}')
    await run('hub-keys-send')
    gh.fail = 500
    assert.match(String(await syncPanel().handle({ type: 'hub-sync-off' })), /Sync is off, but the locked keys/)
    assert.equal(JSON.parse(fs.readFileSync(STATE, 'utf8')).on, false)
    // GitHub that never answers does not keep sync on.
    fs.writeFileSync(STATE, JSON.stringify({ ...JSON.parse(fs.readFileSync(STATE, 'utf8')), on: true }))
    Object.assign(gh, { fail: 0, hang: true })
    void syncPanel().handle({ type: 'hub-sync-off' })
    await new Promise(r => setTimeout(r, 50))
    assert.equal(JSON.parse(fs.readFileSync(STATE, 'utf8')).on, false)
    fs.rmSync(path.join(path.dirname(STATE), 'keys.lock'), { force: true })
  })

  it('says a failure without the code, a value or the token', async () => {
    gh.fail = 500
    const why = String(await run('hub-keys-send'))
    assert.match(why, /GitHub answered 500/)
    assert.equal(modals.length, 1)
    for (const secret of [GEMINI, ZEP, TOKEN]) assert.ok(![why, ...notes, ...out, ...states].join('\n').includes(secret))
  })

  it('takes them back', async () => {
    await run('hub-keys-send')
    assert.equal(await run('hub-keys-cancel'), true)
    assert.deepEqual([gh.refs.has(REF), waiting()], [false, undefined])
    assert.equal(await run('hub-keys-cancel'), true)
    assert.match(String(await run('hub-keys-take')), /No keys are waiting/)
  })

  it('takes over from a window that closed under its dialog', async () => {
    const left = path.join(path.dirname(STATE), 'keys.lock')
    fs.writeFileSync(left, '1:gone')
    assert.match(String(await run('hub-keys-send')), /dialog/)
    const old = new Date(Date.now() - 4 * 60_000)
    fs.utimesSync(left, old, old)
    assert.equal(await run('hub-keys-send'), true)
    assert.equal(fs.existsSync(left), false)
  })

  it('Take back leaves a newer file from another computer', async () => {
    await run('hub-keys-send')
    await pushKeys(api, await lock(KEYS, readCode(newCode())!, head()))
    const newer = gh.refs.get(REF)
    assert.equal(await run('hub-keys-cancel'), true)
    assert.equal(gh.refs.get(REF), newer)
  })

  it('reads a state file that is no object as empty', async () => {
    fs.writeFileSync(STATE, 'null')
    assert.match(String(await run('hub-keys-send')), /Sign in with GitHub first/)
  })

  it('asks for one dialog at a time', async () => {
    let close = (_?: string) => {}
    const { handle } = syncPanel(), open = new Promise<string | undefined>(r => { close = r })
    press = () => open as never
    const first = handle({ type: 'hub-keys-send' })
    await new Promise(r => setTimeout(r, 20))
    assert.match(String(await handle({ type: 'hub-keys-take' })), /dialog/)
    // Another window has its own panel.
    assert.match(String(await run('hub-keys-send')), /dialog/)
    close()
    assert.equal(await first, true)
  })
})

describe('each sync', () => {
  it('shows keys that wait, and deletes them after 24 hours', async () => {
    await pushKeys(api, await lock(KEYS, readCode(newCode())!, head()))
    await run('hub-sync-now')
    assert.deepEqual([waiting()?.from, waiting()?.keys, waiting()?.mine], ['MacBook', 2, undefined])
    await pushKeys(api, await lock(KEYS, readCode(newCode())!, head(Date.now() - 25 * HOUR)))
    await run('hub-sync-now')
    assert.deepEqual([gh.refs.has(REF), waiting()], [false, undefined])
  })
  it('shows nothing from a file it cannot read, and does not download a big one', async () => {
    await pushKeys(api, '{"head":{"v":1,"from":"<b>","at":1}}')
    await run('hub-sync-now')
    assert.equal(waiting(), undefined)
    await pushKeys(api, JSON.stringify({ head: { v: 1, ...head() }, body: 'x'.repeat(65 * 1024) }))
    gh.asked = []
    assert.equal((await waitingKeys(api))?.file, undefined)
    assert.ok(!gh.asked.some(a => a.includes('/git/blobs')))
  })
  it('shows the time another window synced, though this one skips its turn', async () => {
    let auto = () => {}
    const later = globalThis.setTimeout, every = globalThis.setInterval
    Object.assign(globalThis, { setTimeout: (f: () => void) => { auto = f; return later(() => {}, 0) }, setInterval: () => later(() => {}, 0) })
    try { syncPanel().start({ subscriptions: [] } as never) } finally { Object.assign(globalThis, { setTimeout: later, setInterval: every }) }
    const last = Date.now() - 60_000
    fs.writeFileSync(STATE, JSON.stringify({ on: true, last }))
    auto()
    assert.equal(hub.get().sync?.last, last)
    const mid = Date.now() - 3 * HOUR, lock = path.join(os.homedir(), '.claude', 'switchboard', 'sync.lock')
    fs.writeFileSync(STATE, JSON.stringify({ on: true, last: mid }))
    fs.writeFileSync(lock, '1:other')
    try { auto(); assert.equal(hub.get().sync?.last, mid) } finally { fs.rmSync(lock, { force: true }) }
  })
  it('keeps what another window wrote while it looked', async () => {
    const mine = { ...head(), mine: true }, real = globalThis.fetch
    globalThis.fetch = async (u, i) => { if (String(u).endsWith('/git/ref/switchboard/keys')) fs.writeFileSync(STATE, JSON.stringify({ on: true, keys: mine })); return real(u, i) }
    try { await run('hub-sync-now') } finally { globalThis.fetch = real }
    assert.equal(JSON.parse(fs.readFileSync(STATE, 'utf8')).keys?.mine, true)
  })
  it('goes on when GitHub refuses the look', async () => {
    gh.fail = 500
    assert.equal(await run('hub-sync-now'), true)
  })
})
