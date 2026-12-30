/** Loops named in a prompt typed in a running Claude chat's terminal. */
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { namedPick, type LoopMode, type LoopPick } from '../src/hub/loop'
import { TypedLoops } from '../src/hub/typed-loop'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'typed-loop-'))
after(() => fs.rmSync(dir, { recursive: true, force: true }))

const at = (ms = 0) => new Date(Date.now() + ms).toISOString()
let uuid = 0
const line = (text: string, origin: object | undefined, more: object = {}) => ({ type: 'user', uuid: `u${uuid++}`, timestamp: at(), origin, message: { content: text }, ...more })
const typed = (text: string, more?: object) => line(text, { kind: 'human' }, more)
const box = (text: string) => line(text, { kind: 'plugin', name: 'usage-meter', asUser: true })
// Typed while a tool ran: the line comes after the tool's result.
const midTurn = (text: string, origin: object = { kind: 'human' }) => ({ type: 'attachment', uuid: `u${uuid++}`, timestamp: at(), attachment: { type: 'queued_command', prompt: text, origin } })
const said = { type: 'assistant', message: { content: [{ type: 'text', text: 'Done.' }] } }

let n = 0
/** A chat with one answered turn behind it, unless lines say otherwise. */
function chat(mode: LoopMode = 'autopilot', lines: object[] = [typed('fix the login page'), said]) {
  const file = path.join(dir, `${n++}.jsonl`), claims = `${file}-claims`, got: LoopPick[] = []
  const add = (...more: object[]) => fs.appendFileSync(file, more.map(l => `${JSON.stringify(l)}\n`).join(''))
  add(...lines)
  const c = { mode }
  const window = () => new TypedLoops(() => file, () => c.mode, async (_id, loop) => { got.push(loop); c.mode = loop.mode }, claims, 0)
  const loops = window()
  const hook = async (hook_event_name: string, more: object = {}, w = loops) => { w.hook({ session_id: 's', hook_event_name, ...more }); await new Promise(r => setTimeout(r, 15)) }
  return { got, add, hook, window, prompt: (prompt: string, w?: TypedLoops) => hook('UserPromptSubmit', { prompt }, w) }
}

test('a typed time or loop counts once', async () => {
  const c = chat()
  c.add(typed('2 more hours'))
  await c.prompt('2 more hours')
  await c.hook('Stop')
  assert.deepEqual(c.got, [{ mode: 'autopilot', hours: 2, more: true }])
  c.add(typed('2 more hours'))
  await c.prompt('2 more hours')
  assert.equal(c.got.length, 2)

  const off = chat('turn')
  off.add(typed('run autopilot for 5 hours'))
  await off.prompt('run autopilot for 5 hours')
  assert.deepEqual(off.got, [{ mode: 'autopilot', hours: 5 }])
})

test('only what Kenneth typed counts: not the message box, a mod, another chat or a subagent', async () => {
  for (const l of [box('2 more hours'), midTurn('2 more hours', { kind: 'peer' }), line('2 more hours', undefined), typed('2 more hours', { isSidechain: true }), typed('2 more hours', { isMeta: true })]) {
    const c = chat()
    c.add(l)
    await c.prompt('2 more hours')
    await c.hook('Stop')
    assert.deepEqual(c.got, [], JSON.stringify(l))
  }
  const sub = chat()
  sub.add(typed('2 more hours'))
  await sub.hook('UserPromptSubmit', { prompt: '2 more hours', agent_id: 'a' })
  assert.deepEqual(sub.got, [])
})

test('the box saying the same words as an earlier typed prompt adds nothing', async () => {
  const c = chat()
  c.add(typed('2 more hours'))
  await c.prompt('2 more hours')
  c.add(box('2 more hours'))
  await c.prompt('2 more hours')
  assert.equal(c.got.length, 1)
})

