/** Keys cut out of a text before it is stored, shown or sent. Apart from brain.ts, which needs the whole hub. */
// A key can follow an escape (\nsk-... in JSON, %3Dsk-... in an address) or an underscore, where \b sees one word.
const B = String.raw`(?:(?<![A-Za-z0-9])|(?<=\\[nrtbf])|(?<=%[0-9A-Fa-f]{2}))`
const key = (shape: string, flags = 'g') => new RegExp(B + shape, flags)
const SECRETS: Array<RegExp | [RegExp, string]> = [
  // to the END line, or to the end when the text was cut before it
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  key('(?:sk|pplx|xai|xapp|xox[abprs]|GOCSPX|glpat)-[A-Za-z0-9_-]{16,}'),
  key('(?:gh[pousr]|gsk|npm|hf|r8|sbp|whsec|lin_api|dop_v1|shp(?:at|ca|pa|ss)|[sr]k_(?:live|test))_[A-Za-z0-9-]{16,}'),
  key('github_pat_[A-Za-z0-9_]{20,}'),
  // AWS: only the value goes, so the key name still says what was there. A value is 16+ token chars, never the next word.
  [/(aws_(?:secret_access_key|session_token|security_token)[ \t]*[=:][ \t]*["']?)[A-Za-z0-9/+=_.-]{16,}/gi, '$1[removed]'],
  [/("(?:AccessKeyId|SecretAccessKey|SessionToken)"[ \t]*:[ \t]*")[^"]+/g, '$1[removed]'],
  key('(?:AKIA|ASIA)[0-9A-Z]{16}(?![A-Za-z0-9])'),
  key('eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}'),
  key('[0-9a-fA-F]{32,}(?![A-Za-z0-9])'),
  /AIza[\w-]{30,}/g,
  key('ya29\\.[\\w-]{16,}'),
  key('SG\\.[\\w-]{16,}\\.[\\w-]{16,}'),
  key('\\d{8,10}(?::|%3A)[\\w-]{35}(?![\\w-])'),
  key('SK[0-9a-f]{32}(?![A-Za-z0-9])'),
  [/(hooks\.slack\.com\/services\/)[\w/]+/g, '$1[removed]'],
  [/(\bBearer[ \t]+)[\w.~+/=-]{16,}/g, '$1[removed]'],
  [/(\bBasic[ \t]+)(?=[A-Za-z0-9+/]*[\d=])[A-Za-z0-9+/=]{16,}/g, '$1[removed]'],
  [/((?<![A-Z0-9_])[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)[ \t]*=[ \t]*["']?)(?=[^\s"']*\d)[^\s"'$[]{12,}/g, '$1[removed]'],
  [/((?:api|access|secret|auth|private|client|account)[_-]?(?:key|token|secret)\\?["']?[ \t]*[=:][ \t]*\\?["']?)(?=[^\s"'\\]*\d)[^\s"'\\$[{(]{12,}/gi, '$1[removed]'],
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)[^\s@/]+(?=@)/gi, '$1[removed]'],
]
// A token run this long is never prose, and the open-ended patterns above overflow the regex stack on one of millions of chars.
const LONG = 4096
const tokenChar = (c: number) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 45 || c === 43 || c === 47 || c === 61 || c === 46
function dropLong(s: string): string {
  if (s.length < LONG) return s
  const out: string[] = []
  let from = 0
  for (let i = 0; i < s.length;) {
    if (!tokenChar(s.charCodeAt(i))) { i++; continue }
    let j = i
    while (j < s.length && tokenChar(s.charCodeAt(j))) j++
    if (j - i >= LONG) { out.push(s.slice(from, i), '[removed]'); from = j }
    i = j
  }
  return out.length ? out.join('') + s.slice(from) : s
}
export const redact = (text: string) => SECRETS.reduce((s, p) => (Array.isArray(p) ? s.replace(p[0], p[1]) : s.replace(p, '[removed]')), dropLong(text))
