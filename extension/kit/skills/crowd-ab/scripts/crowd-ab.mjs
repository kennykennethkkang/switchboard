#!/usr/bin/env node
// crowd-ab: synthetic user panel votes between 2-4 options via Jev (fallback: claude -p haiku panel).
// node crowd-ab.mjs --goal "..." --option "text" --option @file.html [--n 1000] [--cap 1] [--seed 1] [--device phone=55,desktop=35,tablet=10] [--out dir] [--panel] [--balanced] [--dry-run]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const SLOTS = ['first', 'second', 'third', 'fourth']
export const REASONS = {
  clearer: 'Easier to understand at a glance.',
  faster: 'Gets the goal done quicker or with fewer steps.',
  trust: 'Feels more trustworthy, honest or safe.',
  looks: 'Looks better or more polished.',
  accessible: 'Easier for this persona to read, see or operate.',
  familiar: 'Matches what this persona already knows from other products.',
  none: 'No real reason or no preference.',
}
const DIMS = {
  age: [['18-24', 15], ['25-34', 22], ['35-49', 25], ['50-64', 22], ['65+', 16]],
  tech: [['low', 30], ['medium', 45], ['high', 25]],
  device: [['phone', 55], ['desktop', 35], ['tablet', 10]],
  access: [['none', 70], ['low vision', 8], ['screen reader', 4], ['motor', 5], ['dyslexia', 7], ['colour blind', 6]],
  intent: [['first visit', 30], ['returning', 25], ['comparing options', 20], ['in a hurry', 25]],
  patience: [['patient', 30], ['average', 40], ['impatient', 30]],
}
// 2026-11 pilot: about $0.00005 per call; the real run measures a pilot first.
const GUESS_PER_CALL = 0.0001

export function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pickW = (r, list) => {
  let x = r() * list.reduce((s, [, w]) => s + w, 0)
  for (const [v, w] of list) if ((x -= w) < 0) return v
  return list.at(-1)[0]
}

// "phone=55,desktop=35" -> [['phone', 55], ['desktop', 35]]
export function parseDevice(s) {
  const bad = why => { throw new Error(`--device ${why}: want name=weight,... like phone=55,desktop=35,tablet=10`) }
  const out = String(s ?? '').split(',').map(part => {
    const m = part.trim().match(/^([a-z][\w -]*)=(\d+(?:\.\d+)?)$/i)
    if (!m) bad(`bad entry "${part}"`)
    return [m[1].trim(), +m[2]]
  })
  if (new Set(out.map(([d]) => d)).size !== out.length) bad('repeats a device')
  if (!out.some(([, w]) => w > 0)) bad('needs a weight above 0')
  return out
}

export function personas(n, seed, k, device = null, balanced = false) {
  const r = rng(seed)
  const dims = device ? { ...DIMS, device } : DIMS
  return Array.from({ length: n }, (_, i) => {
    const seg = Object.fromEntries(Object.entries(dims).map(([d, l]) => [d, pickW(r, l)]))
    const order = Array.from({ length: k }, (_, j) => j)
    for (let j = k - 1; j > 0; j--) { const s = Math.floor(r() * (j + 1)); [order[j], order[s]] = [order[s], order[j]] }
    const text = `Age ${seg.age}, ${seg.tech} tech skill, on a ${seg.device}, accessibility needs: ${seg.access}, ${seg.intent}, ${seg.patience}.`
    // balanced: rotate so each option is shown first equally often; shuffle still runs to keep seeded personas the same
    return { id: i, seg, order: balanced ? order.map((_, j) => (i + j) % k) : order, text }
  })
}

// slot answer -> option index, using that persona's shuffled order
export function decode(slot, order) {
  const i = SLOTS.indexOf(slot)
  return i < 0 || i >= order.length ? 'none' : order[i]
}

export function wilson(k, n, z = 1.96) {
  if (!n) return [0, 1]
  const p = k / n, d = 1 + z * z / n
  const c = (p + z * z / (2 * n)) / d
  const h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d
  return [Math.max(0, c - h), Math.min(1, c + h)]
}

