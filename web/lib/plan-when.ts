// When a Plan item starts: the picker's choices, their words, and the ones typed into the add box.
import type { TodoItem, TodoStart } from './hub-types'

export type When = { kind: 'queue' } | { kind: 'next' } | { kind: 'time'; at: number } | { kind: 'after'; id: string } | { kind: 'parked'; at?: number }
export const QUEUE: When = { kind: 'queue' }
export const WHEN_NAME: Record<When['kind'], string> = { queue: 'In the queue', next: 'Next', time: 'At a time', after: 'After another item', parked: 'Not queued yet' }

/** What an open item waits for now; a time that has passed is the plain queue. */
export function whenOf(t: Pick<TodoItem, 'when' | 'notBefore'>, now: number): When {
  const at = t.notBefore && t.notBefore > now ? t.notBefore : undefined
  if (t.when?.parked && !(t.notBefore && !at)) return { kind: 'parked', ...(at ? { at } : {}) }
  if (t.when?.after) return { kind: 'after', id: t.when.after }
  return at ? { kind: 'time', at } : QUEUE
}

/** The engine's value for a pick. Next has none: it is null and then the top of the list. */
export function startOf(w: When): TodoStart | null {
  if (w.kind === 'time') return { notBefore: w.at }
  if (w.kind === 'after') return { after: w.id }
  if (w.kind === 'parked') return { parked: true, ...(w.at ? { notBefore: w.at } : {}) }
  return null
}

const DAY = 86_400_000
const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0)
/** "at 8:00 PM", "tomorrow at 9:00 AM", "Sat at 9:00 AM", "Jan 8 at 9:00 AM". */
export function clock(at: number, now: number): string {
  const d = new Date(at), time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }), days = Math.round((midnight(at) - midnight(now)) / DAY)
  if (days === 0) return `at ${time}`
  const day = days === 1 ? 'tomorrow' : days > 1 && days < 7 ? d.toLocaleDateString('en-US', { weekday: 'short' }) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) })
  return `${day} at ${time}`
}

/** One pick in words. name gives an item's title; one that is gone reads as "another item". */
export function whenWords(w: When, now: number, name: (id: string) => string | undefined): string {
  switch (w.kind) {
    case 'queue': return 'in the queue'
    case 'next': return 'next'
    case 'time': return `starts ${clock(w.at, now)}`
    case 'after': return `after ${name(w.id) ?? 'another item'}`
    case 'parked': return w.at ? `joins the queue ${clock(w.at, now)}` : 'not queued yet'
  }
}

const at = (day: number, h: number, m = 0) => new Date(day).setHours(h, m, 0, 0)
/** Midnight n days on, by the calendar, so a clock change does not shift the hour. */
const dayOn = (now: number, n: number) => { const d = new Date(now); d.setDate(d.getDate() + n); return d.setHours(0, 0, 0, 0) }
export function quickTimes(now: number): Array<{ label: string; at: number }> {
  const tonight = at(now, 20)
  return [{ label: 'In 1 hour', at: now + 3_600_000 }, ...(tonight > now ? [{ label: 'Tonight 8 PM', at: tonight }] : []), { label: 'Tomorrow 9 AM', at: at(dayOn(now, 1), 9) }]
}

