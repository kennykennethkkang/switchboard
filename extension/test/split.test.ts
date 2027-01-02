import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { pieces, readGroups, saveGroup, splitAsks } from '../src/hub/split'

const text = 'Fix the login button on the settings page. Also add a dark mode toggle to the nav bar.'

test('two unrelated asks come back as two, word for word', async () => {
  let asked = ''
  const asks = await splitAsks(text, async p => { asked = p; return '[[1], [2]]' }, 1000)
  assert.deepEqual(asks, ['Fix the login button on the settings page.', 'Also add a dark mode toggle to the nav bar.'])
  assert.match(asked, /\[1\] Fix the login button/)
  assert.match(asked, /\[2\] Also add a dark mode/)
})

test('pieces: sentences, lines and inline list items; joined back they give the message', () => {
  const m = 'To-do, in this order: 1. Release the drawer. 2. Fix worktrees.\n- add tests\nDo these 1) a 2) b'
  const p = pieces(m)
  assert.equal(p.join(''), m)
  assert.deepEqual(p.map(x => x.trim()), ['To-do, in this order:', '1. Release the drawer.', '2. Fix worktrees.', '- add tests', 'Do these', '1) a', '2) b'])
  assert.deepEqual(pieces('Add version 2.0 support, see e.g. the docs'), ['Add version 2.0 support, see e.g. the docs'])
  assert.deepEqual(pieces('Fix the bug in step 3. Then ship version 2. Done.').map(x => x.trim()), ['Fix the bug in step 3.', 'Then ship version 2.', 'Done.'])
})

test('list markers come off, a lead-in and skipped pieces stay with their ask', async () => {
  const m = 'Switchboard to-do, in this order: 1. Release the agent drawer. It needs a bump. 2. Fix worktrees so I can see them.'
  assert.deepEqual(await splitAsks(m, async () => '[[2, 3], [4]]', 1000), ['Switchboard to-do, in this order: 1. Release the agent drawer. It needs a bump.', 'Fix worktrees so I can see them.'])
  assert.deepEqual(await splitAsks(m, async () => '[[2], [4]]', 1000), ['Switchboard to-do, in this order: 1. Release the agent drawer. It needs a bump.', 'Fix worktrees so I can see them.'])
  assert.deepEqual(await splitAsks('1. a thing\n2. b thing', async () => '[[1], [2]]', 1000), ['a thing', 'b thing'])
})

test('a rule for all the work is in every group, so it goes to every ask, wherever it stands', async () => {
  const m = 'Work only in the web folder and do not commit. 1) Fix the size chart. 2) Add a dark theme.'
  const both = ['Work only in the web folder and do not commit. Fix the size chart.', 'Work only in the web folder and do not commit. Add a dark theme.']
  // In every group, in none as the first sentence, or alone.
  for (const answer of ['[[1, 2], [1, 3]]', '[[3, 1], [2, 1]]', '[[2], [3]]', '[[1], [2], [3]]']) assert.deepEqual(await splitAsks(m, async () => answer, 1000), both, answer)
  let asked = ''
  await splitAsks(m, async p => { asked = p; return '[[2], [3]]' }, 1000)
  assert.match(asked, /in every group/)
  assert.match(asked, /\[\[1,3\],\[2,3\]\]/)
  for (const answer of ['[[1, 3], [2, 3]]', '[[1], [2], [3]]', '[[1], [2]]'])
    assert.deepEqual(await splitAsks("Fix the header. Add dark mode. Don't push anything.", async () => answer, 1000), ["Fix the header. Don't push anything.", "Add dark mode. Don't push anything."], answer)
  assert.deepEqual(await splitAsks('Fix the header. Use plain words everywhere. Add dark mode.', async () => '[[1, 2], [2, 3]]', 1000), ['Fix the header. Use plain words everywhere.', 'Use plain words everywhere. Add dark mode.'])
  for (const answer of ['[[1, 2], [1, 3]]', '[[2], [3]]', '[[1], [2], [3]]']) {
    assert.deepEqual(await splitAsks('No commits please. Fix login. Add csv.', async () => answer, 1000), ['No commits please. Fix login.', 'No commits please. Add csv.'], answer)
    assert.deepEqual(await splitAsks('1) never push 2) fix the menu 3) add a search box', async () => answer, 1000), ['never push\nfix the menu', 'never push\nadd a search box'], answer)
  }
  assert.deepEqual(await splitAsks('1) fix the menu 2) add a search box 3) never push', async () => '[[1, 3], [2, 3]]', 1000), ['fix the menu\nnever push', 'add a search box\nnever push'])
  for (const answer of ['[[1, 2], [1, 3]]', '[[2], [3]]']) assert.deepEqual(await splitAsks('- Do not use jQuery\n- Fix the menu\n- Add a search box', async () => answer, 1000), ['Do not use jQuery\nFix the menu', 'Do not use jQuery\nAdd a search box'], answer)
  // One task and its rule is one ask.
  const two = 'Never push. Also add a dark theme.'
  for (const answer of ['[[1], [2]]', '[[1], [1, 2]]']) assert.deepEqual(await splitAsks(two, async () => answer, 1000), [two], answer)
})

