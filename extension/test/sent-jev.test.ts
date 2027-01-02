import { after, beforeEach, it } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { ChatProgress } from '../src/hub/types'

// The modules keep the home folder from when they load.
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-home-')), was = { HOME: process.env.HOME, SWITCHBOARD_SENT_DIR: process.env.SWITCHBOARD_SENT_DIR }
Object.assign(process.env, { HOME, SWITCHBOARD_SENT_DIR: path.join(HOME, 'sent') })
const jev = path.join(HOME, '.claude', 'skills', 'claude-x-jev', 'scripts', 'jev.py'), ran = path.join(HOME, 'ran')
fs.mkdirSync(path.dirname(jev), { recursive: true })
fs.writeFileSync(jev, `open(${JSON.stringify(ran)}, 'a').write('x')\nprint('{"_id":"0","addressed":0.9,"role":"qa","role_conf":0.99}')\n`)
after(() => { Object.assign(process.env, was); fs.rmSync(HOME, { recursive: true, force: true }) })
beforeEach(() => fs.rmSync(ran, { force: true }))

const chat = { sessionId: 'c1', cwd: HOME, state: 'done', asked: ['Bigger button'], tasks: [{ status: 'completed', subject: 'Button is 48 px' }] } as unknown as ChatProgress

it('Jev is on the list only when it runs on another computer, and off means it does not run', { skip: process.platform !== 'darwin' }, async () => {
  const { checkAsked } = await import('../src/hub/coverage'), { labelTask } = await import('../src/hub/picker')
  const { saveLocalOnly } = await import('../src/hub/test-lab'), { bindSent, listSent, sentText } = await import('../src/hub/sent')
  // Local models only is on unless turned off: it runs here, so there is nothing to list, and no switch stops it.
  bindSent(() => ({ sentOff: 'asked,pick' }))
  assert.deepEqual(await checkAsked(chat), [0.9])
  assert.deepEqual((await listSent()).rows, [])

  saveLocalOnly(false)
  fs.rmSync(ran)
  assert.equal(await checkAsked(chat), undefined)
  assert.deepEqual(await labelTask('fix the cart', 'shop-route'), {})
  assert.ok(!fs.existsSync(ran))
  assert.deepEqual((await listSent()).rows, [])

  bindSent(() => ({}))
  assert.deepEqual(await checkAsked(chat), [0.9])
  assert.deepEqual(await labelTask('fix the cart', 'shop-route'), { role: 'qa' })
  const { rows } = await listSent()
  assert.deepEqual(rows.map(r => [r.kind, r.to, r.chat]), [['pick', 'jev', undefined], ['asked', 'jev', 'c1']])
  assert.equal((await sentText(rows[1].id))!.text, 'Asked: Bigger button\nDone: Button is 48 px')
})
