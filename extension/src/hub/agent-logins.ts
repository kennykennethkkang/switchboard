/**
 * Agent access for saved web logins. Each login gets a browser profile folder of its own under
 * ~/.claude/switchboard/agent-profiles. Kenneth signs in once in a plain Chrome for Testing window on that folder
 * (no automation flags, so Google and bot walls see a normal browser); agents then open the same folder headless
 * with agent-browser and land signed in. A check every few hours tells signed in from a sign-in page. Only cookies
 * in the profile folder hold the sign-in; logins.json keeps the status, never a password or token.
 */
import { execFile, spawn, type ChildProcess } from 'child_process'
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { AgentAccess, AgentStatus, WebApp, WebLogin } from './types'
import { runCli } from './cli-logins'

export const PROFILES = path.join(os.homedir(), '.claude', 'switchboard', 'agent-profiles')
// A hash keeps ids that differ only in punctuation (a.b, a_b) in folders of their own.
const safe = (id: string) => /^[\w-]+$/.test(id) ? id : `${id.replace(/[^\w-]/g, '_')}-${createHash('sha256').update(id).digest('hex').slice(0, 8)}`
// Cookies sit under a known mock key, so only the folder mode keeps other users out.
const mkdir = (dir: string) => fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
export const profileDir = (id: string, root = PROFILES) => path.join(root, safe(id))
/** One agent-browser session per profile: Chrome locks a profile folder to one browser, so chats share it. */
export const sessionOf = (id: string) => `sb-login-${safe(id)}`
const sh = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

// Pages only a signed-in user sees; logged out, each sends the browser to a sign-in page.
export const CHECK_PAGES: [RegExp, string][] = [
  [/(^|\.)ebay\.[a-z.]+$/, 'https://www.ebay.com/mye/myebay/summary'],
  [/(^|\.)aws\.amazon\.com$/, 'https://console.aws.amazon.com/console/home'],
  [/(^|\.)firecrawl\.dev$/, 'https://www.firecrawl.dev/app'],
  [/(^|\.)github\.com$/, 'https://github.com/settings/profile'],
  [/(^|\.)google\.com$/, 'https://myaccount.google.com/'],
  [/(^|\.)vercel\.com$/, 'https://vercel.com/dashboard'],
  [/(^|\.)auth0\.com$/, 'https://manage.auth0.com/dashboard/'],
]
const hostOf = (u: string) => { try { return new URL(u).hostname } catch { return '' } }
/** The page a check opens: the login's own pick, else a known page for its site, else its sign-in URL. */
export const checkPage = (l: WebLogin) => l.agent?.check ?? CHECK_PAGES.find(([re]) => re.test(hostOf(l.url)))?.[1] ?? l.url

/** The command a chat runs to open a login's page signed in; the session idles out so a check or sign-in can take the profile back. */
export const agentCommand = (l: WebLogin, root = PROFILES) => `agent-browser --session ${sessionOf(l.id)} --profile ${sh(profileDir(l.id, root))} --idle-timeout 10m open ${sh(checkPage(l))}`

/** One line for a new chat's system note: every login with agent access and how to open it. */
export function agentNote(apps: WebApp[], root = PROFILES): string | undefined {
  const rows = apps.flatMap(a => a.logins.filter(l => l.agent && !l.domain).map(l => {
    const s = l.agent!.status
    const state = s === 'signed-in' ? '' : s === 'expired' ? ' (needs signing in again: tell Kenneth to press Sign in again on the Sign-ins page)' : s === 'blocked' ? ' (last check hit a robot check)' : ' (not signed in yet)'
    return `${a.name} ${l.label}${l.email ? ` <${l.email}>` : ''}${state}: \`${agentCommand(l, root)}\``
  }))
  if (!rows.length) return undefined
  return `Signed-in browsers for agents (keep the --session name so chats share one browser per account, open more pages with tab new, never run close or delete the profile): ${rows.join('; ')}.`
}

