// makes sure playwright-core and Chromium are there before the run, so ws/browser.mjs works offline
const { deps, launch } = await import(new URL('../../../ui-check/scripts/ui-check.mjs', import.meta.url).href)
await (await launch((await deps()).pw, 'chromium')).close()
