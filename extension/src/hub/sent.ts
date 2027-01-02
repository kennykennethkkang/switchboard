/**
 * What leaves this computer: a line for each text Switchboard itself sends, in ~/.claude/switchboard/sent/<day>.jsonl, and the switch per kind.
 * A text that stays here (a local model, the voice) is never noted. What the chats send is theirs, not in here.
 */
import { randomBytes } from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { createLogger } from '../logger'
import { redact } from './redact'
import { offKinds, SENT_ID, SENT_KINDS, SentOff, type SentAnswer, type SentAsk, type SentKind, type SentPage, type SentRow, type SentText, type SentTo } from './sent-kinds'
import type { SwitchboardControls } from './types'

const log = createLogger('Sent')
export const TEXT_MAX = 8000
export const PAGE = 200
const KEEP_DAYS = 7
/** A day's file: from TEXT_STOP on only the rows are kept, from DAY_MAX on nothing, so a loop cannot fill the disk. */
export const TEXT_STOP = 5 << 20, DAY_MAX = 6 << 20

/** The test scripts point SWITCHBOARD_SENT_DIR at their own folder. */
export const sentDir = () => process.env.SWITCHBOARD_SENT_DIR || path.join(os.homedir(), '.claude', 'switchboard', 'sent')
const dayOf = (ms: number) => new Date(ms).toLocaleDateString('sv-SE')
const fileOf = (dir: string, day: string) => path.join(dir, `${day}.jsonl`)

let switches: () => Partial<SwitchboardControls> = () => ({})
/** hub-panel.ts binds the store itself, so a switch set in another window counts at once. */
export const bindSent = (read: typeof switches) => { switches = read }

/** research, sync and todo check their own switch before they get here. */
export function allowed(kind: SentKind): boolean {
  const by = SENT_KINDS[kind], s = switches()
  return by === 'own' ? !offKinds(s.sentOff).includes(kind) : by === 'learn' ? s.learn !== false : by === 'phoneWhen' ? s.phoneWhen !== 'never' : true
}

/** The days kept, oldest first; older ones go. */
function days(dir: string, now: number): string[] {
  let names: string[]
  try { names = fs.readdirSync(dir) } catch { return [] }
  const first = dayOf(now - KEEP_DAYS * 86_400_000), all = names.flatMap(n => /^(\d{4}-\d\d-\d\d)\.jsonl$/.exec(n)?.[1] ?? []).sort()
  for (const d of all) if (d < first) fs.rmSync(fileOf(dir, d), { force: true })
  return all.filter(d => d >= first)
}

/** One write per line, as every window appends to the same file. The newline in front: a write cut off by a full disk spoils only itself. */
function append(dir: string, day: string, now: number, line: (bytes: number) => object, max = DAY_MAX): boolean {
  const file = fileOf(dir, day), size = fs.statSync(file, { throwIfNoEntry: false })?.size
  if (size === undefined) { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); days(dir, now) }
  if ((size ?? 0) >= max) return false
  fs.appendFileSync(file, `\n${JSON.stringify(line(size ?? 0))}\n`, { mode: 0o600 })
  return true
}

/** The files a line could not be written to, as on a full disk. */
const lost = new Set<string>()

export type Out = { kind: SentKind; to: SentTo; chat?: string; project?: string; text: string }

/** Notes a text about to leave. Call what it gives back when no answer came. Never throws. */
export function noteSent({ kind, to, chat, project, text }: Out, dir = sentDir(), now = Date.now()): () => void {
  const day = dayOf(now), id = `${day}-${randomBytes(6).toString('hex')}`
  const write = (line: (bytes: number) => object, max?: number) => { try { return append(dir, day, now, line, max) } catch (err) { lost.add(fileOf(dir, day)); log.warn('Not on the list:', err); return false } }
  const listed = write(bytes => {
    const clean = bytes < TEXT_STOP ? redact(text) : undefined
    return { id, at: now, kind, to, chat, project, length: text.length, text: clean?.slice(0, TEXT_MAX), ...(clean && clean.length > TEXT_MAX ? { cut: true } : {}) }
  })
  // At most one per row, so a full day still takes it.
  return () => { if (listed) write(() => ({ id, ok: false }), Infinity) }
}

