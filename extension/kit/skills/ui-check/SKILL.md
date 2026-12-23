---
name: ui-check
description: Measure a web UI for layout bugs at 390, 430, 1280 and 1440 px with sheets and menus open (overlapping or clipped text, off-center labels, popups past the screen edge, controls under a fixed bar, small tap targets, sideways scroll), plus a before/after screenshot diff. Use before calling any UI change done, on every qa pass over a UI diff, or when the user says "ui check", "layout check" or "check it at phone width".
---

# ui-check

One script loads each state (a URL, or a states-file entry, at each width), runs the checkers in the page and prints one line per finding.

- probe (ours, always on): overlap, clipped-text, off-center, popup-offscreen, covered, tap-size, page-scroll. On the 2026-12-14 Clearcard bench it found 10 of 10 planted defects with no false alarms.
- layout-guards: quiet second opinion, strong on covered sheet buttons, clipping and popups.
- vlint: second opinion for off-center and cut-off text.
- screens (only with `--baseline`): pixelmatch diff against saved screenshots, so a fix on one screen does not move another.

Playwright and the third-party checkers install on first run into `~/.cache/ui-check` (`UI_CHECK_CACHE` moves it), never into the project being checked. A browser Playwright lacks is downloaded on first use.

## Run

```
S=~/.claude/skills/ui-check/scripts/ui-check.mjs
node $S 'http://localhost:5173/#/today' 'http://localhost:5173/#/cards'
node $S --states states.json --base http://localhost:5173
```

Before and after a change (the first run saves, the next ones compare):

```
node $S --states states.json --base http://localhost:5173 --baseline /tmp/ui-base
```

| flag | default | what |
|---|---|---|
| `--widths` | `390,430,1280,1440` | widths for URLs and for states with no width |
| `--checkers` | `probe,layout-guards,vlint` | probe always runs |
| `--states`, `--base` | | states file, and the origin its paths join to |
| `--prep <js>` | | prep for URL runs (a states file has its own) |
| `--baseline <dir>`, `--rebaseline` | | save or compare screenshots; `--rebaseline` saves over them |
| `--browser` | `chromium` | `webkit` or `firefox` |
| `--out <dir>` | `$TMPDIR/ui-check/<time>` | `findings.json` and one PNG per state |

Each line reads `state  checker/rule  selector  message  [x,y,w,h]` (viewport px), then a summary with counts per checker. Exit 0 clean, 1 findings, 2 a state could not be checked (load failed, setup threw, or a sheet state left no open dialog).

Baselines key on path, size, prep, setup and browser, not on origin: a before on main's dev server compares with an after on a worktree's server on another port. Demo data that moves by date breaks a baseline overnight; take before and after on the same day.

## States file

```json
{
  "prep": "localStorage.setItem('guide-seen-v1', '1'); document.querySelector('dialog[open] .btn-primary')?.click()",
  "states": [
    { "name": "today", "path": "/?demo#/today" },
    { "name": "add-sheet", "path": "/?demo#/today", "setup": "document.querySelector('button.fab').click()", "sheet": true },
    { "name": "cards@1366", "path": "/?demo#/cards", "width": 1366, "height": 768 }
  ]
}
```

- `path` resolves against `--base`; a full URL there, `file://` included, replaces it, so treat a states file like code you run.
- A state with no width runs at every `--widths` as `name@width`. Heights default to 844, 932, 800 and 900 for the four widths.
- Each state loads fresh: load, network idle (5 s at most), 1.5 s, prep, setup, 0.8 s, then the checks.
- prep runs after every load: close onboarding, guides, cookie banners.
- setup opens what the state is about: a sheet, a menu, a tab. Pick elements by role, aria-label, data attribute or text (`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Add')`), not by build hashes. For steps that wait, return a promise; it is awaited: `(async () => { document.querySelector('button.fab').click(); await new Promise((r) => setTimeout(r, 300)); document.querySelector('[data-kind=credit]').click() })()`.
- `"sheet": true` fails the state when setup leaves no `dialog[open]`, so a stale selector is not reported as a clean page. Check sheets and menus at all four widths, not only the page under them.

## Rules

When sheets stack, layout-guards and vlint check only the top modal dialog. Open each sheet on its own to check the controls underneath.

probe:
- overlap: text on text, text on a control, or two controls on the same layer cross by more than 2x3 px. Text wholly inside a field (a `$` prefix) is skipped.
- clipped-text: text runs past an overflow hidden or clip box with no ellipsis or line clamp.
- off-center: a one-line label in a button, tab, link, summary or pill sits 2.5 px or more off the vertical middle of its box. The probe skips icon-over-label stacks and controls partly hidden by a scroll container.
- popup-offscreen: an open popover, menu, listbox or dialog crosses the viewport edge.
- covered: a control is still under a fixed or sticky layer at its center after scrolling it into view (a sheet's Save under a bottom bar).
- tap-size: under 44 px up to 768 px wide; under 24 px above that unless nothing else sits within 24 px (WCAG 2.5.8). Links inside a sentence are exempt.
- page-scroll: the page scrolls sideways; names the widest elements. Not judged behind an open modal.

layout-guards: unreachableOverflow, clippedContent, scrollLock, fixedOverlap, tapTargets (44 px, up to 768 px wide). vlint: off-center, cut-off, covered, overlap and its other kinds, with the component name when it can read one. One bug often shows under two or three checkers; fix it once.

Not checked: shadow roots and iframes (the probe walks the document), color, contrast, copy.

## A measured pass is not a visual pass

Zero findings means no rule fired, not that the screen looks right: hierarchy, spacing, color, wrong copy and a missing element all pass. After a clean run, open every PNG in the out folder and look at it, then run an impeccable critique (impeccable:impeccable) on the changed screens. Put the frame paths in the Report.

## Who runs it

- designer: before reporting a UI change, on each changed screen and sheet at the four widths; fix or explain every finding.
- qa: on every UI diff, on the screens and sheets the diff touches, with `--baseline` run on the base build first when one is up, then on the change.

<!-- switchboard generic copy -->
