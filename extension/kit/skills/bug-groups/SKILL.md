---
name: bug-groups
description: Group the bugs a tester run found (web-agent-testers REPORT.md, mobile-agent-testers SUMMARY.md, a qa report) into fix-sized groups, check which groups are already on the Switchboard to-do, and send only the new ones with todo_add so another chat fixes and tests them. Use after a tester run, or on "send the bugs to the to-do", "group these bugs", "bug groups".
---

# Bug groups to the to-do

Turns one tester report into to-do items, one per group of related bugs, and never sends a group twice.

## 1. Read the report

- web-agent-testers: `web-agent-testers/REPORT.md` (merged across personas), screenshots under `web-agent-testers/runs/`.
- mobile-agent-testers: `runs/<run id>/SUMMARY.md` in the testers repo.
- Any other bug list works the same way.

Open the screenshot of each serious bug before you trust it: testers misread screens. Leave out false alarms and say which.

## 2. Leave out what is already open

`git show refs/switchboard/todo:todo.json` in the project repo. A bug an open item already names (look for "Fix and test tester bugs") stays out of the new groups.

## 3. Group

One group is one fix session: the same page or screen, or the same cause (one missing translation, one layout rule). At most 6 bugs per group, most serious group first. Write `bug-groups.json` next to the report:

~~~json
[
  { "title": "Cart counter and confirmation", "area": "/cart", "report": "web-agent-testers/REPORT.md",
    "bugs": ["Cart (0) stays after Add to cart; Desktop Chrome, Galaxy S24; runs/nadia/04.png", "..."] }
]
~~~

`area` is the page path or screen name. Each bug is one line: what happens, devices, screenshot.

## 4. Check and send

~~~bash
node ~/.claude/skills/bug-groups/scripts/groups.mjs <bug-groups.json> <project folder>
~~~

It prints each group's key and status: `new` (with the exact `text` to send), `sent` (open item id) or `done` (recently finished). Exit 1 means some are new.

For each `new` group, call the switchboard `todo_add` tool with its `text` word for word: the text ends with a `bug-group <key>` tag, which is how the next run knows it was sent. Then run the script again: every group must say `sent` (exit 0). That is the check that the link works.

## 5. Tell the user

One line per group: title, status, to-do id. Each new item starts its own chat that fixes the bugs and reruns the tester path.

<!-- switchboard generic copy -->
