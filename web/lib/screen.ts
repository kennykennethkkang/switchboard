/**
 * The chat view's Screen tab: a chat's terminal as extension/src/hub/screen.ts serves it (same shape), the keys
 * it may be sent, and a poll that runs once a second while the tab is on screen. The app reads it over /hub/chat/*,
 * the VS Code panel through chat-get (read only there: the real terminal is beside it).
 */
import { downReason } from './hub-remote'
import { vscodeBridge } from './vscode-bridge'

/** typing: this Mac's setting is on and a command runs. */
/** frozen: the last screen saved before VS Code reloaded; no live copy follows the terminal until the chat restarts. */
export type Screen = { cols: number; rows: number; text: string; ansi?: string; running: boolean; at: number; typing: boolean; frozen?: true }
type Ctrl = 'a' | 'b' | 'c' | 'd' | 'e' | 'g' | 'k' | 'l' | 'o' | 'r' | 't' | 'u' | 'w'
export type ScreenKey = 'enter' | 'newline' | 'esc' | 'up' | 'down' | 'left' | 'right' | 'tab' | 'shift-tab' | 'backspace' | 'delete' | 'home' | 'end' | 'pageup' | 'pagedown' | `ctrl-${Ctrl}`
export type ScreenInput = { text: string } | { key: ScreenKey }
/** The key row under the screen, in order: [button label, spoken name]. */
export const KEY_LABELS: Record<ScreenKey, [string, string]> = {
  esc: ['Esc', 'Escape'], tab: ['Tab', 'Tab'], 'shift-tab': ['⇧Tab', 'Shift Tab'], up: ['↑', 'Arrow up'], down: ['↓', 'Arrow down'], left: ['←', 'Arrow left'], right: ['→', 'Arrow right'],
  backspace: ['⌫', 'Backspace'], enter: ['Enter', 'Enter'], 'ctrl-c': ['Ctrl-C', 'Control C'],
  newline: ['New line', 'New line'], delete: ['Del', 'Delete'], home: ['Home', 'Home'], end: ['End', 'End'], pageup: ['PgUp', 'Page up'], pagedown: ['PgDn', 'Page down'],
  'ctrl-a': ['Ctrl-A', 'Control A'], 'ctrl-b': ['Ctrl-B', 'Control B'], 'ctrl-d': ['Ctrl-D', 'Control D'], 'ctrl-e': ['Ctrl-E', 'Control E'], 'ctrl-g': ['Ctrl-G', 'Control G'],
  'ctrl-k': ['Ctrl-K', 'Control K'], 'ctrl-l': ['Ctrl-L', 'Control L'], 'ctrl-o': ['Ctrl-O', 'Control O'], 'ctrl-r': ['Ctrl-R', 'Control R'], 'ctrl-t': ['Ctrl-T', 'Control T'],
  'ctrl-u': ['Ctrl-U', 'Control U'], 'ctrl-w': ['Ctrl-W', 'Control W'],
}
/** The keys shown in the row itself; the rest sit under More keys. */
export const MAIN_KEYS: ScreenKey[] = ['esc', 'tab', 'shift-tab', 'up', 'down', 'left', 'right', 'backspace', 'enter', 'ctrl-c']

// What xterm sends for each key, as extension/src/hub/screen.ts maps them back; Alt-Enter is a line break too.
const BYTES: Array<[string, ScreenKey]> = [
  ['\x1b[A', 'up'], ['\x1b[B', 'down'], ['\x1b[C', 'right'], ['\x1b[D', 'left'], ['\x1bOA', 'up'], ['\x1bOB', 'down'], ['\x1bOC', 'right'], ['\x1bOD', 'left'],
  ['\x1b[Z', 'shift-tab'], ['\x1b[3~', 'delete'], ['\x1b[H', 'home'], ['\x1b[F', 'end'], ['\x1bOH', 'home'], ['\x1bOF', 'end'], ['\x1b[5~', 'pageup'], ['\x1b[6~', 'pagedown'],
  ['\x1b\n', 'newline'], ['\n', 'newline'], ['\t', 'tab'], ['\x7f', 'backspace'], ['\b', 'backspace'],
  ...([...'abcdegklortuw'] as Ctrl[]).map((c): [string, ScreenKey] => [String.fromCharCode(c.charCodeAt(0) - 96), `ctrl-${c}`]),
]
// eslint-disable-next-line no-control-regex
const PLAIN = /^[^\x00-\x1f\x7f\x80-\x9f\u2028\u2029]+/

/** xterm's onData as the inputs the Mac takes. A lone CR is Enter; CRs inside a longer chunk (a paste) are line
 *  breaks, so a pasted block does not send itself line by line. Bytes no key stands for are dropped. */
