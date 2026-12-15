import type { Deploy, DeployRun } from './hub-types'
import { ago } from './look'

/** Ship's deploy for a main repo: same folder first, else same project name. */
export const deployFor = (deploys: Deploy[] | undefined, repo: { id: string; name: string }) =>
  deploys?.find(d => d.path === repo.id) ?? deploys?.find(d => d.project === repo.name)

/** Running deploys as one map line each, by project folder. */
export const deployTasks = (deploys: Deploy[] | undefined) =>
  new Map((deploys ?? []).filter(d => d.last?.state === 'running').map(d => [d.path, `Deploying ${d.project}`]))

const STATE: Record<DeployRun['state'], string> = { running: 'Deploying', done: 'Deployed', failed: 'Failed', lost: 'Stopped without a result' }
// ago() gives "now" or "10 min"
const when = (r: DeployRun, now: number) => { const t = ago(r.at, now); return r.state === 'running' ? (t === 'now' ? 'just started' : `for ${t}`) : t === 'now' ? 'just now' : `${t} ago` }

/** An auto deploy the hub did not start because the folder was not the pushed commit; deploy.ts records it as a failed run. */
export const skipped = (r: DeployRun) => r.state === 'failed' && !!r.tail[0]?.startsWith('Auto deploy skipped')

/** The last run in one line: state, when, why, commit. */
export const deployLine = (r: DeployRun, now = Date.now()) => [
  skipped(r) ? `Skipped ${when(r, now)}` : `${STATE[r.state]}${r.state === 'failed' && r.code !== undefined ? ` (exit ${r.code})` : ''} ${when(r, now)}`,
  r.why === 'auto' ? 'after a push' : 'from the button',
  ...(r.sha ? [r.sha.slice(0, 7)] : []),
].join(' · ')
