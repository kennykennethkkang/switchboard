// Types for gain.mjs, so Switchboard's learn.ts can import it.
type Row = { pass: boolean[]; items?: number }
type Side = Record<string, Row>
export type Gain = { mean: number; low: number; high: number; items: number }
export function perItem(t: Row): number[]
export function gainOf(base: Side, cand: Side): Gain | undefined
export function gainText(g: Gain | undefined): string
