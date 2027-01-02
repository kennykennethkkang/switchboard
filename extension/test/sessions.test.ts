/**
 * The session registry as chat rows: connected or not, the link into the
 * Claude app, and each reason a chat may be missing there.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { ask, askMode } from '../src/hub/projects'
import { readSessionFiles, chatRows, newer, RC_NAME, rcInList, rcName, rcPattern, rcRunning, rcRunningNow, rcServerCommand, rcTargets } from '../src/hub/sessions'

askMode.file = path.join(os.tmpdir(), `ask-mode-${process.pid}.json`)
const NOW = 1_800_000_000_000
const base = { pid: 1, sessionId: 's1', cwd: '/u/Armasu', status: 'idle', version: '2.1.310', kind: 'interactive', updatedAt: NOW - 60_000 }

it('ignores links to session files and session folders', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-sessions-'))
  try {
    const folder = path.join(dir, 'sessions')
    fs.mkdirSync(folder)
    fs.writeFileSync(path.join(folder, '1.json'), JSON.stringify(base))
    fs.symlinkSync(path.join(folder, '1.json'), path.join(folder, '2.json'))
    fs.symlinkSync(folder, path.join(dir, 'linked'), 'dir')
    assert.deepEqual(await readSessionFiles(folder), [base])
    assert.deepEqual(await readSessionFiles(path.join(dir, 'linked')), [])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

describe('chatRows', () => {
  it('keeps one row per session, the running one, when a killed chat left its file behind', () => {
    const rows = chatRows([{ ...base, pid: 7, updatedAt: NOW - 1000 }, { ...base, pid: 8, updatedAt: NOW - 5000 }], pid => pid === 8, NOW)
    assert.deepEqual(rows.map(r => [r.pid, r.live]), [[8, true]])
    const both = chatRows([{ ...base, pid: 7 }, { ...base, pid: 8 }], () => true, NOW)
    assert.deepEqual(both.map(r => r.pid), [7, 8])
    const gone = chatRows([{ ...base, pid: 7, updatedAt: NOW - 9000 }, { ...base, pid: 8, updatedAt: NOW - 1000 }], () => false, NOW)
    assert.deepEqual(gone.map(r => r.pid), [8])
  })
  it('links a connected chat and gives no reason', () => {
    const [row] = chatRows([{ ...base, bridgeSessionId: 'br_1' }], () => true, NOW)
    assert.equal(row.link, 'https://claude.ai/code/br_1')
    assert.deepEqual(row.why, [])
    assert.equal(row.live, true)
  })

  it('names every reason a chat is missing', () => {
    const rows = chatRows([
      { ...base, sessionId: 'a', pid: 2, version: '2.1.300', kind: 'print', updatedAt: NOW - 31 * 60_000 },
      { ...base, sessionId: 'b', pid: 3 },
    ], pid => pid !== 2, NOW)
    const a = rows.find(r => r.sessionId === 'a')!
    assert.deepEqual(a.why, ['not connected', 'process gone', 'quiet for 31 min', 'older Claude Code (2.1.300)', 'not an interactive chat'])
    assert.equal(a.link, 'https://claude.ai/code')
  })

  it('gives a container chat pid 0 and asks alive with its file', () => {
    const seen: unknown[] = []
    const [box, mac] = chatRows([{ ...base, pid: 119, sessionId: 'c1', container: true }, { ...base, pid: 119 }], (pid, f) => { seen.push([pid, f.container ?? false]); return f.container === true }, NOW)
    assert.deepEqual([box.pid, box.container, box.live], [0, true, true])
    assert.deepEqual([mac.pid, mac.container, mac.live], [119, undefined, false])
    assert.deepEqual(seen, [[119, true], [119, false]])
  })
  it('drops a container chat whose claude is gone, since its stopped container never removes the file', () => {
    assert.deepEqual(chatRows([{ ...base, pid: 119, sessionId: 'c1', container: true }], () => false, NOW), [])
  })

  it('drops rows without a pid or session id', () => {
    assert.equal(chatRows([{ cwd: '/x' }, { pid: 'x', sessionId: 's' }], () => true, NOW).length, 0)
  })
  it('drops headless claude -p runs and an untouched Remote Control standby', () => {
    const sdk = { ...base, entrypoint: 'sdk-cli' }
    const files = [{ ...sdk, sessionId: 'bench' }, { ...sdk, sessionId: 'standby', bridgeSessionId: 'br_s' }, { ...sdk, sessionId: 'phone', bridgeSessionId: 'br_p' }, { ...base, sessionId: 'term' }]
    const rows = chatRows(files, () => true, NOW, r => r.sessionId !== 'standby')
    assert.deepEqual(rows.map(r => r.sessionId), ['phone', 'term'])
  })
})

describe('newer', () => {
  it('compares versions by number', () => {
    assert.equal(newer('2.1.310', '2.1.99'), true)
    assert.equal(newer('2.1.99', '2.1.310'), false)
    assert.equal(newer('2.1.310', '2.1.310'), false)
  })
})

describe('rcTargets', () => {
  it('asks only live chats that are not connected', () => {
    const rows = chatRows([
      { ...base, sessionId: 'on', bridgeSessionId: 'br' },
      { ...base, sessionId: 'off', pid: 5 },
      { ...base, sessionId: 'dead', pid: 6 },
    ], pid => pid !== 6, NOW)
    assert.deepEqual(rcTargets(rows), ['off'])
  })
})

describe('rcServerCommand', () => {
  it('starts the one machine-wide server, sharing its folder, that never prompts', () => {
    // Each computer shows on the phone under its own name; the kit's rcName says the same.
    assert.deepEqual([rcName('darwin'), rcName('win32')], ['Mac', 'Windows'])
    assert.equal(rcServerCommand(), `claude remote-control --name '${RC_NAME}' --spawn same-dir --permission-mode bypassPermissions`)
    ask.claude = true
    try { assert.equal(rcServerCommand(), `claude remote-control --name '${RC_NAME}' --spawn same-dir --permission-mode default`) } finally { ask.claude = false }
    ask.auto = true
    try { assert.ok(rcServerCommand().endsWith('--permission-mode auto')) } finally { ask.auto = false }
    assert.ok(new RegExp(rcPattern(RC_NAME)).test(rcServerCommand().replace(/'/g, '')))
  })
})

describe('rcPattern', () => {
  it('matches the LaunchAgent command for that repo only', () => {
    const re = new RegExp(rcPattern('agent.flow'))
    assert.equal(rcPattern('agent.flow'), 'remote-control --name agent\\.flow( |$)')
    assert.ok(re.test('claude remote-control --name agent.flow --spawn worktree'))
    assert.ok(re.test('claude remote-control --name agent.flow'))
    assert.ok(!re.test('claude remote-control --name agentXflow --spawn worktree'))
    assert.ok(!re.test('claude remote-control --name agent.flow2 --spawn worktree'))
  })
})

describe('rcRunning on Windows', () => {
  it('matches the server by command line, so a reused pid never counts', () => {
    const cmd = '12 C:\\Windows\\system32\\cmd.exe /d /s /c "claude remote-control --name ' + RC_NAME + ' --spawn same-dir"\r\n'
    assert.equal(rcInList(`4 \r\n${cmd}`), true)
    assert.equal(rcInList(`13 "node.exe" "cli.js" remote-control --name ${RC_NAME}\r\n`), true)
    assert.equal(rcInList(`4 \r\n14 claude remote-control --name ${RC_NAME}Book\r\n99 node.exe\r\n`), false)
    assert.equal(rcInList(''), false)
  })
  it('answers the last listing without blocking or throwing when powershell is missing', () => {
    assert.equal(rcRunning('win32'), false)
  })
  it('waits for a fresh listing when asked now, and the cached answer follows it', async () => {
    assert.equal(await rcRunningNow('win32', async () => `7 claude remote-control --name ${RC_NAME}\r\n`), true)
    assert.equal(rcRunning('win32'), true)
    assert.equal(await rcRunningNow('win32', async () => '8 node.exe\r\n'), false)
    // Started before an update gave Windows its own name.
    assert.equal(await rcRunningNow('win32', async () => '9 claude remote-control --name Mac --spawn same-dir\r\n'), true)
    assert.equal(await rcRunningNow('win32', async () => '8 node.exe\r\n'), false)
    assert.equal(await rcRunningNow('win32', async () => { throw new Error('no powershell') }), false)
  })
})
