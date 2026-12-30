import { it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import Module = require('node:module')

it('opens the tab in the window with the lead chat terminal, also while the chat collects no messages', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-tab-'))
  fs.mkdirSync(path.join(home, '.claude', 'switchboard'), { recursive: true })
  Object.assign(process.env, { HOME: home, USERPROFILE: home })
  const opened: string[] = []
  const vscode = {
    EventEmitter: class { event = () => ({ dispose() {} }); fire() {} dispose() {} },
    ThemeIcon: class {},
    window: { createTerminal: (o: { name: string }) => { opened.push(o.name); return { show() {}, dispose() {} } } },
    workspace: {},
  }
  const hub = { get: () => ({ chats: [{ sessionId: 'lead', name: 'Lead chat', takes: false }] }), holds: async () => true }
  const loader = Module as unknown as { _load: (req: string, ...rest: unknown[]) => unknown }
  const load = loader._load
  loader._load = function (this: unknown, req: string, ...rest: unknown[]) { return req === 'vscode' ? vscode : req === './hub-service' ? { hub } : load.call(this, req, ...rest) }
  let resumed = true
  try {
    const { claimCodexJob, codexJobHook, disposeCodexJobs } = require('../src/hub/codex-jobs') as typeof import('../src/hub/codex-jobs')
    const started = { hook_event_name: 'SessionStart', codex_run: 'run-1', session_id: 'lead', role_run: 'engineer-codex', transcript_path: path.join(home, 'none.jsonl') }
    await codexJobHook(started)
    // A resume long after the first claim ran out: the window with the tab claims it again.
    const claims = path.join(home, '.claude', 'switchboard', 'codex-job-claims.json')
    fs.rmSync(claims)
    await codexJobHook(started)
    resumed = claimCodexJob(claims, 'run-1')
    disposeCodexJobs()
  } finally { loader._load = load }
  assert.deepEqual(opened, ['Codex engineer · Lead chat'])
  assert.equal(resumed, false)
})
