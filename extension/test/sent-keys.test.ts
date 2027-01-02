/** A key in a text Switchboard sends by itself: cut out before the program that sends it gets the text, by argument, stdin or temp file. */
import { after, beforeEach, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { ALL_SENT, type SentKind } from '../src/hub/sent-kinds'
import type { ChatProfile, ChatProgress, Installed } from '../src/hub/types'

// The modules keep the home folder from when they load.
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-home-')), was = { HOME: process.env.HOME, PATH: process.env.PATH, SWITCHBOARD_SENT_DIR: process.env.SWITCHBOARD_SENT_DIR }
Object.assign(process.env, { HOME, PATH: `${path.join(HOME, 'bin')}:${was.PATH}`, SWITCHBOARD_SENT_DIR: path.join(HOME, 'sent') })
after(() => { Object.assign(process.env, was); fs.rmSync(HOME, { recursive: true, force: true }) })
beforeEach(() => fs.rmSync(path.join(HOME, 'got'), { force: true }))

const put = (at: string, text: string) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, text, { mode: 0o755 }) }
// What each one was handed goes to ~/got. claude with the prompt as an argument gets an open stdin, so cat would wait.
const sh = '#!/bin/sh\nprintf "%s\\n" "$@" >> "$HOME/got"\ncase "$*" in *"ship the cart"*) ;; *) cat >> "$HOME/got" ;; esac\necho fine\n'
const py = `import os, sys
with open(os.path.join(os.environ['HOME'], 'got'), 'a') as got:
    for a in sys.argv[1:]:
        got.write((open(a).read() if a.endswith('.json') else a) + '\\n')
print('{"_id":"0","addressed":0.9,"role":"qa","role_conf":0.99,"t0":0.9}')
print('ANSWER: yes')
`
put(path.join(HOME, '.local', 'bin', 'claude'), sh)
put(path.join(HOME, 'bin', 'codex'), sh)
put(path.join(HOME, '.claude', 'skills', 'claude-x-jev', 'scripts', 'jev.py'), py)
put(path.join(HOME, '.claude', 'skills', 'phone', 'call.py'), py)
put(path.join(HOME, '.claude', 'skills', 'crowd-ab', 'scripts', 'crowd-ab.mjs'), `import fs from 'node:fs'
fs.writeFileSync(process.env.HOME + '/got', process.argv.slice(2).map(a => a.startsWith('@') ? fs.readFileSync(a.slice(1), 'utf8') : a).join('\\n'))`)

const KEYS = [`sk-ant-${'a1'.repeat(15)}`, `AIza${'b2'.repeat(18)}`, `ghp_${'c3'.repeat(15)}`]
const TEXT = `ship the cart with ${KEYS.join(' and ')} today`, CLEAN = 'ship the cart with [removed] and [removed] and [removed] today'

it('no key gets through, for any kind, and the list shows what left', { skip: process.platform !== 'darwin' }, async () => {
  const { quickAsk } = await import('../src/hub/brain'), { realRun, summaryArgs } = await import('../src/hub/summary'), { runCli } = await import('../src/hub/discuss')
  const { checkAsked } = await import('../src/hub/coverage'), { labelTask } = await import('../src/hub/picker'), { jevStart } = await import('../src/hub/smart-tools')
  const { jobArgs, realRun: learnRun } = await import('../src/hub/learn'), { ring } = await import('../src/hub/phone'), { readRuns, sendRun } = await import('../src/hub/test-run')
  const { listSent, sentText } = await import('../src/hub/sent'), { saveLocalOnly } = await import('../src/hub/test-lab')
  saveLocalOnly(false)
  const ask = (kind: SentKind) => () => quickAsk({ kind })(TEXT), run = (kind: SentKind) => () => realRun({ kind })(summaryArgs(TEXT))
  const chat = { sessionId: 'c1', cwd: HOME, state: 'done', asked: [TEXT], tasks: [{ status: 'completed', subject: TEXT }] } as unknown as ChatProgress
  const tool = { name: 'shop@x', kind: 'plugin', about: 'Shop tools' } as unknown as Installed
  const ways: Partial<Record<SentKind, Array<() => Promise<unknown>>>> = {
    ...Object.fromEntries((['title', 'tidy', 'split', 'route', 'plan', 'ideas', 'research', 'translate', 'jarvis'] as const).map(k => [k, [ask(k)]])),
    summary: [run('summary')], commit: [run('commit')],
    discuss: [() => runCli('claude', TEXT, HOME), () => runCli('codex', TEXT, HOME)],
    learn: [() => learnRun(jobArgs('aar', TEXT, 'id'), HOME)],
    pick: [() => labelTask(TEXT, 'shop-route'), () => jevStart({ plugins: { 'shop@x': true }, skills: {} } as unknown as ChatProfile, TEXT, [tool], {})],
    asked: [() => checkAsked(chat)],
    call: [() => ring({ key: 'k', text: TEXT, context: TEXT })],
    lab: [async () => { const id = sendRun({ tool: 'crowd', project: '*', goal: TEXT, options: [{ label: 'A', text: TEXT }] }, true, {}, path.join(HOME, 'live')); for (let i = 0; i < 100 && !readRuns(path.join(HOME, 'live')).some(r => r.id === id && r.state !== 'running'); i++) await new Promise(r => setTimeout(r, 50)) }],
  }
  // Phone alerts, Sync and the shared Plan are in sent-calls.test.ts; the model check sends two fixed words.
  assert.deepEqual(ALL_SENT.filter(k => !ways[k]).sort(), ['models', 'push', 'sync', 'todo'])
  for (const [kind, sends] of Object.entries(ways)) for (const [n, send] of sends.entries()) {
    fs.rmSync(path.join(HOME, 'got'), { force: true })
    await send()
    const got = fs.readFileSync(path.join(HOME, 'got'), 'utf8'), [row] = (await listSent()).rows
    assert.ok(got.includes(CLEAN), `${kind} ${n}: ${got.slice(0, 300)}`)
    assert.ok(KEYS.every(k => !got.includes(k)), `${kind} ${n}`)
    assert.equal(row.kind, kind)
    assert.ok((await sentText(row.id))!.text!.includes(CLEAN), `${kind} ${n}`)
  }
})
