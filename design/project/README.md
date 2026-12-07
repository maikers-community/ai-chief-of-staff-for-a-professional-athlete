An AI chief of staff on the phone, for one professional athlete, used in Telegram and on the web. She often looks for less than a minute before or after training, so every screen gives the conclusion first and then one action.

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
