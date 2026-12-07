# AI chief of staff for a professional athlete

A hackathon prototype from 7 December 2026. A Telegram bot and a mobile web page that give an athlete time back between training sessions.

- **One calendar:** invitations from the federation's Outlook account appear in her Google Calendar, once, with conflicts marked.
- **A sorted inbox:** every email gets a short summary, a priority, and who should handle it.
- **A brief before each meeting:** every point links to the email it comes from.
- **She sends every reply:** the bot prepares a draft, she sends it from her own Gmail or Outlook.

AI reads the language. Fixed rules run the calendar. She decides.

**[Watch the demo video](demo/demo-video.mp4)** (73 seconds, with music): an invitation overlaps with training, and the reply goes out from Outlook. Filmed on an iPhone with test accounts.

## Folders

- [`app/`](app/README.md): the bot and the website, with setup, tests and limits
- [`demo/`](demo/README.md): try it on your computer with invented data, without any account
- `design/`: the design system
- [`presentation/`](presentation/index.html): the slides of the 5-minute talk, in one HTML file. Download it and open it in a browser; the arrow keys change the slide
- [`presentation/QA.md`](presentation/QA.md): the thinking behind it, as questions and answers

All people, emails and calendars in this repository are invented. The prototype is for test accounts only.

## Build the Telegram bot

You need Node 22.9 or later and a Telegram account. The bot starts with invented emails, so no email account is needed.

1. Download this repository and install it:

   ```bash
   cd app
   npm install
   cp .env.example .env
   ```

2. In Telegram, open **@BotFather**, send `/newbot`, and choose a name and a username. You get a token.
3. Paste the token in `.env`, after `TELEGRAM_BOT_TOKEN=`. Whoever has it controls the bot, so never share or commit it.
4. Start it:

   ```bash
   npm start
   ```

5. The terminal shows a link. Open it on your phone and press **Start**. The bot now belongs to you and ignores everyone else. Send `/brief`.

Optional: with an `ANTHROPIC_API_KEY` in `.env`, Claude sorts the emails. Without it, simple keyword rules do, and they make many more mistakes.

### How it works

- **No bot framework.** The program calls the [Telegram Bot API](https://core.telegram.org/bots/api) directly, with `fetch`.
- **It asks Telegram for new messages** (`getUpdates`), so the chat works from a laptop without a public address.
- **The pages inside Telegram are a Mini App.** They need an https address in `PUBLIC_URL`. Telegram signs who opened the page, and the server checks the signature, so the owner needs no password.
- **The bot sends no emails.** It prepares the reply, and she sends it from Gmail or Outlook.

| File | What it does |
|---|---|
| [`app/server.mjs`](app/server.mjs) | Starts everything |
| [`app/lib/telegram.mjs`](app/lib/telegram.mjs) | The chat: commands, cards, buttons, pairing |
| [`app/lib/auth.mjs`](app/lib/auth.mjs) | Login, and the check of Telegram's signature |
| [`app/lib/web.mjs`](app/lib/web.mjs) and [`screens.mjs`](app/lib/screens.mjs) | The Mini App pages |
| [`app/lib/home.mjs`](app/lib/home.mjs) | Decides what comes first, for the chat and the pages |

The Mini App, Google, Outlook and all commands are explained in [`app/README.md`](app/README.md).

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