// votes: [{pick: optionIndex|'none', reason, seg}]
export function aggregate(votes, labels) {
  const count = vs => {
    const c = Object.fromEntries([...labels.map((_, i) => [i, 0]), ['none', 0]])
    for (const v of vs) c[v.pick] = (c[v.pick] ?? 0) + 1
    return c
  }
  const counts = count(votes)
  const ranked = labels.map((_, i) => i).sort((a, b) => counts[b] - counts[a])
  const [lead, second] = ranked
  const k = counts[lead], m = counts[second], [lo, hi] = wilson(k, k + m)
  const share = Object.fromEntries(Object.entries(counts).map(([o, c]) => [o, votes.length ? c / votes.length : 0]))
  const segments = {}
  for (const d of Object.keys(DIMS)) {
    segments[d] = {}
    for (const val of [...new Set(votes.map(v => v.seg?.[d]).filter(Boolean))]) {
      const vs = votes.filter(v => v.seg[d] === val), c = count(vs)
      const a = c[lead], b = c[second]
      segments[d][val] = { n: vs.length, counts: c, leadRate: a + b ? a / (a + b) : null }
    }
  }
  const reasons = {}
  for (const v of votes) {
    const r = (reasons[v.pick] ??= {})
    r[v.reason] = (r[v.reason] ?? 0) + 1
  }
  for (const o of Object.keys(reasons)) reasons[o] = Object.entries(reasons[o]).sort((a, b) => b[1] - a[1]).slice(0, 3)
  const decisive = votes.filter(v => v.pick !== 'none' && v.slot)
  return {
    n: votes.length, counts, share,
    firstSlot: decisive.length ? decisive.filter(v => v.slot === 'first').length / decisive.length : null,
    headToHead: { leader: lead, runnerUp: second, rate: k + m ? k / (k + m) : null, ci: [lo, hi] },
    winner: k + m && lo > 0.5 ? lead : null,
    segments, reasons,
  }
}

export function report(agg, labels) {
  const L = i => (i === 'none' ? 'no preference' : labels[i])
  const pct = x => (x == null ? 'n/a' : (100 * x).toFixed(1) + '%')
  const h = agg.headToHead
  const out = [`${agg.n} votes`]
  for (const [o, c] of Object.entries(agg.counts)) out.push(`  ${L(o)}: ${c} (${pct(agg.share[o])})`)
  out.push(`${L(h.leader)} vs ${L(h.runnerUp)}: ${pct(h.rate)} of decisive votes, 95% CI ${pct(h.ci[0])} to ${pct(h.ci[1])}`)
  if (agg.firstSlot != null) out.push(`Picked whatever was shown first: ${pct(agg.firstSlot)} of decisive votes (${pct(1 / Object.keys(agg.counts).slice(0, -1).length)} = no position bias)`)
  out.push(agg.winner == null ? 'Verdict: no winner, interval includes a tie.' : `Verdict: ${L(agg.winner)} wins.`)
  out.push(`Segments (share of ${L(h.leader)} vs ${L(h.runnerUp)}):`)
  for (const [d, vals] of Object.entries(agg.segments))
    out.push(`  ${d}: ` + Object.entries(vals).map(([v, s]) => `${v} ${pct(s.leadRate)} (n=${s.n})`).join(', '))
  out.push('Top reasons:')
  for (const [o, rs] of Object.entries(agg.reasons)) out.push(`  ${L(o)}: ` + rs.map(([r, c]) => `${r} ${c}`).join(', '))
  return out.join('\n')
}

function args(argv) {
  const a = { option: [], n: null, cap: null, seed: 1, out: null, panel: false, balanced: false, dryRun: false, label: [], device: null, project: null, kind: null, plan: false, record: null, picked: null }
  for (let i = 0; i < argv.length; i++) {
    const f = argv[i], v = () => argv[++i]
    if (f === '--goal') a.goal = v()
    else if (f === '--option') a.option.push(v())
    else if (f === '--label') a.label.push(v())
    else if (f === '--n') a.n = +v()
    else if (f === '--cap') a.cap = +v()
    else if (f === '--seed') a.seed = +v()
    else if (f === '--device') a.device = parseDevice(v())
    else if (f === '--project') a.project = v()
    else if (f === '--kind') a.kind = v()
    else if (f === '--plan') a.plan = true
    else if (f === '--record') a.record = v()
    else if (f === '--picked') a.picked = v()
    else if (f === '--out') a.out = v()
    else if (f === '--panel') a.panel = true
    else if (f === '--balanced') a.balanced = true
    else if (f === '--dry-run') a.dryRun = true
    else throw new Error('unknown flag ' + f)
  }
  if (a.record) return a
  if (!a.plan && (!a.goal || a.option.length < 2 || a.option.length > 4)) throw new Error('need --goal and 2-4 --option')
  return a
}

