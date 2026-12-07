# AI chief of staff, Telegram and website

A first prototype. It brings federation invitations into one calendar, flags conflicts, prepares her for meetings, sorts emails, shows what the athlete has to decide, and drafts replies. She sees all this in Telegram or on a website with login, copies a reply and sends it herself in Gmail or Outlook. The app never sends emails or answers invitations; it shows whether she has answered.

## Run

Needs Node 22.9 or later.

```bash
npm install
```

```bash
npm start
```

The website is at http://localhost:4200. Until Telegram is connected, the login code appears in the server terminal.

## Connect Telegram

1. In Telegram, open **@BotFather**, send `/newbot` and choose a name.
2. Copy `.env.example` to `.env` and paste the token after `TELEGRAM_BOT_TOKEN=`. The token controls the bot, so keep it out of chats and Git.
3. Restart. Open the pairing link from the terminal on your phone and press Start.

The first person with the pairing link becomes the owner. The bot ignores everyone else. From then on, login codes go to this chat.

| In Telegram | What happens |
|---|---|
| `/brief` | One message: what needs her most in one sentence, up to three open matters, and today's calendar. The sentence is a fixed template filled with data (`lib/home.mjs`). A new brief replaces the old one. |
| Open 1, 2, 3 / Back | Shows the draft or invitation in the same message, and returns to the list |
| **Today** beside the text field | Opens the Today page directly. Needs `PUBLIC_URL`. |
| `/today` | Today in one message, with a button to the Today page |
| `/week` | Her next 7 days |
| `/prep` | Pick a meeting and get its brief |
| `/all` | The most important emails, with a button to the full list. All of them without `PUBLIC_URL`. |
| Compare times | For a conflict: opens the website inside Telegram, already logged in. Needs `PUBLIC_URL`, see below. |
| Copy reply | Copies the draft. Drafts over 256 characters come as their own message, because Telegram's copy button takes no more. |
| Answer in Gmail / Outlook | Opens the draft in the website, and from there the app with the reply filled in. Needs `PUBLIC_URL`. |
| Accept or decline in Outlook / Gmail | Opens the invitation there. With `PUBLIC_URL`, the website opens that day in the Outlook app, where she taps the meeting. Microsoft does not document that link, so Outlook on the web is offered too. Also in the meeting brief, until she has answered. |
| Gmail / Outlook on the web | Opens the original email |
| Change / Dismiss | Changes the draft, or closes it without an answer |
| Original email | Shows the source |

Calendar changes found in one sync come as one message. When an invitation is shown again, its older card is deleted, so each matter has one card. Telegram allows this for 48 hours; older cards stay and are kept up to date.

## Open the website inside Telegram

For a conflict, the bot sends a short message with **Compare times**. It opens the website as a Telegram Mini App: the asked time and the free times side by side, with training and recovery. She opens a day, reads the reply for it and taps **Open in Outlook** or **Open in Gmail**: the app opens with the recipient, subject and reply filled in, and she sends it. The card in the chat follows.

Telegram cannot open other apps, so the phone's browser opens a small page (`/go`) that does. The reply is in the part of the address after the `#`, which is not sent to the server. Writing a reply was tried on an iPhone, not on Android.

An email that needs no reply has **Open Outlook** or **Open Gmail**. The apps have no known link to one given email, so the app opens and the small page names the email to look for. The email itself opens on the web. Suspicious emails have only the web link.

Telegram opens only https addresses. For a demo, a temporary tunnel is enough:

1. Disconnect real accounts first and use sample data. The tunnel puts the login page on the internet.
2. Install `cloudflared` and run `cloudflared tunnel --url http://localhost:4200`.
3. Put the https address it prints after `PUBLIC_URL=` in `.env` and restart the app. The address changes each time the tunnel starts. After the restart, the bot updates the buttons of recent draft and invitation cards; other old buttons stop working.

Without `PUBLIC_URL` the bot shows the times and replies in the chat instead.

- **Login:** Telegram signs who opened the page. The server checks the signature with the bot token, accepts it for 5 minutes, and lets in only the paired person. Others, and normal browsers, still need the code.
- It is made for the Telegram apps. Telegram in a browser (web.telegram.org) is blocked, because the site cannot be shown inside another page.

## The screens

