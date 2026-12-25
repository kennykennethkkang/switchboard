/** Which AI a new chat starts on, what each is called and why one is off. */
import type { AiId, ChatRow, HubState } from './hub-types'
import type { AutoLoop } from './loop'
import { isLocal, onCodex, pickNemotron } from './nemotron'

export const AI_NAME: Record<AiId, string> = { claude: 'Claude', codex: 'Codex', nemotron: 'Nemotron', hermes: 'Hermes' }
/** The AI a row shows. A Nemotron chat runs in the Codex CLI, so its ai stays codex. */
export const aiOf = (c?: Pick<ChatRow, 'ai' | 'nemotron'>): AiId => c?.nemotron ? 'nemotron' : c?.ai ?? 'claude'
export const chatAi = (c?: Pick<ChatRow, 'ai' | 'nemotron'>) => AI_NAME[aiOf(c)]

type Hub = Pick<HubState, 'ais' | 'controls'>
const ready = (hub: Hub, id: AiId) => id === 'claude' || !!hub.ais?.some(a => a.id === id && a.installed)

/** The AI a new chat starts on: the one picked, else the main AI, else Claude. One that is not set up is skipped. */
export const startAi = (hub: Hub, picked?: AiId): AiId => [picked, hub.controls.switchboard.mainAi].find(id => id && ready(hub, id)) ?? 'claude'

/** step: why it cannot start yet, as the one thing to do. */
export type AiChoice = { id: AiId; name: string; step?: string }
export const KEY_STEP = 'Save an NVIDIA key'
/** What New chat offers: Claude, each other AI that is installed, and Nemotron before its setup once Codex is there to run it. */
export const aiChoices = (hub: Hub): AiChoice[] => [{ id: 'claude', name: AI_NAME.claude },
  ...(hub.ais ?? []).filter(a => a.id !== 'claude' && (a.installed || (a.id === 'nemotron' && ready(hub, 'codex')))).map(a => ({ id: a.id, name: AI_NAME[a.id], ...(a.installed ? {} : { step: KEY_STEP }) }))]

export const nemotronModels = (hub: Hub) => hub.ais?.find(a => a.id === 'nemotron')?.models ?? []
/** The model a new Nemotron chat runs: the one picked, else the saved one, else the first. */
export const nemotronPick = (hub: Hub, picked?: string) => {
  const refs = nemotronModels(hub)
  return pickNemotron(refs, picked && refs.includes(picked) ? picked : hub.controls.switchboard.nemotronModel)
}
export const nemotronNote = (ref: string) => ref.startsWith('local:') ? 'Free, runs on this Mac, slowly.' : "Free to try, on NVIDIA's servers. NVIDIA may use your text to improve its models."

/** A chat started now would run on a local model: Tidy and the split check send text to Claude, so they stay off. */
export const onThisMac = (hub: Hub, ai: AiId, picked?: string) => ai === 'nemotron' && isLocal(nemotronPick(hub, picked))

const NO_ROUTINE: AutoLoop = { mode: 'turn', rule: 'turn', why: 'scheduled routines need Claude' }
export const loopOn = (pick: AutoLoop, ai: AiId): AutoLoop => onCodex(ai) && pick.mode === 'proactive' ? NO_ROUTINE : pick
