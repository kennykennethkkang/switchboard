import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { tokens, type SyntaxState } from './syntax'
import type { Lang } from './code-view'

const LANGS: Lang[] = ['ts', 'tsx', 'js', 'jsx', 'json', 'css', 'html', 'md', 'py', 'sh', 'yaml', 'toml', 'go', 'rust', 'swift', 'java', 'c', 'cpp', 'sql', '']
const run = (lines: string[], lang: Lang) => {
  let state: SyntaxState = ''
  return lines.map(l => { const r = tokens(l, lang, state); state = r.state; return r.tokens.map(t => `${t.t}:${t.s}`) })
}

describe('tokens', () => {
  it('gives every line back exactly, on random input', () => {
    const bits = ['a', 'Foo', ' ', '\t', '"', "'", '`', '\\', '/', '*', '#', '<', '!', '-', '>', '=', '.', '1', '{', '}', '$', 'é', '😀', 'if', '"""', '```', '<!--', '-->', '/*', '*/', '@', ':']
    let seed = 7
    const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (const lang of LANGS) {
      let state: SyntaxState = ''
      for (let i = 0; i < 400; i++) {
        const line = Array.from({ length: rand(30) }, () => bits[rand(bits.length)]).join('')
        const r = tokens(line, lang, state)
        assert.equal(r.tokens.map(t => t.s).join(''), line, `${lang} ${JSON.stringify(line)}`)
        state = r.state
      }
    }
  })
  it('marks the parts of ts', () => {
    assert.deepEqual(run(["const x: Foo = 'a' // b"], 'ts')[0], ['keyword:const', 'plain: x: ', 'type:Foo', 'plain: = ', "string:'a'", 'plain: ', 'comment:// b'])
    assert.deepEqual(run(['n = 0x1f + 2.5'], 'ts')[0], ['plain:n = ', 'number:0x1f', 'plain: + ', 'number:2.5'])
  })
  it('carries block comments and templates', () => {
    assert.deepEqual(run(['/* a', 'b */ if'], 'ts'), [['comment:/* a'], ['comment:b */', 'plain: ', 'keyword:if']])
    assert.deepEqual(run(['`a', 'b\\`', 'c` 1'], 'tsx'), [['string:`a'], ['string:b\\`'], ['string:c`', 'plain: ', 'number:1']])
    assert.deepEqual(run(['"""doc', 'x""" # y'], 'py')[1], ['string:x"""', 'plain: ', 'comment:# y'])
    assert.deepEqual(run(['<!-- a', 'b --><p class="c">it\'s'], 'html')[1], ['comment:b -->', 'plain:<', 'keyword:p', 'plain: class=', 'string:"c"', "plain:>it's"])
  })
  it('leaves apostrophes, shell variables and rust lifetimes alone', () => {
    assert.deepEqual(run(["name: don't"], 'yaml')[0], ["plain:name: don't"])
    assert.deepEqual(run(['echo $# ${#a}'], 'sh')[0].filter(t => t.startsWith('comment')), [])
    assert.deepEqual(run(["fn f<'a>(x: &'a str)"], 'rust')[0].filter(t => t.startsWith('string')), [])
    assert.deepEqual(run(['SELECT 1 -- x'], 'sql')[0], ['keyword:SELECT', 'plain: ', 'number:1', 'plain: ', 'comment:-- x'])
  })
  it('does not hang on a very long line', () => {
    for (const lang of LANGS) for (const c of ['a', '"', '/', '<', '\\', '1.', '# ']) {
      const line = c.repeat(100_000 / c.length), start = process.cpuUsage()
      assert.equal(tokens(line, lang).tokens.map(t => t.s).join(''), line)
      assert.ok(process.cpuUsage(start).user < 2_000_000, `${lang} ${c}`)
    }
  })
})
