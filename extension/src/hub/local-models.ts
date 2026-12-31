import type { HubState, LocalModel } from './types'
import { isCloud, OLLAMA_URL } from './nemotron'

const API = OLLAMA_URL + '/api/ps'
const RUNNING_POLL_MS = 10_000
const IDLE_POLL_MS = 60_000

type Reply = { ok: boolean; json(): Promise<unknown> }
type Fetch = (url: string, init?: RequestInit) => Promise<Reply>
type Timer = ReturnType<typeof setTimeout>
type Options = { fetch?: Fetch; setTimeout?: typeof setTimeout; clearTimeout?: typeof clearTimeout }

export const pullable = (name: string, bytes: unknown): bytes is number =>
  name.length <= 100 && /^(?:[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(?::[\w.-]+)?$/i.test(name) &&
  !/(^|\/)switchboard-/i.test(name) && !isCloud(name) && typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0

export function parseLocalModels(value: unknown): LocalModel[] {
  const models = value && typeof value === 'object' && 'models' in value ? (value as { models: unknown }).models : undefined
  if (!Array.isArray(models)) return []
  return models.flatMap(row => {
    if (!row || typeof row !== 'object') return []
    const model = row as Record<string, unknown>
    if (typeof model.name !== 'string' || typeof model.size !== 'number' || !Number.isFinite(model.size) || model.size < 0) return []
    return [{ name: model.name, bytes: model.size, ...(typeof model.expires_at === 'string' ? { until: model.expires_at } : {}) }]
  })
}

type Tag = { name: string; size?: unknown; remote_host?: string; details?: { parent_model?: string } }
/** names: every model here. pull: name to size of the ones another computer can pull. */
export type DeviceModels = { names: string[]; pull: Record<string, number> }

export function wanted(memoryGb: number, fit: string) {
  const bytes = fit.endsWith(':74b-a9b') ? 25e9 : fit.endsWith(':e4b') ? 7.9e9 : 4e9
  return [
    { name: fit, bytes, why: 'Nemotron chats' },
    { name: 'qwen3:4b-instruct-2507-q4_K_M', bytes: 2.5e9, why: 'Bulk ratings and quick checks' },
    ...(memoryGb >= 16 ? [{ name: 'gemma3:12b', bytes: 8.2e9, why: 'Drafts' }] : []),
  ].filter(m => m.bytes <= memoryGb * 2 ** 30 * 0.75)
}

export function localSetup(ollama: boolean, { names, pull }: DeviceModels, need: ReturnType<typeof wanted>): NonNullable<HubState['localSetup']> {
  const tag = (name: string) => name.replace(/:latest$/, '')
  const present = new Set(names.map(tag))
  const here = Object.entries(pull).filter(([name]) => present.has(tag(name))).map(([name, bytes]) => ({ name, bytes }))
  for (const { name, bytes } of need) {
    if (present.has(tag(name)) && !here.some(m => tag(m.name) === tag(name))) here.push({ name, bytes })
  }
  return { ollama, here, missing: need.filter(m => !present.has(tag(m.name))), folder: process.env.OLLAMA_MODELS || '~/.ollama/models' }
}

/** last: the answer while Ollama is closed. */
export async function deviceModels(last: DeviceModels = { names: [], pull: {} }, get: Fetch = fetch): Promise<DeviceModels> {
  try {
    const r = await get(OLLAMA_URL + '/api/tags', { signal: AbortSignal.timeout(3000) })
    const all = r.ok ? (await r.json() as { models?: Tag[] }).models : undefined
    if (!Array.isArray(all)) return last
    const rows = all.filter(m => typeof m?.name === 'string'), names = rows.map(m => m.name)
    // Ollama gives some pulled models a parent too (the build they came from), so one made here is told by a parent that is here as well.
    const made = (p?: string) => !!p && (names.includes(p) || names.includes(p + ':latest'))
    const pull = rows.flatMap(m => (!m.remote_host && !made(m.details?.parent_model) && pullable(m.name, m.size) ? [[m.name, m.size] as const] : []))
    return { names, pull: Object.fromEntries(pull.sort((a, b) => (a[0] < b[0] ? -1 : 1))) }
  } catch { return last }
}

export class LocalModelsPoller {
  private readonly fetcher: Fetch
  private readonly schedule: typeof setTimeout
  private readonly cancel: typeof clearTimeout
  private timer?: Timer
  private stopped = true
  private models?: LocalModel[]
  private sent?: string
  nextPollMs = IDLE_POLL_MS

  constructor(options: Options = {}) {
    this.fetcher = options.fetch ?? fetch
    this.schedule = options.setTimeout ?? setTimeout
    this.cancel = options.clearTimeout ?? clearTimeout
  }

  async poll(): Promise<LocalModel[] | undefined> {
    try {
      // a hung Ollama must not stop the ticks
      const response = await this.fetcher(API, { signal: AbortSignal.timeout(3000) })
      if (!response.ok) throw new Error('Ollama request failed')
      this.models = parseLocalModels(await response.json())
      this.nextPollMs = this.models.length ? RUNNING_POLL_MS : IDLE_POLL_MS
    } catch {
      this.models = undefined
      this.nextPollMs = IDLE_POLL_MS
    }
    return this.models
  }

  start(onState: (models: LocalModel[] | undefined) => void): void {
    if (!this.stopped) return
    this.stopped = false
    const tick = async () => {
      const models = await this.poll()
      if (this.stopped) return
      // unchanged reads skip set(), so an idle Ollama does not resend hub state
      const key = JSON.stringify(models ?? null)
      if (key !== this.sent) { this.sent = key; onState(models) }
      this.timer = this.schedule(() => { void tick() }, this.nextPollMs)
    }
    void tick()
  }

  dispose(): void {
    this.stopped = true
    if (this.timer) this.cancel(this.timer)
    this.timer = undefined
  }
}
