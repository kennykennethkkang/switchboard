import { test } from 'node:test'
import assert from 'node:assert/strict'
import { codexPlan, openPlan, recoverAsk, screenAsk, stillShown } from '../src/hub/recover-ask'

const row = (type: string, content: unknown, extra: Record<string, unknown> = {}) => JSON.stringify({ type, message: { content }, ...extra })
const tool = (name: string, id: string, input: unknown) => ({ type: 'tool_use', id, name, input })
const result = (id: string) => ({ type: 'tool_result', tool_use_id: id, content: 'ok' })
const transcript = (...parts: string[]) => parts.join('\n')

test('recovers the newest unanswered AskUserQuestion from a transcript', () => {
  const input = { questions: [{ header: 'Pick', question: 'Which one?', options: [{ label: 'A' }, { label: 'B' }] }] }
  const tail = transcript(row('assistant', [tool('Read', 'r1', {}), tool('AskUserQuestion', 'ask1', input)]))
  assert.deepEqual(recoverAsk(tail), { id: 'ask1', kind: 'question', tool: 'AskUserQuestion', options: [], questions: [{ header: 'Pick', question: 'Which one?', options: ['A', 'B'] }] })
})

test('rebuilds a Code Mode ask with a safe JavaScript literal parser', () => {
  const code = `const ask = tools.AskUserQuestion({questions:[{question:'Which\\'s best?', options:[{label: \`First\`},{label:"Second",description:"two"}], multiSelect:false,},],});`
  const tail = transcript(row('assistant', [tool('REPL', 'repl_call_1', { code })]))
  const ask = recoverAsk(tail)
  assert.equal(ask?.id, 'repl_repl_call_1')
  assert.equal(ask?.kind, 'question')
  assert.equal(ask?.questions?.[0].question, "Which's best?")
  assert.deepEqual(ask?.questions?.[0].options, ['First', 'Second'])
})

test('a dispatched Code Mode ask stays open until its own repl_ call is logged', () => {
  const code = "var askL = tools.AskUserQuestion({questions:[{header:'Left',question:'Finish here?',options:[{label:'New chat'},{label:'Finish here'}],multiSelect:false}]})"
  const receipt = (id: string) => ({ type: 'tool_result', tool_use_id: id, content: '(dispatched #19)' })
  const open = transcript(row('assistant', [tool('REPL', 'toolu_1', { code })]), row('user', [receipt('toolu_1')]), row('assistant', [tool('Poll', 'p1', {})]))
  assert.equal(recoverAsk(open)?.questions?.[0].question, 'Finish here?')
  const inner = tool('AskUserQuestion', 'repl_abc', { questions: [{ question: 'Finish here?', options: [{ label: 'New chat' }] }] })
  assert.equal(recoverAsk(transcript(open, row('assistant', [inner]), row('user', [result('repl_abc')]))), undefined)
  const waited = transcript(row('assistant', [tool('REPL', 'toolu_2', { code })]), row('user', [{ type: 'tool_result', tool_use_id: 'toolu_2', content: [{ type: 'text', text: 'answered: Finish here' }] }]))
  assert.equal(recoverAsk(waited), undefined)
  const other = tool('AskUserQuestion', 'repl_def', { questions: [{ question: 'Something else?', options: [{ label: 'A' }] }] })
  assert.equal(recoverAsk(transcript(open, row('assistant', [other]), row('user', [result('repl_def')])))?.questions?.[0].question, 'Finish here?')
})

test('literal values keep escapes, backticks, nested containers, booleans, null, and numbers', () => {
  const code = `tools.AskUserQuestion({meta:{values:[true,false,null,-2,1.5,1e2,],},questions:[{question:\`What\\nnow?\`, options:[{label:'A\\u0021'}],},],})`
  const ask = recoverAsk(transcript(row('assistant', [tool('REPL', 'call1', { code })])))
  assert.equal(ask?.questions?.[0].question, 'What now?')
  assert.deepEqual(ask?.questions?.[0].options, ['A!'])
  assert.equal(recoverAsk(transcript(row('assistant', [tool('REPL', 'call2', { code: "tools.AskUserQuestion({questions:[{question:`x${dynamic}`,options:[{label:'A'}]}]})" })]))), undefined)
})

