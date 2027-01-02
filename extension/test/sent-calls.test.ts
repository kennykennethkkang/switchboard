/** Every place that can send something off this computer, so a new one cannot skip the list in sent.ts. */
import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'child_process'
import * as crypto from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { quickAsk } from '../src/hub/brain'
import { runCli } from '../src/hub/discuss'
import { bindSent, clearSent, listSent, sentText } from '../src/hub/sent'
import { buildMapping, runSync } from '../src/hub/sync-core'
import { tidyText } from '../src/hub/tidy'
import { addTodo, pushTodo, TODO_REF, updateDoc } from '../src/hub/todo'
import { addSubscription, sendPush } from '../src/hub/web-push'
import { w } from './sync-box'

const SRC = path.join(__dirname, '..', 'src')
const KEY = `sk-ant-${'a1'.repeat(15)}`
const OUT = /claudeBinary\(\)|cliArgs\(ai\)|quickAskArgs\(|\[JEV, |"\$0" ask|\[SCRIPT, text,|\bfetch\(|\?\? fetch\b|= fetch\b|globalThis\.fetch\b|\bfetcher\(|https?\.request\(|git\((?:root, )?\[(?:\.\.\.NO_HOOKS, )?'push'/
const HERE = 'stays on this computer'
/** file: how many of its lines look like a way out, and why that is fine. listed: its texts go through sendOut or noteSent. */
const KNOWN: Record<string, [lines: number, why: string]> = {
  'hub/brain.ts': [1, 'listed'], 'hub/summary.ts': [2, 'listed'], 'hub/discuss.ts': [2, 'listed'], 'hub/learn.ts': [1, 'listed'], 'hub/model-watch.ts': [2, 'listed'],
  'hub/coverage.ts': [1, 'listed'], 'hub/picker.ts': [1, 'listed'], 'hub/probe.ts': [1, 'listed'], 'hub/smart-tools.ts': [1, 'listed'],
  'hub/web-push.ts': [1, 'listed'], 'hub/phone.ts': [1, 'listed'], 'hub/sync.ts': [1, 'listed'], 'hub/todo.ts': [3, 'listed'],
  'hub/sync-core.ts': [1, 'sync.ts lists it through sending'],
  'discovery.ts': [1, HERE], 'hub/dev.ts': [2, HERE], 'hub/local.ts': [1, HERE], 'hub/local-models.ts': [3, HERE], 'hub/mirofish.ts': [6, HERE], 'hub/nemotron-provider.ts': [1, HERE], 'hub/voice.ts': [3, HERE],
  'hub/git.ts': [1, 'his own pushes, from the buttons'],
  'hub/health.ts': [3, 'asks npm for a version number'], 'hub/updater.ts': [1, 'asks GitHub for the newest version'], 'hub/keys.ts': [1, 'asks a service whether a key works'],
  'hub/ais.ts': [1, 'asks whether a model is there'], 'hub/hub-panel-sweep.ts': [1, 'turns a plugin on or off'], 'hub/setup.ts': [2, 'finds the program'],
}
const waysOut = (f: string) => fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').filter(l => OUT.test(l) && !/^\s*(?:\/\/|\*|\/\*)/.test(l)).length

describe('ways off this computer', () => {
  it('are all known, and the ones that carry a text are on the list', () => {
    const files = (fs.readdirSync(SRC, { recursive: true }) as string[]).map(f => f.replace(/\\/g, '/')).filter(f => f.endsWith('.ts'))
    assert.deepEqual(Object.fromEntries(files.map(f => [f, waysOut(f)] as const).filter(([, n]) => n).sort()), Object.fromEntries(Object.entries(KNOWN).map(([f, [n]]) => [f, n] as const).sort()),
      'A new way out: send its text through sendOut or noteSent (hub/sent.ts), then count it here')
    for (const [f, [, why]] of Object.entries(KNOWN)) if (why === 'listed') assert.match(fs.readFileSync(path.join(SRC, f), 'utf8'), /\b(?:sendOut|noteSent)\(/, f)
  })
})

describe('what each sender puts on the list', { skip: process.platform === 'win32' }, () => {
  const was = { HOME: process.env.HOME, PATH: process.env.PATH, SWITCHBOARD_SENT_DIR: process.env.SWITCHBOARD_SENT_DIR }
  let home = ''
  const fake = (at: string, script: string) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, `#!/bin/sh\n${script}\n`, { mode: 0o755 }) }
  const rows = async () => (await listSent()).rows.map(({ id: _i, at: _a, ...r }) => r)
  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-sent-'))
    Object.assign(process.env, { HOME: home, SWITCHBOARD_SENT_DIR: path.join(home, 'sent') })
    fake(path.join(home, '.local', 'bin', 'claude'), 'cat > /dev/null; echo ran >> "$HOME/ran"; echo "<tidied>Fix the cart.</tidied>"')
  })
  afterEach(() => { Object.assign(process.env, was); bindSent(() => ({})); fs.rmSync(home, { recursive: true, force: true }) })

  it('a quick ask: its kind, chat and project', async () => {
    await quickAsk({ kind: 'route', chat: 'c1', project: 'Shop' })('which project?')
    assert.deepEqual(await rows(), [{ kind: 'route', to: 'claude', chat: 'c1', project: 'Shop', length: 14 }])
  })

  it('Tidy off: Claude is not started, only spacing is tidied, and it says why', async () => {
    assert.equal((await tidyText('fix  the cart', quickAsk({ kind: 'tidy' }))).text, 'Fix the cart.')
    fs.rmSync(path.join(home, 'ran'))
    bindSent(() => ({ sentOff: 'tidy' }))
    assert.deepEqual(await tidyText('fix  the cart', quickAsk({ kind: 'tidy' })), { text: 'fix  the cart', note: 'Off in What leaves this computer, so only spacing was tidied.' })
    assert.ok(!fs.existsSync(path.join(home, 'ran')))
    assert.equal((await rows()).length, 1)
  })

  it('Discuss: the AI it went to, and a run that failed', async () => {
    fake(path.join(home, 'bin', 'codex'), 'cat > /dev/null; exit 1')
    process.env.PATH = `${path.join(home, 'bin')}:${was.PATH}`
    await assert.rejects(runCli('codex', 'page or panel?', home))
    assert.deepEqual((await rows()).map(r => [r.kind, r.to, r.ok]), [['discuss', 'codex', false]])
  })

  it('a phone alert: once for all phones, kept beside them, and none when phone notices are off', async () => {
    const ua = crypto.createECDH('prime256v1'); ua.generateKeys()
    const keys = { p256dh: ua.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') }
    for (const n of ['1', '2']) addSubscription({ endpoint: `https://web.push.apple.com/${n}`, keys }, home)
    let posts = 0, size = 0
    const opts = { chat: 'c1', dir: home, fetch: async (_url: string, r: { body: Buffer }) => { posts++; size = r.body.length; return { status: 201 } } }
    // 86 bytes of header, 1 of padding and a tag of 16 around the text.
    await sendPush('Cart', `is done with ${KEY}`, opts)
    assert.equal(size, 103 + JSON.stringify({ title: 'Cart', body: 'is done with [removed]', chat: 'c1' }).length)
    clearSent(path.join(home, 'sent'))
    posts = 0
    await sendPush('Cart', 'is done', opts)
    bindSent(() => ({ phoneWhen: 'never' }))
    await sendPush('Cart', 'is done again', opts)
    assert.equal(posts, 2)
    const [row, ...more] = (await listSent()).rows
    assert.deepEqual([row.to, row.chat, row.ok, more.length, (await sentText(row.id))!.text], ['phone', 'c1', undefined, 0, 'Cart\nis done'])
  })

  it('a shared Plan: only the lines its repo does not have yet', async () => {
    const root = path.join(home, 'Shop'), bare = path.join(home, 'bare.git'), git = (...a: string[]) => execFileSync('git', a, { cwd: root, stdio: 'pipe' })
    execFileSync('git', ['init', '-q', '--bare', bare]); execFileSync('git', ['init', '-q', root])
    git('config', 'user.name', 't'); git('config', 'user.email', 't@t'); git('remote', 'add', 'origin', bare)
    await updateDoc({ root }, d => addTodo(d, 'Bigger cart button'))
    assert.equal(await pushTodo(root), undefined)
    git('fetch', '-q', 'origin', `+${TODO_REF}:refs/switchboard/todo-remote`)
    await pushTodo(root)
    await updateDoc({ root }, d => addTodo(d, 'Dark footer'))
    await pushTodo(root)
    const list = (await listSent()).rows
    assert.deepEqual(await Promise.all(list.map(async r => [r.kind, r.to, r.project, (await sentText(r.id))!.text])), [['todo', 'repo', 'Shop', 'Dark footer'], ['todo', 'repo', 'Shop', 'Bigger cart button']])
    // The list goes to the repo as it is: a cut one would come back and overwrite his. Only the page hides the key.
    await updateDoc({ root }, d => addTodo(d, `Rotate ${KEY}`))
    await pushTodo(root)
    assert.ok(execFileSync('git', ['show', `${TODO_REF}:todo.json`], { cwd: bare, encoding: 'utf8' }).includes(KEY))
    assert.match((await sentText((await listSent()).rows[0].id))!.text!, /^Rotate \[removed\]$/m)
  })

  it('Sync: the names of the files, and when GitHub did not take them', async () => {
    const bare = path.join(home, 'bare.git'), vault = path.join(home, 'vault'), said: string[] = []
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare])
    const sync = () => runSync({ repoDir: path.join(home, 'repo'), remote: bare, stateFile: path.join(home, 's.json'), backupDir: path.join(home, 'b'), host: 'h',
      map: buildMapping({ projects: [], claudeProjects: path.join(home, 'claude'), vault, sbDir: path.join(home, 'sb') }), sending: f => { said.push(f.trim()); return () => said.push('failed') } })
    w(path.join(vault, 'caf\u00e9.md'), 'a\n'); await sync()
    await sync()
    w(path.join(vault, 'b.md'), 'b\n'); await sync()
    assert.deepEqual(said, ['vault/caf\u00e9.md', 'A\tvault/b.md'])
    fs.writeFileSync(path.join(bare, 'hooks', 'pre-receive'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    w(path.join(vault, 'c.md'), 'c\n')
    await assert.rejects(sync())
    assert.equal(said[said.length - 1], 'failed')
  })
})
