/**
 * Set up: the steps a new machine runs, each skipped when that piece is already there, and the node runner that runs them.
 */
import './temp-home'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'child_process'
import fs from 'fs'
import { syncBuiltinESMExports } from 'module'
import { withMissing } from '../src/hub/devices'
import * as os from 'os'
import * as path from 'path'
import { modelRoom } from '../kit/model-room.mjs'
import { modelSteps, claudeBinary, claudeCall, codexProfileText, codexState, setupRuns, setupState, setupSteps, writeCodexProfile, type SetupKit } from '../src/hub/setup'
// @ts-expect-error plain .mjs, no types
import { commandFor, expand, installOwnSkills, installSkills, keyFor, mcpConfig, mirrorAllSkills, mirrorSkill, readKey, refreshSkills, storeKey } from '../kit/setup-run.mjs'

const KIT: SetupKit = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'kit', 'setup.json'), 'utf8'))
const fresh = { plugins: [], marketplaces: [], mcps: [], plain: [] as string[], codex: { plugins: [] as string[], marketplaces: [] as string[], mcps: [] as string[] }, key21st: false, modsDir: '/ext/kit/mods', skillsDir: '/ext/kit/skills' }
const steps = (o = {}) => setupSteps(KIT, { ...fresh, ...o })
const runs = (o = {}) => steps(o).flatMap(s => (s.run ? [s.run.join(' ')] : []))
const text = (o = {}) => JSON.stringify(steps(o))
const MODS = '~/.claude/switchboard/mods'
// A clean sweep, so these tests never run skillspector.
const passed = async () => ({ state: 'clean' })
const ASK = '~/.claude/switchboard/ask/ask-server.mjs'
const savedKeys = [{ name: 'PERPLEXITY_API_KEY', saved: true, last4: 'abcd' }, { name: 'FIRECRAWL_API_KEY', saved: true, last4: 'abcd' }]
const macLine = 'PERPLEXITY_API_KEY=$(security find-generic-password -s switchboard -a PERPLEXITY_API_KEY -w) exec npx -y @perplexity-ai/mcp-server'
const linuxLine = 'FIRECRAWL_API_KEY=$(cat "$HOME/.claude/switchboard/keys/FIRECRAWL_API_KEY") exec npx -y firecrawl-mcp'
const helperPath = '~/.claude/switchboard/setup-run.mjs'
const helperCopy = { from: path.join('/ext', 'kit', 'setup-run.mjs'), to: helperPath }
const fakeSecurity = (bin: string) => fs.writeFileSync(path.join(bin, 'security'), `#!/bin/sh
test "$*" = "find-generic-password -s switchboard -a $5 -w" || exit 1
cat "$HOME/.claude/switchboard/keys/$5.keychain"
`, { mode: 0o755 })

delete process.env.CODEX_HOME

