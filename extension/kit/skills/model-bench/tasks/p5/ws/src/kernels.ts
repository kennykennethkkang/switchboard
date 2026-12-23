/** For each range count distinct nonempty substrings equal to their reversal
 * wholly inside it. Lowercase a-z, 1..100000 letters and 1..100000 ranges.
 * CPU 3250 ms across calls totaling at most 300000 of each. */
export function mirrors(text: string, ranges: number[][]): number[] {
  return ranges.map(([l, r]) => {
    const seen = new Set<string>()
    for (let i = l; i < r; i++) for (let j = i + 1; j <= r; j++) {
      const part = text.slice(i, j)
      if (part === [...part].reverse().join('')) seen.add(part)
    }
    return seen.size
  })
}

/** Replace a reading with set(i,x). best(l,r,k) returns the maximum total
 * of at most k disjoint contiguous segments inside [l,r). 1 <= k <= 5.
 * 1..120000 readings in [-1000000,1000000], up to 50000 calls depending
 * on earlier answers. CPU 4750 ms per instance. */
export class Runs {
  a: number[]
  constructor(a: number[]) { this.a = a.slice() }
  set(i: number, x: number) { this.a[i] = x }
  best(l: number, r: number, k: number): number {
    const best = Array(k + 1).fill(0)
    const end = Array(k + 1).fill(0)
    for (let i = l; i < r; i++) for (let j = k; j; j--) {
      end[j] = Math.max(end[j], best[j - 1]) + this.a[i]
      best[j] = Math.max(best[j], end[j])
    }
    return best[k]
  }
}

/** After each permanent [edge,newPrice], return the least total price of
 * a set of links connecting all n sites. Connected undirected [u,v,price]
 * links, parallel allowed, u != v. Prices 0..1000000. 2..12000 sites,
 * 1..24000 edges, 1..24000 changes. CPU 4250 ms across calls totaling
 * at most 36000 sites, 72000 edges and 72000 changes. */
export function network(n: number, edges: number[][], changes: number[][]): number[] {
  const price = edges.map(e => e[2])
  return changes.map(([id, x]) => {
    price[id] = x
    const part = Array.from({ length: n }, (_, i) => i)
    let sum = 0
    for (const i of price.keys().toArray().sort((a, b) => price[a] - price[b])) {
      const [u, v] = edges[i], a = part[u], b = part[v]
      if (a === b) continue
      sum += price[i]
      for (let j = 0; j < n; j++) if (part[j] === b) part[j] = a
    }
    return sum
  })
}

/** For each range of b, return the greatest length obtainable both from
 * that slice and from a by deleting any letters without reordering.
 * Lowercase a-z. 1..600 letters in a, 1..40000 in b, 1..100000 ranges.
 * CPU 2250 ms across calls totaling at most 120000 letters in b and
 * 300000 ranges. */
export function match(a: string, b: string, ranges: number[][]): number[] {
  return ranges.map(([l, r]) => {
    let row = Array(r - l + 1).fill(0)
    for (const c of a) {
      const next = [0]
      for (let j = l; j < r; j++) next.push(c === b[j] ? row[j - l] + 1 : Math.max(next[j - l], row[j - l + 1]))
      row = next
    }
    return row[r - l]
  })
}

function roads(n: number, edges: number[][]) {
  const adj: number[][][] = Array.from({ length: n }, () => [])
  for (const [a, b, x] of edges) {
    adj[a].push([b, x])
    adj[b].push([a, x])
  }
  return adj
}

/** Tree of n sites with undirected [u,v,digit] roads (0..9). Initially
 * all sites are off. Flip site i and return the number of ordered pairs
 * of distinct on sites whose road digits, read in travel order, form a
 * multiple of m including zero. 1..30000 sites, 1 <= m <= 10000 coprime
 * to 10. Up to 100000 toggles depending on earlier answers. CPU 6750 ms
 * per instance. */
export class Codes {
  adj: number[][][]
  m: number
  on = new Set<number>()
  constructor(n: number, edges: number[][], m: number) {
    this.adj = roads(n, edges)
    this.m = m
  }
  toggle(i: number): number {
    if (!this.on.delete(i)) this.on.add(i)
    let count = 0
    for (const start of this.on) {
      const stack = [[start, -1, 0]]
      while (stack.length) {
        const [v, p, x] = stack.pop()!
        if (v !== start && this.on.has(v) && !x) count++
        for (const [w, d] of this.adj[v]) if (w !== p) stack.push([w, v, (10 * x + d) % this.m])
      }
    }
    return count
  }
}

/** Split sorted (nondecreasing) delivery positions into exactly k nonempty
 * consecutive loads. Minimize the sum over loads of the distances between
 * every unordered pair in that load. 1 <= k <= n <= 40000, positions
 * 0..100000. CPU 2750 ms across calls totaling at most 120000 positions. */
export function freight(a: number[], k: number): number {
  const dp = Array(a.length + 1).fill(Infinity)
  dp[0] = 0
  for (let t = 1; t <= k; t++) for (let i = a.length; i >= t; i--) {
    dp[i] = Infinity
    let cost = 0, sum = 0
    for (let j = i - 1; j >= t - 1; j--) {
      cost += sum - (i - 1 - j) * a[j]
      sum += a[j]
      dp[i] = Math.min(dp[i], dp[j] + cost)
    }
  }
  return dp[a.length]
}

