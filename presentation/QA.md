# Questions and answers

The thinking behind the [5-minute talk](index.html) and the prototype, as questions and answers. It includes the answers I prepared for the jury. Everything describes the state on 7 December 2026.

- [The idea](#the-idea)
- [Apps, bots and personal agents](#apps-bots-and-personal-agents)
- [Design](#design)
- [How it works](#how-it-works)
- [AI and test results](#ai-and-test-results)
- [Privacy](#privacy)
- [Why Telegram?](#why-telegram)
- [What is missing](#what-is-missing)
- [Sources](#sources)

## The idea

### What is it?

An AI chief of staff for a professional athlete. It lives in a chat, brings two calendars together, sorts her emails and prepares her for meetings. It prepares, and she decides.

### Which problems does it solve?

The challenge describes an athlete who runs a small business from her phone, between training sessions.

| Problem | Answer |
|---|---|
| Two calendars, copied by hand | One calendar that protects training |
| Too many emails | What needs her comes first |
| Little time to prepare | The brief comes to her |

Two more things matter: every point in a brief shows the email it comes from, and she can set everything up on her phone.

### Is it only for athletes?

The athlete is the first case. Musicians, founders and freelancers also work from their phones, with emails and meetings in several places. The rules would be different for each: for her, training and recovery are protected.

### Was it really built in one day?

The bot was. The research started a few days earlier.

## Apps, bots and personal agents

### What was your question?

I am making my own app, Wave. But now everyone can have a personal agent, such as dots, Claude Duet or Muse, and many new agent products are just a chat box. So I asked: **do we need more apps with a chat box?**

### What is your answer?

Not if the chat box just waits for a question. **The tool should adapt to you.**

- A personal agent can know you across all your apps.
- A bot can come to you, in a chat you already use.
- A local app can keep more data on your phone.

I am not saying that one of them wins. This is what I learned from building one of them.

### How is this different from a chat box?

It speaks first. An hour before a meeting, the brief arrives. When an invitation overlaps with training, she gets a message. She does not have to know what to ask.

### How do the three compare?

| | Phone app | This bot | Personal agent |
|---|---|---|---|
| To get started | Takes longer | Built in one day | Ready to use |
| Data is stored | On her phone | On our computer | In the vendor's cloud |
| AI company gets | Nothing, if fully local | Only what we send | All that she connects |
| Her rules | Built into the app | Fixed in code | Settings and requests |
| Best for | Private records | Rules that must hold | Everyday tasks |

The personal agent column is a summary. It relies partly on third-party articles, and the products differ.

### Why not just use dots?

For many people, dots may be enough. It can connect to email and calendars, write briefs and draft replies. This bot is for cases where the rules must hold every time: training is protected, and the bot cannot send emails at all. She also chooses which AI reads her emails.

### Will apps disappear?

I don't think so. But opening an app may no longer be the first step. Apps that only collect, look up or remind are the easiest to replace. An app still makes sense for sensors, offline use, private records, or when the screen itself is the experience.

### Why is Wave an app and not a bot?

Wave is a lifestyle app for active women to manage their energy. I am still building it. The two projects start from different data:

| | This bot | Wave |
|---|---|---|
| Where the data starts | Emails and calendars, already in the cloud | Her own records, on her phone |
| Typical action | Answer someone else's request | Record something with one tap |
| Good entry point | A chat | The phone itself |

Sending Wave's records through a chat would move personal data off the phone. Wave keeps them there and makes no network requests.

### Could a personal agent run only on the phone, without a server?

Partly. A phone can store the data, connect directly to Gmail, and schedule reminders for known meetings. Smaller models on the phone can handle short tasks. Three things are hard:

- **Watching for new email all the time.** iOS decides when an app may run in the background.
- **Long emails and difficult decisions.** I expect small models to be weaker here, but I have not tested one on this task.
- **Working while the phone is off.** That needs another computer.

One middle way interests me most: the phone does what it can, and only a short, visible part goes to a cloud AI when needed. This is an idea, not something I built.

## Design

### Why a mini app, if there is already a bot?

At first it was only a bot, and that was a lot of text. Comparing three days in a chat is hard work. Now the chat tells her, and the mini app shows her:

- **Chat:** a reminder, a short answer, one decision
- **Screen:** comparing times, seeing a week, checking a source

The mini app opens inside the chat, so there is nothing extra to install once she has Telegram.

### Why start with the data and not the screens?

Real accounts behave differently from sample data. The first real test invitation landed in spam, and sample data would never have shown that. The order was: test accounts, bot, phone pages, Home Screen.

### Is it an app if it is on the Home Screen?

It looks like one, but it is a bookmark that opens Telegram. It shows how thin the line between a bot and an app has become.

### Why is there so little colour?

She looks at it for less than a minute between sessions. The product is black, white and grey, and the accent colour marks only overlaps. One sentence comes first, and the details open when she wants them.

## How it works

### Who does what?

**AI reads. Rules run the calendar. She decides.**

- **AI** sorts and summarises the emails, and writes drafts and briefs.
- **Fixed rules** handle the calendar, because one mistake can mean a missed meeting.
- **She** sends every reply, from her own account.

### What happens when an invitation arrives?

1. The federation sends it to Outlook.
2. It appears in her Google Calendar once, marked as tentative.
3. If it overlaps with training, the bot tells her and looks for free times.
4. She picks a time. Her email app opens with the reply already written.
5. She sends it. When the program finds the reply in her account, the card in the chat changes.

### Can it send something by mistake?

It cannot send emails, because it has no permission to do so. It does add federation invitations to her Google Calendar without asking, as tentative, and nobody is notified.

### When does the brief arrive?

60 minutes before a meeting. If she is training then, it arrives 15 minutes before the training starts. She can change the time or switch it off.

### How do I know that a brief is not invented?

For every point, the AI must copy a passage from an email. The code checks that the passage is really there, and removes the point if it is not. She can tap a point to read the passage.

This proves that the source exists. It does not prove that the AI understood it correctly, so the original is always one tap away.

### How does her manager see the calendar?

Through Google Calendar. The federation meetings are already in it, so she shares one calendar and decides who sees what. Her manager does not need the bot. A view of the emails for her manager is not built yet.

### Does it learn?

It counts a few habits with fixed rules: whether she keeps hard training days free, how long she rests after training, and how she greets people. She can see each habit, switch it off or delete it.

## AI and test results

### How well does it sort emails?

The test had 45 invented email threads, 12 of them urgent.

| First run | Claude | Keyword rules, no AI |
|---|---|---|
| Urgent threads missed | 0 of 12 | 6 of 12 |
| Everything right | 40 of 45 | 5 of 45 |

"Everything right" means the priority, the owner, the deadline and whether it is suspicious. Another AI wrote the test emails and the answers, so this does not replace a test with a real inbox. Later runs and other models are in the [technical README](../g1/README.md#how-well-does-it-sort).

### Can she choose another AI?

Yes: Claude, OpenAI, Mistral or no AI. Claude is the default and the only one tested with real calls. OpenAI and Mistral were tested with simulated answers only.

If the chosen AI fails, keyword rules take over. The emails are never sent to another AI company instead.

### What if she chooses no AI?

The calendar still works, because it runs on fixed rules. Sorting gets much worse, as the table above shows, so she would have to read her inbox herself.

## Privacy

### Is it private?

Not enough for her real inbox yet. It gives her more control, but that is not the same as private.

| Who | What they get |
|---|---|
| The computer it runs on | Emails, calendar and account access. The access files are not encrypted yet |
| The AI she chose | The full emails for sorting. For a brief, related emails and the meeting's title, time, place and organiser |
| Telegram | The messages in the chat. Bot chats are not end-to-end encrypted |

The AI company does not get her logins or the whole stored history.

### Is your own bot more private than a personal agent?

Not automatically. This bot involves both Telegram and an AI company. A personal agent may involve only one company, but that company can hold much more. I would ask three questions: how many companies see the data, how much do they see, and can she delete it?

### What about health information?

Briefs leave it out. One of the sample emails asks about an injury, and the brief does not mention it. A word list removes such sentences before the emails go to the AI, and the result is checked again. A word list can miss unusual wording, and medical appointments are an exception.

Sorting still sends the full emails to the AI, including any health details in them.

### Is there real data in this repository?

No. The people, emails and calendars are invented.

## Why Telegram?

### Why Telegram and not WhatsApp or iMessage?

We don't know which phone she has, so the chat had to work on both.

| | Telegram | WhatsApp | Apple Messages for Business |
|---|---|---|---|
| Phones | iPhone and Android | iPhone and Android | Apple devices |
| Morning brief | After she taps Start | After 24 hours without a message from her, approved templates only | Only within Apple's rules |
| Compare times | Opens inside the chat | Opens in the browser | Lists and a time picker |

WhatsApp could come next, because the logic is mostly separate from the chat. Its rules for AI assistants were still changing in the EU when I checked.

### Could an iMessage extension do this?

No. An extension can send a message only after the user does something. It could not deliver a morning brief by itself.

### Isn't Telegram an extra app?

It may be, if she doesn't use it yet. That is why the chat is designed to be replaceable.

### What if she uses no chat app?

The challenge names WhatsApp and Telegram as examples, but does not say which one she uses. I would ask her first. Without any chat, a bot is not the right start.

## What is missing

### Has an athlete used it?

No. The setup was tested with simulated accounts only. The invitations and replies were tried with test accounts.

### What does it need before more athletes can use it?

- A server that keeps each athlete's data apart. Today it runs on one computer, for one athlete
- Encrypted account access
- Google's review, which is required before a public app can read Gmail

A cloud in the EU or her own server is planned, not built.

### Does it work with her federation account?

We don't know. The federation's IT team may have to approve it. Invitations that she forwards to Gmail also work.

### What would you test next?

1. One real athlete going through the setup, to see where she stops
2. Sorting a real inbox, with her permission, after the account access is encrypted
3. A model on the phone with the same 45 threads, to see how many urgent emails it misses

## Sources

Checked on 7 December 2026. Products and rules change quickly.

- dots: [introduction](https://openai.com/index/introducing-dots/) and [wider release](https://openai.com/index/bringing-dots-to-more-people-in-chatgpt/), OpenAI
- Personal agents: [comparison by Will Francis](https://willfrancis.com/personal-ai-agents-compared/) and [article about Claude Duet](https://hackernoon.com/what-is-claude-duet-inside-anthropics-always-on-ai-assistant). Both are third-party articles
- WhatsApp: [sending messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages.md) and [link buttons](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/interactive-cta-url-messages.md), Meta
- WhatsApp and AI assistants in the EU: [report from June 2026](https://www.eunews.it/en/2026/06/09/the-european-commission-orders-meta-to-restore-access-to-whatsapp-for-rival-ai-assistants/), Eunews
- Apple Messages for Business: [questions and answers](https://register.apple.com/resources/messages/messaging-documentation/faq), Apple
- iMessage extensions: [sending a message](https://developer.apple.com/documentation/messages/msconversation/send(_:completionhandler:)-9krz.md), Apple
- Background work on iOS: [choosing a strategy](https://developer.apple.com/documentation/backgroundtasks/choosing-background-strategies-for-your-app.md), Apple
