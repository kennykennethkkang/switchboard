import type { LocalModel } from './types'

const API = 'http://127.0.0.1:11434/api/ps'
const RUNNING_POLL_MS = 10_000
const IDLE_POLL_MS = 60_000

type Reply = { ok: boolean; json(): Promise<unknown> }
type Fetch = (url: string, init?: RequestInit) => Promise<Reply>
type Timer = ReturnType<typeof setTimeout>
type Options = { fetch?: Fetch; setTimeout?: typeof setTimeout; clearTimeout?: typeof clearTimeout }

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