const SIGN_IN_HOST = /^(signin|sign-in|login|accounts?|auth|sso|id|identity|passport)\./i
const SIGN_IN_PATH = /(^|[/._=-])(sign[-_]?in|log[-_]?in|logon|signon|auth|sso|servicelogin|session\/new|oauth2?|authorize)([/._?&=-]|$)/i
// No "security measure": GitHub's signed-in 2FA banner says it.
const WALL = /access denied|are you a robot|captcha|just a moment|verify you are (a )?human|verify yourself|unusual traffic|pardon our interruption|security check/i
const OFFERS_SIGN_IN = /\b(sign|log) ?in\b/i, OFFERS_SIGN_OUT = /\b(sign|log) ?out\b/i

export type Page = { url: string; title: string; password: boolean; text?: string }
/**
 * What a loaded check page says. A robot wall is blocked. A sign-in address, a visible password field, or a redirect away
 * from the asked page to one that offers Sign in and no Sign out (Google sends signed-out users to a product page) is signed out.
 */
export function judge(p: Page, asked?: string): 'signed-in' | 'signed-out' | 'blocked' {
  const text = (p.text ?? '').slice(0, 600)
  if (WALL.test(p.title) || WALL.test(text) || /\/splashui\/(challenge|captcha)/.test(p.url)) return 'blocked'
  let u: URL
  try { u = new URL(p.url) } catch { return 'signed-out' }
  if (SIGN_IN_HOST.test(u.hostname) || SIGN_IN_PATH.test(u.pathname + u.search) || p.password) return 'signed-out'
  let away = false
  try { const a = new URL(asked ?? p.url); away = a.hostname !== u.hostname || !u.pathname.startsWith(a.pathname.replace(/\/$/, '')) } catch { /* no asked page */ }
  if (away && OFFERS_SIGN_IN.test(text) && !OFFERS_SIGN_OUT.test(text)) return 'signed-out'
  return 'signed-in'
}

const HOUR = 3_600_000
/** How often a login is checked: every 3 h, sooner when the last sign-in held only a short time. */
export const checkEvery = (a: AgentAccess) => Math.min(3 * HOUR, Math.max(20 * 60_000, (a.lastsMs ?? Infinity) / 6))
export const checkDue = (a: AgentAccess, now: number) => a.checkedAt === undefined || now - a.checkedAt >= checkEvery(a)

/** The agent block after a check: signed-in stamps when it started, signed-out after signed-in is expired and learns how long it held. */
export function afterCheck(a: AgentAccess, got: ReturnType<typeof judge>, now: number): AgentAccess {
  const { note: _n, ...rest } = a
  if (got === 'blocked') return { ...rest, status: 'blocked', checkedAt: now, note: 'The site showed a robot check. Press Sign in again and pass it once in the window.' }
  if (got === 'signed-in') return { ...rest, status: 'signed-in', checkedAt: now, signedInAt: a.status === 'signed-in' && a.signedInAt ? a.signedInAt : now }
  const was = a.status === 'signed-in' || (a.status === 'blocked' && a.signedInAt !== undefined)
  const { signedInAt, ...out } = rest
  return { ...out, status: was || a.status === 'expired' ? 'expired' : 'never', checkedAt: now, ...(was && signedInAt ? { lastsMs: now - signedInAt } : {}) }
}

export const AB_BINS = ['/opt/homebrew/bin/agent-browser', '/usr/local/bin/agent-browser', path.join(os.homedir(), '.npm-global', 'bin', 'agent-browser'), 'agent-browser']
export const abBinary = () => AB_BINS.find(b => !b.includes('/') || fs.existsSync(b)) ?? 'agent-browser'