const TESTING = process.env.SB_TESTING_DIR || path.join(os.homedir(), '.claude', 'switchboard', 'testing')
function projectName() {
  const root = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' })
  return path.basename(root.status === 0 ? root.stdout.trim() : process.cwd())
}
export function profileFor(project, dir = TESTING) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(dir, 'profiles.json'), 'utf8'))
    return data.profiles?.find(x => x.project === project) || data.profiles?.find(x => x.project === '*') || null
  } catch { return null }
}
function lab(project) { try { return { data: JSON.parse(fs.readFileSync(path.join(TESTING, 'profiles.json'), 'utf8')), profile: profileFor(project) } } catch { return { data: null, profile: null } } }
function appendRun(row) {
  fs.mkdirSync(TESTING, { recursive: true })
  fs.appendFileSync(path.join(TESTING, 'runs.jsonl'), JSON.stringify(row) + '\n')
}
export function appendPick(id, picked, dir = TESTING) {
  if (!/^[\w-]{1,120}$/.test(id) || typeof picked !== 'string' || picked.length < 1 || picked.length > 500) throw new Error('invalid --record or --picked')
  fs.mkdirSync(dir, { recursive: true })
  fs.appendFileSync(path.join(dir, 'runs.jsonl'), JSON.stringify({ id, picked, at: Date.now() }) + '\n')
}
const TOOL_NAMES = { jev: 'Jev crowd', panel: 'Haiku panel', mirofish: 'MiroFish sim' }
export function planText(project, plan) {
  const head = `${project === '*' ? 'Default' : project}, ${plan.kind} change: about $${Number(plan.cost).toFixed(2)} and ${plan.minutes} min`
  return [head, ...plan.steps.map((s, i) => `${i + 1}. ${TOOL_NAMES[s.tool] || s.tool}, ${Number(s.n).toLocaleString('en-US')}${s.advisory ? ' (advises only)' : ''}: ${s.detail}\n   Why: ${s.why}`)].join('\n')
}
function printPlan(project, kind) {
  const { data } = lab(project)
  if (!data) { console.log('No profiles.json found.\n' + fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'SKILL.md'), 'utf8').split('## Deciding a winner')[1].split('\n## ')[0].trim()); return }
  const savedPlans = Array.isArray(data.plans) ? data.plans : []
  const plans = savedPlans.find(x => x.project === project) ?? savedPlans.find(x => x.project === '*')
  const shown = (plans?.plans ?? []).filter(x => !kind || x.kind === kind)
  console.log(shown.length ? shown.map(p => planText(plans.project, p)).join('\n\n') : `No plan for ${project} (${kind || 'any kind'}).`)
  if (data.lessons?.length) console.log('\nLearned:\n' + data.lessons.map(l => `- ${l.text}`).join('\n'))
}

const optText = o => {
  if (!o.startsWith('@')) return o
  const t = fs.readFileSync(o.slice(1), 'utf8')
  return /\.html?$/i.test(o) ? t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : t
}

// Same run files jev.py writes, so Switchboard's Crowd A/B card follows the haiku panel too.
const LIVE = path.join(os.homedir(), '.claude', 'switchboard', 'jev')
function liveStart(n, call) {
  if (!fs.existsSync(path.dirname(LIVE))) return null
  try {
    fs.mkdirSync(LIVE, { recursive: true })
    const file = path.join(LIVE, `${Date.now()}-${process.pid}.jsonl`)
    const live = { file, call }
    liveWrite(live, { t: 'start', run: path.basename(file, '.jsonl'), cmd: 'panel', preset: 'crowd-ab', items: n, display: [], at: Date.now() })
    return live
  } catch { return null }
}
function liveWrite(live, row) {
  if (live) try { fs.appendFileSync(live.file, JSON.stringify(row) + '\n') } catch {}
}

