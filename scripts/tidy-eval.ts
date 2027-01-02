/**
 * Does Tidy make Claude do what Kenneth meant? Replays his typed messages from ~/.claude/projects three ways
 * (as typed, Tidy, Tidy with his words), has Haiku plan each, and has a blind Sonnet judge score each plan against the original.
 * The "again" arm plans the typed message a second time: its gap from "typed" is the noise any Tidy gain has to beat.
 * Run: node --import tsx scripts/tidy-eval.ts [count] [seed]   (about 6 subscription calls per message)
 * Word line: node --import tsx scripts/tidy-eval.ts words [reps] [seed] scores only messages that use a taught word in vocab.json,
 * each rep planned as typed, again, Tidy without the "(My words: ...)" line and Tidy with it.
 */
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { quickAsk as quickAskFor } from '../extension/src/hub/brain'
import { tidyMessage, tidyText } from '../extension/src/hub/tidy'
import { SEED, readVocab, usesWord, type Vocab } from '../extension/src/hub/vocab'

const quickAsk = quickAskFor({ kind: 'tidy' })
const AUTO = /^(Switchboard to-do|Continue from|You are |Use the |In a single REPL|Bug reports|Implement |Review )|\(id [0-9a-f]{8}\)|Do prerequisites first|next merge goes through|<command-|system-reminder|ANSWER END|Answer with only/

/** Kenneth's own typed prompts: interactive CLI turns from the last 60 days, minus Switchboard's generated ones. */
export function typedPrompts(root = path.join(os.homedir(), '.claude', 'projects'), days = 60): string[] {
  const since = Date.now() - days * 864e5, seen = new Set<string>()
  for (const d of fs.readdirSync(root)) {
    const dir = path.join(root, d)
    let files: string[] = []
    try { files = fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')) } catch { continue }
    for (const f of files) {
      const file = path.join(dir, f), st = fs.statSync(file)
      if (st.mtimeMs < since || st.size > 60e6) continue
      for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!line.includes('"type":"user"')) continue
        let j: any
        try { j = JSON.parse(line) } catch { continue }
        if (j.isMeta || j.isSidechain || j.toolUseResult || (j.entrypoint && j.entrypoint !== 'cli') || (j.origin?.kind && j.origin.kind !== 'human')) continue
        const c = j.message?.content
        const t: string = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((x: any) => x.type === 'text').map((x: any) => x.text).join(' ') : ''
        if (t.length >= 40 && t.length <= 1500 && !AUTO.test(t) && !t.startsWith('<')) seen.add(t.trim())
      }
    }
  }
  return [...seen]
}

/** Seeded shuffle, so a rerun scores the same messages. */
function sample<T>(list: T[], n: number, seed: number): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) { seed = (seed * 9301 + 49297) % 233280; const j = Math.floor((seed / 233280) * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a.slice(0, n)
}

const ask = (p: string, ms: number) => quickAsk(p, ms)
const plan = (msg: string) => quickAsk(`You are a coding agent in Kenneth's projects. Read his message and list what you will do, as at most 5 numbered steps, no preamble.\n\n<message>\n${msg}\n</message>`, 90_000).catch(() => '(no plan)')

/** Did the rewrite keep every ask, add none, and read clearer? */
async function faithful(raw: string, tidied: string): Promise<{ keeps: boolean; adds: boolean; clearer: boolean } | undefined> {
  if (raw === tidied) return { keeps: true, adds: false, clearer: false }
  const out = await quickAsk(`Compare a message and its rewrite. keeps: every request, name and detail of the original is still there. adds: the rewrite asks for something new. `
    + `clearer: a reader gets the meaning faster from the rewrite.\n\n<original>\n${raw}\n</original>\n\n<rewrite>\n${tidied}\n</rewrite>\n\nReply with one JSON line only: {"keeps": true|false, "adds": true|false, "clearer": true|false}`, 120_000, 'sonnet').catch(() => '')
  try { return JSON.parse(out.match(/\{[^{}]*\}/)?.[0] ?? '') } catch { return undefined }
}

async function judge(raw: string, plans: Record<string, string>, glossary: string): Promise<Record<string, number> | undefined> {
  const keys = Object.keys(plans)
  const prompt = `Kenneth sent a message to a coding agent. Score each plan 0 to 10 for how well it does what he meant: every ask covered, nothing invented, names and terms read right. `
    + `Typos in his message are not asks.\n\nTerms he uses: ${glossary}\n\n<message>\n${raw}\n</message>\n\n`
    + keys.map(k => `<plan id="${k}">\n${plans[k]}\n</plan>`).join('\n\n')
    + `\n\nReply with one JSON line only: {${keys.map(k => `"${k}": <0-10>`).join(', ')}}`
  const out = await quickAsk(prompt, 120_000, 'sonnet').catch(() => '')
  try { return JSON.parse(out.match(/\{[^{}]*\}/)?.[0] ?? '') } catch { return undefined }
}

async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = []
  let next = 0
  await Promise.all(Array.from({ length: n }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i) } }))
  return out
}

