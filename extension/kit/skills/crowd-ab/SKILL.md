---
name: crowd-ab
description: Use when the user says "crowd ab", "1000 AI users", "synthetic users", "which version would users pick", "A/B these", or right after a design or skill head-to-head, before shipping a UI change the user will see, and whenever two near-duplicate skills or plugins are compared.
---

# Crowd A/B

A panel of synthetic users votes between 2 to 4 options. Default 1000 personas through Jev (claude-x-jev). It is a cheap sniff test of preference, not a measure of real conversion.

While Switchboard Lab's Local models only switch is on (the default), jev.py rates on Ollama (qwen3 4b) and nothing reaches OpenRouter: $0, about 0.28 s a rating, so 1000 personas x 4 options take about 20 minutes on a 16 GB Mac. With it off, Jev runs on OpenRouter at about $0.05 for two short options.

## When to run

- After a design head-to-head or a skill head-to-head, on the finalists.
- Before shipping a UI change the user will see.
- When two near-duplicate skills or plugins are compared: run it next to the hidden-test bench, never instead of it. The bench says which one works; this says which one people would pick.

## Inputs

- Goal: what the user is trying to do ("sign up for a free account"). Set it to the job the new view is for. A glance-at-status goal always crowns a list or dashboard over a visual view; when testing a visual view, run its own goal too and report a glance-only loss as "loses on glance only", not as a loss.
- 2 to 4 options, each one of:
  - copy or skill output: pass the text, or `@file.txt`
  - HTML: `@page.html` (tags stripped to visible text)
  - screenshot: Jev reads text only. Read each image yourself and write one neutral, factual description per option with the same fields in the same order (layout, main text, buttons, colors, contrast, size of tap targets). Never say which you prefer in it. Pass those as the options. With `--panel`, the haiku panel gets the same descriptions.
    Every option's screenshot shows the same picked item, tab and data; if they differ, recapture before writing descriptions.
- Who writes the options: an agent that built neither option (usually qa). The builder of a variant never writes its description or runs crowd-ab on its own work.
- Labels: `--label` per option, same order, for the report.

## Run

Before a run, check the project plan with `node <this skill>/scripts/crowd-ab.mjs --plan --project <project> --kind <kind>`. Profiles are edited on Switchboard's Lab page.

```
node <this skill>/scripts/crowd-ab.mjs --goal "sign up" \
  --option @a.html --option @b.html --label "New" --label "Current" \
  [--n 1000] [--cap 1] [--seed 1] [--out dir] [--panel] [--balanced] [--dry-run] [--device phone=55,desktop=35,tablet=10]
```

The default device mix is 55% phone. For a desktop-first product pass `--device desktop=80,phone=10,tablet=10`.

What it does, so you do not redo it by hand:
- Builds N personas varied by age, tech skill, device, accessibility needs, intent and patience (seeded, repeatable).
- Jev: rates each option alone per persona (5 level appeal score plus the main reason from a fixed list: clearer, faster, trust, looks, accessible, familiar, none), one call per persona per option. The persona's pick is the higher score; scores within 0.15 of a level count as no preference. Never ask Jev to pick between options shown side by side: in a 1000 persona test it chose whichever was shown first 99.4% of the time. Jev returns labels only, never prose, so reasons are categories.
- Haiku panel: shows all options in a shuffled order per persona so position bias cancels, and reports how often the option shown first won (near 50% for two options means no bias; far off means the panel is reading position, not content).
- Prints a cost estimate, runs a 10 persona pilot, extrapolates the real cost and stops if it is over `--cap` (default $1). Under Local only it prints the rating count and the pilot's time estimate instead.
- Fallback when Jev or its OpenRouter key is missing, under Local only when Ollama or its model is not ready (`python3 <claude-x-jev>/scripts/jev.py status` says which), or with `--panel`: 30 personas via `claude -p --model haiku`, 4 at a time, with a one-line free text reason each. A fallback without `--panel` caps `--n` at the profile's `panelSize`, or 30 when unset. Stops on "hit your" usage limits. A winner needs Jev too: follow Deciding a winner.
- Live in Switchboard: every rating (Jev) or pick (haiku panel) lands in `~/.claude/switchboard/jev/<run>.jsonl`, and the Plan tab's Crowd A/B card shows the running vote share and the newest ratings as they come in.

## Deciding a winner

One Jev run is not enough to pick a design. In a 2026-11-19 bench with planted defects, Jev alone crowned the cluttered side and the ambiguous empty state with high confidence, and was blind to misleading copy. The panel alone crowned cosmetic near-ties. Together they gave 7 of 8 right, 0 wrong and 0 false winners on 4 controls, out of sample.

1. Run Jev twice with the same `--seed`: options in order, then reversed. With 3 or 4 options, rotate so each option is shown first once.
2. Run `--panel --balanced` once with the same options and device mix (30 haiku personas, no dollar cost). `--balanced` shows each option first to an equal share of personas, so position bias cancels exactly instead of by chance. If first-shown rate is over 60% without it, the panel result does not count.
3. A winner only when every Jev order and the panel name the same option. Otherwise report "no winner" and read the panel's why lines for what to fix. When Jev and the panel disagree, trust neither.
4. Treat a Jev win for the busier option as a warning: Jev prefers more controls.
5. MiroFish is for free-text doubts only, never the verdict: its feeds copy the first post, and it crowned opposite winners on two identical screens.

## Reading the result

After the user picks a label, record it with `node <this skill>/scripts/crowd-ab.mjs --record <run-id> --picked <label>`.

- Win rate is the leader against the runner-up on decisive votes; "no preference" is counted and shown but left out of that rate.
- 95% Wilson interval. A winner is declared only if the interval excludes 50%. Otherwise say "no winner" and do not pick one anyway.
- Segment splits show where the leader loses (for example 65+ or screen reader users). Segments under about 30 votes are noise; say so.
- Report to the user: verdict line, win rate with interval, no-preference share, position bias line (panel runs), the 2 or 3 segments that differ most, top reasons per option, cost.

## Limits

- Synthetic users share one model's taste. Treat a narrow win as a tie, and never as proof real users agree.
- Keep option text comparable in length and detail; a richer description wins on detail, not merit.
- The OpenRouter key is saved for jev.py. Never print it or pass it on the command line.
- The local model is not Jev. Bench of 2026-12-15 on 200 personas of two past questions: on the to-do layouts it named the same winner as Jev (and the user's pick), and every persona both found decisive agreed (117 of 117); on the map themes it crowned the longest description (Neon), which neither Jev (Abyss) nor the user (Orbit) picked, with appeal scores uncorrelated with Jev's (r = -0.13). Its reasons come back "none" for most ratings. Lean on the haiku panel and the both-orders rule even more, and treat a local win for the most detailed option as a warning.

## Test

`node --test <this skill>/scripts/crowd-ab.test.mjs` covers the interval, winner rule, segments, reasons and order decoding.

<!-- switchboard generic copy -->
