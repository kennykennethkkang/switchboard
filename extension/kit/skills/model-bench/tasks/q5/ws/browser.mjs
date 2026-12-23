// Headless Chromium that starts inside the sandbox. One page per launch: close it before you open the next.
// import { open } from './browser.mjs'
// const { page, close } = await open({ width: 390, height: 844, hash: '#theme=dark' })
// options go to playwright's newContext too (colorScheme, reducedMotion, forcedColors, hasTouch, timezoneId); textSize is the browser text size in px
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'

const { chromium } = createRequire(join(homedir(), '.cache', 'ui-check', 'package.json'))('playwright-core')

export async function open({ width = 1280, height = 800, hash = '', textSize = 16, ...context } = {}) {
  const browser = await chromium.launch({ args: ['--single-process', '--no-zygote', `--blink-settings=defaultFontSize=${textSize}`] })
  const page = await (await browser.newContext({ viewport: { width, height }, ...context })).newPage()
  page.setDefaultTimeout(5000)
  page.on('pageerror', e => console.log('page error:', e.message))
  await page.goto(new URL('./index.html', import.meta.url).href + hash)
  return { page, close: () => browser.close() }
}
