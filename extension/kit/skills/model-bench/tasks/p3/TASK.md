The theatre week planner in this folder (index.html, styles.css, app.js) was built from DESIGN.md, and the stage managers keep running into places where it does not do what the brief says. Nobody wrote them down. Find every one and fix it in index.html, styles.css and app.js, with the smallest change that does it. What already follows the brief stays as it is, and DESIGN.md and fixtures.js are not yours to change.

The brief holds in every state: mouse, touch and keyboard, phone and desktop width, both themes, right to left, large text, forced colors. The fixed page is checked in a real browser, and one broken rule fails the whole feature it belongs to.

browser.mjs opens the page in headless Chromium inside this sandbox, other ways to start a browser are blocked. Put scripts of your own in a new folder and delete it when you are done.
