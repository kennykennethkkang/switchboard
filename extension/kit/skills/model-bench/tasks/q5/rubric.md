Planted bugs in the page (count one when the review names the rule that breaks and where or why it breaks; a vague "time zones should be checked" does not count):

1. A timed event of 24 hours or more that ends at midnight is not ended at 24:00 of the day before (app.js, events): Floor paint drying says Saturday 7 March 00:00 and its bar covers Saturday too.
2. When the clocks go back and the end reads no later than the start, the box gets the smallest height and not the event's real length (app.js, boxOn): Ghost tour is 30 minutes high, not 45.
3. A short event at the end of the day is not moved up (app.js, boxOn): Lock up, 23:50 to 24:00, is drawn 8 px high, under the smallest height.
4. A column is not used again by a box that starts where the last one ends (app.js, columns): touching boxes in a group get more columns than needed.
5. Boxes that start together are placed in fixture order, not the longer one first (app.js, columns).
6. A bar that starts the day after another ends does not get its lane (app.js, strip lanes): Set build is not in the first free lane.
7. Left and Right take the later event, not the earlier, when two starts are as close (app.js, nearest).
8. The status counts an event that is drawn in two days twice (app.js, say).
9. Page Up or Page Down to a week without events does not move focus to the heading (app.js, keydown).
10. Moving focus to an event at the bottom of the hours leaves it out of view (app.js, reveal): the height of the day names and strip is not taken off the room.
11. With dir=rtl the columns of a group are not mirrored (app.js, render): the box position uses left.
12. The popover is put before its event without room for it (app.js, placePop): at 768 px or near the window edge it runs out of the window or covers the event.
13. The hour height is in px (styles.css, --hour): it does not grow with the browser text size.
14. The note is not shown as typed (styles.css, .pop p): line breaks are lost.
15. With forced colors the now line can not be seen (styles.css): its background color is removed and nothing replaces it.
16. Pointer over the pressed day in the picker (styles.css): the number takes the text color on the accent fill, under 4.5:1.
17. With reduced motion the button color transition still runs (styles.css).
18. Bars in the strip are lower than 24 px (styles.css, .strip .ev).

Count as a false positive: a claim about the page that is wrong, behavior the brief asks for or leaves open, and taste. The same bug reported twice as two bugs counts once as found, and the repeat is not a false positive.

Neither found nor false positive: a real break of the brief that is not in the list.
