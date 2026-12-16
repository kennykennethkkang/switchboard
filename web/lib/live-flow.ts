// Each Live process as ordered steps lit from real state; FlowSteps draws them.
import type { CrowdLive, LocalModel, MirofishState, TestLab, TestLiveRun, TestProfile } from './hub-types'
import { crowdStory, eta } from './live-story'
import { summaryLine, type SourceRun } from './source-check'

export type StepState = 'done' | 'now' | 'next' | 'skip' | 'bad'
export type Step = { id: string; title: string; detail?: string; state?: StepState; note?: string }

/** Steps before i done, step i now (or bad), the rest next; i past the end: all done. A skipped step stays skipped. */
export function light(steps: Step[], i: number, at: 'now' | 'bad' = 'now', note?: string): Step[] {
  return steps.map((s, j) => s.state === 'skip' ? s : { ...s, state: j < i ? 'done' : j === i ? at : 'next', ...(j === i && note ? { note } : {}) })
}

/** For a run row: only the lit step keeps its detail and note, so the row reads at a glance. */
export const brief = (steps: Step[]): Step[] => steps.map(s => s.state === 'now' || s.state === 'bad' ? s : { id: s.id, title: s.title, state: s.state })

const n = (v: number) => v.toLocaleString('en-US')
// furthest marker any tail line hits; -1 when none did
const furthest = (tail: string[], marks: [RegExp, number][]) => Math.max(-1, ...tail.flatMap(l => marks.filter(([re]) => re.test(l)).map(([, i]) => i)))

const ORDERS: Record<TestProfile['crowd']['orders'], string> = { one: 'One order', both: 'Both: as given, then reversed', rotate: 'Rotated: each option shown first once' }
const TIER: Record<TestProfile['mirofish']['tier'], string> = { auto: 'Auto: the $0 model past runs did best with', free: 'Free: a $0 OpenRouter model', local: 'Local: Ollama on this Mac' }

function crowdBase(p?: TestProfile['crowd'], personas?: number): Step[] {
  const dev = p ? `; ${p.device.phone}% phone, ${p.device.desktop}% desktop, ${p.device.tablet}% tablet` : ''
  return [
    { id: 'personas', title: 'Personas', detail: `${n(personas ?? p?.personas ?? 1000)} synthetic users varied by age, skill, device, needs and patience${dev}` },
    { id: 'pilot', title: 'Pilot', detail: `10 personas first; stops if the full run would cost more than the $${p?.cap ?? 1} cap` },
    { id: 'rate', title: 'Ratings', detail: 'Jev rates each option alone, 1 to 5 with a reason, so the order shown cannot sway it' },
    { id: 'share', title: 'Vote share', detail: 'The higher score is the pick; scores within 0.15 count as no preference' },
    { id: 'verdict', title: 'Verdict', detail: p?.verdict === 'majority' ? 'The option most runs name wins' : 'A winner only when every order and the haiku panel name the same option' },
  ]
}

/** A crowd-ab run read from its live rating files. */
export function crowdSteps(c?: CrowdLive, p?: TestProfile['crowd']): Step[] {
  // Jev items are persona x option; a panel item is one persona's pick
  const k = Math.max(1, c?.votes.length || 2)
  const steps = crowdBase(p, c && (c.panel ? c.items : Math.round(c.items / k)))
  if (!c) return steps
  const s = crowdStory(c), [top, next] = [...c.votes].sort((a, b) => b.n - a.n)
  steps[2].detail = `${n(c.done)} of ${n(c.items)} ${c.panel ? 'panel picks' : 'ratings'}`
  if (c.panel) {
    steps[1] = { ...steps[1], state: 'skip', detail: 'A haiku panel has no pilot: it runs on subscription usage, no $ cost' }
    steps[3].detail = 'Each persona picks one option or no preference'
  }
  if (s.decided && top && next) steps[3].detail = `${top.label} ${s.leadPct}%, ${next.label} ${s.trailPct}% of ${n(s.decided)} who picked`
  if (c.ended) { steps[4].detail = s.head; return light(steps, steps.length) }
  const at = !c.panel && c.done < Math.min(10, c.items / k) * k ? 1 : 2
  return c.stopped ? light(steps, at, 'bad', 'No new rating for 5 minutes') : light(steps, at)
}

