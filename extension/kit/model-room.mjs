import { existsSync, statfsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export function modelRoom(bytes, free) {
  if (free === undefined) {
    try {
      let dir = process.env.OLLAMA_MODELS || join(homedir(), '.ollama', 'models')
      while (!existsSync(dir) && dirname(dir) !== dir) dir = dirname(dir)
      const disk = statfsSync(dir)
      free = disk.bavail * disk.bsize
    } catch { return 'Could not check free disk space' }
  }
  if (!Number.isFinite(free)) return 'Could not check free disk space'
  if (free < bytes + 5e9) return `${(bytes / 1e9).toFixed(1)} GB to download, ${(free / 1e9).toFixed(1)} GB free on this disk. Keep 5 GB free`
}
