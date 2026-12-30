import type { HubState } from './hub-types'

/** next, with prev's object for every top-level field that did not change, so memos keyed on hub.todos and the rest
 * hold across ticks; prev itself when nothing changed. A fresh 370 KB state mostly differs only in progress. */
export function keepSame(prev: HubState | null, next: HubState): HubState {
  if (!prev) return next
  const p = prev as unknown as Record<string, unknown>
  const out: Record<string, unknown> = {}
  let same = Object.keys(p).length === Object.keys(next).length
  for (const [k, v] of Object.entries(next)) {
    const old = p[k]
    const keep = old === v || (k in p && JSON.stringify(old) === JSON.stringify(v))
    out[k] = keep ? old : v
    if (!keep) same = false
  }
  return same ? prev : (out as unknown as HubState)
}

/** How to turn one JSON value into another. v: take it whole; o: patch these keys, keep the rest, and k: the keys in order when they are not the old ones;
 * a: the new list, as runs [start, count] of the old one, patched old items (f: which) and new values. */
export type Patch = { v: unknown } | { o: Record<string, Patch>; k?: string[] } | { a: ([number, number] | { f: number; p: Patch } | { v: unknown })[] }
/** patch: fields too big to send whole for a small change. */
export type Delta = { set: Record<string, unknown>; del: string[]; patch?: Record<string, Patch> }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const idOf = (v: unknown) => isObj(v) ? v.sessionId ?? v.id ?? v.path : undefined

/** The patch from one parsed JSON value to another. */
export function diffJson(old: unknown, next: unknown): Patch {
  if (isObj(old) && isObj(next)) {
    const o = Object.entries(next).flatMap(([k, v]): [string, Patch][] => !Object.hasOwn(old, k) ? [[k, { v }]] : JSON.stringify(old[k]) === JSON.stringify(v) ? [] : [[k, diffJson(old[k], v)]])
    const k = Object.keys(next)
    return { o: Object.fromEntries(o), ...(JSON.stringify(k) === JSON.stringify(Object.keys(old)) ? {} : { k }) }
  }
  if (!Array.isArray(old) || !Array.isArray(next)) return { v: next }
  const at = new Map(old.map((v, i) => [JSON.stringify(v), i])), byId = new Map(old.map((v, i) => [idOf(v), i]))
  const a: Extract<Patch, { a: unknown }>['a'] = []
  for (const v of next) {
    const same = at.get(JSON.stringify(v)), last = a.at(-1), id = idOf(v)
    const f = id === undefined ? undefined : byId.get(id)
    if (same === undefined) a.push(f === undefined ? { v } : { f, p: diffJson(old[f], v) })
    else if (Array.isArray(last) && last[0] + last[1] === same) last[1]++
    else a.push([same, 1])
  }
  return { a }
}

/** old with a patch applied; what did not change keeps its object. */
export function patchJson(old: unknown, p: Patch): unknown {
  if ('v' in p) return p.v
  if ('a' in p) {
    const from = old as unknown[]
    return p.a.flatMap(x => Array.isArray(x) ? from.slice(x[0], x[0] + x[1]) : ['v' in x ? x.v : patchJson(from[x.f], x.p)])
  }
  const from = old as Record<string, unknown>
  return Object.fromEntries((p.k ?? Object.keys(from)).map(k => [k, Object.hasOwn(p.o, k) ? patchJson(from[k], p.o[k]) : from[k]]))
}

/** prev with a proxy delta applied: set fields replaced, del fields dropped, patch fields changed in place, every other field the same object. */
export function applyDelta(prev: HubState, d: Delta): HubState {
  const from = prev as unknown as Record<string, unknown>
  const out = { ...from, ...d.set }
  for (const [k, p] of Object.entries(d.patch ?? {})) out[k] = patchJson(from[k], p)
  for (const k of d.del) delete out[k]
  return out as unknown as HubState
}