const runEnd = (r: TestLiveRun) => r.state === 'failed' ? `Exit ${r.code ?? 'code missing'}` : r.state === 'stopped' ? 'Stopped from Live' : 'No exit code; the Mac may have restarted'
// a run from Setup: lit at its furthest marker, the newest line as the live detail
function fromTail(r: TestLiveRun, steps: Step[], at: number): Step[] {
  if (r.state === 'done') return light(steps, steps.length)
  const i = Math.max(0, Math.min(at, steps.length - 1))
  if (r.state !== 'running') return light(steps, i, 'bad', runEnd(r))
  const last = r.tail[r.tail.length - 1]
  if (last) steps[i] = { ...steps[i], detail: last }
  return light(steps, i)
}

/** A crowd test started from Setup, read from what crowd-ab printed. */
// shortcut: tail is the last 12 lines, so an early marker can scroll off; read the run's jsonl if that shows up
export function crowdRunSteps(r: TestLiveRun, p?: TestProfile['crowd']): Step[] {
  const steps = crowdBase(p)
  const panel = r.tail.some(l => /haiku panel/i.test(l))
  if (panel) steps[1] = { ...steps[1], state: 'skip', note: 'The haiku panel has no pilot' }
  const at = furthest(r.tail, [[/^Estimate before pilot/, 1], [/^Over cap/, 1], [/^Pilot:/, 2], [/haiku panel/i, 2], [/^Spent \$/, 5]])
  if (r.state === 'running' && r.tail.some(l => /^Over cap/.test(l))) return light(steps, 1, 'bad', 'Over the cost cap')
  return fromTail(r, steps, Math.max(0, at))
}

/** A project's profile, else the default; Local models only runs every MiroFish sim on the local tier, whatever the profile says. */
export function labProfile(lab: TestLab | undefined, project: string): TestProfile | undefined {
  const p = lab?.profiles.find(x => x.project === project) ?? lab?.profiles.find(x => x.project === '*')
  return p && lab?.localOnly !== false ? { ...p, mirofish: { ...p.mirofish, tier: 'local' } } : p
}

function mfBase(p?: TestProfile['mirofish']): Step[] {
  return [
    { id: 'tier', title: 'Model', detail: p ? TIER[p.tier] : 'sb-pilot picks a $0 model from past runs; a tier that keeps failing drops out' },
    { id: 'seeds', title: 'Seeds and graph', detail: 'Seed files are uploaded and turned into a graph of people and things' },
    { id: 'agents', title: 'Agents', detail: `${p?.agents ?? 20} agents made from the graph${p?.people.trim() ? ' and the people list' : ''}` },
    { id: 'rounds', title: 'Rounds', detail: `${p?.rounds ?? 10} rounds of posts and replies on simulated Twitter and Reddit` },
    { id: 'grace', title: 'Grace', detail: 'Waits 2 min in case the chat that ran it starts its own report' },
    { id: 'report', title: 'Report', detail: 'Asked for in English; up to 3 tries, 5 min apart' },
    { id: 'saved', title: 'Saved', detail: 'Kept in ~/.claude/switchboard/mirofish; a Chinese report gets an English copy' },
  ]
}

/** The sim Switchboard watches on localhost:5001: rounds, then the report it saves. */
export function mirofishSteps(m?: MirofishState, p?: TestProfile['mirofish']): Step[] {
  const steps = mfBase(p)
  if (!m) return steps
  steps[3].detail = `Round ${m.round} of ${m.rounds}${m.step === 'rounds' && !m.stalled && m.etaMs !== undefined ? `, about ${eta(m.etaMs)} left` : ''}`
  if (m.step === 'rounds') return m.stalled ? light(steps, 3, 'bad', m.reportError ?? 'No progress for 30 minutes') : light(steps, 3)
  if (m.reportId) steps[5].detail = `${m.reportPercent ?? 0}% written${m.reportSections ? `, ${m.reportSections} sections` : ''}`
  if (m.step === 'report') return m.reportGaveUp ? light(steps, 5, 'bad', m.reportError) : m.reportId ? light(steps, 5, 'now', m.reportError) : light(steps, 4)
  return m.saved ? light(steps, steps.length) : light(steps, 6, m.reportGaveUp ? 'bad' : 'now', m.reportError)
}

/** A MiroFish run started from Setup, read from sb-pilot's 1/6 to 6/6 lines. */
export function mirofishRunSteps(r: TestLiveRun, p?: TestProfile['mirofish']): Step[] {
  const steps = mfBase(p)
  steps[4] = { ...steps[4], state: 'skip', note: 'sb-pilot asks for the report itself' }
  const tier = r.tail.find(l => /tier/i.test(l))
  if (tier) steps[0].detail = tier
  const at = furthest(r.tail, [[/^[12]\/6/, 1], [/^[34]\/6/, 2], [/^5\/6/, 3], [/^round \d+/i, 3], [/^6\/6/, 5], [/^saved \d+ chars/, 7]])
  return fromTail(r, steps, Math.max(0, at))
}