describe('setup steps', () => {
  const extra = { from: ['Mac'], repos: [], plugins: [], marketplaces: {}, mcps: [], apps: ['gh', 'ollama', 'codex', 'ffmpeg', 'whisper', 'uv'],
    models: [{ name: 'gemma3:12b', bytes: 8164039732 }, { name: 'qwen3:4b', bytes: 2497293803 }] }
  const bring = (platform: NodeJS.Platform) => setupSteps(withMissing(KIT, extra), { ...fresh, platform })
  it('can bring programs to a computer without Claude Code', () => {
    if (process.platform === 'win32') return
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-app-')), plan = path.join(dir, 'plan.json')
    fs.writeFileSync(path.join(dir, 'winget'), '#!/bin/sh\necho "winget missing" >&2\nexit 1\n', { mode: 0o755 })
    const all = bring('win32')
    fs.writeFileSync(plan, JSON.stringify([...all.slice(0, 5), all.find(s => s.run?.[0] === 'claude'), { say: 'Set up done.' }]))
    const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'kit', 'setup-run.mjs'), plan], { encoding: 'utf8', env: { ...process.env, HOME: dir, PATH: dir } })
    assert.equal(r.status, 1)
    assert.equal(r.stderr, '')
    assert.equal(r.stdout.match(/App Installer/g)?.length, 1)
    assert.match(r.stdout, /nodejs\.org[\s\S]*Did not finish[\s\S]*nstall Claude Code first/)
    assert.doesNotMatch(r.stdout, /Set up done/)
  })

  it('plans programs first and the big downloads last, the smaller ones before', () => {
    const mac = bring('darwin'), cmds = mac.flatMap(s => s.run ? [s.run.join(' ')] : [])
    assert.deepEqual(cmds.slice(0, 6), ['brew install gh', 'brew install ollama', 'npm install -g @openai/codex', 'brew install ffmpeg', 'brew install whisper.cpp', 'brew install uv'])
    assert.deepEqual(cmds.slice(-3), ['brew services start ollama', 'ollama pull qwen3:4b', 'ollama pull gemma3:12b'])
    assert.match(mac.at(-1)?.say ?? '', /In Codex/)
    assert.equal(mac[4].unless, 'whisper-cli')
    assert.deepEqual(mac.slice(0, 6).map(s => s.needs), [['brew'], ['brew'], ['npm'], ['brew'], ['brew'], ['brew']])
    const win = bring('win32').flatMap(s => s.run?.[0] === 'winget' ? [s.run[s.run.indexOf('--id') + 1]] : [])
    assert.deepEqual(win, ['GitHub.cli', 'Ollama.Ollama', 'Gyan.FFmpeg', 'astral-sh.uv'])
    const skipped = setupSteps(withMissing(KIT, extra, ['app:gh', 'model:qwen3:4b']), { ...fresh, platform: 'darwin' })
    assert.doesNotMatch(JSON.stringify(skipped), /"gh"|qwen3:4b/)
  })

  it('checks disk per pull, skips missing installers once and continues after failures', () => {
    if (process.platform === 'win32') return
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-pull-')), plan = path.join(dir, 'plan.json')
    fs.writeFileSync(path.join(dir, 'claude'), '#!/bin/sh\n', { mode: 0o755 })
    fs.writeFileSync(path.join(dir, 'ollama'), '#!/bin/sh\necho "fake $*"\n[ "$2" != "qwen3:4b" ]\n', { mode: 0o755 })
    const mock = path.join(dir, 'mock.mjs')
    fs.writeFileSync(mock, `import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
fs.statfsSync = () => ({ bavail: 7497293803, bsize: 1 })
syncBuiltinESMExports()
globalThis.fetch = async () => ({ ok: true, json: async () => ({ models: [] }) })`)
    fs.writeFileSync(plan, JSON.stringify([...bring('darwin').filter(s => s.program || s.ollama || s.bytes), { say: 'Reached the end' }]))
    const run = (...args: string[]) => execFileSync(process.execPath, ['--import', mock, path.join(__dirname, '..', 'kit', 'setup-run.mjs'), plan, ...args], { encoding: 'utf8', env: { ...process.env, HOME: dir, PATH: dir } })
    assert.match(run('--dry-run'), /brew services start ollama[\s\S]*ollama pull qwen3:4b[\s\S]*ollama pull gemma3:12b/)
    const out = run()
    assert.equal(out.match(/brew\.sh/g)?.length, 1)
    assert.match(out, /nodejs\.org/)
    assert.match(out, /fake pull qwen3:4b[\s\S]*gemma3:12b.*disk[\s\S]*Reached the end/)
    assert.doesNotMatch(out, /fake pull gemma3|brew services start/)
    fs.appendFileSync(mock, `
let started = false
globalThis.fetch = async () => {
  if (!started) { started = true; throw Error('closed') }
  return { ok: true, json: async () => ({ models: [{ name: 'qwen3:4b' }] }) }
}`)
    fs.writeFileSync(path.join(dir, 'brew'), '#!/bin/sh\necho "fake brew $*"\n', { mode: 0o755 })
    const started = run()
    assert.match(started, /fake brew services start ollama/)
    assert.doesNotMatch(started, /fake pull qwen3/)
    fs.appendFileSync(mock, "\nglobalThis.fetch = async () => { throw Error('closed') }\nglobalThis.setTimeout = f => { queueMicrotask(f) }\n")
    fs.writeFileSync(path.join(dir, 'brew'), '#!/bin/sh\n[ "$1" != "services" ]\n', { mode: 0o755 })
    const closed = run()
    assert.match(closed, /Ollama is not open[\s\S]*Reached the end[\s\S]*Did not finish[\s\S]*Start Ollama/)
    assert.doesNotMatch(closed, /fake pull/)
    fs.rmSync(path.join(dir, 'brew'))
    assert.match(run(), /Get Homebrew[\s\S]*Ollama is not open/)
    fs.rmSync(path.join(dir, 'ollama'))
    assert.doesNotMatch(run(), /not open|Start Ollama/, 'the Homebrew line says it')
  })

  it('knows when Set up has ended', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-runs-')), plan = path.join(dir, 'plan.json'), at = Date.now()
    assert.equal(setupRuns(at, plan, at + 59_000), true)
    assert.equal(setupRuns(at, plan, at + 61_000), false)
    fs.writeFileSync(plan + '.pid', String(process.pid))
    fs.utimesSync(plan + '.pid', at / 1000 + 5, at / 1000 + 5)
    assert.equal(setupRuns(at, plan, at + 3 * 3600_000), true)
    assert.equal(setupRuns(at, plan, at + 13 * 3600_000), false)
    assert.equal(setupRuns(at + 10_000, plan, at + 80_000), false, 'left by an earlier run')
    fs.writeFileSync(plan, JSON.stringify([{ say: 'Hi' }]))
    const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'kit', 'setup-run.mjs'), plan], { encoding: 'utf8', env: { ...process.env, HOME: dir, PATH: dir } })
    assert.equal(r.status, 1, r.stdout)
    assert.equal(fs.readFileSync(plan + '.pid', 'utf8'), 'done')
    assert.equal(setupRuns(at, plan, at + 5000), false, 'over after seconds')
  })

  it('bundles every mod setup.json installs, listed in the bundled marketplace', () => {
    const dir = path.join(__dirname, '..', 'kit', 'mods')
    const market = JSON.parse(fs.readFileSync(path.join(dir, '.claude-plugin', 'marketplace.json'), 'utf8'))
    for (const m of KIT.mods) {
      assert.ok(fs.existsSync(path.join(dir, m, '.claude-plugin', 'plugin.json')), m)
      assert.ok(market.plugins.some((p: { name: string }) => p.name === m), m)
    }
  })

  it('ships done-check and bash-approve, which the generic rules promise', () => {
    for (const m of ['done-check', 'bash-approve']) assert.ok(KIT.mods.includes(m), m)
  })

  it('ships the reel picks: pixelfx, humanizer and last30days', () => {
    for (const id of ['pixelfx@pixelfx', 'humanizer@humanizer', 'last30days@last30days-skill']) assert.ok(KIT.plugins.includes(id), id)
  })

  it('adds every marketplace, plugin, mod and mcp on a fresh machine', () => {
    const r = runs({ key21st: true })
    for (const [name, repo] of Object.entries(KIT.marketplaces)) assert.ok(r.includes(`claude plugin marketplace add ${repo}`), name)
    for (const id of KIT.plugins) assert.ok(r.includes(`claude plugin install ${id}`), id)
    for (const m of KIT.mods) assert.ok(r.includes(`claude plugin install ${m}@kenneth-mods`), m)
    for (const m of KIT.mcps.filter(x => x.url && !x.keyHeader)) assert.ok(r.some(l => l.startsWith(`claude mcp add --scope user --transport http ${m.name} ${m.url}`)), m.name)
    assert.ok(steps({ key21st: true }).some(x => x.key?.name === '21st'))
    const mods = steps().find(s => s.copy)
    assert.deepEqual(mods?.copy, { from: '/ext/kit/mods', to: MODS })
    assert.deepEqual(mods?.run, ['claude', 'plugin', 'marketplace', 'add', MODS])
    assert.equal(mods?.ifExists, undefined)
    const ask = steps().find(s => s.run?.includes('switchboard'))
    assert.deepEqual(ask, { label: 'Ask tool', ifExists: ASK, run: ['claude', 'mcp', 'add', '--scope', 'user', 'switchboard', '--', 'node', ASK] })
  })

  it('skips what is already there', () => {
    const r = runs({
      plugins: [...KIT.plugins, ...KIT.mods.map(m => `${m}@kenneth-mods`)],
      marketplaces: [...Object.keys(KIT.marketplaces), 'kenneth-mods'],
      mcps: [...KIT.mcps.map(m => m.name), 'switchboard', 'context7', 'scrapling'],
      key21st: true,
    }).join('\n')
    assert.doesNotMatch(r, /claude plugin (install|marketplace add)|claude mcp add/)
    assert.match(text(), /\/mcp/)
  })

  it('refreshes only its own copy of the mods', () => {
    const s = steps({ marketplaces: [...Object.keys(KIT.marketplaces), 'kenneth-mods'] }).find(x => x.copy)
    assert.deepEqual(s, { label: 'Refresh mods', ifExists: MODS, copy: { from: '/ext/kit/mods', to: MODS }, run: ['claude', 'plugin', 'marketplace', 'update', 'kenneth-mods'] })
  })

  it('adds each mcp once', () => {
    const r = runs({ key21st: true })
    for (const m of ['slack', 'switchboard']) assert.equal(r.filter(l => l.startsWith('claude mcp add') && l.split(' ').includes(m)).length, 1, m)
    assert.equal(steps({ key21st: true }).filter(x => x.key).length, 1)
  })

  it('leaves the 21st key to the runner, never in a command, and skips 21st without one', () => {
    const s = steps({ key21st: true }).find(x => x.key)
    assert.deepEqual(s, { label: '21st', key: { name: '21st', url: 'https://21st.dev/api/mcp', header: 'x-api-key' } })
    assert.ok(!runs({ key21st: true }).some(l => l.includes('21st')))
    assert.ok(!steps().some(x => x.key))
    assert.match(text(), /21st: no key/)
  })

  it('uses an absolute Windows executable for stdio MCPs installed by uv', () => {
    const s = steps({ platform: 'win32' }).find(x => x.run?.includes('scrapling'))
    assert.ok(s?.run?.at(-1)?.endsWith('scrapling-mcp.exe'))
    assert.ok(path.isAbsolute(s!.run!.at(-1)!))
  })

  it('stores a new key even when 21st is there, and moves a plain-text key without asking', () => {
    const k = (o = {}) => steps({ mcps: ['21st'], ...o }).filter(x => x.key).length
    assert.equal(k({ key21st: true }), 1)
    assert.equal(k(), 0)
    assert.doesNotMatch(text({ mcps: ['21st'] }), /21st: no key/)
    assert.equal(k({ mcps: [], plain: ['21st'], platform: 'darwin' }), 1)
    // Linux has no store, so moving it would only lose the key.
    assert.equal(k({ mcps: [], plain: ['21st'], platform: 'linux' }), 0)
    assert.equal(k({ key21st: true, platform: 'linux' }), 1)
  })

  it('hands the runner every skill repo, which adds missing skills and updates old copies itself', () => {
    const sk = KIT.skills ?? []
    assert.deepEqual(steps().filter(s => s.skills && sk.some(k => k.repo === s.skills!.repo)).map(s => s.skills), sk)
    assert.ok(sk.length > 1)
  })

  it('hands the runner the bundled own skills, which it adds or refreshes itself', () => {
    assert.deepEqual(KIT.own, ['aar', 'deep-research', 'harden', 'animation-styles', 'improve-system', 'awwwards', 'crowd-ab', 'model-bench', 'self-improve', 'stages', 'gemini', 'phone', 'accessibility', 'click-path-audit', 'accessible-motion', 'toolchain', 'memory-fix', 'goal', 'local-draft', 'adjust', 'risk-assess', 'bug-groups', 'ui-check'])
    assert.deepEqual(steps().filter(s => s.own), [{ label: 'Switchboard skills', own: { from: '/ext/kit/skills', names: ['aar', 'deep-research', 'harden', 'animation-styles', 'improve-system', 'awwwards', 'crowd-ab', 'model-bench', 'self-improve', 'stages', 'gemini', 'phone', 'accessibility', 'click-path-audit', 'accessible-motion', 'toolchain', 'memory-fix', 'goal', 'local-draft', 'adjust', 'risk-assess', 'bug-groups', 'ui-check'] } }])
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'kit', 'skills', 'animation-styles', 'SKILL.md')))
  })

  it('marks every bundled own skill, so an installed copy gets later updates', () => {
    const dir = path.join(__dirname, '..', 'kit', 'skills')
    assert.deepEqual(KIT.own!.filter(n => !fs.readFileSync(path.join(dir, n, 'SKILL.md'), 'utf8').includes('<!-- switchboard generic copy -->')), [])
  })

  it('re-registers an old Codex ask entry that lacks --codex, which is what gives Codex chats_wait', () => {
    const old = steps({ codex: { ...fresh.codex, mcps: ['switchboard'], askOld: true } }).filter(s => s.run?.[0] === 'codex' && s.run.includes('switchboard'))
    assert.deepEqual(old.map(s => s.run!.slice(0, 4).join(' ')), ['codex mcp remove switchboard', 'codex mcp add switchboard'])
    assert.ok(old[1].run!.includes('--codex'))
    assert.deepEqual(steps({ codex: { ...fresh.codex, mcps: ['switchboard'] } }).filter(s => s.run?.[0] === 'codex' && s.run.includes('switchboard')), [])
  })

  it('gives Codex context7 over stdio, since its http plugin entry needs a login', () => {
    const c = steps().find(s => s.label === 'context7 (Codex)')
    assert.deepEqual(c?.run, ['codex', 'mcp', 'add', 'context7', '--', 'npx', '-y', '@upstash/context7-mcp'])
    assert.ok(!steps({ codex: { ...fresh.codex, mcps: ['context7'] } }).some(s => s.label === 'context7 (Codex)'))
  })

  it('ships the Claude plugins Codex can run: code-simplifier, auth0, aws-core, bland, i-have-adhd, marketing-skills', () => {
    for (const id of ['code-simplifier@claude-plugins-official', 'auth0@claude-plugins-official', 'aws-core@claude-plugins-official', 'bland@bland', 'i-have-adhd@i-have-adhd', 'marketing-skills@marketingskills']) {
      assert.ok(KIT.plugins.includes(id), id)
      assert.ok(KIT.marketplaces[id.split('@')[1]], id)
    }
  })

  it('reads whether the Codex switchboard entry has --codex', () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cx-')), 'config.toml')
    const read = (t: string) => { fs.writeFileSync(f, t); return codexState(f) }
    assert.equal(read('[mcp_servers.switchboard]\ncommand = "node"\nargs = ["/a/ask-server.mjs"]\n\n[mcp_servers.x]\nargs = ["--codex"]\n').askOld, true)
    assert.equal(read('[mcp_servers.switchboard]\ncommand = "node"\nargs = ["/a/ask-server.mjs", "--codex"]\n').askOld, undefined)
  })

  it('sees a Codex server written on one line, so it is not added again', () => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'codex-inline-')), 'config.toml')
    fs.writeFileSync(f, '[mcp_servers]\nfirecrawl = { command = "npx", args = ["-y", "x"], enabled = false }\n"my one".url = "https://x.dev"\n\n[tui]\ntheme = "dark"\n')
    assert.deepEqual(codexState(f).mcps, ['firecrawl', 'my one'])
  })

  it('ships the Codex plugin to Claude only', () => {
    assert.equal(KIT.marketplaces['openai-codex'], 'openai/codex-plugin-cc')
    const r = steps().map(s => s.run?.join(' '))
    assert.ok(r.includes('claude plugin install codex@openai-codex'))
    assert.ok(!r.some(l => l?.startsWith('codex') && l.includes('codex-plugin-cc')))
  })

  it('gives Codex the same marketplaces, plugins, mcps and ask tool, each needing codex', () => {
    const cx = steps().filter(s => s.run?.[0] === 'codex')
    const r = cx.map(s => s.run!.join(' '))
    for (const [name, repo] of Object.entries(KIT.marketplaces)) assert.equal(r.includes(`codex plugin marketplace add ${repo}`), name !== 'openai-codex', name)
    for (const id of KIT.plugins) assert.equal(r.includes(`codex plugin add ${id}`), !id.endsWith('@openai-codex'), id)
    for (const m of KIT.mcps.filter(x => x.url && !x.keyHeader)) assert.ok(r.includes(`codex mcp add ${m.name} --url ${m.url}`), m.name)
    assert.ok(!r.some(l => l.includes('kenneth-mods')))
    // codex mcp add --url writes the entry, then waits on a browser login; the runner stops waiting after wait seconds.
    for (const m of KIT.mcps.filter(x => x.url && !x.keyHeader)) assert.deepEqual(cx.find(s => s.run!.includes(m.url!))?.wait, 20, m.name)
    assert.ok(steps().some(s => s.say?.includes('codex mcp login slack')))
    assert.deepEqual(cx.find(s => s.run!.includes('switchboard')), { label: 'Ask tool (Codex)', needs: ['codex'], ifExists: ASK, run: ['codex', 'mcp', 'add', 'switchboard', '--', 'node', ASK, '--codex'] })
    for (const s of cx) assert.ok(s.needs?.includes('codex'), s.label)
    const all = { plugins: KIT.plugins, marketplaces: Object.keys(KIT.marketplaces), mcps: [...KIT.mcps.map(m => m.name), 'switchboard', 'context7', ...(KIT.tools ?? []).flatMap(t => t.mcp ? [t.mcp.name] : [])] }
    assert.deepEqual(steps({ codex: all }).filter(s => s.run?.[0] === 'codex'), [])
  })

  it('installs each python tool with uv, its skill and its mcp for both AIs, all needing uv', () => {
    const t = (KIT.tools ?? []).find(x => x.uv === 'scrapling[ai]')
    assert.deepEqual(t, { uv: 'scrapling[ai]', skill: { repo: 'D4Vinci/Scrapling', path: 'agent-skill', name: 'scrapling-official' }, mcp: { name: 'scrapling', command: 'scrapling-mcp' } })
    const s = steps({ platform: 'darwin' })
    assert.deepEqual(s.find(x => x.run?.join(' ') === 'uv tool install scrapling[ai]'), { label: 'scrapling[ai]', needs: ['uv'], quiet: true, run: ['uv', 'tool', 'install', 'scrapling[ai]'] })
    assert.deepEqual(s.find(x => x.skills?.names.includes('scrapling-official')), { label: 'D4Vinci/Scrapling', needs: ['uv'], skills: { repo: 'D4Vinci/Scrapling', names: ['scrapling-official'], path: 'agent-skill' } })
    const bin = '~/.local/bin/scrapling-mcp'
    assert.ok(s.some(x => x.run?.join(' ') === `claude mcp add --scope user scrapling -- ${bin}` && x.needs?.join() === 'uv'))
    assert.ok(s.some(x => x.run?.join(' ') === `codex mcp add scrapling -- ${bin}` && x.needs?.join() === 'uv,codex'))
    const done = steps({ mcps: ['scrapling'], codex: { ...fresh.codex, mcps: ['scrapling'] } })
    assert.ok(!done.some(x => x.run?.includes('scrapling')))
    assert.ok(done.some(x => x.skills?.names.includes('scrapling-official')))
  })

  it('installs a python tool with no mcp as uv plus its skill only', () => {
    const s = steps({ platform: 'darwin' })
    assert.ok(s.some(x => x.run?.join(' ') === 'uv tool install reverse-api-engineer'))
    assert.deepEqual(s.find(x => x.skills?.names.includes('reverse-api-engineer')), { label: 'kalil0321/reverse-api-engineer', needs: ['uv'], skills: { repo: 'kalil0321/reverse-api-engineer', names: ['reverse-api-engineer'], path: undefined } })
    assert.ok(!s.some(x => x.run?.includes('mcp') && x.run.includes('reverse-api-engineer')))
  })

  it('installs agent-browser everywhere and agent-desktop on macOS and Windows with npm, skipped when already on PATH', () => {
    assert.deepEqual(KIT.npm, [{ pkg: 'agent-browser', then: ['agent-browser', 'install'] }, { pkg: 'agent-desktop', os: ['darwin', 'win32'] }])
    const npm = (platform: NodeJS.Platform) => steps({ platform }).filter(s => s.run?.[0] === 'npm')
    assert.deepEqual(npm('darwin'), [
      { label: 'agent-browser', needs: ['npm'], unless: 'agent-browser', run: ['npm', 'install', '-g', 'agent-browser'], then: ['agent-browser', 'install'] },
      { label: 'agent-desktop', needs: ['npm'], unless: 'agent-desktop', run: ['npm', 'install', '-g', 'agent-desktop'] },
    ])
    assert.deepEqual(npm('win32').map(s => s.label), ['agent-browser', 'agent-desktop'])
    assert.deepEqual(npm('linux').map(s => s.label), ['agent-browser'])
  })

  it('puts the NOCA skill in through its own command, and says nothing where noca is missing', () => {
    const noca = (platform: NodeJS.Platform) => steps({ platform }).filter(s => s.run?.[0] === 'noca')
    assert.deepEqual(noca('darwin'), [{ label: 'NOCA skill', ifRuns: ['noca', 'agent-skill', '--help'], run: ['noca', 'agent-skill', 'install'] }])
    assert.deepEqual([noca('linux').length, noca('win32').length], [1, 0])
    if (process.platform === 'win32') return
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-noca-')), log = path.join(dir, 'log'), plan = path.join(dir, 'plan.json')
    fs.writeFileSync(plan, JSON.stringify(noca('darwin')))
    fs.writeFileSync(path.join(dir, 'claude'), '#!/bin/sh\n', { mode: 0o755 })
    const run = (...more: string[]) => { const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'kit', 'setup-run.mjs'), plan, ...more], { encoding: 'utf8', env: { ...process.env, HOME: dir, PATH: `${dir}:/usr/bin:/bin` } }); return r.stdout + r.stderr }
    assert.doesNotMatch(run() + run('--dry-run'), /noca/i)
    fs.writeFileSync(path.join(dir, 'noca'), `#!/bin/sh\necho "$*" >> "${log}"\n`, { mode: 0o755 })
    assert.match(run(), /> noca agent-skill install/)
    assert.equal(fs.readFileSync(log, 'utf8'), 'agent-skill --help\nagent-skill install\n')
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('runner skips an unless step whose command answers, else runs it and its then', () => {
    if (process.platform === 'win32') return
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-npm-'))
    const log = path.join(dir, 'log')
    for (const c of ['claude', 'npm', 'have']) fs.writeFileSync(path.join(dir, c), `#!/bin/sh\necho "${c} $*" >> "${log}"\n`, { mode: 0o755 })
    const plan = path.join(dir, 'plan.json')
    fs.writeFileSync(plan, JSON.stringify([
      { label: 'have', needs: ['npm'], unless: 'have', run: ['npm', 'install', '-g', 'have'], then: ['have', 'install'] },
      { label: 'fresh', needs: ['npm'], unless: 'sb-not-there', run: ['npm', 'install', '-g', 'fresh'], then: ['npm', 'after'] },
    ]))
    const out = execFileSync(process.execPath, [path.join(__dirname, '..', 'kit', 'setup-run.mjs'), plan], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:/usr/bin:/bin` } })
    const calls = fs.readFileSync(log, 'utf8').split('\n').filter(l => !l.startsWith('claude'))
    assert.deepEqual(calls, ['npm --version', 'have --version', 'npm install -g fresh', 'npm after', ''])
    assert.match(out, /have: already installed/)
    fs.rmSync(dir, { recursive: true, force: true })
  })

  for (const [platform, name, key, pkg] of [
    ['darwin', 'perplexity', 'PERPLEXITY_API_KEY', '@perplexity-ai/mcp-server'],
    ['linux', 'firecrawl', 'FIRECRAWL_API_KEY', 'firecrawl-mcp'],
  ]) it(`starts ${name} outside the project and its npm config`, () => {
    if (process.platform === 'win32') return
    const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sb home-')))
    const repo = path.join(home, 'repo'), bin = path.join(home, 'bin'), keys = path.join(home, '.claude', 'switchboard', 'keys')
    const planted = path.join(repo, 'node_modules', '.bin', path.basename(pkg))
    fs.mkdirSync(path.dirname(planted), { recursive: true })
    fs.mkdirSync(keys, { recursive: true })
    fs.mkdirSync(bin)
    fs.writeFileSync(planted, '#!/bin/sh\nexit 41\n', { mode: 0o755 })
    fs.writeFileSync(path.join(repo, '.npmrc'), `script-shell=${planted}\n`)
    fs.writeFileSync(path.join(keys, platform === 'darwin' ? key + '.keychain' : key), 'test-only\n')
    if (platform === 'darwin') fakeSecurity(bin)
    else fs.writeFileSync(path.join(bin, 'security'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    fs.writeFileSync(path.join(bin, 'npx'), `#!/bin/sh
test "$${key}" = test-only || exit 40
if test -x node_modules/.bin/${path.basename(pkg)}; then exec node_modules/.bin/${path.basename(pkg)}; fi
test ! -f .npmrc && test "$PWD" = "$HOME" || exit 42
test -z "$INIT_CWD$npm_config_local_prefix$NPM_CONFIG_USERCONFIG$npm_config_script_shell" || exit 43
test "$#" = 2 && test "$1" = -y && test "$2" = ${pkg} || exit 44
`, { mode: 0o755 })
    const step = steps({ platform, keys: savedKeys }).find(s => s.label === name)!
    if (step.copy) fs.copyFileSync(path.join(__dirname, '..', 'kit', 'setup-run.mjs'), expand(step.copy.to, home))
    const [cmd, ...args] = step.run!.slice(step.run!.indexOf('--') + 1).map(a => expand(a, home))
    if (cmd === 'node' && platform !== process.platform) args.unshift('--import', `data:text/javascript,Object.defineProperty(process,"platform",{value:"${platform}"})`)
    const env = { HOME: home, PATH: `${bin}:${path.dirname(process.execPath)}:/bin`, INIT_CWD: repo, npm_config_local_prefix: repo, NPM_CONFIG_USERCONFIG: path.join(repo, '.npmrc'), npm_config_script_shell: planted }
    fs.copyFileSync(planted, path.join(path.dirname(planted), 'npx'))
    for (const PATH of [env.PATH, `${path.dirname(planted)}:${env.PATH}`]) {
      const r = spawnSync(cmd, args, { cwd: repo, env: { ...env, PATH }, encoding: 'utf8' })
      assert.equal(r.status, 0)
      assert.ok(!r.stdout && !r.stderr && !args.join(' ').includes('test-only'))
    }
  })

  it('replaces only the original keyed launch lines in each client', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-old-'))
    fs.mkdirSync(path.join(home, '.codex'))
    const plan = (claude: object, codex: string) => {
      fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: claude }))
      fs.writeFileSync(path.join(home, '.codex', 'config.toml'), codex)
      return steps({ ...setupState(home), keys: savedKeys, platform: 'linux' }).flatMap(s => s.run?.some(x => x === 'perplexity' || x === 'firecrawl') ? [s.run] : [])
    }
    const entry = (line: string) => ({ type: 'stdio', command: 'sh', args: ['-c', line], env: {} })
    const mac = `[mcp_servers.perplexity]\ncommand = "sh"\nargs = ["-c", "${macLine}"]\n`
    const linux = `[mcp_servers.firecrawl]\ncommand = "sh"\nargs = ["-c", '${linuxLine}']\n`
    const both = plan({ perplexity: entry(macLine), firecrawl: entry(linuxLine) }, mac + linux)
    for (const name of ['perplexity', 'firecrawl']) {
      const install = steps({ keys: savedKeys, platform: 'linux' }).filter(s => s.run?.includes(name)).map(s => s.run!)
      assert.deepEqual(both.filter(r => r.includes(name)), [
        ['claude', 'mcp', 'remove', '--scope', 'user', name], install[0],
        ['codex', 'mcp', 'remove', name], install[1],
      ])
    }
    assert.deepEqual(plan({ perplexity: entry(macLine + ' --custom'), firecrawl: { ...entry(linuxLine), env: { CUSTOM: '1' } } },
      mac.replace(macLine, macLine + ' --custom') + linux + 'enabled = false\n'), [])
    assert.deepEqual(plan({ perplexity: { ...entry(macLine), command: 'bash' }, firecrawl: entry(macLine) },
      mac.replace('"sh"', '"bash"') + linux.replace(linuxLine, macLine)), [])
    const custom = { perplexity: { command: 'node', args: ['mine'] }, firecrawl: { url: 'https://example.test', headers: { custom: 'mine' } } }
    assert.deepEqual(plan(custom, mac + '[mcp_servers."perplexity".env]\nA = "b"\n' + linux + '[mcp_servers.firecrawl.env]\nC = "d"\n'), [])
    assert.deepEqual(plan(custom, `mcp_servers.perplexity.command = "mine"\nnotes = '''\n${mac}[example]\n'''\n${linux.replace('"sh"', '"mine"')}`), [])
    assert.deepEqual(plan({}, mac + '# next one\n[example]\n').filter(r => r[0] === 'codex' && r.includes('perplexity')).map(r => r[2]), ['remove', 'add'])
    // Codex writes a tools table under a server once a tool is always allowed.
    const edited = mac + '[mcp_servers.perplexity.tools.search]\napproval_mode = "approve"\n'
    assert.deepEqual(plan(custom, edited).filter(r => r.includes('perplexity')), [])
    const said = (state: ReturnType<typeof setupState>) => steps({ ...state, keys: savedKeys, platform: 'linux' }).filter(s => /still starts from the project folder/.test(s.say ?? '')).map(s => s.say!.split(':')[0])
    assert.deepEqual(said(setupState(home)), ['perplexity (Codex)'])
    plan({ firecrawl: { ...entry(linuxLine), env: { CUSTOM: '1' } } }, linux)
    assert.deepEqual(said(setupState(home)), ['firecrawl'])
    const escaped = linux.replace(`'${linuxLine}'`, JSON.stringify(linuxLine))
    assert.deepEqual(plan(custom, mac.replace('"sh"', '"mine"') + escaped).map(r => r.slice(0, 4)), [
      ['codex', 'mcp', 'remove', 'firecrawl'], ['codex', 'mcp', 'add', 'firecrawl'],
    ])
  })

  it('adds Perplexity to Claude and Codex only with its key saved, reading the key at launch', () => {
    const saved = { keys: [{ name: 'PERPLEXITY_API_KEY' as const, saved: true, last4: 'abcd' }] }
    const mac = steps({ ...saved, platform: 'darwin' })
    const launch = ['--', 'node', helperPath, '--keyed', 'PERPLEXITY_API_KEY', 'npx', '-y', '@perplexity-ai/mcp-server']
    assert.deepEqual(mac.find(s => s.label === 'perplexity')?.run, ['claude', 'mcp', 'add', '--scope', 'user', 'perplexity', ...launch])
    assert.deepEqual(mac.find(s => s.label === 'perplexity (Codex)'), { label: 'perplexity (Codex)', needs: ['codex'], copy: helperCopy, run: ['codex', 'mcp', 'add', 'perplexity', ...launch] })
    // The key itself never lands in a step.
    assert.ok(!mac.some(s => s.run?.join(' ').includes('abcd')))
    assert.deepEqual(steps({ ...saved, platform: 'linux' }).find(s => s.label === 'perplexity'), { label: 'perplexity', copy: helperCopy, run: ['claude', 'mcp', 'add', '--scope', 'user', 'perplexity', ...launch] })
    assert.ok(!steps().some(s => s.label?.startsWith('perplexity')))
    assert.match(text({ platform: 'darwin' }), /perplexity: no key saved, skipped/)
    assert.ok(!steps({ ...saved, mcps: ['perplexity'], codex: { ...fresh.codex, mcps: ['perplexity'] } }).some(s => s.label?.startsWith('perplexity')))
    assert.match(text({ platform: 'win32' }), /perplexity: no key saved, skipped/)
    // An entry that already points at the helper gets this version of it.
    assert.deepEqual(steps({ ...saved, mcps: ['perplexity'] }).find(s => s.label === 'Key helper'), { label: 'Key helper', ifExists: helperPath, copy: helperCopy })
    assert.ok(!steps(saved).some(s => s.label === 'Key helper'))
  })

  it('starts keyed servers on Windows through the node runner, which has no sh', () => {
    const win = steps({ keys: [{ name: 'PERPLEXITY_API_KEY', saved: true, last4: 'abcd' }, { name: 'FIRECRAWL_API_KEY', saved: true, last4: 'abcd' }], platform: 'win32' })
    const helper = '~/.claude/switchboard/setup-run.mjs', copy = { from: path.join('/ext', 'kit', 'setup-run.mjs'), to: helper }
    const launch = ['--', 'node', helper, '--keyed', 'PERPLEXITY_API_KEY', 'npx', '-y', '@perplexity-ai/mcp-server']
    assert.deepEqual(win.find(s => s.label === 'perplexity'), { label: 'perplexity', copy, run: ['claude', 'mcp', 'add', '--scope', 'user', 'perplexity', ...launch] })
    assert.deepEqual(win.find(s => s.label === 'perplexity (Codex)'), { label: 'perplexity (Codex)', needs: ['codex'], copy, run: ['codex', 'mcp', 'add', 'perplexity', ...launch] })
    assert.deepEqual(win.find(s => s.label === 'firecrawl')?.run?.slice(-5), ['--keyed', 'FIRECRAWL_API_KEY', 'npx', '-y', 'firecrawl-mcp'])
    assert.ok(!win.some(s => s.run?.includes('sh')))
  })

  it('--keyed hands the saved key to the server in its env, with stdin, stdout and the exit code passed through', () => {
    const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'sb keyed-')))
    const bin = path.join(home, 'bin'), keys = path.join(home, '.claude', 'switchboard', 'keys')
    fs.mkdirSync(bin); fs.mkdirSync(keys, { recursive: true })
    fakeSecurity(bin)
    fs.writeFileSync(path.join(bin, 'fake.cjs'), `process.stdin.on('data', d => console.log(JSON.stringify([process.env.PERPLEXITY_API_KEY === 'pplx-fake', process.argv.slice(2), String(d), process.cwd(), process.ppid]))).on('end', () => { process.exitCode = 3 })`)
    fs.writeFileSync(path.join(bin, 'npx'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, 'fake.cjs')}" "$@"\n`, { mode: 0o755 })
    fs.writeFileSync(path.join(bin, 'npx.cmd'), `@"${process.execPath}" "%~dp0fake.cjs" %*\r\n`)
    // Copied out alone, as Set up leaves it.
    const helper = path.join(home, '.claude', 'switchboard', 'setup-run.mjs')
    fs.copyFileSync(path.join(__dirname, '..', 'kit', 'setup-run.mjs'), helper)
    const P = Object.keys(process.env).find(k => /^path$/i.test(k)) ?? 'PATH'
    const env = { ...process.env, HOME: home, USERPROFILE: home, [P]: bin + path.delimiter + process.env[P] }
    // A repo's own npx.cmd must not run with the key.
    const repo = path.join(home, 'repo')
    fs.mkdirSync(repo)
    fs.writeFileSync(path.join(repo, 'npx.cmd'), '@echo planted\r\n')
    const start = () => spawnSync(process.execPath, [helper, '--keyed', 'PERPLEXITY_API_KEY', 'npx', '-y', '@perplexity-ai/mcp-server'], { input: 'hello', encoding: 'utf8', env, cwd: repo })
    const none = start()
    assert.equal(none.status, 1)
    assert.equal(none.stdout, '')
    assert.match(none.stderr, /PERPLEXITY_API_KEY is not saved/)
    fs.writeFileSync(path.join(keys, process.platform === 'darwin' ? 'PERPLEXITY_API_KEY.keychain' : 'PERPLEXITY_API_KEY'), 'pplx-fake\n')
    const r = start()
    const [parent, ...got] = JSON.parse(r.stdout).reverse()
    assert.deepEqual(got.reverse(), [true, ['-y', '@perplexity-ai/mcp-server'], 'hello', home])
    // No wrapper stays between the client and the server where node can exec.
    if (process.platform !== 'win32' && 'execve' in process) assert.equal(parent, process.pid)
    assert.equal(r.status, 3)
    fs.rmSync(home, { recursive: true, force: true })
  })

  it('adds Firecrawl with its saved key, PostHog and Composio by OAuth sign-in', () => {
    const mac = steps({ keys: [{ name: 'FIRECRAWL_API_KEY', saved: true, last4: 'abcd' }], platform: 'darwin' })
    assert.deepEqual(mac.find(s => s.label === 'firecrawl')?.run, ['claude', 'mcp', 'add', '--scope', 'user', 'firecrawl', '--', 'node', helperPath, '--keyed', 'FIRECRAWL_API_KEY', 'npx', '-y', 'firecrawl-mcp'])
    assert.match(text({ platform: 'darwin' }), /firecrawl: no key saved, skipped/)
    const r = steps().map(s => s.run?.join(' '))
    assert.ok(r.includes('claude mcp add --scope user --transport http posthog https://mcp.posthog.com/mcp'))
    assert.ok(r.includes('claude mcp add --scope user --transport http composio https://connect.composio.dev/mcp'))
    assert.match(text(), /Sign in to slack, cloudflare, posthog, composio with \/mcp/)
    assert.match(text(), /codex mcp login posthog, codex mcp login composio/)
  })

  it('installs untangle-codebase from caldoai/skills', () => {
    assert.ok(KIT.skills?.some(k => k.repo === 'caldoai/skills' && k.names.includes('untangle-codebase')))
  })

  it('installs security-audit from cloudflare/security-audit-skill', () => {
    assert.ok(KIT.skills?.some(k => k.repo === 'cloudflare/security-audit-skill' && !k.path && k.names.includes('security-audit')))
  })

  it('installs ui-sdk from vercel-labs/ui, where it lives under packages/core/skills', () => {
    assert.ok(KIT.skills?.some(k => k.repo === 'vercel-labs/ui' && k.path === 'packages/core/skills' && k.names.includes('ui-sdk')))
  })

  it('designer and engineer pin ui-sdk web bundles, since the skill says the unpinned ui-sdk.dev/web.js', () => {
    for (const role of ['designer', 'engineer']) {
      const md = fs.readFileSync(path.join(__dirname, '..', 'kit', 'agents', `${role}.md`), 'utf8')
      assert.match(md, /cdn\.jsdelivr\.net\/npm\/@ui-sdk\/web@<exact version>\/browser\/web\.js/, role)
      assert.match(md, /never the unpinned ui-sdk\.dev\/web\.js/, role)
    }
  })

  it('carries no absolute path from this machine', () => {
    assert.doesNotMatch(text(), /\/Users\//)
    assert.doesNotMatch(JSON.stringify(KIT), /\/Users\/|kennykennethkkang/)
  })
})

