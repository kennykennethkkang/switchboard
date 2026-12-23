import path from 'node:path'
import { scoreGroups } from '../../scripts/groups.mjs'
console.log(JSON.stringify(scoreGroups(path.resolve(process.argv[2]), 'hidden.test.ts', {
  mirrors: 4, runs: 4, network: 4, match: 4, codes: 4, freight: 4,
  bundles: 4, streaks: 4, links: 4, offers: 4, outages: 4, span: 4
}, 120e3)))
