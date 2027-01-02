import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { allowed, answerSent, bindSent, clearSent, DAY_MAX, listSent, noteSent, PAGE, sendOut, sentText, TEXT_MAX, TEXT_STOP } from '../src/hub/sent'
import { ALL_SENT, OWN_SENT, SENT_KINDS, SENT_OFF, SentOff, withSwitch } from '../src/hub/sent-kinds'
import { handleHub, PANEL_ONLY, commandProblem } from '../src/hub/routes'
import type { HubService } from '../src/hub/hub-service'

const DAY = 86_400_000, NOW = new Date(2026, 11, 31, 12).getTime()
const posix = { skip: process.platform === 'win32' }
let dir = ''
beforeEach(() => { dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-sent-')), 'sent') })
afterEach(() => { bindSent(() => ({})); fs.rmSync(path.dirname(dir), { recursive: true, force: true }) })
const note = (text: string, now = NOW, kind: 'tidy' | 'title' = 'tidy') => noteSent({ kind, to: 'claude', text }, dir, now)

describe('the list of sent texts', () => {
  it('keeps when, to whom, what for and which chat, newest first, and the text only on request', async () => {
    noteSent({ kind: 'title', to: 'claude', project: 'Shop', text: 'name this' }, dir, NOW - 1000)
    noteSent({ kind: 'push', to: 'phone', chat: 'c1', text: 'Shop is done' }, dir, NOW)
    const p = await listSent({}, dir, NOW), [id] = p.rows.map(r => r.id)
    assert.deepEqual(p.rows.map(({ id: _, ...r }) => r), [{ at: NOW, kind: 'push', to: 'phone', chat: 'c1', length: 12 }, { at: NOW - 1000, kind: 'title', to: 'claude', project: 'Shop', length: 9 }])
    assert.deepEqual(p.today, { phone: 1, claude: 1 })
    assert.equal((await sentText(id, dir))!.text, 'Shop is done')
    assert.equal(await sentText('2026-12-31-000000000000', dir), undefined)
    assert.equal(await sentText('../../../etc/passwd', dir), undefined)
  })

  it('cuts keys out, also Google ones, and a long text with its real length kept', async () => {
    note(`use sk-ant-${'a'.repeat(30)} and AIza${'b'.repeat(35)} now`)
    note('x '.repeat(TEXT_MAX))
    const [long, keys] = (await listSent({}, dir, NOW)).rows
    assert.equal((await sentText(keys.id, dir))!.text, 'use [removed] and [removed] now')
    const t = (await sentText(long.id, dir))!
    assert.deepEqual([t.text!.length, t.length, t.cut], [TEXT_MAX, TEXT_MAX * 2, true])
    assert.ok(!fs.readdirSync(dir).some(f => fs.readFileSync(path.join(dir, f), 'utf8').includes('sk-ant')))
  })

  it('only this user can read it', posix, () => {
    note('a')
    assert.equal(fs.statSync(dir).mode & 0o777, 0o700)
    assert.equal(fs.statSync(path.join(dir, '2026-12-31.jsonl')).mode & 0o777, 0o600)
  })

  it('drops days older than 7, when a day starts and when the list is read', async () => {
    for (const back of [9, 8, 7, 1]) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${new Date(NOW - back * DAY).toLocaleDateString('sv-SE')}.jsonl`), '') }
    fs.writeFileSync(path.join(dir, 'mine.txt'), '')
    note('a')
    assert.deepEqual(fs.readdirSync(dir).sort(), ['2026-12-24.jsonl', '2026-12-30.jsonl', '2026-12-31.jsonl', 'mine.txt'])
    await listSent({}, dir, NOW + 7 * DAY)
    assert.deepEqual(fs.readdirSync(dir).sort(), ['2026-12-31.jsonl', 'mine.txt'])
  })

  it('a full day keeps the rows without their text, then nothing, and says so', async () => {
    note('first')
    const file = path.join(dir, '2026-12-31.jsonl')
    fs.truncateSync(file, TEXT_STOP)
    note('no room for this')
    const p = await listSent({}, dir, NOW), t = (await sentText(p.rows[0].id, dir))!
    assert.deepEqual([t.text, t.length, p.gaps], [undefined, 16, undefined])
    fs.truncateSync(file, DAY_MAX)
    for (let i = 0; i < 50; i++) note('loop')
    assert.equal(fs.statSync(file).size, DAY_MAX)
    assert.deepEqual((await listSent({}, dir, NOW)).gaps, ['2026-12-31'])
  })

  it('marks a send that failed also when the day is full', async () => {
    const failed = note('first'), file = path.join(dir, '2026-12-31.jsonl'), old = fs.readFileSync(file, 'utf8')
    fs.writeFileSync(file, '\n'.repeat(DAY_MAX) + old)
    failed()
    assert.equal((await listSent({}, dir, NOW)).rows[0].ok, false)
    const full = fs.statSync(file).size
    note('not listed')()
    assert.equal(fs.statSync(file).size, full)
  })

  it('says so when a text could not be put on the list', async () => {
    fs.writeFileSync(dir, 'a file where the folder should be')
    note('lost')
    fs.rmSync(dir)
    assert.deepEqual((await listSent({}, dir, NOW)).gaps, ['2026-12-31'])
    clearSent(dir, NOW)
    assert.equal((await listSent({}, dir, NOW)).gaps, undefined)
  })

  it('says when it was cleared, on the first page, also from another window or phone', async () => {
    for (let i = 0; i < PAGE + 1; i++) note(`t${i}`, NOW + i)
    assert.equal((await listSent({}, dir, NOW)).cleared, undefined)
    clearSent(dir, NOW + 5000)
    assert.deepEqual(await listSent({}, dir, NOW), { rows: [], today: {}, cleared: NOW + 5000 })
    for (let i = 0; i < PAGE + 1; i++) note(`u${i}`, NOW + 6000 + i)
    const one = await listSent({}, dir, NOW)
    assert.deepEqual([one.cleared, one.rows.length], [NOW + 5000, PAGE])
    assert.equal((await listSent({ before: one.rows[PAGE - 1].id }, dir, NOW)).cleared, undefined)
    fs.writeFileSync(path.join(dir, 'cleared'), 'x')
    assert.equal((await listSent({}, dir, NOW)).cleared, undefined)
  })

  it('never breaks the call: a folder that cannot be made, a broken line, an unreadable day', async () => {
    fs.writeFileSync(path.join(path.dirname(dir), 'file'), '')
    assert.doesNotThrow(() => noteSent({ kind: 'tidy', to: 'claude', text: 'a' }, path.join(path.dirname(dir), 'file', 'sent'), NOW)())
    note('a')
    // A write cut off by a full disk, then the next one.
    fs.appendFileSync(path.join(dir, '2026-12-31.jsonl'), '\n{"id":"2026-12-31-0000')
    note('b')
    fs.appendFileSync(path.join(dir, '2026-12-31.jsonl'), 'null\n3\n{}\n')
    fs.mkdirSync(path.join(dir, '2026-12-30.jsonl'))
    const p = await listSent({}, dir, NOW)
    assert.deepEqual([p.rows.length, p.gaps], [2, ['2026-12-30']])
  })

  it('pages of 200 across days, by kind too, and none twice when more come in', async () => {
    for (let i = 0; i < PAGE + 30; i++) note(`t${i}`, NOW - (i < 100 ? DAY : 0) + i, i % 2 ? 'title' : 'tidy')
    const one = await listSent({}, dir, NOW)
    assert.deepEqual([one.rows.length, one.more], [PAGE, true])
    note('new', NOW + 999)
    const two = await listSent({ before: one.rows[PAGE - 1].id }, dir, NOW)
    assert.deepEqual([two.rows.length, two.more, two.today], [30, undefined, undefined])
    assert.equal(new Set([...one.rows, ...two.rows].map(r => r.id)).size, PAGE + 30)
    assert.equal((await listSent({ kind: 'title' }, dir, NOW)).rows.length, 115)
    clearSent(dir, NOW)
    note('after', NOW)
    assert.deepEqual((await listSent({ before: one.rows[150].id }, dir, NOW)).rows, [])
    assert.equal((await listSent({}, dir, NOW)).rows.length, 1)
  })
})

describe('sendOut and the switches', () => {
  const was = process.env.SWITCHBOARD_SENT_DIR
  beforeEach(() => { process.env.SWITCHBOARD_SENT_DIR = dir })
  afterEach(() => { if (was === undefined) delete process.env.SWITCHBOARD_SENT_DIR; else process.env.SWITCHBOARD_SENT_DIR = was })

  it('notes the text before it goes, and that no answer came', async () => {
    const out = { kind: 'tidy', to: 'claude', text: 'hi' } as const
    assert.equal(await sendOut(out, async () => { assert.equal((await listSent()).rows.length, 1); return 'yes' }), 'yes')
    await assert.rejects(sendOut(out, async () => { throw new Error('down') }), /down/)
    assert.equal(await sendOut(out, async () => ''), '')
    assert.deepEqual((await listSent()).rows.map(r => r.ok), [false, false, undefined])
  })

  it('cuts keys out once, and hands over the very text the list shows', async () => {
    const went = await sendOut({ kind: 'title', to: 'claude', text: `use sk-ant-${'a'.repeat(30)} and AIza${'b'.repeat(35)} now` }, async text => text)
    assert.equal(went, 'use [removed] and [removed] now')
    const [row] = (await listSent()).rows
    assert.deepEqual([(await sentText(row.id))!.text, row.length], [went, went.length])
  })

  it('leaves a long plain text as it is: a diff, a Chinese report, short hashes and uuids', async () => {
    const same = async (text: string) => assert.equal(await sendOut({ kind: 'commit', to: 'claude', text }, async t => t), text)
    const hunk = (i: number) => `diff --git a/src/cart${i}.ts b/src/cart${i}.ts\nindex 1a2b3c4d5..${(i * 7919).toString(16).padStart(9, '0')} 100644\n@@ -${i},3 +${i},4 @@ export function total(items: Item[]) {\n-  return items.reduce((sum, i) => sum + i.price, 0) // task-list-item-${i}\n+  const key = process.env.SHOP_API_KEY ?? ''\n+  return fetch(\`https://shop.example/api/v2/cart?id=${i}&token=\${key}\`)\n`
    const diff = Array.from({ length: 300 }, (_, i) => hunk(i)).join('')
    assert.ok(diff.length > 60_000)
    await same(diff)
    await same('\u7528\u6237\u5bf9\u65b0\u7684\u8d2d\u7269\u8f66\u6309\u94ae\u53cd\u5e94\u79ef\u6781\uff0c\u4f46\u62c5\u5fc3\u4ef7\u683c\u3002\n'.repeat(3000))
    await same('see bb0df632 and 5996194a, chat 0e921060-dc9d-4980-b140-fc19ff28575a, item c6f6b04a7bda')
    // A whole commit id or checksum has the shape of a key.
    assert.equal(await sendOut({ kind: 'commit', to: 'claude', text: `revert ${'0123456789abcdef'.repeat(3).slice(0, 40)} now` }, async t => t), 'revert [removed] now')
  })

  it('off means not sent and not noted, with a plain reason', async () => {
    let went = 0
    bindSent(() => ({ sentOff: 'tidy' }))
    await assert.rejects(sendOut({ kind: 'tidy', to: 'claude', text: 'hi' }, async () => ++went), (e: Error) => e instanceof SentOff && e.message === SENT_OFF)
    assert.equal(await sendOut({ kind: 'title', to: 'claude', text: 'hi' }, async () => ++went), 1)
    assert.deepEqual((await listSent()).rows.map(r => r.kind), ['title'])
  })

  it('every kind is on until turned off; the ones with a switch of their own read that one', () => {
    assert.ok(ALL_SENT.every(allowed))
    bindSent(() => ({ sentOff: OWN_SENT.join(), learn: false, phoneWhen: 'never' }))
    assert.deepEqual(ALL_SENT.filter(k => !allowed(k)).sort(), [...OWN_SENT, 'learn', 'push'].sort())
    assert.ok(ALL_SENT.filter(k => SENT_KINDS[k] === 'none').every(allowed))
  })

  it('a switch changes its own kind only, and keeps one a newer version added', () => {
    assert.equal(withSwitch(undefined, 'tidy', false), 'tidy')
    assert.equal(withSwitch('newer,tidy', 'title', false), 'newer,tidy,title')
    assert.equal(withSwitch('newer,tidy', 'tidy', true), 'newer')
  })
})

describe('the page\'s commands', () => {
  const was = process.env.SWITCHBOARD_SENT_DIR
  beforeEach(() => { process.env.SWITCHBOARD_SENT_DIR = dir })
  afterEach(() => { if (was === undefined) delete process.env.SWITCHBOARD_SENT_DIR; else process.env.SWITCHBOARD_SENT_DIR = was })
  const ran: unknown[] = []
  const hub = { isPanelToken: (t: unknown) => t === 'panel', isToken: (t: unknown) => t === 'chat' || t === 'panel', runner: (c: unknown) => { ran.push(c); return true } } as unknown as HubService
  const post = async (c: object, token = 'panel') => (await handleHub(hub, 'POST', '/hub/command', JSON.stringify(c), undefined, undefined, undefined, undefined, undefined, token))!

  it('are for him, never for a chat', async () => {
    noteSent({ kind: 'tidy', to: 'claude', text: 'secret plan' })
    for (const c of [{ type: 'hub-sent-list', reqId: 'r' }, { type: 'hub-sent-text', reqId: 'r', id: '2026-12-31-000000000000' }, { type: 'hub-sent-clear', reqId: 'r' }, { type: 'hub-sent-switch', kind: 'tidy', on: false }]) {
      assert.ok(PANEL_ONLY.has(c.type))
      assert.equal((await post(c, 'chat')).status, 403)
      assert.equal((await post(c, 'nobody')).status, 403)
    }
    assert.equal((await listSent()).rows.length, 1)
  })

  it('list, one text and clear answer in the reply; a switch goes to the runner', async () => {
    noteSent({ kind: 'tidy', to: 'claude', text: 'hi' })
    const say = async (c: object) => JSON.parse((await post(c)).body)
    const { page } = await say({ type: 'hub-sent-list', reqId: 'r' })
    assert.equal(page.rows.length, 1)
    assert.ok(!JSON.stringify(page).includes('"hi"'))
    assert.equal((await say({ type: 'hub-sent-text', reqId: 'r', id: page.rows[0].id })).text.text, 'hi')
    const { page: empty } = await say({ type: 'hub-sent-clear', reqId: 'r' })
    assert.deepEqual([empty.rows, Date.now() - empty.cleared < 60_000], [[], true])
    assert.deepEqual(await say({ type: 'hub-sent-text', reqId: 'r', id: page.rows[0].id }), { problem: 'That text is no longer on the list' })
    ran.length = 0
    assert.equal((await post({ type: 'hub-sent-switch', kind: 'tidy', on: false })).status, 204)
    assert.deepEqual(ran, [{ type: 'hub-sent-switch', kind: 'tidy', on: false }])
  })

  it('take only what they know', () => {
    assert.match(commandProblem({ type: 'hub-sent-list', reqId: 'r', kind: 'nope' })!, /kind/)
    assert.match(commandProblem({ type: 'hub-sent-list', reqId: 'r', before: '../x' })!, /before/)
    assert.match(commandProblem({ type: 'hub-sent-text', reqId: 'r', id: '/etc/passwd' })!, /id/)
    // Discuss has no switch, and Learn has its own.
    for (const kind of ['discuss', 'learn']) assert.match(commandProblem({ type: 'hub-sent-switch', kind, on: false })!, /kind/)
    assert.equal(commandProblem({ type: 'hub-sent-list', reqId: 'r', kind: 'tidy', before: '2026-12-31-0123456789ab' }), undefined)
  })

  it('nothing sent yet is an empty list, not an error', async () => {
    assert.deepEqual(await answerSent({ type: 'hub-sent-list', reqId: 'r' }, path.join(dir, 'none')), { page: { rows: [], today: {} } })
  })
})
