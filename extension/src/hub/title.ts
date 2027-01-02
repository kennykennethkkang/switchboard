/**
 * A chat's name from Kenneth's goal, 3 to 5 words, made before the chat starts so
 * `claude --name` can carry it (a running chat cannot rename itself). The quick model
 * call is Claude Code's own Haiku on the subscription; slow or failed, the goal's first words.
 */
import { withDeadline } from './deadline'

const MAX_WORDS = 5
const FILLER = new Set(['the', 'to', 'and', 'of', 'on', 'a', 'an', 'for', 'in', 'with', 'at', 'by', 'or'])
export const TITLE_MS = 5000

const NOT_A_TITLE = [
  /^\W*(?:i(?:['’]\w+)?\s|(?:sorry|unfortunately|(?:my )?apologies|(?:happy|glad) to help|clarification (?:is )?(?:needed|required))\b|here(?:['’]s| is| are)\b|as an? (?:ai|assistant)\b)/i,
  /^\W*(?:there(?:['’]s| is| are) (?:nothing to (?:name|title)\b|(?:no|not enough) (?:\w+ )?(?:task|title|name|request|context|details?|info(?:rmation)?)(?: (?:to|for|given|provided|here)\b|[^\w\s]|$))|(?:it|this|that|(?:the|this|your) (?:coding )?(?:task|user|request|message))(?:['’]s| (?:is|was|are|wants?|needs?|asks?|looks|seems|says|would|has))\b)/i,
  /^\W*(?:you (?:want|need|are|have|did|asked|can|could|should)|(?:could|can|would) you|please (?:provide|share|give|clarify|tell))\b/i,
  /^\W*(?:unable to|not able to|cannot|can['’]?t|could(?: not|n['’]?t)) (?:help|assist|comply|name|title|determine|identify|generate|provide|tell|do)\b(?:\W*$|.*\b(?:task|title|name|request|message|that|this|it|you)\b)/i,
  /^\W*(?:(?:not enough|insufficient|needs? more) (?:details?|context|info(?:rmation)?)|no (?:task|title|name|details?|context|info(?:rmation)?) (?:was |is )?(?:given|provided|found|specified|to (?:name|title)))\b/i,
  /^\W*(?:what|which)\b.*\b(?:task|you)\b.*\?/i,
  /^\W*(?:n\/a|null|undefined|none|untitled|(?:the )?(?:task )?(?:is )?(?:unclear|unknown)(?: task)?)\W*$/i,
]
/** A refusal, or a sentence about the request, where a name was asked for. */
export const noTitle = (answer: string) => NOT_A_TITLE.some(r => r.test(answer))
const SENTENCE_WORDS = 8

const words = (s: string) => s.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).filter(Boolean)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function fallbackTitle(goal: string): string {
  const w = words(goal).slice(0, MAX_WORDS)
  while (w.length && FILLER.has(w[w.length - 1].toLowerCase())) w.pop()
  return w.length ? cap(w.join(' ')) : 'New chat'
}

export function cleanTitle(answer: string): string | undefined {
  const given = answer.replace(/^\W*(?:(?:sure|okay|ok|certainly|of course)\W+)?(?:here(?:['’]s| is) (?:a|the|your) (?:\w+ )?title|title)\s*:/i, ''), w = words(given)
  return w.length && w.length <= SENTENCE_WORDS && !noTitle(given) ? cap(w.slice(0, MAX_WORDS).join(' ')) : undefined
}

/** `ask` gets the wait too, so its model call can be killed when the wait ends. No ask: a local chat, whose text stays here. */
export async function titleFor(goal: string, ask: ((prompt: string, ms: number) => Promise<string>) | undefined, ms = TITLE_MS): Promise<string> {
  if (!ask) return fallbackTitle(goal)
  const prompt = `Name this coding task in 3 to 5 plain words, no quotes, no punctuation. Answer with the name only.\n\nTask: ${goal.slice(0, 600)}`
  const answer = await withDeadline(() => ask(prompt, ms), ms)
  return (answer && cleanTitle(answer)) ?? fallbackTitle(goal)
}
