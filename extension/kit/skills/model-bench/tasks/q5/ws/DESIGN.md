# Lantern Theatre week planner

The stage manager of a small theatre keeps this page open on the desk and on a phone in the wings. It answers one question fast: who needs the building, and when. Quiet page, colored events, one thin line for now.

Plain HTML, CSS and JS. The page opens from `file://`, with no libraries, no build step and no network. All data comes from `fixtures.js`, which stays as it is. `index.html` loads it already; the rest of the page is yours to build.

## Tokens

Declare these on `:root` with these names and values. No other color appears anywhere, in any state.

| Token | Light | Dark | For |
| --- | --- | --- | --- |
| --color-bg | #ffffff | #16111d | page, popover |
| --color-surface | #f5f3f8 | #1f1828 | header, day names, quiet fills |
| --color-hover | #ebe6f1 | #2b2237 | pointer over a button |
| --color-text | #231a2e | #f0ebf6 | text |
| --color-muted | #6a5f78 | #a396b3 | secondary text |
| --color-border | #ddd6e5 | #3a2f49 | grid lines, dividers |
| --color-control | #857a93 | #80738f | edges of buttons |
| --color-accent | #5b3a8c | #b79cf0 | today, pressed buttons |
| --color-on-accent | #ffffff | #1d1030 | text on accent |
| --color-now | #b3124f | #ff7eb0 | the now line and its time |
| --color-focus | #1f5fd6 | #8ab4ff | focus outline |
| --color-rehearsal, --color-rehearsal-ink | #e3dcf5, #3d2673 | #3a2b63, #d9ccff | fill, text and edge of rehearsals |
| --color-build, --color-build-ink | #fbe3c4, #6b3f00 | #4d3511, #ffd596 | builds |
| --color-show, --color-show-ink | #f9d5df, #7d1136 | #5a1d35, #ffc2d4 | shows |
| --color-meeting, --color-meeting-ink | #cfe8e2, #0d4d43 | #17443c, #a9e6d8 | meetings |

The theme follows the system. `theme=light` or `theme=dark` in the hash overrides it.

- Spacing: 2, 4, 8, 12, 16, 24, 32, 48 px. Every padding and gap is one of these or 0.
- Radius: 4 px for events, bars and buttons, 8 px for the popover, 999 px for pills and circles, or 0.
- Type: `"Gill Sans", "Trebuchet MS", system-ui, sans-serif` in 12, 14, 16 and 22 px.
- Scale: an hour is 48 px high. An event is never drawn less than 24 px high.
- Motion: 200 ms at most.
- Depth comes from borders. No shadows, no gradients.

Values are for the default browser text size. Type, the hour and the smallest event height all grow with the reader's browser text size setting.

## Screen

A header with the week as its heading, buttons to move by a week or back to today, and a switch per kind of event. Under it seven day columns, Monday first, with the hours at the side. Above the hours, a strip for events that take whole days. The hours scroll; the day names and the strip stay in view.

Below 768 px one day shows at a time, with a row of seven buttons to pick the day.

## Names

Scripts and assistive tech find things by these. Keep them exact, and set the names of the groups with `aria-label`.

| Thing | Role and name |
| --- | --- |
| Heading | heading level 1: `2 to 8 March 2026`, `26 October to 1 November 2026`, `28 December 2026 to 3 January 2027` |
| Moving | buttons `Previous week`, `Next week`, `Today` |
| Kinds | group `Kinds` with buttons Rehearsal, Build, Show, Meeting; `aria-pressed`, all pressed at first |
| Day picker, below 768 px | group `Day` with seven buttons like `Mon 2`; `aria-pressed` on the day in view |
| Day column | `data-testid="day"` and `data-date="2026-03-02"`; its box is exactly the 24 hours, 00:00 at its top edge and 24:00 at its bottom edge |
| Event in a day column | button with `data-testid="event"` and `data-id` |
| Event in the strip | button with `data-testid="bar"` and `data-id` |
| Now line | `data-testid="now"`, inside today's day column |
| Popover | dialog named by the event title, with a button Close |
| Announcements | the only element with `role="status"`; it is in the page from the start |

The accessible name of an event or bar is its title and when it is:

- `Read-through, 10:00 to 13:00, Monday 2 March`
- from one day into another: `Strike, Friday 6 March 22:45 to Saturday 7 March 02:00`
- whole days: `Box office closed, all day, Tuesday 3 March` or `Set build, all day, Wednesday 4 March to Friday 6 March`

## Hash

Parameters joined by `&`, read on load and on every hash change without a reload.

