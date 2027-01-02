import { permissionAsk, questionAsk } from './progress'
import type { Ask } from './types'

type Obj = Record<string, unknown>
type Block = { type?: string; id?: string; name?: string; input?: unknown; tool_use_id?: string; content?: unknown }
type Entry = { type?: string; isSidechain?: boolean; message?: { content?: unknown } }

function blocks(entry: Entry): Block[] {
  const content = entry.message?.content
  return (Array.isArray(content) ? content : []).filter((v): v is Block => !!v && typeof v === 'object')
}

function parsedRows(tail: string): Entry[] {
  return tail.split('\n').flatMap(line => {
    try { const e = JSON.parse(line); return e && typeof e === 'object' ? [e as Entry] : [] } catch { return [] }
  })
}

function results(rows: Entry[]): Map<string, string> {
  const text = (c: unknown): string => typeof c === 'string' ? c : Array.isArray(c) ? c.map(x => typeof x?.text === 'string' ? x.text : '').join('') : ''
  return new Map(rows.flatMap(row => blocks(row).filter(b => b.type === 'tool_result' && typeof b.tool_use_id === 'string').map(b => [b.tool_use_id!, text(b.content)] as const)))
}

const firstQuestion = (input: unknown) => {
  const q = (input as { questions?: { question?: unknown }[] } | undefined)?.questions?.[0]?.question
  return typeof q === 'string' ? q : undefined
}

function valueLiteral(source: string): unknown {
  let i = 0
  const ws = () => { while (/\s/.test(source[i] ?? '') && i < source.length) i++ }
  const fail = (): never => { throw new Error('unsupported literal') }
  const string = (): string => {
    const quote = source[i++]
    let out = ''
    while (i < source.length) {
      const c = source[i++]
      if (c === quote) return out
      if (quote === '`' && c === '$' && source[i] === '{') fail()
      if (c !== '\\') { out += c; continue }
      const e = source[i++]
      const simple: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0' }
      if (e in simple) out += simple[e]
      else if (e === 'x') { const h = source.slice(i, i + 2); if (!/^[\da-f]{2}$/i.test(h)) fail(); out += String.fromCharCode(parseInt(h, 16)); i += 2 }
      else if (e === 'u') {
        if (source[i] === '{') { const end = source.indexOf('}', i); const h = source.slice(i + 1, end); if (end < 0 || !/^[\da-f]{1,6}$/i.test(h)) fail(); out += String.fromCodePoint(parseInt(h, 16)); i = end + 1 }
        else { const h = source.slice(i, i + 4); if (!/^[\da-f]{4}$/i.test(h)) fail(); out += String.fromCharCode(parseInt(h, 16)); i += 4 }
      } else if (e === '\n') continue
      else out += e
    }
    return fail()
  }
  const key = (): string => {
    ws()
    if (`'"\``.includes(source[i] ?? '')) return string()
    const m = /^[A-Za-z_$][\w$]*/.exec(source.slice(i))
    if (!m) return fail()
    i += m[0].length
    return m[0]
  }
  const read = (): unknown => {
    ws()
    const c = source[i]
    if (c === '{') {
      i++
      const out = Object.create(null) as Obj
      ws()
      while (source[i] !== '}') {
        const k = key(); ws(); if (source[i++] !== ':') fail()
        out[k] = read(); ws()
        if (source[i] === '}') break
        if (source[i++] !== ',') fail()
        ws()
      }
      if (source[i++] !== '}') fail()
      return out
    }
    if (c === '[') {
      i++
      const out: unknown[] = []
      ws()
      while (source[i] !== ']') {
        out.push(read()); ws()
        if (source[i] === ']') break
        if (source[i++] !== ',') fail()
        ws()
      }
      if (source[i++] !== ']') fail()
      return out
    }
    if (`'"\``.includes(c ?? '')) return string()
    const rest = source.slice(i)
    const literal = /^(true|false|null)\b/.exec(rest)
    if (literal) { i += literal[0].length; return literal[0] === 'null' ? null : literal[0] === 'true' }
    const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(rest)
    if (number) { i += number[0].length; return Number(number[0]) }
    return fail()
  }
  const out = read()
  ws()
  if (i !== source.length) fail()
  return out
}

