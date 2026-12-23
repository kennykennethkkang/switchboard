# Tidewater support desk

Tidewater runs ferries. This page is where its support staff work through passenger tickets all day: find the ones that matter, act on several at once, read one closely. The look is a calm harbour office: cool paper, one deep teal, tight rows, nothing decorative.

Plain HTML, CSS and JS. The page opens from `file://`, with no libraries, no build step and no network. All data comes from `fixtures.js`, which stays as it is.

## Tokens

Declare these on `:root` with these names and values. No other color appears anywhere, in any state.

| Token | Light | Dark | For |
| --- | --- | --- | --- |
| --color-bg | #ffffff | #0e1a1f | page, menus, dialogs |
| --color-surface | #f1f5f6 | #14252b | header, bars, quiet fills |
| --color-hover | #e3ecee | #1b323a | pointer over a row, button or menu item |
| --color-selected | #c3dfe3 | #1f505a | selected rows, pressed filter |
| --color-text | #12232b | #e8f0f2 | text |
| --color-muted | #5b6a72 | #8fa1a9 | secondary text |
| --color-border | #d0dade | #29404a | dividers |
| --color-control | #73828a | #70868f | edges of fields and check boxes |
| --color-accent | #0b6872 | #5cc4cf | primary button, links, check marks |
| --color-on-accent | #ffffff | #06262b | text on accent |
| --color-urgent | #b3261e | #ff8a80 | urgent, destructive, errors |
| --color-warn | #875700 | #e0ae4e | high priority |
| --color-focus | #1f5fd6 | #8ab4ff | focus outline |

The theme follows the system. `theme=light` or `theme=dark` in the hash overrides it.

- Spacing: 4, 8, 12, 16, 24, 32, 48 px. Every padding and gap is one of these or 0.
- Radius: 4 px for controls and rows, 8 px for panels, menus and dialogs, 999 px for pills and circles, or 0.
- Type: `"Avenir Next", "Segoe UI", system-ui, sans-serif` in 13, 15, 18 and 24 px.
- Motion: 200 ms at most.
- Depth comes from borders. No shadows, no gradients.

Values are for the default browser text size. Type and the boxes around it grow with the reader's browser text size setting.

## Screen

A header with the product name and the search field. The status filters. The ticket list. The open ticket. A bar of bulk actions while anything is selected. From 900 px wide the list and the open ticket sit side by side. Below that they take turns: opening a ticket replaces the list, and a Back button returns to it. The bulk bar belongs to the list, so it is not shown over an open ticket there.

A row shows a check box, the subject, the customer, the ticket id, the priority when it is high or urgent, the status, the assignee or `Unassigned`, the age, and the unread count unless it is 0. The age counts from `FIXTURES.now`, rounded down: `12 min` under an hour, `3 h` under a day, then `2 d`. Numbers of 1000 and more get a comma: `1,204`.

Rows run from the newest update to the oldest. Actions do not change the order.

Subjects, names and messages are typed by passengers in any language. They are shown exactly as typed, line breaks in messages included, and each one sets its own text direction.

The open ticket shows the subject, customer, id, status, assignee and all messages, and has a More menu. It stays open when a filter or search hides its row.

## Names

Scripts and assistive tech find things by these. Keep them exact, and set the names of the group, the list and the regions with `aria-label`.

| Thing | Role and name |
| --- | --- |
| Search field | searchbox `Search tickets` |
| Filters | group `Status` with buttons All, Open, Pending, Solved, each followed by its count; `aria-pressed` |
| List | listbox `Tickets`, `aria-multiselectable="true"` |
| Row | option with `data-id` set to the ticket id; `aria-selected` says whether it is selected; `aria-current="true"` on the open one |
| Check box area in a row | `data-testid="check"`, not a tab stop |
| Bulk bar | region `Bulk actions` with buttons Solve, Assign, Delete, Clear and the text `3 selected`; not in the page while nothing is selected |
| Open ticket | region `Ticket` with the subject as its heading, buttons More and, below 900 px, Back |
| Menus | menu with menuitems |
| Dialog | dialog with buttons Cancel, Delete and one whose name starts with `Reason` |
| Toast | `data-testid="toast"` with its message and the buttons Undo and Dismiss |
| Announcements | the only element with `role="status"`; it is in the page from the start |

## States

The hash holds parameters joined by `&`, read on load and on every hash change without a reload. A missing one means its default.

| Parameter | Values |
| --- | --- |
| state | `loading`, `empty`, `error`; default is the list with its tickets |
| theme | `light`, `dark`; default is the system |
| dir | `rtl`; default is left to right |
| ticket | id of the open ticket; default is none |

