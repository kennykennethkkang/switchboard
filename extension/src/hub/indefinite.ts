import * as fs from 'node:fs'
import * as path from 'node:path'
import { redact } from './brain'
import type { ChatProgress, ChatRow, IndefiniteBudget } from './types'

/** The line that ends Run indefinitely; the usage-meter mod's IND_DONE for Claude chats. */
export const INDEFINITE_DONE = /^Run indefinitely: done\s*$/m
/** UI rounds: a Safe and an Explore version, crowd-ab picks; the mod's IND_DESIGN. */
export const DESIGN_ROUND = 'If the round changes UI or UX, build two versions on localhost behind a toggle: Safe (proven patterns from the project and the design library) and Explore (a bolder take from ~/.claude/switchboard/design-md/SOURCES.md); have a qa agent that built neither run crowd-ab on both, keep the winner, log its result in .switchboard/design-rounds.md, and start the next UI round from the winner with a fresh Safe and Explore pair.'
/** The next-round prompt, as the usage-meter mod's IND_ROUND sends it to a Claude chat. */
export const INDEFINITE_ROUND = `Run indefinitely is on. Do another round: audit the project for bugs, errors, user problems and hard-to-use parts; fix them; add components that would help this project; run the checks; dispatch role subagents as needed. ${DESIGN_ROUND} Before the done line, run the risk-assess skill on the round's changes and fix or split what it rates High or Critical. Decide everything yourself and note decisions. Never commit. When nothing is left you can improve, end with the line \`Run indefinitely: done\`.`

