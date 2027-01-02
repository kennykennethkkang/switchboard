import { SENT_OFF } from '../../extension/src/hub/sent-kinds'
import type { Tidied } from '../../extension/src/hub/tidy'

/** Auto Tidy skips short text and slash commands: a few words gain nothing, and a command's words are its arguments. */
export const tidyWorth = (t: string) => t.trim().length >= 12 && !/^\//.test(t.trim())

/** What Send takes for text, the line under the box, and its button: typed (Send as typed), again (Tidy it) or tidy (Use the tidy version).
 * pick is his press for this text. */
export function tidyLine(text: string, got?: Tidied, pick?: 'typed' | 'tidy'): { send: string; say?: string; act?: 'typed' | 'again' | 'tidy' } {
  if (pick === 'typed') return { send: text, say: 'Sends as typed.', act: 'again' }
  const taken = pick === 'tidy' ? got?.offer : undefined
  if (got?.note && !taken) {
    // glossaryLine (vocab.ts) goes on his kept text too.
    const means = text.includes('(My words: ') ? undefined : /\(My words: ([\s\S]+)\)$/.exec(got.text)?.[1]
    return { send: got.text, say: means ? `${got.note} Added at the end: ${means}` : got.note, ...(got.offer ? { act: 'tidy' as const } : {}) }
  }
  const send = taken ?? got?.text ?? text
  return send === text ? { send } : { send, say: `${got?.learned?.length ? `Remembered ${got.learned.join(', ')}. ` : ''}Tidy will send: ${send}`, act: 'typed' }
}

const OFF_SAID = 'sb-tidy-off-said'
/** With Tidy turned off its note shows once, and again only after Tidy ran in between. */
export function offOnce(got: Tidied, store?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): Tidied {
  if (!got.note) store?.removeItem(OFF_SAID)
  if (!got.note?.startsWith(SENT_OFF)) return got
  if (store?.getItem(OFF_SAID)) return { ...got, note: undefined }
  store?.setItem(OFF_SAID, '1')
  return got
}
