/** Nemotron chats: the Codex CLI on another model, hosted by NVIDIA or on this Mac through Ollama. No node imports, web/lib reads it too. */
export const NVIDIA_URL = 'https://integrate.api.nvidia.com/v1'
export const OLLAMA_URL = 'http://127.0.0.1:11434'

/** nvidia:<id without the nvidia/ owner> or local:<Ollama name>. */
export type NemotronRef = `nvidia:${string}` | `local:${string}`
export const isNemotron = (m?: string): m is NemotronRef => !!m && /^(nvidia|local):[\w.-]+(:[\w.-]+)?$/.test(m)

/** Shown until NVIDIA's own list is read. The first is the default. */
export const HOSTED: NemotronRef[] = ['nvidia:nemotron-3.5-lightning-30b-a3b', 'nvidia:nemotron-3.5-super-vl-120b-a12b', 'nvidia:nemotron-3-ultra-550b-a55b']

// Codex talks the Responses API: these answer on another route, or do not chat.
const NO_CHAT = /embed|guard|decision|reward|parse|rerank|bolt/

/** The hosted models Codex can run, from the ids of NVIDIA's /models. */
export const hostedRefs = (ids: string[]): NemotronRef[] =>
  ids.filter(id => /^nvidia\/nemotron-[\w.-]+$/.test(id) && !NO_CHAT.test(id)).map(id => `nvidia:${id.slice(7)}` as const)

/** The oldest Ollama that pulls every Bolt size. */
export const OLLAMA_MIN = '0.40.22'
/** The Bolt that fits: gb is the NVIDIA card's memory, or without one the machine's. NVIDIA lists the 74B for its own cards only, and on a 16 GB Mac with other apps open the 4B swaps. */
export const fitLocal = (gb: number, card: boolean) => `nemotron-3.5-bolt:${card && gb >= 23 ? '74b-a9b' : gb >= (card ? 5.5 : 23) ? 'e4b' : 'e2b'}`

/** The one next step before Nemotron can run. */
export const nemotronSetup = (fit: string, oldOllama = false) =>
  `Save an NVIDIA key in Sign-ins, or ${oldOllama ? `update Ollama to ${OLLAMA_MIN} or newer and ` : ''}download ${fit} in Settings, Local models`

/** An Ollama tag that runs on Ollama's servers. */
export const isCloud = (name: string) => /[:-]cloud$/i.test(name)
/** Its model answers on this Mac, so Switchboard's own helpers must not send its text to Claude. */
export const isLocal = (ref?: string) => !!ref?.startsWith('local:')

/** The Nemotron models Ollama runs here, from the names in its /api/tags. */
export const localRefs = (names: string[]): NemotronRef[] =>
  names.filter(n => /^nemotron-[\w.-]+(:[\w.-]+)?$/.test(n) && !/embed|guard/.test(n) && !isCloud(n)).map(n => `local:${n}` as const)

/** "Nemotron 3.5 Lightning 30B, NVIDIA" or "Nemotron 3.5 Bolt E2B, this Mac". */
export function nemotronLabel(ref: NemotronRef): string {
  const [where, ...rest] = ref.split(':')
  const words = rest.join('-').replace(/-a\d+b(?=-|$)/, '').replace(/-latest$/, '').split('-')
  return `${words.map(w => /^(e?\d+b|vl)$/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)).join(' ')}, ${where === 'local' ? 'this Mac' : 'NVIDIA'}`
}

/** The model a Nemotron chat runs: the saved one while it is there, else the first. */
export const pickNemotron = (refs: string[], saved?: string): string | undefined => saved && refs.includes(saved) ? saved : refs[0]

/** AIs the Codex CLI runs: same rows, loops and limits on what New chat can ask of them. */
export const onCodex = (ai?: string) => ai === 'codex' || ai === 'nemotron'