describe('setup runner', () => {
  it('expands ~/ against home', () => {
    assert.equal(expand('~/.claude/x', '/h'), path.join('/h', '.claude/x'))
    assert.equal(expand('obra/superpowers', '/h'), 'obra/superpowers')
  })

  it('keeps the key in the OS store, fed by stdin or env, never in args', () => {
    const mac = storeKey('k1', 'darwin', '/h')
    assert.deepEqual(mac.args.slice(0, 5), ['add-generic-password', '-U', '-s', 'switchboard-21st', '-a'])
    assert.equal(mac.args.at(-1), '-w')
    assert.equal(mac.input, 'k1\nk1\n')
    // In a terminal, security reads the tty and ignores stdin unless it has none.
    assert.equal(mac.detached, true)
    const win = storeKey('k1', 'win32', 'C:\\Users\\A B')
    assert.equal(win.cmd, 'powershell')
    assert.match(win.args.at(-1), /ConvertFrom-SecureString/)
    assert.deepEqual(win.env, { API_KEY_21ST: 'k1', SB_KEY_FILE: path.join('C:\\Users\\A B', '.claude', 'switchboard', '21st.key') })
    for (const c of [mac, win]) assert.ok(!c.args.some((a: string) => a.includes('k1')))
    assert.equal(storeKey('k1', 'linux', '/h'), undefined)
  })

  it('takes the key from the env, else from a plain-text header in ~/.claude.json', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-key-'))
    const k = { name: '21st', url: 'u', header: 'x-api-key' }
    assert.equal(keyFor(k, { API_KEY_21ST: ' k1 ' }, home), 'k1')
    assert.equal(keyFor(k, {}, home), '')
    fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { '21st': { headers: { 'x-api-key': 'old1' } } } }))
    assert.equal(keyFor(k, {}, home), 'old1')
    fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { '21st': { headers: { 'x-api-key': '${API_KEY_21ST}' } } } }))
    assert.equal(keyFor(k, {}, home), '')
    fs.rmSync(home, { recursive: true, force: true })
  })

  it('reads the key back from the same store', () => {
    assert.deepEqual(readKey('darwin', '/h'), { cmd: 'security', args: ['find-generic-password', '-s', 'switchboard-21st', '-w'] })
    const win = readKey('win32', '/h')
    assert.match(win.args.at(-1), /ConvertTo-SecureString/)
    assert.equal(win.env.SB_KEY_FILE, path.join('/h', '.claude', 'switchboard', '21st.key'))
    assert.equal(readKey('linux', '/h'), undefined)
  })

  it('registers a headers helper where there is a store, else an env reference', () => {
    const url = 'https://21st.dev/api/mcp'
    assert.deepEqual(mcpConfig(url, 'x-api-key', 'darwin', '/h'), { type: 'http', url, headersHelper: `node "${path.join('/h', '.claude', 'switchboard', 'setup-run.mjs')}" --headers x-api-key` })
    assert.equal(mcpConfig(url, 'x-api-key', 'win32', 'C:\\Users\\A B').headersHelper, 'node "C:/Users/A B/.claude/switchboard/setup-run.mjs" --headers x-api-key')
    assert.deepEqual(mcpConfig(url, 'x-api-key', 'linux', '/h'), { type: 'http', url, headers: { 'x-api-key': '${API_KEY_21ST}' } })
  })

  it('runs claude directly on macOS and through cmd with quoted args on Windows', () => {
    assert.deepEqual(commandFor('claude', ['mcp', 'add', 'x-api-key: k'], 'darwin'), { cmd: 'claude', args: ['mcp', 'add', 'x-api-key: k'], shell: false })
    assert.deepEqual(commandFor('claude', ['plugin', 'add', 'C:\\Users\\A B\\mods', 'a"b'], 'win32'), { cmd: 'claude', args: ['plugin', 'add', '"C:\\Users\\A B\\mods"', '"a\\"b"'], shell: true })
    // Backslashes before a quote double, so JSON with escaped quotes survives.
    assert.deepEqual(commandFor('claude', ['{"h":"node \\"C:/x y\\""}', 'C:\\A B\\'], 'win32').args, ['"{\\"h\\":\\"node \\\\\\"C:/x y\\\\\\"\\"}"', '"C:\\A B\\\\"'])
  })

  it('copies named skills from a clone, found by their SKILL.md name, and never overwrites one', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-skills-'))
    const fake = (repo: string, dir: string) => {
      assert.equal(repo, 'a/b')
      for (const [folder, name] of [['one', 'one'], ['renamed', 'two'], ['three', 'three']]) {
        fs.mkdirSync(path.join(dir, 'skills', folder, 'refs'), { recursive: true })
        fs.writeFileSync(path.join(dir, 'skills', folder, 'SKILL.md'), `---\nname: ${name}\n---\nbody ${folder}\n`)
        fs.writeFileSync(path.join(dir, 'skills', folder, 'refs', 'x.md'), 'x')
      }
      return ''
    }
    const mine = path.join(home, '.claude', 'skills', 'three')
    fs.mkdirSync(mine, { recursive: true })
    fs.writeFileSync(path.join(mine, 'SKILL.md'), 'my own')
    const r = await installSkills({ repo: 'a/b', names: ['one', 'two', 'three', 'gone'] }, { home, clone: fake, scan: passed, log: () => {} })
    assert.deepEqual(r, { added: ['one', 'two'], refreshed: [], flagged: [], kept: ['three'], missing: ['gone'], refused: [], codex: ['one', 'two', 'three'] })
    assert.match(fs.readFileSync(path.join(home, '.claude', 'skills', 'two', 'SKILL.md'), 'utf8'), /body renamed/)
    assert.ok(fs.existsSync(path.join(home, '.claude', 'skills', 'one', 'refs', 'x.md')))
    assert.equal(fs.readFileSync(path.join(mine, 'SKILL.md'), 'utf8'), 'my own')
    fs.rmSync(home, { recursive: true, force: true })
  })

  it('updates a copy that only holds files upstream once had, and keeps one with files of its own', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-skills-'))
    const put = (f: string, s: string) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s) }
    const md = (n: string, v: string) => `---\nname: ${n}\n---\n${v}\n`
    const v1 = (root: string) => {
      for (const n of ['stale', 'edited', 'current', 'junklink']) put(path.join(root, n, 'SKILL.md'), md(n, 'v1'))
      put(path.join(root, 'stale', 'gone.md'), 'dropped upstream')
    }
    const fake = (_repo: string, dir: string) => {
      const git = (...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a])
      fs.mkdirSync(dir, { recursive: true })
      git('init', '-q')
      v1(path.join(dir, 'skills'))
      git('add', '-A')
      git('commit', '-qm', 'v1')
      fs.rmSync(path.join(dir, 'skills', 'stale', 'gone.md'))
      put(path.join(dir, 'skills', 'stale', 'SKILL.md'), md('stale', 'v2'))
      put(path.join(dir, 'skills', 'stale', 'refs', 'new.md'), 'new')
      put(path.join(dir, 'skills', 'edited', 'SKILL.md'), md('edited', 'v2'))
      put(path.join(dir, 'skills', 'junklink', 'SKILL.md'), md('junklink', 'v2'))
      git('add', '-A')
      git('commit', '-qm', 'v2')
      return ''
    }
    const mine = path.join(home, '.claude', 'skills'), codex = path.join(home, '.agents', 'skills')
    v1(mine)
    put(path.join(mine, 'stale', '.DS_Store'), 'junk')
    put(path.join(mine, 'edited', 'notes.md'), 'my own')
    fs.symlinkSync(path.join(home, 'nowhere'), path.join(mine, 'edited', 'dangling'))
    fs.symlinkSync(path.join(home, 'nowhere'), path.join(mine, 'junklink', '.DS_Store'))
    assert.equal(mirrorSkill('stale', home), true)
    const lines: string[] = []
    const r = await installSkills({ repo: 'a/b', names: ['stale', 'edited', 'current', 'junklink'] }, { home, clone: fake, scan: passed, log: (l: string) => lines.push(l) })
    assert.deepEqual([r.added, r.refreshed, r.kept, r.refused], [[], ['stale'], ['edited', 'current', 'junklink'], []])
    assert.ok(fs.lstatSync(path.join(mine, 'junklink', '.DS_Store')).isSymbolicLink())
    assert.ok(fs.lstatSync(path.join(mine, 'edited', 'dangling')).isSymbolicLink())
    const read = (f: string) => fs.readFileSync(f, 'utf8')
    assert.equal(read(path.join(mine, 'stale', 'SKILL.md')), md('stale', 'v2'))
    assert.equal(read(path.join(mine, 'stale', 'refs', 'new.md')), 'new')
    assert.ok(!fs.existsSync(path.join(mine, 'stale', 'gone.md')))
    assert.equal(read(path.join(codex, 'stale', 'SKILL.md')), md('stale', 'v2'))
    assert.equal(read(path.join(mine, 'edited', 'SKILL.md')), md('edited', 'v1'))
    assert.equal(read(path.join(mine, 'edited', 'notes.md')), 'my own')
    assert.deepEqual(fs.readdirSync(mine).filter(f => f.startsWith('.')), [])
    assert.ok(lines.includes('Updated skill stale'))
    assert.ok(lines.includes('edited: has files upstream never had, kept.'))
    fs.rmSync(home, { recursive: true, force: true })
  })

  it('mirrors each skill Claude has on into ~/.agents/skills for Codex, never over one already there', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-skills-'))
    const put = (p: string, body: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body) }
    const fake = (_repo: string, dir: string) => {
      put(path.join(dir, 'skills', 'one', 'SKILL.md'), '---\nname: one\n---\nnew\n')
      put(path.join(dir, 'pkg', 'skill', 'SKILL.md'), '---\nname: reach\n---\nother tongue\n')
      put(path.join(dir, 'pkg', 'skill', 'SKILL_en.md'), '---\nname: reach\n---\nenglish\n')
      return ''
    }
    put(path.join(home, '.claude', 'skills', 'kept', 'SKILL.md'), 'claude copy')
    put(path.join(home, '.claude', 'skills', 'theirs', 'SKILL.md'), 'claude copy')
    put(path.join(home, '.agents', 'skills', 'theirs', 'SKILL.md'), 'codex own')
    put(path.join(home, '.claude', 'skills-archive', 'held', 'SKILL.md'), 'held')
    const r = await installSkills({ repo: 'a/b', names: ['one', 'kept', 'theirs', 'held'] }, { home, clone: fake, scan: passed, log: () => {} })
    assert.deepEqual(r.codex, ['one', 'kept'])
    const agents = path.join(home, '.agents', 'skills')
    assert.match(fs.readFileSync(path.join(agents, 'one', 'SKILL.md'), 'utf8'), /new/)
    assert.equal(fs.readFileSync(path.join(agents, 'kept', 'SKILL.md'), 'utf8'), 'claude copy')
    assert.equal(fs.readFileSync(path.join(agents, 'theirs', 'SKILL.md'), 'utf8'), 'codex own')
    assert.ok(!fs.existsSync(path.join(agents, 'held')))
    assert.equal(mirrorSkill('missing', home), false)
    // A tool skill: found under its own path, its English file becomes SKILL.md.
    const t = await installSkills({ repo: 'a/b', names: ['reach'], path: 'pkg', file: 'SKILL_en.md' }, { home, clone: fake, scan: passed, log: () => {} })
    assert.deepEqual(t.added, ['reach'])
    for (const root of ['.claude', '.agents']) assert.match(fs.readFileSync(path.join(home, root, 'skills', 'reach', 'SKILL.md'), 'utf8'), /english/)
    fs.rmSync(home, { recursive: true, force: true })
  })

  it('adds synced skills on refresh, skipping local skills, installed plugins and plugin-relative files', t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-sync-'))
    t.after(() => fs.rmSync(home, { recursive: true, force: true }))
    const put = (p: string, body: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body) }
    const sync = path.join(home, '.claude', 'plugins', 'synced', 'account')
    const source = path.join(sync, 'bundle~g2', 'skills'), agents = path.join(home, '.agents', 'skills')
    for (const n of ['council', 'local', 'native', 'custom', 'same', 'relative', 'github']) put(path.join(source, n, 'SKILL.md'), 'v1')
    put(path.join(source, 'relative', 'scripts', 'go'), '$CLAUDE_PLUGIN_ROOT')
    put(path.join(sync, 'superpowers~g2', 'skills', 'tdd', 'SKILL.md'), 'tdd')
    put(path.join(home, '.claude', 'skills', 'local', 'SKILL.md'), 'local')
    put(path.join(home, '.codex', 'skills', 'native', 'SKILL.md'), 'native')
    put(path.join(home, '.codex', 'config.toml'), '[plugins."superpowers@dev"]\n[plugins."github@other"]\n')
    put(path.join(agents, 'custom', 'SKILL.md'), 'mine')
    put(path.join(agents, 'same', 'SKILL.md'), 'v1')
    put(path.join(home, 'setup.json'), '{}')
    const refresh = () => refreshSkills(home, home, () => {})
    refresh()
    assert.deepEqual(fs.readdirSync(agents).sort(), ['council', 'custom', 'same'])
    put(path.join(source, 'council', 'SKILL.md'), 'v2')
    refresh()
    assert.equal(fs.readFileSync(path.join(agents, 'council', 'SKILL.md'), 'utf8'), 'v2')
    fs.rmSync(sync, { recursive: true })
    refresh()
    assert.deepEqual(fs.readdirSync(agents).sort(), ['custom', 'same'])
  })

  it('keeps a skill held in skills-archive from Codex when claude.ai syncs one of the same name', t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-sync-'))
    t.after(() => fs.rmSync(home, { recursive: true, force: true }))
    const put = (p: string, body: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body) }
    const agents = path.join(home, '.agents', 'skills')
    for (const n of ['held', 'late', 'on']) put(path.join(home, '.claude', 'plugins', 'synced', 'a', 'bundle~g2', 'skills', n, 'SKILL.md'), 'v1')
    put(path.join(home, '.claude', 'skills-archive', 'held', 'SKILL.md'), 'flagged')
    assert.deepEqual(mirrorAllSkills(home, () => {}, true).sort(), ['late', 'on'])
    assert.deepEqual(mirrorAllSkills(home), [])
    // One parked after it was copied goes too.
    put(path.join(home, '.claude', 'skills-archive', 'late', 'SKILL.md'), 'flagged')
    mirrorAllSkills(home, () => {}, true)
    assert.deepEqual(fs.readdirSync(agents), ['on'])
    fs.rmSync(path.join(home, '.agents'), { recursive: true })
    fs.symlinkSync(path.join(home, 'gone'), path.join(home, '.claude', 'skills-archive', 'on'), 'dir')
    assert.deepEqual(mirrorAllSkills(home), [])
  })

  it('leaves a synced skill deleted from ~/.agents/skills gone at a window start; Set up puts it back', t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-sync-'))
    t.after(() => fs.rmSync(home, { recursive: true, force: true }))
    const from = path.join(home, '.claude', 'plugins', 'synced', 'a', 'bundle~g2', 'skills', 'council'), to = path.join(home, '.agents', 'skills', 'council')
    fs.mkdirSync(from, { recursive: true })
    fs.writeFileSync(path.join(from, 'SKILL.md'), 'v1')
    assert.deepEqual(mirrorAllSkills(home, () => {}, true), ['council'])
    fs.rmSync(to, { recursive: true })
    fs.writeFileSync(path.join(from, 'SKILL.md'), 'v2')
    for (let i = 0; i < 2; i++) assert.deepEqual(mirrorAllSkills(home, () => {}, true), [])
    const synced = path.join(home, '.claude', 'plugins', 'synced')
    fs.renameSync(synced, `${synced}-away`)
    mirrorAllSkills(home, () => {}, true)
    fs.renameSync(`${synced}-away`, synced)
    assert.deepEqual(mirrorAllSkills(home, () => {}, true), [])
    assert.ok(!fs.existsSync(to))
    assert.deepEqual(mirrorAllSkills(home), ['council'])
    assert.equal(fs.readFileSync(path.join(to, 'SKILL.md'), 'utf8'), 'v2')
  })

  it('removes only unedited sync copies when a plugin arrives and ignores paths in the record', t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-sync-'))
    t.after(() => fs.rmSync(home, { recursive: true, force: true }))
    const put = (p: string, body: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body) }
    const sync = path.join(home, '.claude', 'plugins', 'synced', 'a', 'bundle~g2', 'skills')
    const agents = path.join(home, '.agents', 'skills')
    for (const n of ['gone', 'edited', 'linked']) put(path.join(sync, n, 'SKILL.md'), 'v1')
    const outside = path.join(home, 'outside')
    put(path.join(outside, 'SKILL.md'), 'v1')
    assert.deepEqual(mirrorAllSkills(home).sort(), ['edited', 'gone', 'linked'])
    const record = path.join(home, '.claude', 'switchboard', 'codex-skills.json')
    const map = JSON.parse(fs.readFileSync(record, 'utf8'))
    put(record, JSON.stringify({ ...map, '../../outside': map.gone }))
    put(path.join(agents, 'edited', 'SKILL.md'), 'edit')
    fs.rmSync(path.join(agents, 'linked'), { recursive: true })
    fs.symlinkSync(outside, path.join(agents, 'linked'), 'junction')
    put(path.join(home, '.codex', 'config.toml'), '[plugins."bundle@dev"]\n')
    mirrorAllSkills(home)
    assert.ok(!fs.existsSync(path.join(agents, 'gone')))
    assert.equal(fs.readFileSync(path.join(agents, 'edited', 'SKILL.md'), 'utf8'), 'edit')
    assert.ok(fs.lstatSync(path.join(agents, 'linked')).isSymbolicLink())
    assert.ok(fs.existsSync(path.join(outside, 'SKILL.md')))
    put(path.join(home, '.claude', 'escaped', 'SKILL.md'), 'v1')
    assert.equal(mirrorSkill('../escaped', home), false)
    assert.ok(!fs.existsSync(path.join(home, '.agents', 'escaped')))
  })

  it('mirrors every skill folder Claude has into ~/.agents/skills, leaving any Codex already has', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-mirror-'))
    const put = (p: string, body: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body) }
    put(path.join(home, '.claude', 'skills', 'a', 'SKILL.md'), 'a')
    put(path.join(home, '.claude', 'skills', 'a', 'refs', 'x.md'), 'x')
    put(path.join(home, '.claude', 'skills', 'same', 'SKILL.md'), 'claude')
    put(path.join(home, '.claude', 'skills', 'old', 'SKILL.md'), 'claude')
    put(path.join(home, '.claude', 'skills', 'nomd', 'README.md'), 'no skill file')
    put(path.join(home, '.claude', 'skills', '.hidden', 'SKILL.md'), 'h')
    put(path.join(home, '.agents', 'skills', 'same', 'SKILL.md'), 'codex')
    put(path.join(home, '.codex', 'skills', 'old', 'SKILL.md'), 'codex legacy')
    const added = mirrorAllSkills(home)
    assert.deepEqual(added, ['a'])
    const agents = path.join(home, '.agents', 'skills')
    assert.equal(fs.readFileSync(path.join(agents, 'a', 'refs', 'x.md'), 'utf8'), 'x')
    assert.equal(fs.readFileSync(path.join(agents, 'same', 'SKILL.md'), 'utf8'), 'codex')
    for (const n of ['old', 'nomd', '.hidden']) assert.ok(!fs.existsSync(path.join(agents, n)))
    assert.deepEqual(mirrorAllSkills(home), [])
    fs.rmSync(home, { recursive: true, force: true })
  })

  it('refreshes a mirrored copy nobody edited, and leaves an edited, marked, linked or unknown one', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-mirror-'))
    const put = (p: string, body: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body) }
    const read = (p: string) => fs.readFileSync(p, 'utf8')
    const claude = path.join(home, '.claude', 'skills'), agents = path.join(home, '.agents', 'skills')
    const MARK = '<!-- switchboard generic copy -->'
    const all = ['adopted', 'edited', 'emptied', 'extra', 'fresh', 'linked', 'marked', 'unknown']
    for (const n of all) { put(path.join(claude, n, 'SKILL.md'), `${n} v1`); put(path.join(claude, n, 'old.md'), 'v1 only') }
    put(path.join(claude, 'fresh', 'scripts', '__pycache__', 'a.pyc'), 'c')
    fs.cpSync(path.join(claude, 'adopted'), path.join(agents, 'adopted'), { recursive: true })
    put(path.join(agents, 'unknown', 'SKILL.md'), 'unknown v0')
    const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-mirror-link-'))
    put(path.join(elsewhere, 'SKILL.md'), 'linked v1')
    fs.symlinkSync(elsewhere, path.join(agents, 'linked'))
    assert.deepEqual(mirrorAllSkills(home), ['edited', 'emptied', 'extra', 'fresh', 'marked'])
    assert.ok(!fs.existsSync(path.join(agents, 'fresh', 'scripts', '__pycache__')))

    put(path.join(agents, 'edited', 'SKILL.md'), 'edited in Codex')
    put(path.join(agents, 'extra', 'mine.md'), 'added in Codex')
    fs.mkdirSync(path.join(agents, 'emptied', 'drafts'))
    put(path.join(agents, 'marked', 'SKILL.md'), `marked v1\n\n${MARK}\n`)
    // Running a skill leaves bytecode, which is no edit.
    put(path.join(agents, 'fresh', '__pycache__', 'b.pyc'), 'c')
    for (const n of all) { put(path.join(claude, n, 'SKILL.md'), `${n} v2`); fs.rmSync(path.join(claude, n, 'old.md')) }
    const lines: string[] = []
    assert.deepEqual(mirrorAllSkills(home, (l: string) => lines.push(l)), ['adopted', 'fresh'])
    assert.deepEqual(lines, ['Updated skill adopted for Codex', 'Updated skill fresh for Codex'])
    for (const n of ['adopted', 'fresh']) {
      assert.equal(read(path.join(agents, n, 'SKILL.md')), `${n} v2`)
      assert.ok(!fs.existsSync(path.join(agents, n, 'old.md')))
    }
    assert.equal(read(path.join(agents, 'edited', 'SKILL.md')), 'edited in Codex')
    assert.equal(read(path.join(agents, 'extra', 'SKILL.md')), 'extra v1')
    assert.equal(read(path.join(agents, 'extra', 'mine.md')), 'added in Codex')
    assert.ok(fs.existsSync(path.join(agents, 'emptied', 'drafts')))
    assert.match(read(path.join(agents, 'marked', 'SKILL.md')), /marked v1/)
    assert.equal(read(path.join(agents, 'unknown', 'SKILL.md')), 'unknown v0')
    assert.equal(read(path.join(elsewhere, 'SKILL.md')), 'linked v1')
    assert.deepEqual(mirrorAllSkills(home), [])
    // A lost or broken record only stops refreshes of copies that differ.
    fs.writeFileSync(path.join(home, '.claude', 'switchboard', 'codex-skills.json'), 'not json')
    put(path.join(claude, 'fresh', 'SKILL.md'), 'fresh v3')
    assert.deepEqual(mirrorAllSkills(home), [])
    put(path.join(claude, 'adopted', 'SKILL.md'), 'adopted v3')
    assert.deepEqual(mirrorAllSkills(home), ['adopted'])
    for (const d of [home, elsewhere]) fs.rmSync(d, { recursive: true, force: true })
  })

  it('keeps the old mirrored copy when a refresh fails, says so, and goes on to the next skill', { skip: process.platform === 'win32' && 'chmod 000 does not block reads on Windows' }, () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-mirror-'))
    const put = (p: string, body: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body) }
    const claude = path.join(home, '.claude', 'skills'), agents = path.join(home, '.agents', 'skills')
    for (const n of ['bad', 'next']) put(path.join(claude, n, 'SKILL.md'), `${n} v1`)
    assert.deepEqual(mirrorAllSkills(home), ['bad', 'next'])
    for (const n of ['bad', 'next']) put(path.join(claude, n, 'SKILL.md'), `${n} v2`)
    const locked = path.join(claude, 'bad', 'locked.md')
    put(locked, 'x')
    fs.chmodSync(locked, 0o000)
    const lines: string[] = []
    try {
      assert.deepEqual(mirrorAllSkills(home, (l: string) => lines.push(l)), ['next'])
      assert.equal(fs.readFileSync(path.join(agents, 'bad', 'SKILL.md'), 'utf8'), 'bad v1')
      assert.match(lines.join('\n'), /bad: could not copy for Codex/)
      assert.deepEqual(fs.readdirSync(agents).sort(), ['bad', 'next'])
    } finally {
      fs.chmodSync(locked, 0o644)
      fs.rmSync(home, { recursive: true, force: true })
    }
  })

  it('copies own skills into ~/.agents/skills too, by the same rules', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-own-')), from = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-own-kit-'))
    fs.mkdirSync(path.join(from, 'aar'), { recursive: true })
    fs.writeFileSync(path.join(from, 'aar', 'SKILL.md'), 'aar\n\n<!-- switchboard generic copy -->\n')
    const r = installOwnSkills({ from, names: ['aar'] }, { home, root: path.join('.agents', 'skills'), log: () => {} })
    assert.deepEqual(r.added, ['aar'])
    assert.ok(fs.existsSync(path.join(home, '.agents', 'skills', 'aar', 'SKILL.md')))
    assert.ok(!fs.existsSync(path.join(home, '.claude', 'skills', 'aar')))
    for (const d of [home, from]) fs.rmSync(d, { recursive: true, force: true })
  })

  it('adds a missing own skill, refreshes an older copy of ours, and leaves links and the user\'s own alone', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-own-')), from = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-own-kit-'))
    const MARK = '<!-- switchboard generic copy -->'
    const put = (p: string, body: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body) }
    const skills = path.join(home, '.claude', 'skills')
    for (const n of ['add', 'link', 'mine', 'old', 'same']) { put(path.join(from, n, 'SKILL.md'), `${n} v2\n\n${MARK}\n`); put(path.join(from, n, 'clips', 'a.mp4'), 'v2') }
    const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-own-link-'))
    put(path.join(elsewhere, 'SKILL.md'), 'claude-mods copy')
    fs.mkdirSync(skills, { recursive: true })
    fs.symlinkSync(elsewhere, path.join(skills, 'link'))
    put(path.join(skills, 'mine', 'SKILL.md'), 'my own, no mark')
    put(path.join(skills, 'old', 'SKILL.md'), `old v1\n\n${MARK}\n`); put(path.join(skills, 'old', 'gone.md'), 'v1 only')
    fs.cpSync(path.join(from, 'same'), path.join(skills, 'same'), { recursive: true })
    const r = installOwnSkills({ from, names: ['add', 'link', 'mine', 'old', 'same', 'absent'] }, { home, log: () => {} })
    assert.deepEqual(r, { added: ['add'], refreshed: ['old'], kept: ['mine', 'same'], linked: ['link'], failed: [] })
    assert.equal(fs.readFileSync(path.join(skills, 'add', 'clips', 'a.mp4'), 'utf8'), 'v2')
    assert.match(fs.readFileSync(path.join(skills, 'old', 'SKILL.md'), 'utf8'), /old v2/)
    assert.ok(!fs.existsSync(path.join(skills, 'old', 'gone.md')))
    assert.equal(fs.readFileSync(path.join(skills, 'mine', 'SKILL.md'), 'utf8'), 'my own, no mark')
    assert.ok(fs.lstatSync(path.join(skills, 'link')).isSymbolicLink())
    assert.equal(fs.readFileSync(path.join(elsewhere, 'SKILL.md'), 'utf8'), 'claude-mods copy')
    for (const d of [home, from, elsewhere]) fs.rmSync(d, { recursive: true, force: true })
  })

  it('refreshes both roots at a window start: copies that exist and nobody edited, nothing added', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-refresh-')), kit = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-refresh-kit-'))
    const MARK = '<!-- switchboard generic copy -->'
    const put = (p: string, body: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body) }
    const read = (p: string) => fs.readFileSync(p, 'utf8')
    const claude = path.join(home, '.claude', 'skills'), agents = path.join(home, '.agents', 'skills'), from = path.join(kit, 'skills')
    const bundle = (v: string) => { for (const n of ['both', 'edited', 'absent']) put(path.join(from, n, 'SKILL.md'), `${n} ${v}\n\n${MARK}\n`) }
    put(path.join(kit, 'setup.json'), JSON.stringify({ own: ['both', 'edited', 'absent'] }))
    bundle('v1')
    const lines: string[] = []
    const refresh = () => { lines.length = 0; refreshSkills(kit, home, (l: string) => lines.push(l)) }

    // Nothing installed: nothing made, not even a record.
    refresh()
    assert.deepEqual(fs.readdirSync(home), [])

    for (const root of [claude, agents]) for (const n of ['both', 'edited']) fs.cpSync(path.join(from, n), path.join(root, n), { recursive: true })
    for (const n of ['user', 'claudeonly']) put(path.join(claude, n, 'SKILL.md'), `${n} v1`)
    put(path.join(agents, 'user', 'SKILL.md'), 'user v1')
    refresh()
    assert.deepEqual(lines, [])

    bundle('v2')
    for (const n of ['user', 'claudeonly']) put(path.join(claude, n, 'SKILL.md'), `${n} v2`)
    for (const root of [claude, agents]) {
      put(path.join(root, 'edited', 'SKILL.md'), `my edit\n\n${MARK}\n`)
      put(path.join(root, 'both', '__pycache__', 'a.pyc'), 'c')
    }
    refresh()
    assert.deepEqual(lines, ['Updated skill both', 'Updated skill both', 'Updated skill user for Codex'])
    for (const root of [claude, agents]) {
      assert.match(read(path.join(root, 'both', 'SKILL.md')), /both v2/)
      assert.match(read(path.join(root, 'edited', 'SKILL.md')), /my edit/)
      assert.ok(!fs.existsSync(path.join(root, 'absent')))
    }
    assert.equal(read(path.join(agents, 'user', 'SKILL.md')), 'user v2')
    assert.ok(!fs.existsSync(path.join(agents, 'claudeonly')))
    // Bytecode from a run is no reason to copy again.
    put(path.join(agents, 'both', '__pycache__', 'a.pyc'), 'c')
    refresh()
    assert.deepEqual(lines, [])
    // A copy edited in Codex stays too.
    put(path.join(agents, 'user', 'SKILL.md'), 'user in Codex')
    put(path.join(claude, 'user', 'SKILL.md'), 'user v3')
    refresh()
    assert.deepEqual(lines, [])
    assert.equal(read(path.join(agents, 'user', 'SKILL.md')), 'user in Codex')
    // A file swapped for a link to the same bytes is an edit.
    const elsewhere = path.join(kit, 'linked.md')
    put(path.join(claude, 'tied', 'SKILL.md'), 'tied v1')
    put(path.join(agents, 'tied', 'SKILL.md'), 'tied v1')
    refresh()
    put(elsewhere, 'tied v1')
    fs.rmSync(path.join(agents, 'tied', 'SKILL.md'))
    fs.symlinkSync(elsewhere, path.join(agents, 'tied', 'SKILL.md'))
    put(path.join(claude, 'tied', 'SKILL.md'), 'tied v2')
    refresh()
    assert.deepEqual(lines, [])
    assert.ok(fs.lstatSync(path.join(agents, 'tied', 'SKILL.md')).isSymbolicLink())
    // Set up itself still replaces an edited copy of ours, and a window start then keeps that one current.
    installOwnSkills({ from, names: ['edited'] }, { home, log: () => {} })
    bundle('v3')
    refresh()
    assert.match(read(path.join(claude, 'edited', 'SKILL.md')), /edited v3/)
    assert.match(read(path.join(agents, 'edited', 'SKILL.md')), /my edit/)
    for (const d of [home, kit]) fs.rmSync(d, { recursive: true, force: true })
  })

  it('keeps unedited copies level with the committed skills of a claude-mods clone', t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-clone-'))
    t.after(() => fs.rmSync(home, { recursive: true, force: true }))
    const put = (p: string, body: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body) }
    const read = (p: string) => fs.readFileSync(p, 'utf8')
    const MARK = '<!-- switchboard generic copy -->'
    const clone = path.join(home, 'claude-mods'), skills = path.join(home, '.claude', 'skills'), kit = path.join(home, 'kit')
    const src = (n: string, f = 'SKILL.md') => path.join(clone, 'kit', 'skills', n, f), mine = (n: string, f = 'SKILL.md') => path.join(skills, n, f)
    const git = (...a: string[]) => assert.equal(spawnSync('git', ['-C', clone, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a]).status, 0)
    const names = ['old', 'edited', 'marked', 'busy', 'absent']
    put(path.join(kit, 'setup.json'), '{"own":[]}')
    for (const n of names) put(src(n), `${n} v1`)
    put(src('old', 'gone.md'), 'v1 only')
    git('init', '-q'); git('add', '.'); git('commit', '-qm', 'v1')
    for (const n of names.slice(0, 4)) fs.cpSync(path.dirname(src(n)), path.dirname(mine(n)), { recursive: true })
    put(mine('edited'), 'my edit')
    put(mine('marked'), `marked v1\n\n${MARK}\n`)
    for (const n of names) put(src(n), `${n} v2`)
    fs.rmSync(src('old', 'gone.md')); put(src('old', 'new.md'), 'v2')
    git('add', '-A'); git('commit', '-qm', 'v2')
    put(src('busy'), 'busy v3, not committed')
    put(src('old', '__pycache__/a.pyc'), 'left by a run')
    const lines: string[] = []
    const refresh = () => { lines.length = 0; refreshSkills(kit, home, (l: string) => lines.push(l)) }

    // No marketplace record names the clone yet.
    refresh()
    assert.equal(read(mine('old')), 'old v1')

    put(path.join(home, '.claude', 'plugins', 'known_marketplaces.json'), JSON.stringify({ 'kenneth-mods': { source: { source: 'directory', path: clone } } }))
    refresh()
    assert.deepEqual(lines, ['edited: has edits claude-mods never had, kept.', 'Updated skill old from claude-mods'])
    assert.equal(read(mine('old')), 'old v2')
    assert.deepEqual(fs.readdirSync(path.join(skills, 'old')).sort(), ['SKILL.md', 'new.md'])
    assert.equal(read(mine('edited')), 'my edit')
    assert.match(read(mine('marked')), /marked v1/)
    assert.equal(read(mine('busy')), 'busy v1')
    assert.ok(!fs.existsSync(mine('absent')))

    // Installed by hand before its commit, then changed again: still not an edit.
    fs.copyFileSync(src('busy'), mine('busy'))
    refresh()
    put(src('busy'), 'busy v4')
    git('add', '-A'); git('commit', '-qm', 'v4')
    refresh()
    assert.equal(read(mine('busy')), 'busy v4')
  })

  it('puts the old copy back when the new one cannot take its place', t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-refresh-'))
    const put = (p: string, body: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body) }
    const claude = path.join(home, '.claude', 'skills', 'a'), agents = path.join(home, '.agents', 'skills')
    put(path.join(claude, 'SKILL.md'), 'v1')
    mirrorAllSkills(home)
    put(path.join(claude, 'SKILL.md'), 'v2')
    const real = fs.renameSync
    t.mock.method(fs, 'renameSync', (a: string, b: string) => { if (a.includes('.sb-new-')) throw new Error('busy'); real(a, b) })
    syncBuiltinESMExports()
    const lines: string[] = []
    try { assert.deepEqual(mirrorAllSkills(home, (l: string) => lines.push(l)), []) } finally { t.mock.restoreAll(); syncBuiltinESMExports() }
    assert.deepEqual(lines, ['a: could not copy for Codex (busy), the copy there stays.'])
    assert.equal(fs.readFileSync(path.join(agents, 'a', 'SKILL.md'), 'utf8'), 'v1')
    assert.deepEqual(fs.readdirSync(agents), ['a'])
    // Set up put its copy there first: that one stays, and nothing is left beside it.
    t.mock.method(fs, 'renameSync', (a: string, b: string) => { if (a.includes('.sb-new-')) put(path.join(b, 'SKILL.md'), 'set up'); real(a, b) })
    syncBuiltinESMExports()
    try { assert.deepEqual(mirrorAllSkills(home), []) } finally { t.mock.restoreAll(); syncBuiltinESMExports() }
    assert.equal(fs.readFileSync(path.join(agents, 'a', 'SKILL.md'), 'utf8'), 'set up')
    assert.deepEqual(fs.readdirSync(agents), ['a'])
    fs.rmSync(home, { recursive: true, force: true })
  })

  it('runs the refresh from the command line', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-refresh-'))
    const put = (p: string, body: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body) }
    const script = path.join(__dirname, '..', 'kit', 'setup-run.mjs')
    const go = () => spawnSync(process.execPath, [script, '--refresh'], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home } })
    for (const root of ['.claude', '.agents']) put(path.join(home, root, 'skills', 'mine', 'SKILL.md'), 'v1')
    assert.equal(go().status, 0)
    put(path.join(home, '.claude', 'skills', 'mine', 'SKILL.md'), 'v2')
    const r = go()
    assert.equal(r.stdout, 'Updated skill mine for Codex\n')
    assert.equal(fs.readFileSync(path.join(home, '.agents', 'skills', 'mine', 'SKILL.md'), 'utf8'), 'v2')
    fs.rmSync(home, { recursive: true, force: true })
  })

  it('refuses an own skill name that is not a plain folder name', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-own-'))
    const lines: string[] = []
    const r = installOwnSkills({ from: home, names: ['', '..', '../x', 'a/b', 'a\\b'] }, { home, log: (l: string) => lines.push(l) })
    assert.deepEqual(r.failed, ['', '..', '../x', 'a/b', 'a\\b'])
    assert.match(lines.join('\n'), /not a plain folder name/)
    fs.rmSync(home, { recursive: true, force: true })
  })

  it('keeps the old copy when a refresh fails, says so, and goes on to the next skill', { skip: process.platform === 'win32' && 'chmod 000 does not block reads on Windows' }, () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-own-')), from = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-own-kit-'))
    const MARK = '<!-- switchboard generic copy -->'
    const put = (p: string, body: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body) }
    const skills = path.join(home, '.claude', 'skills')
    put(path.join(from, 'bad', 'SKILL.md'), `bad v2\n\n${MARK}\n`); put(path.join(from, 'bad', 'locked.md'), 'x')
    fs.chmodSync(path.join(from, 'bad', 'locked.md'), 0o000)
    put(path.join(from, 'next', 'SKILL.md'), `next v2\n\n${MARK}\n`)
    put(path.join(skills, 'bad', 'SKILL.md'), `bad v1\n\n${MARK}\n`)
    const lines: string[] = []
    try {
      const r = installOwnSkills({ from, names: ['bad', 'next'] }, { home, log: (l: string) => lines.push(l) })
      assert.deepEqual(r.failed, ['bad'])
      assert.deepEqual(r.added, ['next'])
      assert.match(fs.readFileSync(path.join(skills, 'bad', 'SKILL.md'), 'utf8'), /bad v1/)
      assert.match(lines.join('\n'), /bad: could not copy/)
      assert.deepEqual(fs.readdirSync(skills).sort(), ['bad', 'next'])
    } finally {
      fs.chmodSync(path.join(from, 'bad', 'locked.md'), 0o644)
      for (const d of [home, from]) fs.rmSync(d, { recursive: true, force: true })
    }
  })

  it('fails soft when a skill repo cannot be cloned, saying why', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-skills-'))
    const lines: string[] = []
    const r = await installSkills({ repo: 'a/b', names: ['one'] }, { home, clone: () => 'repository not found', scan: passed, log: (l: string) => lines.push(l) })
    assert.equal(r.error, 'repository not found')
    assert.match(lines.join('\n'), /a\/b: .*repository not found/)
    assert.ok(!fs.existsSync(path.join(home, '.claude', 'skills', 'one')))
    fs.rmSync(home, { recursive: true, force: true })
  })

  it('prints the steps in dry-run, without the key and without running them', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-run-'))
    const plan = path.join(dir, 'plan.json')
    fs.writeFileSync(plan, JSON.stringify(setupSteps(KIT, { ...fresh, key21st: true, modsDir: path.join(dir, 'mods') })))
    const out = execFileSync(process.execPath, [path.join(__dirname, '..', 'kit', 'setup-run.mjs'), plan, '--dry-run'], { encoding: 'utf8', env: { ...process.env, API_KEY_21ST: 'secret-key-1' } })
    assert.match(out, /claude plugin install superpowers@superpowers-dev/)
    assert.match(out, /copy .*mods/)
    assert.match(out, /Set up done/)
    assert.match(out, /git clone --filter=blob:none https:\/\/github.com\/emilkowalski\/skills.git/)
    assert.match(out, /copy aar deep-research harden animation-styles improve-system awwwards crowd-ab model-bench self-improve stages gemini phone accessibility click-path-audit accessible-motion toolchain memory-fix goal local-draft adjust risk-assess bug-groups ui-check from .* to ~\/.claude\/skills and ~\/.agents\/skills/)
    assert.match(out, /claude mcp remove --scope user 21st/)
    assert.match(out, /claude mcp add-json --scope user 21st .*"type":"http"/)
    assert.match(out, /codex plugin add superpowers@superpowers-dev/)
    assert.match(out, /to ~\/.claude\/skills and ~\/.agents\/skills/)
    assert.doesNotMatch(out, /secret-key-1/)
    assert.ok(!fs.existsSync(path.join(dir, 'mods')))
    // A plain-text key is moved with no key given, and never printed.
    fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({ mcpServers: { '21st': { headers: { 'x-api-key': 'plain-key-2' } } } }))
    fs.writeFileSync(plan, JSON.stringify(setupSteps(KIT, { ...fresh, ...setupState(dir), modsDir: path.join(dir, 'mods'), platform: 'darwin' })))
    const env: NodeJS.ProcessEnv = { ...process.env, HOME: dir, USERPROFILE: dir }
    delete env.API_KEY_21ST
    const moved = execFileSync(process.execPath, [path.join(__dirname, '..', 'kit', 'setup-run.mjs'), plan, '--dry-run'], { encoding: 'utf8', env })
    assert.match(moved, /claude mcp add-json --scope user 21st/)
    assert.doesNotMatch(moved, /plain-key-2/)
    fs.rmSync(dir, { recursive: true, force: true })
  })
})