function replInput(code: unknown): Obj | undefined {
  if (typeof code !== 'string') return undefined
  const call = /\b(?:tools\s*\.\s*)?AskUserQuestion\s*\(/g
  let match: RegExpExecArray | null
  while ((match = call.exec(code))) {
    let i = match.index + match[0].length
    while (/\s/.test(code[i] ?? '')) i++
    if (code[i] !== '{') continue
    const start = i
    const stack: string[] = []
    let quote = '', escape = false
    for (; i < code.length; i++) {
      const c = code[i]
      if (quote) {
        if (escape) escape = false
        else if (c === '\\') escape = true
        else if (c === quote) quote = ''
        else if (quote === '`' && c === '$' && code[i + 1] === '{') return undefined
        continue
      }
      if (c === "'" || c === '"' || c === '`') { quote = c; continue }
      if (c === '{' || c === '[' || c === '(') stack.push(c)
      else if (c === '}' || c === ']' || c === ')') {
        const open = stack.pop()
        if (!open || ({ '}': '{', ']': '[', ')': '(' } as Record<string, string>)[c] !== open) return undefined
        if (!stack.length) {
          try { const v = valueLiteral(code.slice(start, i + 1)); return v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : undefined } catch { return undefined }
        }
      }
    }
  }
  return undefined
}

/** The newest unanswered lead tool prompt still visible in the transcript tail. */
export function recoverAsk(transcriptTail: string, waitingFor?: string): Ask | undefined {
  const rows = parsedRows(transcriptTail), answered = results(rows)
  const calls = rows.flatMap((row, at) => row.type === 'assistant' && !row.isSidechain ? blocks(row).filter(b => b.type === 'tool_use' && b.id && b.name).map(b => ({ b, at })) : [])
  for (const { b, at } of calls.reverse()) {
    // Code Mode answers a REPL call at once with a receipt; its ask is logged as a repl_ call only once it closes.
    if (b.name === 'REPL') {
      const input = replInput((b.input as Obj | undefined)?.code)
      const result = answered.get(b.id!)
      if (!input) { if (result === undefined) return undefined; continue }
      if (result !== undefined && !/^\(dispatched #\d+\)$/.test(result.trim())) continue
      const q = firstQuestion(input)
      if (calls.some(c => c.at > at && c.b.name === 'AskUserQuestion' && c.b.id!.startsWith('repl_') && firstQuestion(c.b.input) === q)) continue
      return questionAsk(`repl_${b.id}`, input)
    }
    if (answered.has(b.id!) || b.name === 'Poll') continue
    if (b.name === 'AskUserQuestion' && b.input && typeof b.input === 'object') return questionAsk(b.id!, b.input as Obj)
    // Plan approval choices depend on the mode: screenAsk reads them.
    if (b.name === 'ExitPlanMode') return undefined
    if (/permission prompt|input needed|request/i.test(waitingFor ?? '')) {
      const tool = b.name!
      const ask = permissionAsk({ tool_name: tool, tool_input: b.input }, Number.parseInt(b.id!.slice(-8), 16) || Date.now())
      return ask ? { ...ask, id: b.id! } : undefined
    }
    return undefined
  }
  return undefined
}

/** The plan in the lead's ExitPlanMode call, while that call is still open. */
export function openPlan(transcriptTail: string): string | undefined {
  const rows = parsedRows(transcriptTail)
  const last = rows.flatMap(row => row.type === 'assistant' && !row.isSidechain ? blocks(row).filter(b => b.type === 'tool_use' && b.id) : []).at(-1)
  const plan = last?.name === 'ExitPlanMode' && !results(rows).has(last.id!) ? (last.input as Obj | undefined)?.plan : undefined
  return typeof plan === 'string' ? plan : undefined
}

/** The plan a Codex turn ended on. Its Stop hook leaves the plan out; the rollout keeps it as an item of that turn. */
export function codexPlan(rolloutTail: string, turn: string): string | undefined {
  const items = parsedRows(rolloutTail).map(r => (r as { payload?: { type?: string; turn_id?: string; item?: { type?: string; text?: unknown } } | null }).payload)
  const text = items.reverse().find(p => p?.type === 'item_completed' && p.turn_id === turn && p.item?.type === 'Plan')?.item?.text
  return typeof text === 'string' ? text : undefined
}

/** True while the screen still shows the dialog a screen_ card was read from. */
export function stillShown(ask: Ask, screenText?: string): boolean {
  const seen = screenText ? screenAsk(screenText) : undefined
  return !!seen && seen.preview === ask.preview && seen.options.join('\n') === ask.options.join('\n')
}

/** Reads the numbered choices of a visible terminal dialog. */
export function screenAsk(screenText: string): Ask | undefined {
  const text = screenText.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
  const lines = text.split('\n').map(line => line.trimEnd())
  let footer = -1
  lines.forEach((line, i) => { if (/Enter to select|Esc to cancel/i.test(line)) footer = i })
  if (footer < 0) return undefined
  const option = /^\s*(?:❯|>|\*)?\s*(\d+)[.)]\s+(.+?)\s*$/
  let start = footer - 1
  while (start >= 0 && !lines[start].trim()) start--
  while (start >= 0 && option.test(lines[start])) start--
  start++
  const found = lines.slice(start, footer).map(line => option.exec(line)).filter((m): m is RegExpExecArray => !!m)
  if (found.length < 2 || found.some((m, i) => Number(m[1]) !== i + 1)) return undefined
  let end = start - 1
  while (end >= 0 && !lines[end].trim()) end--
  let begin = end
  while (begin > 0 && lines[begin - 1].trim()) begin--
  const preview = lines.slice(begin, end + 1).map(line => line.trim()).join(' ')
  if (!preview) return undefined
  const title = /exit plan mode|proceed/i.test(preview) ? 'Plan approval' : /trust.*folder|folder.*trust/i.test(preview) ? 'Folder trust' : /permission|wants to use|allow.*access/i.test(preview) ? 'Permission' : /mcp|elicitation/i.test(preview) ? 'MCP elicitation' : 'Prompt'
  const options = found.map(m => m[2].replace(/^\[.*?\]\s*/, '').trim())
  const id = `screen_${preview.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 48)}`
  return { id, kind: title === 'Permission' ? 'permission' : 'select', tool: title, preview, options }
}
