export type ReportCheck = { findings: number; cited: number; sources: number; missing: number[]; unused: number[]; confidence?: 'high' | 'medium' | 'low'; bottomLine?: string }

export type Source = { n: number; url: string; line: string }
export type SourceSection = { start: number; end: number; heading: string; bodyStart: number; body: string }
const URL_RE = /https?:\/\/[^\s)\]>"']+/
/** What numbers a source line: "[1]", "- [1]", "**[1]**", "[[1]](link)", "1." or "1)". */
export const SOURCE_NUMBER = /^\s*(?:(?:[-*+]|\d+[.)])?\s*(?:\*\*)?\[{1,2}(\d+)\]{1,2}(?:\*\*)?|(?:[-*+]\s+)?(\d+)[.)](?=\s))/
const sourceNumber = (line: string) => { const m = SOURCE_NUMBER.exec(line); return Number(m?.[1] ?? m?.[2] ?? 0) }

export function linesOutsideCode(text: string): Array<{ start: number; end: number; line: string }> {
  const lines: Array<{ start: number; end: number; line: string }> = []
  let offset = 0, fence = ''
  for (const line of text.match(/[^\n]*(?:\n|$)/g) ?? []) {
    if (!line && offset === text.length) continue
    const value = line.replace(/\n$/, '')
    const marker = value.match(/^\s*(`{3,}|~{3,})/)
    if (!fence && marker) fence = marker[1][0]
    else if (fence && new RegExp(`^\\s*${fence}{3,}\\s*$`).test(value)) fence = ''
    else if (!fence) lines.push({ start: offset, end: offset + value.length, line: value })
    offset += line.length
  }
  return lines
}

/** The last Sources heading and the lines under it, subheadings included. */
export function sourceSection(text: string): SourceSection | undefined {
  const lines = linesOutsideCode(text)
  const heading = lines.filter(({ line }) => /^#{1,6}\s+Sources(?::|\s+\(\d+\))?\s*$/i.test(line)).at(-1)
  if (!heading) return undefined
  const level = (line: string) => line.match(/^(#{1,6})\s+[^\s#]/)?.[1].length ?? 7
  const bodyStart = heading.end + (text[heading.end] === '\n' ? 1 : 0)
  const end = lines.find(({ start, line }) => start >= bodyStart && level(line) <= level(heading.line))?.start ?? text.length
  return { start: heading.start, heading: heading.line, bodyStart, end, body: text.slice(bodyStart, end) }
}

/** The Sources lines that hold a link. Reports write "- [1] Title https://..." or "- [1] [Title](https://...)", and may add a note after the link. */
export function sourcesOf(text: string): Source[] {
  return linesOutsideCode(sourceSection(text)?.body ?? '').flatMap(({ line }) => {
    const url = line.match(URL_RE)?.[0]
    return url ? [{ n: sourceNumber(line), url, line }] : []
  })
}

/** The text under each heading with this title, up to the next heading of the same level or above; subheading lines read as blank. */
function sections(md: string, title: RegExp): string[] {
  const out: string[] = []
  let level = 0
  for (const line of md.split('\n')) {
    const h = /^(#{1,6})\s+(.*?)\s*$/.exec(line)
    if (h && (!level || h[1].length <= level)) {
      level = title.test(h[2]) ? h[1].length : 0
      if (level) out.push('')
    } else if (level) out[out.length - 1] += `${h ? '' : line}\n`
  }
  return out
}

export function checkReport(md: string): ReportCheck {
  const bodies = sections(md, /^(?:Key\s+)?Findings$/i)
  const section = sourceSection(md)
  const sourceNums = linesOutsideCode(section?.body ?? '').map(({ line }) => sourceNumber(line)).filter(Boolean)
  const claims = bodies.flatMap(body => body.split(/\n\s*\n/).flatMap(paragraph => {
    const lines = paragraph.split('\n').filter(Boolean)
    return lines.some(line => /^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(line)) ? lines.filter(line => /^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(line)) : lines.length ? [paragraph] : []
  }))
  const citedClaims = claims.filter(claim => [...claim.matchAll(/\[(\d+)\]/g)].some(m => sourceNums.includes(Number(m[1]))))
  const reportBody = section ? md.slice(0, section.start) : md
  const citedNums = [...reportBody.matchAll(/\[(\d+)\](?!\()/g)].map(m => Number(m[1])).filter(n => !sourceNums.includes(n))
  const confidence = md.match(/^\*\*Confidence:\*\*\s*(high|medium|low)\b/im)?.[1]?.toLowerCase() as ReportCheck['confidence']
  const bottomLine = md.match(/^\*\*Answer:\*\*\s*(.+)$/im)?.[1]?.trim()
  return { findings: claims.length, cited: citedClaims.length, sources: sourceNums.length, missing: [...new Set(citedNums)], unused: [...new Set(sourceNums.filter(n => !new RegExp(`\\[${n}\\](?!\\()`).test(reportBody)))], ...(confidence ? { confidence } : {}), ...(bottomLine ? { bottomLine } : {}) }
}
