import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
// @ts-expect-error plain ESM, no types
import { footerTree } from '../ask/footer.mjs'

const now = Date.UTC(2026, 11, 14)
const chat = { name: 'To-do 14: Fix the parser' }
const progress = {
  asks: [{ questions: [{ question: 'Which file?' }] }, { preview: 'Run test?' }],
  roles: [
    { role: 'engineer-codex', state: 'active', startedAt: now - 45_000 },
    { role: 'qa', state: 'active', startedAt: now - 12 * 60_000 },
    { role: 'custom', state: 'active', startedAt: now - 65 * 60_000 },
    { role: 'ops', state: 'done' },
  ],
}
const claudeLimits = { windows: [
  { kind: 'seven_day', percentUsed: 60, resetsAt: new Date(now + 3 * 86400000).toISOString() },
  { kind: 'five_hour', percentUsed: 34, resetsAt: new Date(now + 130 * 60000).toISOString() },
] }
const rateLimits = [{ limit_id: 'other' }, { limit_id: 'codex',
  primary_limit: { used_percent: 70, resets_at: now / 1000 + 60 },
  secondary_limit: { used_percent: 90, resets_at: now / 1000 + 3600 },
}]
const codexLimits = { windows: [{ kind: 'codex_five_hour', percentUsed: 89, resetsAt: String(now / 1000 + 30) }] }
const full = { chat, progress, claudeLimits, rateLimits, codexLimits, now, mods: ['chat-wait', 'side-pane'] }

function label(node: any): string {
  return typeof node === 'string' ? node : node.children?.map(label).join(' ') ?? ''
}

