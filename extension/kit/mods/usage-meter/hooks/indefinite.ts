import type { EngineInterface } from 'claude-code'
import { add, start } from './feed'
import { handedOff, handoff } from './handoff'
import { decisions } from './handoff-note'
import { homeDir, post, rootOf } from './hub'
import { holding } from './limits'
import type { Run } from './model'
import { redact } from './redact'
import { feed, ind, indDone, indStopped } from './state'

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
  if (b.stopAt !== undefined) return 'stopped by you'
  if (b.maxHours !== undefined && b.maxHours * 3_600_000 - (now - onAt) < 15 * 60_000) return 'time is up'
  if (b.maxCostUsd !== undefined && costUsd !== undefined && costUsd >= b.maxCostUsd) return 'cost cap reached'
  return undefined
}

export const autopilotRound = (n: number, left: string) => `Autopilot is on (round ${n}, ${left}). The user is away: never ask them anything; decide, and write what only they can do (sign-ins, keys, paid steps, device tests) in .switchboard/autopilot/for-you.md. State lives in .switchboard/autopilot/: backlog.md (ranked problems and ideas, each with user value, effort and source) and log.md (one "## Round N" entry per round). 1. Refresh backlog.md from failing checks, this project's to-do and Ideas board items, tester and crowd results under .switchboard/, scout findings, and a short audit for bugs, errors and hard-to-use parts. Rank by user value over effort. 2. Pick the top item that fits in one round. A feature that needs more than one round or changes the product's direction goes to the Ideas board with the idea_add tool and is not built. 3. Before the first edit, snapshot every existing file you will change: \`node ~/.claude/skills/aar/scripts/snapshot.mjs save "autopilot round ${n}" <files>\`. 4. Build it with role subagents, test first. ${IND_DESIGN} 5. Run the project checks. Never delete, skip or weaken a test or check to make it pass. Have a qa agent that did not build it review the diff cold, and run the risk-assess skill. 6. Keep the change only if the checks pass, qa finds no blocker and risk is below High; otherwise restore the snapshot, delete the files the round created and say why. 7. Append "## Round ${n}" to log.md (the item, kept or reverted, checks, what you learned) and update backlog.md. Never commit, release or install during a round. Then end the turn; the next round starts on its own.`
export const scoutRound = (n: number, left: string) => `Autopilot is on (round ${n}, ${left}). This is a scout round: build nothing. The user is away: never ask them anything. Find what would make the product better: 1. If the project has a web UI, run the test-site skill with 3 personas (desktop and phone) against a local build, then group what they hit into backlog.md, not the to-do. 2. Use the deep-research skill with a 15 minute budget on 3 to 5 similar products: what users praise, ask for or complain about. 3. Write 3 to 5 new feature ideas that fit this product and score the best two with the crowd-ab skill against the current app. 4. Add every finding to .switchboard/autopilot/backlog.md with its user value, effort and source; ideas too big for one round go to the Ideas board with the idea_add tool. Append "## Round ${n} (scout)" to .switchboard/autopilot/log.md. Never commit. Then end the turn.`
export const wrapRound = (reason: string) => `Autopilot is stopping (${reason}). Finish or revert the round in progress so every project check passes, and run them all. At the top of .switchboard/autopilot/log.md write a summary: rounds run, kept and reverted, what changed for users, ideas parked, and what is in for-you.md. If this project has its own release step (its CLAUDE.md or memory names one, such as a version bump, package and install), run it once now. Never commit. End with the line \`Autopilot: stopped\`.`

const AUTOPILOT_ASK = 'Autopilot is on: the user is away. Decide yourself and write what only they can do in .switchboard/autopilot/for-you.md.'
const wrapped = new Map<string, number>()
export const IND_ASK_RULE = 'Run indefinitely is on: ask every question only the user can answer now, in one AskUserQuestion round before you start work; after that, decide yourself and note what you decided. Never end a turn with open tasks you can do yourself.'
export type IndCfg = { onAt: number; maxHours?: number; maxCostUsd?: number; gate?: string; autopilot?: true; stopAt?: number }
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
  const pilot = v.autopilot === true ? { autopilot: true as const, stopAt: posNum(v.stopAt) } : {}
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
// Stop on an idle chat sends the wrap through the inbox.
export async function noteWrap($: EngineInterface, text: string) {
  if (text !== wrapRound('stopped by you')) return
  const cfg = await indefiniteCfg($, true)
  if (cfg?.autopilot && cfg.stopAt) wrapped.set(await $.session.id(), cfg.onAt)
}

