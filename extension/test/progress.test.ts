import { test } from 'node:test'
import assert from 'node:assert/strict'
import { step, settle, finishedJobs, RUNNING_CAP_MS, commitMessage, commitMessages, commitTargets, fillBox, fillRepos, leftovers, mergeCommit, pendingAt, shouldNotify, notifyKey, notifyStep, canPrefill, plainText, askKeys, otherText, OTHER_MAX, dropAsk, askedQuestion, standup, doneText, almostDone, missed, todayText, newerVersion, trendText, desktopNotice, workText, indefiniteText, askedText, toolTarget } from '../src/hub/progress'
import { coverageItems, parseScores } from '../src/hub/coverage'
import { commandProblem } from '../src/hub/routes'
import { HubService } from '../src/hub/hub-service'

const S = 'abc'
const ev = (hook_event_name: string, extra: Record<string, unknown> = {}) => ({ session_id: S, cwd: '/r', hook_event_name, ...extra })
const run = (events: Record<string, unknown>[]) => events.reduce((p, e, i) => step(p, e, 1000 + i), undefined as ReturnType<typeof step>)

test('a fresh chat is working', () => {
  assert.equal(run([ev('SessionStart')])?.state, 'working')
})

test('Codex role hooks bind to their active lead roles and reduce as subagent calls', () => {
  let p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'engineer-codex', agent_id: 'e1' }), ev('SubagentStart', { agent_type: 'engineer-codex', agent_id: 'e2' })])!
  p = step(p, { ...ev('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'npx tsx --test x.test.ts' } }), role_run: 'engineer-codex', codex_run: 'c1' }, 3000)!
  p = step(p, { ...ev('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'npx tsx --test x.test.ts' }, tool_response: '2 passed\n2 total' }), role_run: 'engineer-codex', codex_run: 'c1' }, 3001)!
  p = step(p, { ...ev('PreToolUse', { tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Update File: /r/src/a.ts\n*** End Patch' } }), role_run: 'engineer-codex', codex_run: 'c2' }, 3002)!
  assert.deepEqual(p.roles.map(r => [r.id, r.codex]), [['e1', 'c1'], ['e2', 'c2']])
  assert.equal(p.tests?.ok, true)
  assert.equal(p.tools?.at(-1)?.target, 'src/a.ts')
  assert.equal(p.tools?.at(-1)?.role, 'engineer-codex')
  assert.deepEqual(step(p, { ...ev('PreToolUse', { tool_name: 'Read' }), role_run: 'unknown', codex_run: 'cx' }, 4000), p)
})

test('Codex runs of one role bind in SessionStart order, whichever calls first', () => {
  let p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'engineer-codex', agent_id: 'e1' }), ev('SubagentStart', { agent_type: 'engineer-codex', agent_id: 'e2' })])!
  p = step(p, { ...ev('SessionStart'), role_run: 'engineer-codex', codex_run: 'x' }, 3000)!
  p = step(p, { ...ev('SessionStart'), role_run: 'engineer-codex', codex_run: 'y' }, 3001)!
  p = step(p, { ...ev('PreToolUse', { tool_name: 'Read' }), role_run: 'engineer-codex', codex_run: 'y' }, 3002)!
  p = step(p, { ...ev('PreToolUse', { tool_name: 'Read' }), role_run: 'engineer-codex', codex_run: 'x' }, 3003)!
  assert.deepEqual(p.roles.map(r => [r.id, r.codex]), [['e1', 'x'], ['e2', 'y']])
})

test('a Codex run skips a role row a resume left behind', () => {
  let p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'engineer-codex', agent_id: 'old' }), ev('SessionStart', { source: 'resume' }), ev('UserPromptSubmit', { prompt: 'go' }), ev('SubagentStart', { agent_type: 'engineer-codex', agent_id: 'new' })])!
  p = step(p, { ...ev('SessionStart'), role_run: 'engineer-codex', codex_run: 'x' }, 3000)!
  assert.deepEqual(p.roles.filter(r => r.codex).map(r => r.id), ['new'])
})

test('a Codex call matching a lead ask keeps the lead waiting and its plan', () => {
  let p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'qa-codex', agent_id: 'q1' })])!
  p = step(p, ev('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_use_id: 'u1' }), 2000)!
  p = { ...p, waiting: true, plan: 'plan-1' }
  const q = step(p, { ...ev('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: 'ok' }), role_run: 'qa-codex', codex_run: 'c1' }, 3000)!
  assert.deepEqual([q.waiting, q.plan, q.ask?.id, q.state], [true, 'plan-1', p.ask?.id, p.state])
})

test('role-run lifecycle events leave the lead untouched', () => {
  const p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'engineer-codex', agent_id: 'e1' }), ev('PermissionRequest', { turn_id: 't1', tool_name: 'Bash', tool_input: { command: 'echo hi' } })])!
  for (const hook_event_name of ['Stop', 'SessionEnd', 'UserPromptSubmit']) {
    assert.deepEqual(step(p, { ...ev(hook_event_name, { prompt: 'work' }), role_run: 'engineer-codex', codex_run: 'c1' }, 3000), p)
  }
})

test('Codex permission asks clear on the matching call and use Codex keys', () => {
  let p = run([ev('SessionStart')])!
  const input = { command: 'echo hi', description: 'run a greeting' }
  p = step(p, ev('PermissionRequest', { turn_id: 't1', tool_name: 'Bash', tool_input: input }), 2000)!
  assert.deepEqual(p.ask && { tool: p.ask.tool, options: p.ask.options, preview: p.ask.preview, codex: p.ask.codex }, {
    tool: 'Bash', options: ['Yes', 'No'], preview: 'echo hi', codex: true,
  })
  assert.match(p.question!, /^Codex needs your permission/)
  assert.deepEqual(askKeys(p.ask!, [0]), ['y'])
  assert.deepEqual(askKeys(p.ask!, [1]), ['\x1b'])
  p = step(p, ev('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'echo hi' }, tool_response: 'hi\n' }), 3000)!
  assert.equal(p.ask, undefined)
})

test('apply_patch target uses the first file in patch text', () => {
  assert.equal(toolTarget('apply_patch', { command: '*** Begin Patch\n*** Update File: /r/src/a.ts\n*** Add File: /r/src/b.ts\n*** End Patch' }), 'src/a.ts')
})

test('a subagent hook on a chat with no row (cache-keeper fork on an idle chat) does not make it working', () => {
  assert.equal(step(undefined, ev('SubagentStop', { agent_id: 'a1' }), 1000)?.state, 'idle')
  // A real background subagent still calling tools (row lost on a reload) makes it busy again.
  assert.equal(step(undefined, ev('PreToolUse', { agent_id: 'q1', agent_type: 'qa', tool_name: 'Read' }), 1000)?.state, 'working')
})

test('roles: start marks active, stop marks done, order kept', () => {
  const p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'researcher' }), ev('SubagentStop', { agent_type: 'researcher' }), ev('SubagentStart', { agent_type: 'engineer' })])
  assert.deepEqual(p?.roles, [{ id: 'researcher', role: 'researcher', state: 'done', startedAt: 1001, at: 1002 },{ id: 'engineer', role: 'engineer', state: 'active', startedAt: 1003 }])
})

test('roles: one entry per subagent, keyed by agent id', () => {
  const p = run([
    ev('SessionStart'),
    ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e1' }),
    ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e2' }),
    ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e3' }),
    ev('SubagentStart', { agent_type: 'researcher', agent_id: 'r1' }),
    ev('SubagentStop', { agent_type: 'engineer', agent_id: 'e2' }),
    ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e1' }),
  ])
  assert.deepEqual(p?.roles.map(r => [r.id, r.role, r.state]), [['e2', 'engineer', 'done'], ['e3', 'engineer', 'active'], ['r1', 'researcher', 'active'], ['e1', 'engineer', 'active']])
  assert.equal(p?.roles.find(r => r.id === 'e3')?.startedAt, 1003)
})

test('roles: a stop with no agent id finishes the oldest running one of its role', () => {
  const p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), ev('SubagentStart', { agent_type: 'qa', agent_id: 'q2' }), ev('SubagentStop', { agent_type: 'qa' })])
  assert.deepEqual(p?.roles.map(r => [r.id, r.state]), [['q1', 'done'], ['q2', 'active']])
})

test('roles: Stop finishes every subagent but the ones still running in the background', () => {
  const p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e1' })])!
  const stopped = step({ ...p, running: ['q1'] }, ev('Stop'), 5000)
  assert.deepEqual(stopped?.roles.map(r => [r.id, r.state]), [['q1', 'active'], ['e1', 'done']])
})

test('Stop with background subagents still running stays working until the last one stops', () => {
  const p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e1' })])!
  const stopped = step(p, ev('Stop', { last_assistant_message: 'waiting on qa' }), 5000)!
  assert.equal(stopped.state, 'working')
  const one = step(stopped, ev('SubagentStop', { agent_type: 'qa', agent_id: 'q1' }), 6000)!
  assert.equal(one.state, 'working')
  assert.equal(step(one, ev('SubagentStop', { agent_type: 'engineer', agent_id: 'e1' }), 7000)!.state, 'idle')
})

test('a subagent stopping mid-turn leaves the chat working', () => {
  const p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), ev('SubagentStop', { agent_type: 'qa', agent_id: 'q1' })])!
  assert.equal(p.state, 'working')
})

test('roles: finished ones past the newest 12 are dropped, running ones always kept', () => {
  const starts = Array.from({ length: 20 }, (_, i) => ev('SubagentStart', { agent_type: 'engineer', agent_id: `e${i}` }))
  const stops = Array.from({ length: 18 }, (_, i) => ev('SubagentStop', { agent_type: 'engineer', agent_id: `e${i}` }))
  const p = run([ev('SessionStart'), ...starts, ...stops])
  assert.equal(p?.roles.length, 14)
  assert.deepEqual(p?.roles.filter(r => r.state === 'active').map(r => r.id), ['e18', 'e19'])
  assert.equal(p?.roles[0].id, 'e6')
})

test('tasks from TaskCreate and TaskUpdate, numbered like Claude Code', () => {
  const p = run([
    ev('SessionStart'),
    ev('PreToolUse', { tool_name: 'TaskCreate', tool_input: { subject: 'Find the loop' } }),
    ev('PreToolUse', { tool_name: 'TaskCreate', tool_input: { subject: 'Fix it' } }),
    ev('PreToolUse', { tool_name: 'TaskUpdate', tool_input: { taskId: '1', status: 'completed', owner: 'researcher' } }),
  ])
  assert.deepEqual(p?.tasks, [
    { id: '1', subject: 'Find the loop', status: 'completed', role: 'researcher', startedAt: 1003, doneAt: 1003 },
    { id: '2', subject: 'Fix it', status: 'pending' },
  ])
})

test('task times: start on in progress, finish on completed, kept through a TodoWrite rewrite', () => {
  const todo = (b: string) => ev('PreToolUse', { tool_name: 'TodoWrite', tool_input: { todos: [{ content: 'A', status: 'completed' }, { content: 'B', status: b }] } })
  const p = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'TodoWrite', tool_input: { todos: [{ content: 'A', status: 'in_progress' }, { content: 'B', status: 'pending' }] } }), todo('pending'), todo('in_progress'), todo('completed')])!
  assert.deepEqual(p.tasks.map(t => [t.subject, t.startedAt, t.doneAt]), [['A', 1001, 1002], ['B', 1003, 1004]])
})

test('tasks from TodoWrite replace the list', () => {
  const p = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'TodoWrite', tool_input: { todos: [{ content: 'A', status: 'completed' }, { content: 'B', status: 'in_progress' }] } })])
  assert.deepEqual(p?.tasks.map(t => [t.subject, t.status]), [['A', 'completed'], ['B', 'in_progress']])
})

test('a question makes it needs-you; the next tool call clears it', () => {
  const asked = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'AskUserQuestion', tool_input: { questions: [{ question: 'Keep Closet?' }] } })])
  assert.equal(asked?.state, 'needs-you')
  assert.equal(asked?.question, 'Keep Closet?')
  const after = step(asked, ev('PostToolUse', { tool_name: 'Read' }), 2000)
  assert.equal(after?.state, 'working')
  assert.equal(after?.question, undefined)
})

test('a permission prompt is needs-you; the idle reminder is not', () => {
  assert.equal(run([ev('SessionStart'), ev('Notification', { notification_type: 'permission_prompt', message: 'Allow Bash?' })])?.state, 'needs-you')
  assert.equal(run([ev('SessionStart'), ev('Notification', { notification_type: 'idle_prompt', message: 'waiting' })])?.state, 'working')
})

test('Stop with a commit message is done and keeps the message', () => {
  const msg = 'All checked.\n\nCommit message:\n```\nfix(login): stop the redirect loop\n\nCo-Authored-By: x\n```\n'
  const p = run([ev('SessionStart'), ev('Stop', { last_assistant_message: msg })])
  assert.equal(p?.state, 'done')
  assert.equal(p?.commit, 'fix(login): stop the redirect loop\n\nCo-Authored-By: x')
})

test('Stop with open tasks and no commit is idle; with every task done it is done', () => {
  const open = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'TaskCreate', tool_input: { subject: 'A' } }), ev('Stop', { last_assistant_message: 'paused' })])
  assert.equal(open?.state, 'idle')
  const closed = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'TaskCreate', tool_input: { subject: 'A' } }), ev('PreToolUse', { tool_name: 'TaskUpdate', tool_input: { taskId: '1', status: 'completed' } }), ev('Stop', { last_assistant_message: 'ok' })])
  assert.equal(closed?.state, 'done')
})

test('Stop with no tasks and no commit is idle (a plain answer is not Done)', () => {
  assert.equal(run([ev('SessionStart'), ev('Stop', { last_assistant_message: 'Here you go.' })])?.state, 'idle')
})

test('askedQuestion: the last paragraph ending in ? is a question, a trailing fence ignored', () => {
  assert.equal(askedQuestion('Fixed the build.\n\nShould I also bump the version? It is 1.2 now, so 1.3?'), 'It is 1.2 now, so 1.3?')
  assert.equal(askedQuestion('Which one?\n\n```\nnpm test\n```\n'), 'Which one?')
  assert.equal(askedQuestion('Is this ok?\n\nDone.'), undefined)
  assert.equal(askedQuestion('Change:\n\n```diff\n-a\n+b\n```\n\nApply it to main too?\n\n```bash\ngit apply x\n```'), 'Apply it to main too?')
  assert.equal(askedQuestion('Here you go.'), undefined)
  assert.equal(askedQuestion(''), undefined)
  assert.equal(askedQuestion(`${'x'.repeat(400)}?`)!.length <= 300, true)
})

