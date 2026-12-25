import { test } from 'node:test'
import assert from 'node:assert/strict'
import { holdForLoad, overloaded, releaseHeld } from '../src/hub/load'
import { hub } from '../src/hub/hub-service'

test('overloaded is load over twice the cores', () => {
  assert.equal(overloaded(16, 8), false)
  assert.equal(overloaded(17, 8), true)
})

test('low memory holds a job too, and says so', () => {
  let started = 0
  assert.equal(overloaded(1, 8, true), true)
  assert.equal(holdForLoad('Learn', () => started++, 1, 8, true), true)
  assert.match(hub.get().loadHeld ?? '', /^Learn held: this computer is nearly out of memory/)
  releaseHeld(1, 8, true)
  assert.equal(started, 0)
  releaseHeld(1, 8, false)
  assert.equal(started, 1)
  assert.equal(hub.get().loadHeld, undefined)
})

test('a held job shows a notice and starts once load drops', () => {
  let started = 0
  assert.equal(holdForLoad('Test run', () => started++, 4, 8), false)
  assert.equal(hub.get().loadHeld, undefined)
  assert.equal(holdForLoad('Test run', () => started++, 90, 8), true)
  assert.match(hub.get().loadHeld ?? '', /^Test run held for load \(90 on 8 cores\)/)
  releaseHeld(40, 8)
  assert.equal(started, 0)
  assert.ok(hub.get().loadHeld)
  releaseHeld(3, 8)
  assert.equal(started, 1)
  assert.equal(hub.get().loadHeld, undefined)
  releaseHeld(3, 8)
  assert.equal(started, 1)
})
