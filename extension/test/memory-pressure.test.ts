import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { freePressure, keptLow, memoryPressure, readMemoryPressure } from '../src/hub/memory-pressure'

test('memoryPressure accepts only Darwin levels 1, 2 and 4', () => {
  assert.equal(memoryPressure('1\n'), 1)
  assert.equal(memoryPressure('2'), 2)
  assert.equal(memoryPressure('4\n'), 4)
  for (const value of ['0', '3', '5', '', 'pressure: 2', '2\n4', '02', '2.0']) assert.equal(memoryPressure(value), undefined, value)
})

test('swap past three quarters of the RAM is low memory once the level is raised', () => {
  const GB = 2 ** 30, swap = (used: number, level = 2) => `${level}\ntotal = 20480.00M  used = ${used.toFixed(2)}M  free = 100.00M  (encrypted)\n`
  assert.equal(memoryPressure(swap(10_600), 16 * GB), 2)
  assert.equal(memoryPressure(swap(12_300), 16 * GB), 4)
  assert.equal(memoryPressure(swap(12_300), 64 * GB), 2)
  // Swap stays high long after the squeeze ends.
  assert.equal(memoryPressure(swap(12_300, 1), 16 * GB), 1)
  assert.equal(memoryPressure('4\ntotal = 6144,00M  used = 4670,88M  free = 1473,12M  (encrypted)'), 4)
})

test('a reading that failed right after a low one still counts as low', () => {
  const MIN = 60_000
  assert.equal(keptLow(undefined, 10 * MIN, 8 * MIN), 4)
  assert.equal(keptLow(undefined, 10 * MIN, 1 * MIN), undefined)
  assert.equal(keptLow(undefined, 10 * MIN, undefined), undefined)
  assert.equal(keptLow(1, 10 * MIN, 8 * MIN), 1)
})

test('Windows and Linux are low on memory under 6% free', () => {
  const GB = 2 ** 30
  assert.equal(freePressure(2 * GB, 16 * GB), 1)
  assert.equal(freePressure(0.9 * GB, 16 * GB), 4)
})

test('readMemoryPressure returns only a supported level and reuses its cached value', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-pressure-'))
  try {
    const first = await readMemoryPressure(directory)
    const second = await readMemoryPressure(directory)
    assert.ok(first === undefined || [1, 2, 4].includes(first))
    assert.equal(second, first)
  } finally { fs.rmSync(directory, { recursive: true, force: true }) }
})
