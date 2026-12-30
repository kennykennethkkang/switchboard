/**
 * What loads this computer: the commands chats run now, by kind and chat, those of the last hour, and the processor's hour.
 * Pure, so the tests drive it with fake ps output; mac-load-sampler.ts looks and Live draws (web/lib/mac-load.ts).
 */
import { isTestCommand } from './progress'
import { redact, SERVER } from './stuck'
import type { ChatProgress, ChatRow, JobKind, LoadJob, LoadPart, LoadPoint, MacLoad, PastJob } from './types'

export const SAMPLE_MS = 15_000, IDLE_MS = 60_000, GAP_MS = 3 * 60_000
const POINT_MS = 30_000, HOUR_MS = 3_600_000, PAST_MAX = 60, USUAL_MAX = 200, SLACK_MS = 3000

/** One process. sec: processor seconds of its own; kids: those of its ended children (macOS), 0 when unknown. rss in bytes, start in ms. */
export type Row = { pid: number; ppid: number; uid: number; rss: number; sec: number; kids: number; start: number; command: string }

/** ps time: [[dd-]hh:]mm:ss[.cc], in seconds. */
const clock = (s: string) => {
  const [d, rest] = s.includes('-') ? s.split('-') : ['0', s]
  return Number(d) * 86400 + rest.split(':').reduce((t, x) => t * 60 + Number(x), 0)
}
/** `LC_ALL=C TZ=UTC ps -A -o pid=,ppid=,uid=,rss=,time=,lstart=,command=`. lstart, not etime: a start worked out from a late clock moves, and every process then looks new. */
export const parseRows = (out: string): Row[] => out.split('\n').flatMap(line => {
  const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+([\d:.-]+)\s+(\w+ \w+ +\d+ [\d:]+ \d{4})\s+(.*)$/.exec(line)
  return m ? [{ pid: +m[1], ppid: +m[2], uid: +m[3], rss: +m[4] * 1024, sec: clock(m[5]), kids: 0, start: Date.parse(`${m[6]} UTC`), command: m[7] }] : []
})

/** Adds what the children read brought (pid, own seconds, ended children's seconds). One asked for and not answered ended since ps. */
export const withKids = (rows: Row[], asked: Set<number>, read: Map<number, [number, number]>): Row[] =>
  rows.flatMap(r => {
    const x = read.get(r.pid)
    return x ? [{ ...r, sec: x[0], kids: x[1] }] : asked.has(r.pid) ? [] : [r]
  })

const same = (a: Row | undefined, b: Row | undefined) => !!a && !!b && Math.abs(a.start - b.start) <= SLACK_MS

/** Processor seconds each process used since the last look. quick: by children that started and ended in between. */
export function usedSince(was: Row[], rows: Row[]): Map<number, { own: number; quick: number }> {
  const before = new Map(was.map(r => [r.pid, r])), now = new Map(rows.map(r => [r.pid, r])), counted = new Map<number, number>()
  // A child that ended adds its whole life to its parent; the part before the last look was counted then.
  for (const r of was) if (!same(r, now.get(r.pid))) {
    let up = before.get(r.ppid)
    for (let n = 0; up && !same(up, now.get(up.pid)) && n < 64; n++) up = before.get(up.ppid)
    if (up) counted.set(up.pid, (counted.get(up.pid) ?? 0) + r.sec + r.kids)
  }
  return new Map(rows.map(r => {
    const old = before.get(r.pid), o = same(old, r) ? old : undefined
    return [r.pid, { own: Math.max(0, r.sec - (o?.sec ?? 0)), quick: Math.max(0, r.kids - (o?.kids ?? 0) - (counted.get(r.pid) ?? 0)) }]
  }))
}

