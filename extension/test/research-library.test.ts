/** Saved research runs: the markdown folder, the list, seen state, reads and trash. */
import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { ADDED, reportTitle } from '../src/hub/research-question'
import { researchReadReply } from '../src/hub/routes'
import { CLAIM_MAX_AGE, LIST_MAX, addResearchAsk, archiveResearch, linkResearchPdfs, pdfStamps, pdfPaths, pdfsWritten, addToResearch, bindResearchAsk, cancelResearchAsk, deleteResearch, linkCheck, migrateResearchLibrary, privateHost, pruneClaims, listResearch, markSeen, readResearch, removeResearchAsk, saveResearch as rawSave, sourceCount, summaryOf } from '../src/hub/research-library'
import { moveResearch } from '../src/hub/research-folders'

const dirs: string[] = []
const root = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'research-lib-')); dirs.push(d); return d }
afterEach(() => { dirs.splice(0).forEach(d => fs.rmSync(d, { recursive: true, force: true })) })

const REPORT = [
  '# Solid-state batteries',
  '',
  '**Answer:** Sulfide electrolytes lead on conductivity, oxides on stability.',
  '',
  '## Findings',
  'Two sources disagree on cost. See https://example.com/a and https://example.com/b.',
  '',
  '## Sources',
  '- https://example.com/a',
  '- https://example.com/c',
].join('\n')

// item typed as set; the deleted-run tests only read created
const saveResearch = (...a: Parameters<typeof rawSave>) => rawSave(...a) as { item: NonNullable<ReturnType<typeof rawSave>['item']>; created: boolean; updated?: boolean }

const run = (over: Partial<Parameters<typeof rawSave>[1]> = {}) => ({
  question: 'Which solid-state electrolyte wins?',
  answer: REPORT,
  chat: 'Battery scan',
  sessionId: 's-1',
  project: '/Users/me/Documents/GitHub/cell-lab',
  date: '2026-11-22',
  at: 1_800_000_000_000,
  ...over,
})

describe('saveResearch', () => {
  it('never names a report index.md, which each folder keeps as its generated list', () => {
    const r = root()
    const { item } = saveResearch(r, run({ question: 'Index?' }))
    assert.equal(item.id, 'Unfiled/index-report.md')
    saveResearch(r, run({ question: 'Another question', sessionId: 's-2' }))
    assert.deepEqual(listResearch(r).map(x => x.id).sort(), ['Unfiled/another-question.md', 'Unfiled/index-report.md'])
    assert.match(fs.readFileSync(path.join(r, 'Unfiled', 'index-report.md'), 'utf8'), /^---\nquestion: "Index\?"/)
  })

  it('writes a new run under Unfiled, with frontmatter', () => {
    const r = root()
    const { item, created } = saveResearch(r, run())
    assert.equal(created, true)
    assert.equal(item.id, 'Unfiled/which-solid-state-electrolyte-wins.md')
    assert.equal(item.project, '/Users/me/Documents/GitHub/cell-lab')
    assert.equal(item.sources, 3)
    const text = fs.readFileSync(path.join(r, item.id), 'utf8')
    assert.match(text, /^---\nquestion: "Which solid-state electrolyte wins\?"\n/)
    assert.match(text, /\nsessionId: "s-1"\n/)
    assert.match(text, /\ndate: 2026-11-22\n/)
    assert.match(fs.readFileSync(path.join(r, 'index.md'), 'utf8'), /\[Which solid-state electrolyte wins\?\]\(Unfiled\/which-solid-state-electrolyte-wins.md\)/)
    assert.match(text, /\nproject: "\/Users\/me\/Documents\/GitHub\/cell-lab"\n/)
    assert.match(text, /\nsources: 3\nclaims: \["[a-f0-9]+"\]\n---\n\n# Solid-state batteries/)
  })

  it('files a Research-space run under Unfiled with project none', () => {
    const r = root()
    const { item } = saveResearch(r, run({ project: undefined, sessionId: 's-2' }))
    assert.equal(item.id.split('/')[0], 'Unfiled')
    assert.equal(item.project, undefined)
    assert.match(fs.readFileSync(path.join(r, item.id), 'utf8'), /\nproject: none\n/)
  })

  it('does not write the same report twice for one session and question', () => {
    const r = root()
    const first = saveResearch(r, run())
    const again = saveResearch(r, run({ date: '2026-11-23' }))
    assert.equal(again.created, false)
    assert.equal(again.item.id, first.item.id)
    assert.equal(listResearch(r).length, 1)
  })

  it('replaces the report when the same chat rewrites it for the same question', () => {
    const r = root()
    const first = saveResearch(r, run())
    const again = saveResearch(r, run({ answer: `${REPORT}\nA newer finding.` }))
    assert.equal(again.created, false)
    assert.equal(again.updated, true)
    assert.equal(again.item.id, first.item.id)
    assert.equal(listResearch(r).length, 1)
    assert.match(readResearch(r, first.item.id), /A newer finding/)
    assert.equal(saveResearch(r, run()).created, false, 'the first report is still claimed')
  })

  it('saves a rewrite as a new report when the old one has Ask more sections', () => {
    const r = root()
    const first = saveResearch(r, run())
    const file = path.join(r, first.item.id)
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('\n---\n', '\nadded: 1\naddedAt: 1800000100000\n---\n'))
    const again = saveResearch(r, run({ answer: `${REPORT}\nA newer finding.` }))
    assert.equal(again.created, true)
    assert.equal(listResearch(r).length, 2)
  })

  it('lets a run save later when its first write failed', () => {
    const r = root()
    fs.writeFileSync(path.join(r, 'Unfiled'), 'in the way')
    assert.throws(() => saveResearch(r, run()))
    fs.rmSync(path.join(r, 'Unfiled'))
    assert.equal(saveResearch(r, run()).created, true)
  })

  it('keeps two same-day runs with the same question apart', () => {
    const r = root()
    const a = saveResearch(r, run({ sessionId: 's-a' }))
    const b = saveResearch(r, run({ sessionId: 's-b' }))
    assert.notEqual(a.item.id, b.item.id)
    assert.equal(listResearch(r).length, 2)
  })

  it('redacts the question and the report with the given scrub', () => {
    const r = root()
    const scrub = (s: string) => s.replaceAll('SECRET', '[redacted]')
    const { item } = saveResearch(r, run({ answer: `${REPORT}\nkey SECRET`, question: 'Is SECRET safe?' }), scrub)
    const text = fs.readFileSync(path.join(r, item.id), 'utf8')
    assert.equal(text.includes('SECRET'), false)
    assert.equal(item.question, 'Is [redacted] safe?')
  })

  it('round-trips quotes in the question through the frontmatter', () => {
    const r = root()
    saveResearch(r, run({ question: 'What is "stable"?' }))
    assert.equal(listResearch(r)[0].question, 'What is "stable"?')
  })
})

