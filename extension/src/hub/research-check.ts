export type ReportCheck = { findings: number; cited: number; sources: number; missing: number[]; unused: number[]; confidence?: 'high' | 'medium' | 'low'; bottomLine?: string }

export function checkReport(md: string): ReportCheck {
  const blocks = md.split(/(?=^#{1,6}\s)/m)
  const bodies = blocks.flatMap(block => /^#{1,6}\s+(?:Key\s+)?Findings\s*\n/i.test(block) ? [block.replace(/^#{1,6}[^\n]*\n/, '').split(/^#{1,6}\s/m)[0]] : [])
  const sourceBlock = blocks.find(block => /^#{1,6}\s+Sources\s*$/im.test(block)) ?? ''
  const sourceBody = sourceBlock.replace(/^#{1,6}[^\n]*\n/, '')
  const sourceNums = [...sourceBody.matchAll(/^\s*[-*]?\s*\[(\d+)\]/gm)].map(m => Number(m[1]))
  const claims = bodies.flatMap(body => body.split(/\n\s*\n/).flatMap(paragraph => {
    const lines = paragraph.split('\n').filter(Boolean)
    return lines.some(line => /^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(line)) ? lines.filter(line => /^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(line)) : lines.length ? [paragraph] : []
  }))
  const citedClaims = claims.filter(claim => /\[\d+\]/.test(claim))
  const reportBody = md.split(/^#{1,6}\s+Sources\s*$/im)[0]
  const citedNums = [...reportBody.matchAll(/\[(\d+)\](?!\()/g)].map(m => Number(m[1])).filter(n => !sourceNums.includes(n))
  const confidence = md.match(/^\*\*Confidence:\*\*\s*(high|medium|low)\b/im)?.[1]?.toLowerCase() as ReportCheck['confidence']
  const bottomLine = md.match(/^\*\*Answer:\*\*\s*(.+)$/im)?.[1]?.trim()
  return { findings: claims.length, cited: citedClaims.length, sources: sourceNums.length, missing: [...new Set(citedNums)], unused: [...new Set(sourceNums.filter(n => !new RegExp(`\\[${n}\\](?!\\()`).test(reportBody)))], ...(confidence ? { confidence } : {}), ...(bottomLine ? { bottomLine } : {}) }
}
