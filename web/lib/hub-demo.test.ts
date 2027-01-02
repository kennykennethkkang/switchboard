import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demoApply, demoChat, demoCode, DEMO_CODE_ROOT, demoFx, demoHub, demoRunDetails, demoSplit, demoTick, demoUpload } from './hub-demo'
import { planShown } from './ask'
import { startAi } from './main-ai'
import type { HubState, TodoItem } from './hub-types'

test('a demo New chat puts a working chat on top, named from the goal', () => {
  const h = demoApply(demoHub(), { type: 'hub-new-chat', path: '/Users/k/Documents/GitHub/Armasu', text: 'fix the closet door animation on settings page', remote: false })
  assert.equal(h.chats[0].name, 'Fix the closet door animation')
  assert.equal(h.chats[0].cwd, '/Users/k/Documents/GitHub/Armasu')
  assert.equal(h.progress[0].sessionId, h.chats[0].sessionId)
  assert.equal(h.progress[0].state, 'working')
})

test('the demo plan approval has a plan to read, gone once it is answered', () => {
  const of = (h: HubState) => h.progress.find(p => p.sessionId === 'd-select')!
  const h = demoHub(), p = of(h)
  assert.match(planShown(p) ?? '', /^## /)
  assert.match(p.planText!, /^\d\. /m)
  const after = of(demoApply(h, { type: 'hub-answer', sessionId: 'd-select', askId: p.ask!.id, choice: [0] }))
  assert.deepEqual([after.state, after.planText], ['working', undefined])
  assert.equal(of(demoApply(h, { type: 'hub-stop', sessionId: 'd-select' })).planText, undefined)
})

test('demoTick adds a tool call to the working chat, keeps them, and turns the roles', () => {
  let h = demoHub(0)
  for (let t = 0; t < 10; t++) h = demoTick(h, 1000 + t * 900)
  const w = h.progress.find(p => p.sessionId === 'd-work')!
  assert.ok((w.tools?.length ?? 0) >= 10)
  assert.equal(w.tools?.at(-1)?.at, 1000 + 9 * 900)
  assert.deepEqual(w.roles.filter(r => r.role !== 'jev').map(r => [r.id, r.state]), [['r1', 'done'], ['r2', 'active'], ['e1', 'active'], ['e2', 'active']])
  const qa = demoTick(h, 19_000).progress.find(p => p.sessionId === 'd-work')!
  assert.deepEqual(qa.roles.filter(r => r.role !== 'jev' && r.state === 'active').map(r => r.id), ['e2', 'q1', 'q2'])
  assert.equal(qa.tools?.at(-1)?.role, 'qa')
  assert.deepEqual(qa.tasks.map(t => t.status), ['completed', 'completed', 'completed', 'in_progress'])
  assert.deepEqual(h.progress.find(p => p.sessionId === 'd-done'), demoHub(0).progress.find(p => p.sessionId === 'd-done'))
  assert.ok(h.live.some(l => l.sessionId === 'd-work' && l.tokens && l.compactAt && l.costUsd))
})

test('the demo working chat opens with two engineers, a researcher and qa running, and one researcher done', () => {
  const w = demoHub(0).progress.find(p => p.sessionId === 'd-work')!
  const on = (role: string) => w.roles.filter(r => r.role === role && r.state === 'active').length
  assert.deepEqual([on('engineer'), on('researcher'), on('qa')], [2, 1, 1])
  assert.equal(w.roles.filter(r => r.role === 'researcher' && r.state === 'done').length, 1)
})

test('the demo answers Changes for a chat and History search in its notes', () => {
  const h = demoApply(demoHub(), { type: 'hub-changes', sessionId: 'd-work' })
  assert.equal(h.changes?.sessionId, 'd-work')
  assert.ok(h.changes!.files.length >= 3)
  assert.ok(h.changes!.files.some(f => f.diff) && h.changes!.files.some(f => f.note))
  const s = demoApply(h, { type: 'hub-search', q: 'Cookie' })
  assert.equal(s.search?.q, 'Cookie')
  assert.deepEqual(s.search?.hits.map(x => x.sessionId), ['d-fix-v3'])
  assert.match(s.search!.hits[0].snippet, /cookie/i)
  assert.equal(demoApply(s, { type: 'hub-search', q: ' ' }).search, null)
})

test('the demo working chat has a Jev bubble, and a tick now and then draws a Jev pill from it', () => {
  const h = demoHub(0)
  const w = h.progress.find(p => p.sessionId === 'd-work')!
  assert.ok(w.roles.some(r => r.role === 'jev' && r.state === 'done'))
  let t = h
  for (let i = 0; i < 12; i++) t = demoTick(t, 1000 + i * 900)
  const tw = t.progress.find(p => p.sessionId === 'd-work')!
  assert.ok(tw.roles.some(r => r.role === 'jev'), 'the tick keeps the Jev role')
  const pill = tw.tools!.find(c => c.role === 'jev')!
  assert.match(pill.target ?? '', /items · \$/)
  assert.ok(h.jev.length >= 2)
})

test('the demo Sign-ins: rename, email, add again, pick for this window', () => {
  let h = demoHub()
  assert.ok(h.signIns.chrome.length > 0 && h.signIns.window)
  assert.ok(!Object.values(h.signIns.links ?? {}).some(r => Object.values(r).includes(null as never)), 'no Default picks')
  h = demoApply(h, { type: 'hub-aws-window', profile: 'yo' })
  h = demoApply(h, { type: 'hub-aws-rename', profile: 'yo', to: 'sandbox' })
  assert.ok(h.aws.some(a => a.name === 'sandbox') && !h.aws.some(a => a.name === 'yo'))
  assert.equal(h.signIns.projects[h.signIns.window!], 'sandbox')
  h = demoApply(h, { type: 'hub-aws-label', profile: 'sandbox', label: 'me@work.com' })
  assert.equal(h.aws.find(a => a.name === 'sandbox')?.label, 'me@work.com')
  h = demoApply(h, { type: 'hub-aws-add', profile: 'new', region: 'us-east-2' })
  assert.equal(h.aws.find(a => a.name === 'new')?.status, 'never')
  h = demoApply(h, { type: 'hub-aws-add', profile: 'new', region: 'eu-west-1' })
  assert.deepEqual(h.aws.filter(a => a.name === 'new').map(a => a.region), ['eu-west-1'])
  h = demoApply(h, { type: 'hub-aws-window', profile: 'yo' })
  assert.equal(h.signIns.projects[h.signIns.window!], 'yo')
  h = demoApply(h, { type: 'hub-aws-window', profile: null })
  assert.equal(h.signIns.projects[h.signIns.window!], undefined)
})

test('demo accounts show an expiring session and failures; signing in again clears one', () => {
  let h = demoHub(0)
  assert.ok(h.aws.some(a => a.status === 'signed-in' && a.expiresAt && a.expiresAt - 0 < 3_600_000))
  assert.ok(h.signIns.errors?.['aws:yo'] && h.signIns.errors['login:auth0:a-me'])
  assert.ok(h.signIns.browsers?.[h.signIns.window!])
  h = demoApply(h, { type: 'hub-aws-login', profile: 'yo', chrome: '' })
  assert.equal(h.signIns.errors?.['aws:yo'], undefined)
  assert.equal(h.aws.find(a => a.name === 'yo')?.status, 'signed-in')
  h = demoApply(h, { type: 'hub-login-open', app: 'auth0', id: 'a-me' })
  assert.equal(h.signIns.errors?.['login:auth0:a-me'], undefined)
})

test('the demo browser per project: set, system browser, forget', () => {
  let h = demoHub()
  const folder = h.signIns.window!, dir = h.signIns.chrome[0].dir
  h = demoApply(h, { type: 'hub-browser', folder, chrome: dir })
  assert.equal(h.signIns.browsers?.[folder], dir)
  h = demoApply(h, { type: 'hub-browser', folder, chrome: '' })
  assert.equal(h.signIns.browsers?.[folder], '')
  h = demoApply(h, { type: 'hub-browser', folder, chrome: null })
  assert.equal(folder in (h.signIns.browsers ?? {}), false)
})

test('a demo role model pick changes only that role', () => {
  const h = demoApply(demoHub(0), { type: 'hub-role-model', role: 'ops', model: 'haiku' })
  assert.equal(h.installed.find(i => i.name === 'ops')?.model, 'haiku')
  assert.equal(h.installed.find(i => i.name === 'qa')?.model, 'sonnet')
})

test('a demo Codex pick sets model and effort, default clears them', () => {
  let h = demoHub(0)
  assert.equal(h.installed.find(i => i.name === 'qa-codex')?.kind, 'role')
  h = demoApply(h, { type: 'hub-role-codex', role: 'qa-codex', model: 'gpt-5.6-terra', effort: 'xhigh' })
  const r = h.installed.find(i => i.name === 'qa-codex')
  assert.equal(r?.codexModel, 'gpt-5.6-terra')
  assert.equal(r?.codexEffort, 'xhigh')
  assert.equal(r?.model, 'sonnet')
  h = demoApply(h, { type: 'hub-role-codex', role: 'qa-codex', model: 'default', effort: 'default' })
  assert.equal(h.installed.find(i => i.name === 'qa-codex')?.codexModel, undefined)
})

test('the demo shows a dev row per project, and Dev, Stop and Keep awake change it', () => {
  const h = demoHub(0)
  const qr = h.dev?.find(d => d.project === 'QR-Test')
  assert.ok(qr && !qr.port && h.tailscale)
  const on = demoApply(h, { type: 'hub-dev-start', folder: qr.folder }).dev?.find(d => d.folder === qr.folder)
  assert.ok(on?.port && on.link?.endsWith(`:${on.port + 10000}`))
  const off = demoApply(demoApply(h, { type: 'hub-dev-start', folder: qr.folder }), { type: 'hub-dev-stop', folder: qr.folder }).dev?.find(d => d.folder === qr.folder)
  assert.deepEqual(off, qr)
  assert.equal(demoApply(h, { type: 'hub-dev-start', folder: '/etc' }).dev, h.dev)
  assert.equal(demoApply(h, { type: 'hub-awake', on: true }).awake, true)
})

test('the demo applies to-do commands to its sample list, with one item a chat ticked off to put back', () => {
  const at = '/Users/k/GitHub/Armasu'
  let h = demoHub(0)
  const list = () => h.todos![at]
  assert.equal(list().ticked?.length, 6)
  h = demoApply(h, { type: 'hub-todo-remove', path: at, id: 'dt1' })
  assert.ok(!list().todo.some(t => t.id === 'dt1'))
  assert.equal(list().ticked?.[0].id, 'dt1')
  h = demoApply(h, { type: 'hub-todo-add', path: at, text: ' New one ' })
  assert.equal(list().todo.at(-1)?.text, 'New one')
  h = demoApply(h, { type: 'hub-todo-edit', path: at, id: 'dt4', text: 'Edited' })
  assert.equal(list().todo.find(t => t.id === 'dt4')?.text, 'Edited')
  const ticked = list().ticked![1]
  h = demoApply(h, { type: 'hub-todo-restore', path: at, id: ticked.id })
  assert.equal(list().ticked?.length, 6)
  assert.ok(list().todo.some(t => t.text === ticked.text && t.id !== ticked.id && t.from === ticked.from && t.before === ticked.before))
  h = demoApply(h, { type: 'hub-todo-run', path: at, ids: ['dt4'] })
  assert.ok(list().todo.find(t => t.id === 'dt4')?.chat)

  assert.equal(demoApply(h, { type: 'hub-todo-remove', path: '/nowhere', id: 'x' }), h)
})

test('the demo suggests what finished chats left, with a reason and the chat, and takes Accept or Dismiss', () => {
  const at = '/Users/k/GitHub/Armasu'
  let h = demoHub(0)
  const list = () => h.todos![at]
  const [first, second] = list().suggested!
  assert.ok(first.why && first.from && second)
  h = demoApply(h, { type: 'hub-todo-accept', path: at, id: first.id })
  assert.ok(!list().suggested?.some(t => t.id === first.id))
  assert.ok(list().todo.some(t => t.text === first.text && t.from === first.from && t.why === first.why))
  h = demoApply(h, { type: 'hub-todo-dismiss', path: at, id: second.id })
  assert.ok(!list().suggested?.some(t => t.id === second.id))
  assert.ok(!list().todo.some(t => t.text === second.text))
})

test('the name setting round-trips in the demo, empty by default', () => {
  assert.equal(demoHub().controls.switchboard.name, '')
  const h = demoApply(demoHub(), { type: 'hub-switchboard', key: 'name', value: 'Kenneth' })
  assert.equal(h.controls.switchboard.name, 'Kenneth')
})

test('a demo run starts the picked item and its prerequisite, like the extension\'s runOrder', () => {
  const at = '/Users/k/GitHub/Armasu'
  const h = demoApply(demoHub(0), { type: 'hub-todo-run', path: at, ids: ['dt1'] })
  const todo = h.todos![at].todo, chat = todo.find(t => t.id === 'dt1')?.chat
  assert.ok(chat)
  assert.equal(todo.find(t => t.id === 'dt2')?.chat, chat)
  assert.equal(todo.find(t => t.id === 'dt4')?.chat, undefined)
  const codex = demoApply(demoHub(0), { type: 'hub-todo-run', path: at, ids: ['dt1'], ai: 'codex' })
  assert.equal(codex.chats[0].ai, 'codex')
})

test('the demo keeps an item\'s line breaks and options through add, edit and run', () => {
  const at = '/Users/k/GitHub/Armasu', opts = { ai: 'codex' as const, worktree: true }
  let h = demoApply(demoHub(0), { type: 'hub-todo-add', path: at, text: 'Fix it\n\n- one', opts })
  const last = () => h.todos![at].todo.at(-1)!
  const { id } = last()
  assert.deepEqual([last().text, last().body, last().opts], ['Fix it - one', 'Fix it\n\n- one', opts])
  h = demoApply(h, { type: 'hub-todo-edit', path: at, id, text: 'Fix it' })
  assert.deepEqual([last().text, last().body, last().opts], ['Fix it', undefined, opts])
  const run = demoApply(h, { type: 'hub-todo-run', path: at, ids: [id] })
  assert.equal(run.chats[0].ai, 'codex')
  assert.deepEqual(run.todos![at].todo.at(-1)!.opts, opts)
  assert.notEqual(demoApply(h, { type: 'hub-todo-run', path: at, ids: [id], ai: 'claude' }).chats[0].ai, 'codex')
  h = demoApply(h, { type: 'hub-todo-edit', path: at, id, text: 'Fix it', opts: null })
  assert.ok(!('opts' in last()))
})

test('the demo sets when an item starts, adds one with a start or on top, and keeps how many run at once', () => {
  const at = '/Users/k/GitHub/Armasu', later = Date.now() + 3_600_000
  let h = demoHub()
  const list = () => h.todos![at], item = (id: string) => list().todo.find(t => t.id === id)!, held = (id: string) => list().plan!.held.find(x => x.id === id)?.why
  assert.equal(item('dt4').opts?.doneWhen?.split('\n').length, 2)
  // The sample list has each kind.
  assert.deepEqual(['dt13', 'dt16', 'dt17', 'dt18'].map(held), ['date', 'after', 'parked', 'date'])
  h = demoApply(h, { type: 'hub-todo-when', path: at, ids: ['dt4'], when: { notBefore: later } })
  assert.deepEqual([item('dt4').notBefore, held('dt4')], [later, 'date'])
  // The value is replaced whole.
  h = demoApply(h, { type: 'hub-todo-when', path: at, ids: ['dt4'], when: { after: 'dt7' } })
  assert.deepEqual([item('dt4').when, item('dt4').notBefore, held('dt4')], [{ after: 'dt7' }, 0, 'after'])
  h = demoApply(h, { type: 'hub-todo-when', path: at, ids: ['dt4'], when: null })
  assert.deepEqual([item('dt4').when, held('dt4')], [undefined, undefined])
  h = demoApply(h, { type: 'hub-todo-add', path: at, text: 'First thing', next: true })
  assert.equal(list().todo[0].text, 'First thing')
  h = demoApply(h, { type: 'hub-todo-add', path: at, text: 'Some day', when: { parked: true, notBefore: later } })
  assert.deepEqual([list().todo.at(-1)!.when, list().todo.at(-1)!.notBefore], [{ parked: true }, later])
  assert.match(list().plan!.hold!.text, /waiting on/)
  h = demoApply(h, { type: 'hub-todo-pilot', path: at, max: 3 })
  assert.deepEqual([list().pilot!.max, list().pilot!.on], [3, true])
  // One runs and three may, so nothing holds the next.
  assert.equal(list().plan!.hold, undefined)
})

test('the demo puts the queue in order after about a second, says why and can go back', () => {
  const at = '/Users/k/GitHub/Armasu', now = Date.now()
  let h = demoHub()
  const list = () => h.todos![at], ids = () => list().todo.map(t => t.id), queued = () => list().plan!.runs.flatMap(r => r.ids)
  // The sample starts with it on and one sort done.
  assert.deepEqual([list().pilot!.smart, Object.keys(list().sort!.why).sort(), list().sort!.from.length], [true, queued().sort(), ids().length])
  assert.notDeepEqual(list().sort!.from, ids())
  h = demoApply(h, { type: 'hub-todo-pilot', path: at, smart: false })
  assert.equal(list().pilot!.smart, undefined)
  h = demoApply(h, { type: 'hub-todo-add', path: at, text: 'Fix the crash on checkout' })
  const was = list()
  // On by itself it only sets the switch.
  h = demoApply(h, { type: 'hub-todo-pilot', path: at, smart: true })
  assert.deepEqual([list().pilot!.smart, list().todo, list().sort, list().plan], [true, was.todo, was.sort, was.plan])
  h = demoApply(h, { type: 'hub-todo-sort', path: at })
  assert.deepEqual([list().sort!.busy, list().todo], [true, was.todo])
  h = demoTick(h, now + 200)
  assert.equal(list().sort!.busy, true)
  h = demoTick(h, Date.now() + 1200)
  const { why, from, busy } = list().sort!
  assert.deepEqual([busy, from], [undefined, was.todo.map(t => t.id)])
  assert.equal(list().todo.find(t => t.id === queued()[0])!.text, 'Fix the crash on checkout')
  assert.ok(queued().every(id => why[id] && why[id].length <= 80))
  // What runs or waits for a date, an answer or another item stays; rows outside the queue are sorted too.
  const outside = (t: TodoItem) => !!t.when?.parked && !t.notBefore
  assert.ok(was.todo.filter(outside).every(t => why[t.id]))
  for (const [i, t] of was.todo.entries()) if (!queued().includes(t.id) && !outside(t)) assert.equal(ids()[i], t.id)
  h = demoApply(h, { type: 'hub-todo-move', path: at, ids: from })
  assert.deepEqual([ids(), list().sort], [from, undefined])
})

test('a move by hand in the demo ends the Undo and drops the reasons of the row and the one it passed', () => {
  const at = '/Users/k/GitHub/Armasu', all = ['a', 'b', 'c', 'd'], hub = demoHub()
  const h = { ...hub, todos: { ...hub.todos, [at]: { todo: all.map(id => ({ id, text: 'do ' + id, at: 1 })), sort: { at: 1, why: Object.fromEntries(all.map(id => [id, 'why ' + id])), from: ['d', 'c', 'b', 'a'] } } } }
  const left = (ids: string[]) => { const s = demoApply(h, { type: 'hub-todo-move', path: at, ids }).todos![at].sort; return s && [s.from.length, Object.keys(s.why).join('')] }
  assert.deepEqual(left(['b', 'c', 'a', 'd']), [0, 'bd'])
  assert.deepEqual(left(['c', 'a', 'b', 'd']), [0, 'bd'])
  assert.deepEqual(left(['b', 'a', 'd', 'c']), [0, 'abcd'])
  assert.deepEqual(left(all), [4, 'abcd'])
  assert.equal(left(['d', 'c', 'b', 'a']), undefined)
})

test('with fewer than two to start the demo sorts nothing and says so', () => {
  const at = '/Users/k/GitHub/switchboard'
  let h = demoApply(demoHub(), { type: 'hub-todo-sort', path: at })
  const was = h.todos![at].todo
  h = demoTick(h, Date.now() + 1200)
  assert.deepEqual([h.todos![at].todo, h.todos![at].sort!.busy, h.todos![at].sort!.note], [was, undefined, 'Fewer than two items, so there is nothing to sort'])
})

test('with every item waiting the demo says when the next one starts; a start time that came goes first', () => {
  const at = '/Users/k/GitHub/notes', now = Date.now()
  let h = demoApply(demoHub(), { type: 'hub-todo-pilot', path: at, on: true })
  h = demoApply(h, { type: 'hub-todo-add', path: at, text: 'Plain' })
  const id = h.todos![at].todo[0].id
  h = demoApply(h, { type: 'hub-todo-when', path: at, ids: [id], when: { notBefore: now + 86_400_000 } })
  assert.match(h.todos![at].plan!.hold!.text, /^Next to-do starts tomorrow at /)
  h = demoApply(h, { type: 'hub-todo-add', path: at, text: 'Other' })
  h = demoApply(h, { type: 'hub-todo-add', path: at, text: 'Due', when: { notBefore: now - 1000 } })
  assert.deepEqual(h.todos![at].plan!.runs.map(r => h.todos![at].todo.find(t => t.id === r.ids[0])!.text), ['Due', 'Other'])
})

test('demo sign-ins name only folders the projects list has', () => {
  const h = demoHub(0), paths = h.projects.map(p => p.path), s = h.signIns!
  for (const f of [...Object.keys(s.projects), s.window!, ...Object.keys(s.links ?? {})]) assert.ok(paths.includes(f), f)
})

test('a demo upload answers a path laid out like the real uploads folder', () => {
  assert.equal(demoUpload('../shot.png', '/Users/k/Documents/GitHub/Armasu', new Date(2026, 9, 3)), '~/.claude/switchboard/uploads/Armasu/2026-10-03/shot.png')
})

test('the demo opens with a stuck job and a quiet agent; Dismiss and Stop take one off', () => {
  const h = demoHub(0)
  assert.deepEqual(h.stuck?.map(i => i.kind), ['job', 'agent'])
  assert.deepEqual(demoApply(h, { type: 'hub-stuck-dismiss', sessionId: 'd-work', id: 'agent:d-work:q2' }).stuck?.map(i => i.kind), ['job'])
  assert.deepEqual(demoApply(h, { type: 'hub-stuck-stop', sessionId: 'd-wrap', id: 'job:d-wrap:t9' }).stuck?.map(i => i.kind), ['agent'])
})

test('Stop on a run in the demo takes that run off Live', () => {
  const h = demoHub(0), run = h.macLoad!.jobs.find(j => j.sessionId)!
  const after = demoApply(h, { type: 'hub-stuck-stop', sessionId: run.sessionId!, id: run.id })
  assert.deepEqual(after.macLoad!.jobs, h.macLoad!.jobs.filter(j => j !== run))
  assert.deepEqual(after.stuck, h.stuck)
})

test('a demo Jarvis question proposes a start for an instruction and answers anything else', () => {
  const s = demoApply(demoHub(), { type: 'hub-jarvis', q: 'start a chat to fix the size chart' }).jarvis!
  assert.deepEqual(s.start, { folder: '/Users/k/Documents/GitHub/Armasu', project: 'Armasu', goal: 'fix the size chart' })
  const a = demoApply(demoHub(), { type: 'hub-jarvis', q: 'what is running' }).jarvis!
  assert.equal(a.start, undefined)
  assert.ok(a.answer)
  assert.equal(demoApply(demoHub(), { type: 'hub-jarvis', q: ' ' }).jarvis, null)
})

test('the demo mic listens, stops on a pause or a tap, and puts its words in the box', () => {
  const on = demoApply(demoHub(), { type: 'hub-voice', on: true })
  assert.equal(on.voice, 'listening')
  assert.equal(demoTick(on, Date.now() + 1000).voice, 'listening')
  const paused = demoTick(on, Date.now() + 4000)
  assert.equal(paused.voice, null)
  assert.equal(paused.heard?.text, 'what is running')
  const tapped = demoApply(on, { type: 'hub-voice', on: false })
  assert.equal(tapped.voice, null)
  assert.ok(tapped.heard?.text)
  assert.equal(demoApply(demoHub(), { type: 'hub-voice', on: false }).heard, undefined)
})

test('the demo chat view answers outputs, a paged transcript and a screenshot', () => {
  const h = demoHub(0)
  const o = demoChat(h, 'd-done', 'outputs')
  assert.ok(o.outputs?.final && o.outputs.commit && o.outputs.reports.length >= 2 && o.outputs.shots.length >= 1)
  assert.ok(o.outputs.tests.length && o.outputs.errors.length && o.outputs.files.length && o.outputs.questions.length)
  const first = demoChat(h, 'd-done', 'transcript').transcript!
  assert.equal(first.messages.length, 50)
  assert.ok(first.before !== null)
  const rest = demoChat(h, 'd-done', 'transcript', { before: first.before! }).transcript!
  assert.ok(rest.messages.length > 0 && rest.messages.length < 50)
  assert.equal(rest.before, null)
  assert.match(demoChat(h, 'd-done', 'shot', { path: o.outputs.shots[0] }).shot ?? '', /^data:image\/svg\+xml/)
  assert.equal(demoChat(h, 'd-done', 'shot', { path: '/etc/passwd' }).shot, undefined)
  assert.equal(demoChat(h, 'nope', 'outputs').outputs, undefined)
})

test('the demo transcript fits each chat, not the same script for all', () => {
  const h = demoHub(0)
  const work = demoChat(h, 'd-work', 'transcript').transcript!
  assert.match(work.messages[0].text, /Fix login redirect/)
  assert.ok(!work.messages.some(m => /Codex/.test(m.text)))
  assert.equal(work.before, null)
  assert.match(demoChat(h, 'd-done', 'transcript').transcript!.messages.at(-1)!.text, /Codex|engineer|AI/)
})

test('demo lead: one run for the whole chat, a dispatch per role run, and its last message', () => {
  const p = demoHub(0).progress.find(x => x.sessionId === 'd-work')!
  const [lead, ...rest] = demoRunDetails(p, 'lead', 60_000)
  assert.equal(rest.length, 0)
  assert.equal(lead.role, 'lead')
  assert.equal(lead.id, p.sessionId)
  assert.equal(lead.dispatches?.length, p.roles.filter(r => r.role !== 'jev').length)
  assert.equal(lead.dispatches?.[0].role, p.roles[0].role)
  assert.ok(lead.calls.some(c => c.tool === 'Agent'))
  assert.ok(lead.reportText)
  assert.deepEqual(demoRunDetails(undefined, 'lead'), [])
})

test('a demo tool pick names its folder, so New chat shows it', () => {
  const h = demoApply(demoHub(), { type: 'hub-pick-tools', text: 'fix the login page', path: '/Users/k/Documents/GitHub/Armasu' })
  assert.equal(h.tools?.pick?.folder, '/Users/k/Documents/GitHub/Armasu')
})

test('a demo Finish up step ticked and put back stays a Finish up step', () => {
  const h = demoHub(), path = Object.keys(h.todos!)[0]
  const step = { id: 'dt-step', text: 'Reload the window', at: 1, from: 'd-done', why: 'you' as const }
  const h0 = { ...h, todos: { ...h.todos, [path]: { ...h.todos![path], todo: [...h.todos![path].todo, step] } } }
  const h1 = demoApply(h0, { type: 'hub-todo-remove', path, id: step.id })
  const ticked = h1.todos![path].ticked![0]
  assert.equal(ticked.why, 'you')
  assert.equal(ticked.from, step.from)
  const h2 = demoApply(h1, { type: 'hub-todo-restore', path, id: step.id })
  assert.equal(h2.todos![path].todo.at(-1)?.why, 'you')
})

test('demo board fx are opt-in: pause and unlink only from the query', () => {
  assert.deepEqual(demoFx('', 1000), {})
  assert.equal(demoHub().pause, undefined)
  const fx = demoFx('?demo=pause,unlink&resume=10', 1000)
  assert.deepEqual(fx.pause?.chats.map(c => c.sessionId), ['d-work', 'd-wrap', 'd-almost'])
  assert.equal(fx.pause?.resumeAt, 11_000)
  assert.equal(fx.unlinkAt, 7000)
  const h = { ...demoHub(1000), pause: fx.pause }
  assert.equal(demoTick(h, 10_000).pause?.kind, 'five_hour')
  assert.equal(demoTick(h, 11_000).pause, undefined)
})

test('a demo unlink drops one target from a link to several', () => {
  const h = { ...demoHub(), links: [{ from: 'a', to: ['b', 'c'], reason: 'r', auto: false, since: 1 }] }
  const one = demoApply(h, { type: 'hub-unlink', from: 'a', to: 'b' })
  assert.deepEqual(one.links?.map(l => l.to), [['c']])
  assert.deepEqual(demoApply(one, { type: 'hub-unlink', from: 'a', to: 'c' }).links, [])
})

test('hub-summary fills a demo summary for that chat', () => {
  const h = demoApply(demoHub(), { type: 'hub-summary', sessionId: 'd-work' })
  assert.match(h.summaries?.['d-work']?.text ?? '', /Fix login redirect/)
})

test('demo Approve moves the chat to History as approved', () => {
  const h = demoApply(demoHub(), { type: 'hub-approve', sessionId: 'd-done' })
  const a = h.archive?.find(x => x.sessionId === 'd-done')
  assert.ok(a?.approvedAt)
  assert.equal(a?.name, 'Hub AIs and Starred')
  assert.equal(demoApply(h, { type: 'hub-approve', sessionId: 'd-done' }).archive?.filter(x => x.sessionId === 'd-done').length, 1)
  const put = demoApply(demoHub(), { type: 'hub-archive', sessionId: 'd-done' })
  assert.equal(put.archive?.find(x => x.sessionId === 'd-done')?.approvedAt, undefined)
  assert.ok(!demoApply(put, { type: 'hub-unarchive', sessionId: 'd-done' }).archive?.some(x => x.sessionId === 'd-done'))
})

test('demo answers a question and sends a finished chat back to working', () => {
  const h = demoHub(0)
  const answered = demoApply(h, { type: 'hub-answer', sessionId: 'd-ask', askId: 'toolu_demo_closet', choice: [1] })
  const answer = answered.progress.find(p => p.sessionId === 'd-ask')!
  assert.equal(answer.state, 'working')
  assert.equal(answer.ask, undefined)
  assert.equal(answer.question, undefined)

  const sentBack = demoApply(h, { type: 'hub-answer', sessionId: 'd-close', askId: 'toolu_demo_close', choice: [1] })
  const chat = sentBack.progress.find(p => p.sessionId === 'd-close')!
  assert.equal(chat.state, 'working')
  assert.equal(chat.ask, undefined)
  assert.equal(chat.question, undefined)

  const approved = demoApply(h, { type: 'hub-answer', sessionId: 'd-close', askId: 'toolu_demo_close', choice: [0] })
  assert.ok(approved.archive?.some(a => a.sessionId === 'd-close' && a.approvedAt))
})

test('demo Write commit message is busy, then fills a draft; a commit moves HEAD and drops it', () => {
  const h = demoApply(demoApply(demoHub(), { type: 'hub-changes', sessionId: 'd-work' }), { type: 'hub-draft-commit', sessionId: 'd-work' })
  const at = h.repo!.draft!.at
  assert.equal(h.repo!.draft!.busy, true)
  assert.equal(demoTick(h, at + 1000).repo!.draft!.busy, true)
  const d = demoTick(h, at + 1600).repo!.draft!
  assert.equal(d.busy, undefined)
  assert.equal(d.box, 'filled')
  const [summary, blank, ...rest] = d.text!.split('\n')
  assert.ok(summary && blank === '' && rest.some(l => l.startsWith('- ')))
  assert.ok(!d.text!.includes(String.fromCharCode(0x2014)))
  const c = demoApply(demoTick(h, at + 1600), { type: 'hub-git', sessionId: 'd-work', op: 'commit', files: ['auth/middleware.ts'], summary })
  assert.equal(c.repo!.draft, undefined)
  assert.notEqual(c.repo!.log[0].hash, h.repo!.log[0].hash)
  assert.equal(c.repo!.log[0].subject, summary)
})

test('demo: split answers three asks for a multi message, one for a single', () => {
  assert.equal(demoSplit('1. fix the login loop\n2. add dark mode\n3. new footer').length, 3)
  assert.equal(demoSplit('Fix the login loop. Also add dark mode.').length, 3)
  assert.deepEqual(demoSplit('fix the login loop'), ['fix the login loop'])
})

test('demo: two chats share a group, one waits on another, new chats keep group and waits', () => {
  const h = demoHub()
  const grouped = h.chats.filter(c => c.group)
  assert.ok(grouped.length >= 2 && grouped.every(c => c.group === grouped[0].group))
  assert.ok(h.links?.some(l => grouped.some(c => c.sessionId === l.from) && l.to.some(t => grouped.some(c => c.sessionId === t))))
  const n = demoApply(h, { type: 'hub-new-chat', path: '/g/app', text: 'add dark mode', remote: false, group: 'g-x', waitOn: ['d-work'] } as Parameters<typeof demoApply>[1])
  assert.equal(n.chats[0].group, 'g-x')
  assert.ok(n.links?.some(l => l.from === n.chats[0].sessionId && l.to.includes('d-work')))
})

test('accepting several suggestions in one tick keeps every row', () => {
  let h = demoHub(); const todos = () => h.todos ?? {}
  const at = Object.keys(todos()).find(k => (todos()[k].suggested ?? []).filter(t => t.why !== 'you').length > 1)!
  const ids = todos()[at].suggested!.filter(t => t.why !== 'you').map(t => t.id), before = todos()[at].todo.length
  for (const id of ids) h = demoApply(h, { type: 'hub-todo-accept', path: at, id })
  const added = todos()[at].todo
  assert.equal(added.length, before + ids.length)
  assert.equal(new Set(added.map(t => t.id)).size, added.length)
})

test('demo deploy runs from the button, then finishes; auto deploy toggles', () => {
  const at = '/Users/k/GitHub/Armasu'
  const h = demoApply(demoHub(), { type: 'hub-deploy', path: at })
  const run = h.deploys?.find(d => d.path === at)?.last
  assert.equal(run?.state, 'running')
  assert.equal(demoTick(h, run!.at + 5000).deploys?.find(d => d.path === at)?.last?.state, 'done')
  assert.equal(demoApply(h, { type: 'hub-deploy-auto', path: at, on: false }).deploys?.find(d => d.path === at)?.auto, false)
})

test('demoApply: a new Codex chat stays a Codex chat and keeps its loop', () => {
  const h = demoApply(demoHub(), { type: 'hub-new-chat', path: '/u/app', text: 'Watch the build', remote: false, ai: 'codex', loop: { mode: 'timer', everyMin: 30 } })
  assert.equal(h.chats[0].ai, 'codex')
  assert.equal(h.chats[0].checkBack?.everyMin, 30)
  assert.equal(demoApply(demoHub(), { type: 'hub-new-chat', path: '/u/app', text: 'Fix', remote: false }).chats[0].ai, undefined)
})

test('Nemotron: a new chat takes the picked model, else the saved one, and saving the key sets it up', () => {
  const start = (h: HubState, model?: string) => demoApply(h, { type: 'hub-new-chat', path: '/u/app', text: 'Draft a post', remote: false, ai: 'nemotron', ...(model ? { model } : {}) }).chats[0]
  const h = demoHub(), [hosted, local] = h.ais.find(a => a.id === 'nemotron')!.models!
  assert.deepEqual([start(h).ai, start(h).nemotron], ['codex', hosted])
  assert.equal(start(h, local).nemotron, local)
  const saved = demoApply(demoApply(h, { type: 'hub-switchboard', key: 'nemotronModel', value: local }), { type: 'hub-switchboard', key: 'mainAi', value: 'nemotron' })
  assert.equal(start(saved).nemotron, local)
  assert.equal(startAi(saved), 'nemotron')
  const off = { ...saved, ais: h.ais.map(a => a.id === 'nemotron' ? { ...a, installed: false, models: undefined } : a) }
  assert.equal(startAi(off), 'claude')
  assert.equal(startAi(demoApply(off, { type: 'hub-key-save', name: 'NVIDIA_API_KEY', value: 'demo-value' })), 'nemotron')
})

test('demo code project lists, reads and searches', () => {
  const h = demoHub()
  const { files, changes } = demoCode(h, DEMO_CODE_ROOT, 'files').files!
  assert.equal(files.length, 25)
  assert.equal(changes.length, 2)
  assert.deepEqual(files.filter(f => f.secret).map(f => f.path), ['.env'])
  const texts = files.map(f => demoCode(h, DEMO_CODE_ROOT, 'file', { path: f.path }).file!).filter(f => f.text !== undefined)
  assert.equal(texts.length, 5)
  for (const f of texts) assert.ok(f.lines! >= 30 && f.lines! <= 120, String(f.lines))
  assert.ok(demoCode(h, DEMO_CODE_ROOT, 'file', { path: '.env' }).file!.note)
  assert.ok(demoCode(h, DEMO_CODE_ROOT, 'search', { q: 'receipt' }).search!.hits.length > 3)
  assert.ok(demoCode(h, DEMO_CODE_ROOT, 'search', { q: '(', regex: true }).search!.problem)
  assert.ok(demoCode(h, h.ship!.flatMap(s => s.trees)[0].id, 'files').files!.files.length > 3)
  assert.deepEqual(demoCode(h, '/nope', 'files'), { problem: 'Switchboard does not know this folder' })
  // The changed lines are lines of the sample files.
  const shown = demoApply(h, { type: 'hub-changes', sessionId: DEMO_CODE_ROOT }).changes!.files
  assert.deepEqual(shown.map(f => f.path), changes.map(c => c.path))
  for (const f of shown) {
    const text = demoCode(h, DEMO_CODE_ROOT, 'file', { path: f.path }).file!.text!.split('\n')
    const all = f.diff!.split('\n'), head = /^@@ .*\+(\d+)/.exec(all[0]), rows = head ? all.slice(1) : all
    const from = head ? Number(head[1]) - 1 : 0
    assert.equal(demoCode(h, DEMO_CODE_ROOT, 'file', { path: f.path }).file!.diff, f.status === 'untracked' ? undefined : f.diff)
    assert.deepEqual(rows.filter(r => r[0] !== '-').map(r => r.slice(1)), text.slice(from, from + rows.filter(r => r[0] !== '-').length))
  }
})

test('the demo puts what Smart remove took back where it was', () => {
  const path = '/Users/k/GitHub/Armasu', h = demoHub(), list = h.todos![path], sug = { id: 's1', text: 'Release the new version', at: 5, from: 'd-gone', name: 'Release' }, row = list.todo.find(t => !t.chat)!
  const start = { ...h, todos: { ...h.todos, [path]: { ...list, suggested: [sug], offers: { at: 1, rows: [{ id: 's1', in: 'suggested' as const, k: 'done' as const, why: 'x', sure: true as const }, { id: row.id, in: 'todo' as const, k: 'old' as const, why: 'y' }] } } } }
  const off = demoApply(start, { type: 'hub-todo-clean', path, ids: ['s1', row.id] })
  assert.deepEqual(off.todos![path].suggested, [])
  assert.ok(!off.todos![path].todo.some(t => t.id === row.id))
  const back = ['s1', row.id].reduce((x, id) => demoApply(x, { type: 'hub-todo-organize-undo', path, id }), off).todos![path]
  assert.deepEqual(back.suggested, [sug])
  assert.deepEqual(back.todo.find(t => t.id === row.id), row)
})

test('the demo takes back one Auto organize change at a time, and runs it again', () => {
  const path = '/Users/k/GitHub/Armasu', h = demoHub(), list = h.todos![path]
  assert.deepEqual(list.keep!.entries.map(e => e.k).sort(), ['add', 'add', 'aside', 'off', 'off'])
  let x = h
  for (const e of list.keep!.entries) x = demoApply(x, { type: 'hub-todo-organize-undo', path, id: e.id })
  const after = x.todos![path], ids = after.todo.map(t => t.id)
  assert.deepEqual(after.keep!.entries, [])
  for (const e of list.keep!.entries) assert.equal(ids.includes(e.id), e.k !== 'add', e.id)
  assert.ok(after.todo.every(t => !list.keep!.entries.some(e => e.id === t.id) || !t.when?.parked))
  const busy = demoApply(h, { type: 'hub-todo-organize', path })
  assert.equal(busy.todos![path].keep!.busy, true)
  const done = demoTick(busy, Date.now() + 2000).todos![path].keep!
  assert.ok(!done.busy && done.at >= list.keep!.at)
  const off = demoApply(h, { type: 'hub-todo-pilot', path, smart: false }).todos![path].pilot!
  assert.ok(off.smartAt && !off.smart)
})