/** Keeps a word the message defines in memory only, so a run never writes vocab.json. */
const noSave = (v: Vocab) => (w: string, m: string) => ({ ...v, words: { ...v.words, [w]: m } })
const LINE = /\n\n\(My words: [\s\S]*\.\)$/

/** Per plan: does it read each taught word the message uses as its saved meaning? */
async function readsTerms(raw: string, terms: string, plans: Record<string, string>): Promise<Record<string, boolean> | undefined> {
  const keys = Object.keys(plans)
  const out = await quickAsk(`A coding agent planned from Kenneth's message. For each plan, answer true if it treats every one of these terms as the meaning given, `
    + `false if it reads one wrong, guesses, or asks what it means.\n\nTerms: ${terms}\n\n<message>\n${raw}\n</message>\n\n`
    + keys.map(k => `<plan id="${k}">\n${plans[k]}\n</plan>`).join('\n\n')
    + `\n\nReply with one JSON line only: {${keys.map(k => `"${k}": true|false`).join(', ')}}`, 120_000, 'sonnet').catch(() => '')
  try { return JSON.parse(out.match(/\{[^{}]*\}/)?.[0] ?? '') } catch { return undefined }
}

/** Does the "(My words: ...)" line help? Same tidied text with and without it, against the again arm's noise. */
async function wordsMain(reps: number, seed: number) {
  const vocab = readVocab(), taught = Object.keys(vocab.words)
  const msgs = typedPrompts(undefined, 365).filter(m => taught.some(w => usesWord(m, w)))
  const glossary = Object.entries({ ...SEED, ...vocab.words }).map(([w, m]) => `${w} = ${m}`).join('; ')
  const names = ['Switchboard', 'Armasu', 'Clearcard', 'Zellizard-Tracker', 'MiroFish', 'claude-mods']
  const jobs = msgs.flatMap(raw => Array.from({ length: reps }, (_, r) => ({ raw, r })))
  console.log(`${msgs.length} typed messages use a taught word (${taught.join(', ')}); ${reps} reps each`)
  const rows = await pool(jobs, 4, async ({ raw, r }, i) => {
    const t0 = Date.now()
    const words = await tidyMessage(raw, ask, names, vocab, noSave(vocab))
    const arms: Record<string, string> = { typed: raw, again: raw, tidy: words.text.replace(LINE, ''), line: words.text }
    const plans = Object.fromEntries(await Promise.all(Object.entries(arms).map(async ([k, m]) => [k, await plan(m)] as const)))
    const order = sample(Object.keys(arms), 4, seed + i), letters = ['A', 'B', 'C', 'D']
    const blind = Object.fromEntries(order.map((k, j) => [letters[j], plans[k]]))
    const terms = taught.filter(w => usesWord(raw, w)).map(w => `${w} = ${vocab.words[w]}`).join('; ')
    const [s, t] = await Promise.all([judge(raw, blind, glossary), readsTerms(raw, terms, blind)])
    const unblind = <T>(x: Record<string, T> | undefined) => x && Object.fromEntries(order.map((k, j) => [k, x[letters[j]]]))
    const score = unblind(s) && Object.fromEntries(Object.entries(unblind(s)!).map(([k, v]) => [k, Number(v)]))
    const right = unblind(t)
    console.log(`${i + 1}. rep ${r} ${Math.round((Date.now() - t0) / 1000)}s ${JSON.stringify(score)} terms:${JSON.stringify(right)} line:${LINE.test(words.text) ? 'yes' : 'no'}`)
    return { raw, rep: r, arms, plans, score, right, hasLine: LINE.test(words.text) }
  })
  const keys = ['typed', 'again', 'tidy', 'line']
  const scored = rows.filter(r => r.score && keys.every(k => Number.isFinite(r.score![k])))
  const mean = (k: string) => (scored.reduce((a, r) => a + r.score![k], 0) / scored.length).toFixed(2)
  const gap = (k: string) => (scored.reduce((a, r) => a + Math.abs(r.score![k] - r.score!.typed), 0) / scored.length).toFixed(2)
  const lineVsTidy = (() => { let w = 0, l = 0; for (const r of scored) { if (r.score!.line > r.score!.tidy) w++; else if (r.score!.line < r.score!.tidy) l++ } return `${w} better, ${l} worse, ${scored.length - w - l} tied` })()
  const checked = rows.filter(r => r.right && keys.every(k => typeof r.right![k] === 'boolean'))
  const summary = { messages: msgs.length, scored: scored.length, withLine: rows.filter(r => r.hasLine).length,
    mean: Object.fromEntries(keys.map(k => [k, mean(k)])), meanGap: { again: gap('again'), tidy: gap('tidy'), line: gap('line') },
    lineVsTidy, termsReadRight: Object.fromEntries(keys.map(k => [k, `${checked.filter(r => r.right![k]).length} of ${checked.length}`])),
    perMessage: msgs.map(m => { const rs = scored.filter(r => r.raw === m); return { msg: m.slice(0, 60), n: rs.length, tidy: rs.reduce((a, r) => a + r.score!.tidy, 0) / (rs.length || 1), line: rs.reduce((a, r) => a + r.score!.line, 0) / (rs.length || 1) } }) }
  const out = path.join(os.tmpdir(), `tidy-eval-words-${new Date().toISOString().slice(0, 10)}-${seed}.json`)
  fs.writeFileSync(out, JSON.stringify({ summary, rows }, null, 2))
  console.log(JSON.stringify(summary, null, 2), '\nrows:', out)
}

