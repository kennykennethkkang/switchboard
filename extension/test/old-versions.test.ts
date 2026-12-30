import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as http from 'http'
import * as os from 'os'
import * as path from 'path'
import { askVersion, oldVersions, removable } from '../src/hub/old-versions'
import { HubService } from '../src/hub/hub-service'
import { commandProblem, handleHub } from '../src/hub/routes'

const ID = 'kennykennethkkang.switchboard'
const ours = (v: string) => `${ID}-${v}`

function extensions(versions: string[], current: string, obsolete: unknown = Object.fromEntries(versions.filter(v => v !== current).map(v => [ours(v), true]))): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-old-'))
  for (const v of versions) {
    fs.mkdirSync(path.join(dir, ours(v), 'dist'), { recursive: true })
    fs.writeFileSync(path.join(dir, ours(v), 'dist', 'a.js'), 'x'.repeat(5000))
  }
  fs.writeFileSync(path.join(dir, 'extensions.json'), JSON.stringify([{ identifier: { id: ID }, version: current }]))
  if (obsolete !== undefined) fs.writeFileSync(path.join(dir, '.obsolete'), typeof obsolete === 'string' ? obsolete : JSON.stringify(obsolete))
  return dir
}
const names = async (dir: string, running: string[]) => (await removable(dir, running))?.map(d => path.basename(d)).sort()

test('lists only our own old folders that VS Code marked', async () => {
  const dir = extensions(['0.9.0', '0.10.0', '0.11.0', '0.12.0', '0.13.0'], '0.12.0', {
    [ours('0.9.0')]: true, [ours('0.10.0')]: false, [ours('0.12.0')]: true, [ours('0.13.0')]: true,
    'other.ext-0.1.0': true, [ours('0.1.0-beta')]: true, [ours('0.2.0')]: true, [ours('0.3.0')]: true, '../x': true,
  })
  for (const n of ['other.ext-0.1.0', ours('0.1.0-beta')]) fs.mkdirSync(path.join(dir, n))
  fs.symlinkSync(path.join(dir, ours('0.9.0')), path.join(dir, ours('0.2.0')), 'junction')
  fs.writeFileSync(path.join(dir, ours('0.3.0')), 'a file')
  assert.deepEqual(await names(dir, ['0.12.0']), [ours('0.9.0')])
})

test('keeps what an open window runs, and removes nothing while one does not say', async () => {
  const dir = extensions(['0.8.0', '0.9.0', '0.10.0', '0.11.0', '0.12.0'], '0.12.0')
  assert.deepEqual(await names(dir, ['0.12.0', '0.9.0']), [ours('0.8.0'), ours('0.10.0'), ours('0.11.0')].sort())
  const got = await oldVersions(dir, true, async () => ['0.12.0', undefined])
  assert.equal(got.count, 0)
  assert.match(got.note ?? '', /did not say/)
  assert.ok(fs.existsSync(path.join(dir, ours('0.8.0'))))
})

test('nothing is removable when the lists cannot be read', async () => {
  for (const bad of ['{broken', 'null', '[]', '']) {
    const dir = extensions(['0.1.0', '0.2.0'], '0.2.0', bad)
    const got = await oldVersions(dir, true, async () => ['0.2.0'])
    assert.equal(got.count, 0)
    assert.match(got.note ?? '', /could not read/i)
    assert.ok(fs.existsSync(path.join(dir, ours('0.1.0'))))
  }
  const gone = extensions(['0.1.0', '0.2.0'], '0.2.0')
  fs.rmSync(path.join(gone, '.obsolete'))
  assert.equal(await removable(gone, []), undefined)
  const unlisted = extensions(['0.1.0', '0.2.0'], '0.2.0')
  fs.writeFileSync(path.join(unlisted, 'extensions.json'), '[]')
  assert.equal(await removable(unlisted, []), undefined)
  // One version and no .obsolete is a fresh install, not a problem.
  const fresh = extensions(['0.2.0'], '0.2.0')
  fs.rmSync(path.join(fresh, '.obsolete'))
  assert.deepEqual(await oldVersions(fresh, false, async () => []), { count: 0, bytes: 0 })
})

test('counts without deleting, then removes only on remove', async () => {
  const dir = extensions(['0.1.0', '0.2.0', '0.3.0', '0.4.0'], '0.4.0')
  const windows = async () => ['0.4.0', '0.2.0']
  const seen = await oldVersions(dir, false, windows)
  assert.equal(seen.count, 2)
  if (process.platform !== 'win32') assert.ok(seen.bytes >= 10_000)
  assert.equal(fs.readdirSync(dir).length, 6)
  assert.deepEqual(await oldVersions(dir, true, windows), { count: 0, bytes: 0, note: 'Removed 2 old versions.' })
  assert.deepEqual(fs.readdirSync(dir).sort(), ['.obsolete', 'extensions.json', ours('0.2.0'), ours('0.4.0')])
})

test('asks a window which version it runs', async () => {
  const answers = ['{"update":{"current":"0.3.0"}}', '{}', 'nope']
  const server = http.createServer((q, r) => r.end(q.headers['x-switchboard-token'] === 't' && q.url === '/hub/state?fields=update' ? answers.shift() : ''))
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  const win = { pid: 1, port: (server.address() as { port: number }).port, hubToken: 't', workspace: '/p' }
  assert.equal(await askVersion(win), '0.3.0')
  assert.equal(await askVersion(win), undefined)
  assert.equal(await askVersion(win), undefined)
  await new Promise(ok => server.close(ok))
  assert.equal(await askVersion(win), undefined)
})

test('hub-old-versions takes no payload and only the panel sends it', () => {
  const c = { type: 'hub-old-versions' }
  assert.equal(commandProblem(c), undefined)
  const h = new HubService()
  h.runner = () => true
  h.panelSecret = () => 'p'.repeat(64)
  const post = (token: string) => (handleHub(h, 'POST', `/hub/command?token=${token}`, JSON.stringify(c)) as { status: number }).status
  assert.equal(post(h.token), 403)
  assert.equal(post('p'.repeat(64)), 204)
})