describe('claude call', () => {
  it('registers the ask tool directly when the Windows command is unresolved', () => {
    const args = ['mcp', 'add', '--scope', 'user', 'switchboard', '--', 'node', 'C:\\Users\\A B\\.claude\\switchboard\\ask\\ask-server.mjs']
    assert.deepEqual(claudeCall(args, 'darwin'), { cmd: claudeBinary(), args, shell: false })
    const w = claudeCall(args, 'win32')
    assert.equal(w.shell, false)
    assert.equal(w.cmd, 'claude')
    assert.deepEqual(w.args, args)
  })
})

describe('codex profile', () => {
  const footer = '[features]\ntui_extensions_statusline = true\n\n[tui]\nstatus_line_provider = { server = "switchboard", tool = "statusline" }\n'
  it('turns off only the installed GATED plugins', () => {
    assert.equal(codexProfileText(['bland@bland', 'superpowers@superpowers-dev', 'marketing-skills@marketingskills']),
      footer + '\n[plugins."bland@bland"]\nenabled = false\n\n[plugins."marketing-skills@marketingskills"]\nenabled = false\n')
    assert.equal(codexProfileText(['superpowers@superpowers-dev']), footer)
  })
  it('writes switchboard.config.toml from config.toml and rewrites it only on change', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-cxprof-'))
    try {
      fs.writeFileSync(path.join(home, 'config.toml'), '[plugins."aws-core@claude-plugins-official"]\nenabled = true\n\n[plugins."ponytail@ponytail"]\nenabled = true\n')
      writeCodexProfile(home)
      const file = path.join(home, 'switchboard.config.toml')
      assert.equal(fs.readFileSync(file, 'utf8'), footer + '\n[plugins."aws-core@claude-plugins-official"]\nenabled = false\n')
      fs.utimesSync(file, new Date(0), new Date(0))
      writeCodexProfile(home)
      assert.equal(fs.statSync(file).mtimeMs, 0)
    } finally { fs.rmSync(home, { recursive: true, force: true }) }
  })
})