| Screen | What it shows |
|---|---|
| Today | One sentence, the overlap, two more open matters, her day, and her countdowns. Details open in a drawer. |
| Calendar | Week (Monday to Sunday), Month and Year. On this page, the **Calendar** tab opens the menu to change between them. Each has its own address: `/calendar?view=month&at=2027-01`. Days that were not read are never shown as free. |
| All emails | Everything, also for the manager. Import is at the bottom. |
| Accounts | Connections and log out |

`lib/home.mjs` and `lib/countdown.mjs` decide what is shown, for the bot and the website. `lib/screens.mjs` and `lib/ui.mjs` turn it into pages. The look comes from `../design`: after a change there, run `npm run design` and restart.

To move or delete her own training, she taps it and then **Change in Google Calendar**. The app itself never moves her events. The change arrives with the next sync, about a minute later, and an overlap that is gone disappears. Sample events have no such link.

## Connect accounts

Optional. Use **test accounts only**. Without them, the app runs on sample data.

**Outlook** (personal or work)

1. Go to https://entra.microsoft.com, then **Entra ID > App registrations > New registration**. Microsoft asks for an Azure account with an active subscription.
2. Supported account types: **Any Entra ID Tenant + Personal Microsoft accounts**.
3. Redirect URI: platform **Web**, `http://localhost:4200/connect/microsoft/callback`.
4. Copy the **Application (client) ID** to `MICROSOFT_CLIENT_ID` in `.env`.
5. Under **Certificates & secrets**, create a client secret. Copy its **Value**, not its ID, to `MICROSOFT_CLIENT_SECRET`.

**Outlook without Azure: calendar link**

1. In Outlook on the web, open **Settings > Calendar > Shared calendars > Publish a calendar**.
2. Choose the calendar and **Can view all details**, then **Publish**.
3. Copy the **ICS** link to `OUTLOOK_ICS_URL` in `.env`, and the account's address to `OUTLOOK_ADDRESS`.

This brings in the calendar, not the emails. Forward those to Gmail if they are needed. Google must be connected. Anyone with the link can see the calendar, so treat it like a password; unpublish it to end access. Outlook may update the link with a delay.

**Google**