describe('Codex footer', () => {
  it('stays hidden without hub data or limits', () => {
    assert.equal(footerTree({ now, mods: full.mods, rateLimits: [] }), null)
  })

  it('shows the to-do, first prompt, active roles and done count', () => {
    const tree = footerTree(full)
    assert.equal(tree.type, 'col')
    const [todo, waiting, running] = tree.children
    assert.equal(label(todo), 'To-do 14 Fix the parser')
    assert.equal(todo.children[0].props.weight, 'bold')
    assert.equal(todo.children[1].props.maxLines, 1)
    assert.equal(label(waiting), '! Waiting on you Which file? +1')
    assert.equal(waiting.children[0].props.color, 'yellow')
    assert.equal(waiting.children[0].props.weight, 'bold')
    assert.equal(waiting.children[1].props.maxLines, 1)
    assert.equal(label(running), '⏺ engineer-codex 45s ⏺ qa 12m ⏺ custom 1h05m +1 done')
    assert.equal(running.children[0].props.color, '#bf4340')
    assert.equal(running.children[1].props.color, '#37a953')
    assert.equal(running.children[2].props?.color, undefined)
  })

  it('shows the model, how full the context is and the loop', () => {
    const model = { display_name: 'GPT-6.1 Terra', reasoning_level: 'high' }
    const head = (o: object) => label(footerTree({ now, chat: { name: 'Other' }, model, ...o }).children[0])
    assert.equal(head({}), 'GPT-6.1 Terra high')
    const context = { used_tokens: 180_000, context_window_size: 250_000 }
    const row = footerTree({ now, model, context }).children[0]
    assert.equal(label(row), 'GPT-6.1 Terra high · context 72%')
    assert.deepEqual(row.children.flatMap((n: any) => n.props?.color ?? []), ['status-model', 'yellow'])
    // Before the first reply Codex counts nothing; the hub's own reading stands in.
    assert.equal(head({ context: { context_window_size: 250_000 }, chat: { fill: 0.91 } }), 'GPT-6.1 Terra high · context 91%')
    assert.equal(head({ context: { used_tokens: 5, context_window_size: 0 } }), 'GPT-6.1 Terra high')
    const H = 3_600_000
    for (const [loop, want] of [
      [{ onAt: now - H, autopilot: true, maxHours: 3 }, 'Autopilot 2h00m left'],
      [{ onAt: now - 4 * H, autopilot: true, maxHours: 3 }, 'Autopilot wrapping up'],
      [{ onAt: now - H, autopilot: true }, 'Autopilot on'],
      [{ onAt: now - H, autopilot: true, maxHours: 3, stopAt: now }, 'Autopilot stops after this round'],
      [{ onAt: now - H, maxHours: 3 }, 'Goal loop on for 1h00m'],
      [now - 5 * 60_000, 'Goal loop on for 5m'],
    ] as const) assert.equal(head({ loop }), `GPT-6.1 Terra high · ${want}`)
    assert.equal(head({ chat: { checkBack: { everyMin: 30, count: 2 } } }), 'GPT-6.1 Terra high · Timer every 30m')
    assert.equal(head({ chat: { checkBack: { everyMin: 30, count: 12 } } }), 'GPT-6.1 Terra high')
    // A damaged entry drops the loop only.
    for (const bad of [{ loop: {} }, { loop: { onAt: 'x', autopilot: true, maxHours: 3 } }, { loop: 'on' }, { chat: { checkBack: { everyMin: 'x', count: 0 } } }, { chat: { checkBack: {} } }]) assert.equal(head(bad), 'GPT-6.1 Terra high')
    assert.equal(head({ loop: { onAt: now, autopilot: true, maxHours: 'x' } }), 'GPT-6.1 Terra high · Autopilot on')
    // Only what is known, with no stray dot.
    assert.equal(head({ model: undefined, loop: now - 5 * 60_000 }), 'Goal loop on for 5m')
  })

  it('keeps a gap between all parts: Codex joins neighbouring strings', () => {
    const tree = footerTree({ ...full, ponytail: 'full', model: { display_name: 'GPT' }, context: { used_tokens: 1, context_window_size: 2 }, loop: now })
    assert.equal(tree.children.length, 5)
    for (const r of tree.children) assert.ok(r.children.every((n: any) => typeof n !== 'string'), label(r))
  })

  it('shows a plain question without empty rows', () => {
    const tree = footerTree({ chat: { name: 'Other' }, progress: { question: 'Ready?' }, now })
    assert.deepEqual(tree.children.map(label), ['! Waiting on you Ready?'])
  })

  it('prefers live Codex usage and colors the percentages', () => {
    const usage = footerTree(full).children[3]
    assert.equal(label(usage).replace(/ +/g, ' '), 'Claude 5h 34% 2h10m · wk 60% 3d Codex 5h 70% 1m · wk 90% 1h00m 2 mods on')
    assert.equal(usage.children.at(-2).type, 'spacer')
    assert.deepEqual(usage.children.filter((n: any) => label(n).endsWith('%')).map((n: any) => n.props.color), ['green', 'green', 'yellow', 'red'])
  })

  it('shows the ponytail level as plain text just before the mod count', () => {
    const usage = footerTree({ ...full, ponytail: 'full' }).children[3]
    assert.deepEqual(usage.children.slice(-3).map((n: any) => n.type === 'spacer' ? n.type : label(n)), ['spacer', 'ponytail full', '2 mods on'])
  })

  it('leaves the Codex limits out of a Nemotron chat, which does not use them', () => {
    const tree = footerTree({ ...full, chat: { ...chat, nemotron: 'nvidia:nemotron-a' } })
    assert.doesNotMatch(label(tree), /Codex 5h/)
    assert.match(label(tree), /Claude 5h/)
  })

  it('uses saved Codex windows without a snapshot and zeros expired windows', () => {
    const tree = footerTree({ now, claudeLimits: { windows: [{ kind: 'five_hour', percentUsed: 99, resetsAt: new Date(now - 1).toISOString() }] }, rateLimits: [], codexLimits })
    assert.equal(label(tree), 'Claude 5h 0% Codex 5h 89% 30s')
  })

  it('chooses the usage color before rounding the displayed percent', () => {
    const windows = [{ kind: 'five_hour', percentUsed: 69.9 }, { kind: 'seven_day', percentUsed: 89.9 }]
    const [row] = footerTree({ now, claudeLimits: { windows } }).children
    assert.deepEqual(row.children.flatMap((n: any) => n.props?.color ?? []), ['green', 'yellow'])
  })

  it('keeps even large inputs within the status line limits', () => {
    const long = '語'.repeat(20000)
    const names = ['engineer', 'engineer-codex', 'qa', 'qa-codex', 'designer', 'Explore', 'ops', 'researcher', 'growth']
    const roles = Array.from({ length: 300 }, (_, i) => ({ role: names[i] ?? long, state: 'active', startedAt: now }))
    const tree = footerTree({ ...full, chat: { name: 'To-do 1: ' + long }, progress: { roles, question: long } })
    let nodes = 0, bytes = 0
    function visit(node: any, depth = 1) {
      nodes++
      assert.ok(depth <= 16)
      if (typeof node === 'string') { bytes += Buffer.byteLength(node); return }
      if (node.type === 'text' && node.props.color) assert.match(node.props.color, /^(primary|surface|accent|black|red|green|yellow|blue|magenta|cyan|white|status-(model|path|branch|state|usage|limit|metadata|mode|thread|progress)|#[a-fA-F0-9]{6})$/)
      node.children?.forEach((child: any) => visit(child, depth + 1))
    }
    visit(tree)
    assert.ok(nodes < 256)
    assert.ok(bytes <= 16384)
  })
})