export function inputsOf(data: string): ScreenInput[] {
  if (data === '\r') return [{ key: 'enter' }]
  const out: ScreenInput[] = []
  for (let rest = data.replace(/\x1b\[20[01]~/g, '').replace(/\r\n?/g, '\n'); rest;) {
    const t = PLAIN.exec(rest)?.[0]
    if (t) { out.push({ text: t }); rest = rest.slice(t.length); continue }
    const hit = BYTES.find(([b]) => rest.startsWith(b))
    // An escape sequence no key stands for (F5, a mouse report, Alt with a letter) goes whole, so none of it lands as text.
    const other = hit ? undefined : /^\x1b(?:\[[0-?]*[ -/]*[@-~]|O.|[^[O])/.exec(rest)?.[0]
    if (hit) out.push({ key: hit[1] })
    else if (!other && rest[0] === '\x1b') out.push({ key: 'esc' })
    rest = rest.slice(hit?.[0].length ?? other?.length ?? 1)
  }
  return out
}

const TEXT_MAX = 2000
const chunks = (s: string) => {
  const out: string[] = []
  let cur = ''
  for (const c of s) { if (cur.length + c.length > TEXT_MAX) { out.push(cur); cur = '' } cur += c }
  return cur ? [...out, cur] : out
}

/** A queue that sends one input at a time, in order, merging typed text that waits behind a send; a refused send
 *  drops what was waiting, since keys after it would land out of context. */
export function typer(send: (i: ScreenInput) => Promise<boolean>): (inputs: ScreenInput[]) => Promise<void> {
  const wait: ScreenInput[] = []
  let busy: Promise<void> | undefined
  const drain = async () => {
    while (wait.length) {
      const i = wait.shift()!
      if (!(await send(i))) wait.length = 0
    }
    busy = undefined
  }
  return inputs => {
    // A paste longer than the Mac takes goes in pieces; split by code point so no emoji breaks.
    for (const i of inputs.flatMap(i => 'text' in i && i.text.length > TEXT_MAX ? chunks(i.text).map(text => ({ text })) : [i])) {
      const last = wait.at(-1)
      if ('text' in i && last && 'text' in last && last.text.length + i.text.length <= TEXT_MAX) wait[wait.length - 1] = { text: last.text + i.text }
      else wait.push(i)
    }
    return busy ??= drain()
  }
}
/** Phones get the screen fit to their width; everything else draws it at full size and scrolls inside its box. */
export const PHONE_SCREEN = '(pointer: coarse), (max-width: 599px)'
/** Scale for a terminal drawn at 12px to fit room: never under 11px so it stays readable (the box scrolls past that), never over 14px. */
export const fitScale = (room: number, width: number) => Math.min(14 / 12, Math.max(11 / 12, room / width))

// Box drawing (frames and rules). Claude Code's tree mark, spinners and block bars sit outside this range.
const BOX = /[\u2500-\u257f]/

/** The screen for the Text view and screen readers: box drawing dropped (a framed line loses its indent too), wide
 *  gaps closed to two spaces, blank runs to one. Every word stays; Copy keeps the raw screen. */
export const readable = (text: string) => text.split('\n')
  .map(l => {
    const t = BOX.test(l) ? l.replace(new RegExp(BOX, 'g'), ' ').trim() : l.trimEnd()
    const lead = /^ */.exec(t)![0]
    return lead + t.slice(lead.length).replace(/ {3,}/g, '  ')
  })
  .join('\n').replace(/^\n+|\n+$/g, '').replace(/\n{3,}/g, '\n\n')

/** null: no screen for this chat on this Mac. A string: why it could not be read. */
export async function loadScreen(session: string, f: typeof fetch = fetch): Promise<Screen | null | string> {
  if (vscodeBridge?.isVSCode) return vscodeBridge.chat(session, 'screen').then(a => a.problem ?? a.screen ?? null)
  try {
    const r = await f(`/hub/chat/screen?${new URLSearchParams({ session, ansi: '1' })}`, { headers: { 'X-Switchboard': '1' }, cache: 'no-store' })
    return r.ok ? ((await r.json()) as Screen) : r.status === 404 ? null : downReason(r.status)
  } catch {
    return downReason(undefined)
  }
}

/** undefined once sent; else why not, in the Mac's own words when it refused. */
export async function sendKeys(session: string, input: ScreenInput, f: typeof fetch = fetch): Promise<string | undefined> {
  try {
    const r = await f('/hub/chat/keys', { method: 'POST', headers: { 'X-Switchboard': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ session, ...input }), cache: 'no-store' })
    return r.ok ? undefined : (await r.text()) || downReason(r.status)
  } catch {
    return downReason(undefined)
  }
}

type Timers = { set: (f: () => void, ms: number) => unknown; clear: (h: unknown) => void }
const MAX_WAIT = 15_000

/** Polls load every `every` ms while visible; no screen or an error doubles the wait up to 15 s, a screen resets it. Returns stop. */
export function pollScreen(o: { load: () => Promise<Screen | null | string>; onScreen: (r: Screen | null | string) => void; visible?: () => boolean; every?: number; timers?: Timers }): () => void {
  const every = o.every ?? 1000
  const timers = o.timers ?? { set: (f, ms) => setTimeout(f, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) }
  let stopped = false, wait = every, handle: unknown
  const tick = async () => {
    if (stopped) return
    if (o.visible && !o.visible()) { handle = timers.set(() => void tick(), every); return }
    const r = await o.load()
    if (stopped) return
    o.onScreen(r)
    wait = typeof r === 'object' && r !== null ? every : Math.min(wait * 2, MAX_WAIT)
    handle = timers.set(() => void tick(), wait)
  }
  void tick()
  return () => { stopped = true; timers.clear(handle) }
}
