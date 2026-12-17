import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import * as fs from 'node:fs'
import * as net from 'node:net'
import * as os from 'node:os'
import * as path from 'node:path'

const SCRIPT = path.join(__dirname, '..', 'codex', 'codex-screen.py')
const FAKE = path.join(__dirname, 'fixtures', 'fake-codex.py')
const frame = (kind: string, body: Buffer) => Buffer.concat([Buffer.from(kind), Buffer.from([0, 0, 0, 0].map((_, i) => (body.length >>> (24 - 8 * i)) & 255)), body])

function bridge(dir: string, args: string[], prompt: string, env: Record<string, string> = {}, cwd?: string) {
  const child = spawn('python3', [SCRIPT, FAKE, ...args], { cwd, env: { ...process.env, FAKE_SESSIONS: dir, TMPDIR: dir, ...env } })
  let out = ''
  child.stdout.on('data', b => { out += b })
  child.stdin.end(prompt)
  const exit = new Promise<number>(done => child.on('exit', code => done(code ?? -1)))
  return { exit, out: () => out }
}

async function socketIn(dir: string): Promise<string> {
  for (let i = 0; i < 100; i++) {
    const found = fs.readdirSync(dir).find(f => f.startsWith('codex-screen-'))
    if (found && fs.existsSync(path.join(dir, found, 's'))) return path.join(dir, found, 's')
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error('no screen socket')
}

describe('codex-screen', { skip: process.platform === 'win32' }, () => {
  it('runs exec as the screen, forwards keys, writes the last message', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-'))
    const last = path.join(dir, 'last')
    const run = bridge(dir, ['exec', '-m', 'm1', '--skip-git-repo-check', '--color', 'never', '-o', last, '-'], 'hello brief')
    const sock = net.createConnection(await socketIn(dir))
    let seen = ''
    sock.on('data', b => { seen += b })
    while (!seen.includes('SCREEN ')) await new Promise(r => setTimeout(r, 50))
    assert.match(seen, /SCREEN \/.*codex-screen-[^/]+\/s/)
    sock.write(frame('r', Buffer.from([0, 100, 0, 30])))
    // A terminal's cursor report from a replay is dropped; typed keys get through.
    sock.write(frame('i', Buffer.from('\u001b[12;1Rabc')))
    assert.equal(await run.exit, 0)
    assert.equal(fs.readFileSync(last, 'utf8'), 'prompt=hello brief got=abc')
    sock.destroy()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('skips another job\'s finished rollout that Codex holds open', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-'))
    const last = path.join(dir, 'last')
    const run = bridge(dir, ['exec', '--stale', '-o', last, '-'], 'brief stale')
    const sock = net.createConnection(await socketIn(dir))
    sock.on('error', () => {})
    await new Promise(r => setTimeout(r, 4500))
    sock.write(frame('i', Buffer.from('xyz')))
    assert.equal(await run.exit, 0)
    assert.equal(fs.readFileSync(last, 'utf8'), 'prompt=brief stale got=xyz')
    sock.destroy()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('runs plain codex exec when the screen never takes the prompt', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-'))
    const run = bridge(dir, ['exec', '--stuck', '-o', path.join(dir, 'last'), '-'], 'brief two', { CODEX_SCREEN_START_S: '3' })
    assert.equal(await run.exit, 0)
    assert.match(run.out(), /did not start, running codex exec\nplain run: brief two/)
    assert.deepEqual(fs.readdirSync(dir).filter(f => f.startsWith('codex-screen-')), [])
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('ends the job, with no Report, when Esc stops the turn in the screen', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-'))
    const run = bridge(dir, ['exec', '--abort', '-o', path.join(dir, 'last'), '-'], 'brief three')
    assert.equal(await run.exit, 1)
    assert.match(run.out(), /Codex job stopped in its screen \(interrupted\)/)
    assert.equal(fs.existsSync(path.join(dir, 'last')), false)
    assert.deepEqual(fs.readdirSync(dir).filter(f => f.startsWith('codex-screen-')), [])
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('fails a turn that ended on the usage limit, even with a message from before it', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-'))
    const run = bridge(dir, ['exec', '--limit', '-o', path.join(dir, 'last'), '-'], 'brief limit')
    assert.equal(await run.exit, 1)
    assert.match(run.out(), /Its last message:\nhalf done\nYou've hit your usage limit[^\n]*\n$/)
    assert.equal(fs.existsSync(path.join(dir, 'last')), false)
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('runs plain from the home folder, which it never trusts', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-'))
    const run = bridge(dir, ['exec', '-o', path.join(dir, 'last'), '-'], 'brief home', {}, os.homedir())
    assert.equal(await run.exit, 0)
    assert.match(run.out(), /^plain run: brief home/)
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('passes other command lines through unchanged', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-'))
    const run = bridge(dir, ['exec', '--plain', 'inline prompt'], 'stdin text')
    assert.equal(await run.exit, 0)
    assert.match(run.out(), /plain run: stdin text/)
    fs.rmSync(dir, { recursive: true, force: true })
  })
})
