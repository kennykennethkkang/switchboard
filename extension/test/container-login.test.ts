import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'events'
import { PassThrough } from 'stream'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { containerAccount, loginArgs, loginUrl, okCode, sendContainerCode, startContainerLogin } from '../src/hub/container-login'
import type { ContainerLogin } from '../src/hub/types'

const URL = 'https://claude.ai/oauth/authorize?code=true&client_id=x&state=abc'

/** A docker child: stdin collects what was written, the test drives stdout and close. */
function fakeRun() {
  const calls: { bin: string; args: string[] }[] = []
  const kids: Array<EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; kill: () => boolean; written: string }> = []
  const run = ((bin: string, args: string[]) => {
    calls.push({ bin, args })
    const k = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), written: '', kill: () => { k.emit('close', null); return true } })
    k.stdin.on('data', b => { k.written += String(b) })
    kids.push(k)
    return k
  }) as unknown as typeof import('child_process').spawn
  return { run, calls, kids }
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sb-login-'))
const tick = () => new Promise(r => setImmediate(r))

describe('container sign-in', () => {
  it('runs claude auth login in a throwaway container bound to the login folder', () => {
    const a = loginArgs('/h/box')
    assert.deepEqual(a.slice(0, 3), ['run', '--rm', '-i'])
    assert.equal(loginArgs('/h/box', '501:20')[loginArgs('/h/box', '501:20').indexOf('-u') + 1], '501:20')
    assert.ok(a.includes('HOME=/tmp'))
    assert.ok(a.includes('type=bind,source=/h/box,target=/sb-claude'))
    assert.ok(a.includes('CLAUDE_CONFIG_DIR=/sb-claude'))
    assert.deepEqual(a.slice(-3), ['@anthropic-ai/claude-code', 'auth', 'login'])
  })

  it('finds the authorize URL in what claude printed', () => {
    assert.equal(loginUrl(`Opening browser to sign in…\nIf the browser didn't open, visit:\n${URL}\nPaste code here if prompted > `), URL)
    assert.equal(loginUrl('https://example.com/oauth/authorize?x=1 '), undefined)
    // A chunk that ends inside the URL waits for the rest.
    assert.equal(loginUrl('visit:\nhttps://claude.ai/oauth/authorize?code=tr'), undefined)
    assert.equal(loginUrl(`\x1b[2m${URL}\x1b[0m\n`), URL)
  })

  it('takes only a one-line code', () => {
    assert.ok(okCode('Ab12_cd-34#ef.gh~ij'))
    assert.ok(!okCode('short'))
    assert.ok(!okCode('has space in it here'))
    assert.ok(!okCode('line\nbreak-0123456'))
  })

  it('reads signed in and the email from the login folder', () => {
    const d = tmp()
    assert.deepEqual(containerAccount(d), { signedIn: false })
    fs.writeFileSync(path.join(d, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'k@example.com' } }))
    assert.deepEqual(containerAccount(d), { signedIn: true, email: 'k@example.com' })
  })

  it('never reads or writes through a symlinked login file', () => {
    const d = tmp(), other = path.join(tmp(), 'settings.json')
    fs.writeFileSync(other, JSON.stringify({ oauthAccount: { emailAddress: 'x@example.com' } }))
    fs.symlinkSync(other, path.join(d, '.claude.json'))
    assert.deepEqual(containerAccount(d), { signedIn: false })
  })

  it('never writes through a link planted at the temporary login file', () => {
    const d = tmp(), f = fakeRun(), other = path.join(d, 'other')
    fs.writeFileSync(other, 'keep')
    fs.symlinkSync(other, path.join(d, '.claude.json.' + process.pid + '.tmp'))
    startContainerLogin(() => {}, () => {}, { run: f.run, data: d })
    fs.writeFileSync(path.join(d, '.claude.json'), '{"oauthAccount":{}}')
    f.kids[0].emit('close', 0)
    assert.equal(fs.readFileSync(other, 'utf8'), 'keep')
  })

  it('opens the URL, passes the code to claude and ends signed in', async () => {
    const d = tmp(), f = fakeRun(), states: ContainerLogin[] = [], opened: string[] = []
    startContainerLogin(s => states.push(s), u => opened.push(u), { run: f.run, data: d, bin: 'docker' })
    assert.deepEqual(states.at(-1), { signedIn: false, waiting: true })
    assert.equal(sendContainerCode('bad code'), 'That does not look like the code from the claude.ai page.')
    f.kids[0].stdout.write('visit:\nhttps://claude.ai/oauth/auth')
    await tick()
    assert.deepEqual(opened, [])
    f.kids[0].stdout.write(`orize?code=true&client_id=x&state=abc\nPaste code here if prompted > `)
    await tick()
    assert.deepEqual(opened, [URL])
    assert.deepEqual(states.at(-1), { signedIn: false, waiting: true, url: URL })
    assert.equal(sendContainerCode('Ab12_cd-34#ef'), undefined)
    await tick()
    assert.equal(f.kids[0].written, 'Ab12_cd-34#ef\n')
    fs.writeFileSync(path.join(d, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'k@example.com' } }))
    f.kids[0].emit('close', 0)
    assert.deepEqual(states.at(-1), { signedIn: true, email: 'k@example.com' })
    const cfg = JSON.parse(fs.readFileSync(path.join(d, '.claude.json'), 'utf8'))
    assert.equal(cfg.hasCompletedOnboarding, true)
    assert.equal(sendContainerCode('Ab12_cd-34#ef'), 'No container sign-in is waiting for a code. Press Sign in first.')
  })

  it('waits on the config lock a chat start holds, and leaves the file alone when it stays held', async () => {
    const d = tmp(), f = fakeRun(), states: ContainerLogin[] = []
    fs.writeFileSync(path.join(d, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'k@example.com' }, projects: { '/r': { hasTrustDialogAccepted: true } } }))
    fs.mkdirSync(path.join(d, '.claude.json.lock'))
    startContainerLogin(s => states.push(s), () => {}, { run: f.run, data: d, bin: 'docker' })
    f.kids[0].emit('close', 0)
    assert.deepEqual(states.at(-1), { signedIn: true, email: 'k@example.com' })
    const cfg = JSON.parse(fs.readFileSync(path.join(d, '.claude.json'), 'utf8'))
    assert.equal(cfg.hasCompletedOnboarding, undefined)
    assert.equal(cfg.projects['/r'].hasTrustDialogAccepted, true)
  })

  it('says why when the login fails, and a second Sign in replaces the first', async () => {
    const d = tmp(), f = fakeRun(), states: ContainerLogin[] = []
    fs.writeFileSync(path.join(d, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'old@example.com' } }))
    startContainerLogin(s => states.push(s), () => {}, { run: f.run, data: d, bin: 'docker' })
    startContainerLogin(s => states.push(s), () => {}, { run: f.run, data: d, bin: 'docker' })
    assert.equal(f.kids.length, 2)
    // The first one's close (from the kill) must not touch the state.
    assert.deepEqual(states.at(-1), { signedIn: true, email: 'old@example.com', waiting: true })
    f.kids[1].stderr.write('failed to connect to the docker API at unix:///var/run/docker.sock\n')
    await tick()
    f.kids[1].emit('close', 1)
    // A failed Sign in again keeps the old login and still says why.
    assert.match(states.at(-1)!.error ?? '', /Docker is not running/)
    assert.equal(states.at(-1)!.email, 'old@example.com')
    assert.equal(states.at(-1)!.waiting, undefined)
  })
})