/** The newest Chrome for Testing agent-browser installed; the window uses the same build, so cookies read back. */
export function testChrome(root = path.join(os.homedir(), '.agent-browser', 'browsers'), platform = process.platform): string | undefined {
  let dirs: string[]
  try { dirs = fs.readdirSync(root).filter(d => /^chrome-\d/.test(d)) } catch { return undefined }
  const ver = (d: string) => d.slice(7).split('.').map(Number)
  dirs.sort((a, b) => { const x = ver(a), y = ver(b); for (let i = 0; i < 4; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0); return 0 })
  const inside = platform === 'darwin' ? ['Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing']
    : platform === 'win32' ? ['chrome.exe', 'chrome-win64/chrome.exe'] : ['chrome', 'chrome-linux64/chrome']
  for (const d of dirs) for (const i of inside) { const p = path.join(root, d, i); if (fs.existsSync(p)) return p }
  return undefined
}

export type Run = (bin: string, args: string[], timeout?: number) => Promise<{ ok: boolean; out: string }>
const PAGE_JS = `JSON.stringify({ url: location.href, title: document.title, text: (document.body && document.body.innerText || '').slice(0, 600),
  password: [...document.querySelectorAll('input[type=password]')].some(e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden') })`

/** The last JSON value agent-browser printed (it prints a version warning first); eval's result comes JSON-quoted. */
export function evalResult(out: string): Page | undefined {
  for (const line of out.split(/\r?\n/).reverse()) {
    try { let v: unknown = JSON.parse(line.trim()); if (typeof v === 'string') v = JSON.parse(v); const p = v as Page; if (p && typeof p.url === 'string') return { url: p.url, title: String(p.title ?? ''), password: !!p.password, text: String(p.text ?? '') } } catch { /* not this line */ }
  }
  return undefined
}

/** Opens the check page headless on the login's profile. undefined: the profile is in use (a chat or the sign-in window) or the browser failed. */
export async function probe(l: WebLogin, run: Run = runCli, root = PROFILES): Promise<{ got: ReturnType<typeof judge> } | { skip: string }> {
  const bin = abBinary(), s = sessionOf(l.id)
  const list = await run(bin, ['session', 'list'], 20_000)
  if (new RegExp(`(^|\\s)${s}(\\s|$)`, 'm').test(list.out)) return { skip: 'its browser is open in a chat or the sign-in window' }
  mkdir(profileDir(l.id, root))
  try {
    const opened = await run(bin, ['--session', s, '--profile', profileDir(l.id, root), '--idle-timeout', '2m', 'open', checkPage(l)], 120_000)
    if (!opened.ok) return { skip: /SingletonLock|exit code: 21/.test(opened.out) ? 'its window is open' : `the browser did not open (${opened.out.split('\n').filter(x => /✗|error/i.test(x))[0]?.slice(0, 120) ?? 'no reason given'})` }
    // Client-side redirects to a sign-in page come after load.
    await run(bin, ['--session', s, 'wait', '2500'], 20_000)
    const page = evalResult((await run(bin, ['--session', s, 'eval', PAGE_JS], 30_000)).out)
    return page ? { got: judge(page, checkPage(l)) } : { skip: 'the page could not be read' }
  } finally {
    await run(bin, ['--session', s, 'close'], 20_000)
  }
}

// Sign-in windows open, by login id; one per login.
const windows = new Map<string, ChildProcess | undefined>()
export const windowOpen = (id: string) => windows.has(id)

