The day in one sentence, at the top of the home screen. This is what people remember about the product.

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

**Two tones**: key words in `ink`, connecting words in `ink-soft`, so the key words can be read alone. Mark key words with `.fact`, three at most. The one that opens a drawer is a button, the others are spans. The overlapping meeting also gets `.fact-clash`, the only coloured word. Events and emails get their icon in front, two at most.
