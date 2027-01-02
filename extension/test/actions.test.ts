import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

describe('AWS login process', () => {
  it('keeps spawn errors, calls done once, and signs a single sign-on profile in with aws sso login', async () => {
    const Module = require('module') as { _load: (...args: any[]) => any }
    const original = Module._load
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill() {} })
    const errors: string[] = [], calls: string[][] = [], saved: object[] = [], warned: string[] = []
    const aws = {
      ssoProfile: (p: string) => p === 'corp', readSessions: () => ({}), writeSessions: (s: object) => saved.push(Object.keys(s)), refreshIdentity: async () => {},
      validProfileName: () => true, readPrefs: () => ({ chrome: {} }), chromeChoice: () => ({ dir: '', gone: [] }),
      writePrefs() {}, awsBinary: () => 'aws', writeOpenChrome: () => undefined, loginError: () => undefined,
      rowText: (rows: Record<string, string>, key: string, message?: string) => { if (message) errors.push(message); return { ...rows, [key]: message } },
    }
    const vscode = { window: { showWarningMessage: (t: string) => warned.push(t), showInformationMessage() {} } }
    Module._load = function (request, ...args) {
      if (request === 'vscode') return vscode
      if (request === 'child_process') return { ...original.call(this, request, ...args), spawn: (_b: string, args: string[]) => { calls.push(args); return child } }
      if (request === './aws') return aws
      if (request === './hub-service') return { hub: { get: () => ({ signIns: { chrome: [], errors: {}, notes: {} } }), set() {} } }
      return original.call(this, request, ...args)
    }
    try {
      const { awsLogin } = require('../src/hub/actions') as typeof import('../src/hub/actions')
      let done = 0
      awsLogin('work', undefined, () => done++)
      child.emit('error', new Error('spawn denied'))
      child.emit('close', 1)
      assert.equal(done, 1)
      assert.deepEqual(errors, ['aws login could not start: spawn denied'])
      assert.deepEqual(calls, [['login', '--profile', 'work']])
      const login = async (p: string, code: number) => { child.removeAllListeners(); await new Promise<void>(end => { awsLogin(p, undefined, end); child.emit('close', code) }) }
      await login('corp', 0)
      await login('work', 0)
      assert.deepEqual(calls.slice(1), [['sso', 'login', '--profile', 'corp'], ['login', '--profile', 'work']])
      // Only aws login starts a 12 hour session.
      assert.deepEqual(saved, [['work']])
      await login('corp', 1)
      assert.equal(errors.at(-1), 'aws sso login exited with code 1.')
      assert.match(warned.at(-1)!, /^aws sso login --profile corp did not finish/)
    } finally {
      Module._load = original
    }
  })
})

describe('temp files', () => {
  it('startSetup writes the plan where only he can change it', { skip: process.platform === 'win32' }, () => {
    const fs = require('node:fs') as typeof import('node:fs'), os = require('node:os') as typeof import('node:os'), path = require('node:path') as typeof import('node:path')
    const Module = require('module') as { _load: (...args: any[]) => any }
    const original = Module._load, sent: string[] = []
    const terminal = { name: 'x', show() {}, sendText: (t: string) => sent.push(t) }
    Module._load = function (request, ...args) { return request === 'vscode' ? { window: { terminals: [], createTerminal: () => terminal } } : original.call(this, request, ...args) }
    const top = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-plan-'))
    try {
      delete require.cache[require.resolve('../src/hub/actions')]
      const { startSetup } = require('../src/hub/actions') as typeof import('../src/hub/actions')
      const plan = path.join(top, 'setup', 'setup.json')
      startSetup('/ext', plan, [], 'x')
      assert.equal(fs.statSync(plan).mode & 0o777, 0o600)
      assert.equal(fs.statSync(path.dirname(plan)).mode & 0o777, 0o700)
      assert.match(sent[0], /setup-run\.mjs" ".*setup\.json"$/)
    } finally {
      Module._load = original
      fs.rmSync(top, { recursive: true, force: true })
    }
  })
  it('sweepTemp removes only its own launch files older than a day', () => {
    const fs = require('fs') as typeof import('fs'), os = require('os') as typeof import('os'), path = require('path') as typeof import('path')
    const Module = require('module') as { _load: (...args: any[]) => any }
    const original = Module._load
    Module._load = function (request, ...args) { return request === 'vscode' ? { window: {} } : original.call(this, request, ...args) }
    try {
      const { sweepTemp } = require('../src/hub/actions') as typeof import('../src/hub/actions')
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-sweep-'))
      const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
      const names = [`switchboard-${id}.txt`, `switchboard-${id}.sh`, `switchboard-${id}.ps1`, 'switchboard-setup.json', 'other.txt']
      const old = (Date.now() - 2 * 86_400_000) / 1000
      for (const n of names) { fs.writeFileSync(path.join(dir, n), ''); fs.utimesSync(path.join(dir, n), old, old) }
      fs.writeFileSync(path.join(dir, 'switchboard-1f8fad5b-d9cb-469f-a165-70867728950e.txt'), '')
      sweepTemp(dir)
      assert.deepEqual(fs.readdirSync(dir).sort(), ['other.txt', 'switchboard-1f8fad5b-d9cb-469f-a165-70867728950e.txt', 'switchboard-setup.json'])
    } finally {
      Module._load = original
    }
  })
})