/** Opens the login's sign-in window on its profile; done runs when Kenneth closes it. A string is why it could not open. */
export async function openAgentWindow(l: WebLogin, done: () => void, run: Run = runCli, root = PROFILES, chrome = testChrome()): Promise<string | undefined> {
  if (windows.has(l.id)) return 'its sign-in window is already open'
  // Claimed before the first await, so a second press or a delete meanwhile sees it.
  windows.set(l.id, undefined)
  const dir = profileDir(l.id, root)
  try { mkdir(dir) } catch (err) { windows.delete(l.id); return `its profile folder could not be made: ${(err as Error).message}` }
  // A chat's session holds the profile lock; the sign-in takes it back.
  await run(abBinary(), ['--session', sessionOf(l.id), 'close'], 20_000).catch(() => undefined)
  if (!windows.has(l.id)) return 'agent access was turned off'
  const [bin, args] = chrome
    ? [chrome, [`--user-data-dir=${dir}`, '--use-mock-keychain', '--password-store=basic', '--no-first-run', '--no-default-browser-check', l.url]]
    // shortcut: without Chrome for Testing the window is agent-browser's own, which some sites (Google) refuse; agent-browser install fixes it.
    : [abBinary(), ['--session', sessionOf(l.id), '--profile', dir, '--headed', '--idle-timeout', '30m', 'open', l.url]]
  return new Promise(resolve => {
    const child = spawn(bin, args, { stdio: 'ignore', detached: true, windowsHide: false })
    windows.set(l.id, chrome ? child : undefined)
    let ended = false, answered = false
    const answer = (why?: string) => { if (!answered) { answered = true; resolve(why) } }
    // A failure before the window is up is reported; after that, a close of any kind runs the check.
    const end = (why?: string) => { if (ended) return; ended = true; windows.delete(l.id); if (why && !answered) answer(why); else { answer(); done() } }
    child.on('error', err => end(`the sign-in window could not start: ${err.message}`))
    // Chrome for Testing exits on quit (on macOS watchWindows quits it once its last window closes). agent-browser exits once the page is open (its window idles out later), so that check finds the profile busy and Check now reads it.
    child.on('exit', code => end(code ? `the sign-in window closed with code ${code}` : undefined))
    child.unref()
    if (chrome && process.platform === 'darwin') watchWindows(child)
    if (chrome) setTimeout(() => answer(), 1500)
  })
}

type Count = (pid: number, cb: (n?: number) => void) => void
// CoreGraphics, not System Events: System Events lists 0 windows for Chrome for Testing. Height 1 windows are Chrome helpers.
const osaCount: Count = (pid, cb) => execFile('osascript', ['-l', 'JavaScript', '-e', `ObjC.import('CoreGraphics'); ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(0, 0))).filter(w => w.kCGWindowOwnerPID === ${pid} && w.kCGWindowLayer === 0 && w.kCGWindowBounds.Height > 1).length`], (err, out) => { const n = Number(String(out).trim()); cb(err || Number.isNaN(n) ? undefined : n) })
/** macOS keeps Chrome running after its last window closes: once a window was up and none is left, quit it so the check runs. No count leaves Cmd+Q to end it. */
export function watchWindows(child: Pick<ChildProcess, 'pid' | 'exitCode' | 'signalCode' | 'kill'>, count: Count = osaCount, ms = 3000) {
  let seen = false
  const t = setInterval(() => {
    if (child.exitCode !== null || child.signalCode || !child.pid) return clearInterval(t)
    count(child.pid, n => {
      if (n === undefined) return clearInterval(t)
      if (n > 0) seen = true
      else if (seen) { clearInterval(t); child.kill() }
    })
  }, ms)
  t.unref?.()
}

/** Deletes a login's profile folder, closing its sign-in window and agent session first, so neither writes it back. Only folders under root. */
export async function dropProfile(id: string, run: Run = runCli, root = PROFILES): Promise<void> {
  const child = windows.get(id)
  // Dropping the claim stops a window still on its way up from spawning.
  windows.delete(id)
  if (child && child.exitCode === null) await new Promise<void>(resolve => { child.once('exit', () => resolve()); child.kill(); setTimeout(resolve, 10_000) })
  await run(abBinary(), ['--session', sessionOf(id), 'close'], 20_000).catch(() => undefined)
  const dir = profileDir(id, root)
  if (path.dirname(dir) === root) fs.rmSync(dir, { recursive: true, force: true })
}
