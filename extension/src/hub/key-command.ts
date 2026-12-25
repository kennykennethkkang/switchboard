/** Where a saved key is and how to print it; apart from keys.ts so projects.ts can use it without an import cycle. */
import * as os from 'os'
import * as path from 'path'
import type { ApiKeyName } from './types'

export const SERVICE = 'switchboard'
export const KEY_DIR = path.join(os.homedir(), '.claude', 'switchboard', 'keys')

/** What prints a saved key, for a program that fetches it itself: the key is then on no command line and in no environment. */
export function keyCommand(n: ApiKeyName, platform: NodeJS.Platform = process.platform): { command: string; args: string[] } {
  const file = path.join(KEY_DIR, n)
  return platform === 'darwin' ? { command: '/usr/bin/security', args: ['find-generic-password', '-s', SERVICE, '-a', n, '-w'] }
    : platform === 'win32' ? { command: 'cmd', args: ['/c', 'type', file] } : { command: 'cat', args: [file] }
}