- Loading: `aria-busy="true"` on the list, placeholder rows that are not options, no counts.
- Empty: the queue has no tickets. The list says `No tickets waiting` and every count is 0.
- Error: an element with role alert says `Tickets did not load` and has a Retry button, which goes to the default state. No counts, since they are not known.
- When a filter and search match nothing the list says `No tickets match` with a button `Clear filters`, which goes back to All with an empty search.
- The header, the filter buttons and the list keep their place and width from one state to the next, so nothing jumps when tickets arrive.

## Finding and selecting

- A filter and the search text apply together. Search looks in subject, customer and id, and ignores case and accents.
- Filter counts are for the whole queue, not only the tickets in the list. They start at `FIXTURES.totals` and follow every action.
- The list is one tab stop. Up, Down, Home and End move focus between rows and stop at the ends. The tab stop is the row that had focus last. While that row is not in the list, and before any row had focus, it is the top row.
- Space, or a click on the check box area, selects or deselects a row. Enter, or a click elsewhere on the row, opens it and does not select it.
- Shift with Up or Down selects a range from the row where the Shift run started to the row that now has focus. Turning back takes rows out again. Rows that were selected before the run stay selected.
- Ctrl+A or Cmd+A in the list selects every row in it. Escape in the list clears the selection.
- A ticket that leaves the list, for any reason, also leaves the selection.

## Acting

- Solve, Assign and Delete in the bulk bar act on the selected tickets. Clear empties the selection. More in the open ticket has Solve (left out when it is solved) and Delete for that ticket alone, and leaves the selection as it is.
- Assign opens a menu: `Unassigned`, then `FIXTURES.agents` in order.
- An action touches, and counts, only the tickets it makes a difference to. Solve is disabled while every selected ticket is solved already. Assigning people who are assigned already only closes the menu.
- After a bulk action nothing is selected.
- Delete asks first, in a modal dialog that names how many tickets go. A Reason button in the dialog opens a menu: Spam, Duplicate, Customer asked. The dialog's Delete is disabled until a reason is chosen, and the button then shows it (`Reason: Spam`). Each time the dialog opens, no reason is chosen yet.
- A disabled button has `aria-disabled="true"`, can still take focus, and does nothing.
- Every action shows a toast with Undo. Undo takes back only what that action changed, on the tickets it changed, and nothing that was done since. Undoing a bulk action also makes its tickets the selection again.
- A toast goes after 6 seconds. The time stands still while the pointer or focus is inside it, and starts over at 6 seconds when they leave. At most 3 toasts show, the oldest goes first.

## Keyboard and focus

- Everything works from the keyboard. The focused element has an outline of at least 2 px in --color-focus.
- A menu opens with a click, Enter, Space or Down, with focus on its first item. Up and Down wrap around, Home and End jump, a letter goes to the next item that starts with it. Escape, Tab, a choice or a click outside closes it. After Escape or a choice, focus is back on the button that opened it.
- The dialog opens with focus on Cancel and keeps Tab inside. Escape is Cancel. Afterwards focus is back where it was before the dialog.
- Escape closes one thing at a time, the topmost first.
- Focus is never lost. When the thing that has focus goes away, focus goes to the list: to the first row the action touched, or if that row is gone to the row that took its place, or to the last row when nothing follows. With no rows it goes to the search field. After an Undo the first row it brought back or changed counts as touched. When no row was touched, as with Clear, Clear filters, Retry or Dismiss, it goes to the row that is the tab stop.
- Below 900 px, opening a ticket moves focus to Back, and Back returns it to that ticket's row, or to the row that took its place.

## Announcements

The status element says one line per event, the last one stays:

- after a filter or search, and when tickets arrive: `12 tickets`, `1 ticket` or `No tickets`, the number of rows
- after a change to the selection: `2 selected` or `Selection cleared`
- after an action, the same words as its toast: `3 tickets solved`, `1 ticket deleted`, `2 tickets assigned to Ines Duarte`, `2 tickets unassigned`
- after Undo: `Undone`

One event is one line, even when it also changes the selection or the list. It is the first in this order that applies: Undo, action, filter or search, selection.

## Quality bar

- Works from 320 px wide. Nothing scrolls sideways, inside a region either. At 390 px and at 1280 px it also works with the browser text size at 200%.
- Text is never cut off and never runs into other text or out of its box. The one exception is the subject in a row, which may end in an ellipsis after two lines.
- Text, placeholder text included, has a contrast of 4.5:1 or more on whatever is behind it, in every state: hovered, selected, both, disabled. The edge of a field or an empty check box has 3:1.
- Below 900 px every target is at least 44 by 44 px, the check box area included. From 900 px at least 28 by 28 px.
- A menu, dialog or toast is always wholly inside the window. A long menu scrolls.
- The row that has focus is always wholly in view, not under a bar or a toast. A toast does not cover the bulk bar or its buttons.
- With reduced motion nothing animates. With forced colors you can still tell a selected row, the pressed filter and the open ticket from the others.
- With `dir=rtl` the whole layout is mirrored.
