import type { JobKind, LoadJob, LoadPoint, MacLoad, PastJob } from './hub-types'

const MIN = 60e3
// kind, name, where, chat, minutes ago it started, minutes it took, cores, result, usual time
type DemoRun = [JobKind, string, string | undefined, string | undefined, number, number, number, { ok?: boolean; failed?: number; total?: number }?, number?]
const ENDED: DemoRun[] = [
  ['test', 'pnpm run test:root', undefined, 'd-wrap', 56, 4, 2.4, { ok: false, failed: 2, total: 938 }], ['check', 'pnpm run typecheck', undefined, 'd-wrap', 57.5, 1.4, 1.3],
  ['test', 'pnpm run test:root', undefined, 'd-wrap', 44, 3.8, 2.5, { ok: true, total: 938 }], ['build', 'vite build', 'web', 'd-wrap', 39, 1.2, 2.1],
  ['test', 'vitest run cart', 'armasu', 'd-work', 48, 6, 1.6, { ok: true, total: 212 }], ['browser', 'node shots.mjs', 'checks', 'd-work', 36, 5, 1.2],
  ['emulator', 'firebase emulators:exec', 'armasu', 'd-work', 28, 9, 0.6], ['test', 'playwright test checkout', 'armasu', 'd-work', 27.5, 8, 1.9, { ok: false, failed: 1, total: 34 }],
  ['check', 'eslint', 'armasu', 'd-tree', 21, 0.8, 1.1], ['test', 'jest filters', 'armasu', 'd-close', 17, 2.5, 1.4, { ok: true, total: 88 }],
  ['test', 'tsx --test mac-load.test.ts', 'extension', 'd-wrap', 11, 0, 0, { ok: true, total: 28 }], ['build', 'next build', 'armasu', 'd-tree', 14, 3, 2.6],
]
const NOW: DemoRun[] = [
  ['test', 'pnpm test', 'extension', 'd-wrap', 3.6, 0, 3.1, undefined, 5.2 * MIN], ['test', 'vitest run', 'armasu', 'd-work', 1.4, 0, 1.3, undefined, 1.1 * MIN],
  ['browser', 'node checkout.mjs', 'checks', 'd-work', 0.8, 0, 0.9], ['server', 'next dev', 'armasu', 'd-work', 180, 0, 0.1], ['server', 'vite', undefined, undefined, 420, 0, 0],
  ['test', 'node --test sync.test.ts', undefined, undefined, 700, 0, 0],
]
const NAMES: Record<string, string> = { 'd-wrap': 'Accurate Done state', 'd-work': 'Fix login redirect v4', 'd-tree': 'Fix login (worktree)', 'd-close': 'Search filters' }
const wave = (i: number, k: number) => 0.5 + 0.5 * Math.sin(i / k + k)
const round = (n: number) => Math.round(n * 100) / 100

/** An hour of a busy Mac for the demo: the chart is made from the same runs the lists show. */
export function demoMacLoad(now: number): MacLoad {
  const chat = (id?: string) => (id ? { sessionId: id, chat: NAMES[id] } : {})
  const past = ENDED.map(([kind, name, where, id, ago, took, cores, said], i): PastJob => ({ id: `demo-${i}`, kind, name, ...(where ? { where } : {}), ...chat(id), startedAt: now - ago * MIN, endedAt: now - (ago - took) * MIN, cpuSec: Math.round(cores * took * 60), ...(took ? { peak: round(cores * 1.4), rss: 6e8 } : {}), ...said })).sort((a, b) => b.endedAt - a.endedAt)
  const jobs = NOW.map(([kind, name, where, id, ago, , cores, , usualMs], i): LoadJob => ({ id: `demo-now-${i}`, pid: 9000 + i, kind, name, ...(where ? { where } : {}), ...chat(id), startedAt: now - ago * MIN, cores, peak: round(cores * 1.3), cpuSec: Math.round(cores * ago * 60), rss: 4e8, procs: 6, ...(usualMs ? { usualMs } : {}) }))
  const runs = [...ENDED.map(r => ({ kind: r[0], id: r[3], from: r[4], to: r[4] - r[5], cores: r[6] })), ...NOW.map(r => ({ kind: r[0], id: r[3], from: r[4], to: 0, cores: r[6] }))]
  const hour = Array.from({ length: 120 }, (_, i): LoadPoint => {
    const ago = (119 - i) / 2, by: LoadPoint['by'] = { ai: round(0.3 + 0.3 * wave(i, 5)), quick: round(0.2 + 0.5 * wave(i, 3)), editor: round(0.6 + 0.3 * wave(i, 9)), system: round(0.5 + 0.4 * wave(i, 7)), rest: round(0.3 * wave(i, 4)) }, chats: Record<string, number> = { 'd-wrap': 0.2, 'd-work': 0.25 }
    for (const r of runs) if (ago <= r.from && ago >= r.to && r.cores) {
      const n = r.cores * (0.75 + 0.5 * wave(i, 2))
      by[r.kind] = round((by[r.kind] ?? 0) + n)
      if (r.id) chats[r.id] = round((chats[r.id] ?? 0) + n)
    }
    const sum = Object.values(by).reduce((a, b) => a + b, 0), fit = Math.min(1, 8 / sum), scale = <T extends Record<string, number>>(o: T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round(v * fit)])) as T
    return { at: now - ago * MIN, busy: round(Math.min(8, sum)), by: scale(by as Record<string, number>), chats: scale(chats), n: 2 }
  })
  const by: MacLoad['by'] = { test: 4.4, browser: 0.9, server: 0.1, quick: 0.4, ai: 0.5, editor: 0.7, system: 0.6, rest: 0.2 }
  return { at: now, cores: 8, ram: 16 * 2 ** 30, busy: 7.8, load: 31, heat: 1, memFree: 34, swapUsed: 5.8 * 2 ** 30, by, chats: { 'd-wrap': 3.4, 'd-work': 2.8 }, names: NAMES, jobs, past, hour }
}
