import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as crypto from 'node:crypto'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { clickedChat, editorApp, installNotifier, sendNotice } from '../src/hub/notifier'
import { HubService } from '../src/hub/hub-service'

const APP = path.join(__dirname, '..', 'notifier', 'app')
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'notifier-'))
const fakeApp = (root: string, version: string) => {
  const app = path.join(root, 'Switchboard.app')
  fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true })
  fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), version)
  fs.writeFileSync(path.join(app, 'Contents', 'MacOS', 'Switchboard'), version, { mode: 0o755 })
  return app
}

test('the built helper is the one main.swift describes', () => {
  const sha = crypto.createHash('sha256').update(fs.readFileSync(path.join(APP, '..', 'main.swift'), 'utf8').replace(/\r\n/g, '\n')).digest('hex')
  assert.ok(fs.readFileSync(path.join(APP, 'Contents', 'Info.plist'), 'utf8').includes(sha), 'run extension/notifier/build.sh')
})

test('the helper is copied once, and again when it changed', () => {
  const src = fakeApp(tmp(), 'one'), dir = path.join(tmp(), 'notifier')
  const bin = installNotifier(src, dir)!
  assert.equal(fs.readFileSync(bin, 'utf8'), 'one')
  const at = fs.statSync(bin).ino
  assert.equal(installNotifier(src, dir), bin)
  assert.equal(fs.statSync(bin).ino, at)
  assert.equal(fs.readFileSync(installNotifier(fakeApp(tmp(), 'two'), dir)!, 'utf8'), 'two')
  assert.deepEqual(fs.readdirSync(dir), ['Switchboard.app'])
  assert.equal(installNotifier(path.join(tmp(), 'none.app'), dir), undefined)
})

test('the old notice is sent when the helper breaks, not when notices are refused', async () => {
  const dir = tmp(), say = (code: number) => { const f = path.join(dir, 'h' + code); fs.writeFileSync(f, `#!/bin/sh\nprintf %s "$SWITCHBOARD_NOTICE" > "$0.out"\nexit ${code}\n`, { mode: 0o755 }); return f }
  const old = async (bin: string) => { let n = 0; await sendNotice(bin, { id: 'chat:a', title: 'A "b"', what: 'asks you', text: 'Which?', sound: 'Ping' }, () => { n++ }); return n }
  if (process.platform === 'win32') return
  assert.equal(await old(say(0)), 0)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'h0.out'), 'utf8')), { id: 'chat:a', title: 'A "b"', what: 'asks you', text: 'Which?', sound: 'Ping' })
  assert.equal(await old(say(3)), 0)
  assert.equal(await old(say(1)), 1)
  assert.equal(await old(path.join(dir, 'gone')), 1)
})

test('a helper still waiting for Allow is left running, and the old notice goes out once', async () => {
  if (process.platform === 'win32') return
  const f = path.join(tmp(), 'slow')
  fs.writeFileSync(f, '#!/bin/sh\nsleep 0.5\necho ran > "$0.out"\nexit 1\n', { mode: 0o755 })
  let n = 0
  await sendNotice(f, { id: 'a', title: 'a', what: 'a', text: 'a', sound: '' }, () => { n++ }, 100)
  assert.equal(n, 1)
  assert.ok(fs.existsSync(f + '.out'))
})

test('the editor to bring up is the one this runs in', () => {
  assert.equal(editorApp('/Applications/Visual Studio Code.app/Contents/Resources/app'), '/Applications/Visual Studio Code.app')
  assert.equal(editorApp('/usr/share/code/resources/app'), undefined)
})

test('a click goes to the chat while it runs, else to its row in the list', () => {
  const chats = [{ sessionId: 'a', live: true, ai: 'claude' }, { sessionId: 'b', live: false, ai: 'claude' }, { sessionId: 'c', live: false, ai: 'codex' }]
  assert.equal(clickedChat({ kind: 'ask', chat: 'a' }, chats), 'a')
  assert.equal(clickedChat({ kind: 'done', chat: 'b' }, chats), undefined)
  assert.equal(clickedChat({ kind: 'done', chat: 'c' }, chats), 'c')
  assert.equal(clickedChat({ kind: 'research', chat: 'a' }, chats), undefined)
  assert.equal(clickedChat({ kind: 'signin' }, chats), undefined)
  assert.equal(clickedChat(undefined, chats), undefined)
})

test('a posted click reaches the window with its token only', () => {
  const hub = new HubService(), seen: string[] = []
  hub.onNoticeClick(id => seen.push(id))
  assert.equal(hub.ingest({ token: hub.token, kind: 'notice-click', id: 'chat:a' }), true)
  assert.equal(hub.ingest({ token: 'x', kind: 'notice-click', id: 'chat:b' }), false)
  assert.equal(hub.ingest({ token: hub.token, kind: 'notice-click', id: 'x'.repeat(201) }), false)
  assert.deepEqual(seen, ['chat:a'])
})
