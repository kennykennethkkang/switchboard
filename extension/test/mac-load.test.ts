import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { commands, describeJob, foldLoad, kindOf, lookDue, parseRows, shortName, sortRows, usedSince, withKids, withResults, SAMPLE_MS, type LoadFile, type Look, type Row } from '../src/hub/mac-load'
import { parseKids, parseMemory, readLoad, watchLoad } from '../src/hub/mac-load-sampler'
import { codexRoots } from '../src/hub/ais'
import type { ChatRow, LoadJob, MacLoad, PastJob } from '../src/hub/types'

const S = 1000, MIN = 60 * S, T0 = 1_800_000_000_000
const chat = (sessionId: string, pid: number, name = sessionId): ChatRow => ({ pid, sessionId, name, cwd: '/r', link: '', live: true, why: [] })
const row = (pid: number, ppid: number, command: string, o: Partial<Row> = {}): Row => ({ pid, ppid, uid: 501, rss: 100 << 20, sec: 0, kids: 0, start: T0 - 10 * MIN, command, ...o })
const shell = (cmd: string) => `/bin/zsh -c source /Users/k/.claude/shell-snapshots/snapshot-zsh-ab.sh 2>/dev/null || true && setopt NO_EXTENDED_GLOB && eval '${cmd.replaceAll("'", "'\"'\"'").replaceAll('\n', '\\012')}' < /dev/null && pwd -P >| /tmp/claude-1a2b-cwd`
const cores = (o: Record<number, number>) => new Map(Object.entries(o).map(([pid, own]) => [Number(pid), { own, quick: 0 }]))
const look = (at: number, jobs: Look['jobs'] = [], o: Partial<Look> = {}): Look => ({ at, busy: 4, load: 9, by: {}, chats: {}, names: {}, jobs, ...o })
const job = (o: Partial<LoadJob> = {}): Look['jobs'][number] => ({ id: '9:1', pid: 9, kind: 'test', name: 'pnpm test', sessionId: 's', chat: 'Chat', startedAt: T0, cores: 2, rss: 1, procs: 3, ...o })
const machine = { cores: 8, ram: 16 * 2 ** 30 }

test('parseRows reads processor time, the start as a date, and the command whole', () => {
  const [a, b] = parseRows('  501     1   501  2048   1:05.50 Fri Dec  4 05:06:07 2026 node a  b\n  502   501     0    10 2-01:00:00 Thu Dec 24 12:10:42 2026     /usr/bin/y --z\nnot a row\n')
  assert.deepEqual(a, { pid: 501, ppid: 1, uid: 501, rss: 2048 * 1024, sec: 65.5, kids: 0, start: Date.UTC(2026, 11, 4, 5, 6, 7), command: 'node a  b' })
  assert.deepEqual([b.sec, b.start, b.command], [2 * 86400 + 3600, Date.UTC(2026, 11, 24, 12, 10, 42), '/usr/bin/y --z'])
})

test('a process that ended between ps and the children read drops out; one never asked for stays', () => {
  const rows = [row(1, 0, '/sbin/launchd', { uid: 0, sec: 7 }), row(2, 1, 'a', { sec: 1 }), row(3, 1, 'b')]
  assert.deepEqual(withKids(rows, new Set([2, 3]), new Map([[2, [1.5, 4]]])).map(r => [r.pid, r.sec, r.kids]), [[1, 7, 0], [2, 1.5, 4]])
})

test('usedSince: a child that ended counts once, its part before the last look not again', () => {
  // The runner 10 had a child 11 with 5 s; it used 1 s more and ended, and two more of 2 s came and went.
  const was = [row(10, 1, 'node --test', { sec: 3, kids: 1 }), row(11, 10, 'node a.test.js', { sec: 5 })]
  assert.deepEqual(usedSince(was, [row(10, 1, 'node --test', { sec: 4, kids: 1 + 6 + 4 })]).get(10), { own: 1, quick: 5 })
})

