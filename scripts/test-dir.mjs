// Loaded by the test scripts: a run gets its own temp folder, gone when it ends. The tests leave some 700 folders a run.
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

if (!process.env.SB_TEST_DIR) {
  const real = os.tmpdir(), dir = fs.mkdtempSync(path.join(real, 'sb-run-'))
  // tsx keeps its compiled files in the temp folder.
  const cache = `tsx-${process.getuid?.()}`
  if (fs.existsSync(path.join(real, cache))) fs.symlinkSync(path.join(real, cache), path.join(dir, cache))
  Object.assign(process.env, { SB_TEST_DIR: dir, TMPDIR: dir, TEMP: dir, TMP: dir, SWITCHBOARD_SENT_DIR: path.join(dir, 'sent') })
  // A timed out or stopped test gets a signal, which skips exit.
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) process.once(signal, () => process.exit(code))
  process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) } catch { /* a program a test started still writes there */ } })
}
