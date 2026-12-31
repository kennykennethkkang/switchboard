import { isCloud, isNemotron, OLLAMA_URL, type NemotronRef } from './nemotron'

export const validAiSetting = (key: 'mainAi' | 'nemotronModel', value: unknown) => value === null || (key === 'mainAi'
  ? value === 'claude' || value === 'codex' || value === 'nemotron'
  : typeof value === 'string' && isNemotron(value))

export const NVIDIA = 'switchboard_nvidia'
export const OLLAMA = 'switchboard_ollama'
export const CONTEXT = 32768
/** What hosted Lightning serves (Fireworks and Pi list 262k; the model card says up to 1M). */
export const HOSTED_CONTEXT = 262144
export const localCopy = (name: string) => 'switchboard-' + name.replace(':', '-')

const sources = new Map<string, string>()
export function rememberSource(name: string) {
  sources.set(localCopy(name), name)
}

export function rolloutRef(provider?: string, model?: string): NemotronRef | undefined {
  if (!model) return
  let ref: string | undefined
  if (provider === NVIDIA) ref = 'nvidia:' + model.replace(/^nvidia\//, '')
  if (provider === OLLAMA) {
    // A cold start can read the rollout before /api/tags returns.
    const copy = model.replace(/:latest$/, '')
    const source = sources.get(copy) ?? copy.slice(12).replace(/^(nemotron-.+)-([^-]+)$/, '$1:$2')
    ref = 'local:' + (model.startsWith('switchboard-') ? source : model)
  }
  return isNemotron(ref) ? ref : undefined
}

/** A proxy set for the shell would carry a local chat's requests off this Mac. */
export function localEnv(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const skip = [env.NO_PROXY || env.no_proxy, '127.0.0.1', 'localhost'].filter(Boolean).join(',')
  return { NO_PROXY: skip, no_proxy: skip }
}
/** The same again on top of the shell's own startup files, which run after the terminal's environment is set. */
export const SKIP_PROXY = ['NO_PROXY', 'no_proxy'].map(n => `export ${n}="$${n},127.0.0.1,localhost"`).join('\n')

const creating = new Map<string, Promise<string | undefined>>()
export function ensureLocal(name: string): Promise<string | undefined> {
  const pending = creating.get(name)
  if (pending) return pending
  const ready = prepare(name).finally(() => creating.delete(name))
  creating.set(name, ready)
  return ready
}

type Show = { parameters?: string; remote_host?: string }
async function prepare(from: string): Promise<string | undefined> {
  const model = localCopy(from), away = `${from} runs on Ollama's servers, not on this Mac. Pick another model`
  if (isCloud(from)) return away
  const post = (route: string, data: object) => fetch(OLLAMA_URL + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal: AbortSignal.timeout(5000),
  })
  try {
    const copy = await post('/api/show', { model })
    if (!copy.ok && copy.status !== 404) return 'Ollama could not check ' + model
    const has: Show = copy.ok ? await copy.json() as Show : {}
    if (has.remote_host) return away
    if (Number(/^num_ctx\s+(\d+)/m.exec(has.parameters ?? '')?.[1]) !== CONTEXT) {
      // Ollama can pull a missing source during create.
      const source = await post('/api/show', { model: from })
      if (!source.ok) return 'Ollama could not find ' + from + '. Download it in Settings, Local models'
      if ((await source.json() as Show).remote_host) return away
      const made = await post('/api/create', { model, from, parameters: { num_ctx: CONTEXT }, stream: false })
      if (!made.ok) return 'Ollama could not create ' + model + '. Update Ollama or free some disk space, then try again'
      const now = await post('/api/show', { model })
      if (!now.ok) return 'Ollama could not check ' + model
      if ((await now.json() as Show).remote_host) return away
    }
    rememberSource(from)
  } catch { return 'Ollama is not running. Start it, then try again' }
}