describe('migrateResearchLibrary', () => {
  it('copies reports and hidden state once without replacing existing reports', () => {
    const old = root(), next = root()
    fs.mkdirSync(path.join(old, 'general'))
    fs.writeFileSync(path.join(old, 'general', 'old.md'), 'old')
    fs.mkdirSync(path.join(next, 'general'))
    fs.writeFileSync(path.join(next, 'general', 'old.md'), 'new')
    fs.writeFileSync(path.join(old, '.seen.json'), '[]')
    fs.mkdirSync(path.join(old, '.trash', 'general'), { recursive: true })
    fs.writeFileSync(path.join(old, '.trash', 'general', 'gone.md'), 'gone')
    migrateResearchLibrary(next, old)
    migrateResearchLibrary(next, old)
    assert.equal(fs.readFileSync(path.join(next, '.trash', 'general', 'gone.md'), 'utf8'), 'gone')
    assert.equal(fs.readFileSync(path.join(next, 'general', 'old.md'), 'utf8'), 'new')
    assert.equal(fs.existsSync(path.join(next, '.migrated-from-switchboard')), true)
    assert.equal(fs.existsSync(path.join(old, 'general', 'old.md')), true)
  })

  it('rewrites legacy report ids in migrated state', () => {
    const old = root(), next = root()
    fs.mkdirSync(path.join(old, 'cell-lab'))
    fs.writeFileSync(path.join(old, 'cell-lab', 'legacy-1.md'), `---\nquestion: "Which solid-state electrolyte wins?"\nsessionId: "s-1"\nat: 1\n---\n# Report\n`)
    fs.writeFileSync(path.join(old, '.folders.json'), JSON.stringify({ names: ['Pinned'], of: { 'cell-lab/legacy-1.md': 'Pinned' }, undo: { of: { 'cell-lab/legacy-1.md': null }, after: { 'cell-lab/legacy-1.md': 'Pinned' }, created: ['Pinned'], at: 1 } }))
    fs.writeFileSync(path.join(old, '.asks.json'), JSON.stringify([{ id: 'cell-lab/legacy-1.md', question: 'More', at: Date.now() }]))
    fs.writeFileSync(path.join(old, '.seen.json'), JSON.stringify(['cell-lab/legacy-1.md']))
    migrateResearchLibrary(next, old)
    const id = 'Pinned/which-solid-state-electrolyte-wins.md'
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(next, '.folders.json'), 'utf8')).of, { [id]: 'Pinned' })
    const undo = JSON.parse(fs.readFileSync(path.join(next, '.folders.json'), 'utf8')).undo
    assert.deepEqual(undo.of, { [id]: null })
    assert.deepEqual(undo.after, { [id]: 'Pinned' })
    assert.equal(JSON.parse(fs.readFileSync(path.join(next, '.asks.json'), 'utf8'))[0].id, id)
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(next, '.seen.json'), 'utf8')), [id])
  })

  it('serializes four concurrent migrations without losing or duplicating reports', async () => {
    const old = root(), next = root()
    fs.mkdirSync(path.join(old, 'cell-lab'))
    for (let i = 1; i <= 4; i++) fs.writeFileSync(path.join(old, 'cell-lab', `legacy-${i}.md`), `---\nquestion: "Report ${i}"\nsessionId: "s-${i}"\nat: ${i}\n---\n# Report ${i}\n`)
    fs.mkdirSync(path.join(next, 'cell-lab'))
    fs.writeFileSync(path.join(next, 'cell-lab', 'report-1.md'), 'keep this file')
    const modulePath = path.resolve(__dirname, '../src/hub/research-library')
    const script = `require(${JSON.stringify(modulePath)}).migrateResearchLibrary(${JSON.stringify(next)}, ${JSON.stringify(old)})`
    await Promise.all(Array.from({ length: 4 }, () => new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, ['--import', 'tsx', '-e', script], { cwd: process.cwd(), stdio: 'ignore' })
      child.once('error', reject)
      child.once('exit', code => code === 0 ? resolve() : reject(new Error(`migration child exited ${code}`)))
    })))
    const reports = (dir: string) => fs.readdirSync(path.join(next, dir)).filter(file => file.endsWith('.md') && file !== 'index.md').sort()
    assert.deepEqual(reports('cell-lab'), ['report-1.md'])
    assert.equal(fs.readFileSync(path.join(next, 'cell-lab', 'report-1.md'), 'utf8'), 'keep this file')
    assert.deepEqual(reports('Unfiled'), ['report-1-2.md', 'report-2.md', 'report-3.md', 'report-4.md'])
  })

  it('checks source URLs after save and records only dead source numbers', async () => {
    let fallbackGets = 0
    const server = createServer((req, res) => {
      if (req.url === '/missing' && req.method === 'HEAD') { res.writeHead(404).end(); return }
      if (req.url === '/missing') { res.writeHead(404).end(); return }
      if (req.url === '/fallback' && req.method === 'HEAD') { res.writeHead(405).end(); return }
      if (req.url === '/fallback') fallbackGets++
      res.writeHead(200).end()
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    assert.ok(address && typeof address === 'object')
    const base = `http://127.0.0.1:${address.port}`
    linkCheck.local = true
    try {
      const r = root()
      const answer = `# Report\n\n## Findings\nOne [1], two [2], three [3], four [4].\n\n## Sources\n- [1] Alive ${base}/alive\n- [2] Missing ${base}/missing\n- [3] Refused http://127.0.0.1:1/refused\n- [4] Fallback ${base}/fallback\n`
      const item = saveResearch(r, run({ answer })).item
      const file = path.join(r, item.id)
      const until = Date.now() + 10_000
      while (Date.now() < until && !/^dead:/m.test(fs.readFileSync(file, 'utf8'))) await new Promise(resolve => setTimeout(resolve, 30))
      const text = fs.readFileSync(file, 'utf8')
      assert.match(text, /^dead: \[2,3\]$/m)
      assert.equal(fallbackGets, 1)
      assert.equal(listResearch(r)[0].check?.dead, 2)
    } finally { server.close(); linkCheck.local = false }
  })
})

