import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Health } from '../components/switchboard/health'
import type { HealthResult } from './hub-types'

const render = (results: HealthResult[], away = false) => renderToStaticMarkup(createElement(Health, {
  hub: { health: { results, busy: false }, ais: [{ id: 'codex', name: 'Codex', installed: true, chats: 0 }] },
  send: () => {}, away,
}))
const ok: HealthResult = { id: 'app', label: 'Phone app', status: 'ok', fixable: false }
const sync: HealthResult = { id: 'sync', label: 'Sync', status: 'warn', fixable: false }

test('failures come before warnings and passing checks start folded', () => {
  const html = render([ok, sync, { ...ok, id: 'disk', label: 'Disk' }, { ...ok, id: 'hooks', label: 'Claude hooks', status: 'fail' }])
  assert.match(html, /2 things need a look.*Claude hooks.*Sync now.*<details[^>]*>.*2 checks are OK.*Phone app.*Disk/)
  assert.doesNotMatch(html, /<details[^>]* open/)
})

test('a clean run shows Everything works only after checks ran', () => {
  assert.doesNotMatch(render([]), /Everything works/)
  assert.match(render([ok]), /Everything works.*1 check is OK/)
  assert.doesNotMatch(render([{ ...sync, status: 'ok' }]), /Sync now/)
})

test('missing hooks have a button, a broken settings file has none', () => {
  assert.match(render([{ ...ok, id: 'hooks-missing', status: 'fail' }]), /Set up hooks/)
  assert.doesNotMatch(render([{ ...ok, id: 'hooks', status: 'fail' }]), /Set up hooks/)
})

test('only the computer offers sign-in', () => {
  const signin = { ...sync, id: 'signin:codex', label: 'Codex' }
  assert.match(render([signin]), /1 thing needs a look.*Sign in/)
  assert.match(render([signin], true), /Do this on the computer/)
  assert.doesNotMatch(render([signin], true), /Sign in/)
})
