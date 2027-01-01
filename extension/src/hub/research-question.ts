export const ADDS_MARKER = /^\[adds to research: ([^\]\r\n]+)\]$/m
export const researchTarget = (text: string) => text.match(ADDS_MARKER)?.[1]
export const minutesIn = (text: string): number | undefined => Number(text.match(/^Time budget:\s*(\d+)\s*min\b/im)?.[1]) || undefined
export const stripResearchInstructions = (text: string) => text.replace(/\n?\[adds to research: [^\]\r\n]+\][\s\S]*$/m, '').trim().replace(/^(?:(?:quick|standard|deep) level:\s*|time budget:\s*\d+\s*min(?:\s*\([^)]*\))?\.\s*)/i, '')
/** The title of a part Ask more added (addToResearch writes it, the Research page reads it): date, question. */
export const ADDED = /^Added (\d{4}-\d{2}-\d{2}): (.*)$/

const CHAT_TAG = '<\\/?(?:cross-session-message|teammate-message|system-reminder|task-notification|pasted_content|command-(?:name|message|args)|local-command-\\w+)\\b[^<>]*(?:>|$)'
/** A message from a chat or a hook that set off a search: nobody asked it as a question. */
const SENT = new RegExp(`^\\s*(?:${CHAT_TAG}|\\w+ hook feedback\\b|\\[SYSTEM NOTIFICATION)`, 'i'), TAGS = new RegExp(CHAT_TAG, 'gi')
const ASKED = /^(?:(?:hey|hi|please|claude|let'?s|(?:can|could|will) you|i(?: want|'d like| would like| need) you to)\b[\s,]*)*(?:(?:do|run|start|make)\s+)?(?:(?:a|some)\s+)?(?:(?:deep|quick|proper|detailed)[\s-]+)*research\s+(?:on|about|into)\s+/i
// A dot that ends no sentence.
const SENTENCE = /(?<=[.?!])(?<!\b(?:[Vv]s|Dr|Mr|Mrs|Ms|St|No|e\.g|i\.e)\.)\s+(?=["'(]?[A-Z0-9])/
const TITLE_MAX = 90
/** A report's title: its question without the request around it, or for a message nobody typed, what the report found. */
export function reportTitle(question: string, summary?: string): string {
  const text = SENT.test(question) && summary ? summary : question
  const bare = stripResearchInstructions(text.replace(TAGS, ' ').replace(/\s+/g, ' ').trim().replace(/^\/[\w:-]*research\s+/i, '')).replace(ASKED, '')
  const whole = bare.split(SENTENCE)[0].replace(/([^.])\.$/, '$1')
  const cut = whole.length > TITLE_MAX ? `${whole.slice(0, TITLE_MAX - 3).replace(/[\s,;:]+\S*$/, '')}...` : whole
  return cut ? cut[0].toUpperCase() + cut.slice(1) : question
}
