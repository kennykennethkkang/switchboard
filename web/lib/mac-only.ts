/** What only the Mac itself may do: read by the app's proxy, which refuses it, and by the page, which says so before it asks. */
import { MAC_ONLY_GIT, type GitOp } from './hub-types'

// Keys, app sign-ins and AWS go by prefix below. The rest sign in, write keys out, or act at the Mac: its mic, its screen, its browser, who else may come in.
const MAC_ONLY = new Set(['hub-ai-login', 'hub-container-login', 'hub-container-code', 'hub-sync-sign-in', 'hub-env-setup', 'hub-devices-out', 'hub-open-diff', 'hub-open-note', 'hub-research-reveal', 'hub-research-pdf',
  'hub-device', 'hub-window-tab', 'hub-voice', 'hub-open-url', 'hub-open-file', 'hub-mirofish-open', 'hub-mirofish-report', 'hub-kit-export', 'hub-browser', 'hub-harden', 'hub-sync-bring', 'hub-models-get', 'hub-keys-send', 'hub-keys-take', 'hub-keys-cancel'])
// Off here, the app a phone comes through is gone until someone is at the Mac.
const MAC_ONLY_KEYS = new Set(['keepApp'])

/** True for a command no phone or other computer may send. */
export function macOnly(c: unknown): boolean {
  const m = c as { type?: unknown; op?: unknown; voice?: unknown; key?: unknown; act?: unknown; phone?: unknown; noKey?: unknown } | null
  if (typeof m?.type !== 'string') return false
  return MAC_ONLY.has(m.type) || /^hub-(key|login|aws)-/.test(m.type) || (m.type === 'hub-jarvis' && m.voice !== undefined)
    // Show a terminal, open the page in the Mac's browser, ask for a key in a box there.
    || (m.type === 'hub-terminal' && m.act === 'show') || (m.type === 'hub-web' && m.phone !== true) || (m.type === 'hub-setup' && m.noKey !== true)
    || (m.type === 'hub-switchboard' && MAC_ONLY_KEYS.has(m.key as string)) || (m.type === 'hub-git' && MAC_ONLY_GIT.has(m.op as GitOp))
}

export const MAC_ONLY_TEXT = 'Only at the Mac, like keys, sign-ins, the mic and its own windows.'

/** The page runs on the Mac itself, not on a phone or another computer. */
export const onMac = () => typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)