test('usedSince: a chat that closed after hours does not land on the terminal it ran in', () => {
  const was = [row(5, 1, '/bin/zsh -il'), row(6, 5, 'claude', { sec: 900, kids: 3000 }), row(7, 6, 'node x', { sec: 50, kids: 20 })]
  assert.deepEqual(usedSince(was, [row(5, 1, '/bin/zsh -il', { kids: 3972 })]).get(5), { own: 0, quick: 2 })
})

test('usedSince: a pid used again starts from nothing', () => {
  const u = usedSince([row(10, 1, 'old', { sec: 50, kids: 9 })], [row(10, 1, 'new', { sec: 2, kids: 1, start: T0 - 5 * S })])
  assert.deepEqual(u.get(10), { own: 2, quick: 1 })
})

test('kindOf knows runners, checks, builds, servers, browsers and emulators', () => {
  const kinds: [string, string | undefined][] = [
    ['/opt/homebrew/bin/node --require /r/node_modules/tsx/dist/preflight.cjs --import file:///x --test test/a.test.ts', 'test'],
    ['node /r/node_modules/.bin/vitest run src/x', 'test'], ['node (vitest 3)', 'test'], ['/usr/bin/python3 -m pytest -q', 'test'],
    ['node /opt/homebrew/bin/pnpm run test:root', 'test'], ['node /r/node_modules/@playwright/test/cli.js test', undefined], ['npx playwright test', 'test'],
    ['node /r/node_modules/.bin/../typescript/bin/tsc --noEmit -p .', 'check'], ['node /r/node_modules/.bin/eslint .', 'check'],
    ['node /r/node_modules/vite/bin/vite.js build --config vite.config.app.ts', 'build'], ['/r/node_modules/esbuild/bin/esbuild --service=0.25.0 --ping', undefined], ['node /r/esbuild.js --production', 'build'],
    ['node /r/node_modules/.bin/next dev -p 3060 -H localhost', 'server'], ['next-server (v16.0.1)', 'server'], ['node /r/node_modules/vite/bin/vite.js', 'server'],
    ['/Users/k/Library/Caches/ms-playwright/chromium-1259/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing --type=renderer', 'browser'],
    ['java -XX:+UseG1GC -jar /Users/k/.cache/firebase/emulators/cloud-firestore-emulator-v1.21.0.jar --host 127.0.0.1', 'emulator'], ['node /opt/homebrew/bin/firebase emulators:exec x', 'emulator'],
    ['/opt/homebrew/Cellar/ollama/0.40.25/libexec/lib/ollama/llama-server --model /Users/k/.ollama/models/x', 'model'],
    ['/Users/k/Library/Caches/ms-playwright/chromium-1259/x/Helpers/chrome_crashpad_handler --monitor-self', undefined],
    ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', undefined], ['git status', undefined],
  ]
  for (const [cmd, kind] of kinds) assert.equal(kindOf(cmd), kind, cmd)
})

test('kindOf never judges a chat by its prompt', () => {
  assert.equal(kindOf('claude --name x --append-system-prompt run it; pnpm test and next dev -p 3000'), undefined)
  assert.equal(kindOf('node /opt/homebrew/bin/codex exec fix it && pnpm test'), undefined)
})

test('kindOf stays quick on a command line of 200 KB', () => {
  const t = process.cpuUsage()
  assert.equal(kindOf('node run.mjs ' + JSON.stringify(JSON.stringify({ a: 'x"y'.repeat(20_000) }))), undefined)
  describeJob('other', row(9, 8, shell('node run.mjs ' + 'a'.repeat(200_000))), [])
  assert.ok(process.cpuUsage(t).user < 500_000)
})

test('commands: quotes close up, here-documents and comments are left out', () => {
  assert.deepEqual(commands(`cd "my dir" && FOO='a;b c' pnpm run x 2>&1 | tail -3 # pnpm test\necho $(ls a)`), [['cd', 'my dir'], ['FOO=a;b c', 'pnpm', 'run', 'x', '2>&1'], ['tail', '-3'], ['echo', '$'], ['ls', 'a']])
  assert.deepEqual(commands("cat > a.md <<'EOF' && node b.mjs\npnpm test the patient\nEOF\ntsc"), [['cat', '>', 'a.md'], ['node', 'b.mjs'], ['tsc']])
  assert.deepEqual(commands("echo 'open"), [['echo', 'open']])
  assert.deepEqual(commands('x=$((1<<20)); go() { node y.mjs; }; go'), [['x=$'], ['{', 'node', 'y.mjs'], ['}'], ['go']])
  assert.ok(commands('"$('.repeat(5000)).length)
})