// Same table as claude-mods usage-meter/tests/usage-meter.test.ts (endsAsking); keep the two in step.
const ENDS_ASKING: [string, boolean][] = [
  ['Which one?\n\n```\nnpm test\n```\n', true],
  ['Change:\n\n```diff\n-a\n+b\n```\n\nApply it to main too?\n\n```bash\ngit apply x\n```', true],
  ['Should I bump the version? I left it at 1.2 for now.', false],
  ['Is this ok?\n\nDone.', false],
  ['Fixed the build. Tests pass. Should I also bump the version?', true],
  ['Here you go.', false],
  ['', false],
]

test('askedQuestion: the shared ends-on-a-question table', () => {
  for (const [text, asks] of ENDS_ASKING) assert.equal(!!askedQuestion(text), asks, JSON.stringify(text))
})

test('Stop ending on a question needs Kenneth; his next prompt or the next tool call clears it', () => {
  const asked = run([ev('SessionStart'), ev('Stop', { last_assistant_message: 'Two ways to go.\n\nWant the cache or the index?' })])!
  assert.equal(asked.state, 'needs-you')
  assert.equal(asked.question, 'Want the cache or the index?')
  assert.equal(asked.ask, undefined)
  assert.equal(shouldNotify(undefined, asked), true)
  for (const next of [ev('UserPromptSubmit', { prompt: 'index' }), ev('PreToolUse', { tool_name: 'Read' })]) {
    const p = step(asked, next, 9000)!
    assert.equal(p.state, 'working')
    assert.equal(p.question, undefined)
  }
})

test('Stop asking a question while a subagent runs stays working; with a commit block it is done', () => {
  const bg = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), ev('Stop', { last_assistant_message: 'Ok?' })])
  assert.equal(bg?.state, 'working')
  const done = run([ev('SessionStart'), ev('Stop', { last_assistant_message: 'Any more?\n\nCommit message:\n```\nfeat: x\n```' })])
  assert.equal(done?.state, 'done')
})

test('SessionEnd removes the chat', () => {
  assert.equal(run([ev('SessionStart'), ev('SessionEnd')]), undefined)
})

test('an event for an unseen session starts it', () => {
  assert.equal(step(undefined, ev('PreToolUse', { tool_name: 'Read' }), 5)?.startedAt, 5)
})

test('commitMessage: heading variants, none when missing', () => {
  assert.equal(commitMessage('**Commit message:**\n```text\nfeat: x\n```'), 'feat: x')
  assert.equal(commitMessage('no block here'), undefined)
})

const MULTI = 'Done.\n\nCommit message (claude-mods):\n```\nKit: x\n\n- one\n```\n\n**Commit message (Claude-Mods):**\n```text\nKit: newer\n```\n\nCommit message (Other Repo):\n```\nspaced: plain\n```\n\nCommit message:\n```\nfeat: own\n\n- a\n```'

test('commitMessage takes the last plain block; commitMessages keys named ones by lowercased folder, last wins', () => {
  assert.equal(commitMessage(MULTI), 'feat: own\n\n- a')
  assert.deepEqual(commitMessages(MULTI), { 'claude-mods': 'Kit: newer' })
  // A name with a space or a slash is no folder name: the block is a plain one.
  assert.equal(commitMessage('Commit message (Other Repo):\n```\nspaced\n```'), 'spaced')
  assert.equal(commitMessage('Commit message (a/b):\n```\nslashed\n```'), 'slashed')
  assert.deepEqual(commitMessages('Commit message:\n```\nfeat: x\n```'), {})
  assert.equal(commitMessage('Commit message (claude-mods):\n```\nKit: x\n```'), undefined)
})

test('a Stop keeps the per-repo blocks; one named for the chat\'s own folder is its plain block, the plain one first', () => {
  const p = run([ev('SessionStart', { cwd: '/g/switchboard/extension' }), ev('Stop', { cwd: '/g/switchboard/extension', last_assistant_message: MULTI })])
  assert.equal(p?.commit, 'feat: own\n\n- a')
  assert.deepEqual(p?.commits, { 'claude-mods': 'Kit: newer' })
  const lone = run([ev('SessionStart', { cwd: '/g/switchboard/extension' }), ev('Stop', { cwd: '/g/switchboard/extension', last_assistant_message: 'Commit message (switchboard):\n```\nown: named\n```' })])
  assert.equal(lone?.commit, 'own: named')
  assert.equal(lone?.commits, undefined)
  const loneDone = run([ev('SessionStart', { cwd: '/g/switchboard/web' }), ev('UserPromptSubmit', { cwd: '/g/switchboard/web', prompt: 'go' }), ev('Stop', { cwd: '/g/switchboard/web', last_assistant_message: 'All set.\n\nCommit message (switchboard):\n```\nown: named\n```' })])
  assert.equal(loneDone?.state, 'done')
  const both = run([ev('SessionStart', { cwd: '/g/switchboard' }), ev('Stop', { cwd: '/g/switchboard', last_assistant_message: 'Commit message (switchboard):\n```\nnamed\n```\n\nCommit message:\n```\nplain\n```' })])
  assert.equal(both?.commit, 'plain')
  assert.equal(both?.commits, undefined)
})

test('commitTargets: the plain one to the repo holding cwd, each named one to the open repo of that folder name', () => {
  const roots = ['/g/switchboard', '/g/switchboard/sub', '/g/claude-mods', '/g/x/claude-mods']
  const p = { cwd: '/g/switchboard/sub/x', commit: 'own', commits: { 'claude-mods': 'kit', gone: 'nowhere' } }
  // Two open claude-mods, neither holding the chat: both get it.
  assert.deepEqual(commitTargets(roots, p), [['/g/claude-mods', 'kit'], ['/g/x/claude-mods', 'kit'], ['/g/switchboard/sub', 'own']])
  assert.deepEqual(commitTargets(['/g/claude-mods'], p), [['/g/claude-mods', 'kit']])
  assert.deepEqual(commitTargets(roots, { cwd: '/elsewhere' }), [])
  // A block named for the repo holding the chat is its own: only that repo, never a namesake, and the plain one wins.
  const two = ['/g/switchboard', '/w/switchboard']
  assert.deepEqual(commitTargets(two, { cwd: '/g/switchboard/x', commits: { 'switchboard': 'named' } }), [['/g/switchboard', 'named']])
  assert.deepEqual(commitTargets(two, { cwd: '/g/switchboard/x', commit: 'plain', commits: { 'switchboard': 'named' } }), [['/g/switchboard', 'plain']])
})

test('mergeCommit: the new summary, the new lines, the old summary as a bullet, then old lines not already there', () => {
  assert.equal(mergeCommit('Old summary\n\n- a\n- b\n\nFixes:\n- c', 'New summary\n\n- b\n- d'), 'New summary\n\n- b\n- d\n- Old summary\n- a\nFixes:\n- c')
  assert.equal(mergeCommit('Only a line', 'New\n\n- x'), 'New\n\n- x\n- Only a line')
  assert.equal(mergeCommit('Old\n\n-  a ', 'New\n\n- Old'), 'New\n\n- Old\n-  a')
  assert.equal(mergeCommit('Same', 'Same\n\n- x'), 'Same\n\n- x')
})

test('fillBox: fresh into an empty box, merged on top of any text already there, and a chat finishing again swaps its own part', () => {
  const a1 = fillBox('', undefined, 'A', 'A one\n\n- a1')!
  assert.equal(a1.text, 'A one\n\n- a1')
  const b = fillBox(a1.text, a1, 'B', 'B one\n\n- b1')!
  assert.equal(b.text, 'B one\n\n- b1\n- A one\n- a1')
  const a2 = fillBox(b.text, b, 'A', 'A two\n\n- a2')!
  assert.equal(a2.text, 'A two\n\n- a2\n- B one\n- b1')
  // Kenneth's words, or a box from before a reload, stay under the new message.
  const c = fillBox('my own words', a2, 'C', 'C one\n\n- c1')
  assert.equal(c.text, 'C one\n\n- c1\n- my own words')
  assert.equal(fillBox(c.text, c, 'D', 'D').text, 'D\n\n- C one\n- c1\n- my own words')
  assert.equal(fillBox(`${a2.text} edited`, a2, 'C', 'C').text, 'C\n\n- A two\n- a2\n- B one\n- b1 edited')
  // A commit emptied it: only the new message.
  assert.deepEqual(fillBox('', a2, 'B', 'B two'), { text: 'B two', by: [['B', 'B two']] })
})

test('fillRepos: each Done chat into this window\'s boxes, once each, merged across chats, a chat replacing itself', () => {
  const box = (root: string, value = '') => ({ rootUri: { fsPath: root }, inputBox: { value } })
  const own = box('/g/switchboard'), mods = box('/g/claude-mods'), mine = box('/g/mine', 'Kenneth typed this')
  const repos = [own, mods, mine]
  const boxes = new Map(), filled = new Set<string>()
  const done = (sessionId: string, cwd: string, commit: string, commits?: Record<string, string>) => ({ sessionId, cwd, state: 'done' as const, commit, commits })
  fillRepos(repos, done('A', '/g/switchboard', 'A one\n\n- a1', { 'claude-mods': 'Kit A\n\n- k1' }), boxes, filled)
  assert.equal(own.inputBox.value, 'A one\n\n- a1')
  assert.equal(mods.inputBox.value, 'Kit A\n\n- k1')
  fillRepos(repos, done('B', '/g/switchboard', 'B one\n\n- b1'), boxes, filled)
  assert.equal(own.inputBox.value, 'B one\n\n- b1\n- A one\n- a1')
  // The same hook again changes nothing; A finishing again swaps only its own part.
  // assert.equal narrowed value to a literal; widen it back.
  ;(own.inputBox as { value: string }).value += ''
  fillRepos(repos, done('B', '/g/switchboard', 'B one\n\n- b1'), boxes, filled)
  assert.equal(own.inputBox.value, 'B one\n\n- b1\n- A one\n- a1')
  fillRepos(repos, done('A', '/g/switchboard', 'A two\n\n- a2'), boxes, filled)
  assert.equal(own.inputBox.value, 'A two\n\n- a2\n- B one\n- b1')
  fillRepos(repos, done('C', '/g/mine', 'C'), boxes, filled)
  assert.equal(mine.inputBox.value, 'C\n\n- Kenneth typed this')
  // Not done yet: nothing.
  fillRepos(repos, { ...done('D', '/g/switchboard', 'D'), state: 'working' as const }, boxes, filled)
  assert.equal(own.inputBox.value, 'A two\n\n- a2\n- B one\n- b1')
})

test('hub.hook keeps one row per chat and reports a change of state', () => {
  const h = new HubService()
  assert.equal(h.hook(ev('SessionStart'), 1), undefined)
  const t = h.hook(ev('Stop', { last_assistant_message: 'Commit message:\n```\nfeat: x\n```' }), 2)
  assert.equal(t?.from, 'working')
  assert.equal(t?.to.state, 'done')
  assert.equal(h.get().progress.length, 1)
  h.hook(ev('SessionEnd'), 3)
  assert.equal(h.get().progress.length, 0)
})

test('a mirrored hook updates progress but reports no change, so only the owning window notifies', () => {
  const h = new HubService()
  h.hook(ev('SessionStart'), 1, true)
  assert.equal(h.hook(ev('Stop', { last_assistant_message: 'Commit message:\n```\nfeat: x\n```' }), 2, true), undefined)
  assert.equal(h.get().progress[0]?.state, 'done')
})

test('SessionStart from compact or resume keeps the chat; startup and clear reset it', () => {
  const made = run([ev('SessionStart', { source: 'startup' }), ev('SubagentStart', { agent_type: 'qa' }), ev('PreToolUse', { tool_name: 'TaskCreate', tool_input: { subject: 'A' } })])
  for (const source of ['compact', 'resume']) {
    const p = step(made, ev('SessionStart', { source }), 3000)
    assert.equal(p?.tasks.length, 1, source)
    assert.equal(p?.roles.length, 1, source)
  }
  for (const source of ['startup', 'clear']) assert.equal(step(made, ev('SessionStart', { source }), 3000)?.tasks.length, 0, source)
})

test('a background subagent updates roles and tasks but never the chat question or commit', () => {
  const msg = 'Commit message:\n```\nfeat: x\n```'
  const p = run([
    ev('SessionStart'),
    ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }),
    ev('Stop', { last_assistant_message: msg }),
    ev('PreToolUse', { tool_name: 'Read', agent_id: 'q1' }),
    ev('PreToolUse', { tool_name: 'TaskCreate', tool_input: { subject: 'Check' }, agent_id: 'q1' }),
    ev('PostToolUse', { tool_name: 'Read', agent_id: 'q1' }),
    ev('UserPromptSubmit', { agent_id: 'q1' }),
    ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e1' }),
    ev('SubagentStop', { agent_type: 'qa', agent_id: 'q1' }),
  ])
  // e1 still runs, so the block only marks it wrapping up.
  assert.equal(p?.state, 'working')
  assert.equal(p?.waiting, true)
  assert.equal(p?.commit, 'feat: x')
  assert.deepEqual(p?.tasks.map(t => t.subject), ['Check'])
  assert.deepEqual(p?.roles.map(r => [r.id, r.role, r.state]), [['q1', 'qa', 'done'], ['e1', 'engineer', 'active']])
})

test('an elicitation dialog is needs-you with its message', () => {
  const p = run([ev('SessionStart'), ev('Notification', { notification_type: 'elicitation_dialog', message: 'Pick a repo' })])
  assert.equal(p?.state, 'needs-you')
  assert.equal(p?.question, 'Pick a repo')
})

