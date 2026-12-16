/**
 * Finished runs live under ~/Documents/Research/<project base name or general>/.
 * Ids are relative paths such as cell-lab/report-slug.md; hidden state stays at the root.
 */
import * as crypto from 'crypto'
import * as dns from 'dns'
import * as fs from 'fs'
import * as http from 'http'
import * as https from 'https'
import * as net from 'net'
import * as os from 'os'
import * as path from 'path'
import { withLock } from '../fs-utils'
import { createLogger } from '../logger'
import type { HubState } from './types'
import { RESEARCH_ROOT } from './research'
import { minutesIn } from './research-question'
import { checkReport } from './research-check'

export type ResearchItem = NonNullable<HubState['research']>[number]
export const LIBRARY = RESEARCH_ROOT
const OLD_LIBRARY = path.join(os.homedir(), '.claude', 'switchboard', 'research')
export const LIST_MAX = 100
const SEEN = '.seen.json'
const ARCHIVED = '.archived.json'
const ASKS = '.asks.json'
const TRASH = '.trash'
const PDFS = '.pdfs.json'
const PDF_FRESH_MS = 120_000
const LOCK_MS = 1000
const log = createLogger('research-library')
const SUMMARY_MAX = 240
const MAX_BYTES = 1 << 20
const atomic = (file: string, text: string) => {
  const tmp = `${file}.${crypto.randomUUID()}.tmp`
  try {
    fs.writeFileSync(tmp, text)
    fs.renameSync(tmp, file)
  } catch (e) {
    fs.rmSync(tmp, { force: true })
    throw e
  }
}

export type ResearchRun = { question: string; answer: string; chat: string; sessionId: string; project?: string; date: string; at: number; minutes?: number }

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()