test('shortName keeps the program, known subcommands, package scripts and script files', () => {
  const same: [string, string][] = [
    ['npx tsx --test --test-concurrency 2 extension/test/a.test.ts 2>&1', 'tsx --test a.test.ts'], ['pnpm --dir extension test', 'pnpm test'], ['pnpm -r run gate:fast', 'pnpm run gate:fast'],
    ['API_KEY=abc node /r/tools/run.mjs', 'node run.mjs'], ['node /r/node_modules/.bin/vitest run --config vitest.config.mjs screens', 'vitest run'],
    ['/opt/homebrew/bin/node /r/node_modules/.pnpm/tsx@4/node_modules/tsx/dist/cli.mjs --test a.test.ts', 'tsx --test a.test.ts'], ['node /opt/homebrew/bin/pnpm test', 'pnpm test'],
    ['perl /r/limit.pl 50000 http://127.0.0.1:8080/ 600 firebase emulators:start --only auth,firestore', 'firebase emulators:start'], ['perl crunch.pl 5', 'perl crunch.pl'],
    ['timeout 300 python3 -m pytest -q tests', 'pytest'], ['python3 -m http.server 8000', 'http.server'], ['cargo test --release', 'cargo test'], ['uv run pytest -q', 'pytest'], ['timeout -s KILL 30 sort f', 'sort'], ['pnpm --silent test', 'pnpm test'],
  ]
  for (const [cmd, name] of same) assert.equal(shortName(cmd), name)
})

test('a job name never holds a password, a link, a key or words of a prompt', () => {
  const lines = ['curl https://bob:hunter2@api.example.com', 'psql postgres://admin:hunter2@db.internal', 'curl "https://x.com/cb?code=hunter2&sig=abc"', 'curl https://hooks.example.com/T00/B00/hunter2',
    'claude -p "Summarize patient hunter2 records"', 'codex exec "fix billing for hunter2"', "PGPASSWORD='a;hunter2 b' pg_dump db", 'mytool login bob hunter2', `node -e "const k = 'hunter2'; for(;;){}"`,
    'pnpm test "patient hunter2"', 'pytest --token sk-live-hunter2 -k hunter2', "python3 - <<'EOF'\nhunter2 is the key\nEOF", 'node run.mjs https://a.example.com/hunter2.js', 'npm run build -- --key=hunter2', '# hunter2 first\nnode a.mjs', 'bash -c "curl hunter2.example.com"',
    'PASS=(Hunter2pw "b hunter2")\nmytool go', 'mytool --password dev-hunter2', 'mytool --ref test:hunter2', 'mail -s hi hunter2.smith@firma.sh', `MSG="$(cat <<'EOF'\nsay "a; hunter2 quits" b)\nEOF\n)" && mytool`,
    "echo $'don\\'t tell; hunter2 quits' | sort", 'bash -s hunter2', 'npx vitest run --prefix sk-live-hunter2', 'gh workflow run deploy --ref build-hunter2',
    'mytool ci:hunter2', 'npx --registry https://hunter2token@reg.io mytool', 'mysql -phunter2.sh db']
  for (const l of lines) for (const kind of ['other', 'test', 'browser'] as const) {
    const job = describeJob(kind, row(9, 8, shell(l)), [row(10, 9, l.replaceAll('"', '').replaceAll("'", ''))])
    assert.doesNotMatch(JSON.stringify(job), /hunter2|patient|billing|records/i, l)
    assert.doesNotMatch(shortName(l.replaceAll('"', '')), /hunter2|patient|billing|records/i, l)
  }
  assert.equal(describeJob('other', row(9, 8, shell(lines[6])), []).name, 'pg_dump')
})

