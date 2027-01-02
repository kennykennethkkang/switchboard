import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkReport } from '../src/hub/research-check'

test('checks cited findings against numbered source entries', () => {
  const report = `**Answer:** Keep the sulfide option.\n\n**Confidence:** high\n\n## Key Findings\n- Conductivity leads [1].\n- Stability needs work [3].\n\n## Sources\n- [1] [Paper](https://example.com/a)\n- [2] unused, https://example.com/b\n`
  assert.deepEqual(checkReport(report), { findings: 2, cited: 1, sources: 2, missing: [3], unused: [2], confidence: 'high', bottomLine: 'Keep the sulfide option.' })
})

test('findings under subheadings count, up to the next heading of the same level', () => {
  const report = '# Cells\n\n**Answer:** Sulfides.\n\n## Key findings\nSulfides lead [1].\n\n## Findings\n### Conductivity\n- Highest at room heat [1].\n- Drops in the cold.\n\n#### Older tests\nOne lab agrees [2].\n\n### Cost\nStill unknown.\n\n## Not checked\n- Patents [1].\n\n## Sources\n- [1] [Paper](https://example.com/a)\n- [2] [Lab](https://example.com/b)\n'
  const c = checkReport(report)
  assert.deepEqual([c.findings, c.cited, c.sources, c.missing, c.unused], [5, 3, 2, [], []])
})

test('the Sources heading and its numbers may be written other ways', () => {
  const body = (heading: string, one: string) => `## Findings\n- Fast [1].\n- Cheap [2].\n\n${heading}\n${one}\n- [2] Lab https://example.com/b\n`
  for (const heading of ['## Sources', '## Sources:', '## Sources (2)', '## SOURCES', '# Sources'])
    for (const one of ['- [1] Paper https://example.com/a', '1. Paper https://example.com/a', '1) Paper https://example.com/a', '- **[1]** Paper https://example.com/a', '- [[1]](https://example.com/a) Paper', '[1] Paper, no link']) {
      const c = checkReport(body(heading, one))
      assert.deepEqual([c.findings, c.cited, c.sources, c.missing, c.unused], [2, 2, 2, [], []], `${heading} ${one}`)
    }
  const parts = checkReport('## Findings\n- Fast [1].\n- Cheap [2].\n\n## Sources\n### Papers\n- [1] Paper https://example.com/a\n### Labs\n- [2] Lab https://example.com/b\n\n## Not checked\n- [3] Patents https://example.com/c\n')
  assert.deepEqual([parts.cited, parts.sources, parts.missing], [2, 2, []])
})

test('a claim counts as cited only when its number is in Sources', () => {
  const c = checkReport('## Findings\n- Listed [1].\n- Not listed [7].\n- One of two [7][1].\n\n## Sources\n- [1] [Paper](https://example.com/a)\n')
  assert.deepEqual([c.findings, c.cited, c.missing], [3, 2, [7]])
  assert.equal(checkReport('## Findings\n- Nothing to check it against [1].\n').cited, 0)
})
