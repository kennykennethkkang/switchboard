/** The memory map's brain panels: stats, a 30 day timeline, rules from corrections, the vault and the change ticker. Pure, from the graph. */
import { GROUPS, ago, graphCounts, groupOf, type GraphNode, type Group, type MemoryGraph } from './memory-graph'

const NOTE = new Set<GraphNode['kind']>(['memory', 'wiki', 'raw', 'rule'])
const isNote = (n: GraphNode) => NOTE.has(n.kind)
const pad = (v: number) => String(v).padStart(2, '0')
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const label = (g: Group) => GROUPS.find(x => x.id === g)!.label

/** When a note last changed, in ms; a bare day is local midnight. Undefined when modified is missing or unreadable. */
export function when(n: GraphNode): number | undefined {
  const m = n.modified?.trim()
  if (!m) return undefined
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(m)
  const t = day ? new Date(+day[1]!, +day[2]! - 1, +day[3]!).getTime() : Date.parse(m)
  return Number.isFinite(t) ? t : undefined
}

// Dated notes, newest first.
const newest = (ns: GraphNode[]) => ns.map(node => ({ node, t: when(node) })).filter((x): x is { node: GraphNode; t: number } => x.t !== undefined).sort((a, b) => b.t - a.t)

/** sourced: the share of memory notes with a from edge to the chat that wrote them (only memory notes can have one). */
export function brainStats(g: MemoryGraph, home: (n: GraphNode) => string) {
  const notes = g.nodes.filter(isNote), mem = notes.filter(n => n.kind === 'memory')
  const from = new Set(g.edges.filter(e => e.kind === 'from').map(e => e.source))
  return {
    notes: notes.length,
    links: graphCounts(g).links,
    places: new Set(notes.map(home)).size,
    sourced: mem.length ? mem.filter(n => from.has(n.id)).length / mem.length : 0,
    unproven: notes.filter(n => n.unproven).length,
  }
}

/** Notes written or changed per local day, the last `days` days, oldest first, split by group. */
export function perDay(g: MemoryGraph, now = Date.now(), days = 30) {
  const d0 = new Date(now)
  const out = Array.from({ length: days }, (_, i) => ({ day: dayOf(new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - (days - 1 - i))), total: 0, by: {} as Partial<Record<Group, number>> }))
  const at = new Map(out.map(x => [x.day, x]))
  for (const { node, t } of newest(g.nodes.filter(isNote))) {
    const b = at.get(dayOf(new Date(t)))
    if (!b) continue
    const k = groupOf(node)
    b.total++; b.by[k] = (b.by[k] ?? 0) + 1
  }
  return out
}

/** Newest live feedback notes (rules learned from corrections), with the chat that wrote each when it is known. */
export function newestFeedback(g: MemoryGraph, max = 5) {
  const chat = new Map(g.nodes.filter(n => n.kind === 'chat').map(n => [n.id, n.label]))
  const src = new Map(g.edges.filter(e => e.kind === 'from' && chat.has(e.target)).map(e => [e.source, chat.get(e.target)!]))
  const fb = g.nodes.filter(n => n.kind === 'memory' && n.type === 'feedback' && !n.superseded)
  const dated = newest(fb), rest = fb.filter(n => when(n) === undefined).sort((a, b) => a.label.localeCompare(b.label))
  return [...dated, ...rest.map(node => ({ node, t: undefined as number | undefined }))].slice(0, max).map(x => ({ ...x, chat: src.get(x.node.id) }))
}

/** The newest note changes, for the ticker. */
export const tickerItems = (g: MemoryGraph, now = Date.now(), max = 12) =>
  newest(g.nodes.filter(isNote)).slice(0, max).map(({ node, t }) => ({ id: node.id, group: groupOf(node), kind: label(groupOf(node)), name: node.label, age: ago(t, now) }))

/** Wiki and source counts, and the vault pages newest first (undated last). */
export function vaultSummary(g: MemoryGraph, max = 4) {
  const pages = g.nodes.filter(n => n.kind === 'wiki' || n.kind === 'raw')
  const dated = newest(pages).map(x => x.node)
  return { wiki: pages.filter(n => n.kind === 'wiki').length, raw: pages.filter(n => n.kind === 'raw').length, newest: [...dated, ...pages.filter(n => !dated.includes(n))].slice(0, max) }
}

/** The vault log's lines (graph.log, newest first) split into day and text; [[page]] reads as its name and the first one in the graph opens. */
export function logRows(g: MemoryGraph, max = 5) {
  const byName = new Map(g.nodes.filter(n => n.kind === 'wiki' || n.kind === 'raw').map(n => [n.label.toLowerCase(), n.id]))
  return (g.log ?? []).slice(0, max).map(line => {
    const m = /^(\d{4}-\d{2}-\d{2}):?\s+(.*)$/.exec(line)
    const body = m ? m[2]! : line
    const names = [...body.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)].map(x => x[1]!.trim())
    return { day: m ? m[1]! : '', text: body.replace(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g, '$1'), id: names.map(s => byName.get(s.toLowerCase())).find(Boolean) }
  })
}
