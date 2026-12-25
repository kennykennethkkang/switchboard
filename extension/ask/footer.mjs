const colors = {
  engineer: '#bf4340', 'engineer-codex': '#bf4340', designer: '#cf8401',
  qa: '#37a953', 'qa-codex': '#37a953', Explore: '#07a0c5',
  researcher: '#5b6ad2', ops: '#7f7703', growth: '#ab5bb8',
}

function dur(ms) {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h${String(m % 60).padStart(2, '0')}m`
  return `${Math.floor(h / 24)}d` + (h % 24 ? `${h % 24}h` : '')
}

const text = (value, props = {}) => ({ type: 'text', props, children: [value] })
// Codex joins neighbouring strings with no gap, so each one is its own text.
const row = (...children) => ({ type: 'row', props: { gap: 1, wrap: 'nowrap' }, children: children.map(c => typeof c === 'string' ? text(c) : c) })
const list = value => Array.isArray(value) ? value : []
const heat = pct => pct >= 90 ? 'red' : pct >= 70 ? 'yellow' : 'green'
const clip = (s, n) => String(s).slice(0, n).replace(/[\uD800-\uDFFF]/gu, '').replace(/\s+/g, ' ').trim()

function usage(name, saved, live, now) {
  const windows = list(saved?.windows)
  const out = []
  for (const [label, kind, key] of [['5h', 'five_hour', 'primary_limit'], ['wk', 'seven_day', 'secondary_limit']]) {
    const w = live ? live[key] : windows.find(w => String(w?.kind).includes(kind))
    const used = w?.used_percent ?? w?.percentUsed
    if (!Number.isFinite(used)) continue
    const reset = w.resets_at ?? w.resetsAt
    const at = /^\d+$/.test(reset) ? Number(reset) * 1000 : Date.parse(reset)
    const pct = at <= now ? 0 : used
    out.push(out.length ? '·' : name, label, text(`${Math.round(pct)}%`, { color: heat(pct) }))
    if (at > now) out.push(dur(at - now))
  }
  return out
}

// loop: the chat's entry in indefinite.json (IndefiniteEntry). 12 is CHECK_BACK_MAX in checkback.ts, where a timer has ended.
function loopText(loop, checkBack, now) {
  const { onAt, autopilot, maxHours, stopAt } = typeof loop === 'number' ? { onAt: loop } : loop ?? {}
  const on = Number.isFinite(onAt)
  if (on && autopilot) {
    if (stopAt) return 'Autopilot stops after this round'
    if (!(maxHours > 0)) return 'Autopilot on'
    const left = onAt + maxHours * 3_600_000 - now
    return left > 0 ? `Autopilot ${dur(left)} left` : 'Autopilot wrapping up'
  }
  if (on) return `Goal loop on for ${dur(now - onAt)}`
  return checkBack?.everyMin > 0 && checkBack.count < 12 && `Timer every ${dur(checkBack.everyMin * 60_000)}`
}

/** The model and effort, how full the context is and the loop, as the Claude terminal shows them. */
function headOf({ model, context, chat, loop, now }) {
  const out = []
  const add = (...parts) => out.push(...(out.length ? ['·'] : []), ...parts)
  if (model?.display_name) add(text(clip([model.display_name, model.reasoning_level].filter(Boolean).join(' '), 64), { color: 'status-model' }))
  const fill = context?.used_tokens / context?.context_window_size
  const pct = 100 * Math.min(1, Number.isFinite(fill) ? fill : chat?.fill)
  if (pct >= 0) add('context', text(`${Math.round(pct)}%`, { color: heat(pct) }))
  const looping = loopText(loop, chat?.checkBack, now)
  if (looping) add(text(looping, { color: 'accent' }))
  return out
}

export function footerTree({ chat, progress, claudeLimits, rateLimits, codexLimits, ponytail, mods, model, context, loop, now }) {
  const rows = []
  const todo = /^To-do (\d+): (.*)/.exec(chat?.name)
  if (todo) rows.push(row(text(`To-do ${todo[1].slice(0, 32)}`, { weight: 'bold' }), text(clip(todo[2], 512), { maxLines: 1 })))

  const asks = list(progress?.asks)
  const first = asks[0]
  if (asks.length || progress?.question) {
    const question = first?.questions?.[0]?.question || first?.preview || progress.question || first?.tool
    const waiting = row(text('! Waiting on you', { color: 'yellow', weight: 'bold' }))
    if (question) waiting.children.push(text(clip(question, 512), { maxLines: 1 }))
    if (asks.length > 1) waiting.children.push(text(`+${asks.length - 1}`))
    rows.push(waiting)
  }

  const roles = list(progress?.roles)
  const active = roles.filter(r => r?.state === 'active')
  const done = roles.filter(r => r?.state === 'done').length
  // Leave room for the other rows under Codex's 256 nodes and 16 KiB of text.
  const running = active.slice(0, 100).map(({ role, startedAt }) =>
    text(`⏺ ${clip(role, 32)} ${dur(now - startedAt)}`, Object.hasOwn(colors, role) ? { color: colors[role] } : {}))
  if (active.length > running.length) running.push(`+${active.length - running.length} active`)
  if (done) running.push(`+${done} done`)
  if (running.length) rows.push(row(...running))

  const live = list(rateLimits).find(r => r?.limit_id === 'codex' && (r.primary_limit || r.secondary_limit))
  const limits = [...usage('Claude', claudeLimits, null, now), ...(chat?.nemotron ? [] : usage('Codex', codexLimits, live, now))]
  const level = typeof ponytail === 'string' && clip(ponytail, 32)
  const head = headOf({ model, context, chat, loop, now })
  if (!chat && !progress && !limits.length && !level && !head.length) return null
  if (head.length) rows.push(row(...head))
  if (Array.isArray(mods)) limits.push({ type: 'spacer' })
  if (level) limits.push(`ponytail ${level}`)
  if (Array.isArray(mods)) limits.push(`${mods.length} mods on`)
  if (limits.length) rows.push(row(...limits))
  return rows.length ? { type: 'col', props: { gap: 0 }, children: rows } : null
}