/** datetime-local's value and back; a half-typed one is undefined. */
export const fieldOf = (ms: number) => { const d = new Date(ms), p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}` }
export const fromField = (v: string) => { const ms = v ? new Date(v).getTime() : NaN; return Number.isFinite(ms) ? ms : undefined }

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const TIME = String.raw`(?:at )?(\d{1,2})(?::(\d{2}))? ?(am|pm)?`
const PHRASE = new RegExp(String.raw`^(?:(next|not yet)|in (an?|\d{1,3}) ?(minutes?|mins?|hours?|hrs?|h|days?)|(tonight|today|tomorrow|(?:on )?(?:${DAYS.join('|')}))(?: ${TIME})?|at (\d{1,2})(?::(\d{2}))? ?(am|pm)?)$`, 'i')

function read(s: string, now: number): When | undefined {
  const m = PHRASE.exec(s.trim())
  if (!m) return undefined
  if (m[1]) return m[1].toLowerCase() === 'next' ? { kind: 'next' } : { kind: 'parked' }
  if (m[2]) {
    const n = /^an?$/i.test(m[2]) ? 1 : +m[2], unit = m[3][0].toLowerCase()
    return n ? { kind: 'time', at: unit === 'd' ? new Date(now).setDate(new Date(now).getDate() + n) : now + n * (unit === 'h' ? 3_600_000 : 60_000) } : undefined
  }
  const word = m[4]?.toLowerCase().replace(/^on /, ''), [h, min, ap] = m[4] ? [m[5], m[6], m[7]] : [m[8], m[9], m[10]]
  // "today" alone says nothing about a start.
  if (word === 'today' && !h) return undefined
  let hour = h ? +h : word === 'tonight' ? 20 : 9
  if (hour > 23 || +(min ?? 0) > 59 || (ap && (hour < 1 || hour > 12))) return undefined
  if (ap) hour = hour % 12 + (ap.toLowerCase() === 'pm' ? 12 : 0)
  // A bare "tonight at 8" or "at 5" is the evening one, "at 9" the morning one.
  else if (h && !min && hour > 0 && (word === 'tonight' ? hour < 12 : hour < 8)) hour += 12
  const today = new Date(now).getDay(), days = word === 'tomorrow' ? 1 : word && DAYS.includes(word) ? (DAYS.indexOf(word) - today + 7) % 7 || 7 : 0
  const when = at(dayOn(now, days), hour, +(min ?? 0))
  if (when > now) return { kind: 'time', at: when }
  // "at 9" said after 9 is the next one; "today" and "tonight" that passed are not a time.
  return word ? undefined : { kind: 'time', at: at(dayOn(now, 1), hour, +(min ?? 0)) }
}

const flat = (s: string) => s.trim().replace(/\s+/g, ' ')
/** The start typed at the end ("..., next", "... tomorrow at 9") or the front ("Next: ..."). text: what is left; phrase: what was read. sure: a comma, a colon or its own line sets it off; without one it may be ordinary words, so it is only an offer. Next and not yet are never offered. */
export function readWhen(text: string, now: number): { when: When; text: string; phrase: string; sure: boolean } | undefined {
  const s = text.trim().replace(/\.$/, ''), got = (when: When, left: string, phrase: string, sure: boolean) => ({ when, text: left.replace(/[\s,]+$/, ''), phrase, sure })
  // Another time right beside it: a list of days, or half of a longer time.
  const timed = (word = '') => !!read(word.replace(/[,:]/g, ''), now)
  const front = /^([^:,\n]{2,30})(?:[:,]\s+|\n\s*)(\S[\s\S]*)$/.exec(s), lead = front && read(flat(front[1]), now)
  if (front && lead) return timed(front[2].split(/\s+/)[0]) ? undefined : got(lead, text.trim().slice(s.indexOf(front[2], front[1].length)), flat(front[1]), true)
  const cut = /^([\s\S]*\S)\s*[,\n]\s*([^,\n]{2,30})$/.exec(s), tail = cut && read(flat(cut[2]), now)
  if (cut && tail && !timed(cut[1].split(/\s+/).at(-1))) return got(tail, cut[1], flat(cut[2]), true)
  const words = s.split(/\s+/)
  for (let n = Math.min(5, words.length - 1); n > 0; n--) {
    const phrase = words.slice(-n).join(' ')
    if (!PHRASE.test(phrase)) continue
    const when = /^(next|not yet)$/i.test(phrase) ? undefined : read(phrase, now)
    return when && got(when, s.replace(new RegExp(`(?:\\s+\\S+){${n}}$`), ''), phrase, false)
  }
  return undefined
}