export async function indefiniteStop($: EngineInterface, answer: string): Promise<string | undefined> {
  const cfg = await indefiniteCfg($, true)
  if (cfg === undefined) return undefined
  const at = cfg.onAt
  const id = await $.session.id()
  const finish = async (reason?: string) => {
    wrapped.delete(id)
    indDone.set(id, at)
    const hours = Math.max(0, (await $.clock.now()) - at) / 3_600_000
    const usd = (await $.session.usage({ breakdown: 'summary' }).catch(() => undefined))?.cost?.usd
    const usage = `used ${typeof usd === 'number' ? `$${usd.toFixed(2)} ` : ''}over ${Math.round(hours * 10) / 10}h`
    await post($, { kind: 'indefinite-done', sessionId: id, usage, ...(reason ? { reason } : {}) }).catch(() => undefined)
  }
  let costUsd: number | undefined
  let end: string | undefined
  if (cfg.autopilot) {
    costUsd = cfg.maxCostUsd === undefined ? undefined : (await $.session.usage({ breakdown: 'summary' }).catch(() => undefined))?.cost?.usd
    end = autopilotEnd(cfg, at, await $.clock.now(), costUsd)
    if (AUTOPILOT_DONE.test(answer) || wrapped.get(id) === at) { await finish(end ?? 'stopped'); return }
  }
  const root = await rootOf($)
  const file = goalPath(root, id)
  const goal = cfg.autopilot ? undefined : await $.fs.read(file).then(String, () => undefined)
  const check = cfg.gate ? undefined : goal?.match(/^Check: `([^`\n]+)`/m)?.[1].trim()
  if (!cfg.autopilot && IND_DONE.test(answer) && !check) { await finish(); return undefined }
  if ((await holding($).catch(() => false)) || feed.pausing !== undefined || feed.handedOff === id || (await handedOff($).catch(() => undefined))) return undefined
  if (end) { wrapped.set(id, at); return wrapRound(end) }
  indStopped.set(id, at)
  let failed = ''
  const gate = cfg.gate ?? check
  if (gate) {
    const g = await runGate($, gate, check ? root : undefined)
    if (g.ok && !cfg.autopilot) { await finish(`gate passed: ${gate}`); return undefined }
    if (!g.ok) failed = `\n\nThe gate \`${gate}\` failed. Its last output:\n${redact(g.out)}`
  }
  if (cfg.autopilot) {
    const current = gate ? await indefiniteCfg($, true) : cfg
    if (!current?.autopilot || current.onAt !== at || wrapped.get(id) === at) return
    const now = await $.clock.now()
    const end = autopilotEnd(current, at, now, costUsd)
    if (end) { wrapped.set(id, at); return wrapRound(end) }
    const n = roundNo(await $.fs.read(`${root}/${AUTOPILOT_DIR}/log.md`).then(String, () => undefined))
    return (isScout(n) ? scoutRound : autopilotRound)(n, timeLeft(current, at, now)) + failed
  }
  if (cfg.maxHours !== undefined || cfg.maxCostUsd !== undefined) {
    const hours = ((await $.clock.now()) - at) / 3_600_000
    const usd = (await $.session.usage({ breakdown: 'summary' }).catch(() => undefined))?.cost?.usd
    if ((cfg.maxHours !== undefined && hours >= cfg.maxHours) || (cfg.maxCostUsd !== undefined && typeof usd === 'number' && usd >= cfg.maxCostUsd)) {
      await finish('budget reached (not a success)')
      return undefined
    }
  }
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