/** The report's Answer line, else its first body line, cut to a card's length. */
export function summaryOf(answer: string): string {
  const line = answer.match(/\*\*Answer:?\*\*:?\s*([^\n]+)/)?.[1] ?? answer.split('\n').find(l => l.trim() && !/^#/.test(l)) ?? ''
  return oneLine(line).slice(0, SUMMARY_MAX)
}

/** Distinct links in the report. */
export const sourceCount = (answer: string): number => new Set(answer.match(/https?:\/\/[^\s)\]>"']+/g) ?? []).size

const slug = (q: string) => q.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').split('-').slice(0, 7).join('-') || 'research'
// index.md in each folder is the generated list of its reports.
const fileBase = (q: string) => slug(q) === 'index' ? 'index-report' : slug(q)
// Reports live in the directory of their page folder, so Finder shows the same folders.
const UNFILED = 'Unfiled'
export const dirOf = (folder?: string) => folder?.replace(/[\\/:*?"<>|]/g, '-').replace(/^\.+/, '').trim() || UNFILED
const quote = (s: string) => JSON.stringify(s)

function render(r: ResearchRun, question: string, answer: string, sources: number, claims = [claimName(r.sessionId, question, answer)]): string {
  return [
    '---',
    `question: ${quote(question)}`,
    `chat: ${quote(r.chat)}`,
    `sessionId: ${quote(r.sessionId)}`,
    `project: ${r.project ? quote(r.project) : 'none'}`,
    `date: ${r.date}`,
    `at: ${r.at}`,
    ...(r.minutes ?? minutesIn(r.question) ? [`minutes: ${r.minutes ?? minutesIn(r.question)}`] : []),
    `sources: ${sources}`,
    `claims: ${JSON.stringify(claims)}`,
    '---',
    '',
    answer,
    '',
  ].join('\n')
}

/** Reads the frontmatter back. Undefined for a file this module did not write. */
function parse(id: string, text: string): ResearchItem | undefined {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/)
  if (!m) return undefined
  const field = (k: string) => m[1].split('\n').find(l => l.startsWith(`${k}: `))?.slice(k.length + 2)
  const str = (k: string) => { try { return JSON.parse(field(k) ?? '""') as string } catch { return undefined } }
  const question = str('question'), sessionId = str('sessionId'), at = Number(field('at'))
  if (question === undefined || sessionId === undefined || !Number.isFinite(at)) return undefined
  const project = field('project') === 'none' ? undefined : str('project')
  const check = checkReport(text.slice(m[0].length))
  return {
    id, question, sessionId, at, project, chat: str('chat') ?? '', sources: Number(field('sources')) || 0,
    summary: summaryOf(text.slice(m[0].length)), seen: false,
    ...(Number(field('minutes')) > 0 ? { minutes: Number(field('minutes')) } : {}),
    confidence: check.confidence,
    check: { findings: check.findings, cited: check.cited, sources: check.sources, missing: check.missing.length, ...(deadOf(field('dead')) !== undefined ? { dead: deadOf(field('dead')) } : {}) },
    ...(field('added') ? { added: { at: Number(field('addedAt')) || at, n: Number(field('added')) || 0 } } : {}),
  }
}

/** The file for an id in the library, or a throw. Trash and seen state are not runs; links and anything outside are refused. */
function locate(root: string, id: string): string {
  const bad = () => new Error('Not a saved research run')
  if (typeof id !== 'string' || !/^[^/\\.][^/\\]*\/[^/\\]+\.md$/.test(id) || id.includes('..')) throw bad()
  const file = path.join(root, id)
  let base: string
  try {
    if (!fs.lstatSync(file).isFile()) throw bad()
    base = fs.realpathSync(root)
    if (!fs.realpathSync(file).startsWith(base + path.sep)) throw bad()
  } catch { throw bad() }
  return file
}
export const locateResearch = locate

function readIds(root: string, name: string): Set<string> {
  try { return new Set(JSON.parse(fs.readFileSync(path.join(root, name), 'utf8')) as string[]) } catch { return new Set() }
}
const readSeen = (root: string) => readIds(root, SEEN)

/** Each run file in one folder of the library (the library itself, or its trash) with its text. */
function* runFiles(base: string): Generator<{ id: string; text: string }> {
  let folders: fs.Dirent[] = []
  try { folders = fs.readdirSync(base, { withFileTypes: true }) } catch { return }
  for (const dir of folders) {
    if (!dir.isDirectory() || dir.name.startsWith('.')) continue
    for (const f of fs.readdirSync(path.join(base, dir.name))) {
      if (!f.endsWith('.md') || f === 'index.md') continue
      const id = `${dir.name}/${f}`
      let text: string
      try { text = fs.readFileSync(path.join(base, id), 'utf8') } catch { continue }
      yield { id, text }
    }
  }
}

/** The runs in one folder of the library, newest first. */
function scan(base: string, seen: Set<string>, cap = LIST_MAX): ResearchItem[] {
  const items: ResearchItem[] = []
  for (const { id, text } of runFiles(base)) {
    const item = parse(id, text)
    if (item) items.push({ ...item, seen: seen.has(id) })
  }
  return items.sort((a, b) => (b.added?.at ?? b.at) - (a.added?.at ?? a.at)).slice(0, cap)
}

/** Every run in the library, newest first, capped at LIST_MAX. */
export function listResearch(root: string): ResearchItem[] {
  const asks = readAsks(root), pdfs = readPdfs(root)
  let of: Record<string, string> = {}
  try {
    of = JSON.parse(fs.readFileSync(path.join(root, '.folders.json'), 'utf8')).of ?? {}
  } catch {}
  const archived = readIds(root, ARCHIVED)
  return scan(root, readSeen(root)).map(item => {
    const itemAsks = asks.filter(a => a.id === item.id).map(({ id: _id, ...a }) => a)
    const itemPdfs = (pdfs[item.id] ?? []).filter(f => fs.existsSync(f))
    return { ...item, file: path.join(root, item.id), folder: of[item.id], ...(archived.has(item.id) ? { archived: true } : {}), ...(itemAsks.length ? { asks: itemAsks } : {}), ...(itemPdfs.length ? { pdfs: itemPdfs } : {}) }
  })
}

function readPdfs(root: string): Record<string, string[]> {
  try { return JSON.parse(fs.readFileSync(path.join(root, PDFS), 'utf8')) } catch { return {} }
}

/** Pins PDFs to a report in .pdfs.json. True when one was new. */
export function linkResearchPdfs(root: string, id: string, files: string[]): boolean {
  locate(root, id)
  return withLock(path.join(root, '.pdfs.lock'), () => {
    const all = readPdfs(root), had = all[id] ?? []
    const add = files.filter(f => !had.includes(f))
    if (!add.length) return false
    all[id] = [...had, ...add]
    atomic(path.join(root, PDFS), JSON.stringify(all))
    return true
  }, LOCK_MS)
}

const real = (f: string) => { try { return fs.realpathSync(f) } catch { return undefined } }

/** PDF paths a Bash, Write or REPL call names, inside the library or the chat's folder (links resolved). */
export function pdfPaths(p: Record<string, unknown>, root: string): string[] {
  if (!['Bash', 'Write', 'REPL'].includes(String(p.tool_name))) return []
  const input = (p.tool_input ?? {}) as Record<string, unknown>
  const text = Object.values(input).filter(v => typeof v === 'string').join('\n')
  if (!/\.pdf\b/i.test(text)) return []
  const cwd = typeof p.cwd === 'string' && path.isAbsolute(p.cwd) ? p.cwd : undefined
  const roots = [root, cwd].map(r => r && real(r)).filter((r): r is string => !!r).map(r => r + path.sep)
  const named = [...text.matchAll(/"([^"\n]+?\.pdf)"|'([^'\n]+?\.pdf)'/gi)].map(m => m[1] ?? m[2])
  named.push(...(text.match(/[^\s'"`=(),;<>|]+\.pdf\b/gi) ?? []))
  const out = new Set<string>()
  for (const m of named) {
    const raw = m.startsWith('~/') ? path.join(os.homedir(), m.slice(2)) : m
    if (!path.isAbsolute(raw) && !cwd) continue
    const file = real(path.resolve(cwd ?? '/', raw))
    if (file && roots.some(r => file.startsWith(r))) out.add(file)
  }
  return [...out]
}

/** Modified time of each file, 0 when it is missing. */
export const pdfStamps = (files: string[]): Record<string, number> => Object.fromEntries(files.map(f => { try { return [f, fs.statSync(f).mtimeMs] } catch { return [f, 0] } }))

/** The PDFs a finished call wrote: changed since its PreToolUse stamps, else (no stamps) changed in the last two minutes. */
export function pdfsWritten(p: Record<string, unknown>, root: string, before?: Record<string, number>, now = Date.now()): string[] {
  if (p.hook_event_name !== 'PostToolUse') return []
  return pdfPaths(p, root).filter(f => {
    try {
      const s = fs.statSync(f)
      return s.isFile() && (before ? s.mtimeMs !== (before[f] ?? 0) : now - s.mtimeMs < PDF_FRESH_MS)
    } catch { return false }
  })
}

type PendingAsk = { id: string; question: string; at: number; sessionId?: string }
const ASK_MAX_AGE = 3 * 3600_000

function readAsks(root: string): PendingAsk[] {
  try { return (JSON.parse(fs.readFileSync(path.join(root, ASKS), 'utf8')) as PendingAsk[]).filter(a => Date.now() - a.at < ASK_MAX_AGE) } catch { return [] }
}

/** Changes the waiting asks with other windows kept out, writing only when something changed. Never throws: hooks call it. */
function changeAsks(root: string, fn: (rows: PendingAsk[]) => PendingAsk[]): void {
  const changed = () => { const rows = readAsks(root), next = fn(rows); return next.length !== rows.length || next.some((a, i) => a !== rows[i]) ? next : undefined }
  if (!changed()) return
  try {
    withLock(path.join(root, '.asks.lock'), () => {
      const next = changed()
      if (next) atomic(path.join(root, ASKS), JSON.stringify(next))
    }, LOCK_MS)
  } catch { /* the ask only shows progress; it ages out */ }
}

export function addResearchAsk(root: string, id: string, question: string, at = Date.now()): void {
  locate(root, id)
  changeAsks(root, rows => [...rows.filter(a => a.id !== id || a.question !== question), { id, question, at }])
}

/** The report a follow-up session adds to, from its bound ask, which follows the report when it moves. */
export const researchAskTarget = (root: string, sessionId: string) => readAsks(root).find(a => a.sessionId === sessionId)?.id

export function bindResearchAsk(root: string, sessionId: string, id: string, question: string): void {
  changeAsks(root, rows => rows.map(a => (a.id === id && a.question === question && !a.sessionId ? { ...a, sessionId } : a)))
}

export function removeResearchAsk(root: string, sessionId: string): void {
  changeAsks(root, rows => rows.filter(a => a.sessionId !== sessionId))
}

export function cancelResearchAsk(root: string, id: string, question: string): void {
  changeAsks(root, rows => rows.filter(a => a.id !== id || a.question !== question))
}

const claimName = (sessionId: string, question: string, answer: string) => crypto.createHash('sha1').update(`${sessionId}\n${question}\n${answer}`).digest('hex')
const claimFile = (root: string, sessionId: string, question: string, answer: string) => path.join(root, '.claims', claimName(sessionId, question, answer))

/** One claim file per session, question and report, kept even after the run is deleted. True for the first caller only. */
export function claimRun(root: string, sessionId: string, question: string, answer: string): boolean {
  fs.mkdirSync(path.join(root, '.claims'), { recursive: true })
  try { fs.closeSync(fs.openSync(claimFile(root, sessionId, question, answer), 'wx')); return true }
  catch { return false }
}

export const CLAIM_MAX_AGE = 30 * 24 * 3600_000

/** Drops claim files older than CLAIM_MAX_AGE unless their run is still in the library or its trash. */
export function pruneClaims(root: string, now = Date.now()): void {
  const dir = path.join(root, '.claims')
  let names: string[]
  try { names = fs.readdirSync(dir) } catch { return }
  const old = names.filter(n => { try { return now - fs.statSync(path.join(dir, n)).mtimeMs > CLAIM_MAX_AGE } catch { return false } })
  if (!old.length) return
  const kept = new Set<string>()
  for (const base of [root, path.join(root, TRASH)]) {
    for (const { id, text } of runFiles(base)) {
      const item = parse(id, text)
      // render() writes a blank line before the answer and a newline after it
      if (item) {
        try {
          const claims = text.match(/^claims: (.+)$/m)?.[1]
          if (claims) for (const name of JSON.parse(claims) as string[]) kept.add(name)
        } catch {}
        kept.add(path.basename(claimFile(root, item.sessionId, item.question, text.slice(text.indexOf('\n---\n') + 5).replace(/^\n/, '').replace(/\n$/, ''))))
      }
    }
  }
  for (const n of old) if (!kept.has(n)) fs.rmSync(path.join(dir, n), { force: true })
}

/** Saves a finished run. The same report for a session and question (kept, or deleted into the trash) is never written again; a rerun with a new report is. */
export function saveResearch(root: string, r: ResearchRun, scrub: (s: string) => string = s => s): { item?: ResearchItem; created: boolean; updated?: boolean } {
  const question = scrub(oneLine(r.question)).slice(0, 300)
  const answer = scrub(r.answer.trim()).slice(0, MAX_BYTES)
  const run = { ...r, question, answer }
  if (!claimRun(root, r.sessionId, question, answer)) {
    return { item: listResearch(root).find(x => x.sessionId === r.sessionId && x.question === question), created: false }
  }
  try {
    // A chat that rewrites its report in the same run replaces it; one with Ask more sections keeps them and saves anew.
    const prior = listResearch(root).find(x => x.sessionId === r.sessionId && x.question === question && !x.added)
    if (prior) {
      const sources = sourceCount(answer), file = path.join(root, prior.id)
      let claims: string[] = []
      try { claims = JSON.parse(fs.readFileSync(file, 'utf8').match(/^claims: (.+)$/m)?.[1] ?? '[]') } catch {}
      atomic(file, render(run, question, answer, sources, [...claims, claimName(r.sessionId, question, answer)]))
      try { writeResearchIndexes(root) } catch { /* housekeeping only */ }
      void checkLinks(file).catch(err => log.error('source check failed', err))
      return { item: { ...prior, at: r.at, sources, summary: summaryOf(answer) }, created: false, updated: true }
    }
    const folder = UNFILED
    fs.mkdirSync(path.join(root, folder), { recursive: true })
    const base = fileBase(question)
    let name = `${base}.md`
    const sources = sourceCount(answer), text = render(run, question, answer, sources)
    // wx keeps colliding questions apart across windows.
    withLock(path.join(root, '.folders.lock'), () => {
      for (let n = 2; ; n++) {
        try { fs.writeFileSync(path.join(root, folder, name), text, { flag: 'wx' }); break }
        catch (err) { if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err }
        name = `${base}-${n}.md`
      }
    }, LOCK_MS)
    const id = `${folder}/${name}`
    try { pruneClaims(root); writeResearchIndexes(root) } catch { /* housekeeping only */ }
    void checkLinks(path.join(root, id)).catch(err => log.error('source check failed', err))
    return { item: { id, question, project: r.project, chat: r.chat, sessionId: r.sessionId, at: r.at, sources, summary: summaryOf(answer), seen: false }, created: true }
  } catch (err) {
    // Not written: drop the claim so a later Stop or another window can save it.
    fs.rmSync(claimFile(root, r.sessionId, question, answer), { force: true })
    throw err
  }
}

function requestStatus(url: URL, method: 'HEAD' | 'GET'): Promise<number> {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : url.protocol === 'http:' ? http : undefined
    if (!client) { resolve(0); return }
    const req = client.request(url, { method, ...(linkCheck.local ? {} : { lookup: publicLookup as never }) }, res => {
      res.resume()
      res.once('end', () => { clearTimeout(timer); resolve(res.statusCode ?? 0) })
    })
    const timer = setTimeout(() => req.destroy(new Error('request timed out')), 6000)
    req.once('error', err => { clearTimeout(timer); reject(err) })
    req.end()
  })
}

const deadOf = (v?: string) => { try { const a = JSON.parse(v ?? ''); return Array.isArray(a) ? a.length : undefined } catch { return undefined } }
// A report's links come from the web, so the check never calls this Mac or its network.
/** local: tests point reports at a server on this Mac. */
export const linkCheck = { local: false }
// BlockList matches IPv4-mapped IPv6 (::ffff:7f00:1) against the IPv4 ranges.
const PRIVATE_NETS = new net.BlockList()
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) PRIVATE_NETS.addSubnet(a, n, 'ipv4')
// NAT64 and 6to4 carry an IPv4 address inside; such links are skipped, never requested.
for (const [a, n] of [['::', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8]] as const) PRIVATE_NETS.addSubnet(a, n, 'ipv6')
export function privateAddress(ip: string): boolean {
  const type = net.isIPv4(ip) ? 'ipv4' : net.isIPv6(ip) ? 'ipv6' : undefined
  return !!type && PRIVATE_NETS.check(ip, type)
}
/** Names that only mean something on this Mac's network, and private addresses written as the host. */
export function privateHost(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase()
  return net.isIP(h) ? privateAddress(h) : !h.includes('.') || /\.(local|internal|lan|home|ts\.net)$/.test(h) || h === 'localhost'
}
// The resolved address is checked too, so a public name pointing at a private one is not requested.
const PRIVATE = 'EPRIVATE'
const publicLookup = (host: string, opts: dns.LookupOptions, cb: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void) =>
  dns.lookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err, '')
    if (!list.length || list.some(a => privateAddress(a.address))) return cb(Object.assign(new Error('private address'), { code: PRIVATE }), '')
    if (opts.all) cb(null, list)
    else cb(null, list[0].address, list[0].family)
  })

async function sourceIsDead(source: Source): Promise<boolean> {
  try {
    const url = new URL(source.url)
    if (!['http:', 'https:'].includes(url.protocol)) return true
    if (!linkCheck.local && privateHost(url.hostname)) return false
    let status = await requestStatus(url, 'HEAD')
    if (status === 405 || status === 501) status = await requestStatus(url, 'GET')
    return status >= 400 || status === 0
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === PRIVATE) return false
    log.warn('source check failed', source.url, err)
    return true
  }
}