const VOTER = 'Answer as the user described in the message. Reply with only the JSON it asks for.'
const JEV = path.join(os.homedir(), '.claude/skills/claude-x-jev/scripts/jev.py')
const JEV_KEY = path.join(os.homedir(), '.claude/switchboard/keys/OPENROUTER_API_KEY')
export function pythonRun(args, options, run = spawnSync, platform = process.platform) {
  if (platform !== 'win32') return run('python3', args, options)
  const result = run('py', ['-3', ...args], options)
  return result.error?.code === 'ENOENT' ? run('python', args, options) : result
}
// Lab's "local models only" switch: on unless profiles.json says false. Then jev.py runs on Ollama, never OpenRouter.
// The user record's home, never HOME or SB_TESTING_DIR: the same file jev.py and paid-guard read.
const LAB = path.join(os.userInfo().homedir, '.claude', 'switchboard', 'testing')
export function localOnly(dir = LAB) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'profiles.json'), 'utf8')).localOnly !== false } catch { return true }
}
export function jevUp(script = JEV, keyFile = JEV_KEY, envKey = process.env.OPENROUTER_API_KEY, run = spawnSync, platform = process.platform, local = localOnly()) {
  if (!fs.existsSync(script)) return false
  // jev.py status checks Ollama and its model with one tiny local call, which also loads the model for the run.
  // No timeout: it may wait in the Ollama queue behind a MiroFish sim, and says so on stderr.
  if (local) return pythonRun([script, 'status'], { stdio: ['ignore', 'ignore', 'inherit'] }, run, platform).status === 0
  if (envKey?.trim()) return true
  try { if (fs.readFileSync(keyFile, 'utf8').trim()) return true } catch {}
  if (platform !== 'darwin') return false
  try { return run('security', ['find-generic-password', '-s', 'switchboard', '-a', 'OPENROUTER_API_KEY'], { stdio: 'ignore', timeout: 15000 }).status === 0 } catch { return false }
}

// Jev's choice over shown options is ~99% "first" (2026-11 run), so each option is rated alone:
// one item per persona per option, no position to be biased by.
const TIE = 0.15

function preset() {
  return {
    name: 'crowd-ab', description: 'One synthetic user rates one option.', model: 'typesafe/jev-1.13',
    state_fields: ['persona', 'goal', 'option'],
    display_fields: ['p', 'o', 'label', 'call', ...Object.keys(DIMS)],
    questions: {
      appeal: {
        type: 'score',
        instructions: 'You are the user described in `persona`. You want to: `goal`. How likely is this user to choose `option`, from lowest to highest?',
        criteria: ['Would avoid it.', 'Unlikely to choose it.', 'Might choose it.', 'Likely to choose it.', 'Would choose it right away.'],
      },
      reason: {
        type: 'choice',
        instructions: 'What is the main thing this user would say about `option`, from where this user sits?',
        criteria: REASONS,
      },
    },
    thresholds: { appeal: 0, reason: 0 },
  }
}

// rows: one per persona per option -> votes; scores within TIE count as no preference
export function votesFromRatings(rows, k) {
  const by = {}
  for (const r of rows) if (!r._error && typeof r.appeal === 'number') (by[r.p] ??= {})[r.o] = r
  return Object.values(by).filter(o => Object.keys(o).length === k).map(o => {
    const rs = Object.values(o).sort((a, b) => b.appeal - a.appeal)
    const tie = rs[0].appeal - rs[1].appeal < TIE
    const seg = Object.fromEntries(Object.keys(DIMS).map(d => [d, rs[0][d]]))
    return { pick: tie ? 'none' : +rs[0].o, reason: tie ? 'none' : rs[0].reason, seg }
  })
}

// label and call ride along so Switchboard's live card can name options and join the pilot to the rest.
function runJev(ps, texts, labels, call, goal, dir, tag) {
  const items = ps.flatMap(p => texts.map((t, o) => ({ _id: `${p.id}:${o}`, p: p.id, o, label: labels[o], call, persona: p.text, goal, option: t, ...p.seg })))
  const inp = path.join(dir, `items-${tag}.jsonl`), out = path.join(dir, `jev-${tag}.jsonl`)
  fs.writeFileSync(inp, items.map(x => JSON.stringify(x)).join('\n'))
  const r = pythonRun([JEV, 'ask', '--preset', path.join(dir, 'crowd-ab.json'), '--input', inp, '--out', out], { encoding: 'utf8', stdio: ['ignore', 'inherit', 'inherit'] })
  if (r.status !== 0) throw new Error('jev.py failed')
  const rows = fs.readFileSync(out, 'utf8').trim().split('\n').map(l => JSON.parse(l))
  const cost = rows.reduce((s, x) => s + (x._cost || 0), 0)
  const lat = rows.map(x => x._latency_s).filter(Number.isFinite).sort((a, b) => a - b)
  return { votes: votesFromRatings(rows, texts.length), cost, errors: rows.filter(x => x._error).length, lat: lat[lat.length >> 1] ?? 0 }
}