test('returns no recovered ask when answered, unsafe, sidechain, or superseded', () => {
  const askTool = tool('AskUserQuestion', 'ask1', { questions: [{ question: 'Q?', options: [{ label: 'A' }] }] })
  assert.equal(recoverAsk(transcript(row('assistant', [askTool]), row('user', [result('ask1')] ))), undefined)
  assert.equal(recoverAsk(transcript(row('assistant', [tool('REPL', 'repl1', { code: 'tools.AskUserQuestion({questions: variable})' })]))), undefined)
  assert.equal(recoverAsk(transcript(JSON.stringify({ type: 'assistant', isSidechain: true, message: { content: [askTool] } }))), undefined)
  assert.equal(recoverAsk(transcript(row('assistant', [askTool, tool('Read', 'r2', {})]))), undefined)
})

test('waiting permission recovery uses the latest unanswered tool call', () => {
  const tail = transcript(row('assistant', [tool('Bash', 'b1', { command: 'ls' })]))
  assert.deepEqual(recoverAsk(tail, 'permission prompt'), { id: 'b1', kind: 'permission', tool: 'Bash', preview: 'ls', options: ['Yes', 'No'] })
})

test('leaves ExitPlanMode to the screen, whose choices change with the mode', () => {
  const tail = transcript(row('assistant', [tool('ExitPlanMode', 'plan1', {})]))
  assert.equal(recoverAsk(tail), undefined)
})

test('openPlan reads the plan of the ExitPlanMode call still open', () => {
  const call = row('assistant', [tool('ExitPlanMode', 'plan1', { plan: '# Do it' })])
  assert.equal(openPlan(call), '# Do it')
  assert.equal(openPlan(transcript(call, row('user', [result('plan1')]))), undefined)
  assert.equal(openPlan(transcript(call, row('user', [result('plan1')]), row('assistant', [tool('Bash', 'b1', {})]))), undefined)
  assert.equal(openPlan(row('assistant', [tool('ExitPlanMode', 'plan1', {})])), undefined)
})

// Recorded from codex-cli 0.180 in plan mode: the Stop hook has no word of the plan, the rollout has it as an item.
test('codexPlan reads the plan item of the turn that ended', () => {
  const item = (turn_id: string, text: string) => JSON.stringify({ type: 'event_msg', payload: { type: 'item_completed', turn_id, item: { type: 'Plan', id: 'x', text } } })
  const tail = transcript('{"cut line', item('t1', '# Old\n'), item('t2', '# First\n'), item('t2', '# Add a button\n'), JSON.stringify({ type: 'event_msg', payload: null }))
  assert.equal(codexPlan(tail, 't2'), '# Add a button\n')
  assert.equal(codexPlan(tail, 't3'), undefined)
})

test('screenAsk reads a numbered select dialog and ignores numbered prose', () => {
  const dialog = `Which approach should I take?\n\n❯ 1. Keep the current plan\n  2. Revise the plan\n\nEnter to select · Esc to cancel`
  assert.deepEqual(screenAsk(dialog), { id: 'screen_which_approach_should_i_take_', kind: 'select', tool: 'Prompt', preview: 'Which approach should I take?', options: ['Keep the current plan', 'Revise the plan'] })
  assert.equal(screenAsk('Here are the steps:\n1. Read the file\n2. Edit the file\n3. Run tests'), undefined)
})

test('screenAsk recognizes permission, plan, folder trust, and elicitation dialogs', () => {
  assert.equal(screenAsk('Claude wants to use Bash\n❯ 1. Yes\n  2. No\nEnter to select')?.kind, 'permission')
  assert.equal(screenAsk('Claude wants to exit plan mode\n❯ 1. Yes, enter plan mode\n  2. Tell Claude what to change\n  3. No, refine with Ultraplan\nEnter to select')?.tool, 'Plan approval')
  assert.equal(screenAsk('Do you trust the files in this folder?\n❯ 1. Yes, I trust this folder\n  2. No, exit\nEnter to select')?.tool, 'Folder trust')
  assert.equal(screenAsk('MCP server requests input\n❯ 1. Allow\n  2. Deny\nEnter to select')?.kind, 'select')
})

test('stillShown answers a screen card only while its dialog is on screen', () => {
  const dialog = 'Do you trust the files in this folder?\n❯ 1. Yes, I trust this folder\n  2. No, exit\nEnter to select'
  const ask = screenAsk(dialog)!
  assert.equal(stillShown(ask, dialog), true)
  assert.equal(stillShown(ask, 'Claude wants to use Bash\n❯ 1. Yes\n  2. No\nEnter to select'), false)
  assert.equal(stillShown(ask, '> working on it'), false)
  assert.equal(stillShown(ask, undefined), false)
})