test('UserPromptSubmit sets working and clears the question, keeping the commit', () => {
  const done = run([ev('SessionStart'), ev('Stop', { last_assistant_message: 'Commit message:\n```\nfeat: x\n```' })])
  const p = step(done, ev('UserPromptSubmit', { prompt: 'more' }), 3000)
  assert.equal(p?.state, 'working')
  assert.equal(p?.commit, 'feat: x')
  const asked = run([ev('SessionStart'), ev('Notification', { notification_type: 'permission_prompt', message: 'Allow?' })])
  assert.equal(step(asked, ev('UserPromptSubmit'), 3000)?.question, undefined)
})

test('hub drops progress rows older than 24 hours', () => {
  const h = new HubService()
  h.hook({ ...ev('SessionStart'), session_id: 'old' }, 0)
  h.hook({ ...ev('SessionStart'), session_id: 'new' }, 24 * 60 * 60 * 1000 + 1)
  assert.deepEqual(h.get().progress.map(p => p.sessionId), ['new'])
})

test('a subagent waiting on a permission prompt makes the chat needs-you', () => {
  const p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e1' }), ev('Notification', { notification_type: 'permission_prompt', message: 'Allow Bash?', agent_id: 'e1' })])
  assert.equal(p?.state, 'needs-you')
  assert.equal(p?.question, 'Allow Bash?')
})

test("a subagent's TodoWrite leaves the chat's task list alone", () => {
  const p = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'TaskCreate', tool_input: { subject: 'Main' } }), ev('PreToolUse', { tool_name: 'TodoWrite', agent_id: 'q2', tool_input: { todos: [{ content: 'sub', status: 'pending' }] } })])
  assert.deepEqual(p?.tasks.map(x => x.subject), ['Main'])
})

test('a follow-up after Done keeps the commit for Copy but is not Done itself; a new block replaces it', () => {
  const block = (m: string) => ({ last_assistant_message: `Commit message:\n\`\`\`\n${m}\n\`\`\`` })
  const p = run([ev('SessionStart'), ev('Stop', block('feat: x')), ev('UserPromptSubmit', { prompt: 'why?' }), ev('PreToolUse', { tool_name: 'Read' }), ev('Stop', { last_assistant_message: 'Because.' })])
  assert.equal(p?.state, 'idle')
  assert.equal(p?.commit, 'feat: x')
  assert.equal(step(p, { ...ev('Stop'), ...block('fix: y') }, 9000)?.commit, 'fix: y')
})

test('hub.hook ignores payloads with no cwd or cwd /', () => {
  const h = new HubService()
  assert.equal(h.hook({ ...ev('Stop', { last_assistant_message: 'Commit message:\n```\nfeat: x\n```' }), cwd: '/' }, 1), undefined)
  const { cwd: _cwd, ...bare } = ev('SessionStart')
  h.hook(bare, 2)
  assert.equal(h.get().progress.length, 0)
})

test('shouldNotify: done or needs-you once per same commit or question', () => {
  const done = run([ev('SessionStart'), ev('Stop', { last_assistant_message: 'Commit message:\n```\nfeat: x\n```' })])!
  assert.equal(shouldNotify(undefined, done), true)
  assert.equal(shouldNotify(notifyKey(done), done), false)
  assert.equal(shouldNotify(notifyKey(done), { ...done, commit: 'fix: y' }), true)
  assert.equal(shouldNotify(notifyKey(done), { ...done, state: 'needs-you', question: 'Keep?' }), true)
  assert.equal(shouldNotify(undefined, { ...done, state: 'idle' }), false)
})

test('canPrefill: only an empty box or the message Switchboard wrote last', () => {
  assert.equal(canPrefill('', undefined), true)
  assert.equal(canPrefill('feat: x', 'feat: x'), true)
  assert.equal(canPrefill('feat: x, edited', 'feat: x'), false)
  assert.equal(canPrefill('my own words', undefined), false)
})

test('plainText drops control characters osascript rejects', () => {
  assert.equal(plainText('a\u0000b\nc\u001fd\u007fe'), 'a b c d e')
})

