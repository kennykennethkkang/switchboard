import './temp-home'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { AIS, codexRow, detectNemotron, keptNemotron, rolloutLines } from '../src/hub/ais'
import { localEnv } from '../src/hub/nemotron-provider'
import { ask, codexArgs, NEMOTRON_PROMPT } from '../src/hub/projects'
import { HOSTED, NVIDIA_URL, OLLAMA_URL, localRefs } from '../src/hub/nemotron'
import { commandProblem } from '../src/hub/routes'
import { restoredOurs } from '../src/hub/terminal-tags'

const local = 'local:nemotron-3.5-bolt:e2b'
const copy = 'switchboard-nemotron-3.5-bolt-e2b'

test('a Nemotron start and resume override both Codex gear picks', () => {
  const gear = { codexModel: ask.codexModel, codexEffort: ask.codexEffort }
  Object.assign(ask, { codexModel: 'gpt-6-luna', codexEffort: 'xhigh' })
  try {
    for (const args of [['hi'], ['resume', 'id']]) {
      const hosted = codexArgs(args, { model: HOSTED[0], effort: 'medium' })
      assert.ok(hosted.includes('model_provider=switchboard_nvidia'))
      assert.match(hosted.join(' '), /model_providers\.switchboard_nvidia=.*https:\/\/integrate\.api\.nvidia\.com\/v1.*auth=\{command=".+",args=\[.*NVIDIA_API_KEY/)
      assert.equal(hosted[hosted.indexOf('-m') + 1], 'nvidia/nemotron-3.5-lightning-30b-a3b')
      const mac = codexArgs(args, { model: local })
      assert.ok(mac.includes('model_provider=switchboard_ollama'))
      assert.ok(mac.includes('model_context_window=32768'))
      assert.ok(hosted.includes('model_context_window=262144'))
      // Codex fetches the key itself; the user's own shell_environment_policy stays as it is.
      assert.doesNotMatch(hosted.join(' '), /env_key|shell_environment_policy/)
      for (const run of [hosted, mac]) assert.ok(run.includes('web_search="disabled"'))
      assert.equal(mac[mac.indexOf('-m') + 1], copy)
      assert.match(mac.join(' '), /http:\/\/127.0.0.1:11434\/v1/)
      assert.doesNotMatch(mac.join(' '), /NVIDIA/)
      for (const a of [hosted, mac]) {
        assert.match(a.join(' '), /wire_api="responses"/)
        assert.doesNotMatch(a.join(' '), /gpt-|xhigh|effort=medium/)
        // config.toml's own effort would go out otherwise, and NVIDIA lists none, low, medium and high only.
        assert.ok(a.includes('model_reasoning_effort=high'))
        assert.equal(a.at(-1), args.at(-1))
      }
    }
  } finally { Object.assign(ask, gear) }
})

test('a Nemotron chat starts light: no ChatGPT apps, and on this Mac only our own MCP server', () => {
  const home = process.env.CODEX_HOME, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-'))
  process.env.CODEX_HOME = dir
  try {
    const off = (model?: string) => codexArgs(['hi'], { model }).filter(a => /^(features|mcp_servers)\b/.test(a))
    assert.deepEqual(off(local), ['features.apps=false', 'features.code_mode=false', 'features.plugins=false', 'features.multi_agent=false'], 'no config.toml yet')
    fs.writeFileSync(path.join(dir, 'config.toml'), '[mcp_servers.figma]\nurl = "x"\n[mcp_servers.switchboard]\ncommand = "node"\n[mcp_servers.switchboard.env]\nA = "b"\n[mcp_servers."my docs"]\nurl = "y"\n')
    assert.deepEqual(off(local).slice(4), ['mcp_servers={figma={enabled=false},"my docs"={enabled=false}}'])
    fs.writeFileSync(path.join(dir, 'config.toml'), 'mcp_servers.dotted.command = "x"\nmodel = "m"\n# [mcp_servers.old]\n[ mcp_servers . spaced ] # note\nurl = "x"\n[mcp_servers.\'one.dot\']\nurl = "x"\n[mcp_servers."a\\"b"]\nurl = "x"\n[mcp_servers."\\U0001F600"]\nurl = "x"\n[other]\nmcp_servers.not = "x"\n[mcp_servers.spaced.env]\nA = "b"\n')
    assert.deepEqual(off(local).slice(4), ['mcp_servers={' + ['dotted', 'spaced', '"one.dot"', '"a\\"b"'].map(n => n + '={enabled=false}').join() + '}'])
    // A name from inside a multi-line string is no server, and Codex stops on one it does not know.
    fs.writeFileSync(path.join(dir, 'config.toml'), 'developer_instructions = """\nSay \\"""hi" and add\n[mcp_servers.fake]\nmcp_servers.fake2.url = "x"\n""""\nnotify = ["a # b"]\nnote = \'\'\'\n[mcp_servers.fake3]\n\'\'\'\n[mcp_servers."a#b"] # it\'s ours\nurl = "it\'s"\n[mcp_servers.real]\nurl = "x"\n')
    assert.deepEqual(off(local).slice(4), ['mcp_servers={"a#b"={enabled=false},real={enabled=false}}'])
    assert.deepEqual(off(HOSTED[0]), ['features.apps=false', 'features.code_mode=false'], 'NVIDIA refuses the custom tool of code mode')
    assert.deepEqual(off('gpt-6-luna'), [], 'a Codex chat keeps everything')
    const prompt = (model: string) => codexArgs(['hi'], { model }).find(a => a.startsWith('model_instructions_file='))
    assert.equal(prompt(local), undefined, 'Codex stops on a file that is not there')
    fs.mkdirSync(path.dirname(NEMOTRON_PROMPT), { recursive: true })
    fs.writeFileSync(NEMOTRON_PROMPT, 'x')
    for (const m of [local, HOSTED[0]]) assert.equal(prompt(m), 'model_instructions_file=' + JSON.stringify(NEMOTRON_PROMPT))
    assert.equal(prompt('gpt-6-luna'), undefined)
  } finally {
    if (home === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = home
    fs.rmSync(NEMOTRON_PROMPT, { force: true })
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('discovery shares in-flight requests, respects key changes and caches each list separately', async t => {
  let now = 1, saved = false, cli = false
  t.mock.method(Date, 'now', () => now)
  const calls: string[] = []
  const detect = detectNemotron(async () => cli, () => saved, async (url, init) => {
    calls.push(String(url))
    assert.ok(init?.signal)
    if (String(url) === NVIDIA_URL + '/models') {
      await new Promise(r => setImmediate(r))
      return Response.json({ data: [{ id: 'nvidia/nemotron-test' }] })
    }
    return Response.json({ models: [{ name: local.slice(6) }, { name: copy + ':latest' }] })
  })
  assert.equal((await detect()).installed, false)
  cli = true
  assert.deepEqual((await detect()).models, [local])
  assert.deepEqual(calls, [OLLAMA_URL + '/api/tags'])
  saved = true
  assert.deepEqual((await detect()).models, [...HOSTED, local])
  for (let i = 0; i < 500 && (await detect()).models?.[0] === HOSTED[0]; i++) await new Promise(r => setImmediate(r))
  const both = await Promise.all([detect(), detect()])
  assert.deepEqual(both[0].models, ['nvidia:nemotron-test', local])
  assert.equal(both[0].installed, true)
  now += 300_000
  await detect()
  assert.deepEqual(calls, [OLLAMA_URL + '/api/tags', NVIDIA_URL + '/models', OLLAMA_URL + '/api/tags'])
  saved = false
  assert.deepEqual((await detect()).models, [local])
  saved = true
  now += 86_400_000
  await detect()
  assert.equal(calls.filter(x => x.endsWith('/models')).length, 2)
})

test('a slow or empty NVIDIA list never holds up or empties the picker', async () => {
  const slow = detectNemotron(async () => true, () => true, (url => String(url).startsWith(NVIDIA_URL) ? new Promise(() => {}) : Promise.reject(Error('off'))) as typeof fetch)
  assert.deepEqual((await slow()).models, HOSTED)
  const empty = detectNemotron(async () => true, () => true, async url => String(url).startsWith(NVIDIA_URL) ? Response.json({ data: [] }) : Response.json({ models: [] }))
  await empty()
  assert.deepEqual((await empty()).models, HOSTED)
})

test('a failed NVIDIA read is tried again in minutes, not the next day', async t => {
  let now = 1, up = false
  t.mock.method(Date, 'now', () => now)
  const detect = detectNemotron(async () => true, () => true, async url => {
    if (!up) throw Error('offline')
    return Response.json(String(url).startsWith(NVIDIA_URL) ? { data: [{ id: 'nvidia/nemotron-test' }] } : { models: [] })
  })
  await detect()
  up = true
  now += 300_000
  await detect()
  assert.deepEqual((await detect()).models, ['nvidia:nemotron-test'])
})

test('a model pulled after an empty look shows up within half a minute', async t => {
  let now = 1, models: { name: string }[] = []
  t.mock.method(Date, 'now', () => now)
  const detect = detectNemotron(async () => true, () => false, async () => Response.json({ models }))
  assert.equal((await detect()).installed, false)
  models = [{ name: local.slice(6) }]
  assert.equal((await detect()).installed, false)
  now += 29_999
  assert.equal((await detect()).installed, false)
  now++
  assert.deepEqual((await detect()).models, [local])
})

test('a resume line pasted in a shell gives Codex the same arguments', { skip: process.platform === 'win32' }, () => {
  for (const model of [HOSTED[0], local]) {
    const line = AIS.codex.resumeCommand('abc', model)
    const out = execFileSync('/bin/sh', ['-c', `codex() { printf '%s\\n' "$@"; }; ${line}`], { encoding: 'utf8' })
    assert.deepEqual(out.trimEnd().split('\n'), codexArgs(['resume', 'abc'], { model }))
  }
})

test('offline discovery gives one next step or the hosted fallback', async () => {
  let saved = false
  const detect = detectNemotron(async () => true, () => saved, async () => { throw Error('offline') }, async () => 'nemotron-3.5-bolt:e4b')
  assert.deepEqual(await detect(), { installed: false, models: [], detail: 'Save an NVIDIA key in Sign-ins, or download nemotron-3.5-bolt:e4b in Settings, Local models' })
  saved = true
  assert.deepEqual((await detect()).models, HOSTED)
  assert.equal(AIS.nemotron.optional, undefined)
  assert.deepEqual(await AIS.nemotron.chats(), [])
})

test('setup names the update when this Ollama is too old to pull', async () => {
  const at = (version: unknown) => detectNemotron(async () => true, () => false, async url => Response.json(String(url).endsWith('/api/version') ? { version } : { models: [] }), async () => 'nemotron-3.5-bolt:e4b')()
  assert.match((await at('0.40.18')).detail!, /update Ollama to 0\.40\.22 or newer and download nemotron-3\.5-bolt:e4b in Settings, Local models$/)
  for (const v of ['0.40.22', '0.41.0', '0.0.0-dev', undefined]) assert.doesNotMatch((await at(v)).detail!, /update/, String(v))
})

test('of two local models the one that fits this machine comes first', async () => {
  const detect = detectNemotron(async () => true, () => false, async () => Response.json({ models: ['nemotron-3.5-bolt:e2b', 'nemotron-3-nano:4b', 'nemotron-3.5-bolt:e4b'].map(name => ({ name })) }), async () => 'nemotron-3.5-bolt:e4b')
  assert.deepEqual((await detect()).models, ['local:nemotron-3.5-bolt:e4b', 'local:nemotron-3.5-bolt:e2b', 'local:nemotron-3-nano:4b'])
})

test('the compact rollout keeps the last model for our providers only', async () => {
  const file = path.join(os.homedir(), 'nemotron.jsonl')
  for (const [provider, model, ref] of [['switchboard_nvidia', 'nvidia/nemotron-test', 'nvidia:nemotron-test'], ['switchboard_ollama', copy, local], ['openai', copy, undefined]]) {
    fs.writeFileSync(file, [JSON.stringify({ type: 'session_meta', payload: { id: 'abc', cwd: '/x', model_provider: provider } }),
      ...['old', model].map(model => JSON.stringify({ type: 'turn_context', payload: { model } }))].join('\n'))
    const row = codexRow(await rolloutLines(file), 0)
    assert.equal(row?.ai, 'codex')
    assert.equal(row?.nemotron, ref)
  }
  assert.deepEqual(localRefs([copy, copy + ':latest']), [])
  assert.ok(restoredOurs(undefined, 'Nemotron: Fix'))
})

test('the hub accepts Nemotron and validates both settings', () => {
  assert.equal(commandProblem({ type: 'hub-new-chat', path: '/x', remote: false, ai: 'nemotron', model: local }), undefined)
  const check = (key: string, value: unknown) => commandProblem({ type: 'hub-switchboard', key, value })
  for (const ai of ['claude', 'codex', 'nemotron', null]) assert.equal(check('mainAi', ai), undefined)
  for (const model of [local, HOSTED[0], null]) assert.equal(check('nemotronModel', model), undefined)
  assert.ok(check('mainAi', 'hermes'))
  assert.ok(check('nemotronModel', 'local:bad name'))
})

test('a model that runs on Ollama servers never starts as a local one', async t => {
  const { ensureLocal } = await import('../src/hub/nemotron-provider')
  const asked: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const model = JSON.parse(String(init.body)).model as string
    asked.push(url.slice(OLLAMA_URL.length) + ' ' + model)
    if (model.startsWith('switchboard-')) return model.endsWith('old') ? Response.json({ parameters: 'num_ctx 32768', remote_host: 'https://ollama.com' }) : new Response('', { status: 404 })
    return Response.json({ remote_host: 'https://ollama.com' })
  })
  for (const name of ['nemotron-3-super:cloud', 'nemotron-mine', 'nemotron-old']) assert.match(await ensureLocal(name) ?? '', /runs on Ollama's servers/)
  assert.ok(!asked.some(a => a.startsWith('/api/create') || a.includes('cloud')))
})

test('a copy whose layers turn out to be remote is refused after it is made', async t => {
  const { ensureLocal } = await import('../src/hub/nemotron-provider')
  let made = false
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const model = JSON.parse(String(init.body)).model as string
    if (url.endsWith('/api/create')) { made = true; return Response.json({ status: 'success' }) }
    if (model.startsWith('switchboard-')) return made ? Response.json({ parameters: 'num_ctx 32768', remote_host: 'https://ollama.com' }) : new Response('', { status: 404 })
    return Response.json({ parameters: '' })
  })
  assert.match(await ensureLocal('nemotron-sly') ?? '', /runs on Ollama's servers/)
  assert.ok(made)
})

test('a local chat never goes through a proxy, and keeps the exceptions already set', () => {
  assert.deepEqual(localEnv({}), { NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' })
  assert.deepEqual(localEnv({ NO_PROXY: '.corp' }), { NO_PROXY: '.corp,127.0.0.1,localhost', no_proxy: '.corp,127.0.0.1,localhost' })
  for (const env of [{ no_proxy: 'a' }, { NO_PROXY: '', no_proxy: 'a' }]) assert.equal(localEnv(env).NO_PROXY, 'a,127.0.0.1,localhost')
})

test('a resume finds the Nemotron model in the listed, archived or starred row when the rollout is gone', () => {
  const at = (rows: Partial<Record<'chats' | 'archive' | 'starred', { sessionId: string; nemotron?: string }[]>>) => keptNemotron({ chats: [], archive: [], starred: [], ...rows }, 'a')
  assert.equal(at({ archive: [{ sessionId: 'a', nemotron: local }] }), local)
  assert.equal(at({ starred: [{ sessionId: 'a', nemotron: local }] }), local)
  assert.equal(at({ chats: [{ sessionId: 'a', nemotron: local }] }), local)
  assert.equal(at({ archive: [{ sessionId: 'b', nemotron: local }] }), undefined)
})

test('usage keeps Nemotron token counts unpriced', async () => {
  const { UsageScanner } = await import('../src/hub/usage')
  const root = os.homedir(), dir = path.join(root, 'sessions', '2026', '11', '23')
  fs.mkdirSync(dir, { recursive: true })
  const ev = (type: string, payload: unknown) => JSON.stringify({ timestamp: '2026-11-23T10:00:00Z', type, payload })
  fs.writeFileSync(path.join(dir, 's.jsonl'), [
    ev('session_meta', { id: 's', cwd: '/repo', model_provider: 'switchboard_ollama' }),
    ev('turn_context', { model: copy }),
    ev('event_msg', { type: 'token_count', info: { total_token_usage: { input_tokens: 9000, output_tokens: 2 }, last_token_usage: { input_tokens: 9000, output_tokens: 2 } } }),
  ].join('\n') + '\n')
  const scanner = new UsageScanner(path.join(root, 'claude'), 30, path.join(root, 'sessions'), path.join(root, 'usage.json'))
  const { rows } = await scanner.report(Date.parse('2026-11-23T12:00:00Z'))
  assert.equal(rows[0].input, 9000)
  assert.equal(rows[0].unpriced, true)
  assert.equal(rows[0].costUsd, 0)
  assert.equal(rows[0].ai, 'nemotron', 'apart from Codex, whose card counts the account')
})

test('a local copy can have an implicit latest tag or a hyphenated source tag', async () => {
  const source = 'nemotron-nano:4b-q4'
  const detect = detectNemotron(async () => true, () => false, async () => Response.json({ models: [{ name: source }] }))
  await detect()
  const meta = JSON.stringify({ type: 'session_meta', payload: { id: 'a', model_provider: 'switchboard_ollama' } })
  const row = (model: string) => codexRow([meta, JSON.stringify({ type: 'turn_context', payload: { model } })], 0)
  assert.equal(row('switchboard-nemotron-nano-4b-q4:latest')?.nemotron, 'local:' + source)
  assert.equal(row('switchboard-nemotron-test')?.nemotron, 'local:nemotron-test')
})

test('a failed Ollama read gets three seconds and retries after five', async t => {
  let now = 1, reads = 0
  t.mock.method(Date, 'now', () => now)
  const timeout = t.mock.method(AbortSignal, 'timeout')
  const detect = detectNemotron(async () => true, () => false, async url => {
    if (!String(url).endsWith('/api/tags') || ++reads === 1) throw Error('closed')
    return Response.json({ models: [{ name: local.slice(6) }] })
  })
  assert.equal((await detect()).installed, false)
  now += 4999
  assert.equal((await detect()).installed, false)
  now++
  assert.deepEqual((await detect()).models, [local])
  assert.equal(timeout.mock.calls[0].arguments[0], 3000)
})

test('a missing source or a failed copy says what to do next', async t => {
  const { ensureLocal } = await import('../src/hub/nemotron-provider')
  let source = false
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) =>
    source && url.endsWith('/api/show') && JSON.parse(String(init.body)).model === local.slice(6)
      ? Response.json({}) : new Response('', { status: 404 }))
  assert.equal(await ensureLocal(local.slice(6)), 'Ollama could not find ' + local.slice(6) + '. Download it in Settings, Local models')
  source = true
  assert.equal(await ensureLocal(local.slice(6)), 'Ollama could not create ' + copy + '. Update Ollama or free some disk space, then try again')
})
