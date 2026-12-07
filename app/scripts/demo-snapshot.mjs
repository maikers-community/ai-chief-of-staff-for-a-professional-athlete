// Sorts the sample inbox once and prepares the briefs, so that the demo needs no AI. Run with: npm run demo:snapshot
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { prepareBrief, upcoming } from '../lib/brief.mjs';
import { addCountdown } from '../lib/countdown.mjs';
import { importPath } from '../lib/mail.mjs';
import { seedCalendar, syncInvites } from '../lib/invites.mjs';
import { openStore } from '../lib/store.mjs';
import { aiAvailable, triageNew } from '../lib/triage.mjs';

const path = (p) => fileURLToPath(new URL(`../data/${p}`, import.meta.url));
const store = openStore(null);
seedCalendar(store);
await importPath(store, path('inbox'));
await importPath(store, path('inbox-more'));
const [invitation] = await importPath(store, path('demo/1-invitation.eml'));
// The first email about this meeting and its invitation are one matter, so they take one place on Today.
store.data.emails[invitation].threadId = Object.values(store.data.emails).find((m) => m.subject === 'Kadergespräch: Termin bestätigen').threadId;
await triageNew(store);
syncInvites(store);
for (const e of upcoming(store)) await prepareBrief(store, e);
const race = Object.values(store.data.cal.events).find((e) => e.title === 'Indoor race');
addCountdown(store, { eventId: race.id, large: true });
const { emails, items, actions, cal, log, countdowns } = store.data;
fs.writeFileSync(path('demo/snapshot.json'), JSON.stringify({ emails, items, actions, cal, log, countdowns }, null, 1));
console.log(`Saved ${Object.keys(emails).length} emails, sorted by ${aiAvailable() ? 'Claude' : 'keyword rules'}.`);