/** Each of n products owns a different bit. Pack s contains one unit of
 * each product in its mask and has choices[s] variants. For each mask t
 * count unordered purchases covering exactly those products with twice
 * as many total units as distinct products. Packs may overlap. Buy at
 * most one variant per pack mask. Return residues modulo 10007.
 * choices has length 2^n, 0 <= n <= 16, entries 0..10006, choices[0] = 0.
 * CPU 1500 ms across calls totaling fewer than 131072 entries. */
export function bundles(choices: number[]): number[] {
  const n = Math.log2(choices.length)
  const units = choices.map((_, i) => i.toString(2).replaceAll('0', '').length)
  const ways = choices.map(() => Array(2 * n + 1).fill(0))
  ways[0][0] = 1
  for (let s = 1; s < choices.length; s++) {
    for (let j = 2 * n; j >= units[s]; j--) for (let i = 0; i < choices.length; i++) {
      ways[i | s][j] = (ways[i | s][j] + ways[i][j - units[s]] * choices[s]) % 10007
    }
  }
  return ways.map((row, i) => row[2 * units[i]])
}

/** A permutation of 1..n gives serial numbers in arrival order. For each
 * range count nonempty contiguous slices inside it whose serial numbers
 * form a consecutive set. 1..150000 arrivals and 1..150000 ranges.
 * CPU 4250 ms across calls totaling at most 450000 of each. */
export function streaks(a: number[], ranges: number[][]): number[] {
  return ranges.map(([l, r]) => {
    let count = 0
    for (let i = l; i < r; i++) {
      let lo = a[i], hi = lo
      for (let j = i; j < r; j++) {
        lo = Math.min(lo, a[j])
        hi = Math.max(hi, a[j])
        if (hi - lo === j - i) count++
      }
    }
    return count
  })
}

/** Undirected [u,v,label] links start disabled. For each [id,a,b] flip
 * link id then return the greatest bitwise XOR of labels on any walk
 * from a to b, or -1 if unreachable. Repeats and empty walks allowed.
 * Parallel links allowed, u != v. Labels 0..65535. 2..30000 sites,
 * 1..60000 links, 1..60000 steps. CPU 1750 ms across calls totaling
 * at most 90000 sites, 180000 links and 180000 steps. */
export function links(n: number, edges: number[][], steps: number[][]): number[] {
  const active = new Set<number>()
  return steps.map(([id, a, b]) => {
    if (!active.delete(id)) active.add(id)
    const adj = roads(n, Array.from(active, i => edges[i]))
    const seen = new Set<number>()
    const stack = [[a, 0]]
    let best = -1
    while (stack.length) {
      const [v, x] = stack.pop()!
      if (seen.has(v * 65536 + x)) continue
      seen.add(v * 65536 + x)
      if (v === b) best = Math.max(best, x)
      for (const [w, y] of adj[v]) stack.push([w, x ^ y])
    }
    return best
  })
}

/** For each total duration 1..n count ordered schedules of offers with
 * that duration. Adjacent offers must have different durations. A d-day
 * offer has variants[d-1] choices each time it appears. Return residues
 * modulo 7340033. 1..98304 entries in 0..7340032. CPU 11250 ms across
 * calls totaling at most 294912 entries. */
export function offers(variants: number[]): number[] {
  const total = [1]
  for (let i = 1; i <= variants.length; i++) {
    let sum = 0
    for (let d = 1; d <= i; d++) {
      let tail = 0
      for (let j = i % d; j < i; j += d) {
        tail = (total[j] - tail + 7340033) * variants[d - 1] % 7340033
      }
      sum += tail
    }
    total.push(sum % 7340033)
  }
  return total.slice(1)
}

/** All n stations can reach each other via directed [from,to] routes.
 * For each i from 1 to n-1 independently close station i and its routes.
 * Count stations other than 0 that can no longer make a round trip to 0,
 * including i itself. Parallel routes allowed, from != to. 2..100000
 * stations, n..300000 routes. CPU 4750 ms across calls totaling at most
 * 300000 stations and 900000 routes. */
export function outages(n: number, edges: number[][]): number[] {
  const adj: number[][] = Array.from({ length: n }, () => [])
  const back = adj.map(() => [] as number[])
  for (const [u, v] of edges) {
    adj[u].push(v)
    back[v].push(u)
  }
  return Array.from({ length: n - 1 }, (_, i) => {
    function reach(g: number[][]) {
      const seen = new Set([0])
      for (const v of seen) for (const w of g[v]) if (w !== i + 1) seen.add(w)
      return seen
    }
    const out = reach(adj), into = reach(back)
    return n - [...out].filter(v => into.has(v)).length
  })
}

/** Tree with undirected [u,v,length] roads and one color per site.
 * Permanently change road id to length x and return the longest distance
 * between sites of different colors (0 if none). 2..50000 sites,
 * colors 0..100000, lengths 0..1000000. Up to 50000 changes depending
 * on earlier answers. CPU 6000 ms across instances totaling at most
 * 150000 sites and 150000 changes. */
export class Span {
  colors: number[]
  edges: number[][]
  constructor(colors: number[], edges: number[][]) {
    this.colors = colors
    this.edges = edges.map(e => e.slice())
  }
  change(id: number, x: number): number {
    this.edges[id][2] = x
    const adj = roads(this.colors.length, this.edges)
    let best = 0
    for (let i = 0; i < adj.length; i++) {
      const stack = [[i, -1, 0]]
      while (stack.length) {
        const [v, p, d] = stack.pop()!
        if (this.colors[v] !== this.colors[i]) best = Math.max(best, d)
        for (const [w, y] of adj[v]) if (w !== p) stack.push([w, v, d + y])
      }
    }
    return best
  }
}
