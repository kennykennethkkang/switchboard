import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GUIDE } from './guide'
import { CODER_PAGES, PAGES, isMap } from './route'

const dir = fileURLToPath(new URL('../components', import.meta.url))
const src = readdirSync(dir, { recursive: true }).map(String).filter(f => /\.tsx?$/.test(f)).map(f => readFileSync(join(dir, f), 'utf8')).join('\n')

test('every page has a guide step', () => {
  for (const p of PAGES) assert.ok(GUIDE.some(s => s.page === p || (isMap(p) && isMap(s.page))), `no step for ${p}`)
})

test('step ids are unique', () => {
  const ids = GUIDE.map(s => s.id)
  assert.equal(new Set(ids).size, ids.length)
})

test('steps on Coder pages are marked coder', () => {
  for (const s of GUIDE) if (CODER_PAGES.includes(s.page)) assert.equal(s.coder, true, s.id)
})

test('every target class and aria-label is still in web/components', () => {
  for (const s of GUIDE) {
    const sels = s.open ? `${s.target}, ${s.open[0]}` : s.target
    for (const [, c] of sels.matchAll(/\.([a-z][\w-]*)/gi)) assert.match(src, new RegExp(`(?<![\\w-])${c}(?![\\w-])`), `${s.id}: class ${c} is gone`)
    for (const [, l] of sels.matchAll(/aria-label="([^"]+)"/g)) assert.match(src, new RegExp(`(aria-|<(Pick|Switch) )label="${l}"`), `${s.id}: aria-label "${l}" is gone`)
  }
})
