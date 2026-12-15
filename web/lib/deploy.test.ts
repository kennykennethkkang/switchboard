import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deployFor, deployLine, deployTasks } from './deploy'
import type { Deploy } from './hub-types'

const site = (project: string, path: string, over: Partial<Deploy> = {}): Deploy => ({ project, path, kind: 'firebase', label: 'Firebase Hosting', command: 'firebase deploy', auto: true, ...over })

test('deployFor matches by folder before name', () => {
  const a = site('Shop', '/x/Shop'), b = site('Shop', '/y/shop-copy')
  assert.equal(deployFor([b, a], { id: '/x/Shop', name: 'Shop' }), a)
  assert.equal(deployFor([b], { id: '/x/Shop', name: 'Shop' }), b)
  assert.equal(deployFor([a], { id: '/z/Other', name: 'Other' }), undefined)
  assert.equal(deployFor(undefined, { id: '/x/Shop', name: 'Shop' }), undefined)
})

test('deployTasks lists only running deploys by folder', () => {
  const now = Date.now()
  const m = deployTasks([
    site('Shop', '/x/Shop', { last: { id: '1', at: now, why: 'button', state: 'running', tail: [] } }),
    site('Blog', '/x/Blog', { last: { id: '2', at: now, why: 'auto', state: 'done', code: 0, tail: [] } }),
    site('Docs', '/x/Docs'),
  ])
  assert.deepEqual([...m], [['/x/Shop', 'Deploying Shop']])
})

test('deployLine says state, time, why and short sha', () => {
  const now = 10 * 60e3
  const line = deployLine({ id: '1', at: 0, why: 'button', sha: 'abcdef1234', state: 'failed', code: 2, tail: [] }, now)
  assert.equal(line, 'Failed (exit 2) 10 min ago · from the button · abcdef1')
  assert.equal(deployLine({ id: '1', at: 0, why: 'auto', state: 'running', tail: [] }, now), 'Deploying for 10 min · after a push')
  assert.equal(deployLine({ id: '1', at: now, why: 'auto', state: 'running', tail: [] }, now), 'Deploying just started · after a push')
  assert.equal(deployLine({ id: '1', at: 0, why: 'auto', sha: 'abcdef1234', state: 'failed', code: 1, tail: ['Auto deploy skipped: the folder has uncommitted changes. Deploy now deploys the folder as it is.'] }, now), 'Skipped 10 min ago · after a push · abcdef1')
})
