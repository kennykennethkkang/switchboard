import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as k from './src/kernels.ts'

let seed = 0
function rand(n: number) {
  seed ^= seed << 13
  seed ^= seed >>> 17
  seed ^= seed << 5
  return (seed >>> 0) % n
}
const list = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i))
function ranges(n: number, q: number) {
  return list(q, i => {
    const l = rand(n), r = rand(n)
    return i % 5 ? [Math.min(l, r), Math.max(l, r) + 1] : [rand(Math.ceil(n / 4)), n - rand(Math.ceil(n / 4))]
  })
}
function tree(n: number, shape: number, cap: number) {
  return list(n - 1, j => {
    const v = j + 1, p = shape === 1 ? 0 : shape === 2 ? j : rand(v)
    return rand(2) ? [v, p, rand(cap)] : [p, v, rand(cap)]
  })
}
function pair(n: number) {
  const a = rand(n)
  return [a, (a + 1 + rand(n - 1)) % n]
}
function shuffle(a: number[]) {
  for (let i = 1; i < a.length; i++) {
    const j = rand(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
function small(name: string, check: (shape: number) => void) {
  for (const [shape, title] of ['mixed', 'uniform', 'structured'].entries()) test('[' + name + '] ' + title, () => {
    seed = 1234567 + shape
    for (let i = 0; i < 32; i++) check(i ? shape : 3)
  })
}

small('mirrors', s => {
  const n = s === 3 ? 1 : 1 + rand(23)
  const t = list(n, i => s === 2 ? 'abac'[i % 4] : 'abcd'[rand(s ? 1 : 4)]).join('')
  const q = [[0, n], ...ranges(n, 12)]
  const want = q.map(([l, r]) => {
    const words = new Set<string>()
    for (let c = l * 2; c < r * 2; c++) {
      let i = c >> 1, j = c - i
      while (i >= l && j < r && t[i] === t[j]) words.add(t.slice(i--, ++j))
    }
    return words.size
  })
  assert.deepEqual(k.mirrors(t, q), want)
})

small('runs', s => {
  const n = s === 3 ? 1 : 1 + rand(14)
  const a = list(n, i => s === 2 ? i - 5 : s ? -3 : rand(19) - 9)
  const obj = new k.Runs(a.slice())
  for (const [l, r] of ranges(n, 15)) {
    const b = 1 + rand(5)
    if (rand(3) === 0) obj.set(l, a[l] = rand(21) - 10)
    const dp = list(b + 1, () => Array(r + 1).fill(0))
    for (let j = 1; j <= b; j++) for (let i = l; i < r; i++) {
      let sum = 0
      dp[j][i + 1] = dp[j][i]
      for (let h = i; h >= l; h--) {
        sum += a[h]
        dp[j][i + 1] = Math.max(dp[j][i + 1], sum + dp[j - 1][h])
      }
    }
    assert.equal(obj.best(l, r, b), dp[b][r])
  }
})

small('network', s => {
  const n = s === 3 ? 2 : 2 + rand(7)
  const e = tree(n, s, 16).concat(list(s === 3 ? 0 : rand(10), () => [...pair(n), rand(12)]))
  if (s === 1) for (const a of e) a[2] = 0
  const q = list(12, i => [s === 2 ? i % 2 % e.length : rand(e.length), rand(17)])
  const costs = e.map(a => a[2])
  const want = q.map(([id, x]) => {
    costs[id] = x
    let total = 0
    const seen = new Set([0])
    while (seen.size < n) {
      let best = Infinity, next = -1
      e.forEach(([a, b], j) => {
        if (seen.has(a) !== seen.has(b) && costs[j] < best) {
          best = costs[j]
          next = seen.has(a) ? b : a
        }
      })
      total += best
      seen.add(next)
    }
    return total
  })
  assert.deepEqual(k.network(n, e, q), want)
})

small('match', s => {
  const word = (n: number) => list(n, i => s === 2 ? 'abca'[i % 4] : 'abc'[rand(s ? 1 : 3)]).join('')
  const a = word(s === 3 ? 1 : 1 + rand(7)), b = word(1 + rand(15))
  const q = [[0, b.length], ...ranges(b.length, 8)]
  const want = q.map(([l, r]) => {
    let best = 0
    for (let mask = 1; mask < 1 << a.length; mask++) {
      let p = l, count = 0
      for (let i = 0; i < a.length; i++) if (mask >> i & 1) {
        while (p < r && a[i] !== b[p]) p++
        if (p++ >= r) break
        count++
      }
      best = Math.max(best, count)
    }
    return best
  })
  assert.deepEqual(k.match(a, b, q), want)
})

small('codes', s => {
  const n = s === 3 ? 1 : 1 + rand(13)
  const m = [1, 3, 7, 9, 11, 13, 21, 9999][rand(8)]
  const e = tree(n, s, s === 1 ? 1 : 10)
  const obj = new k.Codes(n, e, m)
  const good = list(n, start => {
    const row = Array(n).fill(false)
    function visit(v: number, p: number, num: number) {
      row[v] = v !== start && num % m === 0
      for (let [a, b, d] of e) {
        if (b === v) [a, b] = [b, a]
        if (a === v && b !== p) visit(b, v, num * 10 + d)
      }
    }
    visit(start, -1, 0)
    return row
  })
  const on = new Set<number>()
  for (let i = 0; i < 24; i++) {
    const x = rand(n)
    if (!on.delete(x)) on.add(x)
    let count = 0
    for (const a of on) for (const b of on) if (good[a][b]) count++
    assert.equal(obj.toggle(x), count)
  }
})

small('freight', s => {
  const n = s === 3 ? 1 : 1 + rand(11), loads = 1 + rand(n)
  const a = list(n, i => s === 2 ? i : rand(s ? 1 : 100001)).sort((a, b) => a - b)
  function split(l: number, left: number): number {
    if (!left) return l === n ? 0 : Infinity
    let best = Infinity, cost = 0
    for (let i = l; i <= n - left; i++) {
      for (let j = l; j < i; j++) cost += a[i] - a[j]
      best = Math.min(best, cost + split(i + 1, left - 1))
    }
    return best
  }
  assert.equal(k.freight(a, loads), split(0, loads))
})

small('bundles', s => {
  const n = s === 3 ? 0 : 1 + rand(4)
  const a = list(1 << n, i => !i ? 0 : s === 1 ? 10006 : s === 2 ? i % 3 : rand(10007))
  const want = Array(a.length).fill(0)
  const size = a.map((_, i) => i.toString(2).split('1').length - 1)
  function choose(start: number, mask: number, units: number, ways: number) {
    if (units === size[mask] * 2) want[mask] = (want[mask] + ways) % 10007
    for (let i = start; i < a.length; i++) if (units + size[i] <= 2 * n) {
      choose(i + 1, mask | i, units + size[i], ways * a[i] % 10007)
    }
  }
  choose(1, 0, 0, 1)
  assert.deepEqual(k.bundles(a), want)
})

small('streaks', s => {
  const n = s === 3 ? 1 : 1 + rand(16)
  const a = list(n, i => i + 1)
  if (!s) shuffle(a)
  if (s === 1) a.reverse()
  const q = [[0, n], ...ranges(n, 10)]
  const want = q.map(([l, r]) => {
    let count = 0
    for (let i = l; i < r; i++) for (let j = i + 1; j <= r; j++) {
      const b = a.slice(i, j).sort((x, y) => x - y)
      if (b.every((x, h) => x === b[0] + h)) count++
    }
    return count
  })
  assert.deepEqual(k.streaks(a, q), want)
})

small('links', s => {
  const n = s === 3 ? 2 : 2 + rand(6)
  const e = tree(n, s, 16).concat(list(5, () => [...pair(n), rand(16)]))
  if (s === 1) for (const edge of e) edge[2] = 15
  const q = list(18, i => [s === 2 ? i % e.length : rand(e.length), rand(n), rand(n)])
  const active = new Set<number>()
  const want = q.map(([id, a, b]) => {
    if (!active.delete(id)) active.add(id)
    const reach = list(n, () => new Set<number>())
    reach[a].add(0)
    let changed = true
    while (changed) {
      changed = false
      for (const j of active) {
        const [v, w, x] = e[j]
        for (const [u, t] of [[v, w], [w, v]]) for (const y of reach[u]) if (!reach[t].has(x ^ y)) {
          reach[t].add(x ^ y)
          changed = true
        }
      }
    }
    return Math.max(-1, ...reach[b])
  })
  assert.deepEqual(k.links(n, e, q), want)
})

small('offers', s => {
  const a = list(s === 3 ? 1 : 1 + rand(16), i => s === 1 ? 7340032 : s === 2 ? i : rand(7340033))
  const want = Array(a.length).fill(0)
  function add(n: number, prev: number, ways: number) {
    for (let d = 1; d <= a.length - n; d++) if (d !== prev) {
      const x = ways * a[d - 1] % 7340033
      want[n + d - 1] = (want[n + d - 1] + x) % 7340033
      add(n + d, d, x)
    }
  }
  add(0, 0, 1)
  assert.deepEqual(k.offers(a), want)
})

small('outages', s => {
  const n = s === 3 ? 2 : 2 + rand(9)
  const e = list(n, i => [i, (i + 1) % n])
  if (s === 1) {
    e.length = 0
    for (const [u, v] of tree(n, 0, 1)) e.push([u, v], [v, u])
    e.push(...list(rand(n), () => pair(n)))
  }
  if (!s) e.push(...list(rand(3 * n), () => pair(n)))
  const want = list(n - 1, h => {
    const g = list(n, () => Array(n).fill(false))
    for (const [a, b] of e) if (a !== h + 1 && b !== h + 1) g[a][b] = true
    for (let v = 0; v < n; v++) for (let a = 0; a < n; a++) if (g[a][v]) {
      for (let b = 0; b < n; b++) g[a][b] ||= g[v][b]
    }
    return n - 1 - g[0].filter((x, i) => i && x && g[i][0]).length
  })
  assert.deepEqual(k.outages(n, e), want)
})

small('span', s => {
  const n = s === 3 ? 2 : 2 + rand(12)
  const e = tree(n, s, 11), colors = list(n, () => rand(s === 1 ? 1 : 3))
  const obj = new k.Span(colors, e.map(x => x.slice()))
  for (let i = 0; i < 14; i++) {
    const id = rand(n - 1), x = rand(11)
    e[id][2] = x
    let best = 0
    for (let u = 0; u < n; u++) {
      const dist = Array(n).fill(Infinity)
      dist[u] = 0
      for (let j = 1; j < n; j++) for (const [a, b, w] of e) {
        dist[a] = Math.min(dist[a], dist[b] + w)
        dist[b] = Math.min(dist[b], dist[a] + w)
      }
      for (let v = 0; v < n; v++) if (colors[v] !== colors[u]) best = Math.max(best, dist[v])
    }
    assert.equal(obj.change(id, x), best)
  }
})

type Feed = (answer: number | number[]) => void
function limit(name: string, ms: number, expected: number, run: (feed: Feed) => void) {
  test('[' + name + '] capacity', () => {
    seed = 987654321
    let hash = 0
    function add(x: number) {
      assert.ok(Number.isSafeInteger(x))
      hash = Math.imul(hash ^ x, 16777619) + Math.trunc(x / 4294967296) | 0
    }
    const start = process.cpuUsage()
    function check() {
      const { user, system } = process.cpuUsage(start)
      if (user + system > ms * 1000) assert.fail(name + ' exceeded ' + ms + ' ms CPU')
    }
    run(answer => {
      check()
      if (typeof answer === 'number') add(answer)
      else for (const x of answer) add(x)
    })
    check()
    assert.equal(hash, expected)
  })
}
function sizes(n: number) {
  const a = [n]
  while (n > 32) a.push(n = Math.floor(n * (n > 8000 ? 0.45 : 2 / 3)))
  return a.reverse()
}
limit('mirrors', 3250, -1520242465, feed => {
  for (const n of sizes(100000)) {
    const word = list(n, i => i < n / 3 ? 'a' : i < n * 0.7 ? 'abacaba'[i % 7] : 'abc'[rand(3)]).join('')
    feed(k.mirrors(word, ranges(n, n)))
  }
})
limit('runs', 4750, 498000486, feed => {
  const obj = new k.Runs(list(120000, i => i < 5000 ? 1000000 : rand(2000001) - 1000000))
  let x = 0
  for (let i = 0; i < 50000; i++) {
    if (i % 5 === 0) obj.set((rand(120000) + x) % 120000, rand(2000001) - 1000000)
    else x = obj.best((x + rand(40000)) % 40000, 80001 + rand(40000), 1 + rand(5))
    feed(x)
  }
})
limit('network', 4250, 477251092, feed => {
  for (const n of sizes(12000)) {
    const e = tree(n, 0, 1000001).concat(list(n + 1, () => [...pair(n), rand(1000001)]))
    feed(k.network(n, e, list(2 * n, i => [i % 4 ? rand(e.length) : i % 73 % n, rand(1000001)])))
  }
})
limit('match', 2250, 55386934, feed => {
  const word = (n: number) => list(n, () => 'abcdefghi'[rand(9)]).join('')
  for (const n of sizes(40000)) feed(k.match(word(Math.min(600, n)), word(n), ranges(n, Math.floor(n * 2.5))))
})
limit('codes', 6750, 1496256809, feed => {
  const e = tree(30000, 2, 10)
  for (let i = 15000; i < e.length; i++) e[i] = [rand(i + 1), i + 1, rand(10)]
  const obj = new k.Codes(30000, e, 9973)
  let x = 0
  for (let i = 0; i < 100000; i++) feed(x = obj.toggle((rand(30000) + x) % 30000))
})
limit('freight', 2750, -1323909416, feed => {
  for (const n of sizes(40000)) {
    const a = list(n, () => rand(100001)).sort((a, b) => a - b)
    feed(k.freight(a, Math.floor(n * 0.31)))
  }
})
limit('bundles', 1500, -1516746184, feed => {
  for (let n = 6; n <= 16; n++) feed(k.bundles(list(1 << n, i => i ? rand(10007) : 0)))
})
limit('streaks', 4250, 154493339, feed => {
  for (const n of sizes(150000)) {
    const a = list(n, i => i + 1)
    for (let i = 0; i + 63 < n / 3; i += 64) a.splice(i, 64, ...shuffle(a.slice(i, i + 64)))
    feed(k.streaks(a, ranges(n, n)))
  }
})
limit('links', 1750, 331860235, feed => {
  for (const n of sizes(30000)) {
    const cap = n < 4000 ? 8 : 65536
    const e = tree(n, 0, cap).concat(list(n + 1, () => [...pair(n), rand(cap)]))
    const q = list(n * 2, i => [i < n ? i : i % 3 ? rand(e.length) : rand(n), rand(n), rand(n)])
    feed(k.links(n, e, q))
  }
})
limit('offers', 11250, 1936075815, feed => {
  for (const n of sizes(98304)) feed(k.offers(list(n, () => rand(7340033))))
})
limit('outages', 4750, -1485386625, feed => {
  for (const n of sizes(100000)) {
    const e: number[][] = []
    for (let i = 0; i < n; i += 100) {
      const end = Math.min(n, i + 100)
      for (let j = i; j + 1 < end; j++) e.push([j, j + 1])
      if (end > i + 1) e.push([end - 1, i])
      if (i) e.push([i - 1, i], [i, i - 1])
    }
    for (let i = 0; i < n; i++) {
      const base = Math.floor(i / 100) * 100, size = Math.min(100, n - base)
      if (size > 1) for (let j = 0; j < (i % 100 > 1 ? 2 : 1); j++) e.push(pair(size).map(v => base + v))
    }
    feed(k.outages(n, e))
  }
})
limit('span', 6000, -1835934105, feed => {
  for (const n of sizes(50000)) {
    const obj = new k.Span(list(n, i => i % 13 ? 0 : rand(100001)), tree(n, n === 50000 ? 0 : 2, 1000001))
    let x = 0
    for (let i = 0; i < n; i++) feed(x = obj.change((x + rand(n - 1)) % (n - 1), rand(1000001)))
  }
})
