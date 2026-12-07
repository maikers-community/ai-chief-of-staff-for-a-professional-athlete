# Try the demo

The app with invented data only: no login, no keys, no Telegram. During the hackathon it was behind the QR code in the slides. That address was temporary, so run the demo on your own computer.

You need [Node](https://nodejs.org) 22.9 or later. Download this repository, open a terminal in its folder, and run:

```bash
cd app
npm install
npm run demo
```

Then open http://localhost:4300. It is made for a phone, so make the window narrow.

- **Today:** a meeting overlaps with training. Tap the drawing to compare the free times.
- **Calendar:** tap the Calendar tab again for Week, Month and Year.
- **All emails:** sorted by Claude beforehand. The demo itself calls no AI.
- **Learned:** what the app has noticed about her habits.

The demo always shows 7 December 2026, the day of the hackathon. To start over, stop it with Ctrl+C and run it again.

The code is in [`app/demo.mjs`](../app/demo.mjs), and the data in [`app/data/demo/`](../app/data/demo).