test('describeJob names the step of a long shell line, and its folder', () => {
  const at = (kind: Parameters<typeof describeJob>[0], cmd: string, own = '') => describeJob(kind, row(9, 8, shell(cmd)), own ? [row(10, 9, own)] : [])
  assert.deepEqual(at('test', 'cd /r/web && FOO=1 pnpm run test:root | tail -5'), { name: 'pnpm run test:root', where: 'web' })
  assert.deepEqual(at('test', "for i in 1 2; do echo 'pnpm test'; pnpm --dir extension test; done"), { name: 'pnpm test', where: 'extension' })
  assert.deepEqual(at('check', '(cd extension && npx tsc --noEmit -p .)'), { name: 'tsc', where: 'extension' })
  assert.deepEqual(at('check', 'pnpm run typecheck', 'node /r/node_modules/typescript/bin/tsc --noEmit'), { name: 'pnpm run typecheck' })
  assert.deepEqual(at('browser', 'cd /tmp/r3b\nnode files.mjs chromium', '/x/ms-playwright/chrome-headless-shell --headless'), { name: 'node files.mjs', where: 'r3b' })
  assert.deepEqual(at('test', 'cd -- /a/b/ && pnpm test'), { name: 'pnpm test', where: 'b' })
  assert.deepEqual(at('test', 'cd - && pnpm test'), { name: 'pnpm test' })
  for (const cmd of ['$TOOL eval x', 'rm -rf big']) assert.deepEqual(at('other', cmd), { name: 'command' })
  assert.deepEqual(at('other', 'x=$((1<<20))\nnode y.mjs'), { name: 'node y.mjs' })
  assert.deepEqual(at('browser', 'npx tsc -p . && node shot.mjs', '/x/ms-playwright/chrome-headless-shell'), { name: 'node shot.mjs' })
  assert.deepEqual(at('test', 'diff a b; for f in $(ls test/*.ts); do ./run-test $f; done'), { name: 'run-test' })
  assert.deepEqual(at('test', "cd /r/qa && perl -e 'alarm shift; exec @ARGV' 300 npx vitest run qa.test.ts"), { name: 'vitest run qa.test.ts', where: 'qa' })
  assert.deepEqual(at('test', "perl -e 'alarm 600; exec @ARGV' -- pnpm test"), { name: 'pnpm test' })
  assert.deepEqual(at('test', "bash -lc 'cd x && pnpm test'"), { name: 'pnpm test' })
  assert.deepEqual(at('browser', "perl -e 'sleep 280'; tail -5 log"), { name: 'Test browser' })
  assert.deepEqual(at('test', 'npx tsc --noEmit -p . &&'), { name: 'Tests' })
  assert.deepEqual(describeJob('emulator', row(9, 8, 'java -jar /c/cloud-firestore-emulator-v1.jar --port 8080'), [row(9, 8, 'java -jar /c/cloud-firestore-emulator-v1.jar --port 8080')]), { name: 'firestore emulator' })
  assert.deepEqual(describeJob('browser', row(9, 1, '/x/ms-playwright/Google Chrome for Testing'), []), { name: 'Test browser' })
  assert.deepEqual(describeJob('server', row(9, 1, 'node /r/node_modules/.bin/next dev -p 3000'), [row(9, 1, 'node /r/node_modules/.bin/next dev -p 3000')]), { name: 'next dev' })
})

const mac = [
  row(1, 0, '/sbin/launchd', { uid: 0 }), row(50, 1, '/System/Library/PrivateFrameworks/SkyLight.framework/Resources/WindowServer -daemon', { uid: 88 }),
  row(60, 1, '/Applications/Visual Studio Code.app/Contents/MacOS/Code'), row(61, 60, '/bin/zsh -il'), row(62, 60, '/bin/zsh -il'),
  row(100, 61, 'claude --name A'), row(101, 100, 'node /x/ask-server.mjs'), row(110, 100, shell('pnpm test')), row(111, 110, 'node /opt/homebrew/bin/pnpm test'), row(112, 111, 'node --test a.test.ts'), row(113, 112, '/r/node_modules/esbuild/bin/esbuild --service'),
  row(120, 100, shell('grep -r x .')), row(130, 62, 'node /r/node_modules/.bin/next dev -p 3000'), row(140, 1, '/Applications/Notes.app/Contents/MacOS/Notes'),
]

