// Runs Auto organize on labelled to-do lists with a real model and scores what it changed.
// From extension/: npx tsx --import ../scripts/test-dir.mjs ../scripts/organize-eval.ts [sonnet|haiku] [runs] [gold.json]
import { execFile, execFileSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

type Rated = { id: string; text: string; at: number; from?: string; want: string[] }
type List = { name: string; running?: string; items: Rated[]; suggestions: Rated[]; evidence: { kind: string; text: string; at: number }[]; candidates: { id: string; text: string; source: string; want: string[] }[] }
const [model = 'sonnet', runs = '1', gold = path.join(__dirname, 'organize-gold.json')] = process.argv.slice(2)
const real = os.homedir()
const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-eval-')))
Object.assign(process.env, { HOME: home, USERPROFILE: home })

const ask = (prompt: string) => new Promise<string>((ok, no) => execFile('claude', ['-p', '--no-session-persistence', '--settings', '{"disableAllHooks":true}', '--setting-sources', '', '--strict-mcp-config', '--disable-slash-commands', '--tools', '', '--system-prompt', 'Answer exactly as the prompt asks.', '--model', model, prompt],
  { timeout: 120_000, maxBuffer: 1 << 20, env: { ...process.env, HOME: real, CLAUDE_CODE_CHILD_SESSION: '1' } }, (err, out) => (err ? no(err) : ok(out.trim()))))

async function main() {
  const { changeTodo, organizeTodo, setPilot, setRunning } = await import('../extension/src/hub/todo')
  const { hub } = await import('../extension/src/hub/hub-service')
  const lists = (JSON.parse(fs.readFileSync(gold, 'utf8')) as List[])
  const shift = Date.now() - Math.max(...lists.flatMap(l => [...l.items, ...l.suggestions, ...l.evidence].map(x => x.at)))
  let right = 0, all = 0, harm = 0
  for (let run = 0; run < +runs; run++) for (const l of lists) {
    const dir = path.join(home, `${l.name}-${run}`), put = (f: string, t: string) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t) }
    const git = (args: string[], at = 0) => execFileSync('git', ['-c', 'user.name=e', '-c', 'user.email=e@e', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, env: { ...process.env, GIT_AUTHOR_DATE: new Date(at).toISOString(), GIT_COMMITTER_DATE: new Date(at).toISOString() } })
    fs.mkdirSync(dir)
    setRunning(l.running ?? '')
    git(['init', '-q'])
    put('CHANGELOG.md', '# Changelog\n\n' + l.evidence.filter(e => e.kind === 'release').map(e => `- ${e.text}`).join('\n') + '\n')
    put('.git/info/exclude', '.switchboard/\n')
    git(['add', '.']); git(['commit', '-qm', 'Start'], shift + Math.min(...l.evidence.map(e => e.at)) - 40 * 864e5)
    for (const e of l.evidence.filter(x => x.kind === 'commit').sort((a, b) => a.at - b.at)) git(['commit', '-q', '--allow-empty', '-m', e.text.replace(/^[0-9a-f]{7} /, '')], e.at + shift)
    l.evidence.filter(e => e.kind === 'note').forEach((e, i) => put(`.switchboard/changes/${new Date(e.at + shift - 864e5).toISOString().slice(0, 10)}-n${i}.md`, `# ${e.text.split(':')[0]}\n\n## What changed\n\n- ${e.text}\n`))
    const rows = l.candidates.filter(c => c.source.startsWith('Backlog')), left = l.candidates.filter(c => !c.source.startsWith('Backlog'))
    put('.switchboard/autopilot/backlog.md', rows.map(c => `| ${c.source.match(/\d+/)![0]} | ${c.text} | 4 | 2 | x | next |`).join('\n'))
    left.forEach((c, i) => put(`.switchboard/changes/${new Date(Date.now() - 864e5).toISOString().slice(0, 10)}-c${i}.md`, `# ${c.source.replace('Change note, ', '')}\n\n## Left\n\n- ${c.text}\n`))
    const at = (x: Rated) => ({ id: x.id, text: x.text, at: x.at + shift, ...(x.from ? { from: x.from } : {}) })
    await changeTodo(dir, d => setPilot({ ...d, todo: l.items.map(at), suggested: l.suggestions.map(at) }, { smart: true }))
    let raw = ''
    await organizeTodo(dir, () => ({ limited: false }), async p => { if (!p.includes('verdict')) return ''; if (process.env.SHOW) console.log(p); return (raw = await ask(p)) })
    const now = hub.get().todos![dir], did = new Map((now.keep?.entries ?? []).map(e => [e.title, e]))
    const find = (x: { id: string; text: string }) => [...did.values()].find(e => e.id === x.id || e.id === x.id + '-ok' || (e.k === 'add' && now.todo.find(t => t.id === e.id)?.text === x.text))
    const lines = [...l.items.map(x => ({ x, kind: 'item' })), ...l.suggestions.map(x => ({ x, kind: 'suggestion' })), ...l.candidates.map(x => ({ x, kind: 'candidate' }))].map(({ x, kind }) => {
      const e = find(x), got = !e ? 'keep' : e.k === 'aside' ? 'aside' : e.k === 'add' ? (kind === 'suggestion' ? 'take' : 'add') : 'off'
      const want = x.want.map(w => (['done', 'repeat', 'nottask'].includes(w) ? 'off' : w)), ok = want.includes(got)
      all++; if (ok) right++; else if (got !== 'keep') harm++
      return ok ? '' : `  ${got !== 'keep' ? 'WRONG' : 'missed'} ${x.id} want ${x.want} got ${got}${e ? `: ${e.why} (${e.proof})` : ''} | ${x.text.slice(0, 90)}`
    }).filter(Boolean)
    console.log(`${model} ${l.name} #${run + 1}${now.keep?.note ? ' note: ' + now.keep.note : ''}\n${lines.join('\n')}`)
    if (process.env.SHOW) console.log(raw)
  }
  console.log(`${model}: ${right} of ${all} right, ${harm} wrong changes, ${all - right - harm} missed`)
  fs.rmSync(home, { recursive: true, force: true })
}
void main().then(() => process.exit(0), err => { console.error(err); process.exit(1) })