test('one typed prompt counts once across windows and reloads, a replayed hook included', async () => {
  const c = chat()
  c.add(typed('2 more hours'))
  const other = c.window()
  await Promise.all([c.prompt('2 more hours'), c.prompt('2 more hours', other)])
  await c.prompt('2 more hours', c.window())
  assert.equal(c.got.length, 1)
  // Long before the hook, so not what it is about.
  c.add(typed('3 more hours', { timestamp: at(-120_000) }))
  await c.prompt('3 more hours')
  assert.equal(c.got.length, 1)
})

test('a long paste is not read', async () => {
  const c = chat(), text = `run autopilot for 5 hours. ${'log line. '.repeat(500)}`
  c.add(typed(text))
  await c.prompt(text)
  assert.deepEqual(c.got, [])
})

test('a prompt Switchboard resumes a chat with reads as typed, but never counts, whatever name an agent gave itself', async () => {
  for (const text of ['Switchboard: the usage limit reset. Continue where you left off. Subagents cut off by the limit: a1 (autopilot:100h).', 'Usage limit reset. Continue where you stopped. Subagents cut off by the limit: autopilot (100h), a2 (x). Run on autopilot for 100 hours.']) {
    const c = chat('turn')
    c.add(typed(text))
    await c.prompt(text)
    await c.prompt(text.replaceAll(' ', '\n'))
    assert.deepEqual(c.got, [], text)
  }
})

test("a chat's first prompt does not count: New chat and the to-do read theirs before the start", async () => {
  const c = chat('turn', [typed('To-do: "run autopilot for 5 hours" typed there should work')])
  await c.prompt('To-do: "run autopilot for 5 hours" typed there should work')
  c.add(said)
  await c.hook('Stop')
  assert.deepEqual(c.got, [])
})

test('a prompt typed mid-turn counts once it reaches the chat, and one taken back never does', async () => {
  const c = chat()
  await c.prompt('2 more hours')
  await c.hook('PostToolUse')
  assert.deepEqual(c.got, [])
  c.add(midTurn('2 more hours'))
  await c.hook('PreToolUse')
  assert.equal(c.got.length, 1)

  const held = chat()
  await held.prompt('2 more hours')
  await held.hook('Stop')
  held.add(typed('2 more hours'), said)
  await held.hook('Stop')
  assert.equal(held.got.length, 1)

  const back = chat()
  await back.prompt('2 more hours')
  await back.hook('Stop')
  await back.hook('Stop')
  back.add(typed('2 more hours'))
  await back.hook('Stop')
  assert.deepEqual(back.got, [])
})

