// Small line highlighter. shortcut: no regex literals or nested comments; swap for a real grammar if that shows.
import type { Lang } from './code-view'

export type TokenType = 'comment' | 'string' | 'keyword' | 'number' | 'type' | 'plain'
export type Token = { t: TokenType; s: string }
/** '' or what is still open from the line above: its type, a colon, its closing mark. */
export type SyntaxState = string

type Rules = {
  line?: string[]
  /** [open, close, type] spans that may run over lines. */
  spans?: [string, string, 'comment' | 'string'][]
  quotes?: string
  words?: Set<string>
  types?: boolean
  anyCase?: boolean
}

const words = (s: string) => new Set(s.split(' '))
const C_SPAN: Rules['spans'] = [['/*', '*/', 'comment']]
const JS: Rules = { line: ['//'], spans: [...C_SPAN, ['`', '`', 'string']], quotes: '"\'', types: true, words: words('abstract as async await break case catch class const continue declare default delete do else enum export extends false finally for from function get if implements import in instanceof interface keyof let new null of private protected public readonly return satisfies set static super switch this throw true try type typeof undefined var void while yield') }
const C: Rules = { line: ['//'], spans: C_SPAN, quotes: '"\'', types: true, words: words('auto bool break case catch char class const constexpr continue default delete do double else enum extern false float for goto if inline int long namespace new nullptr private protected public return short signed sizeof static struct switch template this throw true try typedef union unsigned using virtual void volatile while NULL') }

const RULES: Record<Exclude<Lang, ''>, Rules> = {
  ts: JS, tsx: JS, js: JS, jsx: JS,
  json: { line: ['//'], spans: C_SPAN, quotes: '"', words: words('true false null') },
  css: { spans: C_SPAN, quotes: '"\'', words: words('important media import supports keyframes layer container font-face') },
  html: { spans: [['<!--', '-->', 'comment']], quotes: '"\'' },
  md: { spans: [['<!--', '-->', 'comment'], ['```', '```', 'string']], quotes: '`' },
  py: { line: ['#'], spans: [['"""', '"""', 'string'], ["'''", "'''", 'string']], quotes: '"\'', words: words('and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self') },
  sh: { line: ['#'], quotes: '"\'`', words: words('if then else elif fi for while until do done case esac in function return local export set unset source echo exit cd') },
  yaml: { line: ['#'], quotes: '"\'', words: words('true false null yes no on off') },
  toml: { line: ['#'], spans: [['"""', '"""', 'string'], ["'''", "'''", 'string']], quotes: '"\'', words: words('true false') },
  go: { line: ['//'], spans: [...C_SPAN, ['`', '`', 'string']], quotes: '"\'', types: true, words: words('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil') },
  rust: { line: ['//'], spans: C_SPAN, quotes: '"\'', types: true, words: words('as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while') },
  swift: { line: ['//'], spans: [...C_SPAN, ['"""', '"""', 'string']], quotes: '"', types: true, words: words('actor as async await break case catch class continue default defer do else enum extension false for func guard if import in init inout is let nil private protocol public return self static struct super switch throw throws true try var where while') },
  java: { line: ['//'], spans: C_SPAN, quotes: '"\'', types: true, words: words('abstract boolean break byte case catch char class continue default do double else enum extends false final finally float for fun if implements import instanceof int interface long new null package private protected public return short static super switch this throw throws true try val var void volatile when while') },
  c: C, cpp: C,
  sql: { line: ['--'], spans: C_SPAN, quotes: '"\'', anyCase: true, words: words('add all alter and as asc begin between by case cast check column commit constraint count create cross default delete desc distinct drop else end exists foreign from full group having in index inner insert into is join key left like limit not null offset on or order outer primary references returning right rollback select set table then union unique update values view when where with') },
}

const WORD = /[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*/y
const NUMBER = /\d(?:[\w]|\.\d)*/y
const CHAR = /'(?:\\.[^']{0,8}|[^\\'])'/y

/** Past the closing mark, or -1 when the line ends first. */
function close(line: string, i: number, end: string): number {
  for (; i < line.length; i++) {
    if (line[i] === '\\') i++
    else if (line.startsWith(end, i)) return i + end.length
  }
  return -1
}

export function tokens(line: string, lang: Lang, state: SyntaxState = ''): { tokens: Token[]; state: SyntaxState } {
  const out: Token[] = []
  if (!lang) return { tokens: line ? [{ t: 'plain', s: line }] : [], state: '' }
  const r = RULES[lang], html = lang === 'html'
  let i = 0, plain = 0, inTag = false
  const push = (t: TokenType, from: number, to: number) => {
    if (from > plain) out.push({ t: 'plain', s: line.slice(plain, from) })
    out.push({ t, s: line.slice(from, to) })
    i = plain = to
  }
  const span = (from: number, after: number, end: string, t: 'comment' | 'string') => {
    const to = close(line, after, end)
    state = to < 0 ? `${t}:${end}` : ''
    push(t, from, to < 0 ? line.length : to)
  }
  if (state && line) {
    const cut = state.indexOf(':')
    span(0, 0, state.slice(cut + 1), state.slice(0, cut) as 'comment' | 'string')
  }
  if (lang === 'md' && !state && /^#{1,6} /.test(line) && !i) push('keyword', 0, line.length)

  next: while (i < line.length) {
    const c = line[i]
    for (const [open, end, t] of r.spans ?? []) if (line.startsWith(open, i)) { span(i, i + open.length, end, t); continue next }
    for (const mark of r.line ?? []) {
      // In sh, yaml and toml a # inside a word is not a comment.
      if (line.startsWith(mark, i) && (mark !== '#' || lang === 'py' || i === 0 || /\s/.test(line[i - 1]))) { push('comment', i, line.length); continue next }
    }
    if (r.quotes?.includes(c)) {
      // don't, it's: a quote right after a letter opens nothing in prose-like files.
      const prose = (lang === 'yaml' || lang === 'sh' || lang === 'md') && c === "'" && /\w/.test(line[i - 1] ?? '')
      if (lang === 'rust' && c === "'") {
        CHAR.lastIndex = i
        if (CHAR.test(line)) push('string', i, CHAR.lastIndex); else i++
        continue
      }
      if (!prose && (!html || inTag)) {
        const to = close(line, i + 1, c)
        push('string', i, to < 0 ? line.length : to)
        continue
      }
    }
    if (html) {
      if (c === '<') {
        const tag = /<\/?([A-Za-z][\w:-]*)/y
        tag.lastIndex = i
        const m = tag.exec(line)
        if (m) { inTag = true; push('keyword', tag.lastIndex - m[1].length, tag.lastIndex); continue }
      } else if (c === '>') inTag = false
      i++
      continue
    }
    if (c >= '0' && c <= '9') {
      NUMBER.lastIndex = i
      NUMBER.test(line)
      push('number', i, NUMBER.lastIndex)
      continue
    }
    WORD.lastIndex = i
    if (WORD.test(line)) {
      const end = WORD.lastIndex, w = line.slice(i, end)
      if (r.words?.has(r.anyCase ? w.toLowerCase() : w)) push('keyword', i, end)
      else if (r.types && /^[A-Z]\w*[a-z]/.test(w)) push('type', i, end)
      else i = end
      continue
    }
    i++
  }
  if (plain < line.length) out.push({ t: 'plain', s: line.slice(plain) })
  return { tokens: out, state }
}
