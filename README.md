# AI chief of staff for a professional athlete

A hackathon prototype from 7 December 2026. A Telegram bot and a mobile web page that give an athlete time back between training sessions.

- **One calendar:** invitations from the federation's Outlook account appear in her Google Calendar, once, with conflicts marked.
- **A sorted inbox:** every email gets a short summary, a priority, and who should handle it.
- **A brief before each meeting:** every point links to the email it comes from.
- **She sends every reply:** the bot prepares a draft, she sends it from her own Gmail or Outlook.

AI reads the language. Fixed rules run the calendar. She decides.

## Folders

- [`g1/`](g1/README.md): the bot and the website, with setup, tests and limits
- `design/`: the design system
- [`presentation/`](presentation/index.html): the slides of the 5-minute talk, in one HTML file. Download it and open it in a browser; the arrow keys change the slide

All people, emails and calendars in this repository are invented. The prototype is for test accounts only.

## How it was built

Everything below happened on 7 December 2026, with several Claude Code sessions side by side: one for the design, one for the bot and the data, one for the web pages and their tests.

| Step | What changed | Why |
|---|---|---|
| 1. Bot and data | Two accounts, one calendar, sorted emails, meeting briefs | The brief of the challenge |
| 2. Design | One sentence first, details in a drawer, colour only for overlaps | She looks for less than a minute between sessions |
| 3. Mini App | The design filled with the data of the connected test accounts. The bot and the pages use the same sentence | One source, so they never disagree |
| 4. Visual check | Opens every screen in Chrome, measures it and taps through it in a simulated Telegram | It found long German titles that broke the page; each new problem became a new check |
| 5. On a real iPhone | The icons looked uneven: solid shapes larger than the thin figures | Their sizes are now balanced against each other |
| 6. Calendar and countdown | Week, Month and Year instead of five days, and the days left until a race or a camp | She plans a season, not a week |

The calendar, the countdown and the balanced icons were also tried on an iPhone, inside Telegram. Android is not tested.

## Third-party icons

Most icons are based on [Tabler Icons](https://tabler.io/icons) (MIT, see `design/icons/LICENSE`). The Training, Strength and Recovery icons are Apple SF Symbols and stay under Apple's licence.