describe('privateHost', () => {
  it('keeps the link check off this Mac and its network', () => {
    for (const h of ['localhost', '127.0.0.1', '10.0.0.2', '192.168.1.1', '172.20.0.1', '169.254.1.1', '100.100.100.100', '100.64.1.5', '[::1]', '[fd00::1]', '[fe80::1]', '[::ffff:127.0.0.1]', '[::ffff:7f00:1]', '[::ffff:a00:1]', '[::7f00:1]', '[::]', '[ff02::1]', '224.0.0.1', '255.255.255.255', '198.18.0.1', '192.0.0.8', '[64:ff9b::7f00:1]', '[2002:7f00:1::]', '[fec0::1]', 'router', 'nas', 'printer.local.', 'nas.internal.', 'box.tail1234.ts.net']) assert.equal(privateHost(h), true, h)
    for (const h of ['example.com', 'docs.github.com.', '8.8.8.8', '100.128.0.1', '[2606:4700::1111]']) assert.equal(privateHost(h), false, h)
  })
})

describe('summaryOf and sourceCount', () => {
  it('takes the Answer line, else the first body line', () => {
    assert.equal(summaryOf(REPORT), 'Sulfide electrolytes lead on conductivity, oxides on stability.')
    assert.equal(summaryOf('# Title\n\nFirst para here.\n\nMore.'), 'First para here.')
  })

  it('caps the summary at 240 characters', () => {
    assert.equal(summaryOf(`**Answer:** ${'x'.repeat(400)}`).length, 240)
  })

  it('counts distinct links', () => {
    assert.equal(sourceCount(REPORT), 3)
  })
})

