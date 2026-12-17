import { describe, it, test } from 'node:test'
import assert from 'node:assert/strict'
import { keepers, tidyPrompt, tidyText } from '../src/hub/tidy'

const reply = (s: string) => async () => s

describe('tidyText', () => {
  it('uses the tidied text from the tags', async () => {
    const out = await tidyText('um so fix the the login bug in src/auth/login.ts pls', reply('<tidied>Fix the login bug in src/auth/login.ts.</tidied>'))
    assert.deepEqual(out, { text: 'Fix the login bug in src/auth/login.ts.' })
  })

  it('keeps the text when a path, URL or code span is lost', async () => {
    const out = await tidyText('see https://x.dev/a and `npm test`', reply('<tidied>See the page.</tidied>'))
    assert.equal(out.text, 'see https://x.dev/a and `npm test`')
    assert.match(out.note!, /dropped https:\/\/x\.dev\/a/)
  })

  it('keeps the text on a slow answer, an empty one and one that grew too much', async () => {
    assert.match((await tidyText('fix it', () => new Promise(r => setTimeout(() => r('late'), 100)), 10)).note!, /in time/)
    assert.match((await tidyText('fix it', reply('<tidied></tidied>'))).note!, /in time/)
    assert.match((await tidyText('fix it', reply(`<tidied>${'x'.repeat(400)}</tidied>`))).note!, /too much/)
  })

  it('never sends a secret or a slash command, and only fixes spacing on them', async () => {
    let asked = false
    const spy = async () => { asked = true; return '' }
    const key = await tidyText('use sk-ant-api03-' + 'a'.repeat(40) + '   \n\n\n\nnow', spy)
    assert.equal(asked, false)
    assert.match(key.note!, /key/)
    assert.match((await tidyText('key AIzaSyA' + 'b'.repeat(32) + ' here', spy)).note!, /key/)
    assert.equal((await tidyText('/effort high  ', spy)).text, '/effort high')
    assert.equal(asked, false)
  })

  it('keeps ultrathink and ultracode out of the rewrite and puts them back once at the end', async () => {
    let sent = ''
    const out = await tidyText('ultrathink why is mirofish in ship ultrathink', async p => { sent = p; return '<tidied>Why is MiroFish in Ship?</tidied>' })
    assert.equal(out.text, 'Why is MiroFish in Ship? ultrathink')
    assert.doesNotMatch(sent, /ultrathink/)
    assert.equal((await tidyText('Ultracode', async () => { throw new Error('no call') })).text, 'ultracode')
  })

  it('returns blank text as it was without a call', async () => {
    assert.deepEqual(await tidyText('  \n ', async () => { throw new Error('no call') }), { text: '  \n ' })
  })
})

describe('keepers and prompt', () => {
  it('finds paths, URLs, file names and code spans, minus trailing punctuation', () => {
    assert.deepEqual(keepers('Open web/lib/route.ts, then https://a.b/c. Run `pnpm test` on nav.css!'), ['web/lib/route.ts', 'https://a.b/c', '`pnpm test`', 'nav.css'])
  })

  it('wraps the draft after the rules', () => {
    assert.match(tidyPrompt('hi'), /Fix typos[\s\S]*<draft>\nhi\n<\/draft>$/)
  })
})

test('POST /hub/tidy answers the tidied text to the token holder, checks size, keeps the text on error', async () => {
  const { HubService } = await import('../src/hub/hub-service')
  const { handleHub } = await import('../src/hub/routes')
  const hub = new HubService()
  let fail = false
  const tidy = async (t: string) => { if (fail) throw new Error('down'); return { text: `tidied: ${t}` } }
  const call = (body: string, token = hub.token) => handleHub(hub, 'POST', `/hub/tidy?token=${token}`, body, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, tidy)
  assert.equal((await call('{"text":"a"}', 'nope'))?.status, 403)
  assert.deepEqual(JSON.parse((await call('{"text":"a"}'))!.body), { text: 'tidied: a' })
  assert.equal((await call('{"text":"  "}'))?.status, 400)
  assert.equal((await call(JSON.stringify({ text: 'x'.repeat(8001) })))?.status, 400)
  fail = true
  assert.deepEqual(JSON.parse((await call('{"text":"a"}'))!.body), { text: 'a', note: 'Tidy failed, so your text is kept.' })
})
