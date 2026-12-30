import type { EngineInterface } from 'claude-code'
import { add, start } from './feed'
import { OWN, handedOff, handoff, liveAgents } from './handoff'
import { decisions } from './handoff-note'
import { homeDir, post, rootOf, tellDropped } from './hub'
import { heldNow, holding } from './limits'
import type { Run } from './model'
import { redact } from './redact'
import { feed, ind, indDone, indStopped, st } from './state'

// indefinite.json holds a start time or an IndCfg per chat.
export const IND_READ_MS = 5_000
export const IND_ASK_MS = 15 * 60_000
export const IND_DONE = /^Run indefinitely: done\s*$/m
// Kept word for word with Switchboard's extension/src/hub/indefinite.ts.
export const IND_DESIGN = 'If the round changes UI or UX, build two versions on localhost behind a toggle: Safe (proven patterns from the project and the design library) and Explore (a bolder take from ~/.claude/switchboard/design-md/SOURCES.md); have a qa agent that built neither run crowd-ab on both, keep the winner, log its result in .switchboard/design-rounds.md, and start the next UI round from the winner with a fresh Safe and Explore pair.'
export const IND_ROUND = `Run indefinitely is on. Do another round: audit the project for bugs, errors, user problems and hard-to-use parts; fix them; add components that would help this project; run the checks; dispatch role subagents as needed. ${IND_DESIGN} Before the done line, run the risk-assess skill on the round's changes and fix or split what it rates High or Critical. Decide everything yourself and note decisions. Never commit. When nothing is left you can improve, end with the line \`Run indefinitely: done\`.`
export const AUTOPILOT_DONE = /^Autopilot: stopped\s*$/m
export const AUTOPILOT_DIR = '.switchboard/autopilot'
export const roundNo = (logText: string | undefined) => (logText?.match(/^## Round \d+/gm)?.length ?? 0) + 1
export const isScout = (n: number) => n % 4 === 0
export const timeLeft = (b: IndCfg, onAt: number, now: number) =>
  b.maxHours === undefined ? 'until stopped' : `${Math.max(0, b.maxHours - (now - onAt) / 3_600_000).toFixed(1)} h left`

export function autopilotEnd(b: IndCfg, onAt: number, now: number, costUsd: number | undefined) {
  // First: past the cap a run gets one wrap-up turn, however it came to stop.
  if (b.maxCostUsd !== undefined && costUsd !== undefined && costUsd >= b.maxCostUsd) return 'cost cap reached'
  if (b.stopAt !== undefined) return 'stopped by you'
  if (b.maxHours !== undefined && b.maxHours * 3_600_000 - (now - onAt) < 15 * 60_000) return 'time is up'
  return undefined
}

/** Where one run writes what it does, named by when it began, so an earlier run or another chat's never mixes in. */
export const runFile = (on: number) => `run-${on}.json`
export const autopilotRound = (n: number, left: string, on: number) => `Autopilot is on (round ${n}, ${left}). The user is away: never ask them anything; decide, and write what only they can do (sign-ins, keys, paid steps, device tests) in .switchboard/autopilot/for-you.md. State lives in .switchboard/autopilot/: backlog.md (ranked problems and ideas, each with user value, effort and source) and log.md (one "## Round N" entry per round). 1. Refresh backlog.md from failing checks, this project's to-do and Ideas board items, tester and crowd results under .switchboard/, scout findings, and a short audit for bugs, errors and hard-to-use parts. Rank by user value over effort. 2. Pick the top item that fits in one round. A feature that needs more than one round or changes the product's direction goes to the Ideas board with the idea_add tool and is not built. Then write .switchboard/autopilot/${runFile(on)}, this run's own file, which the user watches while you work, in plain words: {"rounds": 1, "now": "The item you work on, in one sentence", "items": [], "you": []}. Keep the items it already has. 3. Before the first edit, snapshot every existing file you will change: \`node ~/.claude/skills/aar/scripts/snapshot.mjs save "autopilot round ${n}" <files>\`. 4. Build it with role subagents, test first. ${IND_DESIGN} 5. Run the project checks. Never delete, skip or weaken a test or check to make it pass. Have a qa agent that did not build it review the diff cold, and run the risk-assess skill. 6. Keep the change only if the checks pass, qa finds no blocker and risk is below High; otherwise restore the snapshot, delete the files the round created and say why. 7. Append "## Round ${n}" to log.md (the item, kept or reverted, checks, what you learned) and update backlog.md. Add the item to "items" in ${runFile(on)} as {"text": "What changed for users, in one sentence", "kept": true, "check": "What proved it, or why it was taken back", "see": "The page, file or command that shows it"}. Never commit, release or install during a round. Then end the turn; the next round starts on its own.`
export const scoutRound = (n: number, left: string, on: number) => `Autopilot is on (round ${n}, ${left}). This is a scout round: build nothing. The user is away: never ask them anything. Set "now" in .switchboard/autopilot/${runFile(on)}, the file the user watches, to what you look for, and keep the rest: {"rounds": 1, "now": "", "items": [], "you": []}. Find what would make the product better: 1. If the project has a web UI, run the test-site skill with 3 personas (desktop and phone) against a local build, then group what they hit into backlog.md, not the to-do. 2. Use the deep-research skill with a 15 minute budget on 3 to 5 similar products: what users praise, ask for or complain about. 3. Write 3 to 5 new feature ideas that fit this product and score the best two with the crowd-ab skill against the current app. 4. Add every finding to .switchboard/autopilot/backlog.md with its user value, effort and source; ideas too big for one round go to the Ideas board with the idea_add tool. Append "## Round ${n} (scout)" to .switchboard/autopilot/log.md. Never commit. Then end the turn.`
export const wrapRound = (reason: string, on: number) => `Autopilot is stopping (${reason}). Start nothing new, and leave nothing half done. 1. Finish the item you are on, and everything that belongs to it: what it depends on, what it changed or broke elsewhere (callers, tests, docs, each screen that shows it), and any backlog.md item it needs to work without bugs. Wait for subagents still working on it. 2. Run every project check and have a qa agent that did not build it review the whole change cold. Fix what they find and check again until both are clean. Take the item back (restore its snapshot, delete the files it created) only when it cannot be made to work, and say why. 3. At the top of .switchboard/autopilot/log.md write a summary: rounds run, kept and reverted, what changed for users, ideas parked, and what is in for-you.md. Write the same to this run's own file, .switchboard/autopilot/${runFile(on)}, which the user reviews item by item, in plain words, without "now", with every item of this run and in this shape: {"rounds": 3, "items": [{"text": "What changed for users, in one sentence", "kept": true, "check": "What proved it, or why it was taken back", "see": "The page, file or command that shows it"}], "checks": "The final check results in one line", "you": ["Each step that waits for the user"]}. 4. If this project has its own release step (its CLAUDE.md or memory names one, such as a version bump, package and install), run it once now. Never commit. End with the line \`Autopilot: stopped\` only when all of this is done.`
/** After a wrap-up turn that ended without the closing line. */
export const wrapMore = (reason: string) => `Autopilot is still stopping (${reason}): your last turn ended without the line \`Autopilot: stopped\`. Start nothing new. Carry on where you were: finish the item and everything that belongs to it, get the project checks and the cold qa review clean, then write the summary and the run's own file and run the release step if they are not done. If only a wait for the user is left, put it in for-you.md. Then end with that line.`
/** Wrap-up turns a chat gets before the run ends without its closing line. Past a cost cap it gets one. */
export const wrapMax = (reason: string) => (reason === 'cost cap reached' ? 1 : 6)
export const unfinished = (reason: string) => `${reason}, the last item may not be finished`

const AUTOPILOT_ASK = 'Autopilot is on: the user is away. Decide yourself and write what only they can do in .switchboard/autopilot/for-you.md.'
// Wrap-up turns sent, for the run that began at on.
const wraps = new Map<string, { on: number; n: number }>()
const wrapsOf = (id: string, on: number) => (wraps.get(id)?.on === on ? wraps.get(id)!.n : 0)
function nextWrap(id: string, on: number, end: string): string {
  const n = wrapsOf(id, on)
  wraps.set(id, { on, n: n + 1 })
  return n ? wrapMore(end) : wrapRound(end, on)
}
// When stop was typed; a time set later (setAt) takes it back.
const asked = new Map<string, number>()
const isTyped = (id: string, c: IndCfg) => (asked.get(id) ?? 0) >= Math.max(c.onAt, c.setAt ?? 0)
const GO_ON = /^\W*(?:(?:please|ok(?:ay)?|no|wait|actually)\W+)*(?:keep\s+(?:it\s+)?(?:going|running|working)|continue|resume|carry\s+on|don'?t\s+stop)\b/i
let heard = 0, wentOn = 0
// The stop words of the message box, kept in step with Switchboard's extension/src/hub/loop.ts (POLITE to stopped).
const POLITE = String.raw`(?:(?:ok|okay|yes|no|please|pls|plz|now|hey|so|also|actually|wait|thanks|thank you|good|great|cool|and|then|just|you can|can you|could you|let's|lets|i want to|go ahead and|that's enough|thats enough|enough|i'm back|im back|i am back|finish up and|wrap up and|finish this and|finish (?:this|the) round (?:and|then))\s)*`
const ROUND = String.raw`(?:\s(?:mode|loop|run|now|please|pls|plz|here|today|for now|for today|for me|thanks|then|i'm back|im back|i am back|after this(?: round)?|after the round|when (?:you finish |you're done with )?this round(?: is done| ends)?))*`
const VERB = String.raw`(?:stop|pause|end|cancel|quit|exit|disable|(?:turn|switch) off)(?: running)?(?: the| this)?`
/** "until I'm back" after a stop still means now. */
const STOP_END = `${ROUND}(?: (?:untill?|till) (?:i|i'm|we|tomorrow|later|told|further notice)\\b(?: \\S+){0,6})?$`
const STOP = new RegExp(`^${POLITE}(?:${VERB} autopilot|(?:(?:turn|switch) )?(?:the )?autopilot off)${STOP_END}`)
const STOP_AND = new RegExp(`^${POLITE}(?:${VERB} autopilot|(?:(?:turn|switch) )?(?:the )?autopilot off)${ROUND} (?:and|then) (?!(?:goal|timer|turn (?:mode|loop)|proactive|on)\\b)`)
/** A whole message that only says stop. */
const STOP_BARE = new RegExp(`^${POLITE}(?:stop|pause|end|quit|(?:turn|switch) (?:it )?off)(?: (?:it|this|the loop|the run|working|running|everything))*${STOP_END}`)
const IF = '(?:if|when(?:ever)?|once(?! again)|after(?! all)|as soon as|the moment)'
/** A condition on the clauses after it: "when it is done, stop autopilot", not "it breaks when zoomed, stop autopilot". */
const COND = new RegExp(`^${POLITE}(?:only )?${IF}\\b(?! you can$)|\\b(?:and|but|only) ${IF}\\b|\\b(?:untill?|till|unless)\\b`)
const IF_NEXT = new RegExp(`^(?:but )?(?:(?:only )?(?:${IF}|unless)|not (?:yet|now|untill?|before))\\b(?! (?:you finish )?(?:this|the) round)`)
const TIMED = /\d ?[mhd]\b|\b(?:min(?:ute)?|hour|hr|day|week)s?\b/
const QUOTED = /```[\s\S]*?```|"[^"\n]*"|\u201c[^\u201d\n]*\u201d|`[^`\n]*`|^[ \t]*[-*>\u2022][ \t].*$/gm
const TOLD = /(?:\(|\b(?:says?|reads?|type[sd]?|typing|called|named|label(?:l?ed)?|phrases?|words?|texts?|examples?|cases|bug|issue|button|message|prompt|command):)\s*(?=[^,:()\n]*autopilot)/g
/** Without the stops that are only talked about: quoted, in a list, or after "the button says:". A line that goes on is a clause of its sentence. */
const spoken = (t: string) => t.replace(QUOTED, ' x ').replace(/[ \t]+/g, ' ').replace(TOLD, ' x ').replace(/(?<![.!?;\n] ?)\n(?!\s*\n)/g, ', ')
const QUESTION = /^\W*(?:how|why|what|when|where|which|who|does|did|do|is|are|was|were|has)\b.*\?[.!;\s]*$/
const words = (t: string) => t.replace(/[^\w'/]+/g, ' ').trim()
const lower = (text: string) => text.toLowerCase().replace(/\u2019/g, "'").replace(/\bauto[\s-]pilot\b/g, 'autopilot')
/** True when the message is a stop and nothing else. */
const onlyStop = (text: string) => [STOP_BARE, STOP].some(re => re.test(words(lower(text))))
/** True when a message a person typed asks to end Autopilot, also in one clause of it. A long paste may quote the words. */
export function saysStop(text: string): boolean {
  if (onlyStop(text)) return true
  if (text.length > 4_000) return false
  const lines = spoken(lower(text)).replace(/([.!?;])\s+/g, '$1\n').split(/\n+/).filter(s => s && !QUESTION.test(s))
  return lines.some((s, n) => {
    const parts = s.split(/[,:()]|\s-\s/).map(words)
    const i = parts.findIndex(p => STOP.test(p) || STOP_AND.test(p)), first = parts.slice(0, i)
    if (i < 0 || first.some(p => COND.test(p)) || IF_NEXT.test(parts[i + 1] ?? '')) return false
    const timed = i === 0 ? TIMED.test(lines[n - 1] ?? '') : first.some(p => TIMED.test(p))
    return !timed || !/^then\b/.test(parts[i]!)
  })
}
export const IND_ASK_RULE = 'Run indefinitely is on: ask every question only the user can answer now, in one AskUserQuestion round before you start work; after that, decide yourself and note what you decided. Never end a turn with open tasks you can do yourself.'
export type IndCfg = { onAt: number; maxHours?: number; maxCostUsd?: number; gate?: string; autopilot?: true; stopAt?: number; setAt?: number }
export const IND_GATE_MS = 600_000
export const IND_GATE_LINES = 20
export const gateShell = (gate: string, windows: boolean) => windows ? ['cmd.exe', '/d', '/s', '/c', gate] : ['/bin/sh', '-c', gate]
export const posNum = (v: unknown) => (typeof v === 'number' && v > 0 ? v : undefined)
/** This chat's flag as a config: a plain number is just onAt. Missing, broken or already ended means off. */
export async function indefiniteCfg($: EngineInterface, refresh = false): Promise<IndCfg | undefined> {
  const now = await $.clock.now()
  if (refresh || now - ind.at >= IND_READ_MS) {
    ind.at = now
    try { ind.flags = JSON.parse(String(await $.fs.read(`${await homeDir($)}/.claude/switchboard/indefinite.json`))) ?? {} } catch { ind.flags = {} }
  }
  const id = await $.session.id()
  const v = ind.flags[id] as Partial<IndCfg> | number | undefined
  const onAt = typeof v === 'object' && v !== null ? v.onAt : v
  if (typeof onAt !== 'number' || indDone.get(id) === onAt) return undefined
  if (typeof v === 'number' || v === undefined) return { onAt }
  const pilot = v.autopilot === true ? { autopilot: true as const, stopAt: posNum(v.stopAt), setAt: posNum(v.setAt) } : {}
  return { onAt, ...pilot, maxHours: posNum(v.maxHours), maxCostUsd: posNum(v.maxCostUsd), gate: typeof v.gate === 'string' && v.gate.trim() ? v.gate.trim() : undefined }
}
/** onAt when Run indefinitely is on for this chat, else undefined. */
export async function indefiniteOn($: EngineInterface): Promise<number | undefined> {
  return (await indefiniteCfg($))?.onAt
}
export const tailLines = (text: string) => text.trim().split('\n').slice(-IND_GATE_LINES).join('\n')
/** Gate exit 0 passes; anything else, or a gate that cannot run, fails with its output tail. */
export async function runGate($: EngineInterface, gate: string, cwd?: string): Promise<{ ok: true } | { ok: false; out: string }> {
  try {
    const r = await $.process.run(gateShell(gate, (await $.env.get('OS')) === 'Windows_NT'), { cwd: cwd ?? (await $.session.cwd()), timeoutMs: IND_GATE_MS })
    return r.exitCode === 0 ? { ok: true } : { ok: false, out: tailLines(`${r.stdout}\n${r.stderr}`) }
  } catch (err) {
    return { ok: false, out: `gate did not finish: ${err instanceof Error ? err.message : String(err)}` }
  }
}
// A /goal file at the project root steers its rounds; its Check line is the gate when the hub sets none, and the done line alone cannot pass it.
export const goalPath = (root: string, id: string) => `${root}/.switchboard/goals/${id}.md`
export const goalRound = (file: string) => `Run indefinitely is on with a goal in ${file}. Do another round toward it: build or fix what is still missing, test every function it names against how it should work, run its check and the project checks, dispatch role subagents as needed. ${IND_DESIGN} Before the done line, run the risk-assess skill on the round's changes and fix or split what it rates High or Critical. Decide everything yourself and note decisions in the goal file. Never commit. When every point in the goal works with no issues and its check passes, end with the line \`Run indefinitely: done\`.`
/** A fresh chat copies the /goal file of the chat it took over from (the note path ends -<id8>.md); returns the new path. */
export async function carryGoal($: EngineInterface, note: string): Promise<string | undefined> {
  const old = /-([0-9a-f]{8})\.md$/.exec(note)?.[1]
  if (!old || (await indefiniteCfg($, true))?.autopilot) return undefined
  const root = await rootOf($)
  const dir = `${root}/.switchboard/goals`
  const from = (await $.fs.list(dir).catch(() => [])).find(e => e.name.startsWith(old) && e.name.endsWith('.md'))
  if (!from) return undefined
  const to = goalPath(root, await $.session.id())
  if (await $.fs.read(to).then(() => true, () => false)) return to
  await $.fs.write(to, String(await $.fs.read(`${dir}/${from.name}`)))
  return to
}
// Stop on an idle chat sends the wrap through the inbox; stop typed in the terminal gets it at the turn's end.
/** A stop typed in the terminal is known only here, so a handoff passes it on. */
export async function typedStop($: EngineInterface): Promise<boolean> {
  const id = await $.session.id(), cfg = asked.has(id) ? await indefiniteCfg($) : undefined
  return !!cfg?.autopilot && isTyped(id, cfg)
}
export async function noteWrap($: EngineInterface, text: string) {
  const wrap = text.startsWith('Autopilot is stopping (stopped by you)')
  // Two typed mid-turn arrive together: the last one counts, not the one read last.
  const n = ++heard
  if (!wrap && GO_ON.test(text)) { wentOn = n; asked.delete(await $.session.id()) }
  if (!wrap && !onlyStop(text)) return
  const cfg = await indefiniteCfg($, true)
  if (!cfg?.autopilot || (!wrap && n < wentOn)) return
  if (!wrap) asked.set(await $.session.id(), await $.clock.now())
  else if (cfg.stopAt) wraps.set(await $.session.id(), { on: cfg.onAt, n: 1 })
}

// API errors that pass by themselves; a limit has its own resume, and a login or bill needs the user.
const PASSING = new Set(['server_error', 'overloaded', 'unknown', 'max_output_tokens'])
/** A turn an API error killed (lost connection, the Mac asleep) gets no Stop, so a running loop would sit idle: try again after 1 min, then 2, up to 30. */
export async function noteCut($: EngineInterface, error: string) {
  if (!PASSING.has(error) || !(await indefiniteCfg($, true))) return
  const tries = (st.cut?.tries ?? 0) + 1
  st.cut = { tries, due: (await $.clock.now()) + Math.min(30, 2 ** (tries - 1)) * 60_000 }
}
export async function retryCut($: EngineInterface) {
  const now = await $.clock.now()
  if (!st.cut || now < st.cut.due) return
  const cut = st.cut
  cut.due = Infinity
  const cfg = await indefiniteCfg($, true)
  if (!cfg || (await heldNow($)) || feed.pausing !== undefined || (await handedOff($).catch(() => undefined))) return
  st.spin.at = now
  const wrap = cut.setAt === cfg.setAt ? cut.wrap : undefined, w = wrap ? wraps.get(await $.session.id()) : undefined
  if (w) w.n++
  try {
    const text = wrap ? OWN + wrap : cut.rest
      ? `${OWN}the loop is still on; it paused because the last rounds did no work. If a limit or a running job held you, check it again now, then carry on.`
      : `${OWN}the last turn was cut off by a connection or server error. Carry on from where you stopped. Resume any subagents cut off with SendMessage.`
    const { drop } = await $.prompt.submit({ text })
    if (drop !== undefined) { if (w) w.n--; await tellDropped($, text, drop) }
  } catch { cut.due = now + 60_000; if (w) w.n-- }
}

/** A stopping chat whose subagents never report is asked again after this. */
const WAIT_MS = 30 * 60_000
const SPIN_MS = 20_000
/** True after 3 rounds in a row that ended within seconds (a chat that thinks a limit holds it): Claude Code would end the turn for good at the 9th, so the loop rests 5 min, then 10, up to 30. */
function resting(began: number, now: number) {
  const s = st.spin
  s.n = s.at && began - s.at < SPIN_MS ? s.n + 1 : 0
  if (!s.n) s.rests = 0
  s.at = now
  if (s.n < 3) return false
  st.cut = { tries: 0, due: now + Math.min(30, 5 * 2 ** s.rests++) * 60_000, rest: true }
  return true
}

export async function indefiniteStop($: EngineInterface, answer: string): Promise<string | undefined> {
  st.cut = undefined
  const began = await $.clock.now()
  const cfg = await indefiniteCfg($, true)
  if (cfg === undefined) return undefined
  const at = cfg.onAt
  const id = await $.session.id()
  const finish = async (reason?: string) => {
    wraps.delete(id)
    asked.delete(id)
    indDone.set(id, at)
    const hours = Math.max(0, (await $.clock.now()) - at) / 3_600_000
    const usd = (await $.session.usage({ breakdown: 'summary' }).catch(() => undefined))?.cost?.usd
    const usage = `used ${typeof usd === 'number' ? `$${usd.toFixed(2)} ` : ''}over ${Math.round(hours * 10) / 10}h`
    await post($, { kind: 'indefinite-done', sessionId: id, usage, ...(reason ? { reason } : {}) }).catch(() => undefined)
  }
  let costUsd: number | undefined
  const endOf = (c: IndCfg, now: number) => autopilotEnd(isTyped(id, c) ? { ...c, stopAt: asked.get(id) } : c, at, now, costUsd)
  let end: string | undefined, waits = false
  if (cfg.autopilot) {
    costUsd = cfg.maxCostUsd === undefined ? undefined : (await $.session.usage({ breakdown: 'summary' }).catch(() => undefined))?.cost?.usd
    end = endOf(cfg, await $.clock.now())
    if (end && AUTOPILOT_DONE.test(answer)) { await finish(end); return }
    const n = wrapsOf(id, at)
    // Its own subagents still work on the item: their reports wake it, so waiting uses up no turn.
    waits = !!end && n > 0 && n <= wrapMax(end) && (await liveAgents($)).length > 0
    if (end && !waits && n >= wrapMax(end)) { await finish(unfinished(end)); return }
    // More time was given after the wrap-up went out.
    if (!end) wraps.delete(id)
  }
  const root = await rootOf($)
  const file = goalPath(root, id)
  const goal = cfg.autopilot ? undefined : await $.fs.read(file).then(String, () => undefined)
  const check = cfg.gate ? undefined : goal?.match(/^Check: `([^`\n]+)`/m)?.[1].trim()
  if (!cfg.autopilot && IND_DONE.test(answer) && !check) { await finish(); return undefined }
  if (await holding($).catch(() => false)) {
    // Marks the hold as mid-work, so the reset resumes the loop.
    await heldNow($).catch(() => undefined)
    return undefined
  }
  if (st.boxed || feed.pausing !== undefined || feed.handedOff === id || (await handedOff($).catch(() => undefined))) return undefined
  if (end) {
    const now = await $.clock.now()
    if (waits) st.cut = { tries: 0, due: now + WAIT_MS, rest: true }
    else if (!wrapsOf(id, at) || !resting(began, now)) return nextWrap(id, at, end)
    Object.assign(st.cut!, { wrap: wrapMore(end), setAt: cfg.setAt })
    return undefined
  }
  indStopped.set(id, at)
  let failed = ''
  const gate = cfg.gate ?? check
  if (gate) {
    const g = await runGate($, gate, check ? root : undefined)
    if (g.ok && !cfg.autopilot) { await finish(`gate passed: ${gate}`); return undefined }
    if (!g.ok) failed = `\n\nThe gate \`${gate}\` failed. Its last output:\n${redact(g.out)}`
    // One may have come in while the gate ran.
    if (st.boxed) return undefined
  }
  if (cfg.autopilot) {
    const current = gate ? await indefiniteCfg($, true) : cfg
    if (!current?.autopilot || current.onAt !== at || wrapsOf(id, at)) return
    const now = await $.clock.now()
    const end = endOf(current, now)
    if (end) return nextWrap(id, at, end)
    if (resting(began, now)) return undefined
    const n = roundNo(await $.fs.read(`${root}/${AUTOPILOT_DIR}/log.md`).then(String, () => undefined))
    return (isScout(n) ? scoutRound : autopilotRound)(n, timeLeft(current, at, now), at) + failed
  }
  if (cfg.maxHours !== undefined || cfg.maxCostUsd !== undefined) {
    const hours = ((await $.clock.now()) - at) / 3_600_000
    const usd = (await $.session.usage({ breakdown: 'summary' }).catch(() => undefined))?.cost?.usd
    if ((cfg.maxHours !== undefined && hours >= cfg.maxHours) || (cfg.maxCostUsd !== undefined && typeof usd === 'number' && usd >= cfg.maxCostUsd)) {
      await finish('budget reached (not a success)')
      return undefined
    }
  }
  if (resting(began, await $.clock.now())) return undefined
  return (goal === undefined ? IND_ROUND : goalRound(file)) + failed
}
/** Deny text for asking the user while on; AskUserQuestion is open until the first stop or 15 min after on, the up-front round. */
export async function indefiniteDenial($: EngineInterface, tool: string): Promise<string | undefined> {
  if (tool !== 'AskUserQuestion' && tool !== 'mcp__switchboard__ask') return undefined
  const cfg = await indefiniteCfg($, true)
  if (!cfg) return undefined
  if (cfg.autopilot) return AUTOPILOT_ASK
  const at = cfg.onAt
  // A handoff chat carries an old onAt, so the window keeps it from asking again.
  if (tool === 'AskUserQuestion' && indStopped.get(await $.session.id()) !== at && (await $.clock.now()) - at < IND_ASK_MS) return undefined
  return 'Run indefinitely is on: decide yourself and say what you decided.'
}
/** The ask rule to use while on, else undefined. */
export async function indefiniteAsk($: EngineInterface) {
  const cfg = await indefiniteCfg($).catch(() => undefined)
  return cfg?.autopilot ? AUTOPILOT_ASK : cfg ? IND_ASK_RULE : undefined
}