describe('listResearch', () => {
  it('lists newest first and caps the list', () => {
    const r = root()
    for (let i = 0; i < LIST_MAX + 2; i++) saveResearch(r, run({ question: `Question ${i}`, sessionId: `s-${i}`, at: 1_000 + i }))
    const list = listResearch(r)
    assert.equal(list.length, LIST_MAX)
    assert.equal(list[0].question, `Question ${LIST_MAX + 1}`)
    assert.ok(list.every((x, i) => i === 0 || list[i - 1].at >= x.at))
    assert.equal('asks' in list[0], false)
  })

  it('answers an empty list when nothing was saved', () => {
    assert.deepEqual(listResearch(path.join(root(), 'missing')), [])
  })
})

describe('seen, read, delete', () => {
  for (const action of ['mark', 'delete']) it(`leaves open seen lists intact on ${action}`, t => {
    const r = root()
    const a = saveResearch(r, run()).item
    const b = saveResearch(r, run({ question: 'Next?', sessionId: 's-2' })).item
    markSeen(r, a.id)
    const file = path.join(r, '.seen.json')
    const fd = fs.openSync(file, 'r')
    t.after(() => fs.closeSync(fd))
    if (action === 'mark') markSeen(r, b.id)
    else deleteResearch(r, a.id)
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), action === 'mark' ? [a.id, b.id] : [])
    assert.deepEqual(JSON.parse(fs.readFileSync(fd, 'utf8')), [a.id])
  })

  it('keeps seen state across reads', () => {
    const r = root()
    const { item } = saveResearch(r, run())
    assert.equal(listResearch(r)[0].seen, false)
    markSeen(r, item.id)
    assert.equal(listResearch(r)[0].seen, true)
  })

  it('reads the saved markdown back', () => {
    const r = root()
    const { item } = saveResearch(r, run())
    // The report only: the page shows this text as it is, so the file's header stays out.
    assert.ok(readResearch(r, item.id).startsWith('# Solid-state batteries'), readResearch(r, item.id).slice(0, 80))
  })

  it('refuses ids outside the library and the trash folder', () => {
    const r = root()
    saveResearch(r, run())
    assert.throws(() => readResearch(r, '../secret.md'))
    assert.throws(() => readResearch(r, '/etc/passwd'))
    assert.throws(() => readResearch(r, '.trash/cell-lab/x.md'))
    assert.throws(() => markSeen(r, '../x.md'))
  })

  it('archives a run and brings it back, and delete forgets it', () => {
    const r = root()
    const { item } = saveResearch(r, run())
    archiveResearch(r, item.id, true)
    assert.equal(listResearch(r)[0].archived, true)
    archiveResearch(r, item.id, false)
    assert.equal(listResearch(r)[0].archived, undefined)
    archiveResearch(r, item.id, true)
    deleteResearch(r, item.id)
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(r, '.archived.json'), 'utf8')), [])
    assert.throws(() => archiveResearch(r, '../x.md', true))
  })

  it('moves a deleted run to .trash instead of removing it', () => {
    const r = root()
    const { item } = saveResearch(r, run())
    deleteResearch(r, item.id)
    assert.deepEqual(listResearch(r), [])
    assert.equal(fs.existsSync(path.join(r, item.id)), false)
    const trashed = fs.readdirSync(path.join(r, '.trash', 'Unfiled'))
    assert.equal(trashed.length, 1)
  })
})

