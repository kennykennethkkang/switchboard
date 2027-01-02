/**
 * New Claude model watch: after each Claude Code update the aliases are probed for the ids they now run on.
 * A changed id or a new alias family starts a Models update chat (doctor, model-bench, apply the picks); the gear's
 * Update models button starts the same run by hand.
 */
import { execFile } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { sendOut } from './sent'
import { claudeBinary } from './setup'
import { cliCall } from './windows'

export const FAMILIES = ['haiku', 'sonnet', 'opus', 'fable']
export const WATCH_FILE = path.join(os.homedir(), '.claude', 'switchboard', 'model-watch.json')
/** cli: the Claude Code version last probed; ids: alias to the id it ran on; bases: auto mode's base model per role, written by the update chat. */
export type Seen = { cli?: string; at?: number; ids: Record<string, string>; bases?: Record<string, string> }

export function readSeen(file = WATCH_FILE): Seen | undefined {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8')) as Seen
    return s?.ids && typeof s.ids === 'object' && !Array.isArray(s.ids) ? s : undefined
  } catch { return undefined }
}

/** The id an alias ran on, from the last line of claude -p --output-format json; undefined for an unknown alias. */
export function idFrom(out: string, alias: string): string | undefined {
  try {
    const keys = Object.keys((JSON.parse(out.trim().split('\n').pop() ?? '') as { modelUsage?: object }).modelUsage ?? {})
    return keys.find(k => k.includes(`-${alias}-`)) ?? (keys.length === 1 ? keys[0] : undefined)
  } catch { return undefined }
}

/** Alias families named in a chunk of the Claude Code binary (claude-<family>-<n>), minus the known ones. */
export const familiesIn = (text: string) => [...new Set([...text.matchAll(/claude-([a-z]{3,12})-\d/g)].map(m => m[1]))].filter(f => !FAMILIES.includes(f))

/** What moved since the last probe; none on the first one, which only seeds the file. */
export function changes(old: Seen | undefined, ids: Record<string, string>): string[] {
  if (!old) return []
  return Object.entries(ids).filter(([a, id]) => old.ids[a] !== id).map(([a, id]) => old.ids[a] ? `${a} moved from ${old.ids[a]} to ${id}` : `new alias ${a} runs ${id}`)
}

/** The first message of the Models update chat. */
export function updatePrompt(news: string[], ids: Record<string, string>): string {
  const head = news.length ? `A new Claude model is out: ${news.join('; ')}.` : 'Check the Claude models.'
  const now = Object.entries(ids).map(([a, id]) => `${a} = ${id}`).join(', ')
  return `${head} The aliases run ${now || 'unknown ids'}. Run the Models update without asking:
1. Run \`claude doctor\` and fix what it lists. Switchboard ran Check health as this chat started; fix what Settings > Check health lists too.
2. Run the model-bench skill on every alias above and any new id, default round.
3. Apply each role's pick to its ~/.claude/agents/<role>.md as the skill says, without asking.
4. Write auto mode's base model per role into ${WATCH_FILE} under "bases", for example {"lead": "opus", "engineer": "sonnet"}: only haiku, sonnet, opus or fable, roles lead, engineer, qa, researcher, Explore, designer, ops, growth; keep the file's other keys.
5. An alias family other than haiku, sonnet, opus or fable: say under Left where it should rank in auto mode.`
}

export type WatchDeps = {
  version: () => Promise<string | undefined>
  probe: (alias: string) => Promise<string | undefined>
  /** New alias families the installed Claude Code names. */
  families: () => Promise<string[]>
  read: () => Seen | undefined
  write: (s: Seen) => void
}

/** Probes when Claude Code changed (or force); run: start the update chat. */
export async function watchModels(force: boolean, d: WatchDeps = defaults()): Promise<{ seen?: Seen; news: string[]; run: boolean }> {
  const old = d.read(), cli = await d.version()
  if (!force && old && cli && old.cli === cli) return { seen: old, news: [], run: false }
  const aliases = [...new Set([...FAMILIES, ...Object.keys(old?.ids ?? {}), ...await d.families()])]
  const ids: Record<string, string> = {}
  for (const [a, id] of await Promise.all(aliases.map(async a => [a, await d.probe(a)] as const))) if (id) ids[a] = id
  // Signed out or offline: keep the old file so the next check tries again.
  if (!Object.keys(ids).length) return { seen: old, news: [], run: false }
  // An alias that failed keeps its old id, and the old CLI version stays so the next check probes again.
  const missed = aliases.some(a => !ids[a] && (FAMILIES.includes(a) || old?.ids[a]))
  const seen: Seen = { ...old, cli: missed ? old?.cli : cli, at: Date.now(), ids: { ...old?.ids, ...ids } }
  d.write(seen)
  const news = changes(old, ids)
  return { seen, news, run: force || news.length > 0 }
}

const call = (args: string[], ms: number) => new Promise<string>(done => {
  const c = cliCall(claudeBinary(), args)
  execFile(c.cmd, c.args, { cwd: os.tmpdir(), timeout: ms, windowsHide: true, windowsVerbatimArguments: c.windowsVerbatimArguments, maxBuffer: 1 << 20 }, (_err, out) => done(String(out ?? '')))
})

// The binary is ~400 MB, so it is read in chunks; a name cut at a chunk edge is caught by the overlap.
async function scanFamilies(file: string): Promise<string[]> {
  const found = new Set<string>()
  let tail = ''
  try {
    for await (const chunk of fs.createReadStream(file, { highWaterMark: 4 << 20 })) {
      const text = tail + (chunk as Buffer).toString('latin1')
      for (const f of familiesIn(text)) found.add(f)
      tail = text.slice(-40)
    }
  } catch { /* unreadable: no new families */ }
  return [...found]
}

function defaults(): WatchDeps {
  return {
    version: async () => /(\d+\.\d+\.\d+)/.exec(await call(['--version'], 15_000))?.[1],
    // No user settings, hooks or MCP: a tiny headless call that never shows as a chat.
    probe: async a => idFrom(await sendOut({ kind: 'models', to: 'claude', text: 'Reply OK' }, text => call(['-p', text, '--model', a, '--output-format', 'json', '--setting-sources', 'project', '--strict-mcp-config', '--no-session-persistence'], 90_000).then(out => (idFrom(out, a) ? out : ''))).catch(() => ''), a),
    families: async () => { try { return await scanFamilies(fs.realpathSync(claudeBinary())) } catch { return [] } },
    read: () => readSeen(),
    write: s => { fs.mkdirSync(path.dirname(WATCH_FILE), { recursive: true }); fs.writeFileSync(WATCH_FILE, JSON.stringify(s, null, 2)) },
  }
}