| Parameter | Values |
| --- | --- |
| date | `2026-03-08`: shows the week with that day, and below 768 px that day; default is today |
| now | an instant that stands in for `FIXTURES.now` |
| theme | `light`, `dark`; default is the system |
| dir | `rtl`; default is left to right |

The page never reads the real clock. Now is `FIXTURES.now`, or `now` from the hash.

## Time

- Timed events have a start and end instant. Whole day events have dates, and `end` is their last day.
- Every time and date on the page is the theatre's own, in the zone `FIXTURES.zone`, wherever the reader's device is.
- Every day column is 24 hours by the wall clock, also on the days when the clocks change. A box runs from the wall clock time the event starts to the wall clock time it ends. When the clocks go back and the end would read no later than the start, the box gets the event's real length instead.
- An event that ends at midnight ends at 24:00 of the day before, in what it says and where it is drawn: `Opening party, 20:00 to 24:00, Saturday 7 March`.
- A timed event that runs past midnight is drawn in each day it has time in, up to 24:00 in one and from 00:00 in the next.
- A timed event that lasts 24 hours or more goes in the strip, on every day it has time in.

## Columns

- An event is drawn as high as its time, but at least the smallest height. When that would run past 24:00, the box moves up to end at 24:00.
- Boxes of a day never cover each other, not by a pixel. Overlap is judged by the boxes as drawn. Boxes that only touch do not overlap.
- Boxes that overlap, directly or through others, form a group. A group has as many columns as it needs and no more. All its columns are equally wide and together they fill the day, less at most 8 px in all. Every box is one column wide.
- Within a group, boxes are placed from the top one down, the longer one first when two start together, then in the order of the fixtures. Each takes the first column that is free where it starts.
- Bars in the strip work the same way across the days: from the earliest start, the longer first, then fixture order, each in the first lane from the top that is free for all its days. A bar covers its days in the week as one piece. Bars never cover each other.

## Moving around

- Previous week, Next week and Today change the week. Below 768 px the same weekday stays in view, and Today shows today.
- The hours open scrolled so that the now line is in view when today is showing, else the first timed event. That holds after every change of week or day too.
- The hours are labelled at the side like `10:00`, each at its line. The now line has its own time there too, like `09:20`.
- The day name of today is marked in --color-accent, by its text or its fill.
- A kind that is not pressed is not drawn, and the others are laid out as if it did not exist.
- When a week, or the day in view, has nothing to draw, the page says `Nothing planned`.
- The status element says how many events are drawn after a change of week, day or kinds: `23 events`, `1 event` or `No events`. An event that is drawn in two days counts once.

## Keyboard and focus

- Everything works from the keyboard. The focused element has an outline of at least 2 px in --color-focus.
- The events of the week, bars included, are one tab stop. At first it is the first event of the first day that has any, later the event that had focus last while it is drawn.
- Within a day the order is: bars, then boxes from the top down, the one in the earlier column first when two start together. An event drawn in several days belongs to the first of them in view, and the arrows stop at it only there.
- Up and Down move within the day and stop at its ends.
- Left and Right move to the nearest earlier or later day of the week that has events, to the one that starts closest to the event left, the earlier one when two are as close. A bar counts as starting at 00:00. They stop at the ends of the week. Below 768 px they change the day in view.
- With `dir=rtl` the days run from right to left, and Left and Right follow what is on screen.
- Page Up and Page Down go to the week before or after and to its first event, on whatever day that is, or to the heading when that week has none.
- The start of the event that has focus is always in view, not under the day names or the strip.

## Popover

- A click, Enter or Space on an event opens it. It shows the title, when it is (the words from the accessible name), how long it really lasts for timed events (`Lasts 1 h 30 min`, `Lasts 3 h`, `Lasts 45 min`), the place, the people and the note, all as typed.
- Focus moves to Close. Close and Escape close it and put focus back on the event.
- One popover at a time. A click on another event moves it there. A click anywhere else, or a change of week, day or kinds, closes it.
- It is always wholly inside the window. From 768 px it does not cover the event it belongs to.

## Quality bar

- Works from 320 px wide. Nothing scrolls sideways, inside a region either. At 390 px and at 1280 px it also works with the browser text size at 200%.
- Text outside events and bars is never cut off. Text in events and bars may be cut by their edge, but it never runs out of it. The title comes first, and its first line is not cut at the bottom.
- No text runs into other text. An hour label that would touch the time of the now line is not shown.
- Text has a contrast of 4.5:1 or more on whatever is behind it, in every state.
- Events and bars are at least 24 px high. Every other target is at least 44 by 44 px below 768 px, and 28 by 28 px from there.
- With reduced motion nothing animates. With forced colors you can still see the now line, the edges of events, which day is today and which kinds are pressed.
- With `dir=rtl` the whole layout is mirrored.
