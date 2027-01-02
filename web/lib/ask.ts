import type { AskQuestion, ChatProgress, Choice } from './hub-types'

/** The plan an answer approves. A subagent's prompt can stand before it. */
export const planShown = (p?: ChatProgress) => (p?.state === 'needs-you' && (!p.ask || p.ask.kind === 'select') ? p.planText : undefined)
/** Too long to open by itself above the answers. */
export const longPlan = (text: string) => text.length > 900 || text.split('\n').length > 18

/** The ask card's answer: picks per question, others the typed Other per question (a key means its field is open).
 * Undefined until every question has a pick or Other text. The hub cleans and cuts the text before it is typed. */
export function askChoice(qs: AskQuestion[], picks: Array<number | number[] | undefined>, others: Record<number, string>): Choice | undefined {
  const out: Choice = []
  for (const [n, q] of qs.entries()) {
    const ticked = [picks[n] ?? []].flat()
    if (n in others) {
      const other = others[n].trim()
      if (!other) return undefined
      out.push(q.multiSelect && ticked.length ? { picks: ticked, other } : { other })
    } else if (ticked.length) out.push(q.multiSelect ? ticked : ticked[0])
    else return undefined
  }
  return out
}