async function checkLinks(file: string): Promise<void> {
  const text = fs.readFileSync(file, 'utf8'), match = text.match(/^---\n([\s\S]*?)\n---\n/)
  if (!match) return
  const body = text.slice(match[0].length), sources = sourcesOf(body), dead: number[] = []
  for (let i = 0; i < sources.length; i += 4) {
    const results = await Promise.all(sources.slice(i, i + 4).map(async source => await sourceIsDead(source) ? source.n : undefined))
    dead.push(...results.filter((n): n is number => n !== undefined))
  }
  const nextLine = dead.length ? `dead: [${[...new Set(dead)].sort((a, b) => a - b).join(',')}]` : ''
  withLock(path.join(path.dirname(path.dirname(file)), '.folders.lock'), () => {
    if (!fs.existsSync(file)) return
    const current = fs.readFileSync(file, 'utf8')
    const currentMatch = current.match(/^---\n([\s\S]*?)\n---\n/)
    if (!currentMatch) return
    const head = currentMatch[1], oldLine = head.match(/^dead: .*$/m)?.[0]
    if ((oldLine ?? '') === nextLine) return
    const nextHead = [...head.split('\n').filter(line => !line.startsWith('dead: ')), ...(nextLine ? [nextLine] : [])].join('\n')
    atomic(file, current.replace(currentMatch[0], `---\n${nextHead}\n---\n`))
  }, LOCK_MS)
}

