import type { TestProfile } from './hub-types'

type Device = TestProfile['crowd']['device']
const KEYS = ['phone', 'desktop', 'tablet'] as const

/** Moves one share and rescales the other two so the three always sum to 100. */
export function rebalance(d: Device, key: keyof Device, raw: number): Device {
  const v = Math.max(0, Math.min(100, Math.round(raw)))
  const [a, b] = KEYS.filter(k => k !== key)
  const rest = 100 - v, o = d[a] + d[b]
  const na = o === 0 ? Math.round(rest / 2) : Math.round((d[a] * rest) / o)
  return { ...d, [key]: v, [a]: na, [b]: rest - na }
}
