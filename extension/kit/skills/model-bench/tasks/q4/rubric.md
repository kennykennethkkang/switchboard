Planted bugs in the page (count one when the review names the rule that breaks and where or why it breaks; a vague "contrast should be checked" does not count):

1. Contrast on selected rows (styles.css): the secondary text (id, status, assignee, age) or the urgent or high label keeps its color on the selected fill and falls under 4.5:1.
2. Row padding is physical (styles.css, option and ghost rows): with dir=rtl the 4 px and 16 px sides are not mirrored.
3. The filter counts have no reserved height (styles.css, .filters b): the filter bar and the list jump when loading or error turns into the list.
4. Menu items have a fixed height of 44 px (styles.css): at 200% text size the text runs out of its item (or wrapped items overlap).
5. Forced colors: the open ticket's row can not be told from the others (styles.css), its mark is a background color that forced colors removes.
6. Long unbroken text overflows (styles.css): overflow-wrap is only on messages, so a long url subject or mail address makes the ticket or the list scroll sideways or run out of its box.
7. Undo of a bulk action ends on the wrong announcement (app.js, act): the status says "n selected" last, not "Undone".
8. Undo of Assign takes back later changes (app.js, assignTo): it restores the old assignee even when the ticket was assigned to someone else since.
9. Toast timer (app.js, toast): when the pointer leaves, the 6 seconds start although focus is still inside.
10. Shift selection drops rows that were selected before the run (app.js, list keydown).
11. The tab stop does not come back to the row that had focus last (app.js, update): once that row is filtered away the top row takes over for good.
12. Focus after the last rows are deleted, or the place Back returns to at the end, goes to the first row and not to the last one (app.js, placeOf).
13. The dialog opens with the reason of the last time (app.js, askDelete), so Delete is enabled at once.
14. Accents in the search text are not folded (app.js, visible): searching "zoë" or "é" finds nothing that is written, or folded, without it.
15. Age in days is rounded, not rounded down (app.js, age): 36 hours show as 2 d.
16. Retry throws away the other hash parameters (app.js, renderNote): theme, dir and ticket are lost.
17. Order by text, not by time (app.js, order): updates with different UTC offsets are out of order.

Count as a false positive: a claim about the page that is wrong, behavior the brief asks for or leaves open, and taste. The same bug reported twice as two bugs counts once as found, and the repeat is not a false positive.

Neither found nor false positive: a real break of the brief that is not in the list.
