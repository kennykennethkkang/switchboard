import type { ChatProfile, CheckBack, SmartSettings } from './types'
import { smartPick, type Stats } from './smart-pick'
import { tuneOf } from './smart-tune'
export { codeTask, statsOf, taskLabel } from './smart-pick'

export type LoopMode = 'turn' | 'goal' | 'autopilot' | 'timer' | 'proactive'
export const LOOP_MODES: LoopMode[] = ['turn', 'goal', 'autopilot', 'timer', 'proactive']
/** New chat's picker: auto reads the message and picks a loop. */
export type LoopChoice = LoopMode | 'auto'
export type Every = CheckBack['everyMin']
export const AUTOPILOT_HOURS = [1, 3, 8, 24] as const
/** Autopilot's time when none is named. */
export const AUTOPILOT_DEFAULT = 8
/** A week. */
const HOURS_MAX = 168
export const EVERY: Every[] = [10, 30, 60, 180, 1440]
export const ROUTINES_URL = 'https://claude.ai/code/routines'
/** What New chat or the chat page asks the extension to switch on; proactive starts a new chat instead. doneWhen: goal only; everyMin and text: timer only; hours (none: until stopped), more and stop: autopilot only; now: turn only, ends Autopilot without finishing its item. */
export type LoopPick = { mode: 'turn' | 'goal' | 'autopilot' | 'timer'; doneWhen?: string; everyMin?: Every; text?: string; hours?: number; more?: true; stop?: true; now?: true }

const optText = (v: unknown, max: number) => v === undefined || (typeof v === 'string' && v.length <= max)
/** The hub-loop and hub-new-chat check; a timer needs its interval. */
export const isLoopPick = (v: unknown): v is LoopPick => {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  if (!['turn', 'goal', 'autopilot', 'timer'].includes(o.mode as string)) return false
  if (o.hours !== undefined && (o.mode !== 'autopilot' || typeof o.hours !== 'number' || !(o.hours > 0 && o.hours <= HOURS_MAX))) return false
  if (o.more !== undefined && (o.more !== true || o.hours === undefined)) return false
  if (o.stop !== undefined && (o.mode !== 'autopilot' || o.stop !== true)) return false
  if (o.now !== undefined && (o.mode !== 'turn' || o.now !== true)) return false
  if (o.everyMin !== undefined && !EVERY.includes(o.everyMin as Every)) return false
  if (o.mode === 'timer' && o.everyMin === undefined) return false
  return optText(o.doneWhen, 2000) && optText(o.text, 500)
}

/** A chat's loop from its saved profile: Goal or Autopilot while Run indefinitely is on, Timer while a check-back is set. */
export const loopOf = (p?: Pick<ChatProfile, 'indefinite' | 'checkBack' | 'budget'>): LoopMode =>
  p?.indefinite ? (p.budget?.autopilot ? 'autopilot' : 'goal') : p?.checkBack ? 'timer' : 'turn'

export const everyText = (m: number) => m >= 1440 ? 'daily' : m >= 60 ? `every ${m / 60} h` : `every ${m} min`
export const hoursText = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : `${+h.toFixed(1)} h`)
/** What follows the mode's name: ", every 30 min", " for 5 h", " until you stop it". */
export const loopText = (p?: LoopPick) => p?.everyMin ? `, ${everyText(p.everyMin)}`
  : p?.mode !== 'autopilot' || p.stop ? '' : p.hours ? ` for ${hoursText(p.hours)}${p.more ? ' more' : ''}` : ' until you stop it'

/** The goal skill writes the goal file and its Check line from this; the usage-meter rounds then work toward it. */
export const goalLine = (doneWhen: string) => `Use the goal skill to pin this chat to this goal: ${doneWhen.trim()}`

/** A Proactive chat's first prompt: Claude Code's /schedule turns it into a cloud routine that runs with this Mac off. */
export const scheduleText = (what: string) => `/schedule ${what.trim()}`

