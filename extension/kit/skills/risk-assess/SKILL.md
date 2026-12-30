---
name: risk-assess
description: Score how risky the current code change is (breaking surface, blast radius, change scope) with a script, no questions asked, and act on the result. Use before ending a Run indefinitely or /loop round, before merging a worktree, on "risk assessment", "how risky is this change", "blast radius", or as a gate Check. Not for security holes (security-review, security-audit) or correctness (code-review).
---

# Risk assessment

A deterministic script scores the diff against a base. It asks nothing, calls no model and costs nothing, so it is safe in hands-off runs.

## Run

~~~bash
node ~/.claude/skills/risk-assess/scripts/risk-analyze.cjs --markdown                # uncommitted work vs HEAD
node ~/.claude/skills/risk-assess/scripts/risk-analyze.cjs --markdown --base main    # a worktree branch vs main
node ~/.claude/skills/risk-assess/scripts/risk-analyze.cjs --markdown --mode deep    # adds 90-day churn, hotspots, importers of importers
~~~

Drop --markdown for JSON. Run it from inside the repo. In a worktree chat use --base main so committed and uncommitted work both count.

In a worktree that also holds main's uncommitted files, run it in a clean clone: `git clone -q <main> /tmp/<name>`, copy only your changed files over it, run the script there with `< /dev/null`. No commit is needed. In the worktree it scores every copied file too, so the result is main's as much as yours.

In a repo with no commits the script exits 2 with `Invalid base ref: HEAD`. When `git log -1` fails, save a base before the first edit: `GIT_INDEX_FILE=/tmp/<name>-index git add -A`, then `GIT_INDEX_FILE=/tmp/<name>-index git write-tree` prints a tree id. After the edits run the same `git add -A` again, then the script with the same `GIT_INDEX_FILE` and `--base <tree id>`. No commit is needed.

| Score | Level | Gate | Exit |
|-------|-------|------|------|
| 0-29 | Low | PASS | 0 |
| 30-49 | Medium | PASS | 0 |
| 50-74 | High | REVIEW | 1 |
| 75-100 | Critical | BLOCK | 2 |

Score = breaking surface 45% (removed or renamed exports, changed signatures, removed type fields or config keys, deleted modules) + blast radius 35% (files that import a changed module, grep based) + change scope 20% (files, lines, folders, renames). Exit 2 also means the script failed (bad base ref, not a repo).

## Act on it

Never ask the user. Decide, act, and note what you did.

- **Low or Medium:** one line in the report or Risks, then go on.
- **High:** run --mode deep. For each file in Top Affected and each breaking signal, read the importers, run the tests that cover them, and add a test where none does. Fix callers a removed or renamed export broke. Rerun; report the before and after score.
- **Critical:** do the High steps. If the change still scores Critical, split it: finish and check one part, park the rest under Left (or mcp__switchboard__todo_add). Under Run indefinitely do not end with the done line while a Critical score you could lower stands.
- **Migration flag with no rollback:** write the down migration.
- Add what the numbers miss, for example "high blast radius but every dependent is a test file".

## Hands-off use

- **Run indefinitely and /loop:** run it on the round's changes before the round ends; put the level and score in the round's notes or the standup Risks line. It is a check, not a reason to stop: a High or Critical result is work for this round or the next.
- **As a gate:** set the hub gate, or a goal's Check line, to fail only on Critical, so a large but sound feature does not loop forever:

~~~bash
node ~/.claude/skills/risk-assess/scripts/risk-analyze.cjs --base main >/dev/null; [ $? -lt 2 ]
~~~

  Use the plain exit code (fails on High too) only when the goal is a small, contained change.

Source: risk-assess from [sd0x-dev-flow](https://github.com/sd0xdev/sd0x-dev-flow) by sd0xdev, MIT (see LICENSE). The script is vendored with local helpers; this page is rewritten for Switchboard.

<!-- switchboard generic copy -->
