import { vscodeBridge } from './vscode-bridge'
import { downReason } from './hub-remote'
import type { News } from './hub-types'

/** What he cleared in the last 14 days, or why it did not load. Asked for only while he looks: the state never carries it. */
export async function loadCleared(f: typeof fetch = fetch): Promise<News[] | string> {
  if (vscodeBridge?.isVSCode) return vscodeBridge.cleared()
  try {
    const r = await f('/hub/cleared', { headers: { 'X-Switchboard': '1' }, cache: 'no-store' })
    return r.ok ? ((await r.json()) as News[]) : downReason(r.status)
  } catch {
    return downReason(undefined)
  }
}