test('sortRows: one job per command of a chat, everything else in its part, nothing counted twice', () => {
  const used = cores({ 50: 0.3, 60: 0.5, 100: 0.2, 101: 0.05, 111: 0.1, 112: 1, 113: 0.4, 120: 0.1, 130: 0.6, 140: 0.05 })
  used.set(100, { own: 0.2, quick: 0.7 })
  used.set(112, { own: 1, quick: 1.5 })
  const s = sortRows(mac, [chat('a', 100, 'Chat A')], used)
  assert.deepEqual(s.jobs.map(j => [j.pid, j.kind, j.name, j.chat, j.cores, j.procs]), [[110, 'test', 'pnpm test', 'Chat A', 3, 4], [130, 'server', 'next dev', undefined, 0.6, 1]])
  assert.deepEqual(s.by, { test: 3, server: 0.6, ai: 0.25, quick: 0.8, system: 0.3, editor: 0.5, apps: 0.05 })
  assert.deepEqual(s.chats, { a: 4.05 })
  assert.deepEqual(s.names, { a: 'Chat A' })
})

test('sortRows: a job keeps its kind and name when its last step is a plain one; a busy plain command is listed', () => {
  const rows = [row(100, 1, 'claude'), row(110, 100, shell('pnpm test; sort big')), row(111, 110, 'sort big'), row(120, 100, shell('perl crunch.pl'))]
  const was = { ...job({ id: '110:1', pid: 110, startedAt: T0 - 10 * MIN, name: 'pnpm test' }), peak: 3, cpuSec: 9 }
  const s = sortRows(rows, [chat('a', 100)], cores({ 111: 0.05, 120: 0.9 }), [was])
  assert.deepEqual(s.jobs.map(j => [j.kind, j.name]), [['other', 'perl crunch.pl'], ['test', 'pnpm test']])
})

test('sortRows: the page helpers of a WebKit browser count with it, whoever started them', () => {
  const kit = '/Users/k/Library/Caches/ms-playwright/webkit-2359/', T1 = T0 - 5 * S
  const rows = [row(100, 1, 'claude'), row(110, 100, shell('node look.mjs')), row(111, 110, kit + 'Playwright.app/Contents/MacOS/Playwright --headless', { start: T1 }), row(300, 1, '/usr/local/bin/node x.mjs'),
    row(301, 300, kit + 'Playwright.app/Contents/MacOS/Playwright', { start: T0 - 60 * S }), row(112, 1, kit + 'com.apple.WebKit.WebContent.xpc/Contents/MacOS/com.apple.WebKit.WebContent.Development', { start: T1 + S }),
    row(400, 1, '/opt/homebrew/lib/node_modules/agent-browser/bin/agent-browser-darwin-arm64'), row(401, 400, '/Users/k/.agent-browser/browsers/chrome-1/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing')]
  const s = sortRows(rows, [chat('a', 100)], cores({ 112: 1 }))
  assert.deepEqual(s.jobs.map(j => [j.name, j.sessionId, j.cores, j.procs]), [['node look.mjs', 'a', 1, 3], ['Test browser', undefined, 0, 2], ['agent-browser', undefined, 0, 2]])
})

