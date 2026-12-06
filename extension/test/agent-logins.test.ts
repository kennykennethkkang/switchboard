/** Agent access for saved web logins: judging a check page, status after a check, the chat note and the browser lookup. */
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterCheck, agentCommand, agentNote, checkDue, checkEvery, checkPage, dropProfile, evalResult, judge, openAgentWindow, probe, profileDir, sessionOf, testChrome, watchWindows, windowOpen } from '../src/hub/agent-logins'
import type { WebApp, WebLogin } from '../src/hub/types'

const page = (url: string, more: Partial<{ title: string; password: boolean; text: string }> = {}) => ({ url, title: '', password: false, ...more })
const H = 3_600_000

describe('judge', () => {
  it('reads sign-in pages as signed out', () => {
    for (const u of ['https://signin.ebay.com/ws/eBayISAPI.dll?SignIn&ru=x', 'https://signin.aws.amazon.com/signin?redirect_uri=x', 'https://www.firecrawl.dev/signin',
      'https://github.com/login?return_to=%2Fsettings', 'https://accounts.google.com/v3/signin/identifier?continue=x', 'https://vercel.com/login?next=%2Fdashboard',
      'https://auth.example.com/authorize?client_id=x', 'https://example.com/users/sign_in', 'https://example.com/session/new', 'https://www.amazon.com/ap/signin?x=1'])
      assert.equal(judge(page(u)), 'signed-out', u)
  })
  it('reads a visible password field as signed out wherever it is', () => {
    assert.equal(judge(page('https://example.com/account', { password: true })), 'signed-out')
  })
  it('reads app pages as signed in, words like author or authors left alone', () => {
    for (const u of ['https://www.ebay.com/mye/myebay/summary', 'https://us-east-1.console.aws.amazon.com/console/home', 'https://www.firecrawl.dev/app',
      'https://github.com/settings/profile', 'https://myaccount.google.com/', 'https://example.com/authors/kenneth', 'https://example.com/oauthority'])
      assert.equal(judge(page(u)), 'signed-in', u)
  })
  it('reads robot walls as blocked', () => {
    assert.equal(judge(page('https://www.ebay.com/mye', { title: 'Pardon Our Interruption...' })), 'blocked')
    assert.equal(judge(page('https://x.com/a', { title: 'Just a moment...' })), 'blocked')
    assert.equal(judge(page('https://x.com/a', { text: 'Please verify you are a human' })), 'blocked')
  })
  it('reads GitHub settings with its 2FA security measure banner as signed in', () => {
    assert.equal(judge(page('https://github.com/settings/profile', { title: 'Your profile', text: 'Enable 2FA GitHub users are now required to enable two-factor authentication as an additional security measure.' }), 'https://github.com/settings/profile'), 'signed-in')
  })
  it('quits the sign-in browser once its last window closes, not before one opened', async () => {
    const counts = [0, 1, 1, 0, 0]
    let kills = 0
    const child = { pid: 1, exitCode: null, signalCode: null, kill: () => { kills++; return true } }
    watchWindows(child, (_pid, cb) => cb(counts.shift() ?? 0), 5)
    // 5 ms polls can stretch past 80 ms on a busy machine: wait for the kill, then 40 ms more to see polling stopped.
    for (const end = Date.now() + 5000; !kills && Date.now() < end;) await new Promise(r => setTimeout(r, 5))
    await new Promise(r => setTimeout(r, 40))
    assert.equal(kills, 1)
    assert.deepEqual(counts, [0])
  })
  it('reads a redirect away to a page offering Sign in as signed out, not one offering Sign out', () => {
    const about = page('https://www.google.com/account/about/?hl=en-US', { text: 'Account\nOverview\nSign in with Google\nCreate an account' })
    assert.equal(judge(about, 'https://myaccount.google.com/'), 'signed-out')
    assert.equal(judge(about), 'signed-in')
    assert.equal(judge(page('https://us-east-1.console.aws.amazon.com/console/home', { text: 'Console Home\nSign out' }), 'https://console.aws.amazon.com/console/home'), 'signed-in')
    assert.equal(judge(page('https://www.firecrawl.dev/app/usage', { text: 'Log in to see more' }), 'https://www.firecrawl.dev/app'), 'signed-in')
  })
  it('reads eBay\'s security challenge as blocked', () => {
    assert.equal(judge(page('https://www.ebay.com/splashui/challenge?ap=1&ru=x', { title: 'Security Measure | eBay', text: 'Please verify yourself to continue' })), 'blocked')
  })
  it('reads an unreadable address as signed out', () => {
    assert.equal(judge(page('not a url')), 'signed-out')
  })
})

