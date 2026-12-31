/** "Windows computer only:" says nothing without what follows it. */
export const bareLabel = (s: string) => s.endsWith(':') && s.length < 30

/** A to-do row's title, shared by the Plan page and to-do chat names: its short title, else the text cut to 60 characters
 * the way todo.ts shortOf does. A leading "(from chat ...)" note and an "On or after <date>," opener go (the row shows both
 * elsewhere), and so does a trailing colon, semicolon or comma. */
export function todoTitle(text: string, short?: string): string {
  const tidy = (s: string) => s.replace(/\s*[:;,]$/, '')
  const clean = (s: string) => s.replace(/^\(from chat [^)]*\)[.:;,]?\s*/i, '').replace(/^On or after \d{4}-\d{2}-\d{2},\s*/i, '')
  if (short && !(bareLabel(short) && text.startsWith(short) && text.length > short.length)) return tidy(clean(short))
  const t = clean(text)
  if (t.length <= 60) return t
  const clause = t.split(/(?<=[.:;?!])\s/)[0]
  if (clause.length >= 12 && clause.length <= 60 && !bareLabel(clause)) return tidy(clause)
  const cut = t.slice(0, 57), at = cut.lastIndexOf(' ')
  return `${cut.slice(0, at > 20 ? at : cut.length)}...`
}