test('sortRows: the runs of a Codex chat are its own, found through its recorded process', () => {
  const codex = (id: string): ChatRow => ({ ...chat(id, 0), ai: 'codex' }), bin = '/opt/homebrew/lib/node_modules/@openai/codex/bin/codex'
  const rows = [row(200, 61, `${bin} -p switchboard`), row(210, 200, "/bin/zsh -c cd /r/web && pnpm test"), row(211, 210, 'node --test a.test.ts'),
    // An npm launcher that stays: the real Codex is its child, never a run of the chat.
    row(300, 61, 'node /opt/homebrew/bin/codex'), row(301, 300, bin), row(310, 301, '/bin/zsh -c pnpm test'), row(311, 310, 'node --test b.test.ts'),
    // The recorded pid went to something else, and a launcher with no Codex under it yet.
    row(400, 61, '/bin/zsh -il'), row(411, 400, 'node --test c.test.ts'), row(500, 61, 'node /opt/homebrew/bin/codex'), row(511, 500, 'node --test d.test.ts'),
    // Another Codex got the pid of an old record.
    row(600, 61, bin, { start: T0 + MIN }), row(611, 600, 'node --test e.test.ts', { start: T0 + MIN })]
  const open = [{ sessionId: 'a', pid: 200 }, { sessionId: 'b', pid: 300 }, { sessionId: 'c', pid: 400 }, { sessionId: 'd', pid: 500 }, { sessionId: 'e', pid: 600 }, { pid: 1 }].map(o => ({ ...o, at: T0 }))
  const chats = codexRoots([codex('a'), codex('b'), codex('c'), codex('d'), codex('e'), chat('f', 9)], open, rows)
  assert.deepEqual(chats.map(c => c.pid), [200, 301, 0, 0, 0, 9])
  const s = sortRows(rows, chats, cores({ 211: 1, 311: 2 }))
  assert.deepEqual(s.jobs.filter(j => j.sessionId).map(j => [j.sessionId, j.pid, j.kind]), [['b', 310, 'test'], ['a', 210, 'test']])
})

test('sortRows: a loaded model that does nothing is no job', () => {
  const rows = [row(200, 1, '/opt/homebrew/bin/ollama serve')]
  assert.equal(sortRows(rows, [], cores({ 200: 0.02 })).jobs.length, 0)
  assert.equal(sortRows(rows, [], cores({ 200: 2 })).jobs[0].kind, 'model')
})

test('foldLoad: a job builds up its peak and processor time, then moves to the past and teaches how long it takes', () => {
  let f: LoadFile = foldLoad(undefined, look(T0 + 15 * S, [job()]), machine)
  assert.deepEqual([f.load.jobs[0].cpuSec, f.load.jobs[0].usualMs], [0, undefined])
  // etime tips a second either way: still the same job, with its first id.
  f = foldLoad(f, look(T0 + 30 * S, [job({ id: '9:2', startedAt: T0 + S, cores: 4 })]), machine)
  assert.deepEqual([f.load.jobs[0].id, f.load.jobs[0].startedAt, f.load.jobs[0].peak, f.load.jobs[0].cpuSec], ['9:1', T0, 4, 60])
  f = foldLoad(f, look(T0 + 45 * S), machine)
  assert.equal(f.load.jobs.length, 0)
  assert.deepEqual([f.load.past[0].id, f.load.past[0].endedAt, f.load.past[0].cpuSec], ['9:1', T0 + 45 * S, 60])
  f = foldLoad(f, look(T0 + 60 * S, [job({ id: '10:1', pid: 10 })]), machine)
  assert.equal(f.load.jobs[0].usualMs, 45 * S)
})

test('foldLoad: an ended browser nobody claims is listed only when it worked; a chat\'s run always is', () => {
  const idle = { kind: 'browser' as const, sessionId: undefined, chat: undefined }
  let f = foldLoad(undefined, look(T0, [job({ cores: 0 }), job({ ...idle, id: '10:1', pid: 10, cores: 0.1 }), job({ ...idle, id: '11:1', pid: 11, cores: 1 })]), machine)
  f = foldLoad(f, look(T0 + 15 * S, [job({ cores: 0 }), job({ ...idle, id: '10:1', pid: 10, cores: 0.1 }), job({ ...idle, id: '11:1', pid: 11, cores: 1 })]), machine)
  assert.deepEqual(foldLoad(f, look(T0 + 30 * S), machine).load.past.map(p => p.id).sort(), ['11:1', '9:1'])
  f = foldLoad(undefined, look(T0, [job({ ...idle, kind: 'model', name: 'ollama serve' })]), machine)
  assert.equal(foldLoad(f, look(T0 + 15 * S), machine).load.past.length, 0)
})