test('alone in its group, only a whole sentence about how to work is a rule', async () => {
  const run = (one: string) => splitAsks(`Fix the menu. ${one} Add a search box.`, async () => '[[1], [2], [3]]', 1000)
  for (const rule of ['Please do not commit.', 'Stay in the web folder.', 'Only work in web/.', "Don't push anything yet.", 'Never push or deploy.', 'No commits please.', 'Ask me first.', 'Always ask me before you push.', 'No em dashes.', "Don't use em dashes anywhere!", 'do not install anything.', "Don't merge it until I say so.", 'No releases, ask me first.'])
    assert.deepEqual(await run(rule), [`Fix the menu. ${rule}`, `${rule} Add a search box.`], rule)
  for (const task of ['Always run the importer at 2 am.', "Don't use the old logo on the about page.", 'Never delete rows in the cleanup job.', 'Only show 5 rows in the table.', "Don't push notifications to muted users.", 'Never publish drafts.', 'Deploy the docs.', 'Ask users before they delete a file.', 'No deploy button on phones.', 'Do not commit the form on blur.', 'Work in the shop repo and fix the header.', 'Release notes page.'])
    assert.deepEqual(await run(task), ['Fix the menu.', task, 'Add a search box.'], task)
})

test('a task that opens like a rule follows the groups', async () => {
  for (const task of ["Don't show the cookie banner on checkout.", 'Only show 5 rows in the table.', 'Never touch the api folder.', 'Always sort the newest first.', "Don't push anything."]) {
    assert.deepEqual(await splitAsks(`${task} Add a search box. Fix the menu.`, async () => '[[1, 2], [3]]', 1000), [`${task} Add a search box.`, 'Fix the menu.'], task)
  }
  assert.deepEqual(await splitAsks('Fix the menu. Use the new icons. Add a search box. Write the docs.', async () => '[[1, 2], [2, 3], [4]]', 1000), ['Fix the menu. Use the new icons.', 'Use the new icons. Add a search box.', 'Write the docs.'])
  // In no group: with the ask before it, or with all when nothing came before.
  assert.deepEqual(await splitAsks('Fix the menu. Thanks! Add a search box.', async () => '[[1], [3]]', 1000), ['Fix the menu. Thanks!', 'Add a search box.'])
  assert.deepEqual(await splitAsks('The cart is broken. Since monday. Fix the menu. Add a search box.', async () => '[[3], [4]]', 1000), ['The cart is broken. Since monday. Fix the menu.', 'The cart is broken. Since monday. Add a search box.'])
})

test('an opening rule in the line that leads into the list is shared, a task before the list is not', async () => {
  const lead = 'Switchboard to-do, in this order and do not commit:\n1. Fix the size chart\n2. Add a dark theme'
  assert.deepEqual(await splitAsks(lead, async () => '[[1, 2], [1, 3]]', 1000), ['Switchboard to-do, in this order and do not commit:\nFix the size chart', 'Switchboard to-do, in this order and do not commit:\nAdd a dark theme'])
  const grouped = 'Refactor the auth module.\n1. Add tests for it.\n2. Change the docs page color.'
  assert.deepEqual(await splitAsks(grouped, async () => '[[1, 2], [3]]', 1000), ['Refactor the auth module.\n1. Add tests for it.', 'Change the docs page color.'])
  assert.deepEqual(await splitAsks(grouped, async () => '[[2], [3]]', 1000), ['Refactor the auth module.\nAdd tests for it.', 'Refactor the auth module.\nChange the docs page color.'])
  const task = 'Fix the login loop. Only change css. Then 1) fix the size chart 2) add a dark theme'
  assert.deepEqual(await splitAsks(task, async () => '[[1, 2], [3, 4], [5]]', 1000), ['Fix the login loop. Only change css.', 'Then 1) fix the size chart', 'add a dark theme'])
  // One task and its rule is one ask.
  const one = 'Do not commit. 1) Fix the size chart 2) on phones too'
  assert.deepEqual(await splitAsks(one, async () => '[[1], [2, 3]]', 1000), [one])
})