/** Cuts the keys out of a text, notes it and hands it to send, which must send that one: it is what the list shows.
 * Rejects with SentOff, nothing sent, when its kind is off. An empty answer counts as none. */
export async function sendOut<T>(out: Out, send: (text: string) => Promise<T>): Promise<T> {
  if (!allowed(out.kind)) throw new SentOff()
  const text = redact(out.text), failed = noteSent({ ...out, text })
  try {
    const got = await send(text)
    if (!got) failed()
    return got
  } catch (err) { failed(); throw err }
}

/** A day's rows, newest first. */
async function readDay(dir: string, day: string): Promise<{ rows: SentText[]; gap: boolean }> {
  let raw: Buffer
  try { raw = await fs.promises.readFile(fileOf(dir, day)) } catch (err) { return { rows: [], gap: (err as NodeJS.ErrnoException).code !== 'ENOENT' } }
  const rows: SentText[] = [], failed = new Set<string>()
  for (const line of raw.toString('utf8').split('\n').reverse()) {
    let r: SentText
    try { r = JSON.parse(line) } catch { continue }
    if (typeof r?.id !== 'string') continue
    if (r.ok === false && !r.kind) failed.add(r.id)
    else if (r.kind && typeof r.at === 'number') rows.push(failed.has(r.id) ? { ...r, ok: false } : r)
  }
  return { rows, gap: raw.length >= DAY_MAX }
}

const CLEARED = 'cleared'
const clearedAt = (dir: string) => { try { return Number(fs.readFileSync(path.join(dir, CLEARED), 'utf8')) || undefined } catch { return undefined } }

/** Newest first, PAGE rows at most; before: the last id of the page above. */
export async function listSent({ kind, before }: { kind?: SentKind; before?: string } = {}, dir = sentDir(), now = Date.now()): Promise<SentPage> {
  const rows: SentRow[] = [], gaps: string[] = [], from = before?.slice(0, 10), today: SentPage['today'] = {}
  const cleared = before ? undefined : clearedAt(dir)
  const page = (more?: true): SentPage => ({ rows, ...(more && { more }), ...(before ? {} : { today }), ...(cleared && { cleared }), ...(gaps.length ? { gaps } : {}) })
  const missed = [...lost].filter(f => path.dirname(f) === dir).map(f => path.basename(f, '.jsonl')).filter(d => d >= dayOf(now - KEEP_DAYS * 86_400_000))
  for (const day of [...new Set([...days(dir, now), ...missed])].sort().reverse()) {
    if (from && day > from) continue
    const { rows: all, gap } = await readDay(dir, day)
    if (gap || missed.includes(day)) gaps.push(day)
    if (day === dayOf(now)) for (const r of all) today[r.to] = (today[r.to] ?? 0) + 1
    // Cleared since: what is there now is newer than the page above.
    const at = day === from ? all.findIndex(r => r.id === before) : -1
    for (const { text: _text, cut: _cut, ...r } of day === from ? at < 0 ? [] : all.slice(at + 1) : all) {
      if (kind && r.kind !== kind) continue
      if (rows.length === PAGE) return page(true)
      rows.push(r)
    }
  }
  return page()
}

export async function sentText(id: string, dir = sentDir()): Promise<SentText | undefined> {
  const day = SENT_ID.exec(id)?.[1]
  return day ? (await readDay(dir, day)).rows.find(r => r.id === id) : undefined
}

export function clearSent(dir = sentDir(), now = Date.now()): void {
  for (const d of days(dir, now)) fs.rmSync(fileOf(dir, d), { force: true })
  for (const f of lost) if (path.dirname(f) === dir) lost.delete(f)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  fs.writeFileSync(path.join(dir, CLEARED), String(now), { mode: 0o600 })
}

/** The page's three asks, the same for the panel and /hub/command. */
export async function answerSent(c: SentAsk, dir = sentDir()): Promise<SentAnswer> {
  try {
    if (c.type === 'hub-sent-text') {
      const text = await sentText(c.id, dir)
      return text ? { text } : { problem: 'That text is no longer on the list' }
    }
    if (c.type === 'hub-sent-clear') clearSent(dir)
    return { page: await listSent(c.type === 'hub-sent-list' ? c : {}, dir) }
  } catch (err) { return { problem: `The list could not be ${c.type === 'hub-sent-clear' ? 'cleared' : 'read'} (${(err as Error).message})` } }
}
