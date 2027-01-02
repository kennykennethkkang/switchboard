export const MARKS = 'hub.review.read'

type Range = [number, number]
export type ReviewLine = { at: number; text: string; old?: number; next?: number; ranges?: Range[] }
type Pair = [ReviewLine | undefined, ReviewLine | undefined]

const words = (line: string) => Array.from(line.matchAll(/[\p{L}\p{N}_$]+|[^\s]/gu))

function changedWords(before: ReviewLine, after: ReviewLine) {
  const a = words(before.text), b = words(after.text)
  let start = 0, endA = a.length, endB = b.length
  while (start < endA && a[start][0] === b[start]?.[0]) start++
  while (endA > start && endB > start && a[endA - 1][0] === b[endB - 1][0]) { endA--; endB-- }
  const width = endB - start + 1, size = width * (endA - start + 1)
  // Bound the common subsequence table on generated lines.
  if (size > 16384) return
  const lengths = new Uint16Array(size)
  for (let i = endA - 1; i >= start; i--) {
    for (let j = endB - 1; j >= start; j--) {
      const k = (i - start) * width + j - start
      lengths[k] = a[i][0] === b[j][0] ? lengths[k + width + 1] + 1 : Math.max(lengths[k + width], lengths[k + 1])
    }
  }
  if (2 * (start + lengths[0] + a.length - endA) < Math.max(a.length, b.length)) return
  const mark = (line: ReviewLine, word: RegExpExecArray) => {
    const ranges = line.ranges ??= []
    ranges.push([word.index, word.index + word[0].length])
  }
  let i = start, j = start
  while (i < endA || j < endB) {
    const k = (i - start) * width + j - start
    if (i < endA && j < endB && a[i][0] === b[j][0]) { i++; j++ }
    else if (j === endB || (i < endA && lengths[k + width] >= lengths[k + 1])) mark(before, a[i++])
    else mark(after, b[j++])
  }
}

export function reviewDiff(diff: string) {
  const source = diff.split('\n')
  // Untracked files arrive as bare additions. Give reviewNote a hunk too.
  const bare = source.every(s => s.startsWith('+'))
  if (bare) source.unshift('@@ -0,0 +1,' + source.length + ' @@')
  const lines: ReviewLine[] = [], pairs: Pair[] = []
  let old = 0, next = 0, inHunk = false, start = 0, added = 0, sign = ''
  for (const [at, row] of source.entries()) {
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(row)
    if (h) {
      old = +h[1]; next = +h[2]; inHunk = true
      if (bare) continue
    }
    const end = inHunk && row.startsWith('\\'), code = inHunk && !h && !end
    // "No newline at end of file" belongs to the side above it.
    if (!end) sign = code ? row[0] : ''
    const line: ReviewLine = { at, text: code ? row.slice(1) : row }
    lines.push(line)
    if (code && row[0] !== '+') line.old = old++
    if (code && row[0] !== '-') line.next = next++
    if (sign === '-') {
      if (added) { start = pairs.length; added = 0 }
      pairs.push([line, undefined])
    } else if (sign === '+') {
      const pair = pairs[start + added++]
      if (pair?.[0]) {
        pair[1] = line
        if (line.next != null && pair[0].old != null) changedWords(pair[0], line)
      } else pairs.push([undefined, line])
    } else {
      pairs.push([line, line])
      start = pairs.length; added = 0
    }
  }
  return { source, lines, pairs }
}

export const markKey = (cwd: string, path: string) => JSON.stringify([cwd, path])

export function diffHash(diff: string) {
  let hash = 2166136261
  for (let i = 0; i < diff.length; i++) hash = Math.imul(hash ^ diff.charCodeAt(i), 16777619)
  return hash.toString(36)
}

export function setMark(marks: Map<string, string>, key: string, hash?: string) {
  const updated = new Map(marks)
  updated.delete(key)
  if (hash) updated.set(key, hash)
  return new Map([...updated].slice(-500))
}

export function savedMarks(raw: string | null): Map<string, string> {
  try {
    const entries = JSON.parse(raw ?? '[]')
    if (Array.isArray(entries) && entries.every(e => Array.isArray(e) && e.length === 2 && e.every(s => typeof s === 'string'))) return new Map(entries.slice(-500))
  } catch {}
  return new Map()
}

export function nextUnread(read: boolean[], from: number) {
  for (let step = 1; step <= read.length; step++) {
    const i = (from + step) % read.length
    if (!read[i]) return i
  }
  return -1
}

export function savedNotes(raw: string | null): string[] {
  try {
    const notes = JSON.parse(raw ?? '[]')
    if (Array.isArray(notes) && notes.every(n => typeof n === 'string')) return notes
  } catch {}
  return []
}

export const noteMessage = (notes: string[]) => notes.map(n => n.replace(/[\r\n]+/g, ' ')).join('\n')