describe('addToResearch', () => {
  it('replaces the added header fields across three additions and keeps every claim', () => {
    const r = root(), first = saveResearch(r, run())
    const times = [1_800_000_100_000, 1_800_000_200_000, 1_800_000_300_000]
    for (let i = 0; i < times.length; i++) {
      addToResearch(r, first.item.id, { ...run({ sessionId: `follow-${i}`, question: `More ${i}`, answer: `**Answer:** Added ${i}.` }), at: times[i] }, s => s)
    }
    const text = fs.readFileSync(path.join(r, first.item.id), 'utf8')
    assert.equal(listResearch(r).find(x => x.id === first.item.id)?.added?.n, 3)
    assert.match(text, /addedAt: 1800000300000/)
    const claims = text.match(/^claims: (.+)$/m)!
    assert.equal(new Set(JSON.parse(claims[1])).size, 4)
    assert.equal((text.match(/^claims:/gm) ?? []).length, 1)
    const claimDir = path.join(r, '.claims'), old = new Date(Date.now() - CLAIM_MAX_AGE - 1000)
    for (const file of fs.readdirSync(claimDir)) fs.utimesSync(path.join(claimDir, file), old, old)
    pruneClaims(r)
    assert.equal(saveResearch(r, run()).created, false)
    for (let i = 0; i < times.length; i++) assert.equal(saveResearch(r, run({ sessionId: `follow-${i}`, question: `More ${i}`, answer: `**Answer:** Added ${i}.` })).created, false)
  })

  it('preserves original and unparsed source lines and ignores Sources-like headings', () => {
    const r = root(), original = '# First\n\nOriginal [1].\n\n## Sources of income\nKeep this heading.\n\n## Sources\n- [1] Alpha https://example.com/a\n- [unknown source syntax]\n'
    const first = saveResearch(r, run({ answer: original }))
    addToResearch(r, first.item.id, { ...run({ sessionId: 'follow', question: 'More', answer: '# Follow\n\n##### Deep\n\n###### Deepest\n\nNew [1].\n\n## Sources\n[1] Beta https://example.com/b\n- odd source row\n```md\n## Sources\n[8] code https://example.com/code\n```\n' }), at: 1_800_000_100_000 }, s => s)
    const body = readResearch(r, first.item.id)
    assert.ok(body.includes('## Sources of income\nKeep this heading.'))
    assert.ok(body.includes('###### Deep\n\n###### Deepest'))
    assert.ok(body.includes('## Sources\n- [1] Alpha https://example.com/a\n- [unknown source syntax]\n- [2] Beta https://example.com/b\n- odd source row'))
    assert.ok(body.includes('```md\n## Sources\n[8] code https://example.com/code\n```'), body)
    assert.equal((body.match(/^## Sources$/gm) ?? []).length, 2)
  })

  it('uses the last exact Sources heading and leaves earlier source blocks untouched', () => {
    const r = root(), first = saveResearch(r, run({ answer: '# First\n\n## Sources:\n- [1] Alpha https://example.com/a\n\n## Appendix\nKeep it.\n\n### Sources (2)\n- [2] Beta https://example.com/b\n' }))
    addToResearch(r, first.item.id, { ...run({ sessionId: 'follow', question: 'More', answer: '# Follow\n\nNew [1].\n\n## Sources\n[1] Gamma https://example.com/c\n' }), at: 1_800_000_100_000 }, s => s)
    const body = readResearch(r, first.item.id)
    assert.ok(body.includes('## Sources:\n- [1] Alpha https://example.com/a\n'))
    assert.ok(body.includes('### Sources (2)\n- [2] Beta https://example.com/b\n- [3] Gamma https://example.com/c'))
    assert.ok(body.includes('New [3].'))
    assert.ok(body.includes('## Appendix\nKeep it.'))
  })

  it('reads markdown link sources, so a follow-up never reuses a taken number', () => {
    const dir = root()
    const one = saveResearch(dir, run({ answer: '**Answer:** Yes [1].\n\n## Sources\n- [1] [Rockstar, VI](https://a.test/VI)\n- [2] [PC Gamer](https://b.test/x), read 2026' })).item
    const add = '**Answer:** More [1][2].\n\n## Sources\n- [1] [New one](https://c.test/n) (2026)\n- [2] [Rockstar again](https://a.test/VI)'
    addToResearch(dir, one.id, run({ question: 'And?', answer: add, sessionId: 's2' }))
    const text = readResearch(dir, one.id)
    assert.match(text, /More \[3\]\[1\]\./)
    assert.ok(text.split('\n').some(l => l.startsWith('## ') && ADDED.test(l.slice(3))))
    assert.ok(text.endsWith('- [1] [Rockstar, VI](https://a.test/VI)\n- [2] [PC Gamer](https://b.test/x), read 2026\n- [3] [New one](https://c.test/n) (2026)\n'))
  })

  it('reads sources numbered "1." too, so a follow-up is renumbered right', () => {
    const r = root(), first = saveResearch(r, run({ answer: '**Answer:** Yes [1][2].\n\n## Sources\n1. Alpha https://a.test/1\n2. Beta https://b.test/2\n' }))
    addToResearch(r, first.item.id, { ...run({ sessionId: 'follow', question: 'More', answer: '**Answer:** More [1][2].\n\n## Sources\n1. Gamma https://c.test/3\n2. Alpha https://a.test/1\n' }), at: 1_800_000_100_000 }, s => s)
    const body = fs.readFileSync(path.join(r, first.item.id), 'utf8')
    assert.ok(body.includes('More [3][1].'), body)
    assert.ok(body.includes('1. Alpha https://a.test/1\n2. Beta https://b.test/2\n- [3] Gamma https://c.test/3'), body)
  })

  it('merges sources by URL, renumbers citations and keeps the original answer', () => {
    const r = root(), first = saveResearch(r, run({ answer: '# First\n\nOriginal [1].\n\n## Sources\n- [1] Alpha https://example.com/a\n' }))
    const added = addToResearch(r, first.item.id, { ...run({ sessionId: 'follow', question: 'New angle', answer: '# Follow-up\n\nNew [1] and [2](https://example.com/a).\n\n## Sources\n[1] Alpha. https://example.com/a\n[2] Beta https://example.com/b\n' }), at: 1_800_000_100_000 }, s => s)
    const body = readResearch(r, first.item.id)
    assert.equal(added.item?.id, first.item.id)
    assert.match(body, /Original \[1\]\./)
    assert.match(body, /## Added .*: New angle\n\nNew \[1\] and \[2\]\(https:\/\/example.com\/a\)/)
    assert.match(body, /\[2\] Beta https:\/\/example.com\/b/)
    assert.equal((body.match(/^## Sources$/gm) ?? []).length, 1)
    assert.equal(listResearch(r)[0].added?.n, 1)
  })

  it('falls back to a separate report when appending would exceed 1 MiB', () => {
    const r = root(), first = saveResearch(r, run({ answer: '# First\n\n' + 'x'.repeat((1 << 20) - 1000) }))
    moveResearch(r, [first.item.id], 'Pinned')
    const id = listResearch(r)[0].id
    const added = addToResearch(r, id, { ...run({ sessionId: 'follow', question: 'More', project: undefined, answer: '# More\n\n' + 'y'.repeat(2000) }) }, s => s)
    assert.notEqual(added.item?.id, id)
    assert.ok(fs.statSync(path.join(r, id)).size <= 1 << 20)
    assert.equal(added.item?.project, first.item.project)
    assert.equal(listResearch(r).find(item => item.id === added.item?.id)?.folder, 'Pinned')
  })

  it('keeps original text after Sources and the original claim when pruning', () => {
    const r = root(), original = run({ answer: '# First\n\nOriginal text.\n\n## Sources\n- [1] Alpha https://example.com/a\n\n## Appendix\nKeep this.' }), first = saveResearch(r, original)
    addToResearch(r, first.item.id, { ...run({ sessionId: 'follow', question: 'More', answer: '# More\n\nNew [1].\n\n## Sources\n[1] Beta. https://example.com/b' }), at: 1_800_000_100_000 }, s => s)
    const text = fs.readFileSync(path.join(r, first.item.id), 'utf8')
    assert.match(text, /## Appendix\nKeep this\./)
    const claims = path.join(r, '.claims'), old = new Date(Date.now() - CLAIM_MAX_AGE - 1000)
    for (const f of fs.readdirSync(claims)) fs.utimesSync(path.join(claims, f), old, old)
    pruneClaims(r)
    assert.equal(saveResearch(r, original).created, false)
  })

  it('does not rewrite unchanged ask state and catches storage failures', () => {
    const r = root(), item = saveResearch(r, run()).item
    addResearchAsk(r, item.id, 'More')
    bindResearchAsk(r, 'ask-session', item.id, 'More')
    const file = path.join(r, '.asks.json'), inode = fs.statSync(file).ino
    bindResearchAsk(r, 'ask-session', item.id, 'More')
    removeResearchAsk(r, 'absent')
    cancelResearchAsk(r, item.id, 'absent')
    assert.equal(fs.statSync(file).ino, inode)
    fs.rmSync(file)
    fs.mkdirSync(file)
    assert.doesNotThrow(() => removeResearchAsk(r, 'ask-session'))
    assert.doesNotThrow(() => bindResearchAsk(r, 'ask-session', item.id, 'More'))
    assert.doesNotThrow(() => cancelResearchAsk(r, item.id, 'More'))
  })
})

describe('browser read reply', () => {
  it('answers the markdown in the reply, or 400 for an unknown id', () => {
    const r = root()
    const { item } = saveResearch(r, run())
    const ok = researchReadReply(r, item.id)
    assert.equal(ok.status, 200)
    assert.match(ok.body, /# Solid-state batteries/)
    assert.equal(researchReadReply(r, '../x.md').status, 400)
  })
})

describe('one save per run, and safe reads', () => {
  it('does not save a deleted run again, from the library or the trash', () => {
    const r = root()
    const { item } = saveResearch(r, run())
    deleteResearch(r, item!.id)
    const again = saveResearch(r, run({ date: '2026-11-23' }))
    assert.equal(again.created, false)
    assert.deepEqual(listResearch(r), [])
    assert.equal(fs.readdirSync(path.join(r, '.trash', 'Unfiled')).length, 1)
  })

  it('keeps the claim as the dedupe key when the saved file is gone', () => {
    const r = root()
    const { item } = saveResearch(r, run())
    fs.rmSync(path.join(r, item!.id))
    assert.equal(saveResearch(r, run()).created, false)
    assert.deepEqual(listResearch(r), [])
  })

  it('prunes old claims except for runs still in the library or the trash', () => {
    const r = root()
    saveResearch(r, run())
    const trashed = saveResearch(r, run({ sessionId: 's-2' })).item!
    const gone = saveResearch(r, run({ sessionId: 's-3' })).item!
    deleteResearch(r, trashed.id)
    fs.rmSync(path.join(r, gone.id))
    const claims = path.join(r, '.claims')
    const old = new Date(Date.now() - CLAIM_MAX_AGE - 1000)
    for (const f of fs.readdirSync(claims)) fs.utimesSync(path.join(claims, f), old, old)
    fs.writeFileSync(path.join(claims, 'fresh'), '')
    pruneClaims(r)
    assert.equal(fs.readdirSync(claims).length, 3)
    assert.equal(saveResearch(r, run()).created, false)
    assert.equal(saveResearch(r, run({ sessionId: 's-2' })).created, false)
    assert.equal(saveResearch(r, run({ sessionId: 's-3' })).created, true)
  })

  it('caps the saved answer at 1 MiB', () => {
    const r = root()
    const { item } = saveResearch(r, run({ answer: `**Answer:** ok\n${'x'.repeat(3 << 20)}` }))
    assert.ok(fs.statSync(path.join(r, item!.id)).size <= (1 << 20) + 4096)
  })

  it('reads at most 1 MiB of a report', () => {
    const r = root()
    const { item } = saveResearch(r, run())
    fs.writeFileSync(path.join(r, item!.id), `# Big\n${'y'.repeat(3 << 20)}`)
    assert.ok(readResearch(r, item!.id).length < (1 << 20) + 200)
  })

  it('refuses a report that is a symlink to a file outside the library', () => {
    const r = root(), outside = path.join(root(), 'secret.md')
    fs.writeFileSync(outside, '# secret')
    fs.mkdirSync(path.join(r, 'general'), { recursive: true })
    fs.symlinkSync(outside, path.join(r, 'general', 'link.md'))
    assert.throws(() => readResearch(r, 'general/link.md'))
  })

  it('refuses a folder that is a symlink out of the library', () => {
    const r = root(), outside = root()
    fs.writeFileSync(path.join(outside, 'x.md'), '# x')
    fs.symlinkSync(outside, path.join(r, 'general'))
    assert.throws(() => readResearch(r, 'general/x.md'))
  })
})

describe('pinned PDFs', () => {
  const post = (cwd: string, command: string, tool = 'Bash') => ({ hook_event_name: 'PostToolUse', tool_name: tool, cwd, tool_input: { command } })

  it('finds a fresh PDF a call wrote inside the library or the chat folder, by absolute or relative path', () => {
    const lib = root(), chat = root(), now = Date.now()
    fs.writeFileSync(path.join(lib, 'report.pdf'), 'x')
    fs.writeFileSync(path.join(chat, 'out.pdf'), 'x')
    const found = pdfsWritten(post(chat, `chrome --print-to-pdf=${path.join(lib, 'report.pdf')} page.html && cp out.pdf "./out.pdf"`), lib, undefined, now)
    assert.deepEqual(found.sort(), [path.join(lib, 'report.pdf'), path.join(chat, 'out.pdf')].map(f => fs.realpathSync(f)).sort())
  })

  it('skips old, missing and outside PDFs and other tools', () => {
    const lib = root(), outside = root(), now = Date.now()
    const old = path.join(lib, 'old.pdf'), far = path.join(outside, 'paper.pdf')
    fs.writeFileSync(old, 'x'); fs.writeFileSync(far, 'x')
    fs.utimesSync(old, new Date(now - 10 * 60e3), new Date(now - 10 * 60e3))
    assert.deepEqual(pdfsWritten(post(lib, `open ${old} ${far} ${path.join(lib, 'gone.pdf')}`), lib, undefined, now), [])
    assert.deepEqual(pdfsWritten(post(lib, `cat ${path.join(lib, 'new.pdf')}`, 'Read'), lib, undefined, now), [])
    assert.deepEqual(pdfsWritten({ ...post(lib, 'x.pdf'), hook_event_name: 'PreToolUse' }, lib, undefined, now), [])
  })

  it('pins only PDFs the call changed when PreToolUse stamps exist', () => {
    const lib = root()
    const read = path.join(lib, 'read.pdf'), made = path.join(lib, 'made.pdf')
    fs.writeFileSync(read, 'x')
    const cmd = `cat ${read} > /dev/null; chrome --print-to-pdf=${made}`
    const before = pdfStamps(pdfPaths(post(lib, cmd), lib))
    fs.writeFileSync(made, 'x')
    assert.deepEqual(pdfsWritten(post(lib, cmd), lib, before), [fs.realpathSync(made)])
  })

  it('reads quoted paths with spaces and refuses links that lead outside', () => {
    const lib = root(), outside = root()
    fs.writeFileSync(path.join(lib, 'my report.pdf'), 'x')
    fs.writeFileSync(path.join(outside, 'secret.pdf'), 'x')
    fs.symlinkSync(outside, path.join(lib, 'out'))
    const cmd = `chrome --print-to-pdf="${path.join(lib, 'my report.pdf')}" && cp a ${path.join(lib, 'out', 'secret.pdf')}`
    assert.deepEqual(pdfPaths(post(lib, cmd), lib), [fs.realpathSync(path.join(lib, 'my report.pdf'))])
  })

  it('lists pinned PDFs on their report once, and drops files that are gone', () => {
    const dir = root()
    const { item } = saveResearch(dir, run())
    const a = path.join(dir, 'a.pdf'), b = path.join(dir, 'b.pdf')
    fs.writeFileSync(a, 'x'); fs.writeFileSync(b, 'x')
    assert.equal(linkResearchPdfs(dir, item.id, [a, b]), true)
    assert.equal(linkResearchPdfs(dir, item.id, [a]), false)
    fs.rmSync(b)
    assert.deepEqual(listResearch(dir).find(r => r.id === item.id)?.pdfs, [a])
    assert.throws(() => linkResearchPdfs(dir, 'general/none.md', [a]))
  })
})

describe('reportTitle', () => {
  it('is the question without the request around it', () => {
    assert.equal(reportTitle("Let's do a deep research on how to open a small bakery. Keep it short, two sources."), 'How to open a small bakery')
    assert.equal(reportTitle('Can you please research about tide tables for sailors?'), 'Tide tables for sailors?')
    assert.equal(reportTitle('/deep-research Which oven fits a small kitchen? Keep it short.'), 'Which oven fits a small kitchen?')
    assert.equal(reportTitle('Time budget: 15 min (finish by 10:30). Which oven fits a small kitchen?'), 'Which oven fits a small kitchen?')
  })
  it('leaves a plain question alone', () => {
    for (const q of ['Which oven fits a small kitchen, and what does it cost to run?', 'Can you run a kiln on solar power?', 'Research and compare two kilns', 'What does <details> do in Safari?', '/tmp What fills it on a Mac?', 'GPT vs. Claude for recipes'])
      assert.equal(reportTitle(q), q)
  })
  it('names a report nobody asked for by what it found', () => {
    const sent = '<cross-session-message from="uds:/tmp/a.sock" from-name="Menu"> From chat 1a2b: I am about to add'
    assert.equal(reportTitle(sent, 'Small info buttons work best beside the label. Two sources agree.'), 'Small info buttons work best beside the label')
    assert.equal(reportTitle('Stop hook feedback: round 4 of the run.', 'Tide tables come from one office.'), 'Tide tables come from one office')
    assert.equal(reportTitle(sent), 'From chat 1a2b: I am about to add')
    assert.equal(reportTitle('<cross-session-message from="uds:/tmp/a.sock" from-na'), '<cross-session-message from="uds:/tmp/a.sock" from-na')
  })
  it('cuts a long one at a word', () => {
    const t = reportTitle('on top of this give me a list of the big company benefits so that I can see which company I want to go to and why')
    assert.ok(t.length <= 90 && t.endsWith('...') && t.startsWith('On top of this give me'), t)
  })
})
