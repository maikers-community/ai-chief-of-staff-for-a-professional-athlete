"""All guideline text of the design system."""
DOCS={
'TodayScreen':'''Home screen example, light and dark side by side, with the project's sample people and events in English.

**Three levels**
1. One sentence. Reading only this is enough to know what matters today.
2. The overlap and the other decisions. One line per matter, enough to decide whether to open it. Her day and the countdown follow when she scrolls.
3. The drawer: compare times, reply, original email.

What the sentence already says is not repeated in the list. Without an overlap there is no drawing, and the list follows the sentence. Emails for the manager and emails that need nothing are not on this screen.''',
'CalendarScreen':'''The whole year in three steps: Week, Month and Year. Tap the control at the top, or tap a month in the year and then a day in the month.

**Week**: Monday to Sunday. The day with an overlap is open, otherwise today, otherwise Monday. The list below follows the open day. An event that lasts all day or longer is a bar above the hours.

**Month**: each day shows one icon, the most important thing on it: overlap, competition, camp, then meeting. A day opens its week with that day open.

**Year**: twelve months from this one, two side by side. It marks only what shapes a season: camps and competitions as black bars, overlaps as solid orange circles. Today is an open circle, as in her day. A month opens.

**Training is left out of Month and Year.** It is there on most days, so it would hide everything else. The week shows it.

**Moving**
- The arrows go one week or one month back or forward. At the end of the known calendar an arrow is grey.
- In the app each week, month and year has its own address, so the arrows, days and months are links and the back gesture works. The small script in this example only stands in for that.
- The example has six weeks. In the app every week opens.

**The sentence** says what matters in the period: "One overlap, on Thursday.", "Training camp from 11 to 17 January.", "Only training so far.", "No overlaps this week."

Where the connected calendars were not read that far ahead, say so under the last known month. Do not show empty months as free.''',
'Logo':'''A medal that is also the closure of a folder: the athlete, and everything kept in order for her. Two black straps and an orange disc, on white.

It shows no sport on purpose: the athlete can come from any Olympic sport. Never use the Olympic rings or the look of a real medal.

**Using it**
- One version for every size, from 1024 down to 32px.
- The straps are vertical and parallel. Spread apart they are only a medal; straight they are also the straps of a folder.
- They run to the top edge, as if they came around the folder. Do not shorten them or add space above.
- The file is a full white square. The phone and Telegram cut the corners, so do not round it first.
- Always on white, in light and dark mode.
- Do not turn it, recolour it or put it inside the interface. There, orange is only for overlaps, and the screens start with their title.

**Files** in `design/logo/`: `app-icon.svg`, `apple-touch-icon.png` (180), `icon-192.png`, `icon-512.png`, `telegram-bot-640.png`, `favicon-32.png`.''',
'Summary':'''The day in one sentence, at the top of the home screen. This is what people remember about the product.

**Writing it**
- The first sentence names the one thing that needs her most. The second says how to solve it, or whether the rest can wait. Two sentences at most, about 15 words.
- Give the conclusion, not a count. "Squad meeting overlaps with training", not "You have 3 meetings and 2 tasks".
- No greeting, no cheering, no exclamation marks, no avatar.

**Which sentence**: go down the list and use the first that fits.

| Situation | Sentence |
|---|---|
| Overlap | {Day}'s {meeting} overlaps with {training}. {N} other times are free. |
| Overlap, no free time | {Day}'s {meeting} overlaps with {training}. No other time is free in the next two weeks. |
| Place changed, for two days | {Event} moved to {city}. Check your whereabouts. |
| Deadline | {Sender} needs {what} by {day}. {N} more can wait. |
| Invitation without an overlap | {Sender} invites you to {meeting} on {day}. No deadline. |
| Request, no deadline | {Sender} asks for {what}. No deadline. |
| Nothing | Nothing needs you today. After {training}, you are free until {time}. |

**Details**
- More than six days away: the date instead of the weekday, "Squad meeting on Thu 17 Dec overlaps with training."
- No short phrase for {what}: "Lena Vogt needs an answer by Wednesday." or "Lena Vogt waits for your answer." Without a drafted reply: "An email from Lena Vogt needs a look."
- Others are due the same day: "One more is open." instead of "can wait".
- A suspicious email never leads the sentence.

Fill fixed sentences with data instead of letting a model write freely. Every word then matches an email or an event.

**Two tones**: key words in `ink`, connecting words in `ink-soft`, so the key words can be read alone. Mark key words with `.fact`, three at most. The one that opens a drawer is a button, the others are spans. The overlapping meeting also gets `.fact-clash`, the only coloured word. Events and emails get their icon in front, two at most.''',
'DayLine':'''The day from top to bottom, under "Your day" on the home screen. She scrolls to it; it has no drawer of its own, because there is nothing to decide. For an overlap, use ClashBoard.

- Each event is one step: start time, icon, name, and when it ends.
- A free stretch is a short dotted line with "Free until 18:00", however long it is. Distances do not show duration; the times do.
- The open circle is now. It appears only for today, and what is over turns `ink-soft`.
- Leave out gaps under an hour.
- All-day events go above the first step.
- A step with more to see, such as a meeting with a brief, can open its drawer.''',
'Icon':'''One set of solid icons, most of them in two tones of the same colour.

**Two tones**
- The strong tone carries the meaning: the runner, the front person, the cup, the body of the envelope.
- The light tone is the same colour at 35%, for the part that adds depth: the barbell, the second person, the flap.
- Free time, Cancelled and Accounts are a light disc with a strong mark.
- One tone only: Overlap, Suspicious and Place, with the centre cut out so the background shows through and the mark stays clear. Recovery, Open and Close have one tone too.

**Colour**
- An icon takes the colour of the text beside it, and both tones follow: `ink`, `ink-soft`, or `on-accent` on a solid block.
- Only Overlap uses `accent`.
- Never give the two tones different hues.

**Using them**
- 20px everywhere, 24px in the navigation and in notices. Never shrink Open or Close, or their line looks thinner than the rest.
- Use Training when the kind of training is not known.
- Text always stands beside an icon. The exception is a closed day in the board, where opening the day shows the text.

**Same visual size**: the box is 24 for all, the drawing is not. Thin figures are about 22 high, the disc, triangle and shield about 18, wide shapes about 20. Compare a new icon in a list beside Training and Overlap, at 20px, before adding it. The sizes are in `FIT` in `design/icons.py`.

**Drawing a new one**: 24 grid, round corners. Choose one part to be light, and keep the icon readable from the strong part alone. A small mark inside a strong shape is cut out, never light.

**Source**: Training, Strength and Recovery are Apple's SF Symbols `figure.run`, `figure.strengthtraining.traditional` and `figure.cooldown`, licensed for mock-ups and apps on Apple's platforms. The rest is based on Tabler Icons 3.19.0 (MIT); keep `icons/LICENSE` with the files.''',
'ClashBoard':'''The overlap as a large calendar: the meeting lies on top of training, and the free times are right beside it. It sits in a drawer, opened from ClashPeek or from the sentence.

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

The calendar page uses the same board with seven days and `.board-week` instead of `.board-choose`. Its open day is narrower and shows text only; the icons are in the list below. See CalendarScreen.''',
'ClashPeek':'''The overlap on the home screen: the hours around it, cut out of the board. It opens the full ClashBoard.

- Time runs from top to bottom, as in the board, so the drawing looks familiar when the drawer opens.
- Training takes the full width. The meeting lies on top of it, to the right, so both names stay readable.
- Two thin lines mark the start and end of the overlap, with the hours on the left.
- Show from the start of the earlier event to the end of the later one, four hours at most.
- The line above gives the date and how long the overlap is. The chevron shows that it opens.
- With several overlaps, draw only the earliest. The others are in the calendar.

Drawn by `peek()` in `design/build.py`, with the same blocks and `at-N` classes as the board.''',
'Drawer':'''A drawer rises from the bottom and holds every detail and action for one matter. The home and calendar screens keep one line each; the details are here.

**Order**: title and person, what to decide, reply and buttons, status, original email (folded).

- Built with `popover` and `popovertarget`, so it opens and closes without script. A tap outside, Esc or the close button closes it.
- As tall as its content, up to 92% of the screen. Longer content scrolls inside.
- One at a time, and no drawer inside a drawer. The original email unfolds in place.
- Closing is not an answer, and it keeps the time she picked.
- In dark mode it uses `sheet`, one step lighter than the page.
- When Telegram opens one matter directly, show the same content as a full page, not a drawer.''',
'DecisionItem':'''One matter that waits for her decision. The whole row opens its drawer.

- Three tones: who in bold `ink`, what in one line of `ink-soft`, the deadline on the right.
- One line for the description. Cut it if it does not fit; the drawer has all of it.
- Give the day, not "urgent" or "high". Being first already means important.
- A row in this list is unanswered, so it needs no label. After she replies, the row shows the status and is gone the next time she opens the page.
- Three on the home screen at most, including the one in the sentence.
- Separator lines, no cards, no priority colours.''',
'ReplyDraft':'''A prepared reply. She copies it and sends it herself in Gmail or Outlook.

- The main button is "Open in Outlook" or "Open in Gmail", with "Copy reply" beside it.
- A sample email has nowhere to open: show only "Copy reply" and say that it is a sample.
- After opening or copying, the status stays "Not answered yet" until the sync finds her reply.
- After copying, the button says "Copied" for two seconds.
- To let her edit, put `.draft-text` on a textarea.
- Never write "Send". Nothing is sent from here.''',
'AgendaRow':'''One event in the calendar list, with the same icon as in the board.

- Start and end time on the right. "All day" for a whole day.
- An overlap says what it overlaps with.
- A cancelled event stays, struck through and marked "Cancelled".
- A chevron only where there is more to see, and then the whole row opens: an overlap opens ClashBoard, a meeting opens its brief, both in a drawer.''',
'Brief':'''What she needs to know before a meeting, in a drawer opened from the calendar or from her day. She often reads it a few minutes before it starts, so the top alone has to be enough.

**Order**
1. Goal: the one thing to get out of this meeting.
2. Still open: what has to be settled, four points at most.
3. Last time: what was said or agreed, three at most.
4. Who: role and organisation, two at most. She usually knows the person, so it comes last.

Leave out a part that has no points. The order in `app/lib/brief.mjs` is different; only the order on screen changes, the data stays.

**Other states**
- Not prepared yet: the title, then one main button, "Prepare brief". While it runs, the button says "Reading the emails…".
- The meeting or its emails changed: a plain notice at the top, "This brief is older than the latest email.", with "Update brief".
- No emails with these people: "There are no emails with these people." and the goal field, so she can still write her own.
- Without AI: the same layout with original sentences, and at the end "Original sentences, not summarised by AI."

Health stays out of briefs for sponsors and press, and nothing says that something was left out.''',
'Goal':'''Her goal for one meeting, at the top of the brief.

- **Suggested goal** comes from the emails and shows its source, which opens the original sentence. It is not hers until she taps "Use this goal".
- **Your goal** is what she took or wrote. It has no source, and no main button.
- "Write my own" and "Change goal" unfold a text field in place.
- One sentence that starts with a verb. Only one suggestion is shown; a second one from the data is left out.''',
'BriefPoint':'''One point of a brief, with its source right below. Tapping the point shows the original sentence.

- One fact, 20 words at most. Start with the matter: "Photo approval.", "Contract extension".
- A point without a source is not shown.
- The source is a name and a date, and "You" for her own emails. Quote the sentence as written, without translating or rewording.
- The whole row opens, not only the source line.''',
'Countdown':'''How many days are left until a race, a camp or anything else she chooses. It stands on the home screen under her day, so she scrolls to it.

- One countdown is large, the others are one line each, sorted by date.
- The large one is the one she marked with "Show large". If she marked none, it is the next competition, then the next camp.
- Count calendar days in her time zone: "47 days", "Tomorrow", "Today". The large one says "Today" in place of the number. The day after, it is gone.
- Four at most on the home screen.
- It is never `accent`, even on the last day. A countdown is not a warning.
- No encouragement and no advice about training.
- Tapping one opens it to change or remove. "Add" opens CountdownForm.
- With none yet: the title, "Add", and one line, "Count the days to a race or a camp."''',
'CountdownForm':'''A drawer to add a countdown: from her calendar with one tap, or her own with a name and a date.

- "From your calendar" lists competitions and camps first, then other single events, four at most. Repeating events, training, and what already has a countdown are left out.
- A countdown from the calendar follows its event: when the date moves, the number changes. If the event is cancelled, the countdown goes too.
- Her own countdown is kept here only. It does not create a calendar event.
- The same form changes an existing one, with "Save" and "Remove countdown". For one from the calendar, name and date are fixed.
- A date in the past cannot be saved: "Choose a day from today on."''',
'Status':'''The answer as read from her own accounts, not what she tapped here.

Use the text from `statusOf()` in `app/lib/status.mjs`. `waiting`, `accepted`, `declined`, `replied` and `closed` have classes of the same name; `tentative` uses `.status-maybe`.

Shapes tell them apart, not red and green. Open means unanswered, filled means answered.''',
'Button':'''A button for an action. One `.btn-main` per screen.

- The main button is `ink`, not `accent`, so the overlap stays the only colour.
- Say what happens: "Open in Outlook", not "OK" or "Continue".
- "Dismiss" uses `.btn-quiet`.
- While something runs, disable the button and say what it is doing.
- On a phone, the most important action uses `.btn-wide`.''',
'Notice':'''A notice on the page, placed above the thing it is about.

- `.notice`: suspicious email, whereabouts. Thin outline with an icon. Say what happened, then whether she has to do something.
- `.notice-plain`: explanations and results of an action, with `role="status"`.
- The whereabouts notice only says "check". It never says that something was filed or might be a violation.''',
'NavBar':'''Three places at the bottom of the phone, each with an icon and a word.

The current page has `aria-current="page"` and turns `ink`; the others are `ink-soft`. When Telegram opens a comparison, an email or a brief directly, leave the bar out and offer "Back to chat".''',
}
SUB={'Logo':'Home screen, Telegram, small','TodayScreen':'Home, tap to open drawers','CalendarScreen':'Week, month and year','Summary':'The day in one sentence','DayLine':'A day without overlaps','Icon':'Icons instead of colours','ClashBoard':'The overlap, tap a day','ClashPeek':'The overlap on the home screen','Drawer':'Details only when opened','DecisionItem':'One matter to decide','ReplyDraft':'Copy, then reply in the original app','AgendaRow':'One line in the calendar','BriefPoint':'One point with its source','Countdown':'Days until a race or a camp','CountdownForm':'Add one from the calendar, or your own','Brief':'Before a meeting','Goal':'Suggested, hers, being written','Status':'Has she answered?','Button':'Main, normal, quiet','Notice':'Things to know now','NavBar':'Bottom navigation'}
README='''An AI chief of staff on the phone, for one professional athlete, used in Telegram and on the web. She often looks for less than a minute before or after training, so every screen gives the conclusion first and then one action.

## Principles

1. **One sentence first.** Under the title stands the Summary: the one thing that needs her most, and how to solve it.
2. **Three levels.** One sentence, one line per matter, details in a drawer. Each level makes sense alone.
3. **Only overlaps have colour.** Screens are black, white and grey. `accent` is for overlaps, with one solid `accent` block per screen at most.
4. **Icons tell things apart, not colour blocks.** Training, recovery, meetings and free time each have an icon.
5. **She decides, and sees why.** Everything links to its original email, and a status shows only what really happened.

## Words

- Everything in the interface is in English: short sentences, "you" for her. Show a quote from an email in its original language. Write replies in the language of the person who receives them.
- Name the person, the time and the matter: "Overlaps with training".
- Sentence case. No all-caps labels, emoji or exclamation marks.
- Dates as "Wed 9 Dec", 24-hour times, ranges with "–".
- Give the deadline instead of "urgent". Never "Send", because replies are sent in Gmail or Outlook.

## Look

It follows iOS habits: system font, large title, thin separators, capsule buttons, bottom navigation.

- **Ground**: one layer of `ground` for the page, white or pure black. `fill` is the only light grey, for training, recovery, drafts and quotes. No cards, shadows or gradients. Only the drawer floats, on `sheet`.
- **Type**: the system font, which is San Francisco on an iPhone. No font file to load. `text-large` for the title, 17px for body text.
- **Tone**: `ink` for what matters, `ink-soft` for the rest. Use tone and size for order before anything else.
- **Space**: `space-16` at the sides, `space-40` between sections.
- **Corners**: `radius-block` for events, `radius-control` for drafts and notices, `radius-full` for buttons.
- **Focus**: a solid 3px `ink` outline.
- **Dark**: follows the system. The names stay, the values change, and components need nothing extra.
- **Motion**: two only. The drawer rises in 0.3 seconds, and a day in ClashBoard widens in 0.25. Both are off when the system asks for less motion.

## Icons

Use the 16 icons under Icon: solid, mostly in two tones of one colour. New ones follow the same rules. No emoji. Status uses filled and open circles, always beside text. The logo is under Logo; inside the interface, set the name in the system font at 700. Never use the Olympic rings or the marks of federations and brands.

## Telegram messages

Telegram decides the colour and font of a chat bubble. What can be designed is the order of the text and the buttons.

- The first line is the conclusion, with the same sentence as the Summary. A card about one event may leave out the day, because the date follows below.
- Then the time and the person, then the status, with an empty line between them.
- One matter per message. The main action is the first button, alone in its row.

```
Squad meeting overlaps with Intensive training.

Thu 10 Dec, 15:00–16:00
Petra Hahn, online
Two other times are free.

Not answered yet

[ Compare times ]
[ Dismiss ]
```

## In code

Plain HTML with classes, no React. Load `tokens.css`, then `components/bundle.css`, and wrap the page in `.screen`. Text styles are the `.text-*` classes, used together with component classes. Copy the markup from each component's preview.
'''
