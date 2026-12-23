---
name: model-bench
description: Benchmark every role agent (engineer, qa, researcher, Explore, designer, ops, growth) on each current Claude model and effort level with hidden-test and rubric-graded tasks, then recommend the cheapest model per role that scores within 5 points of the best. Use when the user says "model bench", "test models", "which model for each role", "benchmark the new models", "A/B the models", or a chat started by Switchboard's Test models button.
---

# model-bench

Each role runs headless as itself (`claude -p --agent <role>`, its own role file with the model and effort lines swapped) on fixed tasks, in a clean workspace with only `~/.claude/CLAUDE.md` loaded. Scoring follows what the task folder holds: `hidden/` tests (counted by `score.mjs` when the task has one), a `rubric.md` judge, or `answers.json` regexes.

- engineer: p3 (theatre week planner) and p4 (support triage page), each a page with 17 or 18 planted faults to find and fix against its DESIGN.md, 14 groups of hidden browser tests; p5, twelve slow functions to make fast enough for a CPU budget without changing an answer, 12 groups. t8 to t13, p1 (service from a 200 line spec) and p2 (feature plus bugs in a 1,200 line codebase) are still there, but current models score 95 to 100% on them.
- qa: q4 and q5, the same two pages to review in a browser, Sonnet judge, false positives cost half a bug. q1 to q3 are code reviews that every current model passes.
- researcher and Explore: r1 (lookups) and r2 (eight questions that need tracing across files).
- designer: d2 and d3, the same two pages built to their DESIGN.md (d2 redesigns a rough page, bad contrast and all, d3 starts empty), 14 groups of hidden browser tests. d1 is a small page graded by a rubric.
- d1, ops o1, growth g1: work graded by an Opus judge against a strict rubric, with every file the run created or changed.

A group of hidden tests counts only when all its cases pass (`scripts/groups.mjs`), so one missed rule costs the whole feature. The page tasks need the `ui-check` skill next to this one: its Playwright and Chromium run the tests, and `browser.mjs` in the task folder opens the page for the agent inside the sandbox. p* projects, d2 and d3 get a $25 budget and 90 minutes, the rest $6 and 20 minutes; a run past its time is stopped together with the processes it started, and so are all runs when you stop the bench with Ctrl-C.

## Steps

1. Check which models exist: `claude -p "Reply OK" --model <id> --output-format json` for any new id the user names. A 404 `unrecognized_model` means it is not out yet; say so and bench the aliases (`fable opus sonnet haiku`).
2. Run it in the background (resumable, stops the queue on a usage limit; rerun the same command to continue). Default round:
   `node <skill>/scripts/bench.mjs --tasks r2,o1,g1,q4,q5,p3,p4,p5,d2,d3 --reps 2 --jobs 2`
   Give the same `--tasks` to `--report`, or the easy tasks of older rounds hide the gap.
   `--models` narrows the models, `--roles` and `--tasks` the set, `--reps` repeats, and `--efforts medium,xhigh` runs every model at each effort level (arms show as `opus@xhigh`). Role files default to medium effort when they set none. Results land in `~/.claude/model-bench/results.json` and `report.txt`; `--report` reprints the table without running. When an alias has moved to a new model id, a run first moves its old rows to `results-stale.json`. `--agents <dir>` reads role files from that folder instead of `~/.claude/agents`, to compare role-file variants (one `--out` per variant). `--tasks-dir <dir>` benches tasks from another folder instead of `tasks/` (engineer takes every task there with `hidden/`; a task may ship `setup.mjs` and `score.mjs`, see `bench-kit/heavy/FORMAT.md`; give it its own `--out`). Run folders sit in the system temp dir: Claude Code refuses edits under `~/.claude`. `--rescore` re-judges kept rubric runs in place, once the bench has exited (a running chain rewrites results.json from memory); rows with no saved reply keep their score.
3. Show the table per role (score, sd, cost, wall, output tokens) and the pick. Where a pricier model beats the pick by 10 points or more, say so with the numbers and let the user choose.
4. Ask which picks to apply. Apply each by setting the `model:` line (and `effort:` when an effort arm won) of `~/.claude/agents/<role>.md` (the same file the gear's Role models rows write). In the claude-mods repo also update `kit/agents/<role>.md` so new installs get it.

`--codex gpt-6-luna@high,gpt-5.6-terra@medium` benches engineer-codex and qa-codex instead: the same tasks through `codex exec` with the role header, rows tagged `codex:model@effort`, tokens from Codex's log, cost n/a.

Isolation: each run works in its own copy of the task folder and is sandboxed there. Codex runs with `--sandbox workspace-write` (writes only in the run dir, no network); Claude runs with `--permission-mode acceptEdits` and Claude Code's Bash sandbox on (`scripts/sandbox.mjs`). Nothing prompts, and a write outside the run dir is refused. The judge call has no tools.

Costs are API-equivalent from the CLI's own `total_cost_usd`. The project tasks run long on Opus and Fable, so on a subscription a full round can take more than one 5 hour window; the queue stops at the limit and the same command picks up where it left off.

<!-- switchboard generic copy -->
