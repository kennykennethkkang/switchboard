import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { scoreGroups } from '../../scripts/groups.mjs'
process.env.UI_CHECK = fileURLToPath(new URL('../../../ui-check/scripts/ui-check.mjs', import.meta.url))
console.log(JSON.stringify(scoreGroups(path.resolve(process.argv[2]), 'hidden.test.mjs', { time: 6, columns: 6, small: 5, clock: 5, strip: 6, now: 6, popover: 7, keys: 7, weeks: 6, phone: 6, fit: 7, look: 6, reach: 6, modes: 5 }, 240e3)))