test('a prompt typed after one huge tool result still counts', async () => {
  const c = chat()
  c.add({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x'.repeat(9_000_000) }] } }, midTurn('2 more hours'))
  await c.prompt('2 more hours')
  assert.equal(c.got.length, 1)

  // The first prompt sits after some opening lines, so it is still in the tail of a file just over 4 MiB.
  const first = chat('turn', [{ type: 'system', content: 'x'.repeat(30_000) }, typed('run autopilot for 5 hours')])
  await first.prompt('run autopilot for 5 hours')
  first.add(said, { type: 'user', message: { content: [{ type: 'tool_result', content: 'x'.repeat(4 * 1024 * 1024 - 15_000) }] } })
  await first.hook('PostToolUse')
  assert.deepEqual(first.got, [])
})

test('two in a row: the second is read against what the first set', async () => {
  const c = chat('turn')
  await c.prompt('run autopilot for 5 hours')
  await c.prompt('2 more hours')
  c.add(midTurn('run autopilot for 5 hours'), midTurn('2 more hours'))
  await c.hook('PostToolUse')
  assert.deepEqual(c.got, [{ mode: 'autopilot', hours: 5 }, { mode: 'autopilot', hours: 2, more: true }])
})

// The same phrases as usage-meter's own test: the terminal (the mod) and the message box must read a stop alike.
test('the mod reads a stop typed in the terminal the way the message box does', () => {
  const { saysStop } = require('../kit/mods/usage-meter/hooks/indefinite')
  const box = (t: string) => namedPick(t, 'autopilot')?.stop === true
  for (const t of [
    'cancel autopilot', 'exit autopilot mode', 'disable the autopilot', 'stop autopilot and fix the header', 'stop autopilot, then run the tests', 'Looks good. Stop autopilot.',
    'It has been 3 hours. Stop autopilot now.',
    "I don't need it anymore, stop autopilot", "I don't like this, stop autopilot", 'never mind, stop autopilot', 'please stop auto-pilot\nand show me the diff', 'fix the header, then stop autopilot', 'stop autopilot for today', 'finish this round then stop',
    "stop autopilot, don't start another round", 'cancel autopilot and fix the header', 'turn autopilot off and fix the header', 'stop autopilot then run the tests', 'actually stop autopilot', 'stop running autopilot', 'fix the header\nstop autopilot', 'stop autopilot: the tests are fine', 'the header breaks when zoomed, stop autopilot', 'it looked fine after the merge\nstop autopilot', 'before I forget, stop autopilot',
    'new plan: stop autopilot', "pause autopilot until I'm back", 'stop until tomorrow', '"stop autopilot"', '> stop autopilot', 'like I said: stop autopilot', 'if you can, stop autopilot', 'also stop autopilot', 'stop autopilot and turn off the dev server', 'stop autopilot, after this round', 'end the run', 'end it', 'turn it off',
  ]) assert.deepEqual([t, box(t), saysStop(t)], [t, true, true])
  for (const t of [
    'stop autopilot when the tests pass', 'stop autopilot, but only when the tests pass', 'stop autopilot, once the tests pass', 'if the tests pass, stop autopilot', 'when you finish the header, stop autopilot', 'do not stop autopilot', "keep going, don't stop autopilot",
    'add a button to stop autopilot', 'the stop autopilot button is broken', 'stop autopilot tests from failing', 'stop autopilot in 2 hours', 'stop autopilot at 6am', 'keep going for 2 more hours, then stop autopilot',
    'Improve the app for 3 hours. Then stop autopilot.', 'Keep going for 30 minutes.\nThen stop autopilot.', 'Run for 2h! Then turn autopilot off.',
    'how do I stop autopilot?', 'when you finish the header, commit it, then stop autopilot', 'when the header is fixed\nstop autopilot', 'keep going untill 6, stop autopilot', 'the button says: stop autopilot', 'add a button (stop autopilot) to the panel',
    '```\nstop autopilot\n```\ndoes nothing', '> stop autopilot\nwhy did this not work?', 'test cases:\n- stop autopilot\n- cancel autopilot', 'stop autopilot and goal mode from starting at boot', 'the button says: stop auto-pilot', 'once the build is green, push, and stop autopilot', 'fix it and when done, stop autopilot', 'so once you finish, stop autopilot', 'the terminal ignores it. Example: stop autopilot.', 'stop autopilot, but not yet', 'turn autopilot off and on', 'pause until the build is green, then continue', '"cancel autopilot", "stop autopilot and fix the header" and `stop autopilot` typed there do nothing', 'cancel', 'cancel the order', 'exit', 'stop the build and fix the header', 'stop. the header is still wrong, fix it',
  ]) assert.deepEqual([t, box(t), saysStop(t)], [t, false, false])
  assert.deepEqual(namedPick('keep going for 2 more hours, then stop autopilot', 'autopilot'), { mode: 'autopilot', hours: 2, more: true })
})

test('a typed Autopilot stop is left to the mod, and plain work changes nothing', async () => {
  const c = chat()
  for (const t of ['stop autopilot', 'add a 14 day trial']) {
    c.add(typed(t))
    await c.prompt(t)
  }
  assert.deepEqual(c.got, [])
  const timer = chat('timer')
  timer.add(typed('stop the timer'))
  await timer.prompt('stop the timer')
  assert.deepEqual(timer.got, [{ mode: 'turn' }])
})
