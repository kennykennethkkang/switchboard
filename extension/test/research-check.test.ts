import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkReport } from '../src/hub/research-check'

test('checks cited findings against numbered source entries', () => {
  const report = `**Answer:** Keep the sulfide option.\n\n**Confidence:** high\n\n## Key Findings\n- Conductivity leads [1].\n- Stability needs work [3].\n\n## Sources\n- [1] [Paper](https://example.com/a)\n- [2] unused, https://example.com/b\n`
  assert.deepEqual(checkReport(report), { findings: 2, cited: 2, sources: 2, missing: [3], unused: [2], confidence: 'high', bottomLine: 'Keep the sulfide option.' })
})