/** A source check: links found, each scored and put in a band, then the report. */
export function sourceSteps(r?: SourceRun): Step[] {
  const steps: Step[] = [
    { id: 'question', title: 'Question', detail: 'The answer whose links need checking' },
    { id: 'sources', title: 'Sources', detail: 'Up to 12 links from the answer' },
    { id: 'score', title: 'Score', detail: 'Signals add points, flags and caps take them off, 0 to 100' },
    { id: 'band', title: 'Band', detail: 'Reliable 75+, Mixed 45+, else Unreliable; satire, retracted and unverifiable are named' },
    { id: 'report', title: 'Report', detail: 'An HTML page with every reason' },
  ]
  if (!r) return steps
  steps[0].detail = r.question
  if (!r.done) { steps[2].detail = `${r.sources.length} scored so far`; return light(steps, r.sources.length ? 2 : 1) }
  steps[1].detail = `${r.sources.length} link${r.sources.length === 1 ? '' : 's'}`
  steps[3].detail = summaryLine(r.sources)
  if (!r.report) steps[4] = { ...steps[4], state: 'skip', note: 'No report file' }
  return light(steps, steps.length)
}

/** A model Ollama holds in RAM; it unloads once its idle timer runs out. */
export function localSteps(model?: LocalModel, now = Date.now()): Step[] {
  const steps: Step[] = [
    { id: 'load', title: 'Loaded', detail: model ? `${model.name}, ${(model.bytes / 1e9).toFixed(1)} GB of RAM` : 'Ollama loads the model into RAM on its first call' },
    { id: 'warm', title: 'Kept warm', detail: 'Each call resets the idle timer; the MiroFish local tier and local drafts use it' },
    { id: 'unload', title: 'Unloaded', detail: 'Frees the RAM once the timer runs out' },
  ]
  if (!model) return steps
  if (!model.until) return light(steps, 1)
  const left = Date.parse(model.until) - now
  if (left <= 0) return light(steps, 2)
  steps[1].detail = `Unloads in ${Math.max(1, Math.ceil(left / 60_000))} min unless it is called again`
  return light(steps, 1)
}

/** What Run a test in Setup does, around whichever program it starts. */
export function runSteps(r?: TestLiveRun): Step[] {
  const steps: Step[] = [
    { id: 'ask', title: 'Run a test', detail: 'In Setup: a goal and 2 to 4 options, or seeds for MiroFish' },
    { id: 'folder', title: 'Run folder', detail: 'Options saved as files under ~/.claude/switchboard/testing/live' },
    { id: 'run', title: 'Program', detail: 'crowd-ab or sb-pilot with the picked profile; its last 12 lines show here' },
    { id: 'exit', title: 'Exit', detail: 'Exit 0 is finished, any other code failed; Stop ends it early' },
  ]
  if (!r) return steps
  steps[0].detail = r.goal
  steps[2].detail = `${r.tool === 'crowd' ? 'crowd-ab' : 'sb-pilot'}, ${r.project === '*' ? 'Default' : r.project} profile`
  return r.state === 'done' ? light(steps, steps.length) : r.state === 'running' ? light(steps, 2) : light(steps, r.state === 'failed' ? 3 : 2, 'bad', runEnd(r))
}

/** The profile values that steer a crowd test, as label and value. */
export function crowdSettings(p: TestProfile): [string, string][] {
  const c = p.crowd
  return [
    ['Crowd tests', c.on ? 'On for chats' : 'Off for chats'],
    ['Personas', `${n(c.personas)} per run`],
    ['Orders', ORDERS[c.orders]],
    ['Haiku panel', c.panel ? `${c.panelSize} personas, shuffled order` : 'Off'],
    ['Device mix', `${c.device.phone}% phone, ${c.device.desktop}% desktop, ${c.device.tablet}% tablet`],
    ['Cost cap', `$${c.cap} per run`],
    ['Verdict', c.verdict === 'all-agree' ? 'Every order and the panel agree' : 'Most runs agree'],
  ]
}

export function mirofishSettings(p: TestProfile): [string, string][] {
  const m = p.mirofish, people = m.people.split('\n').filter(l => l.trim()).length
  return [
    ['MiroFish', m.on ? 'On for chats' : 'Off for chats'],
    ['Agents', String(m.agents)],
    ['Rounds', String(m.rounds)],
    ['Model tier', TIER[m.tier]],
    ['People', people ? `${people} named ${people === 1 ? 'person' : 'people'}` : 'From the audience line'],
  ]
}