test('foldLoad: after a sleep, what ran ended when it was last seen, and the past keeps one hour', () => {
  let f = foldLoad(undefined, look(T0 + 15 * S, [job()]), machine)
  f = foldLoad(f, look(T0 + 30 * MIN), machine)
  assert.equal(f.load.past[0].endedAt, T0 + 15 * S)
  f = foldLoad(f, look(T0 + 61 * MIN), machine)
  assert.equal(f.load.past.length, 0)
  assert.deepEqual(f.load.hour.map(p => p.at), [T0 + 30 * MIN, T0 + 61 * MIN])
})

test('foldLoad: looks within 30 s share a point, a part missing from one counts as 0', () => {
  let f = foldLoad(undefined, look(T0, [], { busy: 8, by: { test: 4 }, chats: { a: 4 }, names: { a: 'A' } }), machine)
  f = foldLoad(f, look(T0 + 15 * S, [], { busy: 2, by: { ai: 1 } }), machine)
  assert.deepEqual(f.load.hour, [{ at: T0, busy: 5, by: { test: 2, ai: 0.5 }, chats: { a: 2 }, n: 2 }])
  assert.deepEqual(f.load.names, { a: 'A' })
  assert.equal(foldLoad(f, look(T0 + 30 * S), machine).load.hour.length, 2)
})

const past = (o: Partial<PastJob> = {}): PastJob => ({ id: '9:1', kind: 'test', name: 'pnpm test', sessionId: 's', startedAt: T0, endedAt: T0 + MIN, cpuSec: 9, ...o })
const load = (o: Partial<MacLoad> = {}): MacLoad => ({ at: T0 + 2 * MIN, ...machine, busy: 1, load: 1, by: {}, chats: {}, names: { s: 'Chat' }, jobs: [], past: [], hour: [], ...o })

test('withResults: counts go to the run they came from, once', () => {
  const tests = { command: 'pnpm test', ok: false, at: T0 + MIN, failed: 2, total: 90 }
  const [p, old] = withResults(load({ past: [past(), past({ id: 'x', startedAt: T0 - 9 * MIN, endedAt: T0 - 8 * MIN })] }), [{ sessionId: 's', tests }]).past
  assert.deepEqual([p.ok, p.failed, p.total, old.ok], [false, 2, 90, undefined])
  const done = load({ past: [past({ ok: false, saidAt: T0 + MIN })] })
  assert.equal(withResults(done, [{ sessionId: 's', tests }]), done)
  assert.equal(withResults(load(), [{ sessionId: 's' }]).past.length, 0)
})

test('withResults: a test run over between two looks is listed, one still running is not', () => {
  const tests = { command: 'cd web && pnpm test 2>&1 | tail -3', ok: true, at: T0 + MIN, total: 12 }
  assert.deepEqual(withResults(load(), [{ sessionId: 's', tests }]).past, [{ id: `${'s'}:${T0 + MIN}`, kind: 'test', name: 'pnpm test', where: 'web', sessionId: 's', chat: 'Chat', startedAt: T0 + MIN, endedAt: T0 + MIN, cpuSec: 0, ok: true, saidAt: T0 + MIN, total: 12 }])
  const twice = withResults(withResults(load(), [{ sessionId: 's', tests }]), [{ sessionId: 's', tests }])
  assert.equal(twice.past.length, 1)
  const running = load({ jobs: [{ ...job(), peak: 1, cpuSec: 1 }] })
  assert.equal(withResults(running, [{ sessionId: 's', tests }]).past.length, 0)
})