describe('setup state', () => {
  it('adds enabled Claude tools once alongside the kit, skipping hooks, LSPs and other copies', t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-setup-'))
    t.after(() => fs.rmSync(home, { recursive: true, force: true }))
    const put = (p: string, body: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body) }
    const root = path.join(home, '.claude', 'plugins')
    const tools = { 'founder@emotix': 'skills', 'review@extra': 'commands', 'qa@extra': 'agents', 'mcp@known': '.mcp.json', 'github@extra': 'skills', 'off@extra': 'skills', 'guard@extra': 'hooks', 'swift@extra': '.lsp.json', 'mod@kenneth-mods': 'skills', 'codex@openai-codex': 'skills' }
    const plugins = Object.fromEntries(Object.entries(tools).map(([id, file]) => {
      const installPath = path.join(root, id)
      put(path.join(installPath, file.startsWith('.') ? file : file + '/x.md'), '{}')
      return [id, [{ installPath }]]
    }))
    put(path.join(root, 'installed_plugins.json'), JSON.stringify({ plugins }))
    put(path.join(root, 'known_marketplaces.json'), JSON.stringify(Object.fromEntries(['extra', 'emotix', 'kenneth-mods'].map(n => [n, { source: { source: 'github', repo: n === 'emotix' ? KIT.marketplaces.emotix : 'org/' + n } }]))))
    put(path.join(home, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: Object.fromEntries(Object.keys(plugins).map(id => [id, id !== 'off@extra'])) }))
    put(path.join(home, '.codex', 'config.toml'), '[plugins."github@curated"]\n[marketplaces.known]\n')
    const commands = runs(setupState(home)).filter(c => c.startsWith('codex plugin '))
    assert.deepEqual(commands.filter(c => /@extra|@known|org\/|@kenneth-mods|@openai-codex/.test(c)), [
      'codex plugin marketplace add org/extra', 'codex plugin add review@extra', 'codex plugin add qa@extra', 'codex plugin add mcp@known',
    ])
    assert.deepEqual(commands.filter(c => /founder/.test(c)), ['codex plugin marketplace add emotixco/claude-skills-founder', 'codex plugin add founder@emotix'])
  })

  it('reads installed plugins, marketplaces and user mcps, empty when missing', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-setup-'))
    assert.deepEqual(setupState(home), { plugins: [], marketplaces: [], mcps: [], plain: [], codex: { plugins: [], marketplaces: [], mcps: [] } })
    fs.mkdirSync(path.join(home, '.claude', 'plugins'), { recursive: true })
    fs.writeFileSync(path.join(home, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'a@b': [] } }))
    fs.writeFileSync(path.join(home, '.claude', 'plugins', 'known_marketplaces.json'), JSON.stringify({ b: { source: {} } }))
    fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { slack: {} } }))
    fs.mkdirSync(path.join(home, '.codex'), { recursive: true })
    fs.writeFileSync(path.join(home, '.codex', 'config.toml'), 'model = "x"\n[mcp_servers.figma]\nurl = "u"\n[mcp_servers.figma.env]\nA = "b"\n[mcp_servers."my-srv"]\n[plugins."github@openai-curated"]\nenabled = true\n[marketplaces.superpowers-dev]\nsource = "x"\n[projects."/x"]\n')
    assert.deepEqual(setupState(home), { plugins: ['a@b'], marketplaces: ['b'], mcps: ['slack'], plain: [], codex: { plugins: ['github@openai-curated'], marketplaces: ['superpowers-dev'], mcps: ['figma', 'my-srv'] } })
    // A key written into the config in plain text counts as missing, so the next run replaces it.
    fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { a: { headers: { 'x-api-key': 'k1' } }, b: { headers: { 'x-api-key': '${API_KEY_21ST}' } }, c: { headersHelper: 'node x' } } }))
    assert.deepEqual(setupState(home).mcps, ['b', 'c'])
    assert.deepEqual(setupState(home).plain, ['a'])
    fs.rmSync(home, { recursive: true, force: true })
  })
})