// wait out a busy machine before spawning more claude -p voters, at most budget.ms per run:
// with several chats open the load can sit at 40-100 and an uncapped wait idled runs for 20 min
export async function loadOk(budget, load = () => os.loadavg()[0], cores = os.cpus().length, step = 15e3) {
  let told = false
  while (budget.ms > 0 && load() > cores * 2) {
    if (!told) { console.error(`held for load (${load().toFixed(0)} on ${cores} cores)`); told = true }
    await new Promise(r => setTimeout(r, Math.min(step, budget.ms)))
    budget.ms -= step
  }
  if (told) console.error(budget.ms > 0 ? 'load dropped, going on' : 'load still high, wait cap reached, going on')
}

async function runPanel(ps, texts, labels, goal, live = null) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'crowd-ab-'))
  const one = p => new Promise(res => {
    const shown = p.order.map((o, j) => `${SLOTS[j]}: ${texts[o]}`).join('\n\n')
    const prompt = `Role-play this user: ${p.text}\nGoal: ${goal}\n\nOptions:\n${shown}\n\nReply with only JSON: {"pick":"${SLOTS.slice(0, texts.length).join('|')}|none","reason":"one of ${Object.keys(REASONS).join('|')}","why":"one short line"}`
    // a vote needs no tools, MCP or skills: about 0.8k tokens a call instead of 22k
    const c = spawn('claude', ['-p', '--model', 'haiku', '--setting-sources', 'project', '--tools', '', '--strict-mcp-config', '--disable-slash-commands', '--system-prompt', VOTER, prompt], { cwd, env: { ...process.env, CLAUDE_CODE_PROMPT_CACHE_TTL: '5m' } })
    let s = ''
    c.stdout.on('data', d => (s += d)); c.stderr.on('data', d => (s += d))
    c.on('close', () => res(s))
  })
  const votes = [], budget = { ms: 120e3 }
  for (let i = 0; i < ps.length; i += 4) {
    await loadOk(budget)
    const outs = await Promise.all(ps.slice(i, i + 4).map(one))
    if (outs.some(o => /hit your/i.test(o))) { console.error('usage limit hit, stopping panel'); break }
    outs.forEach((o, j) => {
      const m = o.match(/\{[\s\S]*\}/)
      try {
        const v = JSON.parse(m[0]), p = ps[i + j], vote = { pick: decode(v.pick, p.order), slot: v.pick, reason: REASONS[v.reason] ? v.reason : 'none', why: v.why, seg: p.seg }
        votes.push(vote)
        liveWrite(live, { t: 'd', at: Date.now(), pick: vote.pick === 'none' ? 'none' : labels[vote.pick], reason: vote.reason, why: String(v.why ?? '').slice(0, 160), show: { p: String(p.id), call: live?.call, ...p.seg } })
      } catch {}
    })
  }
  fs.rmSync(cwd, { recursive: true, force: true })
  liveWrite(live, { t: 'end', at: Date.now() })
  return votes
}

