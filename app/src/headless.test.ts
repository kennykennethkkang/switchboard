import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { withSelf } from './hub-proxy'
import { chatSpawn, newChatHeadless } from './headless'
import { hub } from '../../extension/src/hub/hub-service'

const self = { port: 9, hubToken: 's', workspace: '/app', mtimeMs: 0 }

describe('withSelf', () => {
  it('adds the app itself only when no editor window is live', async () => {
    const ed = { port: 1, hubToken: 't', workspace: '/u', mtimeMs: 1, pid: process.pid }
    assert.deepEqual(await withSelf(async () => [], self)(), [self])
    assert.deepEqual(await withSelf(async () => [{ ...ed, pid: 2 ** 22 + 7 }], self)(), [{ ...ed, pid: 2 ** 22 + 7 }, self])
    assert.deepEqual(await withSelf(async () => [ed], self)(), [ed])
  })
})

describe('chatSpawn', { skip: process.platform === 'win32' && 'Windows starts chats in PowerShell' }, () => {
  it('starts a detached tmux session in the folder when tmux is there', () => {
    const s = chatSpawn('/u/my proj', 'claude --name x', '/opt/homebrew/bin/tmux', 'sb-my-proj')
    assert.equal(s.cmd, '/opt/homebrew/bin/tmux')
    assert.deepEqual(s.args.slice(0, 6), ['new-session', '-d', '-s', 'sb-my-proj', '-c', '/u/my proj'])
    assert.equal(s.args.at(-1), 'claude --name x')
  })
  it('else opens a Terminal window through do script, with no activate', () => {
    const s = chatSpawn('/u/a"b', `claude 'hi "there"'`, undefined, 'x')
    assert.equal(s.cmd, 'osascript')
    const script = s.args[1]
    assert.match(script, /^tell application "Terminal" to do script "/)
    assert.ok(!/activate/.test(script))
    assert.ok(script.includes(`'/u/a\\"b'`))
    assert.ok(script.includes(`\\"there\\"`))
  })
})

describe('newChatHeadless', () => {
  it('refuses a folder outside the project list and starts claude or codex in one inside it', () => {
    hub.set({ projects: [{ path: '/u/p', name: 'p', kind: 'repo' }] as never })
    const runs: { cmd: string; args: string[] }[] = []
    const run = (cmd: string, args: string[]) => { runs.push({ cmd, args }) }
    assert.match(String(newChatHeadless({ path: '/etc' }, run, undefined)), /not in the project list/)
    assert.equal(newChatHeadless({ path: '/u/p', text: 'fix it' }, run, '/t/tmux'), true)
    assert.equal(newChatHeadless({ path: '/u/p', ai: 'codex' }, run, '/t/tmux'), true)
    assert.match(runs[0].args.at(-1)!, /(^CLAUDE_CODE_ENABLE_TODO_TOOLS=1 |; \$env:CLAUDE_CODE_ENABLE_TODO_TOOLS='1'; )claude .*'fix it'$/)
    assert.match(runs[1].args.at(-1)!, /(^|; )codex -c check_for_update_on_startup=false$/)
    for (const ai of ['nemotron', 'codex']) assert.match(String(newChatHeadless({ path: '/u/p', ai, model: 'local:nemotron-test' }, run, '/t/tmux')), /editor window.*Nemotron/)
    assert.equal(runs.length, 2)
    const top = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-headless-')), tree = path.join(top, '.claude', 'worktrees', 'fix')
    try {
      hub.set({ projects: [{ path: top, name: 'p', kind: 'repo' }] as never })
      const at = () => { assert.equal(newChatHeadless({ path: tree }, run, '/t/tmux'), true); const a = runs.pop()!.args; return a[a.indexOf('-c') + 1] }
      assert.equal(at(), top)
      fs.mkdirSync(tree, { recursive: true })
      fs.writeFileSync(path.join(tree, '.git'), 'gitdir: x')
      assert.equal(at(), tree)
    } finally { fs.rmSync(top, { recursive: true, force: true }); hub.set({ projects: [{ path: '/u/p', name: 'p', kind: 'repo' }] as never }) }
    assert.match(String(newChatHeadless({ path: '/u/p', ai: 'hermes' }, run, '/t/tmux')), /editor/)
  })
})

it('keeps plain starts and their CLI picks without an editor', async () => {
  hub.set({ projects: [{ path: '/u/p', name: 'p', kind: 'repo', isOpen: false }] })
  let command = ''
  const run = (_: string, args: string[]) => { command = args.at(-1)! }
  const plain = { path: '/u/p', text: 'explain it', auto: true, remote: false, smartLoop: { task: 'read', pick: 'turn' as const, why: 'short' } }
  assert.equal(await newChatHeadless(plain, run, '/t/tmux'), true)
  assert.equal(await newChatHeadless({ ...plain, auto: false, model: 'sonnet', effort: 'high' }, run, '/t/tmux'), true)
  assert.match(command, /--model 'sonnet'.*--effort 'high'/)
  assert.equal(await newChatHeadless({ ...plain, ai: 'codex', model: 'gpt-6', effort: 'high' }, run, '/t/tmux'), true)
  assert.match(command, /-m 'gpt-6'.*model_reasoning_effort=high/)
  assert.match(String(await newChatHeadless(plain, async () => { throw Error('tmux failed') })), /tmux failed/)
})

it('refuses editor-only picks before starting anything', async () => {
  hub.set({ projects: [{ path: '/u/p', name: 'p', kind: 'repo', isOpen: false }] })
  const cases: [object, RegExp][] = [
    [{ path: '' }, /repo/], [{ loop: { mode: 'autopilot', hours: 3 }, worktree: true }, /loop/i],
    [{ smartLoop: { pick: 'goal' } }, /loop/i], [{ worktree: true }, /worktree/], [{ container: true }, /container/],
    [{ waitOn: ['a'] }, /wait/], [{ group: 'abc' }, /group/], [{ research: true }, /research/i],
    [{ workbench: true, research: true }, /workbench/i], [{ tools: {} }, /tools/],
  ]
  let starts = 0
  for (const [pick, why] of cases) {
    const result = String(await newChatHeadless({ path: '/u/p', ...pick }, () => { starts++ }))
    assert.match(result, /editor window/)
    assert.match(result, why)
  }
  assert.equal(starts, 0)
})
