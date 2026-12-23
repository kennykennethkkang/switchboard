Redesign and finish the support triage page in this folder (index.html, styles.css, app.js). It works a little and looks rough. DESIGN.md is the full brief: tokens, names, states, behavior and the quality bar. Take it as the spec, all of it.

Keep it plain HTML, CSS and JS that opens from file://. No libraries, no build step, and leave fixtures.js alone. Hidden tests open index.html in headless Chromium and measure it against DESIGN.md.

browser.mjs opens the page in headless Chromium inside this sandbox, other ways to start a browser are blocked. Use it to look at screenshots and to measure, and leave the file as it is.

When done, reply with a short summary of what changed and how you checked it.