test('notifyStep: a permission prompt asked again after the tool ran notifies again; a re-fired Done does not', async () => {
  const { HubService } = await import('../src/hub/hub-service')
  const hub = new HubService()
  let key: string | undefined
  const shown: string[] = []
  const fire = (payload: Record<string, unknown>) => {
    const c = hub.hook({ session_id: 's', cwd: '/r', ...payload })
    if (!c) return
    const n = notifyStep(key, c.to)
    key = n.key
    if (n.show) shown.push(c.to.state)
  }
  fire({ hook_event_name: 'SessionStart', source: 'startup' })
  const ask = { hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash' }
  fire(ask); fire({ hook_event_name: 'PostToolUse', tool_name: 'Bash' })
  fire(ask); fire({ hook_event_name: 'PostToolUse', tool_name: 'Bash' })
  assert.deepEqual(shown, ['needs-you', 'needs-you'])
  const stop = { hook_event_name: 'Stop', last_assistant_message: 'Done.\n\nCommit message:\n```\nfix: x\n```' }
  fire(stop); fire({ hook_event_name: 'UserPromptSubmit' }); fire(stop)
  assert.deepEqual(shown, ['needs-you', 'needs-you', 'done'])
})

test('tools: lead and subagent calls, short targets', () => {
  const p = run([
    ev('SessionStart'),
    ev('PreToolUse', { tool_name: 'Read', tool_input: { file_path: '/Users/k/repo/src/hub/progress.ts' } }),
    ev('PreToolUse', { tool_name: 'Grep', tool_input: { pattern: 'step(' }, agent_id: 'a1', agent_type: 'researcher' }),
    ev('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'cd extension && node_modules/.bin/tsx --test test/*.test.ts' } }),
    ev('PreToolUse', { tool_name: 'WebFetch', tool_input: { url: 'https://docs.example.com/a/b?q=1' } }),
    ev('PreToolUse', { tool_name: 'Agent', tool_input: { subagent_type: 'engineer', prompt: 'secret long brief' } }),
    ev('PreToolUse', { tool_name: 'Edit', tool_input: { file_path: 'a.ts', old_string: 'x', new_string: 'y' } }),
    ev('PreToolUse', { tool_name: 'TaskList', tool_input: {} }),
  ])
  assert.deepEqual(p?.tools?.map(t => [t.tool, t.target, t.role]), [
    ['Read', 'hub/progress.ts', 'lead'],
    ['Grep', 'step(', 'researcher'],
    ['Bash', 'cd extension && node_modules/.bin/tsx --', 'lead'],
    ['WebFetch', 'docs.example.com', 'lead'],
    ['Agent', 'engineer', 'lead'],
    ['Edit', 'a.ts', 'lead'],
    ['TaskList', undefined, 'lead'],
  ])
  assert.ok(!('target' in p!.tools![6]))
  assert.equal(run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'Read' }), ev('SessionStart', { source: 'clear' })])?.tools, undefined)
})

test('running subagents are counted by id and outlive the chat\'s Stop', () => {
  const p = run([
    ev('SessionStart'),
    ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e1' }),
    ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e2' }),
    ev('Stop'),
    ev('SubagentStop', { agent_type: 'engineer', agent_id: 'e1' }),
  ])
  assert.deepEqual(p?.running, ['e2'])
  assert.deepEqual(step(p, ev('SessionStart', { source: 'clear' }), 9000)?.running, undefined)
})

test('background: the normal order still ends idle', () => {
  const p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), ev('Stop'), ev('SubagentStop', { agent_type: 'qa', agent_id: 'q1' })])
  assert.equal(p?.state, 'idle')
  assert.equal(p?.running, undefined)
  assert.equal(p?.waiting, undefined)
})

test('background: a stop with only the role clears the running id the role fallback hit', () => {
  const p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), ev('Stop'), ev('SubagentStop', { agent_type: 'qa' })])
  assert.equal(p?.running, undefined)
  assert.equal(p?.state, 'idle')
  assert.deepEqual(p?.roles.map(r => [r.id, r.state]), [['q1', 'done']])
})

const MIN = 60 * 1000
test('background: a stop with no id or role leaves it running until the 60 minute cap', () => {
  let p = step(undefined, ev('SessionStart'), 0)
  p = step(p, ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), 0)
  p = step(p, ev('Stop'), 1 * MIN)
  p = step(p, ev('SubagentStop', {}), 2 * MIN)
  assert.equal(p?.state, 'working')
  p = step(p, ev('UserPromptSubmit'), 61 * MIN)
  p = step(p, ev('Stop'), 61 * MIN)
  assert.equal(p?.state, 'idle')
  assert.equal(p?.running, undefined)
  assert.deepEqual(p?.roles.map(r => [r.id, r.state]), [['q1', 'done']])
})

// The hook post gives up after a second, so a busy window can miss a SubagentStart; the agent's own calls still say it runs.
test('background: a subagent whose start was lost is running once its own calls arrive, and keeps the chat working', () => {
  let p = step(undefined, ev('SessionStart'), 0)
  p = step(p, ev('PreToolUse', { tool_name: 'Agent', tool_input: { subagent_type: 'engineer', run_in_background: true } }), 1000)
  p = step(p, ev('Stop'), 2000)
  assert.equal(p?.state, 'idle')
  p = step(p, ev('PreToolUse', { agent_id: 'e1', agent_type: 'engineer', tool_name: 'Read', tool_input: {} }), 3000)
  assert.deepEqual([p?.state, p?.waiting, p?.running], ['working', true, ['e1']])
  assert.deepEqual(p?.roles.map(r => [r.id, r.state]), [['e1', 'active']])
  p = step(p, ev('SubagentStop', { agent_id: 'e1', agent_type: 'engineer' }), 9000)
  assert.equal(p?.state, 'idle')
})

test('background: a subagent call that lands just after its own stop does not bring it back', () => {
  let p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), ev('Stop')])
  p = step(p, ev('SubagentStop', { agent_id: 'q1', agent_type: 'qa' }), 5000)
  p = step(p, ev('PostToolUse', { agent_id: 'q1', agent_type: 'qa', tool_name: 'Read', tool_input: {} }), 5200)
  p = step(p, ev('PreToolUse', { agent_id: 'q1', agent_type: 'qa', tool_name: 'Read', tool_input: {} }), 5300)
  assert.deepEqual([p?.state, p?.running], ['idle', undefined])
})

test('background: a late call from a stopped subagent whose role was trimmed does not bring it back', () => {
  let p = step(undefined, ev('SessionStart'), 0)
  p = step(p, ev('SubagentStart', { agent_type: 'engineer', agent_id: 'long' }), 0)
  for (let i = 0; i < 12; i++) {
    p = step(p, ev('SubagentStart', { agent_type: 'qa', agent_id: `a${i}` }), 10 + i)
    p = step(p, ev('SubagentStop', { agent_type: 'qa', agent_id: `a${i}` }), 30 + i)
  }
  p = step(p, ev('SubagentStop', { agent_type: 'engineer', agent_id: 'long' }), 1000)
  p = step(p, ev('Stop'), 1100)
  assert.equal(p?.state, 'idle')
  p = step(p, ev('PreToolUse', { agent_id: 'long', agent_type: 'engineer', tool_name: 'Read', tool_input: {} }), 1200)
  assert.deepEqual([p?.state, p?.running], ['idle', undefined])
})

test('roles: trim drops the finished runs that ended first, not the first in the list', () => {
  let p = step(undefined, ev('SessionStart'), 0)
  p = step(p, ev('SubagentStart', { agent_type: 'engineer', agent_id: 'long' }), 0)
  for (let i = 0; i < 12; i++) p = step(p, ev('SubagentStart', { agent_type: 'qa', agent_id: `a${i}` }), 10 + i)
  for (let i = 0; i < 12; i++) p = step(p, ev('SubagentStop', { agent_type: 'qa', agent_id: `a${i}` }), 30 + i)
  p = step(p, ev('SubagentStop', { agent_type: 'engineer', agent_id: 'long' }), 1000)
  assert.equal(p?.roles.length, 12)
  assert.ok(p?.roles.some(r => r.id === 'long'))
  assert.ok(!p?.roles.some(r => r.id === 'a0'))
})

test('roles: a Stop or StopFailure that marks runs done ends them at their last call', () => {
  const start = [ev('SessionStart'), ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), ev('PreToolUse', { agent_id: 'q1', agent_type: 'qa', tool_name: 'Read', tool_input: {} })]
  const at = [0, 0, 5 * 60e3]
  let p = start.reduce((p, e, i) => step(p, e, at[i]), undefined as ReturnType<typeof step>)
  const s = step(p, ev('Stop'), 70 * 60e3)
  assert.deepEqual(s?.roles.map(r => [r.state, r.at]), [['done', 5 * 60e3]])
  p = step(p, ev('SubagentStart', { agent_type: 'researcher' }), 6 * 60e3)
  const f = step({ ...p!, running: ['researcher'] }, ev('StopFailure', { error: 'server_error' }), 7 * 60e3)
  assert.deepEqual(f?.roles.map(r => [r.id, r.state, r.at]), [['q1', 'done', 5 * 60e3], ['researcher', 'active', undefined]])
})

test('background: the cap counts from a subagent\'s last call, so a long busy one stays running', () => {
  let p = step(undefined, ev('SessionStart'), 0)
  p = step(p, ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e1' }), 0)
  p = step(p, ev('Stop'), 1000)
  p = step(p, ev('PreToolUse', { agent_id: 'e1', agent_type: 'engineer', tool_name: 'Edit', tool_input: {} }), 59 * MIN)
  p = step(p, ev('UserPromptSubmit'), 70 * MIN)
  p = step(p, ev('Stop'), 70 * MIN + 1000)
  assert.deepEqual([p?.state, p?.running], ['working', ['e1']])
})

test('roles: a finished step keeps when it ended, for the time estimate', () => {
  const p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), ev('SubagentStop', { agent_type: 'qa', agent_id: 'q1' })])
  assert.deepEqual(p?.roles, [{ id: 'q1', role: 'qa', state: 'done', startedAt: 1001, at: 1002 }])
})

test('background: one that never stops keeps the chat working only until the cap, across turns', () => {
  let p = step(undefined, ev('SessionStart'), 0)
  p = step(p, ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e1' }), 0)
  const turn = (at: number) => { p = step(p, ev('UserPromptSubmit'), at); p = step(p, ev('Stop'), at + 1000) }
  turn(1 * MIN)
  assert.equal(p?.state, 'working')
  turn(30 * MIN)
  assert.equal(p?.state, 'working')
  assert.deepEqual(p?.running, ['e1'])
  turn(61 * MIN)
  assert.equal(p?.state, 'idle')
  assert.equal(p?.running, undefined)
})

test('background: compact keeps running and waiting; resume clears them (the old process is gone)', () => {
  const waiting = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), ev('Stop')])!
  assert.equal(waiting.waiting, true)
  const compact = step(waiting, ev('SessionStart', { source: 'compact' }), 5000)!
  assert.deepEqual([compact.running, compact.waiting], [['q1'], true])
  const resume = step(waiting, ev('SessionStart', { source: 'resume' }), 5000)!
  assert.deepEqual([resume.running, resume.waiting, resume.roles.length], [undefined, undefined, 1])
  assert.equal(step(resume, ev('Stop'), 6000)?.state, 'idle')
})

test('a waiting chat quiet for an hour goes idle without another Stop', () => {
  const h = new HubService()
  h.hook(ev('SessionStart'), 0)
  h.hook(ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), 1)
  h.hook(ev('Stop'), 2)
  h.set({}, 30 * 60e3)
  assert.equal(h.get().progress[0].state, 'working')
  h.set({}, 61 * 60e3)
  const p = h.get().progress[0]
  assert.equal(p.state, 'idle')
  assert.equal(p.waiting, undefined)
  assert.equal(p.running, undefined)
})

// Recorded from claude 2.1.312, trimmed.
const PERM = {
  hook_event_name: 'PermissionRequest', permission_mode: 'default', tool_name: 'Bash',
  tool_input: { command: 'git init', description: 'Initialize a git repository' },
  permission_suggestions: [{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'git init *' }], behavior: 'allow', destination: 'localSettings' }],
}
const ASK_INPUT = { questions: [{ header: 'Color', question: 'Which color?', multiSelect: false, options: [{ label: 'Red', description: 'warm' }, { label: 'Blue', description: 'cool' }] }] }

test('ask: a permission prompt carries the tool, what it runs and the terminal options in order', () => {
  const p = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'Bash', tool_input: PERM.tool_input }), ev('PermissionRequest', PERM)])!
  assert.equal(p.state, 'needs-you')
  assert.deepEqual({ ...p.ask, id: undefined }, { id: undefined, kind: 'permission', tool: 'Bash', preview: 'git init', options: ['Yes', "Yes, and don't ask again for: git init *", 'No'] })
  const dir = step(p, ev('PermissionRequest', { ...PERM, tool_input: { command: 'touch b.txt' }, permission_suggestions: [{ type: 'addDirectories', directories: ['/tmp/keytest'] }, { type: 'setMode', mode: 'acceptEdits' }] }), 9)!
  assert.deepEqual(dir.asks?.[1].options, ['Yes', 'Yes, and always allow access to keytest/ from this project', 'No'])
  assert.deepEqual(step(p, ev('PermissionRequest', { ...PERM, permission_suggestions: [{ type: 'setMode', mode: 'acceptEdits' }] }), 9)?.asks?.[1].options, ['Yes', 'No'])
  assert.notEqual(dir.asks?.[1].id, p.ask?.id)
  // The Notification after it keeps the text, so it notifies once.
  assert.equal(step(p, ev('Notification', { notification_type: 'permission_prompt', message: 'Claude needs your permission' }), 9)?.question, p.question)
})

test('ask: the preview is cut to 300 characters with control characters gone', () => {
  const p = run([ev('SessionStart'), ev('PermissionRequest', { ...PERM, tool_input: { command: `echo\u0007${'x'.repeat(400)}` } })])!
  assert.equal(p.ask?.preview?.length, 300)
  assert.ok(!p.ask?.preview?.includes('\u0007'))
})

test('ask: cleared where the question is, and by the end of the subagent call it was for', () => {
  const p = run([ev('SessionStart'), ev('PermissionRequest', PERM)])!
  for (const e of [ev('PostToolUse', { tool_name: 'Bash', tool_input: PERM.tool_input }), ev('UserPromptSubmit'), ev('Stop'), ev('PreToolUse', { tool_name: 'Read' })]) assert.equal(step(p, e, 9)?.ask, undefined, e.hook_event_name)
  const sub = step(undefined, ev('PermissionRequest', { ...PERM, agent_id: 'a1' }), 1)!
  assert.ok(step(sub, ev('PostToolUse', { agent_id: 'a1', tool_name: 'Bash', tool_input: { command: 'ls' } }), 2)?.ask)
  const done = step(sub, ev('PostToolUse', { agent_id: 'a1', tool_name: 'Bash', tool_input: PERM.tool_input }), 2)!
  assert.deepEqual([done.ask, done.state], [undefined, 'working'])
})

test('ask: parallel prompts queue oldest first, each leaving when its own call ends', () => {
  const ls = { command: 'ls' }, pwd = { command: 'pwd' }
  const p = run([ev('SessionStart'), ev('PermissionRequest', { ...PERM, agent_id: 'a1', tool_input: ls }), ev('PermissionRequest', { ...PERM, agent_id: 'a2', tool_input: pwd })])!
  assert.equal(p.ask?.preview, 'ls')
  assert.equal(p.asks?.length, 2)
  // The lead working on, or another call ending, leaves both.
  assert.equal(step(p, ev('PreToolUse', { tool_name: 'Read', tool_input: {} }), 9)?.ask?.preview, 'ls')
  assert.equal(step(p, ev('PostToolUse', { tool_name: 'Read', tool_input: {} }), 9)?.ask?.preview, 'ls')
  const one = step(p, ev('PostToolUseFailure', { agent_id: 'a1', tool_name: 'Bash', tool_input: ls }), 9)!
  assert.deepEqual([one.ask?.preview, one.asks?.length, one.state], ['pwd', 1, 'needs-you'])
  const none = step(one, ev('PostToolUse', { agent_id: 'a2', tool_name: 'Bash', tool_input: pwd }), 10)!
  assert.deepEqual([none.ask, none.asks, none.state], [undefined, undefined, 'working'])
  assert.equal(step(p, ev('Stop'), 9)?.asks, undefined)
  // Answered from Switchboard: that one goes, the next shows.
  assert.equal(dropAsk(p, p.ask!.id).ask?.preview, 'pwd')
  assert.equal(dropAsk(p, 'gone').ask?.preview, 'ls')
})

test('ask: a question ask ends with its own call', () => {
  const p = run([ev('SessionStart'), ev('PermissionRequest', { ...PERM, agent_id: 'a1' }), ev('PreToolUse', { tool_name: 'AskUserQuestion', tool_use_id: 'toolu_q', tool_input: ASK_INPUT })])!
  assert.deepEqual(p.asks?.map(a => a.kind), ['permission', 'question'])
  const left = step(p, ev('PostToolUse', { agent_id: 'a1', tool_name: 'Bash', tool_input: PERM.tool_input }), 9)!
  assert.deepEqual([left.ask?.id, left.question], ['toolu_q', 'Which color?'])
  assert.equal(step(left, ev('PostToolUse', { tool_name: 'AskUserQuestion', tool_use_id: 'toolu_q', tool_input: ASK_INPUT }), 10)?.ask, undefined)
})

test('ask: option descriptions ride along as details; none at all leaves the field out', () => {
  const p = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'AskUserQuestion', tool_use_id: 'td', tool_input: ASK_INPUT })])!
  assert.deepEqual(p.ask?.questions?.[0].details, ['warm', 'cool'])
  const bare = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'AskUserQuestion', tool_use_id: 'te', tool_input: { questions: [{ question: 'Which?', options: [{ label: 'a' }, { label: 'b' }] }] } })])!
  assert.equal('details' in bare.ask!.questions![0], false)
})

test('ask: one unreadable question drops the buttons for the whole ask', () => {
  const q = ASK_INPUT.questions[0]
  const p = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'AskUserQuestion', tool_use_id: 't9', tool_input: { questions: [q, { question: 'Size?', options: [] }] } })])!
  assert.deepEqual([p.state, p.ask], ['needs-you', undefined])
})

test('ask: tools with their own dialog get no permission buttons', () => {
  const p = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'AskUserQuestion', tool_use_id: 'toolu_1', tool_input: ASK_INPUT }), ev('PermissionRequest', { tool_name: 'AskUserQuestion', tool_input: ASK_INPUT })])!
  assert.deepEqual(p.ask, { id: 'toolu_1', kind: 'question', tool: 'AskUserQuestion', options: [], questions: [{ header: 'Color', question: 'Which color?', options: ['Red', 'Blue'], details: ['warm', 'cool'] }] })
  assert.equal(step(undefined, ev('PermissionRequest', { tool_name: 'ExitPlanMode', tool_input: {} }), 1)?.ask, undefined)
})

test('askKeys: permission options as the terminal takes them', () => {
  const p = run([ev('SessionStart'), ev('PermissionRequest', PERM)])!.ask!
  assert.deepEqual(askKeys(p, [0]), ['1'])
  assert.deepEqual(askKeys(p, [1]), ['2'])
  assert.deepEqual(askKeys(p, [2]), ['\x1b'])
  assert.equal(typeof askKeys(p, [3]), 'string')
  assert.equal(typeof askKeys(p, [0, 1]), 'string')
})

test('askKeys: a select dialog takes its numbered option', () => {
  assert.deepEqual(askKeys({ id: 's', kind: 'select', tool: 'Prompt', options: ['A', 'B'] }, [1]), ['2'])
})

test('SwitchboardWaiting keeps the recovered prompt as an answerable ask', () => {
  const ask = { id: 'screen_prompt', kind: 'select' as const, tool: 'Prompt', preview: 'Choose one?', options: ['A', 'B'] }
  const p = step(undefined, ev('SwitchboardWaiting', { message: 'Waiting for you', recovered_ask: ask }), 1)
  assert.equal(p?.state, 'needs-you')
  assert.equal(p?.ask?.id, ask.id)
  assert.equal(p?.ask?.kind, 'select')
})

test('ExitPlanMode waits for its on-screen choices and Codex Stop ends on a question', () => {
  const plan = step(undefined, ev('PreToolUse', { tool_name: 'ExitPlanMode', tool_use_id: 'plan1' }), 1)
  assert.equal(plan?.state, 'needs-you')
  assert.equal(plan?.ask, undefined)
  assert.equal(plan?.question, 'Plan ready for your approval')
  const sub = run([ev('SessionStart'), ev('PermissionRequest', { ...PERM, agent_id: 'a1' }), ev('PreToolUse', { tool_name: 'ExitPlanMode', tool_use_id: 'plan2' })])!
  assert.equal(sub.state, 'needs-you')
  assert.equal(sub.asks?.length, 1)
  assert.equal(sub.ask?.sub, true)
  const after = step(sub, ev('PostToolUse', { agent_id: 'a1', tool_name: 'Bash', tool_input: PERM.tool_input }), 3)!
  assert.equal(after.state, 'needs-you')
  assert.equal(after.ask, undefined)
  assert.equal(after.question, 'Plan ready for your approval')
  const approved = step(after, ev('PostToolUse', { tool_name: 'ExitPlanMode', tool_use_id: 'plan2' }), 4)!
  assert.equal(approved.state, 'working')
  // A subagent prompt answered after the plan was: no stale plan card.
  const again = step(approved, ev('PermissionRequest', { ...PERM, agent_id: 'a1' }), 5)!
  assert.equal(step(again, ev('PostToolUse', { agent_id: 'a1', tool_name: 'Bash', tool_input: PERM.tool_input }), 6)?.state, 'working')
  const rejected = step(sub, ev('PostToolUseFailure', { tool_name: 'ExitPlanMode', tool_use_id: 'plan2' }), 4)!
  assert.equal(step(rejected, ev('PostToolUse', { agent_id: 'a1', tool_name: 'Bash', tool_input: PERM.tool_input }), 6)?.state, 'working')
  const codex = step(undefined, { ...ev('Stop', { last_assistant_message: 'Should I continue?' }), ai: 'codex' }, 2)
  assert.equal(codex?.state, 'needs-you')
  assert.equal(codex?.question, 'Should I continue?')
})

const PLAN = '# Add a bell\n\n1. Draw the icon\n2. Wire the count'
test('a plan approval carries its plan until it is answered', () => {
  const p = step(undefined, ev('PreToolUse', { tool_name: 'ExitPlanMode', tool_use_id: 'plan1', tool_input: { plan: PLAN } }), 1)!
  assert.equal(p.planText, PLAN)
  const choices = { id: 'screen_1', kind: 'select', tool: 'Plan approval', preview: 'Would you like to proceed?', options: ['Yes', 'No'] }
  const asked = step(p, ev('SwitchboardWaiting', { message: 'Waiting for you', recovered_ask: choices }), 2)!
  assert.equal(asked.ask?.id, 'screen_1')
  assert.equal(asked.planText, PLAN)
  assert.equal(step(asked, ev('PostToolUse', { tool_name: 'ExitPlanMode', tool_use_id: 'plan1' }), 3)?.planText, undefined)
  assert.equal(step(asked, ev('UserPromptSubmit', { prompt: 'Change step 2' }), 3)?.planText, undefined)
  // The hook was missed: the plan comes with the choices, from the transcript.
  assert.equal(step(undefined, ev('SwitchboardWaiting', { message: 'Waiting for you', recovered_ask: choices, plan: PLAN }), 1)?.planText, PLAN)
})

test('a plan waits behind a subagent prompt and keeps its text', () => {
  const sub = run([ev('SessionStart'), ev('PermissionRequest', { ...PERM, agent_id: 'a1' }), ev('PreToolUse', { tool_name: 'ExitPlanMode', tool_use_id: 'plan2', tool_input: { plan: PLAN } })])!
  assert.equal(sub.ask?.sub, true)
  const after = step(sub, ev('PostToolUse', { agent_id: 'a1', tool_name: 'Bash', tool_input: PERM.tool_input }), 3)!
  assert.equal(after.question, 'Plan ready for your approval')
  assert.equal(after.planText, PLAN)
})

test('a plan loses its keys, and a long one is cut at a line and says so', () => {
  const key = `gh${'p'}_${'a1'.repeat(18)}`
  const text = (plan: unknown) => step(undefined, ev('PreToolUse', { tool_name: 'ExitPlanMode', tool_use_id: 'p', tool_input: { plan } }), 1)?.planText
  assert.equal(text(`Use ${key} here`), 'Use [removed] here')
  assert.equal(text(undefined), undefined)
  const long = text(Array.from({ length: 900 }, (_, i) => `- step ${i} of the plan`).join('\n'))!
  assert.ok(long.length < 8200)
  assert.match(long, /\n- step \d+ of the plan\n\nThe rest of the plan is in the chat's terminal\.$/)
  // One long paragraph is cut in it, not thrown away.
  assert.ok(text(`# Plan\n\n${'word '.repeat(4000)}`)!.length > 7000)
  const code = text(`\`\`\`\n${'x = 1\n'.repeat(3000)}\`\`\``)!
  assert.equal(code.match(/^\`\`\`/gm)?.length, 2)
})

test('a Codex turn that ends on a plan waits on you, until the next prompt', () => {
  const p = step(undefined, { ...ev('Stop', { last_assistant_message: 'Here is what I would do.', turn_id: 't1', codex_plan: PLAN }), ai: 'codex' }, 2)!
  assert.deepEqual([p.state, p.question, p.planText], ['needs-you', 'Plan ready for your approval', PLAN])
  assert.equal(step(p, ev('UserPromptSubmit', { prompt: 'Implement the plan.' }), 3)?.planText, undefined)
})

test('hub-answer: one option index per question', () => {
  assert.equal(commandProblem({ type: 'hub-answer', sessionId: 's', askId: 'a', choice: [0] }), undefined)
  for (const choice of [[], [-1], [1.5], ['1'], [0, 0, 0, 0, 0], 0]) assert.match(commandProblem({ type: 'hub-answer', sessionId: 's', askId: 'a', choice }) ?? '', /choice/)
})

test('askKeys: questions take one number each, and several end on Submit', () => {
  const one = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'AskUserQuestion', tool_use_id: 't1', tool_input: ASK_INPUT })])!.ask!
  assert.deepEqual(askKeys(one, [1]), ['2'])
  const q = ASK_INPUT.questions[0]
  const two = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'AskUserQuestion', tool_use_id: 't2', tool_input: { questions: [q, { ...q, question: 'Size?' }] } })])!.ask!
  assert.deepEqual(askKeys(two, [1, 0]), ['2', '1', '1'])
  assert.equal(typeof askKeys(two, [0]), 'string')
  assert.equal(typeof askKeys(two, [0, 2]), 'string')
})

// Checked against claude 2.1.314 in tmux: a number toggles a multiSelect option without moving the cursor,
// Down walks to Type something (typing ticks it) and then Next/Submit, Enter presses it.
const D = '\x1b[B'
const ask = (questions: object[]) => run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'AskUserQuestion', tool_use_id: 'tq', tool_input: { questions } })])!.ask!
const three = (multiSelect: boolean) => ({ question: 'Which?', multiSelect, options: [{ label: 'a' }, { label: 'b' }, { label: 'c' }] })

test('askKeys: a multiSelect question toggles by number, walks to Next and ends on Submit', () => {
  const m = ask([three(true)])
  assert.deepEqual(askKeys(m, [[1, 2]]), ['2', '3', D, D, D, D, '\r', '1'])
  assert.deepEqual(askKeys(m, [0]), ['1', D, D, D, D, '\r', '1'])
  assert.equal(typeof askKeys(m, [[]]), 'string')
  assert.equal(typeof askKeys(m, [[3]]), 'string')
  assert.equal(typeof askKeys(m, [[1, 1]]), 'string')
})

test('askKeys: single then multi, multi then single', () => {
  assert.deepEqual(askKeys(ask([three(false), three(true)]), [2, [0]]), ['3', '1', D, D, D, D, '\r', '1'])
  assert.deepEqual(askKeys(ask([three(true), three(false)]), [[0, 2], 1]), ['1', '3', D, D, D, D, '\r', '2', '1'])
})

test('askKeys: Other types its text in place of an option', () => {
  assert.deepEqual(askKeys(ask([three(false)]), [{ other: 'Wed 5pm' }]), ['4', 'Wed 5pm', '\r'])
  assert.deepEqual(askKeys(ask([three(false), three(false)]), [{ other: 'x' }, 0]), ['4', 'x', '\r', '1', '1'])
  assert.deepEqual(askKeys(ask([three(true)]), [{ picks: [0], other: 'zed' }]), ['1', D, D, D, 'zed', D, '\r', '1'])
  assert.deepEqual(askKeys(ask([three(true)]), [{ other: 'zed' }]), [D, D, D, 'zed', D, '\r', '1'])
  assert.equal(typeof askKeys(ask([three(false)]), [{ picks: [0], other: 'x' }]), 'string')
  assert.equal(typeof askKeys(ask([three(false)]), [{ other: '  ' }]), 'string')
})

test('askKeys: Other text loses control characters, newlines and escapes, and is cut short', () => {
  const one = ask([three(false)])
  assert.deepEqual(askKeys(one, [{ other: 'a\x1b[2J\nb\r\x9b31m\tc\u2028d\x07' }]), ['4', 'a [2J b 31m c d', '\r'])
  const long = askKeys(one, [{ other: 'x'.repeat(500) }]) as string[]
  assert.equal(long[1], 'x'.repeat(OTHER_MAX))
  assert.equal(otherText('\x1b\x1b'), '')
  assert.equal(otherText('a'.repeat(OTHER_MAX - 1) + '\u{1F600}b'), 'a'.repeat(OTHER_MAX - 1) + '\u{1F600}')
})

test('askKeys: permission prompts take no Other text', () => {
  const p = run([ev('SessionStart'), ev('PermissionRequest', PERM)])!.ask!
  assert.equal(typeof askKeys(p, [{ other: 'x' }]), 'string')
  assert.equal(typeof askKeys(p, [[0]]), 'string')
})

test('hub-answer: Other text and multiSelect picks pass, anything else is refused', () => {
  for (const choice of [[[0, 2]], [{ other: 'x' }], [{ picks: [1], other: 'x' }], [0, { other: 'y' }]]) assert.equal(commandProblem({ type: 'hub-answer', sessionId: 's', askId: 'a', choice }), undefined)
  for (const choice of [[{}], [{ other: 3 }], [{ other: 'x'.repeat(501) }], [{ picks: [-1], other: 'x' }], [{ picks: 'a', other: 'x' }], [null]]) assert.match(commandProblem({ type: 'hub-answer', sessionId: 's', askId: 'a', choice }) ?? '', /choice/)
})

const COMMIT = { last_assistant_message: 'All set.\n\nCommit message:\n```\nfix: x\n```' }

test('finish: a commit block with a background subagent running stays wrapping up past its SubagentStop; the lead\'s next Stop decides', () => {
  const p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e1' }), ev('Stop', COMMIT)])!
  assert.equal(p.state, 'working')
  assert.equal(p.waiting, true)
  assert.equal(p.commit, 'fix: x')
  assert.equal(p.finishedAt, undefined)
  const after = step(p, ev('SubagentStop', { agent_type: 'engineer', agent_id: 'e1' }), 9000)!
  assert.deepEqual([after.state, after.waiting, after.running, after.finishedAt], ['working', true, undefined, undefined])
  // The lead answers the notification: its own message decides.
  const done = step(after, ev('Stop', COMMIT), 9500)!
  assert.deepEqual([done.state, done.finishedAt, done.waiting], ['done', 9500, undefined])
  assert.equal(step(after, ev('Stop', { last_assistant_message: 'Engineer is back, one more fix needed.' }), 9500)!.state, 'idle')
})

test('finish: wrapping up with nothing left running and no lead Stop settles idle at the cap', () => {
  const p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e1' }), ev('Stop', COMMIT), ev('SubagentStop', { agent_type: 'engineer', agent_id: 'e1' })])!
  assert.equal(settle(p, p.at + 1000).state, 'working')
  assert.equal(settle(p, p.at + RUNNING_CAP_MS).state, 'idle')
})

test('finish: no block this turn, the last subagent stopping is idle, not Done', () => {
  const p = run([ev('SessionStart'), ev('Stop', COMMIT), ev('UserPromptSubmit'), ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), ev('Stop', { last_assistant_message: 'qa is checking' })])!
  assert.equal(p.state, 'working')
  assert.equal(step(p, ev('SubagentStop', { agent_type: 'qa', agent_id: 'q1' }), 9000)!.state, 'idle')
})

test('finish: an old commit block carried into a new Stop with no block is not Done', () => {
  const p = run([ev('SessionStart'), ev('Stop', COMMIT), ev('UserPromptSubmit'), ev('Stop', { last_assistant_message: 'Answered.' })])!
  assert.equal(p.state, 'idle')
  assert.equal(p.commit, 'fix: x')
})

test('finish: open tasks with a commit block is idle', () => {
  const p = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'TaskCreate', tool_input: { subject: 'A' } }), ev('PreToolUse', { tool_name: 'TaskCreate', tool_input: { subject: 'B' } }), ev('PreToolUse', { tool_name: 'TaskUpdate', tool_input: { taskId: '1', status: 'completed' } }), ev('Stop', COMMIT)])!
  assert.equal(p.state, 'idle')
  assert.equal(p.tasks.filter(t => t.status !== 'completed').length, 1)
})

// Recorded from claude 2.1.312, trimmed: a Bash with run_in_background, then its task-notification in the transcript.
const BG_POST = {
  hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'toolu_01AoVrFSc66BD5YHtMHRjmbx',
  tool_input: { command: 'until ...; do sleep 2; done', description: 'Wait until both windows reload onto the new version', run_in_background: true },
  tool_response: { stdout: '', stderr: '', interrupted: false, isImage: false, noOutputExpected: false, backgroundTaskId: 'bo727da6e' },
}
const NOTE = '{"type":"queue-operation","operation":"enqueue","content":"<task-notification>\\n<task-id>bo727da6e</task-id>\\n<tool-use-id>toolu_01AoVrFSc66BD5YHtMHRjmbx</tool-use-id>\\n<output-file>/tmp/x.output</output-file>\\n<status>completed</status>\\n<summary>Background command done</summary>\\n</task-notification>"}'

test('finishedJobs: tool use ids of task notifications with an end status', () => {
  const killed = NOTE.replace('toolu_01AoVrFSc66BD5YHtMHRjmbx', 'toolu_k').replace('completed', 'killed')
  const update = NOTE.replace('toolu_01AoVrFSc66BD5YHtMHRjmbx', 'toolu_m').replace('<status>completed</status>', '<event>line</event>')
  assert.deepEqual(finishedJobs([NOTE, killed, update].join('\n')), ['toolu_01AoVrFSc66BD5YHtMHRjmbx', 'toolu_k'])
})

test('jobs: a background Bash keeps the chat wrapping up until its notification, then Done', () => {
  const p = run([ev('SessionStart'), ev('PostToolUse', BG_POST), ev('Stop', COMMIT)])!
  assert.deepEqual(p.jobs, [{ id: 'toolu_01AoVrFSc66BD5YHtMHRjmbx', label: 'Wait until both windows reload onto the new version', task: 'bo727da6e', command: 'until ...; do sleep 2; done', startedAt: 1001 }])
  assert.equal(p.state, 'working')
  assert.equal(p.waiting, true)
  // The notification starts a lead turn; its Stop carries what the transcript says finished.
  const done = step(p, ev('Stop', { ...COMMIT, bg_finished: ['toolu_01AoVrFSc66BD5YHtMHRjmbx'] }), 9000)!
  assert.equal(done.state, 'done')
  assert.equal(done.jobs, undefined)
  assert.equal(done.finishedAt, 9000)
})

test('jobs: a Monitor counts; a foreground Bash and a subagent\'s background Bash do not', () => {
  const p = run([
    ev('SessionStart'),
    ev('PostToolUse', { tool_name: 'Monitor', tool_use_id: 't1', tool_input: { command: 'tail -f x', description: 'watch the log' }, tool_response: {} }),
    ev('PostToolUse', { tool_name: 'Bash', tool_use_id: 't2', tool_input: { command: 'ls' }, tool_response: { stdout: 'a' } }),
    ev('PostToolUse', { ...BG_POST, tool_use_id: 't3', agent_id: 'e1' }),
  ])!
  assert.deepEqual(p.jobs?.map(j => [j.id, j.label]), [['t1', 'watch the log']])
})

test('jobs: one with no notification drops at the cap', () => {
  let p = step(undefined, ev('SessionStart'), 0)
  p = step(p, { ...ev('PostToolUse', BG_POST) }, 0)
  p = step(p, ev('Stop', COMMIT), 1000)
  assert.equal(p?.state, 'working')
  p = step(p, ev('UserPromptSubmit'), RUNNING_CAP_MS + 1)
  p = step(p, ev('Stop', COMMIT), RUNNING_CAP_MS + 2)
  assert.equal(p?.state, 'done')
  assert.equal(p?.jobs, undefined)
})

test('jobs: settle drops jobs too, and a resume clears them', () => {
  const p = run([ev('SessionStart'), ev('PostToolUse', BG_POST), ev('Stop', COMMIT)])!
  const s = settle(p, 1002 + RUNNING_CAP_MS)
  assert.deepEqual([s.state, s.jobs, s.waiting], ['idle', undefined, undefined])
  assert.equal(step(p, ev('SessionStart', { source: 'resume' }), 5000)?.jobs, undefined)
})

test('hub.hook reads finished jobs from the transcript on Stop', async () => {
  const fs = await import('fs'), os = await import('os'), path = await import('path')
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-')), 't.jsonl')
  fs.writeFileSync(file, '')
  const h = new HubService()
  h.hook(ev('SessionStart'), 1)
  h.hook(ev('PostToolUse', BG_POST), 2)
  h.hook(ev('Stop', { ...COMMIT, transcript_path: file }), 3)
  assert.equal(h.get().progress[0].state, 'working')
  fs.writeFileSync(file, NOTE + '\n')
  const c = h.hook(ev('Stop', { ...COMMIT, transcript_path: file }), 4)
  assert.equal(c?.to.state, 'done')
})

test('notify: Done shows once on the real transition, not while wrapping up', () => {
  const p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e1' }), ev('Stop', COMMIT)])!
  assert.equal(notifyStep(undefined, p).show, false)
  const back = step(p, ev('SubagentStop', { agent_type: 'engineer', agent_id: 'e1' }), 9000)!
  assert.equal(notifyStep(undefined, back).show, false)
  const done = step(back, ev('Stop', COMMIT), 9500)!
  const n = notifyStep(undefined, done)
  assert.equal(n.show, true)
  assert.equal(notifyStep(n.key, step(done, ev('Notification', { notification_type: 'idle_prompt' }), 9500)!).show, false)
})

// Recorded from claude 2.1.312 (Armasu 34d9633a): a TaskStop on a background subagent sends no SubagentStop.
test('roles: the lead stopping a subagent with TaskStop ends it', () => {
  const stop = { tool_name: 'TaskStop', tool_input: { task_id: 'a411c83c8fda46cd7' }, tool_response: { message: 'Successfully stopped task: a411c83c8fda46cd7 (Fix remaining risks and browser QA)', task_id: 'a411c83c8fda46cd7' } }
  const p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'engineer', agent_id: 'a411c83c8fda46cd7' }), ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), ev('PostToolUse', stop)])!
  assert.deepEqual(p.running, ['q1'])
  assert.deepEqual(p.roles.map(r => [r.id, r.state]), [['a411c83c8fda46cd7', 'done'], ['q1', 'active']])
  // A failed stop or a subagent's own TaskStop leaves it running.
  const q = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e1' }), ev('PostToolUseFailure', { ...stop, tool_input: { task_id: 'e1' } }), ev('PostToolUse', { ...stop, tool_input: { task_id: 'e1' }, agent_id: 'q1' })])!
  assert.deepEqual(q.running, ['e1'])
})

// Recorded from claude 2.1.332: web-fetch sends no SubagentStart or SubagentStop, only its own calls and the Agent result.
const FETCH = ev('PreToolUse', { tool_name: 'WebFetch', agent_id: 'w1', agent_type: 'web-fetch' })
const FETCHED = { tool_name: 'Agent', tool_input: { subagent_type: 'web-fetch' }, tool_response: { status: 'completed', agentId: 'w1', agentType: 'web-fetch' } }
test('roles: a foreground agent ends when its call returns, with no SubagentStop', () => {
  const start = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), FETCH])!
  assert.deepEqual(start.running, ['q1', 'w1'])
  const p = step(start, ev('PostToolUse', FETCHED), 2000)!
  assert.deepEqual(p.running, ['q1'])
  assert.deepEqual(p.roles.map(r => [r.id, r.state, r.at]), [['q1', 'active', undefined], ['w1', 'done', 2000]])
  // Spawned by a subagent, the result arrives as that subagent's call.
  assert.deepEqual(step(start, ev('PostToolUse', { ...FETCHED, agent_id: 'q1', agent_type: 'qa' }), 2000)!.running, ['q1'])
  // The old name of the tool.
  assert.deepEqual(step(start, ev('PostToolUse', { ...FETCHED, tool_name: 'Task' }), 2000)!.running, ['q1'])
  // A background launch or a failed call says nothing about its end, and another tool's result is no agent's.
  for (const e of [ev('PostToolUse', { ...FETCHED, tool_response: { status: 'async_launched', agentId: 'w1' } }), ev('PostToolUseFailure', FETCHED), ev('PostToolUse', { ...FETCHED, tool_name: 'mcp__x__run' }), ev('PostToolUse', { ...FETCHED, tool_response: 'done' })])
    assert.deepEqual(step(start, e, 2000)!.running, ['q1', 'w1'])
})

test('finish: a chat whose only agent was a foreground web-fetch settles at its Stop', () => {
  const p = run([ev('SessionStart'), FETCH, ev('PostToolUse', FETCHED), ev('Stop', COMMIT)])!
  assert.deepEqual([p.state, p.running, p.waiting], ['done', undefined, undefined])
})

test('roles: a resumed agent runs again, until a SendMessage that waited for it hands its report back', () => {
  const ended = run([ev('SessionStart'), FETCH, ev('PostToolUse', FETCHED)])!
  // Its own late hook does not bring it back.
  assert.equal(step(ended, FETCH, 3000)!.running, undefined)
  const back = step(ended, FETCH, 9000)!
  assert.deepEqual([back.running, back.roles[0].state], [['w1'], 'active'])
  const send = { tool_name: 'SendMessage', tool_input: { to: 'fetcher' }, tool_response: { success: true, inlineHandback: { content: [] }, pin: { id: 'w1', name: 'fetcher' } } }
  const over = step(back, ev('PostToolUse', send), 10000)!
  assert.deepEqual([over.running, over.roles[0].state], [undefined, 'done'])
  // A background resume answers at once and runs on; its SubagentStart already came.
  const bg = step(ended, ev('SubagentStart', { agent_type: 'qa', agent_id: 'w1' }), 9000)
  assert.deepEqual(step(bg, ev('PostToolUse', { ...send, tool_response: { success: true, resumedAgentId: 'w1', pin: { id: 'w1' } } }), 9100)!.running, ['w1'])
})

// Recorded from claude 2.1.312: TaskStop names a shell by its backgroundTaskId, and a stopped shell writes no notification.
test('jobs: the lead stopping a background Bash with TaskStop ends it', () => {
  const stop = { tool_name: 'TaskStop', tool_input: { task_id: 'bo727da6e' }, tool_response: { message: 'Successfully stopped task: bo727da6e (until ...)', task_id: 'bo727da6e', task_type: 'local_bash' } }
  const p = run([ev('SessionStart'), ev('PostToolUse', BG_POST), ev('PostToolUse', stop), ev('Stop', COMMIT)])!
  assert.equal(p.jobs, undefined)
  assert.equal(p.state, 'done')
})

test('subJobs: a subagent\'s background Bash is kept apart, never holding the chat, until its transcript says it ended', () => {
  const p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e1' }), ev('PostToolUse', { ...BG_POST, agent_id: 'e1', agent_type: 'engineer' })])!
  assert.deepEqual(p.subJobs?.map(j => [j.id, j.agent, j.task]), [['toolu_01AoVrFSc66BD5YHtMHRjmbx', 'e1', 'bo727da6e']])
  assert.equal(p.jobs, undefined)
  // Its SubagentStop leaves an unfinished one: it outlives the agent.
  const kept = step(p, ev('SubagentStop', { agent_type: 'engineer', agent_id: 'e1' }), 5000)!
  assert.equal(kept.subJobs?.length, 1)
  const done = step(p, ev('SubagentStop', { agent_type: 'engineer', agent_id: 'e1', bg_finished: ['toolu_01AoVrFSc66BD5YHtMHRjmbx'] }), 5000)!
  assert.equal(done.subJobs, undefined)
  // Its own TaskStop ends it too.
  const stopped = step(p, ev('PostToolUse', { tool_name: 'TaskStop', agent_id: 'e1', tool_input: { task_id: 'bo727da6e' }, tool_response: {} }), 5000)!
  assert.equal(stopped.subJobs, undefined)
  // Stopping the chat ends its subagents, so their jobs go too.
  assert.equal(step(p, ev('SwitchboardStopped'), 5000)!.subJobs, undefined)
  // So does the lead's Stop when its transcript says it ended.
  const led = step(p, ev('Stop', { ...COMMIT, bg_finished: ['toolu_01AoVrFSc66BD5YHtMHRjmbx'] }), 5000)!
  assert.equal(led.subJobs, undefined)
})

test('hub.hook reads finished subagent jobs from the agent transcript on SubagentStop', async () => {
  const fs = await import('fs'), os = await import('os'), path = await import('path')
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-')), 'agent-e1.jsonl')
  fs.writeFileSync(file, NOTE + '\n')
  const h = new HubService()
  h.hook(ev('SessionStart'), 1)
  h.hook(ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e1' }), 2)
  h.hook(ev('PostToolUse', { ...BG_POST, agent_id: 'e1', agent_type: 'engineer' }), 3)
  h.hook(ev('SubagentStop', { agent_type: 'engineer', agent_id: 'e1', agent_transcript_path: file }), 4)
  assert.equal(h.get().progress[0].subJobs, undefined)
})

test('hub.hook reads the lead transcript on a Stop with only subagent jobs pending', async () => {
  const fs = await import('fs'), os = await import('os'), path = await import('path')
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sb-')), 'lead.jsonl')
  fs.writeFileSync(file, NOTE + '\n')
  const h = new HubService()
  h.hook(ev('SessionStart'), 1)
  h.hook(ev('SubagentStart', { agent_type: 'engineer', agent_id: 'e1' }), 2)
  h.hook(ev('PostToolUse', { ...BG_POST, agent_id: 'e1', agent_type: 'engineer' }), 3)
  h.hook(ev('SubagentStop', { agent_type: 'engineer', agent_id: 'e1' }), 4)
  assert.equal(h.get().progress[0].subJobs?.length, 1)
  h.hook(ev('Stop', { ...COMMIT, transcript_path: file }), 5)
  assert.equal(h.get().progress[0].subJobs, undefined)
  fs.rmSync(path.dirname(file), { recursive: true, force: true })
})

const LIMIT = { error: 'rate_limit', error_details: '429 Too Many Requests', last_assistant_message: 'API Error: Rate limit reached' }

test('StopFailure on a usage limit ends the turn on needs-you, marked limited', () => {
  const p = run([ev('SessionStart'), ev('SubagentStart', { agent_type: 'qa', agent_id: 'q1' }), ev('PermissionRequest', PERM), ev('StopFailure', LIMIT)])!
  assert.equal(p.state, 'needs-you')
  assert.match(p.question!, /Paused: usage limit\. It continues by itself after the limit resets\./)
  assert.deepEqual(p.limited, { at: 1003, error: 'rate_limit' })
  assert.equal(p.ask, undefined)
  assert.equal(p.roles[0].state, 'active', 'a background subagent still runs')
})

test('StopFailure on another API error says which, and a subagent one changes nothing', () => {
  const p = run([ev('SessionStart'), ev('StopFailure', { error: 'server_error', last_assistant_message: 'API Error: 500' })])!
  assert.equal(p.question, 'API error (server_error): API Error: 500')
  assert.equal(p.limited, undefined)
  const s = run([ev('SessionStart'), ev('StopFailure', { ...LIMIT, agent_id: 'a1' })])!
  assert.equal(s.state, 'working')
  assert.equal(s.limited, undefined)
})

test('limited stays through a prompt that fails again; real progress clears it', () => {
  const hit = run([ev('SessionStart'), ev('StopFailure', LIMIT)])!
  const sent = step(hit, ev('UserPromptSubmit'), 2000)!
  assert.equal(sent.state, 'needs-you')
  assert.ok(sent.limited)
  assert.equal(step(sent, ev('StopFailure', LIMIT), 2001)!.state, 'needs-you')
  assert.equal(step(sent, ev('PreToolUse', { tool_name: 'Read', tool_input: {} }), 2001)!.limited, undefined)
  assert.equal(step(sent, ev('Stop', { last_assistant_message: 'ok' }), 2001)!.limited, undefined)
})

test('notifyStep: a limit warns once while it lasts, and again after recovery', () => {
  let key: string | undefined
  const shown: number[] = []
  let p: ReturnType<typeof step>
  const fire = (e: Record<string, unknown>, at: number) => { p = step(p, e, at); const n = notifyStep(key, p!); key = n.key; if (n.show) shown.push(at) }
  fire(ev('SessionStart'), 1)
  fire(ev('StopFailure', LIMIT), 2)
  fire(ev('UserPromptSubmit'), 3)
  fire(ev('StopFailure', LIMIT), 4)
  fire(ev('UserPromptSubmit'), 5)
  fire(ev('PreToolUse', { tool_name: 'Read', tool_input: {} }), 6)
  fire(ev('StopFailure', LIMIT), 7)
  assert.deepEqual(shown, [2, 7])
})

const STANDUP = 'Fixed it.\n\n**Done**\n- Wrote the **failing** test\n- Fixed the parser\n\n**Left**\n1. Ship the vsix\n2) Update docs\n\n**Risks**\n- none\n\nCommit message:\n```\nfix: x\n```'

test('standup: Done and Left items from bold lines, headings or labels; an empty Left is none', () => {
  assert.deepEqual(standup(STANDUP), { done: ['Wrote the failing test', 'Fixed the parser'], left: ['Ship the vsix', 'Update docs'] })
  assert.deepEqual(standup('## Done\n- A\n* B\n\n## Left\n- Nothing.\n\n## Risks\n- C'), { done: ['A', 'B'], left: [] })
  assert.deepEqual(standup('Done:\n- A\nLeft: none\nRisks: none'), { done: ['A'], left: [] })
  assert.deepEqual(standup('**Done:** the build\n**Left:** no open items'), { done: ['the build'], left: [] })
  assert.deepEqual(standup('Left:\n- Ship it\n\nCommit message:\n```\nfix\n```'), { done: [], left: ['Ship it'] })
  assert.equal(standup('Done fixing it. Left the docs alone.'), undefined)
  assert.equal(standup(''), undefined)
  const many = standup(`**Done**\n${Array.from({ length: 20 }, () => `- ${'x'.repeat(300)}`).join('\n')}`)!
  assert.equal(many.done.length, 12)
  assert.equal(many.done[0].length <= 2000, true)
})

test('Left skips empty status lines and keeps work starting with None or Nothing', () => {
  const rows: [string, boolean][] = [
    ['None for this chat. All 42 tests pass.', false],
    ['Nothing left, all checks green.', false],
    ['None.', false],
    ['(none)', false],
    ['Nothing left.', false],
    ['Nothing left to do.', false],
    ['None for this chat', false],
    ['None, all tests passed.', false],
    ['NONE. All checks are green.', false],
    ['Nothing remaining. Tests pass.', false],
    ['Nothing to do here.', false],
    ['No open items.', false],
    ['None of the phone checks ran yet', true],
    ['Nothing works offline', true],
    ['None of the tests pass.', true],
    ['Nothing left except the phone checks.', true],
    ['None for this chat. Fix the flaky test.', true],
    ['Nothing left, but check the build.', true],
    ['Nothing in the queue starts', true],
    ['None yet, rerun tests.', true],
    ['Nothing left to do until the merge.', true],
    ['None. All tests fail.', true],
    ['Check the phone layout', true],
  ]
  for (const [line, keep] of rows) assert.deepEqual(standup('Left: ' + line)?.left, keep ? [line] : [], line)
  assert.deepEqual(standup('Left:\n- Nothing left.\n- Run QA')?.left, ['Run QA'])
})

test('standup: a For you section holds the user\'s own steps; Left (needs you) and Left for you are too', () => {
  const want = { done: ['A'], left: ['B'], you: ['Reload the window'] }
  for (const h of ['## For you', '**For you**', 'For you:', '**Needs you**', '### Your steps', 'You:']) assert.deepEqual(standup(`**Done**\n- A\n\n${h}\n- Reload the window\n\n**Left**\n- B`), want, h)
  assert.deepEqual(standup('- **Done:** A\n- **For you:** Reload the window\n- **Left:** B'), want)
  assert.deepEqual(standup('**Done:** A\n**For you:** Reload the window\n**Left:** B'), want)
  assert.deepEqual(standup('- Done: A\n- For you: Reload the window\n- Left: B'), want)
  for (const h of ['**Left (needs you)**', 'Left for you:', '## Left for you']) assert.deepEqual(standup(`**Done**\n- A\n\n${h}\n- B`), { done: ['A'], left: [], you: ['B'] }, h)
  assert.deepEqual(standup('- **Left for you:** B\n- **Left (needs you):** C'), { done: [], left: [], you: ['B', 'C'] })
  for (const none of ['- None needed.', '- Nothing for you this time.', '- Nothing, it is all automated.', '- No manual steps.']) assert.deepEqual(standup(`**Done**\n- A\n\n**For you**\n${none}`), { done: ['A'], left: [] }, none)
  assert.deepEqual(standup('**Done**\n- A\n\n**For you**\n- None needed.\n- Nothing else.'), { done: ['A'], left: [] })
  assert.deepEqual(standup('**Done**\n- A\n\n**For you**\n- None of the tests run in CI; run pnpm test locally'), { done: ['A'], left: [], you: ['None of the tests run in CI; run pnpm test locally'] })
  // Prose that happens to open with the label is no standup.
  assert.equal(standup('Shipped. The cache is warm.\nFor you: nothing to do, it is live.'), undefined)
  assert.equal(standup('You: rename the button to Save.\nMe: done.'), undefined)
  assert.deepEqual(standup('**Done**\n- A\n\n**For you**\n- none\n\n**Left**\n- B'), { done: ['A'], left: ['B'] })
  assert.deepEqual(standup('**For you**\n- Sign in'), { done: [], left: [], you: ['Sign in'] })
  assert.equal(doneText({ ...run([ev('SessionStart'), ev('Stop', { last_assistant_message: '**Done**\n- A\n\n**For you**\n- Reload\n\n**Left**\n- B' })])!, tasks: [] }), 'finished, 1 suggested for the to-do, 1 for you')
})

test('Stop keeps the standup: Left items go to the to-do, so a done chat with only Left is finished', () => {
  const tasks = [ev('PreToolUse', { tool_name: 'TaskCreate', tool_input: { subject: 'a' } }), ev('PreToolUse', { tool_name: 'TaskUpdate', tool_input: { taskId: '1', status: 'completed' } })]
  const almost = run([ev('SessionStart'), ...tasks, ev('Stop', { last_assistant_message: STANDUP })])!
  assert.equal(almost.state, 'done')
  assert.deepEqual(almost.report?.left, ['Ship the vsix', 'Update docs'])
  const done = run([ev('SessionStart'), ...tasks, ev('Stop', { last_assistant_message: STANDUP.replace(/\*\*Left\*\*\n1\. Ship the vsix\n2\) Update docs/, '**Left**\n- none') })])!
  assert.deepEqual(done.report?.left, [])
  assert.equal(almostDone(almost), false)
  assert.equal(doneText(almost), 'finished, all 1 task done, 2 suggested for the to-do')
  assert.equal(doneText(done), 'finished, all 1 task done')
  assert.equal(doneText({ ...done, tasks: [] }), 'finished')
  assert.equal(run([ev('SessionStart'), ...tasks, ev('Stop', { last_assistant_message: 'Done.' })])!.report, undefined)
})

test('Stop: a standup with Done items finishes a chat that had nothing to commit; prose alone stays idle', () => {
  const said = (m: string) => run([ev('SessionStart'), ev('Stop', { last_assistant_message: m })])!
  assert.equal(said('Nothing to change.\n\n**Standup**\n- **Done:** checked the README\n- **Left:** nothing.').state, 'done')
  assert.equal(almostDone(said('**Done:** looked\n**Left:** reload VS Code')), false)
  assert.equal(said('I looked at it.').state, 'idle')
  assert.equal(said('**Left:** reload VS Code').state, 'idle')
})

test('asked: Kenneth\'s own prompts, newest 8, cut short; not mod, notification, reminder or subagent ones; reset on a new chat only', () => {
  const say = (prompt: string, extra = {}) => ev('UserPromptSubmit', { prompt, ...extra })
  const p = run([
    ev('SessionStart'), say('fix the login'), say('Switchboard: the usage limit reset.'), say('<task-notification>x</task-notification>'),
    say('<system-reminder>only this</system-reminder>\n'), say('sub work', { agent_id: 'a1' }), say(`${'y'.repeat(300)}`),
  ])!
  assert.deepEqual(p.asked?.map(a => a.slice(0, 12)), ['fix the logi', 'yyyyyyyyyyyy'])
  assert.equal(p.asked![1].length, 200)
  const lots = run([ev('SessionStart'), ...Array.from({ length: 10 }, (_, i) => say(`ask ${i}`))])!
  assert.deepEqual(lots.asked, ['ask 2', 'ask 3', 'ask 4', 'ask 5', 'ask 6', 'ask 7', 'ask 8', 'ask 9'])
  assert.deepEqual(step(p, ev('SessionStart', { source: 'compact' }), 9000)?.asked, p.asked)
  assert.equal(step(p, ev('SessionStart', { source: 'clear' }), 9000)?.asked, undefined)
})

test('standup: sub-headings, prose openers, real "Nothing" items, wrapped bullets', () => {
  const msg = [
    '**Done**', '- A', '1. B', '', '**Left**', '- C wraps', '  onto a second line', '', '**Left (needs you)**', '- D',
    '**Left for you:**', '- E', '', '**Risks**', '- R', '', 'Commit message:', '```', '- not an item', '```',
  ].join('\n')
  assert.deepEqual(standup(msg), { done: ['A', 'B'], left: ['C wraps onto a second line'], you: ['D', 'E'] })
  assert.equal(standup('**Done.** The retries now survive a reload.'), undefined)
  assert.deepEqual(standup('**Left**\n- Nothing blocks shipping, but the legend needs teal')?.left, ['Nothing blocks shipping, but the legend needs teal'])
  assert.deepEqual(standup('**Done**\n- A\n\n**Left**\n- None.')?.left, [])
  assert.deepEqual(standup('Done: shipped it\nLeft: none'), { done: ['shipped it'], left: [] })
  assert.deepEqual(standup('**Left:** reload VS Code'), { done: [], left: ['reload VS Code'] })
  assert.deepEqual(standup('**Standup**\n- **Done:** checked it\n- **Left:** nothing.\n- **Risks:** none'), { done: ['checked it'], left: [] })
  assert.deepEqual(standup('**Open questions**\n- Should we X?')?.left, ['Should we X?'])
})

test('coverage: a request Jev scores as not covered keeps a done chat almost done and says so', () => {
  const done = run([ev('SessionStart'), ev('UserPromptSubmit', { prompt: 'reload both windows' }), ev('UserPromptSubmit', { prompt: 'add a Today push' }),
    ev('Stop', { last_assistant_message: '**Done**\n- Reloaded both windows\n\nCommit message:\n```\nx\n```' })])!
  assert.equal(done.state, 'done')
  assert.equal(almostDone(done), false)
  const scored = step(done, ev('SwitchboardCovered', { scores: [0.94, 0.09] }), 5)!
  assert.deepEqual(missed(scored), ['add a Today push'])
  assert.equal(almostDone(scored), true)
  assert.match(doneText(scored), /1 of your requests not covered: add a Today push/)
  assert.notEqual(notifyKey(scored), notifyKey(done))
  assert.equal(almostDone(step(done, ev('SwitchboardCovered', { scores: [0.94, null] }), 5)!), false)
  assert.equal(step(scored, ev('Stop', { last_assistant_message: 'ok' }), 6)!.covered, undefined)
})

test('coverage: jev.py lines map back to requests by _id', () => {
  const out = '[jev] 2 items\n{"_id": "1", "addressed": 0.09}\n{"_id": "0", "addressed": 0.94}\n{"_id": "9", "addressed": 1}\nnoise'
  assert.deepEqual(parseScores(out, 3), [0.94, 0.09, null])
  const p = run([ev('SessionStart'), ev('UserPromptSubmit', { prompt: 'a' }), ev('Stop', { last_assistant_message: '**Done**\n- x\n- y\n\n**Left**\n- z' })])!
  assert.deepEqual(coverageItems(p), [{ _id: '0', request: 'a', done: 'x\ny' }])
})

// The Armasu chat: done, one Done line, four future Left lines, one prompt, five old scores.
test('armasu: future Left items and stale scores leave a done chat finished', () => {
  const p = run([ev('SessionStart'), ev('UserPromptSubmit', { prompt: 'fix the receipts' }),
    ev('Stop', { last_assistant_message: '**Done**\n- Fixed the receipts\n\n**Left**\n- a\n- b\n- c\n- d\n\nCommit message:\n```\nx\n```' })])!
  const live = { ...p, covered: [0.15, 0.62, 0.73, 0.31, 0.5] }
  assert.deepEqual(missed(live), [])
  assert.equal(almostDone(live), false)
  assert.equal(notifyKey(live).startsWith('done\n'), true)
  // A new prompt drops the old scores.
  assert.equal(step(live, ev('UserPromptSubmit', { prompt: 'and the totals' }), 9)!.covered, undefined)
})

test('standup: a line ending in a colon is a heading, not a Left item', () => {
  const msg = '**Left**\nthe 9 future items in Switchboard. Three are new from this chat:\n- Check the totals\n- Ship it'
  assert.deepEqual(standup(msg)?.left, ['Check the totals', 'Ship it'])
  assert.deepEqual(standup('**Left**\n- Three are new from this chat:\n- Ship it')?.left, ['Ship it'])
})

test('todayText: finished, almost done and needs-you chats from today; quiet days say nothing', () => {
  const now = new Date(2026, 9, 29, 18, 30).getTime(), today = now - 3600_000, yday = now - 26 * 3600_000
  const base = { cwd: '/r', roles: [], tasks: [], startedAt: 0 }
  const all = [
    { ...base, sessionId: 'a', state: 'done' as const, at: today, finishedAt: today },
    { ...base, sessionId: 'b', state: 'done' as const, at: today, finishedAt: today, report: { done: [], left: ['x'] } },
    { ...base, sessionId: 'c', state: 'needs-you' as const, at: today },
    { ...base, sessionId: 'd', state: 'done' as const, at: yday, finishedAt: yday },
  ]
  assert.equal(todayText(all, p => p.sessionId, now), '2 finished; 0 almost done; 1 need you: c')
  assert.equal(todayText(all.slice(3), p => p.sessionId, now), undefined)
})

test('newerVersion compares x.y.z numerically', () => {
  assert.equal(newerVersion('0.17.29', '0.17.28'), true)
  assert.equal(newerVersion('0.17.10', '0.17.9'), true)
  assert.equal(newerVersion('0.17.28', '0.17.28'), false)
  assert.equal(newerVersion('0.16.99', '0.17.0'), false)
})

test('desktop notice: osascript on macOS, a PowerShell toast on Windows with the text only in env, none elsewhere', () => {
  const mac = desktopNotice('Chat "a"', 'Done', 'darwin')!
  assert.equal(mac.cmd, 'osascript')
  assert.equal(mac.args[1], 'display notification "Done" with title "Chat \\"a\\"" subtitle "Switchboard" sound name "Glass"')
  assert.match(desktopNotice('Shop', 'Which style?', 'darwin', 'asks you', '')!.args[1], /subtitle "Switchboard: asks you"$/)
  assert.match(desktopNotice('Shop', 'Which style?', 'darwin', 'asks you', 'Ping')!.args[1], /sound name "Ping"$/)
  const evil = 'x\'; Remove-Item C:\\ -Recurse #'
  const win = desktopNotice(evil, '$(calc)', 'win32')!
  assert.equal(win.cmd, 'powershell')
  assert.ok(!win.args.join(' ').includes('Remove-Item') && !win.args.join(' ').includes('calc'))
  assert.equal(win.env?.SWITCHBOARD_TITLE, `Switchboard: ${evil}`)
  assert.equal(win.env?.SWITCHBOARD_TEXT, '$(calc)')
  assert.equal(desktopNotice('a', 'b', 'linux'), undefined)
})

test('tools: keeps the newest 200 calls for the timeline, minimal fields only', () => {
  const calls = Array.from({ length: 205 }, (_, i) => ev('PreToolUse', { tool_name: 'Read', tool_input: { file_path: `/r/f${i}.ts`, extra: 'x'.repeat(500) } }))
  const p = run([ev('SessionStart'), ...calls])!
  assert.equal(p.tools?.length, 200)
  assert.equal(p.tools?.[0].target, 'r/f5.ts')
  assert.deepEqual(Object.keys(p.tools!.at(-1)!).sort(), ['at', 'role', 'target', 'tool'])
})

test('coverage: a nudge or a pasted block Jev scores uncovered never makes a chat almost done', () => {
  const p = run([ev('SessionStart'), ev('UserPromptSubmit', { prompt: 'Is there anything else?' }), ev('UserPromptSubmit', { prompt: '<pasted_content id="a1"> Chat: stuck' }), ev('UserPromptSubmit', { prompt: 'add a Today push' }),
    ev('Stop', { last_assistant_message: '**Done**\n- x\n\nCommit message:\n```\nx\n```' })])!
  const scored = step(p, ev('SwitchboardCovered', { scores: [0.05, 0.05, 0.9] }), 5)!
  assert.deepEqual(missed(scored), [])
  assert.equal(almostDone(scored), false)
  assert.deepEqual(missed(step(p, ev('SwitchboardCovered', { scores: [0.05, 0.05, 0.05] }), 5)!), ['add a Today push'])
})

test('workText: anything else nudges with trailing words are not tasks', () => {
  for (const t of ['Is there anything else to do?', 'anything else left', 'Is there anything else to do here?', 'is there anything else that needs doing']) assert.equal(workText(t, true), undefined, t)
  assert.equal(workText('anything else to do with the receipts page, add CSV export', true), 'anything else to do with the receipts page, add CSV export')
})

test('pendingAt: every finished chat merged per repo, dropped once HEAD moves', () => {
  const typed = { rootUri: { fsPath: '/p/pend' }, inputBox: { value: 'Kenneth typed this' } }
  const done = (sessionId: string, commit: string) => ({ sessionId, cwd: '/p/pend', state: 'done' as const, commit })
  const boxes = new Map(), filled = new Set<string>()
  fillRepos([typed], done('A', 'A one\n\n- a1'), boxes, filled)
  fillRepos([typed], done('B', 'B one\n\n- b1'), boxes, filled)
  assert.equal(typed.inputBox.value, 'B one\n\n- b1\n- A one\n- a1\n- Kenneth typed this')
  const p = pendingAt('/p/pend', 'h1')!
  assert.equal(p.text, 'B one\n\n- b1\n- A one\n- a1')
  assert.equal(p.last, 'B one')
  assert.ok(p.at > 0)
  // A chat finishing again swaps its own part.
  fillRepos([typed], done('A', 'A two\n\n- a2'), boxes, filled)
  assert.equal(pendingAt('/p/pend', 'h1')?.text, 'A two\n\n- a2\n- B one\n- b1')
  assert.equal(pendingAt('/p/pend', 'h2'), undefined)
  assert.equal(pendingAt('/p/pend', 'h2'), undefined)
})

test('leftovers: changed files no message names, as one bullet grouped by folder', () => {
  assert.equal(leftovers('Fix\n\n- git.ts: push op\n- web/app.tsx', ['extension/src/hub/git.ts', 'web/app.tsx', 'extension/src/hub/progress.ts', 'extension/src/hub/types.ts', 'README.md']),
    'Fix\n\n- git.ts: push op\n- web/app.tsx\n- Also changed: extension/src/hub: progress.ts, types.ts; README.md')
  assert.equal(leftovers('Fix\n\n- a', ['a']), 'Fix\n\n- a')
  assert.equal(leftovers('Fix', ['x/y.ts']), 'Fix\n\n- Also changed: x: y.ts')
  // A bare name without a dot only counts by its full path.
  assert.equal(leftovers('Fix the Makefile', ['src/a']), 'Fix the Makefile\n\n- Also changed: src: a')
})

test('pendingAt: a commit made elsewhere drops only the parts from before it, never a chat that finished after', () => {
  const box = { rootUri: { fsPath: '/p/moved' }, inputBox: { value: '' } }
  const done = (sessionId: string, commit: string) => ({ sessionId, cwd: '/p/moved', state: 'done' as const, commit })
  const boxes = new Map(), filled = new Set<string>()
  fillRepos([box], done('A', 'A one\n\n- a1'), boxes, filled)
  assert.equal(pendingAt('/p/moved', 'H1')?.text, 'A one\n\n- a1')
  fillRepos([box], done('B', 'B one\n\n- b1'), boxes, filled)
  const p = pendingAt('/p/moved', 'H2')!
  assert.equal(p.text, 'B one\n\n- b1')
  assert.equal(p.last, 'B one')
})

test('trendText shows arrows against day and week, empty with no chats', () => {
  const v = (value: number, vsDay?: number, vsWeek?: number) => ({ value, ...(vsDay === undefined ? {} : { vsDay }), ...(vsWeek === undefined ? {} : { vsWeek }) })
  const t = { day: '2026-11-13', chats: v(4, 3, -1), costUsd: v(0), approved: v(2, 0), sentBack: v(1) }
  assert.equal(trendText(t), 'Yesterday: 4 chats (↑3 vs day before, ↓1 vs last week); 2 approved (= vs day before); 1 sent back')
  assert.equal(trendText({ ...t, chats: v(0), approved: v(0), sentBack: v(0) }), '')
})

test('indefiniteText adds usage and reason when sent', () => {
  assert.equal(indefiniteText('Fix', undefined, undefined), 'Switchboard: Fix: Run indefinitely finished.')
  assert.equal(indefiniteText('Fix', 'used $1.20 over 2h', 'gate passed: pnpm test'), 'Switchboard: Fix: Run indefinitely finished: gate passed: pnpm test. Used $1.20 over 2h.')
  assert.equal(indefiniteText('Fix', undefined, 'time is up', { kind: 'autopilot', items: [{ text: 'A', kept: true }, { text: 'B', kept: false }], you: ['Sign in'] }), 'Switchboard: Fix: Autopilot finished: time is up. 1 kept, 1 taken back, 1 for you.')
  assert.equal(indefiniteText('Fix', undefined, undefined, { kind: 'goal', items: [{ text: 'A', kept: true }], you: [] }), 'Switchboard: Fix: Goal loop finished.')
  assert.equal(indefiniteText('Fix', 'used $3 over 4h', 'budget reached (not a success)'), 'Switchboard: Fix: Run indefinitely finished: budget reached (not a success). Used $3 over 4h.')
})

test('PostCompact notes the compaction and its trigger', () => {
  const p = run([ev('SessionStart'), ev('PostCompact', { trigger: 'auto', compact_summary: 'long text' })])
  assert.deepEqual(p?.compacted, { at: 1001, trigger: 'auto' })
  assert.equal(JSON.stringify(p).includes('long text'), false)
})

test('PermissionDenied keeps the newest denial with its tool, target and reason', () => {
  const p = run([ev('SessionStart'), ev('PermissionDenied', { tool_name: 'Bash', tool_input: { command: 'rm -rf /tmp/build' }, reason: '[Irreversible Local Destruction]' })])
  assert.deepEqual(p?.denied, { at: 1001, tool: 'Bash', target: 'rm -rf /tmp/build', reason: '[Irreversible Local Destruction]' })
})

test('InstructionsLoaded lists each rule file once, short, newest last', () => {
  const load = (file_path: string) => ev('InstructionsLoaded', { file_path, memory_type: 'Project', load_reason: 'session_start' })
  const p = run([ev('SessionStart'), load('/r/CLAUDE.md'), load('/r/.claude/rules/a.md'), load('/r/CLAUDE.md')])
  assert.deepEqual(p?.rules, ['r/CLAUDE.md', 'rules/a.md'])
})

test('TaskCompleted completes a listed task; TaskCreated leaves the TaskCreate call to add it', () => {
  const p = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'TaskCreate', tool_input: { subject: 'Build it' } }), ev('PostToolUse', { tool_name: 'TaskCreate', tool_input: { subject: 'Build it' } }),
    ev('TaskCreated', { task_id: '1', task_subject: 'Build it' }), ev('TaskCompleted', { task_id: '1', task_subject: 'Build it' })])
  assert.deepEqual(p?.tasks.map(t => [t.id, t.subject, t.status]), [['1', 'Build it', 'completed']])
  assert.ok(p?.tasks[0].doneAt)
})

test('machine prompts Switchboard sends a chat are never asked, so they are never missed or suggested', () => {
  const sent = [
    'Switchboard to-do, in this order: 1. Fix worktrees and merge if not merged so I can commit (id 4d7d52a4-ok, needed first for 2) 2. Write the release notes (id 0b1c2d3e) Do prerequisites first. When you find something that must be done before an item, add it to the to-do with the switchboard todo_add tool (before_id: that item\'s id) as a prerequisite, do it, then continue. Mark each item done with todo_done (its id) when it is finished.',
    'Switchboard to-do, in this order: 1. Switchboard to-do, in this order: 1. Write the release notes (id 0b1c2d3e) Do prerequisites first.',
    'Switchboard: the usage limit reset. Continue where you left off; if you need the user, ask with AskUserQuestion.',
    'Usage limit reset. Continue where you stopped; resume any subagents cut off with SendMessage.',
    'Continue from 2026-11-22-1200-switchboard-handoff-ab12cd34.md: read it first, recreate every open task in it with the task tools before any other work, then carry on.',
    'Check back: look at progress on open work and continue or report.',
    'Run the aar skill now on this chat so far, then carry on.',
    'Handoff from Codex in Switchboard (/Users/k/Documents/GitHub/Switchboard). Goal: add the CSV export. Last summary: - done. Files touched: (none recorded). Read the repo state, check the work so far, then carry on.',
    'Subagent engineer (a1b2c3) has been quiet 12 min. Check its last output; if it is waiting or looping, SendMessage it to continue with a narrower next step, or stop it and redo the step yourself.',
    'Switchboard stopped npm test for 31 min (pid 4312). If it is still needed, rerun it with a timeout, or with run_in_background and a check on its output.',
    'Background job "Run the extension tests" for 9 min (npm test). Stop it (TaskStop or KillShell), then rerun it with a timeout if it is still needed. The chat has repeated Read six times in a row; break that loop.',
    'Switchboard: Kenneth wants you to wait for Armasu. Call chats_wait with chats ["abc"] and reason "card link". When it finishes clean, continue on your own; otherwise stop and ask Kenneth.',
  ]
  for (const text of sent) assert.equal(askedText(text), undefined, text)
  assert.equal(run([ev('SessionStart'), ...sent.map(prompt => ev('UserPromptSubmit', { prompt }))])?.asked, undefined)
  assert.equal(workText(sent[0], true), undefined)
})

test('a person\'s own words that only start like a machine prompt stay asked', () => {
  const human = [
    'Switchboard is slow on big repos, look into it',
    'Continue from the notes and add the CSV export',
    'Check back on the CI config tomorrow',
    'Run the aar skill on the todo chat when it finishes',
    'Switchboard to-do board should show the hold reason',
  ]
  for (const text of human) assert.equal(askedText(text), text, text)
  assert.deepEqual(run([ev('SessionStart'), ...human.map(prompt => ev('UserPromptSubmit', { prompt }))])?.asked, human)
})

test('a pipeline seed line after a person\'s prompt is cut off and the prompt stays', () => {
  const seed = 'A saved pipeline seeded .switchboard/stages/run-1/ (stages.json and a CONTEXT.md per stage, every status todo). Run it with the stages skill.'
  assert.equal(askedText(`Fix the login bug\n\n${seed}`), 'Fix the login bug')
  assert.equal(workText(`Fix the login bug ${seed}`, true), 'Fix the login bug')
  assert.equal(askedText(seed), undefined)
})

test('Code Mode: code and polls behind an open question leave it open until it is answered', () => {
  const q = { tool_name: 'AskUserQuestion', tool_use_id: 'repl_q', tool_input: ASK_INPUT }
  const p = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'REPL', tool_use_id: 'toolu_r' }), ev('PreToolUse', q), ev('PermissionRequest', { tool_name: 'AskUserQuestion', tool_input: ASK_INPUT }),
    ev('PreToolUse', { tool_name: 'Poll', tool_use_id: 'toolu_p' }), ev('PreToolUse', { tool_name: 'REPL', tool_use_id: 'toolu_r2' }), ev('PreToolUse', { tool_name: 'Bash', tool_use_id: 'repl_b', tool_input: { command: 'ls' } }),
    ev('PostToolUse', { tool_name: 'Bash', tool_use_id: 'repl_b', tool_input: { command: 'ls' }, tool_response: {} }), ev('PostToolUse', { tool_name: 'REPL', tool_use_id: 'toolu_r2' })])!
  assert.equal(p.state, 'needs-you')
  assert.equal(p.ask?.id, 'repl_q')
  assert.deepEqual(p.tools?.map(t => t.tool), ['REPL', 'AskUserQuestion', 'REPL', 'Bash'], 'polls are not listed')
  const done = step(p, ev('PostToolUse', { ...q, tool_response: {} }), 2000)!
  assert.equal(done.ask, undefined)
  assert.equal(done.state, 'working')
  assert.equal(step(p, ev('PreToolUse', { tool_name: 'Read', tool_use_id: 'toolu_x' }), 2000)?.ask, undefined, 'a direct call still means it moved on')
})

test('Code Mode: a question still open when the turn ends stays open until it is answered', () => {
  const q = { tool_name: 'AskUserQuestion', tool_use_id: 'repl_q', tool_input: ASK_INPUT }
  const standup = 'Done: fixed it.\nFor you: nothing.\nLeft: nothing.\nRisks: none.'
  const p = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'REPL', tool_use_id: 'toolu_r' }), ev('PreToolUse', q), ev('Stop', { last_assistant_message: standup })])!
  assert.equal(p.state, 'needs-you')
  assert.equal(p.ask?.id, 'repl_q')
  const done = step(p, ev('PostToolUse', { ...q, tool_response: {} }), 2000)!
  assert.equal(done.ask, undefined)
  const direct = run([ev('SessionStart'), ev('PreToolUse', { ...q, tool_use_id: 'toolu_q' }), ev('Stop', { last_assistant_message: standup })])!
  assert.equal(direct.ask, undefined, 'a direct ask cannot outlive its turn')
})

test('a Codex chat\'s first ask is the message, not the Switchboard brief in front of it', () => {
  const asks = (prompt: string) => run([ev('SessionStart'), ev('UserPromptSubmit', { prompt })])?.asked
  assert.deepEqual(asks('Switchboard brief for Armasu. Ask the hub_ask tool for more.\nSwitchboard notes: x.\n\nFix the closet button'), ['Fix the closet button'])
  assert.equal(asks('Switchboard brief for Armasu. Ask the hub_ask tool for more.'), undefined)
})

test('a test run keeps its name and folder when the kept command is cut', () => {
  const command = `cd /r/${'long-folder-name/'.repeat(9)}web && pnpm test`
  const p = run([ev('SessionStart'), ev('PreToolUse', { tool_name: 'Bash', tool_input: { command } }), ev('PostToolUse', { tool_name: 'Bash', tool_input: { command }, tool_response: '2 passed' })])
  assert.equal(p?.tests?.command.includes('pnpm test'), false)
  assert.deepEqual([p?.tests?.name, p?.tests?.where], ['pnpm test', 'web'])
})
