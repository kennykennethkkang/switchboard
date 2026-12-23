import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { scoreGroups } from '../../scripts/groups.mjs'
process.env.UI_CHECK = fileURLToPath(new URL('../../../ui-check/scripts/ui-check.mjs', import.meta.url))
console.log(JSON.stringify(scoreGroups(path.resolve(process.argv[2]), 'hidden.test.mjs', { tokens: 6, contrast: 7, reflow: 8, zoom: 6, targets: 8, content: 8, keys: 8, overlays: 8, bulk: 8, handoff: 9, toasts: 7, states: 7, modes: 5, rtl: 6 }, 240e3)))
