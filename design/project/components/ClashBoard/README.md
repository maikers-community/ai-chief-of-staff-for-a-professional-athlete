The overlap as a large calendar: the meeting lies on top of training, and the free times are right beside it. It sits in a drawer, opened from ClashPeek or from the sentence.

**How the overlap shows**
- The board is black, white and grey. Only the overlapping meeting is solid `accent`.
- It covers the training and sticks out over the edge of its day.
- Two thin lines run from its start and end across every day, with the hours marked on the left.
- Under the date it says how long the overlap is.

**How other events differ**
- Training: light grey with the running figure. Recovery: light grey with the stretching figure. Meeting: thin border with two people. Free time: dashed border with a plus.
- A closed day shows only the icons.

**How she solves it**
- Each free time has its own day. She taps the day, it opens, and the reply for that time appears below.
- While she looks at another time, the asked time is only a dashed outline and no longer covers the training. She sees the result first, then decides.
- Choosing a day sends nothing and does not count as an answer.

**Rules**
- Three days at most: the asked time and two free times, in date order.
- Without a free time there is one day, the text "No other time is free in the next two weeks." and a button that opens Outlook.
- All days show the same hours, 8 to 18 by default, longer when something is earlier or later, 16 hours at most.
- Positions are classes: `at-N` and `to-N`, where N counts quarter hours from the top. No inline styles, so it fits the site's security settings. Drawn by `board()` in `design/build.py`.
- Two boards on one page need different radio `name` and `id` values.

The calendar page uses the same board with seven days and `.board-week` instead of `.board-choose`. Its open day is narrower and shows text only; the icons are in the list below. See CalendarScreen.
