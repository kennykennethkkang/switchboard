import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { createLogger } from '../logger'
import { typedPrompts } from './approve'
import { LOOP_MODES, namedPick, type LoopMode, type LoopPick } from './loop'
import { askedText } from './progress'

const log = createLogger('TypedLoop')
const SLACK_MS = 60_000
const DAY_MS = 24 * 3_600_000
/** The message box's own limit; a long paste is slow to read and names no loop. */
const MAX = 4_000
const flat = (s: string) => s.replace(/\s+/g, ' ').trim()

/** stops: turn ends since the hook; from: the oldest transcript line it can be. */
type Asked = { text: string; from: number; stops: number }

/**
 * A time or loop named in a prompt typed in a running Claude chat's terminal, as the message box does for its own.
 * The hook only says a prompt came. The transcript says who wrote it, so the box's prompts, a mod's and another chat's never count, and a forged hook does nothing.
 */
export class TypedLoops {
  private asked = new Map<string, Asked[]>()
  private checking = new Set<string>()

  /** file: the chat's transcript, undefined for a chat to leave alone. dir: the lines already counted, by any window. waitMs: the transcript gets the line a moment after the hook. */
  constructor(private file: (id: string) => string | undefined, private active: (id: string) => LoopMode, private apply: (id: string, loop: LoopPick) => Promise<void>,
    private dir = path.join(os.homedir(), '.claude', 'switchboard', 'typed-loops'), private waitMs = 1_000) {}

  hook(payload: Record<string, unknown>): void {
    const id = String(payload.session_id ?? ''), event = payload.hook_event_name
    if (!id || payload.agent_id) return
    if (event === 'SessionEnd') { this.asked.delete(id); return }
    const text = event === 'UserPromptSubmit' ? String(payload.prompt ?? '') : ''
    // askedText: a resume after a limit reads as typed, and carries names agents gave themselves.
    // Any mode: a prompt still waiting may change the one this is read against.
    if (text.length <= MAX && askedText(flat(text)) && LOOP_MODES.some(m => namedPick(text, m))) this.asked.set(id, [...this.asked.get(id) ?? [], { text: flat(text), from: Date.now() - SLACK_MS, stops: 0 }])
    const asked = this.asked.get(id)
    if (!asked) return
    if (event === 'Stop') for (const a of asked) a.stops++
    if (this.checking.has(id)) return
    this.checking.add(id)
    setTimeout(() => { this.check(id).catch(err => log.warn('Typed loop not read:', err)).finally(() => this.checking.delete(id)) }, this.waitMs)
  }

  private async check(id: string): Promise<void> {
    const file = this.file(id)
    for (const p of file ? typedPrompts(file) : []) {
      const a = this.asked.get(id)?.find(x => x.text === flat(p.text) && p.at >= x.from)
      if (!a || !this.claim(p.id)) continue
      this.keep(id, x => x !== a)
      const loop = namedPick(p.text, this.active(id))
      // A typed stop of Autopilot is the usage-meter mod's (noteWrap).
      if (loop && !loop.stop) await this.apply(id, loop)
    }
    // A prompt typed mid-turn is in by the end of the next turn, unless it was taken back.
    this.keep(id, x => x.stops < 2)
  }

  /** True once per transcript line, across windows and reloads: two windows can hold the same folder. */
  private claim(line: string): boolean {
    if (!/^[\w-]{1,64}$/.test(line)) return false
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    try { fs.writeFileSync(path.join(this.dir, line), '', { flag: 'wx', mode: 0o600 }) } catch { return false }
    for (const f of fs.readdirSync(this.dir)) try { const file = path.join(this.dir, f); if (Date.now() - fs.statSync(file).mtimeMs > DAY_MS) fs.rmSync(file, { force: true }) } catch { /* another window took it */ }
    return true
  }

  private keep(id: string, test: (a: Asked) => boolean): void {
    const left = this.asked.get(id)?.filter(test) ?? []
    if (left.length) this.asked.set(id, left)
    else this.asked.delete(id)
  }
}