describe('afterCheck', () => {
  it('stamps when a sign-in started and keeps it on later checks', () => {
    const a = afterCheck({}, 'signed-in', 1000)
    assert.deepEqual(a, { status: 'signed-in', checkedAt: 1000, signedInAt: 1000 })
    assert.deepEqual(afterCheck(a, 'signed-in', 5000), { status: 'signed-in', checkedAt: 5000, signedInAt: 1000 })
  })
  it('turns signed in to expired and learns how long it held', () => {
    assert.deepEqual(afterCheck({ status: 'signed-in', checkedAt: 9, signedInAt: 1000, check: 'https://x.com/a' }, 'signed-out', 1000 + 50 * H),
      { status: 'expired', checkedAt: 1000 + 50 * H, lastsMs: 50 * H, check: 'https://x.com/a' })
  })
  it('stays never until a first sign-in, and expired stays expired', () => {
    assert.equal(afterCheck({}, 'signed-out', 1).status, 'never')
    assert.equal(afterCheck({ status: 'never' }, 'signed-out', 1).status, 'never')
    assert.equal(afterCheck({ status: 'expired', lastsMs: 5 }, 'signed-out', 1).lastsMs, 5)
    assert.equal(afterCheck({ status: 'expired' }, 'signed-out', 1).status, 'expired')
  })
  it('notes a robot wall and drops the note on the next clean check', () => {
    const b = afterCheck({ status: 'signed-in', signedInAt: 1 }, 'blocked', 2)
    assert.equal(b.status, 'blocked')
    assert.match(b.note ?? '', /robot check/)
    assert.equal(afterCheck(b, 'signed-in', 3).note, undefined)
    assert.equal(afterCheck(b, 'signed-out', 3).status, 'expired')
  })
})

describe('check timing', () => {
  it('checks every 3 h, sooner for short sign-ins, never under 20 min', () => {
    assert.equal(checkEvery({}), 3 * H)
    assert.equal(checkEvery({ lastsMs: 6 * H }), H)
    assert.equal(checkEvery({ lastsMs: 30 * 60_000 }), 20 * 60_000)
    assert.equal(checkDue({}, 0), true)
    assert.equal(checkDue({ checkedAt: 0 }, 3 * H - 1), false)
    assert.equal(checkDue({ checkedAt: 0 }, 3 * H), true)
  })
})

