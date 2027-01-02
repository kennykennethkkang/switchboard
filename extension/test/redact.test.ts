import { it } from 'node:test'
import assert from 'node:assert/strict'
import { redact } from '../src/hub/redact'

// Put together here, so no scan takes a made up key for a real one.
const a = (n: number) => 'aB3dE5gH7j'.repeat(9).slice(0, n), hex = (n: number) => '0a1b2c3d4e'.repeat(9).slice(0, n)
const KEYS = [['sk-ant-api03', a(40)], ['sk-proj', a(40)], ['sk-or-v1', hex(64)], ['glpat', a(20)], ['xoxb-12345678', a(24)], ['xapp-1', a(40)], ['GOCSPX', a(28)], ['pplx', a(48)], ['xai', a(60)]].map(x => x.join('-'))
  .concat([['ghp', a(36)], ['gsk', a(50)], ['npm', a(36)], ['hf', a(34)], ['r8', a(37)], ['sbp', hex(40)], ['whsec', a(32)], ['lin_api', a(40)], ['dop_v1', hex(64)], ['shpat', hex(32)], ['sk_live', a(40)], ['github_pat', a(60)]].map(x => x.join('_')))
  .concat('AKIA' + 'AB12CD34EF56GH78', 'AIza' + a(35), 'ya29.' + a(60), ['SG', a(22), a(43)].join('.'), '123456789:' + a(35), 'SK' + hex(32), hex(32), ['eyJ' + a(20), a(40), a(43)].join('.'))

it('cuts a key out wherever it stands', () => {
  const FORMS: Array<(k: string) => string> = [k => `use ${k} now`, k => JSON.stringify({ say: `here\n${k}` }), k => JSON.stringify({ say: `here\t${k}` }), k => `https://x.io/?u=${encodeURIComponent(`k=${k}`)}`, k => `x_${k}.txt`, k => `**${k}**`, k => `+const k = "${k}"`]
  for (const k of KEYS) for (const form of FORMS) {
    const out = redact(form(k))
    assert.ok(out.includes('[removed]') && !out.includes(k.slice(-12)), `${form(k)} -> ${out}`)
  }
})

it('cuts the value of a named key, a webhook and a sign-in', () => {
  for (const [text, want] of [
    [`"api_key": "${a(40)}"`, '"api_key": "[removed]"'], [`api_key: ${a(40)}`, 'api_key: [removed]'], [`AccountKey=${a(40)}==;`, 'AccountKey=[removed]'],
    [`https://hooks.slack.com/services/T0/B0/${a(24)}`, 'https://hooks.slack.com/services/[removed]'], [`Authorization: Basic ${a(40)}`, 'Authorization: Basic [removed]'],
  ]) assert.equal(redact(text), want)
})

it('leaves words, names and code alone', () => {
  for (const text of ['Basic responsibilities of the sk-learn and risk-assessment-of-everything teams', 'api_key = process.env.KEY', 'The access token: ask the owner for it', 'const secretKey = readKey()', 'desk-organizer-for-small-rooms', 'at 12:30:45 on 2027-01-01, 1234567 rows', 'npm_config_registry_of_the_user', '/Users/me/project/src/access-tokens.ts:120'])
    assert.equal(redact(text), text)
})