test('withResults: a result goes only to a run of the same command, and a second run is listed beside the first', () => {
  const said = (at: number, command: string, ok: boolean) => [{ sessionId: 's', tests: { command, ok, at, total: 3 } }]
  const first = withResults(load({ past: [past()] }), said(T0 + MIN + 10 * S, 'npx tsx --test quick.test.ts', false))
  assert.deepEqual(first.past.map(p => [p.name, p.ok]).sort(), [['pnpm test', undefined], ['tsx --test quick.test.ts', false]])
  const both = withResults(withResults(load({ past: [past()] }), said(T0 + MIN, 'pnpm test', true)), said(T0 + MIN + 25 * S, 'pnpm test', false))
  assert.deepEqual(both.past.map(p => p.ok).sort(), [false, true])
  // The kept command is cut; the name comes from the whole one.
  const kept = 'cd /Users/k/Documents/GitHub/shop/.claude/worktrees/a-long-name-of-a-chat-1f2e/extension && npx tsx --test'
  const named = (name: string) => [{ sessionId: 's', tests: { ...said(T0 + MIN, kept, true)[0].tests, name, where: 'extension' } }]
  const run = past({ name: 'tsx --test chains.test.ts colors.test.ts' })
  assert.deepEqual(withResults(load({ past: [run] }), named(run.name)).past.map(p => [p.name, p.ok]), [[run.name, true]])
  assert.deepEqual(withResults(load({ past: [run] }), named('tsx --test')).past.map(p => [p.name, p.ok]).sort(), [[run.name, undefined], ['tsx --test', true]])
  const long = withResults(load({ past: [past()] }), said(T0 + MIN, 'cd /r && ' + 'x'.repeat(151), true))
  assert.deepEqual(long.past.map(p => [p.name, p.ok]), [['pnpm test', true]])
})

test('lookDue: the window that looked last goes on, others step in only when it stops', () => {
  assert.equal(lookDue(undefined, false, false, T0), true)
  assert.equal(lookDue(T0, true, true, T0 + SAMPLE_MS), true)
  assert.equal(lookDue(T0, false, true, T0 + SAMPLE_MS), false)
  assert.equal(lookDue(T0, false, true, T0 + 1.5 * SAMPLE_MS), true)
  assert.equal(lookDue(T0, true, false, T0 + SAMPLE_MS), false)
  assert.equal(lookDue(T0 + MIN, false, true, T0), true)
})

test('parseKids and parseMemory read what macOS prints', () => {
  const b = Buffer.alloc(96)
  b.writeBigUInt64LE(24_000_000n, 0); b.writeBigUInt64LE(12_000_000n, 8); b.writeBigUInt64LE(48_000_000n, 80)
  assert.deepEqual(parseKids(`2\n77 ${b.toString('base64')}\n`, 24e6), { heat: 2, read: new Map([[77, [1.5, 2]]]) })
  assert.deepEqual(parseKids('0\n', 1), { heat: 0, read: new Map() })
  assert.deepEqual(parseMemory('31\ntotal = 7168.00M  used = 5940.50M  free = 1227.50M  (encrypted)\n24000000\n'), { memFree: 31, swapUsed: Math.round(5940.5 * 2 ** 20), ticks: 24e6 })
})

test('watchLoad: one window looks and writes, another reads the same file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mac-load-')), file = path.join(dir, 'load', 'load.json')
  let looks = 0
  const got: [string, number][] = [], one = async () => { looks++; return look(Date.now(), [job()]) }
  const a = watchLoad(() => ({ chats: [], progress: [] }), l => got.push(['a', l.jobs.length]), { file, look: one })
  const b = watchLoad(() => ({ chats: [], progress: [] }), l => got.push(['b', l.jobs.length]), { file, look: one })
  try {
    await a.tick(); await b.tick(); await b.tick()
    assert.equal(looks, 1)
    assert.deepEqual(got, [['a', 1], ['b', 1]])
    assert.equal(readLoad(file)?.load.jobs[0].name, 'pnpm test')
    fs.writeFileSync(file, '{"load":{}}')
    assert.equal(readLoad(file), undefined)
    const good = { load: { ...load(), jobs: [{ ...job(), peak: 1, cpuSec: 1 }], hour: [{ at: T0, busy: 1, by: {}, chats: {}, n: 1 }] }, usual: {} }
    for (const [l, ok] of [[{}, true], [{ by: undefined }, false], [{ jobs: [null] }, false], [{ hour: [{ at: 1, busy: 1 }] }, false], [{ past: [{ kind: 'test' }] }, false]] as const) {
      fs.writeFileSync(file, JSON.stringify({ ...good, load: { ...good.load, ...l } }))
      assert.equal(!!readLoad(file), ok, JSON.stringify(l))
    }
  } finally { a.dispose(); b.dispose(); fs.rmSync(dir, { recursive: true, force: true }) }
})