export const AUTOPILOT_DONE = /^Autopilot: stopped\s*$/m
export const AUTOPILOT_DIR = '.switchboard/autopilot'
export const roundNo = (logText: string | undefined) => (logText?.match(/^## Round \d+/gm)?.length ?? 0) + 1
export const isScout = (n: number) => n % 4 === 0
export const timeLeft = (b: IndefiniteBudget, onAt: number, now: number) =>
  b.maxHours === undefined ? 'until stopped' : `${Math.max(0, b.maxHours - (now - onAt) / 3_600_000).toFixed(1)} h left`

export function autopilotEnd(b: IndefiniteBudget, onAt: number, now: number, costUsd: number | undefined) {
  // First: past the cap a run gets one wrap-up turn, however it came to stop.
  if (b.maxCostUsd !== undefined && costUsd !== undefined && costUsd >= b.maxCostUsd) return 'cost cap reached'
  if (b.stopAt !== undefined) return 'stopped by you'
  if (b.maxHours !== undefined && b.maxHours * 3_600_000 - (now - onAt) < 15 * 60_000) return 'time is up'
  return undefined
}

/** Where one run writes what it does, named by when it began, so an earlier run or another chat's never mixes in. */
export const runFile = (on: number) => `run-${on}.json`
export const autopilotRound = (n: number, left: string, on: number) => `Autopilot is on (round ${n}, ${left}). The user is away: never ask them anything; decide, and write what only they can do (sign-ins, keys, paid steps, device tests) in .switchboard/autopilot/for-you.md. State lives in .switchboard/autopilot/: backlog.md (ranked problems and ideas, each with user value, effort and source) and log.md (one "## Round N" entry per round). 1. Refresh backlog.md from failing checks, this project's to-do and Ideas board items, tester and crowd results under .switchboard/, scout findings, and a short audit for bugs, errors and hard-to-use parts. Rank by user value over effort. 2. Pick the top item that fits in one round. A feature that needs more than one round or changes the product's direction goes to the Ideas board with the idea_add tool and is not built. Then write .switchboard/autopilot/${runFile(on)}, this run's own file, which the user watches while you work, in plain words: {"rounds": 1, "now": "The item you work on, in one sentence", "items": [], "you": []}. Keep the items it already has. 3. Before the first edit, snapshot every existing file you will change: \`node ~/.claude/skills/aar/scripts/snapshot.mjs save "autopilot round ${n}" <files>\`. 4. Build it with role subagents, test first. ${DESIGN_ROUND} 5. Run the project checks. Never delete, skip or weaken a test or check to make it pass. Have a qa agent that did not build it review the diff cold, and run the risk-assess skill. 6. Keep the change only if the checks pass, qa finds no blocker and risk is below High; otherwise restore the snapshot, delete the files the round created and say why. 7. Append "## Round ${n}" to log.md (the item, kept or reverted, checks, what you learned) and update backlog.md. Add the item to "items" in ${runFile(on)} as {"text": "What changed for users, in one sentence", "kept": true, "check": "What proved it, or why it was taken back", "see": "The page, file or command that shows it"}. Never commit, release or install during a round. Then end the turn; the next round starts on its own.`
export const scoutRound = (n: number, left: string, on: number) => `Autopilot is on (round ${n}, ${left}). This is a scout round: build nothing. The user is away: never ask them anything. Set "now" in .switchboard/autopilot/${runFile(on)}, the file the user watches, to what you look for, and keep the rest: {"rounds": 1, "now": "", "items": [], "you": []}. Find what would make the product better: 1. If the project has a web UI, run the test-site skill with 3 personas (desktop and phone) against a local build, then group what they hit into backlog.md, not the to-do. 2. Use the deep-research skill with a 15 minute budget on 3 to 5 similar products: what users praise, ask for or complain about. 3. Write 3 to 5 new feature ideas that fit this product and score the best two with the crowd-ab skill against the current app. 4. Add every finding to .switchboard/autopilot/backlog.md with its user value, effort and source; ideas too big for one round go to the Ideas board with the idea_add tool. Append "## Round ${n} (scout)" to .switchboard/autopilot/log.md. Never commit. Then end the turn.`
export const wrapRound = (reason: string, on: number) => `Autopilot is stopping (${reason}). Start nothing new, and leave nothing half done. 1. Finish the item you are on, and everything that belongs to it: what it depends on, what it changed or broke elsewhere (callers, tests, docs, each screen that shows it), and any backlog.md item it needs to work without bugs. Wait for subagents still working on it. 2. Run every project check and have a qa agent that did not build it review the whole change cold. Fix what they find and check again until both are clean. Take the item back (restore its snapshot, delete the files it created) only when it cannot be made to work, and say why. 3. At the top of .switchboard/autopilot/log.md write a summary: rounds run, kept and reverted, what changed for users, ideas parked, and what is in for-you.md. Write the same to this run's own file, .switchboard/autopilot/${runFile(on)}, which the user reviews item by item, in plain words, without "now", with every item of this run and in this shape: {"rounds": 3, "items": [{"text": "What changed for users, in one sentence", "kept": true, "check": "What proved it, or why it was taken back", "see": "The page, file or command that shows it"}], "checks": "The final check results in one line", "you": ["Each step that waits for the user"]}. 4. If this project has its own release step (its CLAUDE.md or memory names one, such as a version bump, package and install), run it once now. Never commit. End with the line \`Autopilot: stopped\` only when all of this is done.`
/** After a wrap-up turn that ended without the closing line. */
export const wrapMore = (reason: string) => `Autopilot is still stopping (${reason}): your last turn ended without the line \`Autopilot: stopped\`. Start nothing new. Carry on where you were: finish the item and everything that belongs to it, get the project checks and the cold qa review clean, then write the summary and the run's own file and run the release step if they are not done. If only a wait for the user is left, put it in for-you.md. Then end with that line.`
/** Wrap-up turns a chat gets before the run ends without its closing line. Past a cost cap it gets one. */
export const wrapMax = (reason: string) => (reason === 'cost cap reached' ? 1 : 6)
export const unfinished = (reason: string) => `${reason}, the last item may not be finished`

type Turn = { autopilot?: boolean; /** Autopilot's end reason, once it has one. */ end?: string; /** Wrap-up turns sent. */ wraps?: number; on: number | undefined; answer?: string; aborted?: boolean; held?: boolean }

/**
 * What a Codex chat's ended turn needs under Run indefinitely (the mod's Stop rules): 'done' when its last answer carries the
 * closing line, 'send' for another round, nothing otherwise. Never while it works, asks (needs-you, the closing question
 * included), was interrupted, or is held (approved, handed off, archived, usage pause). once: a turn is nudged once, by its mtime.
 */
export function codexRound(chat: ChatRow, progress: ChatProgress | undefined, t: Turn, once: Map<string, number>): 'send' | 'done' | undefined {
  if (t.on === undefined || chat.ai !== 'codex' || chat.status !== 'idle' || chat.updatedAt === undefined || chat.updatedAt <= t.on) return undefined
  if (once.get(chat.sessionId) === chat.updatedAt) return undefined
  if (progress?.state === 'working' || progress?.state === 'needs-you' || t.aborted) return undefined
  if (t.autopilot ? t.end && ((t.wraps ?? 0) >= wrapMax(t.end) || AUTOPILOT_DONE.test(t.answer ?? '')) : t.answer && INDEFINITE_DONE.test(t.answer)) return 'done'
  if (t.held) return undefined
  return 'send'
}

/** The gate cap, as the usage-meter mod's IND_GATE_MS. */
export const GATE_MS = 10 * 60_000
export type GateExec = (cmd: string, cwd: string, timeoutMs: number) => Promise<{ code: number; out: string }>

/** Runs the gate through exec (sh -c in the chat's folder); a failure keeps the last 20 output lines, redacted. */
export async function runGate(gate: string, cwd: string, exec: GateExec): Promise<{ ok: true } | { ok: false; out: string }> {
  try {
    const r = await exec(gate, cwd, GATE_MS)
    return r.code === 0 ? { ok: true } : { ok: false, out: redact(r.out.trim().split('\n').slice(-20).join('\n')) }
  } catch (err) {
    return { ok: false, out: redact(`gate did not finish: ${err instanceof Error ? err.message : String(err)}`) }
  }
}

/** The end reason when a cap is spent; an unknown cost never trips the cost cap. */
export function budgetEnd(b: IndefiniteBudget | undefined, onAt: number, now: number, costUsd: number | undefined): string | undefined {
  if (!b) return undefined
  const hours = (now - onAt) / 3_600_000
  if ((b.maxHours !== undefined && hours >= b.maxHours) || (b.maxCostUsd !== undefined && costUsd !== undefined && costUsd >= b.maxCostUsd)) return 'budget reached (not a success)'
  return undefined
}

export const usageLine = (onAt: number, now: number, usd: number | undefined) =>
  `used ${typeof usd === 'number' ? `$${usd.toFixed(2)} ` : ''}over ${Math.round((Math.max(0, now - onAt) / 3_600_000) * 10) / 10}h`

/** The round for a chat with a /goal file, as the usage-meter mod's goalRound. */
export const goalRound = (file: string) => `Run indefinitely is on with a goal in ${file}. Do another round toward it: build or fix what is still missing, test every function it names against how it should work, run its check and the project checks, dispatch role subagents as needed. ${DESIGN_ROUND} Before the done line, run the risk-assess skill on the round's changes and fix or split what it rates High or Critical. Decide everything yourself and note decisions in the goal file. Never commit. When every point in the goal works with no issues and its check passes, end with the line \`Run indefinitely: done\`.`

const withFailure = (round: string, gate: string | undefined, failedOut: string) =>
  gate && failedOut ? `${round}\n\nThe gate \`${gate}\` failed. Its last output:\n${failedOut}` : round

export const roundText = (gate: string | undefined, failedOut: string, goalFile?: string) =>
  withFailure(goalFile ? goalRound(goalFile) : INDEFINITE_ROUND, gate, failedOut)

export function codexAutopilot(log: string | undefined, b: IndefiniteBudget, on: number, now: number, failed: string) {
  const n = roundNo(log)
  const round = (isScout(n) ? scoutRound : autopilotRound)(n, timeLeft(b, on, now), on)
  return withFailure(round, b.gate, failed)
}

/** A chat's /goal file: .switchboard/goals/<id>.md in its folder or the nearest parent that has one. */
export function goalFor(cwd: string, id: string, read = (p: string) => fs.readFileSync(p, 'utf8')): { file: string; dir: string; text: string } | undefined {
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    const file = path.join(dir, '.switchboard', 'goals', `${id}.md`)
    try { return { file, dir, text: read(file) } } catch { /* try the parent */ }
    if (path.dirname(dir) === dir) return undefined
  }
}

/** The command on the goal's Check line. */
export const goalCheck = (text: string) => text.match(/^Check: `([^`\n]+)`/m)?.[1].trim()

/** The handoff note line that hands a Codex chat's goal to its fresh chat; the new id is only known inside it. */
export const goalHandoffLine = (g: { file: string; dir: string }) =>
  `Goal: ${g.file}. Before anything else copy it to ${g.dir}/.switchboard/goals/$CODEX_THREAD_ID.md (run echo "$CODEX_THREAD_ID" for the id), then keep working toward it as /goal says.`