async function main() {
  const a = args(process.argv.slice(2))
  if (a.record) { appendPick(a.record, a.picked); return }
  a.project ||= projectName()
  if (a.plan) { printPlan(a.project, a.kind); return }
  const { profile } = lab(a.project)
  const local = localOnly()
  const usePanel = a.panel || !jevUp(JEV, JEV_KEY, process.env.OPENROUTER_API_KEY, spawnSync, process.platform, local)
  const panelSize = profile?.crowd?.panelSize ?? 30
  if (profile?.crowd) {
    // personas and cap size the Jev crowd; the panel has its own size
    if (usePanel) a.n ??= profile.crowd.panelSize
    else { a.n ??= profile.crowd.personas; a.cap ??= profile.crowd.cap }
    const device = profile.crowd.device
    if (!a.device && device && ['phone', 'desktop', 'tablet'].every(d => Number.isFinite(device[d])) && ['phone', 'desktop', 'tablet'].reduce((sum, d) => sum + device[d], 0) > 0)
      a.device = parseDevice(Object.entries(device).filter(([d, n]) => ['phone', 'desktop', 'tablet'].includes(d) && n > 0).map(([d, n]) => `${d}=${n}`).join(','))
  }
  const texts = a.option.map(optText)
  const labels = a.option.map((o, i) => a.label[i] || String.fromCharCode(65 + i))
  const dir = a.out || fs.mkdtempSync(path.join(os.tmpdir(), 'crowd-ab-run-'))
  fs.mkdirSync(dir, { recursive: true })
  const call = `${Date.now()}-${process.pid}`
  const requestedN = a.n ?? (usePanel ? panelSize : 1000)
  const n = usePanel && !a.panel ? Math.min(requestedN, panelSize) : requestedN
  a.cap ??= 1
  const ps = personas(n, a.seed, texts.length, a.device, a.balanced)
  if (usePanel) {
    const capNote = n < requestedN ? ` (capped from ${requestedN})` : ''
    const why = a.panel ? 'skipped' : local ? 'unavailable (Local only is on and Ollama or its model is not ready; see python3 jev.py status)' : 'unavailable'
    console.log(`Jev ${why}: haiku panel of ${n}${capNote} via claude -p (subscription usage, no $ cost). A winner needs Jev too.`)
    if (a.dryRun) return
    const votes = await runPanel(ps, texts, labels, a.goal, liveStart(n, call))
    fs.writeFileSync(path.join(dir, 'votes.json'), JSON.stringify(votes, null, 1))
    const result = aggregate(votes, labels)
    console.log(report(result, labels))
    appendRun({ id: call, at: Date.now(), tool: 'panel', project: a.project, kind: a.kind, goal: a.goal, labels, winner: result.winner == null ? undefined : labels[result.winner], ...(Number.isFinite(result.headToHead.rate) && result.headToHead.rate >= 0 && result.headToHead.rate <= 1 ? { rate: result.headToHead.rate } : {}), n: result.n, cost: 0 })
    for (const v of votes.slice(0, 5)) if (v.why) console.log(`  "${v.why}"`)
    return
  }
  fs.writeFileSync(path.join(dir, 'crowd-ab.json'), JSON.stringify(preset(), null, 1))
  console.log(local ? `Local only: ${n * texts.length} ratings on the local model, no $ cost` : `Estimate before pilot: ${n * texts.length} calls x ~$${GUESS_PER_CALL} = ~$${(n * texts.length * GUESS_PER_CALL).toFixed(3)} (cap $${a.cap})`)
  if (a.dryRun) return
  const pilotN = Math.min(10, n)
  const pilot = runJev(ps.slice(0, pilotN), texts, labels, call, a.goal, dir, 'pilot')
  const est = pilot.cost / pilotN * n
  // median, not the pilot's wall time: its first call per option loads the model and the option text (2026-12-15: 55 min guessed, 19 ran)
  console.log(local ? `Pilot: ${pilot.lat.toFixed(2)} s per rating; full run about ${Math.ceil(pilot.lat * (n - pilotN) * texts.length / 60)} min`
    : `Pilot: ${pilotN} personas cost $${pilot.cost.toFixed(5)}; full run estimate $${est.toFixed(3)}`)
  if (est > a.cap) { console.log(`Over cap $${a.cap}; stopping. Lower --n or raise --cap.`); process.exit(2) }
  const rest = n > pilotN ? runJev(ps.slice(pilotN), texts, labels, call, a.goal, dir, 'main') : { votes: [], cost: 0, errors: 0 }
  const votes = [...pilot.votes, ...rest.votes]
  fs.writeFileSync(path.join(dir, 'votes.json'), JSON.stringify(votes))
  console.log(`Spent $${(pilot.cost + rest.cost).toFixed(4)}, ${pilot.errors + rest.errors} errors. Files in ${dir}`)
  const result = aggregate(votes, labels)
  console.log(report(result, labels))
  appendRun({ id: call, at: Date.now(), tool: 'jev', project: a.project, kind: a.kind, goal: a.goal, labels, winner: result.winner == null ? undefined : labels[result.winner], ...(Number.isFinite(result.headToHead.rate) && result.headToHead.rate >= 0 && result.headToHead.rate <= 1 ? { rate: result.headToHead.rate } : {}), n: result.n, cost: pilot.cost + rest.cost })
}

// realpath both sides: /tmp is /private/tmp on macOS, and a symlinked copy never matched
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) main().catch(e => { console.error(e.message); process.exit(1) })