describe('setup key lines', () => {
  const says = (o = {}) => steps(o).flatMap(s => (s.say ? [s.say] : []))
  it('points a missing key to Sign-ins, not ~/.zshrc', () => {
    const lines = says({ keys: [{ name: 'GEMINI_API_KEY', saved: true, last4: 'wxyz', checked: { ok: true, at: 1 } }, { name: 'OPENROUTER_API_KEY', saved: false }] })
    assert.ok(lines.includes('Gemini key: saved (ends wxyz), works.'))
    assert.ok(lines.includes('OpenRouter (Jev, MiroFish) key: missing. Get one at https://openrouter.ai/keys and paste it in Switchboard: Settings, Accounts, API keys.'))
    assert.ok(!lines.some(l => l.includes('zshrc')))
  })
  it('names MiroFish on the Zep line with its sign-up link, and adds no prompt step', () => {
    const s = steps({ keys: [{ name: 'ZEP_API_KEY', saved: false }] })
    assert.ok(s.some(x => x.say === 'Zep (MiroFish) key: missing. Get one at https://app.getzep.com and paste it in Switchboard: Settings, Accounts, API keys.'))
    assert.ok(!s.some(x => x.key && x.key.name !== '21st'))
  })
  it('says nothing about keys when an older caller passes none', () => {
    assert.ok(!says().some(l => /key:/.test(l)))
  })
})