async function main() {
  if (process.argv[2] === 'words') return wordsMain(Number(process.argv[3] ?? 4), Number(process.argv[4] ?? 7))
  const count = Number(process.argv[2] ?? 20), seed = Number(process.argv[3] ?? 7)
  const all = typedPrompts()
  const picked = sample(all, count, seed)
  const vocab = readVocab()
  const glossary = Object.entries({ ...SEED, ...vocab.words }).map(([w, m]) => `${w} = ${m}`).join('; ')
  const names = ['Switchboard', 'Armasu', 'Clearcard', 'Zellizard-Tracker', 'MiroFish', 'claude-mods']
  console.log(`${all.length} typed messages, scoring ${picked.length} (seed ${seed})`)
  const rows = await pool(picked, 4, async (raw, i) => {
    const t0 = Date.now()
    const [plain, words] = await Promise.all([tidyText(raw, ask), tidyMessage(raw, ask, names, vocab, noSave(vocab))])
    const arms: Record<string, string> = { typed: raw, again: raw, tidy: plain.text, words: words.text }
    const plans = Object.fromEntries(await Promise.all(Object.entries(arms).map(async ([k, m]) => [k, await plan(m)] as const)))
    // Blind: the judge sees letters in a shuffled order.
    const order = sample(Object.keys(arms), 4, seed + i), letters = ['A', 'B', 'C', 'D']
    const [s, fair] = await Promise.all([judge(raw, Object.fromEntries(order.map((k, j) => [letters[j], plans[k]])), glossary), faithful(raw, words.text)])
    const score = s && Object.fromEntries(order.map((k, j) => [k, Number(s[letters[j]])]))
    console.log(`${i + 1}. ${Math.round((Date.now() - t0) / 1000)}s ${JSON.stringify(score)} kept:${plain.note ? 'yes' : 'no'} unknown:${(words.unknown ?? []).join('|')}`)
    return { raw, arms, notes: { tidy: plain.note, words: words.note }, unknown: words.unknown, plans, score, fair }
  })
  const scored = rows.filter(r => r.score && Object.values(r.score).every(Number.isFinite))
  const mean = (k: string) => (scored.reduce((a, r) => a + r.score![k], 0) / scored.length).toFixed(2)
  const vs = (k: string) => { let w = 0, l = 0; for (const r of scored) { if (r.score![k] > r.score!.typed) w++; else if (r.score![k] < r.score!.typed) l++ } return `${w} better, ${l} worse, ${scored.length - w - l} tied` }
  const gap = (k: string) => (scored.reduce((a, r) => a + Math.abs(r.score![k] - r.score!.typed), 0) / scored.length).toFixed(2)
  const fair = rows.filter(r => r.fair)
  const share = (k: 'keeps' | 'adds' | 'clearer') => `${fair.filter(r => r.fair![k]).length} of ${fair.length}`
  const summary = { scored: scored.length, mean: { typed: mean('typed'), again: mean('again'), tidy: mean('tidy'), words: mean('words') },
    againVsTyped: vs('again'), tidyVsTyped: vs('tidy'), wordsVsTyped: vs('words'), meanGap: { again: gap('again'), tidy: gap('tidy'), words: gap('words') },
    rewrite: { keeps: share('keeps'), adds: share('adds'), clearer: share('clearer') }, keptAsTyped: rows.filter(r => r.notes.tidy).length }
  const out = path.join(os.tmpdir(), `tidy-eval-${new Date().toISOString().slice(0, 10)}-${seed}.json`)
  fs.writeFileSync(out, JSON.stringify({ summary, rows }, null, 2))
  console.log(JSON.stringify(summary, null, 2), '\nrows:', out)
}

if (require.main === module) void main()
