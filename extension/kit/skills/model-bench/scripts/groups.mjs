import { spawnSync } from 'node:child_process'

// Hidden tests are named "[group] case". A group counts only when all its cases pass, so one missed rule costs the whole feature.
// groups: { name: number of cases }. Each group runs in its own process: an endless loop costs that group, not the rest.
export function scoreGroups(dir, file, groups, ms = 60e3) {
  const { NODE_TEST_CONTEXT, ...env } = process.env // set under node --test, where a nested runner would report nothing
  const start = Date.now()
  const fails = g => {
    const r = spawnSync('node', ['--test', '--test-isolation=none', '--test-reporter=tap', '--test-name-pattern', `^\\[${g}\\]`, file],
      { cwd: dir, env, encoding: 'utf8', timeout: ms, killSignal: 'SIGKILL', maxBuffer: 64e6 })
    return r.status !== 0 || +(r.stdout.match(/^# pass (\d+)/m)?.[1] ?? 0) !== groups[g]
  }
  // one more try: browser groups miss a wait when the machine is busy; only in the first 10 minutes, or a page that hangs outlasts the score limit
  const failed = Object.keys(groups).filter(g => fails(g) && (Date.now() - start > 600e3 || fails(g)))
  const total = Object.keys(groups).length
  return { pass: total - failed.length, total, failed }
}
