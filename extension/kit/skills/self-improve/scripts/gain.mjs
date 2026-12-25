// The gain of a candidate over its baseline, for self-improve.mjs and Switchboard's Learn (extension/src/hub/learn.ts).
// passes per checklist item, summed over repeated runs
export const perItem = t => { const n = t.items || t.pass.length, c = new Array(n).fill(0); t.pass.forEach((p, i) => { if (p) c[i % n]++ }); return c }

// Mean pass-rate change per checklist item with its 95% interval, paired by item. Items of one task move together, so the real interval is somewhat wider.
export function gainOf(base, cand) {
  const runs = t => t.pass.length / (t.items || t.pass.length)
  const diffs = Object.keys(base).filter(id => cand[id]).flatMap(id => { const c = perItem(cand[id]); return perItem(base[id]).map((n, k) => (c[k] || 0) / runs(cand[id]) - n / runs(base[id])) })
  const n = diffs.length
  if (n < 3) return undefined
  const mean = diffs.reduce((a, x) => a + x, 0) / n
  const se = Math.sqrt(diffs.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1) / n)
  // no spread, nothing to say about chance
  if (se < 1e-9) return undefined
  // Student's t for n - 1 degrees of freedom, within 0.06 from 3 items up
  const t = 1.96 + 2.4 / (n - 2)
  return { mean, low: mean - t * se, high: mean + t * se, items: n }
}
const points = x => Math.round(100 * x)
export const gainText = g => g ? `, gain ${points(g.mean)} points (95%: ${points(g.low)} to ${points(g.high)})${g.low > 0 || !points(g.mean) ? '' : ', could be chance'}` : ''