const SHELL = /^-?(?:\/\S*\/)?(?:zsh|bash|sh|dash|fish|login)(?:\s|$)/, OPEN_SHELL = /^-?(?:\/\S*\/)?(?:zsh|bash|sh|fish|login)(?:\s+-[il]+)*\s*$|^login\b/
const EDITOR = /Visual Studio Code|Code Helper|Code - Insiders|Cursor|Windsurf|Antigravity|VSCodium/
const SYSTEM = /^\(|^(?:\/System\/|\/usr\/(?!local\/)|\/sbin\/|\/Library\/(?:Apple|SystemExtensions)\/)/
const AI = /^(?:\S*\/)?(?:node\s+(?:\S*\/)?)?(?:claude|codex)(?:\.js)?(?:\s|$)/
const INTERPRETER = /^(?:node|bun|deno|python[\d.]*|Python|ruby|java|tsx|npx|bunx|uvx?)$/
const TESTS = /^(?:vitest|jest|mocha|ava|pytest|py\.test|xctest)$/, CHECKS = /^(?:tsc|vue-tsc|eslint|biome|prettier|mypy|ruff|svelte-check|knip|golangci-lint)$/
const BUILDS = /^(?:esbuild|webpack|rollup|tsup|xcodebuild|swift-frontend|swiftc|clang|rustc|vsce|gradle)$/
const base = (s: string) => s.slice(Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')) + 1)

/** The program, the script an interpreter runs, and the words after it. */
function words(command: string): { names: string[]; line: string } {
  const [first = '', ...rest] = command.trim().split(/\s+/, 40), prog = base(first)
  const at = INTERPRETER.test(prog) ? rest.findIndex(w => !w.startsWith('-')) : -1
  if (at < 0) return { names: [prog], line: [prog, ...rest.slice(0, 7)].join(' ') }
  const script = base(rest[at]).replace(/\.(?:[cm]?js|py)$/, '')
  return { names: [prog, script], line: [script, ...rest.slice(at + 1, at + 8)].join(' ') }
}

// Some command lines carry 200 KB of JSON, and the test regexes slow down with the square of a word's length.
const trimmed = (s: string) => s.slice(0, 4000).replace(/\S{300,}/g, w => w.slice(0, 300))
/** What one process is by its own command line; undefined when nothing says. */
export function kindOf(whole: string): JobKind | undefined {
  const command = trimmed(whole)
  if (AI.test(command) || SHELL.test(command) || /crashpad|esbuild\S* --service/.test(command.slice(0, 600))) return undefined
  if (/^\S*(?:ms-playwright|chrome-headless-shell|agent-browser)|^[^-]*Chrome for Testing/.test(command)) return 'browser'
  const { names, line } = words(command), any = (re: RegExp) => names.some(n => re.test(n))
  if ((/^(?:node|tsx|bun)$/.test(names[0]) && /\s--test(?:[\s=-]|$)/.test(command)) || any(TESTS) || isTestCommand(line) || /^playwright test\b/.test(line)) return 'test'
  if (/firestore-emulator|\bemulators:\w+|^\S*qemu-system|\/CoreSimulator\//.test(command.slice(0, 600))) return 'emulator'
  if (/^(?:vite|next|cargo|swift|astro|nuxt|go) build\b/.test(line) || any(BUILDS)) return 'build'
  if (any(CHECKS)) return 'check'
  if (any(/^(?:vite|next-server)$/) || SERVER.test(line)) return 'server'
  if (any(/^(?:ollama|llama-server|ollama_llama_server)$/)) return 'model'
}
// A test run that starts a browser, a server and esbuild is a test run.
const ORDER: JobKind[] = ['test', 'emulator', 'build', 'server', 'check', 'browser', 'model', 'other']

const FOLDER_FLAG = /^(?:--dir|-C|--prefix|--cwd)$/
/** The command a chat's shell was given, out of Claude Code's wrapper. */
const given = (command: string) => {
  const a = command.indexOf("eval '"), b = command.lastIndexOf("' < /dev/null")
  const text = a >= 0 ? command.slice(a + 6, b > a ? b : undefined) : command.replace(/^\S+\s+(?:-\w+\s+)*-\w*c\s+/, '')
  return text.replaceAll("'\"'\"'", "'").replace(/\\012/g, '\n')
}
/** Where the quote, bracket or here-document that opens at i ends: its last character, or the end of the text. */
function closes(text: string, i: number, deep = 0): number {
  if (deep > 40) return text.length
  const c = text[i], ansi = c === '$'
  if (c === "'") { const to = text.indexOf("'", i + 1); return to < 0 ? text.length : to }
  if (c === '<') {
    const m = /^<<-?[ \t]*(['"]?)([\w.-]+)\1/.exec(text.slice(i, i + 80)), from = text.indexOf('\n', i)
    if (!m || from < 0) return i + 1
    for (let at = from; at < text.length;) {
      const to = text.indexOf('\n', at + 1), stop = to < 0 ? text.length : to
      if (text.slice(at + 1, stop).trim() === m[2]) return stop - 1
      at = stop
    }
    return text.length
  }
  let open = 1
  for (let j = i + (ansi ? 2 : 1); j < text.length; j++) {
    const d = text[j]
    if (d === '\\') j++
    else if (d === (ansi ? "'" : c === '"' ? '"' : ')')) { if (!--open) return j }
    else if (ansi) continue
    else if (c === '(' && d === '(') open++
    else if (d === '$' && text[j + 1] === '(') j = closes(text, j + 1, deep + 1)
    else if (c === '(' && (d === "'" || d === '"' || (d === '<' && text[j + 1] === '<'))) j = closes(text, j, deep + 1)
  }
  return text.length
}

/** Shell text as commands of plain words, quotes closed up; here-documents, comments and lists of values are left out. Not a full shell parse. */
export function commands(text: string): string[][] {
  const out: string[][] = [[]], docs: string[] = []
  let word: string | undefined
  const end = () => { if (word !== undefined) out.at(-1)!.push(word); word = undefined }
  const next = () => { end(); if (out.at(-1)!.length) out.push([]) }
  for (let i = 0; i < text.length; i++) {
    const c = text[i], two = text.slice(i, i + 2)
    if (c === '\\') { if (text[++i] !== '\n') word = (word ?? '') + (text[i] ?? '') }
    else if (c === "'" || c === '"') { const to = closes(text, i), inside = text.slice(i + 1, to); word = (word ?? '') + (c === '"' ? inside.replace(/\\(["\\$`])/g, '$1') : inside); i = to }
    else if (two === "$'") { i = closes(text, i); word = (word ?? '') + '$' }
    else if (text.startsWith('$((', i)) { const to = text.indexOf('))', i); i = to < 0 ? text.length : to + 1; word = (word ?? '') + '$' }
    else if (c === '(' && /^\w+\+?=$/.test(word ?? '')) i = closes(text, i)
    // The name of a function: its body says what runs.
    else if (two === '()') { word = undefined; out[out.length - 1] = []; i++ }
    else if (c === '#' && word === undefined) { while (i + 1 < text.length && text[i + 1] !== '\n') i++ }
    else if (two === '<<' && text[i + 2] !== '<') {
      const m = /^<<-?[ \t]*(['"]?)([\w.-]+)\1/.exec(text.slice(i, i + 80))
      end()
      if (m) docs.push(m[2])
      i += (m?.[0].length ?? 2) - 1
    } else if (c === '\n') {
      next()
      for (const doc of docs.splice(0)) while (i < text.length) {
        const to = text.indexOf('\n', i + 1), stop = to < 0 ? text.length : to, line = text.slice(i + 1, stop)
        i = stop
        if (line.trim() === doc) break
      }
    } else if (c === '<' || c === '>') { if (!/^\d$/.test(word ?? '')) end(); word = (word ?? '') + c; if (text[i + 1] === '&') { word += '&'; i++ } }
    else if (/[;|&()`]/.test(c)) next()
    else if (/\s/.test(c)) end()
    else word = (word ?? '') + c
  }
  end()
  return out.filter(w => w.length)
}

const CODE = /^[\w.*][\w.*+-]{0,59}\.(?:[cm]?[jt]sx?|py|go|rs|rb|sh|swift|pl)$/, COUNT = /^(?:\d+(?:\.\d+)?[smh]?|(?:SIG)?(?:KILL|TERM|INT|HUP))$/
const LAUNCHER = /^(?:do|then|else|elif|if|while|until|time|!|\{|exec|npx|bunx|env|caffeinate|nice|nohup|command|g?timeout)$/
/** A command without what only starts or limits it: env settings, npx, timeout, a perl alarm or limiter script, the node of an installed tool. */
function bare(w: string[]): string[] {
  for (;;) {
    const [first = '', second = ''] = w, prog = base(first)
    let n = 0
    if (/^\w+=/.test(first)) { w = w.slice(1); continue }
    if (LAUNCHER.test(prog)) n = 1
    else if (/^(?:uv|poetry|pipenv|hatch)$/.test(prog) && second === 'run') n = 2
    else if (prog === 'perl' && /^-\w*e$/i.test(second) && /\b(?:exec|alarm|sleep)\b/.test(w[2] ?? '')) n = 3
    else if (prog === 'perl' && second.endsWith('.pl')) {
      const to = w.findIndex((x, i) => i > 1 && !COUNT.test(x) && !/^https?:/.test(x))
      return to > 2 && !w[to].startsWith('-') ? bare(w.slice(to)) : w
    } else if (/^python[\d.]*$/i.test(prog) && second === '-m') return w.slice(2)
    else if (prog === 'node') {
      const at = w.findIndex((x, i) => i > 0 && !x.startsWith('-')), script = w[at] ?? '', tool = script.includes('/tsx/dist/cli') ? 'tsx' : base(script).replace(/\.[cm]?js$/, '')
      return script.includes('/.bin/') || [TESTS, CHECKS, BUILDS, /^(?:tsx|vite|next|playwright|npm|pnpm|yarn|firebase)$/].some(re => re.test(tool)) ? [tool, ...w.slice(at + 1)] : w
    } else return w
    while (n < w.length && (w[n].startsWith('-') || COUNT.test(w[n]))) n++
    w = w.slice(n)
  }
}
/** The commands of a shell line that say what it does, those of a `sh -c` inside it too. */
const steps = (all: string[][]): string[][] => all.map(bare).flatMap(w => {
  const at = SHELL.test(w[0] ?? '') ? w.findIndex(x => /^-\w*c$/.test(x)) : -1
  return at > 0 && w[at + 1] ? commands(w[at + 1]).map(bare) : [w]
}).filter(w => w.length && !/^(?:cd|export|set|source|\.|for|done|fi|case|esac|echo|printf|sleep|wait|kill|rm|mkdir|true|trap|local|return|exit|\}|\[+)$/.test(w[0]))

const SUB = /^(?:run|exec|test|build|dev|start|serve|watch|preview|check|typecheck|type-check|lint|format|compile|bundle|package|ci|install|unit|e2e|compose|up|clippy|bench|deploy|generate|migrate|emulators:\w{1,12})$/
/** A command as the page and the phone may show it: the program, a known subcommand or package script, and script files. Everything else could be a key, a link or a prompt. */
export function shortName(step: string | string[]): string {
  const [first = '', ...rest] = bare(typeof step === 'string' ? trimmed(step).trim().split(/\s+/) : step), prog = base(first), out = [prog]
  if (!/^[\w.@][\w.@+-]{0,31}$/.test(prog) || /@.*\./.test(prog)) return ''
  const scripts = /^(?:npm|pnpm|yarn|bun)$/.test(prog)
  let flag = false
  for (const w of rest.slice(0, 60)) {
    if (/^\d?[<>]/.test(w) || out.length > 3) break
    const value = flag, file = base(w)
    flag = w.startsWith('-') && w !== '--' && w !== '--test'
    const script = scripts && !value && (out.length === 1 || /^(?:run|exec|dlx)$/.test(out.at(-1)!)) && /^[a-z][\w:.-]{0,31}$/i.test(w)
    if (w === '--test' || script || SUB.test(w) || (CODE.test(file) && !/:\/\/|\bconfig\b/.test(w))) out.push(file)
  }
  return redact(out.join(' ')).slice(0, 48)
}

const HINT: Partial<Record<JobKind, RegExp>> = {
  test: /\btest\b/,
  check: /typecheck|\btsc\b|lint|check/, build: /build|bundle|package|compile/, server: /\b(?:dev|serve|start|preview)\b/, emulator: /emulator|simulator/,
}
const READS = /^(?:ls|cat|command|grep|rg|sed|awk|git|diff|find|head|tail|wc|cp|mv|test|touch)$/
/** Name and folder of a job, from the shell line that started it, else from the process itself. */
export function describeJob(kind: JobKind, top: Pick<Row, 'command'>, members: Row[]): { name: string; where?: string } {
  const line = SHELL.test(top.command) ? commands(given(top.command).slice(0, 20_000)) : [], all = steps(line)
  const step = all.find(w => kindOf(w.join(' ')) === kind) ?? all.find(w => !READS.test(w[0]) && HINT[kind]?.test(w.join(' ').slice(0, 80)))
  const own = members.find(m => kindOf(m.command) === kind)
  const plain = /^(?:browser|other)$/.test(kind) ? all.filter(w => !kindOf(w.join(' ')) && (kind === 'other' || !READS.test(w[0]))) : []
  const script = plain.find(w => /^(?:node|python3?|agent-browser|tsx)$/.test(base(w[0]))) ?? plain[0]
  const name = step || script ? shortName((step ?? script)!) : kind === 'browser' ? (/^\S*\/agent-browser/.test(top.command) ? 'agent-browser' : 'Test browser') : kind === 'test' && !own ? 'Tests'
    : /\b(firestore|pubsub|datastore)-emulator\b/.test(own?.command.slice(0, 2000) ?? '') ? `${/(\w+)-emulator/.exec(own!.command)![1]} emulator` : shortName(own?.command ?? all[0] ?? (SHELL.test(top.command) ? '' : top.command))
  const flagged = step && /^(?:npm|pnpm|yarn|bun|make)$/.test(base(step[0])) ? step.find((_, i) => FOLDER_FLAG.test(step[i - 1] ?? '')) : undefined
  const dir = flagged ?? line.find(w => w[0] === 'cd')?.slice(1).find(w => !w.startsWith('-')), where = dir && redact(base(dir.replace(/\/+$/, ''))).slice(0, 60)
  return { name: name || (kind === 'other' ? 'command' : kind), ...(where && /^[\w@.][\w@. +-]*$/.test(where) ? { where } : {}) }
}

/** Playwright's WebKit runs its pages in helpers that launchd starts; each goes with the newest such browser from before it.
 * shortcut: a guess when two chats run WebKit at once; read the helper's responsible pid when that matters. */
const adopted = (rows: Row[]): Row[] => {
  const mains = rows.filter(r => /^\S*\/webkit-\d+\/Playwright\.app\//.test(r.command))
  return !mains.length ? rows : rows.map(r => {
    const at = r.ppid === 1 ? /^(\S*\/webkit-\d+\/)\S*\.xpc\//.exec(r.command)?.[1] : undefined
    const main = at && mains.filter(m => m.command.startsWith(at) && m.start <= r.start + SLACK_MS).sort((a, b) => b.start - a.start)[0]
    return main ? { ...r, ppid: main.pid } : r
  })
}

type Found = Omit<LoadJob, 'peak' | 'usualMs' | 'cpuSec'>
/** One look: the processor's cores in use, and the seconds between it and the last one turned into cores. */
export type Look = Pick<MacLoad, 'at' | 'busy' | 'load' | 'heat' | 'memFree' | 'swapUsed' | 'by' | 'chats' | 'names' | 'blind'> & { jobs: Found[] }
const round = (n: number) => Math.round(n * 100) / 100
const rounded = <K extends string>(o: Partial<Record<K, number>>) => Object.fromEntries(Object.entries<number | undefined>(o).map(([k, v]) => [k, round(v ?? 0)]).filter(([, v]) => v)) as Partial<Record<K, number>>

/** Sorts every process into a chat's job, a job of nobody's, or the rest. used: cores by process; jobs: the last look's. */
export function sortRows(listed: Row[], chats: Pick<ChatRow, 'pid' | 'sessionId' | 'name' | 'live'>[], used: Map<number, { own: number; quick: number }>, jobs: LoadJob[] = []): Pick<Look, 'jobs' | 'by' | 'chats' | 'names'> {
  const rows = adopted(listed), byPid = new Map(rows.map(r => [r.pid, r])), roots = new Map(chats.filter(c => c.live && c.pid > 0).map(c => [c.pid, c]))
  const groups = new Map<number, { top: Row; root?: number; members: Row[] }>(), by: Partial<Record<LoadPart, number>> = {}, perChat: Record<string, number> = {}, names: Record<string, string> = {}
  const of = (r: Row) => used.get(r.pid) ?? { own: 0, quick: 0 }, all = (r: Row) => of(r).own + of(r).quick
  const add = (k: LoadPart, n: number, root?: number) => {
    by[k] = (by[k] ?? 0) + n
    const c = root === undefined ? undefined : roots.get(root)
    if (c) { perChat[c.sessionId] = (perChat[c.sessionId] ?? 0) + n; if (c.name) names[c.sessionId] = c.name }
  }
  for (const r of rows) {
    if (roots.has(r.pid)) { add('ai', of(r).own, r.pid); add('quick', of(r).quick, r.pid); continue }
    let top = r, root: number | undefined
    for (let up = byPid.get(r.ppid), n = 0; up && up.pid > 1 && n < 64; up = byPid.get(up.ppid), n++) {
      if (roots.has(up.pid)) { root = up.pid; break }
      // Outside a chat a job starts below the terminal or the editor.
      if (OPEN_SHELL.test(up.command) || EDITOR.test(up.command.slice(0, 200))) break
      top = up
    }
    const g = groups.get(top.pid) ?? { top, members: [] }
    if (root !== undefined) g.root = root
    g.members.push(r)
    groups.set(top.pid, g)
  }
  const found: Found[] = []
  for (const { top, root, members } of groups.values()) {
    const cores = members.reduce((n, m) => n + all(m), 0), shell = root !== undefined && SHELL.test(top.command)
    const old = jobs.find(j => j.pid === top.pid && Math.abs(j.startedAt - top.start) <= SLACK_MS)
    const kinds = new Set(members.map(m => kindOf(m.command))).add(old?.kind)
    let kind = ORDER.find(k => kinds.has(k))
    // A chat's plain command is listed once it works the processor, a loaded model only while it answers.
    if (!kind && shell && cores >= 0.15) kind = 'other'
    if (!kind || (kind === 'model' && cores < 0.1)) {
      for (const m of members) add(root !== undefined ? (shell ? 'quick' : 'ai') : kind ?? restOf(m), all(m), root)
      continue
    }
    add(kind, cores, root)
    const chat = root === undefined ? undefined : roots.get(root)
    const said = old && old.kind === kind ? { name: old.name, ...(old.where ? { where: old.where } : {}) } : describeJob(kind, top, members)
    found.push({ id: `${top.pid}:${top.start}`, pid: top.pid, kind, ...said, ...(chat ? { sessionId: chat.sessionId, ...(chat.name ? { chat: chat.name } : {}) } : {}), startedAt: top.start, cores: round(cores), rss: members.reduce((n, m) => n + m.rss, 0), procs: members.length })
  }
  return { jobs: found.sort((a, b) => b.cores - a.cores || a.startedAt - b.startedAt), by: rounded(by), chats: rounded(perChat) as Record<string, number>, names }
}
const restOf = (r: Row): LoadPart => (AI.test(r.command) ? 'ai' : SYSTEM.test(r.command) ? 'system' : EDITOR.test(r.command.slice(0, 200)) ? 'editor' : 'apps')

/** The shared file: what the pages get, plus how long each command took before. */
export type LoadFile = { load: MacLoad; usual: Record<string, number[]> }
const usualKey = (j: Pick<LoadJob, 'kind' | 'name' | 'where'>) => `${j.kind}|${j.name}|${j.where ?? ''}`
const median = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1]
/** Processor seconds an ended job needs to be listed: every run of a chat is, a plain command or a browser nobody claims only when it worked. A model that stops answering has not ended. */
const least = (j: LoadJob) => (j.kind === 'model' ? Infinity : j.kind === 'other' ? 20 : j.kind === 'browser' && !j.sessionId ? 5 : 0)
const TIMED = new Set<JobKind>(['test', 'check', 'build'])

/** The next file from the last one and a new look. */
export function foldLoad(was: LoadFile | undefined, { jobs: seen, ...now }: Look, machine: { cores: number; ram: number }): LoadFile {
  const last = was?.load, gap = last ? now.at - last.at : 0, slept = gap > GAP_MS, dt = slept ? 0 : gap / 1000, usual = { ...was?.usual }
  const jobs = seen.map((j): LoadJob => {
    const old = last?.jobs.find(o => o.pid === j.pid && Math.abs(o.startedAt - j.startedAt) <= SLACK_MS), took = usual[usualKey(j)]
    return { ...j, ...(old ? { id: old.id, startedAt: old.startedAt } : {}), peak: Math.max(old?.peak ?? 0, j.cores), cpuSec: round((old?.cpuSec ?? 0) + j.cores * dt), ...(took?.length ? { usualMs: median(took) } : {}) }
  })
  // Asleep or closed in between: what ran then ended about when it was last seen.
  const endedAt = slept ? last!.at : now.at
  const ended = (last?.jobs ?? []).filter(o => !jobs.some(j => j.id === o.id) && o.cpuSec >= least(o))
  for (const j of ended) if (TIMED.has(j.kind)) {
    const k = usualKey(j), list = [...(usual[k] ?? []), endedAt - j.startedAt].slice(-5)
    delete usual[k] // back in at the end, so the oldest unused goes first
    usual[k] = list
  }
  const past = [...ended.map(({ id, kind, name, where, sessionId, chat, startedAt, peak, cpuSec, rss }): PastJob => ({ id, kind, name, ...(where ? { where } : {}), ...(sessionId ? { sessionId } : {}), ...(chat ? { chat } : {}), startedAt, endedAt, peak, cpuSec, rss })), ...(last?.past ?? [])]
  const hour = (last?.hour ?? []).filter(p => now.at - p.at < HOUR_MS), point = hour.at(-1)
  if (point && now.at - point.at < POINT_MS) hour[hour.length - 1] = { at: point.at, busy: mean(point.busy, now.busy, point.n), by: means(point.by, now.by, point.n), chats: means(point.chats, now.chats, point.n) as Record<string, number>, n: point.n + 1 }
  else hour.push({ at: now.at, busy: now.busy, by: now.by, chats: now.chats, n: 1 })
  const names = Object.fromEntries(Object.entries({ ...last?.names, ...now.names }).filter(([id]) => hour.some(p => p.chats[id])))
  return { load: { ...now, ...machine, names, jobs, past: keep(past, now.at), hour }, usual: Object.fromEntries(Object.entries(usual).slice(-USUAL_MAX)) }
}
const keep = (past: PastJob[], now: number) => past.filter(p => now - p.endedAt < HOUR_MS).sort((a, b) => b.endedAt - a.endedAt).slice(0, PAST_MAX)
const mean = (a: number, b: number, n: number) => round((a * n + b) / (n + 1))
const means = <K extends string>(a: Partial<Record<K, number>>, b: Partial<Record<K, number>>, n: number) =>
  Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)] as K[])].map(k => [k, mean(a[k] ?? 0, b[k] ?? 0, n)])) as LoadPoint['by'] & Partial<Record<K, number>>

/** Gives ended test runs what their chat's hook said, and lists a run that was over between two looks. */
export function withResults(load: MacLoad, progress: Pick<ChatProgress, 'sessionId' | 'tests'>[], chats: Pick<ChatRow, 'sessionId' | 'name'>[] = []): MacLoad {
  let past = load.past
  for (const { sessionId, tests: t } of progress) {
    if (!t || load.at - t.at >= HOUR_MS || past.some(p => p.sessionId === sessionId && p.saidAt === t.at)) continue
    const said = { ok: t.ok, saidAt: t.at, ...(t.failed !== undefined ? { failed: t.failed } : {}), ...(t.total !== undefined ? { total: t.total } : {}) }
    // A result kept by an older version has no name.
    const { name = 'Tests', where } = t.name ? t : describeJob('test', { command: `/bin/sh -c ${t.command}` }, [])
    const same = (n: string) => n === name || name === 'Tests'
    const covers = (j: Pick<PastJob, 'kind' | 'name' | 'sessionId' | 'startedAt'>, end = Infinity) => j.kind === 'test' && j.sessionId === sessionId && same(j.name) && t.at >= j.startedAt && t.at <= end + 2 * SAMPLE_MS
    const hit = past.find(p => p.ok === undefined && covers(p, p.endedAt))
    if (hit) past = past.map(p => (p === hit ? { ...p, ...said } : p))
    else if (t.at <= load.at && !load.jobs.some(j => covers(j))) {
      const chat = load.names[sessionId] ?? chats.find(c => c.sessionId === sessionId)?.name
      past = [...past, { id: `${sessionId}:${t.at}`, kind: 'test', name, ...(where ? { where } : {}), sessionId, ...(chat ? { chat } : {}), startedAt: t.at, endedAt: t.at, cpuSec: 0, ...said }]
    }
  }
  return past === load.past ? load : { ...load, past: keep(past, load.at) }
}

/** Whether this window looks now. One that did not take the last look waits longer, so one window keeps the job. */
export const lookDue = (at: number | undefined, mine: boolean, working: boolean, now: number): boolean =>
  at === undefined || at > now + SLACK_MS || now - at >= (working ? SAMPLE_MS : IDLE_MS) * (mine ? 1 : 1.5)
