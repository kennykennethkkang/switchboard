import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

// Anchored, so a folder merely named tmp (~/tmp/app) stays a project. Claude scratchpads live under /private/tmp.
const TEMP = /^(\/private)?\/(tmp|var\/folders)(\/|$)/
const realTmp = () => { try { return fs.realpathSync(os.tmpdir()) } catch { return os.tmpdir() } }
// the bench harness lives here so /tmp reaping cannot eat it; its runs are still throwaway
const TMPDIRS = [...new Set([os.tmpdir(), realTmp(), path.join(os.homedir(), '.claude', 'bench-kit')])]
/** A chat running in a temp folder: scratchpads, bench runs, headless `claude -p`. Every view reads the hub, which drops these. */
export const isTempDir = (cwd: string) => TEMP.test(cwd) || TMPDIRS.some(d => cwd === d || cwd.startsWith(d + path.sep))

export async function sweepCodexHooks(dir: string, now = Date.now()): Promise<void> {
  const files = fs.promises
  if (!(await files.lstat(dir).catch(() => undefined))?.isDirectory()) return
  for (const n of await files.readdir(dir).catch(() => [])) {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.jsonl$/.test(n)) continue
    const file = path.join(dir, n)
    try {
      const st = await files.lstat(file)
      if (st.isFile() && now - st.mtimeMs >= 14 * 86_400_000) await files.unlink(file)
    } catch { /* another window may have swept it */ }
  }
}