test('a number inside a sentence stays, and asks keep the message order', async () => {
  const m = 'Fix the bug in step 3. Then ship the release. Also update the docs.'
  assert.deepEqual(await splitAsks(m, async () => '[[2], [1, 3]]', 1000), ['Fix the bug in step 3. Also update the docs.', 'Then ship the release.'])
})

test('a reply wrapped in prose or a code fence still parses', async () => {
  const asks = await splitAsks(text, async () => 'Here:\n```json\n[[1], [2]]\n```', 1000)
  assert.equal(asks.length, 2)
})

test('error, timeout, garbage, one group or bad numbers: the text as one ask', async () => {
  const run = (ask: () => Promise<string>, ms = 1000) => splitAsks(text, ask, ms)
  assert.deepEqual(await run(async () => { throw new Error('x') }), [text])
  assert.deepEqual(await run(() => new Promise(r => setTimeout(() => r('[[1], [2]]'), 50)), 10), [text])
  assert.deepEqual(await run(async () => 'not json'), [text])
  assert.deepEqual(await run(async () => '[]'), [text])
  assert.deepEqual(await run(async () => '[[1, 2]]'), [text])
  assert.deepEqual(await run(async () => '[1, 2]'), [text])
  assert.deepEqual(await run(async () => '[[1], [3]]'), [text])
  assert.deepEqual(await run(async () => '[[1], [1, 2]]'), [text])
  assert.deepEqual(await run(async () => '[["a"], ["b"]]'), [text])
  assert.deepEqual(await run(async () => '{"a": 1}'), [text])
})

test('secret-looking text never reaches the model', async () => {
  let called = false
  const secret = 'Rotate sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789 and also fix the nav bar.'
  const google = `Rotate AIza${'b2'.repeat(18)} first. Fix the nav bar.`
  for (const s of [secret, google]) assert.deepEqual(await splitAsks(s, async () => { called = true; return '[[1], [2]]' }, 1000), [s])
  assert.equal(called, false)
})

test('groups persist by session id', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-groups-')), 'groups.json')
  assert.deepEqual(readGroups(file), {})
  saveGroup('s1', 'g-abc', file)
  saveGroup('s2', 'g-abc', file)
  assert.deepEqual(readGroups(file), { s1: 'g-abc', s2: 'g-abc' })
  fs.writeFileSync(file, 'junk')
  assert.deepEqual(readGroups(file), {})
  fs.rmSync(path.dirname(file), { recursive: true })
})

test('POST /hub/split answers the asks to the token holder, with a body cap', async () => {
  const { HubService } = await import('../src/hub/hub-service')
  const { handleHub } = await import('../src/hub/routes')
  const hub = new HubService()
  const split = async (t: string) => [t, 'two']
  const call = (body: string, token = hub.token) => handleHub(hub, 'POST', `/hub/split?token=${token}`, body, undefined, undefined, undefined, undefined, undefined, undefined, split)
  assert.equal((await call('{"path":"/p","text":"a"}', 'nope'))?.status, 403)
  const ok = await call('{"path":"/p","text":"a and b"}')
  assert.equal(ok?.status, 200)
  assert.deepEqual(JSON.parse(ok!.body), { asks: ['a and b', 'two'] })
  assert.equal((await call('not json'))?.status, 400)
  assert.equal((await call('{"path":"/p"}'))?.status, 400)
  assert.equal((await call(JSON.stringify({ path: '/p', text: 'x'.repeat(8001) })))?.status, 400)
})