1. Go to https://console.cloud.google.com and create a project. Enable the **Gmail API** and the **Google Calendar API**.
2. Under **Google Auth platform**, fill in Branding, choose **External**, and add the test Gmail address under **Audience > Test users**.
3. Under **Clients**, create a **Web application** with the redirect URI `http://localhost:4200/connect/google/callback`.
4. Copy the client ID and secret to `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

Restart, log in to the website and open **Accounts**. After you connect, the page shows which account it is. Nothing is read until you press **Start**.

- Access: read mail in both, read the Outlook calendar, read and write the Google calendar. The app has no permission to send email.
- It reads the inbox and sent mail of the last 14 days (up to 50 emails per folder or account at a time) and the calendar for twelve months from the start of this month, then checks every minute. Federation events are copied into Google for the next 60 days.
- An email of the last 13 days that she deletes in Gmail or Outlook disappears here with the next sync, with its draft. Archived emails stay, and so do invitations, because Outlook deletes their email itself when she answers.
- Federation events are copied into Google under a fixed ID, so there is never a second copy. No invitations go out.
- A test calendar has no training in it. "Add sample training to Google" adds some, so that conflicts appear.
- In Google's testing mode, access ends after 7 days. Connect again then.

## Choose the AI

In setup, before any account is connected, and later under **Accounts > Change AI** (`lib/ai.mjs`):

| Choice | Who gets the emails |
|---|---|
| Included: Claude | Anthropic, with the `ANTHROPIC_API_KEY` in `.env`. Opus 5.5 sorts and writes briefs. If the model declines a request, the API may answer with a fallback model. |
| Her own account: Anthropic, OpenAI or Mistral | Only that company, with the model she picks |
| No AI | No AI company. Keyword rules sort, and briefs show original sentences. The rules are not good enough for the jury's inbox. |

- If the chosen AI fails, the keyword rules take over. Emails never go to another company instead.
- Her key is checked by listing the models, then one short invented message tests the model. It is kept in `data/ai.json`, readable only by this computer's user but not encrypted, never shown again, and deleted when she changes to another choice.
- Her own account was tested with simulated answers only, not with a real OpenAI or Mistral key. The test results below are for Claude; other models may sort worse.

Setup also asks where the data should live. Only "This computer" can be chosen. A cloud in the EU and her own server are shown as planned.

## Calendar

- Events are matched by their iCalendar UID, so an invitation that arrives twice is added once. A meeting she copied by hand is recognised by the same start and a shared word in the title.
- New invitations go into the calendar as **tentative** without asking. She accepts, declines or asks for another time herself, in Outlook or Gmail.
- Updates and cancellations follow if they come from the same organiser. Cancelled events stay in the calendar, marked. Nothing is deleted.
- For a conflict, the bot offers two free times on working days, 30 minutes away from everything else. The reply does not say why she cannot come.
- If an event changes place, she is reminded to check her whereabouts filing. The app does not file anything.
- Change the time zone, meeting hours, protected words, her own addresses and the brief time in `data/settings.json`.

These steps use fixed rules, not AI.

### Show it

On the website, open **Calendar**, then **Demo** at the bottom. With a connected account, first press "Load sample inbox" to add the 24 sample emails. The other buttons deliver five sample emails in order: an invitation that clashes with training, the same one forwarded, a move, a camp in a new city, and a cancellation. "Start over" deletes all emails and drafts and reloads the samples; the Telegram pairing stays.

## Countdowns

She can count the days to an event in her calendar or to a day of her own (`lib/countdown.mjs`). One from the calendar follows the event's date and goes away when it is cancelled. They are kept in `data/state.json`, are never written into a calendar, and stay after "Start over".

## A new athlete

1. Stop the server and run `npm run new-athlete`. It moves the current pairing, emails and account access to `data/archive/`. Nothing is deleted.
2. Start the server and send her the pairing link from the terminal. In Google's testing mode, add her Gmail address to the test users first.
3. She presses Start in Telegram, then **Set up**: what the app reads, where the data lives, which AI, Google, Outlook or forwarding instead, what to protect, and how to share the calendar with her manager.

Google does not allow signing in inside Telegram, so that step opens in the phone's browser with a link that works once, for two minutes, and can only connect an account. It needs `PUBLIC_URL`, and `PUBLIC_URL/connect/google/callback` and `PUBLIC_URL/connect/microsoft/callback` must be registered as redirect addresses. Tested with simulated accounts only.

## What it learns

`/memory`, also under Accounts, shows her habits (`lib/memory.mjs`). They are counted by fixed rules from her latest 12 choices: whether she keeps hard training days free, how long she rests after training, and how she greets a person. A habit needs at least five meetings, or three emails to one person, and 80 percent. New times and drafts then follow it. She can switch off or forget each one.

It keeps meeting titles, times and greetings, no health data and no email text. "After 12 weeks" on that page is a simulation with invented data and changes nothing.

## Demo for visitors

```bash
npm run demo
```

Opens http://localhost:4300 with invented data only. It runs apart from the bot, refuses to start if keys are set, and gives every visitor their own copy for three hours. Nothing can be uploaded, connected or sent to an AI. It always shows 7 December 2026. `npm run demo:snapshot` sorts the sample emails again (this uses the API).

## Status

Each draft and invitation shows "Not answered yet" until the app finds her answer in a connected account: a sent email in the same conversation, or her answer in the calendar. It checks every minute. Then it shows, for example, "Accepted in Outlook, Mon 7 Dec 11:52", and the card in Telegram changes too.

- A reply written in the app is a new email, outside the conversation. It is recognised by the recipient and the subject, so she should not change the subject. It must be sent from the connected account: if the app has several, it may start with another one, and the page reminds her to check.
- Copying, opening or picking a time does not count as an answer. A picked time is only kept free, so that it is not offered to somebody else.
- If a meeting moves after her answer, she is asked again.
- Sample and imported emails have no link and their status cannot change, because they are in no account.

## Meeting brief

Who is it, what was said last time, what is open, and what could she get out of it. It arrives in Telegram 60 minutes before a meeting; she can change this, and the time of the morning summary, under **Accounts > Notifications**. If that falls into training, it arrives 15 minutes before the training starts. `/prep` and the calendar page show it at any time.

- Emails are chosen by the people's addresses, their organisation, and the name in the meeting title. Suspicious emails are left out.
- **Every point has a source.** Claude must copy a supporting passage from the email. The code checks that the passage is really there and removes the point if not. This proves the source exists, not that the summary reads it correctly, so the website shows the passage under each point.
- **Health stays out.** Sentences that mention health are removed by a word list before the emails go to Claude, and points that mention it are removed after. A word list can miss unusual wording. Medical appointments are the exception. Inbox sorting still sends the full emails to Claude.
- She can set her own goal for a meeting. Goals under "Possible goals" are suggestions.
- Without an API key, the brief shows original sentences instead of a summary.

To show it, open the "Nordlauf call" on 9 December. One of its emails asks about an injury, and the brief does not mention it.

## Data

- `data/inbox/` has 14 invented emails, which the tests also use. `data/inbox-more/` has ten more for the demo. All names and addresses are made up.
- Import `.eml` or `.mbox` on the website under "Import emails".
- `data/state.json` holds emails, drafts and the log. Stop the server and delete it to start again.

## Limits

- It does not send. She sends the prepared reply herself.
- An answer given by phone, in a chat or from another account is not noticed. Use Dismiss for those.
- Account access is stored in `data/tokens.json`, readable only by this computer's user but not encrypted. Encrypt it before using real accounts.
- The Google connection asks for Gmail access, which Google must review before an app like this goes public.
- The brief knows only emails, not phone calls or chats.
- Repeating events are written out about six months ahead. All-day events do not count as conflicts, but no new times are offered on those days.
- The sample dates are in December 2026 and January 2027.
- The website runs on this computer only, unless a tunnel makes it reachable (`PUBLIC_URL`).
- One user. Restarting the server logs her out of the website.
- Telegram bot chats are not end-to-end encrypted. Use sample data only.

## How well does it sort?

Another AI agent wrote two test inboxes with answers, without seeing our prompt: German and English, with hidden deadlines, loud spam and quiet emergencies.

| | Set A, 30 threads | Set B, 15 threads |
|---|---|---|
| First run, everything right | 29 | 11 |
| After fixes, everything right | 29 | 15 |
| Urgent threads missed, all runs | 0 of 8 | 0 of 4 |

"Everything right" means priority, owner, deadline and suspicious. The first run of set B showed that "tomorrow" was counted from today instead of from the day the email was sent; that is fixed, along with notices about her own account that ranked too high. Set B was used to find these errors, so its 15 of 15 is not an independent result. The emails and answers come from an AI model too, so this does not replace a real inbox. The one open case is a stranger asking for her hotel: it is flagged as suspicious, but its priority changes between runs.

The numbers above are from Claude Opus 5.5. Later the same 45 threads were used to compare models, with the same prompt and settings:

| | Everything right, of 45 | Urgent missed | Both sets | Cost |
|---|---|---|---|---|
| Opus 5.5, two runs | 43, 43 | 0 of 12 | about 50 s | $0.44 |
| Sonnet 5.5, two runs | 42, 44 | 0 of 12 | about 21 s | $0.15 |
| Haiku 5.5, one run | 37 | 0 of 12 | about 58 s | $0.02 |

Opus 5.5 still sorts the inbox. Sonnet 5.5 did as well here, but then marked a real Teams invitation with no text of its own as suspicious, three times out of three; Opus did not, three out of three. The test sets have no invitation like that. Haiku marked a real speaker enquiry as suspicious. The prompt had been improved with these threads, so this compares models and is not a new accuracy result. No other model was tried for the meeting brief.

30 threads take about 25 seconds. Run it again (this uses the API):

```bash
npm run eval -- eval/set-a.json
```

## Test

```bash
npm test
```

The visual check opens every screen in Chrome (light, dark, and 320px wide), measures it, and walks through the app in a simulated Telegram:

```bash
npm run visual
```

Run it in this folder. From the folder above, use `npm --prefix app run visual`.

It reports anything outside the screen, cut-off text, small tap targets, weak contrast, the accent colour without an overlap, events drawn at the wrong time, script errors, differences from the design, and changed pictures. The result is in `visual/out/report.html`.

- After a change you want: look at the report, then `npm run visual -- --update` saves the new pictures.
- `npm run visual -- --live` checks the real data in `data/state.json` without changing it. Its pictures contain real emails and stay out of Git.