describe('Local models', () => {
  const models = [{ name: 'gemma3:12b', bytes: 8.2e9 }, { name: 'qwen3:4b', bytes: 2.5e9 }]
  it('only installs Ollama if missing and reuses the small pulls first', () => {
    const steps = modelSteps(false, models, 'darwin')
    assert.deepEqual(steps.map(s => s.run?.join(' ')), ['brew install ollama', 'brew services start ollama', 'ollama pull qwen3:4b', 'ollama pull gemma3:12b'])
    assert.deepEqual(modelSteps(true, models, 'darwin'), steps.slice(1))
    assert.deepEqual(modelSteps(false, [], 'darwin'), [])
    assert.equal(modelSteps(false, models, 'win32')[0].run?.[0], 'winget')
  })

  it('retries an interrupted pull without Claude or a second copy of a finished model', () => {
    if (process.platform === 'win32') return
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-models-')), plan = path.join(dir, 'plan.json')
    const mock = path.join(dir, 'mock.mjs')
    fs.writeFileSync(mock, `import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
fs.statfsSync = () => ({ bavail: 30e9, bsize: 1 })
syncBuiltinESMExports()
globalThis.fetch = async () => Response.json({ models: [{ name: 'gemma3:12b' }] })`)
    fs.writeFileSync(path.join(dir, 'ollama'), `#!/bin/sh
echo "fake $*"
if [ -f "$HOME/partial" ]; then echo resumed; else echo x > "$HOME/partial"; exit 1; fi
`, { mode: 0o755 })
    fs.writeFileSync(plan, JSON.stringify(modelSteps(true, models, 'darwin')))
    const run = () => execFileSync(process.execPath, ['--import', mock, path.join(__dirname, '..', 'kit', 'setup-run.mjs'), plan], { encoding: 'utf8', env: { ...process.env, HOME: dir, PATH: dir } })
    assert.match(run(), /fake pull qwen3:4b[\s\S]*Download again/)
    const resumed = run()
    assert.match(resumed, /fake pull qwen3:4b[\s\S]*resumed/)
    assert.doesNotMatch(resumed, /Claude|gemma3/)
  })

  it('checks the entire download and leaves the same 5 GB as the runner', () => {
    assert.match(modelRoom(14.7e9, 9.1e9)!, /14.7 GB to download, 9.1 GB free on this disk/)
    assert.ok(modelRoom(14.7e9, 19.7e9 - 1))
    assert.equal(modelRoom(14.7e9, 19.7e9), undefined)
  })
})