type Source = { n: number; url: string; line: string }
const URL_RE = /https?:\/\/[^\s)\]>"']+/
type SourceSection = { start: number; end: number; heading: string; bodyStart: number; body: string }

function linesOutsideCode(text: string): Array<{ start: number; end: number; line: string }> {
  const lines: Array<{ start: number; end: number; line: string }> = []
  let offset = 0, fence = ''
  for (const line of text.match(/[^\n]*(?:\n|$)/g) ?? []) {
    if (!line && offset === text.length) continue
    const value = line.replace(/\n$/, '')
    const marker = value.match(/^\s*(`{3,}|~{3,})/)
    if (!fence && marker) fence = marker[1][0]
    else if (fence && new RegExp(`^\\s*${fence}{3,}\\s*$`).test(value)) fence = ''
    else if (!fence) lines.push({ start: offset, end: offset + value.length, line: value })
    offset += line.length
  }
  return lines
}

function sourceSection(text: string): SourceSection | undefined {
  const headings = linesOutsideCode(text).flatMap(({ start, end, line }) => {
    const match = line.match(/^(#{1,6})\s+Sources(?::|\s+\(\d+\))?\s*$/)
    return match ? [{ start, end, heading: line }] : []
  })
  const heading = headings.at(-1)
  if (!heading) return undefined
  const bodyStart = heading.end + (text[heading.end] === '\n' ? 1 : 0)
  const nextHeading = linesOutsideCode(text).find(({ start, line }) => start >= bodyStart && /^#{1,6}\s+[^\s#][^\n]*$/.test(line))
  const end = nextHeading?.start ?? text.length
  return { ...heading, bodyStart, end, body: text.slice(bodyStart, end) }
}

function parseSource(line: string): Source | undefined {
  // Reports write "- [1] Title https://..." or "- [1] [Title](https://...)", and may add a note after the link.
  const url = line.match(URL_RE)?.[0]
  return url ? { n: Number(line.match(/^\s*[-*]?\s*\[(\d+)\]/)?.[1] ?? 0), url, line } : undefined
}

function sourcesOf(text: string): Source[] {
  const block = sourceSection(text)?.body ?? ''
  return linesOutsideCode(block).flatMap(({ line }) => {
    const source = parseSource(line)
    return source ? [source] : []
  })
}

function maxCitation(text: string): number {
  return linesOutsideCode(text).reduce((max, { line }) => {
    for (const match of line.matchAll(/\[(\d+)\](?!\()/g)) max = Math.max(max, Number(match[1]))
    return max
  }, 0)
}

function citationBody(text: string, remap: Map<number, number>): string {
  return linesOutsideCode(text).reduceRight((result, { start, end, line }) => {
    const updated = line.replace(/\[(\d+)\](?!\()/g, (_, n: string) => `[${remap.get(Number(n)) ?? Number(n)}]`)
    return result.slice(0, start) + updated + result.slice(end)
  }, text)
}

function demoteHeadings(text: string): string {
  return linesOutsideCode(text).reduceRight((result, { start, end, line }) => {
    const updated = line.replace(/^(#{1,6})(?=\s)/, (_, hashes: string) => '#'.repeat(Math.min(hashes.length + 2, 6)))
    return result.slice(0, start) + updated + result.slice(end)
  }, text)
}

function answerBody(text: string, section?: SourceSection): string {
  const body = section ? `${text.slice(0, section.start)}${text.slice(section.end)}` : text
  return body.replace(/^#\s+[^\n]*\n+/, '').trim()
}

/** Adds one claimed follow-up to its original report; the run claim is retained in frontmatter. */
export function addToResearch(root: string, id: string, r: ResearchRun, scrub: (s: string) => string = s => s): { item?: ResearchItem; created: boolean } {
  return withLock(path.join(root, '.add.lock'), () => appendRun(root, id, r, scrub), LOCK_MS)
}

function appendRun(root: string, id: string, r: ResearchRun, scrub: (s: string) => string): { item?: ResearchItem; created: boolean } {
  const question = scrub(oneLine(r.question)).slice(0, 300), answer = scrub(r.answer.trim())
  const claim = claimFile(root, r.sessionId, question, answer)
  if (!claimRun(root, r.sessionId, question, answer)) {
    removeResearchAsk(root, r.sessionId)
    return { item: listResearch(root).find(x => x.id === id), created: false }
  }
  let written = false
  try {
    const file = locate(root, id), text = fs.readFileSync(file, 'utf8'), head = text.match(/^---\n[\s\S]*?\n---\n\n?/)?.[0]
    if (!head) throw new Error('Not a saved research run')
    const body = text.slice(head.length), oldSection = sourceSection(body), followSection = sourceSection(answer), oldSources = sourcesOf(body), newSources = sourcesOf(answer)
    const nums = new Map<string, number>(), remap = new Map<number, number>()
    let next = Math.max(0, ...oldSources.map(s => s.n), maxCitation(body)) + 1
    oldSources.forEach(s => nums.set(s.url, s.n || next++))
    newSources.forEach((source, index) => {
      const number = nums.get(source.url) ?? next++
      nums.set(source.url, number)
      remap.set(source.n || index + 1, number)
    })
    const existing = oldSection ? body.slice(0, oldSection.start) : body
    const trailing = oldSection ? body.slice(oldSection.end) : ''
    const follow = demoteHeadings(citationBody(answerBody(answer, followSection), remap))
    const section = `## Added ${r.date}: ${question}\n\n${follow}`
    const appended: string[] = [], writtenUrls = new Set(oldSources.map(source => source.url))
    for (const source of newSources) {
      if (writtenUrls.has(source.url)) continue
      writtenUrls.add(source.url)
      appended.push(source.n ? source.line.replace(/^\s*(?:[-*]\s*)?\[\d+\]/, `- [${nums.get(source.url)}]`) : `- [${nums.get(source.url)}] ${source.url}`)
    }
    const parsedFollowLines = new Set(newSources.map(source => source.line))
    if (followSection) {
      for (const line of followSection.body.split('\n')) {
        if (line.trim() && !parsedFollowLines.has(line) && !oldSources.some(source => source.line === line)) appended.push(line)
      }
    }
    const sourceBlock = oldSection
      ? `${oldSection.heading}${body.slice(oldSection.start + oldSection.heading.length, oldSection.end)}${appended.length ? `${oldSection.body.endsWith('\n') ? '' : '\n'}${appended.join('\n')}\n` : ''}`
      : `## Sources\n${appended.join('\n')}\n`
    const merged = `${existing}${existing.endsWith('\n\n') ? '' : '\n\n'}${section}\n\n${sourceBlock}${trailing}`
    if (Buffer.byteLength(`${head}${merged}`) > MAX_BYTES) {
      fs.rmSync(claim, { force: true })
      const original = parse(id, text)
      const fallback = saveResearch(root, { ...r, project: original?.project ?? r.project }, scrub)
      if (fallback.created && fallback.item) {
        try {
          const added = fallback.item.id
          withLock(path.join(root, '.folders.lock'), () => {
            const file = path.join(root, '.folders.json'), data = JSON.parse(fs.readFileSync(file, 'utf8'))
            if (typeof data.of?.[id] !== 'string') return
            data.of[added] = data.of[id]
            atomic(file, JSON.stringify(data))
          }, LOCK_MS)
          writeResearchIndexes(root)
          const moved = listResearch(root).find(x => x.sessionId === fallback.item!.sessionId && x.at === fallback.item!.at)
          if (moved) fallback.item = moved
        } catch {}
      }
      removeResearchAsk(root, r.sessionId)
      return fallback
    }
    const claims = new Set<string>()
    for (const match of head.matchAll(/^claims: (.+)$/gm)) {
      try {
        for (const name of JSON.parse(match[1]) as string[]) claims.add(name)
      } catch {}
    }
    const original = parse(id, text)
    if (!claims.size && original) claims.add(claimName(original.sessionId, original.question, body.trim()))
    claims.add(path.basename(claim))
    const at = r.at, n = Number(head.match(/^added: (\d+)$/m)?.[1] ?? 0) + 1
    let updated = head.replace(/^sources: .*$/m, `sources: ${nums.size}`)
    for (const [key, value] of [['added', String(n)], ['addedAt', String(at)], ['claims', JSON.stringify([...claims])]]) {
      const line = new RegExp(`^${key}: .*\\n`, 'm')
      updated = line.test(updated) ? updated.replace(line, `${key}: ${value}\n`) : updated.replace(/\n---\n/, `\n${key}: ${value}\n---\n`)
    }
    atomic(file, `${updated}${merged}`)
    writeResearchIndexes(root)
    written = true
    try {
      const seen = readSeen(root)
      seen.delete(id)
      atomic(path.join(root, SEEN), JSON.stringify([...seen]))
    } catch {}
    removeResearchAsk(root, r.sessionId)
    const item = listResearch(root).find(x => x.id === id)
    return { item, created: true }
  } catch (err) {
    if (!written) fs.rmSync(claim, { force: true })
    throw err
  }
}

/** The saved report of one run, without the file's header. */
export function readResearch(root: string, id: string): string {
  const fd = fs.openSync(locate(root, id), 'r')
  try {
    const size = fs.fstatSync(fd).size
    const buf = Buffer.alloc(Math.min(size, MAX_BYTES))
    fs.readSync(fd, buf, 0, buf.length, 0)
    const text = buf.toString('utf8').replace(/^---\n[\s\S]*?\n---\n\n?/, '')
    return size > MAX_BYTES ? `${text}\n\n...the report is longer than 1 MiB; the rest is in the file` : text
  } finally { fs.closeSync(fd) }
}

/** Marks a run seen; kept in .seen.json beside the folders. */
export function markSeen(root: string, id: string): void {
  locate(root, id)
  const seen = readSeen(root)
  seen.add(id)
  fs.mkdirSync(root, { recursive: true })
  fs.writeFileSync(path.join(root, SEEN), JSON.stringify([...seen]))
}

/** Hides a run from the library's lists, or brings it back. The file stays where it is. */
export function archiveResearch(root: string, id: string, on: boolean): void {
  locate(root, id)
  const ids = readIds(root, ARCHIVED)
  if (on === ids.has(id)) return
  if (on) ids.add(id)
  else ids.delete(id)
  atomic(path.join(root, ARCHIVED), JSON.stringify([...ids]))
}

/** Moves a run into .trash/<folder>, never removes it. */
export function deleteResearch(root: string, id: string): void {
  const file = locate(root, id)
  const dir = path.join(root, TRASH, path.dirname(id))
  fs.mkdirSync(dir, { recursive: true })
  let dest = path.join(dir, path.basename(id))
  for (let n = 2; fs.existsSync(dest); n++) dest = path.join(dir, path.basename(id, '.md') + `-${n}.md`)
  fs.renameSync(file, dest)
  const seen = readSeen(root)
  if (seen.delete(id)) fs.writeFileSync(path.join(root, SEEN), JSON.stringify([...seen]))
  const archived = readIds(root, ARCHIVED)
  if (archived.delete(id)) atomic(path.join(root, ARCHIVED), JSON.stringify([...archived]))
  try {
    withLock(path.join(root, '.folders.lock'), () => {
      const file = path.join(root, '.folders.json'), data = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (!data.of?.[id]) return
      delete data.of[id]
      atomic(file, JSON.stringify(data))
    }, LOCK_MS)
  } catch { /* no folders yet */ }
  changeAsks(root, rows => rows.filter(a => a.id !== id))
  writeResearchIndexes(root)
}

function writeIndex(file: string, body: string): void {
  const text = `${body.trim()}\n`
  try { if (fs.readFileSync(file, 'utf8') === text) return } catch {}
  atomic(file, text)
}

const ID_FILES = ['.folders.json', '.asks.json', '.seen.json', ARCHIVED, PDFS]

/** Moves each report into its folder's directory and rekeys the state files. A report dragged in Finder into a folder's directory joins that folder. */
function syncDirs(root: string): void {
  const file = path.join(root, '.folders.json')
  let data: { names?: unknown; of?: Record<string, string> } = {}
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')) } catch {}
  const names = Array.isArray(data.names) ? data.names.filter((n): n is string => typeof n === 'string') : []
  const of = data.of && typeof data.of === 'object' ? data.of : {}
  const ids = new Map<string, string>(), left = new Set<string>(), recased = new Set<string>()
  let joined = false
  for (const { id } of scan(root, new Set(), Number.MAX_SAFE_INTEGER)) {
    const [dir, base] = id.split('/')
    const inDir = names.find(n => dirOf(n).toLowerCase() === dir.toLowerCase())
    if (!of[id] && inDir) { of[id] = inDir; joined = true }
    const want = dirOf(of[id])
    if (dir.toLowerCase() === want.toLowerCase()) {
      if (dir === want) continue
      // A case-only folder rename renames the directory once.
      try { if (!recased.has(dir)) fs.renameSync(path.join(root, dir), path.join(root, want)) } catch { continue }
      recased.add(dir)
      ids.set(id, `${want}/${base}`)
      continue
    }
    let name = base
    for (let n = 2; fs.existsSync(path.join(root, want, name)); n++) name = `${base.slice(0, -3)}-${n}.md`
    try {
      fs.mkdirSync(path.join(root, want), { recursive: true })
      fs.renameSync(path.join(root, id), path.join(root, want, name))
    } catch { continue }
    ids.set(id, `${want}/${name}`)
    left.add(dir)
  }
  if (joined) atomic(file, JSON.stringify({ ...data, of }))
  if (ids.size) {
    for (const name of ID_FILES) {
      try { atomic(path.join(root, name), migrateState(name, fs.readFileSync(path.join(root, name), 'utf8'), ids)) } catch { /* no such file */ }
    }
  }
  // A directory left with only our index goes; one the user made stays.
  for (const dir of left) {
    const rest = fs.readdirSync(path.join(root, dir)).filter(f => f !== 'index.md' && f !== '.DS_Store')
    if (!rest.length) fs.rmSync(path.join(root, dir), { recursive: true, force: true })
  }
}

/** locked: the caller already holds .folders.lock (withLock is not reentrant). */
export function writeResearchIndexes(root: string, locked = false): void {
  if (locked) syncDirs(root)
  else withLock(path.join(root, '.folders.lock'), () => syncDirs(root), LOCK_MS)
  const items = scan(root, readSeen(root), Number.MAX_SAFE_INTEGER)
  let assigned: Record<string, string> = {}
  try { assigned = JSON.parse(fs.readFileSync(path.join(root, '.folders.json'), 'utf8')).of ?? {} } catch {}
  const counts = new Map<string, number>()
  for (const item of items) counts.set(item.id.split('/')[0], (counts.get(item.id.split('/')[0]) ?? 0) + 1)
  const newest = items.slice(0, 20).map(item => `- ${new Date(item.at).toISOString().slice(0, 10)} [${item.question}](${item.id}) | confidence: ${item.confidence ?? 'unknown'} | sources: ${item.sources}`)
  writeIndex(path.join(root, 'index.md'), ['# Research', '', ...[...counts].map(([name, count]) => `- ${name}: ${count}`), '', '## Newest', ...newest].join('\n'))
  for (const folder of counts.keys()) {
    const rows = items.filter(item => item.id.startsWith(`${folder}/`)), grouped = new Map<string, ResearchItem[]>()
    for (const item of rows) { const name = assigned[item.id] ?? 'Unfiled'; grouped.set(name, [...(grouped.get(name) ?? []), item]) }
    const lines = [`# ${folder}`]
    for (const name of [...grouped.keys()].filter(x => x !== 'Unfiled').concat(grouped.has('Unfiled') ? ['Unfiled'] : [])) {
      lines.push('', `## ${name}`)
      for (const item of grouped.get(name)!) lines.push(`- ${new Date(item.at).toISOString().slice(0, 10)} [${item.question}](${path.basename(item.id)}) | confidence: ${item.confidence ?? 'unknown'} | sources: ${item.sources} | minutes: ${item.minutes ?? ''}`)
    }
    writeIndex(path.join(root, folder, 'index.md'), lines.join('\n'))
  }
}

function migrateState(name: string, text: string, ids: Map<string, string>): string {
  try {
    const data = JSON.parse(text)
    const id = (value: unknown) => typeof value === 'string' ? ids.get(value) ?? value : value
    if (name === '.folders.json') {
      const keys = (m: unknown) => m && typeof m === 'object' ? Object.fromEntries(Object.entries(m).map(([key, value]) => [id(key), value])) : m
      data.of = keys(data.of)
      if (data.undo && typeof data.undo === 'object') {
        data.undo.of = keys(data.undo.of)
        data.undo.after = keys(data.undo.after)
      }
    } else if (name === '.pdfs.json' && data && typeof data === 'object') {
      return JSON.stringify(Object.fromEntries(Object.entries(data).map(([key, value]) => [id(key), value])))
    } else if (name === '.asks.json' && Array.isArray(data)) {
      for (const row of data) if (row && typeof row === 'object') row.id = id(row.id)
    } else if ((name === '.seen.json' || name === '.archived.json') && Array.isArray(data)) return JSON.stringify(data.map(id))
    return JSON.stringify(data)
  } catch { return text }
}

export function migrateResearchLibrary(root = LIBRARY, oldRoot = OLD_LIBRARY): void {
  if (!fs.existsSync(oldRoot) || fs.existsSync(path.join(root, '.migrated-from-switchboard'))) return
  fs.mkdirSync(root, { recursive: true })
  withLock(path.join(root, '.folders.lock'), () => {
    if (fs.existsSync(path.join(root, '.migrated-from-switchboard'))) return
    const ids = new Map<string, string>()
    for (const entry of fs.readdirSync(oldRoot, { withFileTypes: true })) {
      const from = path.join(oldRoot, entry.name), to = path.join(root, entry.name)
      if (entry.isDirectory() && !entry.name.startsWith('.')) {
        fs.mkdirSync(to, { recursive: true })
        for (const file of fs.readdirSync(from)) {
          if (!file.endsWith('.md')) continue
          const source = path.join(from, file), originalId = `${entry.name}/${file}`
          let targetName = file
          try {
            const question = parse(originalId, fs.readFileSync(source, 'utf8'))?.question
            if (question) targetName = `${fileBase(question)}.md`
          } catch {}
          const base = targetName.slice(0, -3)
          let target = path.join(to, targetName)
          for (let n = 2; fs.existsSync(target) && !fs.readFileSync(target).equals(fs.readFileSync(source)); n++) {
            targetName = `${base}-${n}.md`
            target = path.join(to, targetName)
          }
          if (!fs.existsSync(target)) fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL)
          ids.set(originalId, `${entry.name}/${targetName}`)
        }
      } else if (entry.name === '.claims' || entry.name === '.trash') {
        if (!fs.existsSync(to)) {
          fs.cpSync(from, to, { recursive: true, errorOnExist: false, force: false })
        }
      }
    }
    for (const name of ['.folders.json', '.asks.json', '.seen.json']) {
      const from = path.join(oldRoot, name), to = path.join(root, name)
      if (fs.existsSync(from) && !fs.existsSync(to)) fs.writeFileSync(to, migrateState(name, fs.readFileSync(from, 'utf8'), ids))
    }
    fs.writeFileSync(path.join(root, '.migrated-from-switchboard'), '')
  }, 10_000)
  writeResearchIndexes(root)
}