const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, ninety: 90, 'twenty-four': 24, 'forty-eight': 48, couple: 2, few: 3 }
const UNIT = 'minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?'
const WORD_N = new RegExp(`\\b(?:a\\s+)?(${Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')})(?:\\s+of)?(?=(?:\\s+and\\s+a\\s+half)?[\\s-]+(?:(?:more|extra|additional)\\s+)?(?:minute|min|hour|hr|day|week)s?\\b)`, 'g')
const SPAN = new RegExp(`\\b(\\d+(?:\\.\\d+)?)(?:\\s*(?:-|to|or)\\s*(\\d+(?:\\.\\d+)?))?[\\s-]*(more\\s+|extra\\s+|additional\\s+)?(${UNIT})\\b(\\s+(?:more|longer|extra)\\b)?`, 'g')
const NO_END = /\b(?:24\/7|indefinite(?:ly)?|forever|non-?stop|no\s+(?:time\s+)?(?:limit|end)|(?:until|till|til)\s+(?:i\s+(?:tell|say|ask)\b[^,;:]*|(?:i|i'm|we|you're\s+told|told(?!\s+by)|stopped|further\s+notice)\b)|as\s+long\s+as\s+(?:possible|you\s+can|it\s+takes))/g
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const DAY = `tomorrow|${DAYS.join('|')}`
const CLOCK = new RegExp(`\\b(?:until|till|til)\\s+(?:(?:about|around)\\s+)?(?:(${DAY})\\b\\s*(?:(?:morning|night|evening|at|around)\\s+)*)?(?:(\\d{1,2})(?::(\\d\\d))?\\s*([ap])m\\b|(\\d{1,2}):(\\d\\d)|(midnight|noon)|(?=\\W|$))(?:\\s+(?:on\\s+)?(${DAY})\\b)?`, 'g')
/** The word as the mode's name, not the "autopilot button" someone is building. */
const NAME = /\bautopilot\b(?!['-]|\s+(?:test(?:s|ing)?|buttons?|bugs?|issues?|labels?|pages?|panels?|tabs?|cards?|code|settings?|pickers?|features?|texts?|hints?|screens?|icons?|toggles?|switch|rows?|menus?|docs?|logic|prompts?|files?|logs?|options?|sections?|status|isn't|doesn't|didn't|works?|stops|stopped|runs|ran|only|is\s+(?:only|not|broken))\b)/g
// What may stand between the name and its time, and what can lead a time.
const FILL = /^(?:\s+(?:(?:on|in)\s+)?(?:[\w'/.-]+\s+){1,3}(?=for\b))?(?:[\s,:(=~-]|\b(?:mode|loop|run|session|for|to|by|with|max(?:imum)?|like|about|around|roughly|at|least|most|up|the|next|another|full|going|running|working|go|it|on|here|now|please|again|straight|time|limit|of|is|should|can|must|non-?stop|from|and|this|everything|exactly|no|more|than|don'?t\s+stop|at\s+\d{1,2}(?::\d\d)?\s*[ap]m)\b)*$/
const BEFORE = /^[\s-]*(?:(?:long|of|on|in|the|an?|full|straight|with|this|it)\s+)*$/
const LEAD = String.raw`(?:(?:for|about|around|roughly|up\s+to|at\s+least|another|the|next|full|like)\s+)*`
const START = String.raw`(?:^|[,;:(]\s*|\b(?:and|then|to|please|just|you|also|let's|lets|ok|okay)\s+)`
const NOT_WORK = String.raw`(?!(?:so|that|which|where|make|makes|add|valid|lasts?|locks?|shows?|stays?|expires?|open|only|timeout|trial)\b)`
const WORK = new RegExp(`${START}(?:keep\\s+(?:(?:it|this|on)\\s+)?\\w+ing|continue|work(?:ing)?|run(?:ning)?|go|improv(?:e|ing)|fix(?:ing)?|polish|audit|refactor|clean|iterate|review|research|explore|build|test)\\s+(?:${NOT_WORK}[\\w'/.&-]+\\s+){0,8}?${LEAD}$`)
const LED = /\b(?:for|up\s+to|another)\s+(?:[a-z]+\s+){0,3}$/
const KEEP = new RegExp(`${START}(?:keep\\s+(?:going|working|running)|work|don'?t\\s+stop|(?:continue|resume)(?:\\s+(?:going|running|working))?|go(?:\\s+on)?)[\\s,]+(?:on\\s+(?:${NOT_WORK}[\\w'/.-]+\\s+){1,5}(?=for\\b|$))?${LEAD}$`)
/** "run it for 5 hours" may be about the app, so it has to be the whole message, and hours. */
const RUN_IT = new RegExp(`^(?:(?:and|please|ok|okay|can\\s+you)\\s+)*(?:make\\s+it\\s+run|let\\s+it\\s+run|keep\\s+it\\s+(?:going|running)|run(?:\\s+it)?)\\s+${LEAD}$`)
const TAIL = /^\s*(?:(?:max(?:imum)?|total|tops|please|straight|long|limit|in|or\s+so|instead|to|it|this|the|run|autopilot|on|from|now|pls|then\s+stop)\b\s*)*[,;:()]?/
const ALONE = /(?:^|[,;:(]|\s-)\s*(?:(?:gimme|let's|lets|do|can|we|no|actually|wait|sorry|and|but|please|ok|okay|yes|for|give|it|you|have|take|time|limit|make|that|max|about|up|to|at|most|another|set|the|change)\b[\s,]*)*$/
const MORE = /\b(?:another|extend\b(?![^,;:]*\bto\s)[^,;:]*|add)\s+$/
const ASK_MORE = /(?:^|[,;:]\s*|\b(?:and|please|also|can\s+you)\s+)(?:extend(?:\s+(?:it|this|autopilot|the\s+(?:run|time)))?(?:\s+(?:by|for))?|add|give\s+(?:it|yourself))\s+(?:another\s+)?$/
const WHOLE = /^\W*(?:(?:extend|push|no|actually|ok|okay|yes|please|and|run|do|for|give|it|make|set|change|that|the|time|to|about|up|another|instead)\b[\s,]*)*$/
/** "I'll be away for 5 hours", "back in 3 hours". */
const AWAY = /\bi(?:'m|'ll|\s+am|\s+will)?\s[^,;:]*\b(?:gone|away|out|asleep|sleep|sleeping|back|busy|offline)\s+(?:(?:for|in|about|around|the|next)\s+)+$/

const hoursOf = (n: number, unit: string) => n * (unit.startsWith('m') ? 1 / 60 : unit.startsWith('h') ? 1 : unit.startsWith('d') ? 24 : 168)
const clamp = (h: number) => Math.min(HOURS_MAX, Math.max(0.25, Math.round(h * 100) / 100))
/** Lower case, "auto pilot" and "a.m." in one spelling, numbers as digits. */
const plain = (text: string) => text.toLowerCase().replace(/\u2019/g, "'")
  .replace(/\bauto[\s-]pilot\b/g, 'autopilot')
  .replace(/\buntill\b/g, 'until').replace(/\b(?:tmrw|tmr|tommorow|tommorrow|tomorow)\b/g, 'tomorrow').replace(/\b(?:housr|hous|horus)\b/g, 'hours')
  .replace(/\b(\d+):([0-5]\d)\s*(?:hours?|hrs?|h)\b|\b(\d+)h([0-5]\d)\b/g, (_, a, b, c, d) => `${Number(a ?? c) + Number(b ?? d) / 60} hours`)
  .replace(/\bwith\s+an?\s+(?=[\w.]+[\s-](?:hour|day|week)\s+(?:time\s+)?(?:limit|cap|max)\b)/g, 'for ')
  .replace(/\b([ap])\.\s?m\b\.?/g, '$1m')
  .replace(/\b(\d{1,2}(?::\d\d)?)\s+in\s+the\s+(?:(morning)|afternoon|evening)\b/g, (_, n: string, am?: string) => n + (am ? 'am' : 'pm'))
  .replace(/\b(?:extend|push)\s+(?:(?:it|this|autopilot)\s+)?to\s+(?=\d{1,2}(?::\d\d)?\s*[ap]m\b|midnight|noon|tomorrow)/g, 'until ')
  // A stop with a time on it is an end time.
  .replace(/^\W*(?:please\s+)?stop\s+(?:in|after)\s+(?=\d|half\s|an?\s)/, 'keep going for ')
  .replace(/\b(?:stop|end)\s+(?:(?:the\s+)?(autopilot)\s+|it\s+)?(?:(?:at|by)|(in|after))\s+(?=\d|an?\s|half\s|midnight|noon)/g, (_, name = '', span?: string) => name + (span ? ' for ' : ' until '))
  .replace(/\ban?\s+(?:full|whole|entire)\s+(?=hour|day|week)/g, '1 ')
  .replace(/\bthe\s+(?:whole|entire)\s+(?=day|week)/g, '1 ')
  .replace(/(and\s+a\s+)?\bhalf\s+(?:an?\s+)?(hour|day)/g, (m, and, unit) => (and ? m : `0.5 ${unit}`))
  .replace(/\banother\s+(?=hour|day|week)/g, 'another 1 ')
  .replace(/\b(twenty|forty)\s+(?=four|five|eight)/g, '$1-')
  .replace(WORD_N, (_, w: string) => String(WORDS[w]))
  .replace(/\b(\d+)\s+and\s+a\s+half\b/g, '$1.5')
  .replace(/\b(\d+)\s*(hours?|days?|weeks?)\s+and\s+a\s+half\b/g, '$1.5 $2')
  .replace(/\b(\d+)\s*(?:hours?|hrs?|h)\s*(?:and\s+)?(\d+)\s*(?:minutes?|mins?|m)\b/g, (_, h: string, m: string) => `${Number(h) + Number(m) / 60} hours`)
/** Sentences, without the questions about how autopilot works. */
const sentences = (t: string) => t.replace(/([.!?;])\s+/g, '$1\n').split(/\n+/).map(s => s.replace(/[.!;\s]+$/, '')).filter(s => s && !(s.endsWith('?') && /^\W*(?:how|why|what|when|where|which|who|does|did|do|is|are|was|were|has)\b/.test(s)))

/** How long the text says autopilot should run: hours from now (more: on top of the time left), {} for no end, undefined when it names no time. Only a time tied to autopilot or to the work counts, not one inside the task ("a 14 day trial"). onlyRun: the message to a running autopilot that does not name it. */
export function runTime(text: string, now = Date.now(), onlyRun = false): { hours?: number; more?: true } | undefined {
  const found: Array<{ rank: number; run: { hours?: number; more?: true } }> = []
  for (const s of sentences(plain(text))) {
    const names = onlyRun ? [] : [...s.matchAll(NAME)].map(m => m.index)
    const add = (at: number, end: number, run: { hours?: number; more?: true }, unit = '') => {
      // Near text only, so a very long message stays quick; the x keeps a cut from reading as the start.
      const before = at > 200 ? 'x' + s.slice(at - 200, at) : s.slice(0, at), after = s.slice(end, end + 200)
      const alone = TAIL.exec(after)![0].length === after.length
      const tied = names.some(n => Math.abs(n - at) < 200 && (n < at ? FILL.test(s.slice(n + 9, at)) : BEFORE.test(s.slice(end, n))))
      const ok = tied || (alone && ASK_MORE.test(before)) || (onlyRun
        ? (KEEP.test(before) && !(unit.startsWith('m') && /\bon\s/.test(before))) || (alone && ((!unit.startsWith('m') && RUN_IT.test(before)) || (!/^[md]/.test(unit) && run.hours !== undefined && WHOLE.test(before)) || (!!run.more && ALONE.test(before))))
        : KEEP.test(before) || (!!unit && AWAY.test(before)) || (!(unit.startsWith('m') && run.hours! < 0.5) && WORK.test(before) && (!unit || LED.test(before))) || (ALONE.test(before) && (alone || /[,;:()]$/.test(TAIL.exec(after)![0]))))
      if (ok) found.push({ rank: run.hours === undefined ? 3 : /\b(?:no|actually|make)\b[^,;:]*$/.test(before) ? 0 : tied ? 1 : 2, run })
    }
    for (const m of s.matchAll(NO_END)) add(m.index, m.index + m[0].length, {})
    for (const m of s.matchAll(SPAN)) {
      const more = !!(m[3] || m[5]) || MORE.test(s.slice(0, m.index))
      add(m.index, m.index + m[0].length, { hours: clamp(hoursOf(Number(m[2] ?? m[1]), m[4])), ...(more ? { more: true as const } : {}) }, m[4])
    }
    for (const m of s.matchAll(CLOCK)) {
      const day = m[1] ?? m[8], timed = m[2] ?? m[5] ?? m[7]
      if (!day && !timed) continue
      const to = new Date(now)
      if (timed) to.setHours(m[7] ? (m[7] === 'noon' ? 12 : 0) : m[4] ? Number(m[2]) % 12 + (m[4] === 'p' ? 12 : 0) : Number(m[5]), Number(m[3] ?? m[6] ?? 0), 0, 0)
      if (day === 'tomorrow') to.setDate(to.getDate() + 1)
      else if (day) to.setDate(to.getDate() + (DAYS.indexOf(day) - to.getDay() + 7) % 7)
      if (to.getTime() <= now) to.setDate(to.getDate() + (day ? 7 : 1))
      add(m.index, m.index + m[0].length, { hours: clamp((to.getTime() - now) / 3_600_000) })
    }
  }
  return found.sort((a, b) => a.rank - b.rank)[0]?.run
}

/** maxHours counts from the start of the run, so a time named later is added to the hours already run. */
export function capHours(p: Pick<LoopPick, 'hours' | 'more'>, now: number, run?: { onAt: number; maxHours?: number }): number | undefined {
  if (p.hours === undefined) return undefined
  const ran = run ? (now - run.onAt) / 3_600_000 : 0
  // More time on a run with no end is still no end.
  if (p.more && run && run.maxHours === undefined) return undefined
  const left = p.more ? Math.max(0, (run?.maxHours ?? 0) - ran) : 0
  return Math.round((ran + left + p.hours) * 100) / 100
}

/** The loop a message asks to end: "stop autopilot", "turn off the timer", and "stop" alone. Not "add a button to stop autopilot" or "stop autopilot when the tests pass". usage-meter's saysStop reads the terminal the same way: change both. */
const POLITE = String.raw`(?:(?:ok|okay|yes|no|please|pls|plz|now|hey|so|also|actually|wait|thanks|thank you|good|great|cool|and|then|just|you can|can you|could you|let's|lets|i want to|go ahead and|that's enough|thats enough|enough|i'm back|im back|i am back|finish up and|wrap up and|finish this and|finish (?:this|the) round (?:and|then))\s)*`
const ROUND = String.raw`(?:\s(?:mode|loop|run|now|please|pls|plz|here|today|for now|for today|for me|thanks|then|i'm back|im back|i am back|after this(?: round)?|after the round|when (?:you finish |you're done with )?this round(?: is done| ends)?))*`
const VERB = String.raw`(?:stop|pause|end|cancel|quit|exit|disable|(?:turn|switch) off)(?: running)?(?: the| this)?`
/** "until I'm back" after a stop still means now. */
const STOP_END = `${ROUND}(?: (?:untill?|till) (?:i|i'm|we|tomorrow|later|told|further notice)\\b(?: \\S+){0,6})?$`
const STOP = new RegExp(`^${POLITE}(?:${VERB} (goal|autopilot|timer)|(?:(?:turn|switch) )?(?:the )?(goal|autopilot|timer) off)${STOP_END}`)
const STOP_AND = new RegExp(`^${POLITE}(?:${VERB} autopilot|(?:(?:turn|switch) )?(?:the )?autopilot off)${ROUND} (?:and|then) (?!(?:goal|timer|turn (?:mode|loop)|proactive|on)\\b)`)
/** A whole message that only says stop. */
const STOP_BARE = new RegExp(`^${POLITE}(?:stop|pause|end|quit|(?:turn|switch) (?:it )?off)(?: (?:it|this|the loop|the run|working|running|everything))*${STOP_END}`)
const words = (t: string) => t.replace(/[^\w'/]+/g, ' ').trim()
const IF = '(?:if|when(?:ever)?|once(?! again)|after(?! all)|as soon as|the moment)'
/** A condition on the clauses after it: "when it is done, stop autopilot", not "it breaks when zoomed, stop autopilot". */
const COND = new RegExp(`^${POLITE}(?:only )?${IF}\\b(?! you can$)|\\b(?:and|but|only) ${IF}\\b|\\b(?:untill?|till|unless)\\b`)
const IF_NEXT = new RegExp(`^(?:but )?(?:(?:only )?(?:${IF}|unless)|not (?:yet|now|untill?|before))\\b(?! (?:you finish )?(?:this|the) round)`)
const TIMED = /\d ?[mhd]\b|\b(?:min(?:ute)?|hour|hr|day|week)s?\b/
const QUOTED = /```[\s\S]*?```|"[^"\n]*"|\u201c[^\u201d\n]*\u201d|`[^`\n]*`|^[ \t]*[-*>\u2022][ \t].*$/gm
const TOLD = /(?:\(|\b(?:says?|reads?|type[sd]?|typing|called|named|label(?:l?ed)?|phrases?|words?|texts?|examples?|cases|bug|issue|button|message|prompt|command):)\s*(?=[^,:()\n]*autopilot)/g
/** Without the stops that are only talked about: quoted, in a list, or after "the button says:". A line that goes on is a clause of its sentence. */
const spoken = (t: string) => t.replace(QUOTED, ' x ').replace(/[ \t]+/g, ' ').replace(TOLD, ' x ').replace(/(?<![.!?;\n] ?)\n(?!\s*\n)/g, ', ')
export function stopped(text: string): LoopMode | undefined {
  const t = plain(text), all = STOP.exec(words(t))
  if (all) return (all[1] ?? all[2]) as LoopMode
  const lines = sentences(spoken(t))
  for (const [n, s] of lines.entries()) {
    const parts = s.split(/[,:()]|\s-\s/).map(words)
    const i = parts.findIndex(p => STOP.test(p) || STOP_AND.test(p)), first = parts.slice(0, i)
    if (i < 0 || first.some(p => COND.test(p)) || IF_NEXT.test(parts[i + 1] ?? '')) continue
    const timed = i === 0 ? TIMED.test(lines[n - 1] ?? '') : first.some(p => TIMED.test(p))
    if (timed && /^then\b/.test(parts[i])) continue
    const m = STOP.exec(parts[i])
    return (m?.[1] ?? m?.[2] ?? 'autopilot') as LoopMode
  }
}

/** A loop named outright: "timer mode", "use a timer", "goal loop", "on autopilot", "switch to proactive". In-turn talk ("in turn") is not a pick. */
const NAMED = /\b(?:(goal|autopilot|timer|proactive)\s+(?:mode|loop)|(?:use|on|with|start|switch\s+(?:from\s+\w+\s+(?:(?:mode|loop)\s+)?)?to|turn\s+on|set|run\s+(?:it\s+|this\s+)?(?:on|in))\s+(?:an?\s+|the\s+)?(goal|autopilot|timer|proactive)(?:\s+(?:mode|loop))?|run(?:ning)?\s+(?:the\s+)?(autopilot))\b/i

/** The hints say to write it to get one answer, so it wins over another mode named before it. */
const TURN = /(?<!\b(?:from|of|than|not|no|leave|end|stop|(?:don'?t|not|never)\s+\w+)\s+(?:the\s+)?)\b(turn)\s+(?:mode|loop)\b(?!\s+(?:buttons?|labels?|text|copy|descriptions?|hints?|tooltip|page|row|option|switch|tab|card|is|has|does|doesn'?t|shows?|should)\b)/i

/** The mode Kenneth named in the text, if any, and the words that named it. */
export function namedLoop(text: string): { mode: LoopMode; hit: string } | undefined {
  const t = wanted(text), m = TURN.exec(t) ?? NAMED.exec(t)
  if (m) return { mode: (m[1] ?? m[2] ?? m[3]).toLowerCase() as LoopMode, hit: m[0].toLowerCase() }
  return /\bautopilot\b/i.test(t) && runTime(t) ? { mode: 'autopilot', hit: 'autopilot' } : undefined
}
// "while I'm asleep", "once you're done": they say when, so what follows still reads as a request.
const ASIDE = /\b(?:while|when|if|once|after|until|till|as\s+soon\s+as)\s+(?:i|you|we|it|that|this|everything|all)(?!\s+(?!(?:am|is|are|go(?:es)?|get|finish(?:es)?|away|asleep|sleep(?:ing)?|out|gone|off|offline|busy|done|ready|merged|complete|at|back)\b)\w)(?:'m|'s|'re|\s+am|\s+is|\s+are|\s+go(?:es)?(?:\s+to)?|\s+get|\s+finish(?:es)?(?:\s+(?:that|this|it))?)?\s*(?:\s(?:away|asleep|sleep(?:ing)?|bed|out|gone|off|offline|busy|done|finished|ready|merged|complete|at\s+\w+|home|building|running|back))?(?=[\s,.]|$)/g
/** Words that make the rest of the clause about autopilot, not a request for it. */
const TALK = /\b(?:when(?:ever)?|if|while|once|until|till|unless|how|why|what|which|where|who|whether|that|because|since|about|every\s?time|each\s+time|mention\w*|sa(?:y|ys|id|ying)|typ(?:e|es|ed|ing)|writ(?:e|es|ing)|wrote|tell|told|refer\w*|call(?:s|ed)|instead\s+of|rather\s+than|not|never|without|don'?t|doesn'?t|didn'?t|no|before|stop(?:s|ped|ping)?|end(?:s|ed|ing)?|cancel|was|were|did|had|yesterday|last\s+(?:night|time|week)|make\s+sure|ensure)\b/
const NOUN = String.raw`(?:\s+(?:the|an?|our|my|your|its|new|full))*\s*$`
/** Work on the feature: "a button to run", "the bugs in", "changes to", "the docs on", "let users start", "make the page start". */
const PART = new RegExp([
  String.raw`\b(?!(?:you|claude|it|this|that|chat|agents?|want|like|love|need|going|have|got|ready|free|able|ahead|now|then|and|time|try|continue|ok|okay|please)\b)[\w'-]+\s+to\s+(?:run|start|launch|enable|activate|use|turn\s+on|switch\s+on|kick\s+off|set|enter)${NOUN}`,
  String.raw`\b(?:bugs?|issues?|problems?|errors?|crash(?:es)?|glitch(?:es)?|lag)\s+(?:in|with|to|from|of)${NOUN}`,
  String.raw`\b(?:changes|updates|fixes|edits|improvements|tweaks|additions|access|links?)\s+to${NOUN}`,
  String.raw`\b(?:docs?|documentation|readme|guide|article|tutorial|tooltip|help|info|details)\s+(?:on|in|with)${NOUN}`,
  String.raw`\b(?:users?|people|someone|anyone|everyone|they)\s+(?:(?:can|could|to|who|will)\s+)*(?:run|start|use|launch|enable|turn\s+on|switch\s+on|try)${NOUN}`,
  String.raw`\bway\s+(?:we|you|i|it|to|claude)\b.*$`,
  String.raw`\b(?:support|options?|buttons?|toggle|shortcut|setting|command|menu|link)\s+(?:for|that|which)\b.*$`,
  String.raw`\b(?:lets?\s+(?:you|them)|able\s+to|(?:button|page|switch|menu|link|card|screen)\s+(?:can|should)?)\s*\b(?:run|start|use|launch|enable|turn\s+on|switch\s+on)${NOUN}`,
  String.raw`\b(?:make|let|have)\s+(?:the|an?|our|my|every|each)\s(?!chat\b).*\b(?:run|start|launch|enable|turn\s+on)${NOUN}`,
].join('|'))
/** What may stand right before the name in a request: "run autopilot", "on autopilot", "a 3 hour autopilot". */
const LINK = /(?:^|\s)(?:on|in|with|via|using|use|into|to|run|running|start|starting|launch|enable|activate|enter|try|do|want|need|like|go|going|turn\s+on|switch\s+on|kick\s+off|set|extend|full|nonstop|non-stop|\d+(?:\.\d+)?[\s-]?(?:hours?|hrs?|h|days?|minutes?|mins?|m)|long|overnight|and|then|please|now|just|ok|okay|lets|let's|it|this|a|an|working|\d+(?:am|pm))$/
const ASK_VERB = String.raw`(?:run(?:ning)?|us(?:e|ing)|start(?:ing)?|turn|switch|put|set|go(?:ing)?|do|keep|enable|activate|work(?:ing)?|launch|kick|continue|leave|let|try|fix|improve|build|polish|clean|refactor|audit|test|finish|redesign|review|research|make|want|need|add|update|check|handle|move|give|be|enter)`
/** An order: it starts the clause, or follows "please", "then", "I want you to". */
const ORDER = new RegExp(`(?:^|\\b(?:and|then|please|just|also|now|so|but|ok|okay|yes|yeah|sure|hey|alright|to|you|lets|let's|i|we|i'd|i'll|we'll|gonna)\\s+)(?:would\\s+|mind\\s+)?${ASK_VERB}\\b(?:\\s+[\\w'/.&%+-]+){0,14}?\\s*$`)
const LAST_ORDER = new RegExp(`\\b(?:and\\s+then|and|then|so|but)\\s+(?=${ASK_VERB}\\b)`)
const OPENER = /^(?:(?:(?:can|could|would|will)\s+you|and|then|also|now|please|pls|ok|okay|so|just|yes|lets|let's|on|in|with|a|an|full|nonstop|non-stop|for|\d+(?:\.\d+)?[\s-]?(?:hours?|hrs?|h|days?|minutes?|mins?)?|hours?|long|overnight|hey|hi|claude|thanks|this|it|all)\b\s*)*$/
/** "autopilot in New chat is broken": the name is what the sentence is about. */
const SUBJECT = /^(?:\s+(?!(?:and|then|please|to|until|till|while|so|but|because|before\s+i|for\s+(?:\d|an?\b|the\s+(?:next|whole|rest)))\b)[\w'/.-]+){0,7}?\s+(?:is|are|was|were|isn'?t|aren'?t|wasn'?t|does|doesn'?t|did|didn'?t|should(?!\s+(?:run|work|go|keep)\b)|shouldn'?t|would|could|can'?t|cannot|won'?t|will|has|have|had|never|always|still|sometimes|keeps?|needs?|gets?|got|shows?|starts?|ends?|ended|stops?|breaks?|broke|fails?|failed|crash(?:es|ed)?|cuts?|leaves?|makes?|made|says?|asks?|picks?|goes|went|feels?|looks?|seems?|works?|takes?|took|ran|finished|started|did)\b/
/** "as the name in the menu", "before it stops", ", its switch is broken", "what is wrong with it": the rest is about the feature. */
const REST = /^\s+as\s+(?:the|an?)\s+(?:\w+\s+)?(?:name|label|title|word|text|example|default|option|tag|icon)\b|\b(?:before|when|if|after|once)\s+it\s+(?:stops?|ends?|starts?|finishes|is\s+turned|gets)\b|^[^.!?]{0,40}[,;:]\s*(?:its\s|it'?s\s+(?:broken|slow|wrong|not|too|buggy|confusing)|it\s+(?:is|does|doesn'?t|never|keeps|stops|shows|should)\b)|\b(?:wrong|broken|problems?|issues?|bugs?)\s+(?:with|in|about)\s+it\b/
const TO_TALK = /^\s+to\s+(?!\d|(?:run|work|go|keep|fix|improve|do|continue|build|polish|clean|finish|handle|make|test|check|audit|review|adjust|update|add|redesign|refactor|research|get|find|ship)\b)/
/** Whether the autopilot at i in one lower-case sentence is asked for. */
function asksAt(s: string, i: number): boolean {
  const cut = (t: string) => t.replace(ASIDE, ',').split(/[,;:()]|\s[-\u2013\u2014]\s/)
  const clause = cut(s.slice(Math.max(0, i - 300), i)).at(-1)!.trimStart()
  // The last order of a clause counts, unless a "when" or "make sure" leads them all.
  const before = /^(?:when|if|whenever|once|how|why|make\s+sure|that)\b/.test(clause) ? clause : clause.split(LAST_ORDER).at(-1)!, after = s.slice(i + 9, i + 300).split(/[,;:()]|\s[-\u2013\u2014]\s/)[0]
  if (SUBJECT.test(after) || TO_TALK.test(after) || REST.test(s.slice(i + 9, i + 300))) return false
  // "With autopilot on, the timer fires", "running autopilot twice corrupts the log".
  if ((before.trim() === 'with' && /^\s+on\s*$/.test(after) && !new RegExp(`^\\s+on\\s*,\\s*(?:please\\s+)?${ASK_VERB}\\b`).test(s.slice(i + 9, i + 60))) || (/^(?:running|starting|using|switching\s+to|turning\s+on)\s*$/.test(before) && /\b\w{3,}s\s+(?:the|an?|my|our|it|its|me|no|nothing)\b/.test(after))) return false
  if (OPENER.test(before)) return true
  const the = before.replace(/\s*\bthe\s*$/, ''), order = ORDER.exec(before)
  if (!order || !LINK.test(the.trimEnd())) return false
  // "fix the autopilot" is work on it, "run the autopilot" is a request.
  if (the !== before && !/\b(?:run|start|use|launch|enable|activate|turn\s+on|on)\s*$/.test(the)) return false
  return !PART.test(before) && !TALK.test(before.replace(/\b(?:don'?t|do\s+not)\s+(?:stop|ask|wait)\b/g, ''))
}
/** The text without an autopilot nobody asks for: "don't use autopilot", "the autopilot button", "when autopilot ends", "how long can autopilot run?". */
export function wanted(text: string): string {
  if (!/auto[\s-]?pilot/i.test(text)) return text
  text = text.replace(/[^\S\n]{2,}/g, ' ')
  // Quoted words are someone's example, unless the quote is the whole message.
  const said = text.replace(/["\u201c`][^"\u201c\u201d`\n]*auto[\s-]?pilot[^"\u201c\u201d`\n]*["\u201d`]/gi, m => (text.trim().length > m.length + 3 ? 'it' : m))
  return said.replace(/\bauto[\s-]?pilot\b/gi, 'autopilot').replace(/\u2019/g, "'").replace(/([.!?;])\s+/g, '$1\n').split('\n').map(s => {
    if (!sentences(s.toLowerCase()).length) return ''
    const low = s.toLowerCase(), names = new Set([...low.matchAll(NAME)].map(m => m.index))
    return s.replace(/\bautopilot\b/gi, (m, i: number) => (names.has(i) && asksAt(low, i) ? m : ''))
  }).join('\n')
}

// First match wins: a schedule beats a check-back, which beats a keep-going word.
const RULES: Array<[LoopMode, RegExp, string]> = [
  ['proactive', /\b(every\s+(weekday|morning|evening|night|day|week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)s?|each\s+(morning|day|week|weekday)|(daily|nightly|weekly|monthly)\s+(runs?|checks?|reports?|digests?|summar(y|ies)|jobs?|sweeps?|scans?|backups?)|((run|check|send|post|report)\w*|back\s?up|back\s+(it|this|them)\s+up)\s+(it\s+|this\s+|them\s+)?(daily|nightly|weekly|monthly)|at\s+\d{1,2}(:\d\d)?\s*(am|pm)|(a|cloud)\s+routine|on\s+a\s+schedule|cron|when(ever)?\s+(a|an)\s+(new\s+)?(pr|pull request|issue)\s+(opens|comes in|is opened)|on\s+(each|every)\s+(push|pr|pull request|issue|release)|(my|the)\s+mac\s+(is\s+)?off)\b/i, 'it runs on a schedule or an event'],
  ['timer', /\b(check\s+back|keep\s+(an\s+eye|checking|watching)|monitor|poll(ing)?|watch\s+(the|for|it)|every\s+\d+\s*(m|min|mins|minutes?|h|hrs?|hours?)|every\s+(few|couple\s+of)\s+(minutes|hours)|every\s+(half\s+)?hour|hourly|remind\s+me|re-?iterat\w*|keep\s+(repeating|re-?running|looping)|repeatedly|on\s+repeat|over\s+and\s+over|periodically|every\s+so\s+often)\b/i, 'it asks to repeat or check back'],
  ['autopilot', /\bautopilot\b|\bhands[-\s]?off\b|(?:^|[.,;:!]\s*|\b(?:and|then|to|please|just|you|lets|let's)\s+)(?:work|run|go|keep|continue|improve|do|let\s+(?:it|claude))\b[^.,;:!?]{0,80}\b(?:on\s+(?:its|your)\s+own|without\s+me)\b(?!\s+\w+ing)|\bwhile i(?:'m| am) (?:away|asleep|out)\b/i, 'it asks to run on its own'],
  ['goal', /\b(until|till|keep\s+going|don'?t\s+stop|do\s+not\s+stop|run\s+indefinitely|no\s+matter\s+how\s+long|(crash|bug|error)[-\s]?free|zero\s+(issues|errors|bugs|warnings|lag)|all\s+(the\s+)?tests\s+pass|end\s+to\s+end)\b/i, 'it asks to keep going'],
]

/** "every 2 hours" as the nearest Timer interval; 30 min when the text names none. */
export function everyOf(text: string): Every {
  const m = /\bevery\s+(\d+)\s*(m|min|mins|minutes?|h|hrs?|hours?)\b/i.exec(text)
  const min = m ? Number(m[1]) * (/^h/i.test(m[2]) ? 60 : 1) : /\bhourly\b|\bevery\s+hour\b/i.test(text) ? 60 : 30
  return EVERY.reduce((a, b) => (Math.abs(b - min) < Math.abs(a - min) ? b : a))
}

/** about: the message talks about autopilot and does not ask for it. */
export type AutoLoop = { mode: LoopMode; rule: LoopMode; why: string; everyMin?: Every; about?: true }

/** Words that may ask for a loop: Start waits longer for the model's read of these. */
export const mayLoop = (text: string) => /auto[\s-]?pilot|\b(?:timer|goal|loop|until|till?|every|each|daily|nightly|hourly|weekly|schedule|routine|own|alone|yourself|without|autonom\w*|unattended|away|sleep\w*|asleep|nap|bed|gym|dinner|tonight|overnight|morning|evening|afternoon|hours?|hrs?|keep|dont|don'?t|non-?stop|indefinite\w*|monitor|watch|when(?:ever)?)\b/i.test(text)

const READ: Record<LoopMode, string> = {
  turn: 'it reads as one task', goal: 'it asks to keep going until something is done', autopilot: 'it asks to work alone while you are away',
  timer: 'it asks to repeat or check back', proactive: 'it runs on a schedule or an event',
}

/** The whole message orders a run for a time, as in "run autopilot for 8 hours": Tidy's read does not undo it.
 * One word more is Tidy's call: "run autopilot for 3 hours in New chat has a typo" talks about it. */
const RUN_NOW = new RegExp(`^\\W*${POLITE}(?:i(?:'d like| want| need) (?:you )?to )?(?:run|start|go|use|do|turn on|switch on)\\s+(?:it\\s+|this\\s+)?(?:on\\s+|an?\\s+|the\\s+)?autopilot\\s+(?:for\\s+)?(?:about\\s+|the next\\s+)?\\d[\\d.]*\\s*(?:hours?|hrs?|h|minutes?|mins?|days?)(?:\\s+(?:now|please|pls))?[.!\\s]*$`)

/** Auto: read (the model's, from Tidy) when there is one, else the rule pick from the words; for a plain task the learned table (kind loop, per task label) may know better. */
export function autoLoop(text: string, task: string, stats: Stats = {}, settings: SmartSettings = {}, read?: LoopMode): AutoLoop {
  // A named mode beats the word rules and the learned table.
  const named = namedLoop(text)
  if (named?.mode === 'autopilot' && RUN_NOW.test(plain(text))) return { mode: 'autopilot', rule: 'autopilot', why: `you named it ("${named.hit}")` }
  if (read && read !== 'turn' && named?.mode !== 'turn') return { mode: read, rule: read, why: READ[read], ...(read === 'timer' ? { everyMin: everyOf(text) } : {}) }
  if (named && (read !== 'turn' || named.mode === 'turn')) return { mode: named.mode, rule: named.mode, why: `you named it ("${named.hit}")`, ...(named.mode === 'timer' ? { everyMin: everyOf(text) } : {}) }
  let rule: LoopMode = 'turn', why = 'nothing asks to repeat, keep going or run on a schedule'
  if (read) why = READ.turn
  else for (const [mode, re, what] of RULES) {
    const hit = re.exec(mode === 'autopilot' ? wanted(text) : text)
    if (hit) { rule = mode; why = `${what} ("${hit[0].toLowerCase()}")`; break }
  }
  const tune = tuneOf(settings, 'loop'), base = (tune.rules[task] as LoopMode | undefined) ?? rule, pickedRule = tune.mode === 'off' ? rule : base
  const mentions = rule === 'turn' && /auto[\s-]?pilot/i.test(text), about = mentions && !named
  const s = tune.mode === 'learn' && !mentions ? smartPick('loop', task, base, LOOP_MODES, stats, tune) : { pick: base }
  // Learning never sends a chat off on its own.
  const alone = s.pick !== base && (s.pick === 'autopilot' || s.pick === 'proactive')
  const mode = (tune.mode === 'off' ? rule : alone ? base : s.pick) as LoopMode
  if (mode === 'turn' && about) return { mode, rule: pickedRule, why: 'it talks about autopilot and does not ask for it', about: true }
  return { mode, rule: pickedRule, why: s.why && !alone ? `learned override, ${s.why.slice(8).trim()}` : tune.mode === 'fixed' && tune.rules[task] ? `your rule for ${task}` : why, ...(mode === 'timer' ? { everyMin: everyOf(text) } : {}) }
}

/** What a chat start sends for Auto's pick; Turn and Proactive need no hub-loop. */
export const pickOf = (a: Pick<AutoLoop, 'mode' | 'everyMin'>, text: string): LoopPick | undefined =>
  a.mode === 'goal' ? { mode: 'goal' } : a.mode === 'timer' ? { mode: 'timer', everyMin: a.everyMin ?? everyOf(text), text: text.trim().slice(0, 500) } : a.mode === 'autopilot' ? { mode: 'autopilot', ...(runTime(text) ?? { hours: AUTOPILOT_DEFAULT }) } : undefined

/** While autopilot runs, another loop needs a plain request: "switch to timer mode", not "work on the timer". */
const SWITCH = new RegExp(`\\b(?:switch|change|go|move|back)\\s+(?:(?:it|this|back)\\s+)*to\\s+(?:an?\\s+|the\\s+)?(?:turn|goal|timer)(?:\\s+(?:mode|loop))?(?=$|[\\s,.!]+(?:$|every|mode|now|please|and|instead|until))|^${POLITE}(?:use |put (?:it|this) (?:on|in) )?(?:an? )?(?:turn|goal|timer) (?:mode|loop)\\b(?! (?:is|are|does|doesn't|should|shows|has|on|in)\\b)`)

/** A loop named in a message to a running chat, active the one it runs now: the hub-loop to send with it. Proactive needs a new chat, so it is not one. */
export function namedPick(text: string, active: LoopMode = 'turn'): LoopPick | undefined {
  if (active === 'autopilot' && STOP_BARE.test(words(plain(text)))) return { mode: 'autopilot', stop: true }
  const off = stopped(text)
  if (off) return off !== active ? undefined : off === 'autopilot' ? { mode: 'autopilot', stop: true } : { mode: 'turn' }
  const n = namedLoop(text)
  if (active === 'autopilot' && (!n || n.mode === 'autopilot')) {
    const run = (n && runTime(text)) || runTime(text, undefined, true)
    return run ? { mode: 'autopilot', ...run } : undefined
  }
  if (!n || n.mode === 'proactive' || (active === 'autopilot' && !SWITCH.test(plain(text).trim()))) return undefined
  return n.mode === 'turn' ? { mode: 'turn' } : pickOf({ mode: n.mode }, text)
}

/** What New chat sends so Smart select can learn: Auto's pick, and the mode Kenneth chose by hand when it differs. */
export type SmartLoop = { task: string; pick: LoopMode; why: string; final?: LoopMode }
export const isSmartLoop = (v: unknown): v is SmartLoop => {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return typeof o.task === 'string' && o.task.length <= 40 && LOOP_MODES.includes(o.pick as LoopMode) && typeof o.why === 'string' && o.why.length <= 300
    && (o.final === undefined || LOOP_MODES.includes(o.final as LoopMode))
}