describe('pages, paths and the chat note', () => {
  const l: WebLogin = { id: 'ab-c', label: 'Shop', url: 'https://signin.ebay.com/', email: 's@x.com', agent: { status: 'signed-in' } }
  it('picks the check page: own pick, then the site default, then the sign-in URL', () => {
    assert.equal(checkPage(l), 'https://www.ebay.com/mye/myebay/summary')
    assert.equal(checkPage({ ...l, agent: { check: 'https://www.ebay.com/sh/ovw' } }), 'https://www.ebay.com/sh/ovw')
    assert.equal(checkPage({ ...l, url: 'https://shop.example/login' }), 'https://shop.example/login')
    assert.equal(checkPage({ ...l, url: 'https://evilebay.com/' }), 'https://evilebay.com/')
  })
  it('keeps ids inside the profiles folder', () => {
    assert.equal(path.dirname(profileDir('ab/../c', '/r')), path.join('/r'))
    assert.match(path.basename(profileDir('ab/../c', '/r')), /^ab____c-[0-9a-f]{8}$/)
    assert.notEqual(profileDir('a.b', '/r'), profileDir('a_b', '/r'))
    assert.equal(profileDir('e1', '/r'), path.join('/r', 'e1'))
    assert.match(sessionOf('ab/../c'), /^sb-login-ab____c-[0-9a-f]{8}$/)
  })
  it('quotes the command for a shell', () => {
    assert.equal(agentCommand({ ...l, agent: { check: "https://x.com/it's" } }, "/r o'k"), `agent-browser --session sb-login-ab-c --profile '${path.join("/r o'k", 'ab-c').replace(/'/g, "'\\''")}' --idle-timeout 10m open 'https://x.com/it'\\''s'`)
  })
  it('names every login with agent access and its state, skipping CLI tenants', () => {
    const apps: WebApp[] = [{ id: 'ebay', name: 'eBay', url: 'https://signin.ebay.com/', logins: [l, { ...l, id: 'b', label: 'Old', email: undefined, agent: { status: 'expired' } }, { id: 'c', label: 'Off', url: 'https://signin.ebay.com/' }] },
      { id: 'auth0', name: 'Auth0', url: 'https://manage.auth0.com/', logins: [{ id: 't', label: 't', url: 'https://manage.auth0.com/', domain: 't.auth0.com', agent: {} }] }]
    const n = agentNote(apps, '/r')!
    assert.match(n, /eBay Shop <s@x.com>: `agent-browser --session sb-login-ab-c/)
    assert.match(n, /eBay Old \(needs signing in again/)
    assert.doesNotMatch(n, /Off|Auth0/)
    assert.equal(agentNote([{ ...apps[0], logins: [] }]), undefined)
  })
})

describe('browser output', () => {
  it('reads the eval result after a version warning', () => {
    const out = '⚠ Chrome 158 is behind\n' + JSON.stringify(JSON.stringify({ url: 'https://a.com/', title: 'T', password: true, text: 'x' }))
    assert.deepEqual(evalResult(out), { url: 'https://a.com/', title: 'T', password: true, text: 'x' })
    assert.equal(evalResult('✗ failed'), undefined)
  })
  it('finds the newest Chrome for Testing agent-browser installed', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-cft-'))
    const exe = 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
    for (const v of ['chrome-9.0.1.2', 'chrome-158.0.8127.88', 'chrome-158.0.8127.107']) { fs.mkdirSync(path.join(root, v, path.dirname(exe)), { recursive: true }); fs.writeFileSync(path.join(root, v, exe), '') }
    assert.equal(testChrome(root, 'darwin'), path.join(root, 'chrome-158.0.8127.107', exe))
    assert.equal(testChrome(path.join(root, 'none'), 'darwin'), undefined)
    assert.equal(testChrome(root, 'linux'), undefined)
  })
})

describe('probe', () => {
  const l: WebLogin = { id: 'p1', label: 'P', url: 'https://github.com/login', agent: {} }
  it('skips a profile a chat has open, without touching it', async () => {
    const calls: string[][] = []
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-probe-'))
    const r = await probe(l, async (_b, args) => { calls.push(args); return { ok: true, out: 'Active sessions:\n  default\n  sb-login-p1' } }, root)
    assert.deepEqual(r, { skip: 'its browser is open in a chat or the sign-in window' })
    assert.deepEqual(calls, [['session', 'list']])
  })
  it('opens the check page, judges it and always closes', async () => {
    const calls: string[][] = []
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-probe-'))
    const r = await probe(l, async (_b, args) => {
      calls.push(args)
      if (args.includes('eval')) return { ok: true, out: JSON.stringify(JSON.stringify({ url: 'https://github.com/login?return_to=x', title: 'Sign in', password: true })) }
      return { ok: true, out: 'Active sessions:\n  sb-login-p10' }
    }, root)
    assert.deepEqual(r, { got: 'signed-out' })
    assert.deepEqual(calls[1], ['--session', 'sb-login-p1', '--profile', path.join(root, 'p1'), '--idle-timeout', '2m', 'open', 'https://github.com/settings/profile'])
    assert.deepEqual(calls.at(-1), ['--session', 'sb-login-p1', 'close'])
  })
  it('reads a profile lock as its window being open, and closes after a failed open', async () => {
    const calls: string[][] = []
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-probe-'))
    const r = await probe(l, async (_b, args) => { calls.push(args); return args.includes('open') ? { ok: false, out: '✗ Chrome exited early (exit code: 21)\nFailed to create SingletonLock' } : { ok: true, out: '' } }, root)
    assert.deepEqual(r, { skip: 'its window is open' })
    assert.deepEqual(calls.at(-1), ['--session', 'sb-login-p1', 'close'])
  })
})

// The window child is unref'd; a timer keeps the loop alive while a test waits on it.
let keepAlive: ReturnType<typeof setInterval>
const holdLoop = () => { before(() => { keepAlive = setInterval(() => {}, 1000) }); after(() => clearInterval(keepAlive)) }

// Fake windows are sh scripts.
describe('openAgentWindow', { skip: process.platform === 'win32' }, () => {
  holdLoop()
  const fake = (body: string) => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-win-')), 'chrome'); fs.writeFileSync(f, `#!/bin/sh\n${body}\n`, { mode: 0o755 }); return f }
  const ok = async () => ({ ok: true, out: '' })
  it('runs the check once the window closes, and refuses a second window meanwhile', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-win-'))
    const l: WebLogin = { id: 'w1', label: 'w', url: 'https://x.com/', agent: {} }
    let closed!: () => void
    const done = new Promise<void>(r => { closed = r })
    assert.equal(await openAgentWindow(l, closed, ok, root, fake('sleep 2')), undefined)
    assert.equal(windowOpen('w1'), true)
    assert.equal(await openAgentWindow(l, () => {}, ok, root, fake('exit 0')), 'its sign-in window is already open')
    await done
    assert.equal(windowOpen('w1'), false)
  })
  it('reports a window that fails at once and runs no check', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-win-'))
    let checked = false
    const why = await openAgentWindow({ id: 'w2', label: 'w', url: 'https://x.com/', agent: {} }, () => { checked = true }, ok, root, fake('exit 3'))
    assert.equal(why, 'the sign-in window closed with code 3')
    assert.equal(checked, false)
    assert.equal(windowOpen('w2'), false)
  })
})

describe('turning off while the window opens', () => {
  holdLoop()
  it('stops the window from spawning and leaves no folder', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-race-'))
    let release!: () => void
    const gate = new Promise<void>(r => { release = r })
    const slow = async (_b: string, args: string[]) => { if (args.includes('close') && !args.includes('x9')) await gate; return { ok: true, out: '' } }
    const opening = openAgentWindow({ id: 'r1', label: 'r', url: 'https://x.com/', agent: {} }, () => assert.fail('no check'), slow, root, '/nonexistent/chrome')
    await dropProfile('r1', async () => ({ ok: true, out: '' }), root)
    release()
    assert.equal(await opening, 'agent access was turned off')
    assert.equal(fs.existsSync(path.join(root, 'r1')), false)
    assert.equal(windowOpen('r1'), false)
  })
})

describe('dropProfile', () => {
  holdLoop()
  it('makes the profile folder private', { skip: process.platform === 'win32' }, async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-mode-'))
    await probe({ id: 'm1', label: 'm', url: 'https://x.com/', agent: {} }, async () => ({ ok: false, out: '✗ no' }), root)
    assert.equal(fs.statSync(path.join(root, 'm1')).mode & 0o777, 0o700)
  })
  it('deletes the profile folder under root only', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-drop-'))
    fs.mkdirSync(path.join(root, 'x1', 'Default'), { recursive: true })
    await dropProfile('x1', async () => ({ ok: true, out: '' }), root)
    assert.equal(fs.existsSync(path.join(root, 'x1')), false)
    assert.equal(fs.existsSync(root), true)
  })
})
