import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { createAccounts } from './lib/accounts.mjs';
import { createAuth } from './lib/auth.mjs';
import { importPath } from './lib/mail.mjs';
import { refreshInvites, seedCalendar, syncInvites } from './lib/invites.mjs';
import { useTraining } from './lib/setup.mjs';
import { openStore } from './lib/store.mjs';
import { createBot } from './lib/telegram.mjs';
import { aiStatus, openAi } from './lib/ai.mjs';
import { wallParts } from './lib/calendar.mjs';
import { prefsOf } from './lib/prefs.mjs';
import { triageNew } from './lib/triage.mjs';
import { createWeb } from './lib/web.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const env = process.env;
const port = Number(env.PORT || 4200);
const publicUrl = (env.PUBLIC_URL || '').replace(/\/$/, '');
if (publicUrl && !publicUrl.startsWith('https://')) throw new Error('PUBLIC_URL must start with https://');

const store = openStore(env.STATE_FILE || here('./data/state.json'));
useTraining(store);
openAi(env.STATE_FILE ? `${env.STATE_FILE}.ai` : here('./data/ai.json'));
const bot = env.TELEGRAM_BOT_TOKEN ? createBot(store, { token: env.TELEGRAM_BOT_TOKEN, publicUrl }) : null;

const accounts = createAccounts(store, { file: env.STATE_FILE ? `${env.STATE_FILE}.tokens` : here('./data/tokens.json'), base: publicUrl || `http://localhost:${port}` });

let queue = Promise.resolve();
const tell = (notices) => bot?.sendNotices(notices).catch((e) => console.error(e.message)).then(() => bot.refreshCards()); // the website does not wait for Telegram
const readMails = async () => { await triageNew(store); return syncInvites(store); };
// One job at a time: imports, account reads and resets never overlap.
const run = (job) => { const p = queue.then(job); queue = p.catch((e) => console.error(e.message)); return p; };
const syncNow = () => run(async () => { tell(await accounts.sync(readMails)); });
const triage = async () => {
  await run(async () => { tell(await readMails()); });
  if (accounts.anyActive()) await syncNow(); // writes a delivered invitation into Google
};

const clear = () => Object.assign(store.data, { emails: {}, items: {}, actions: {}, log: [], editing: null, cal: null, views: [] });
async function load() {
  if (accounts.anyActive()) { store.data.cal ||= { events: {}, read: [] }; return syncNow(); }
  seedCalendar(store);
  if (!Object.keys(store.data.emails).length) for (const folder of ['inbox', 'inbox-more']) await importPath(store, here(`./data/${folder}`));
  return triage();
}
// For rehearsals. The Telegram pairing and connected accounts stay.
async function reset() {
  await run(async () => { clear(); accounts.forgetMail(); });
  await load();
}
async function startAccount(id) {
  const first = !accounts.anyActive();
  await run(async () => { if (accounts.activate(id) && first) { clear(); accounts.forgetMail(); } });
  await load();
}
async function addTraining() {
  await run(() => accounts.addSampleTraining(fs.readFileSync(here('./data/calendars/google.ics'), 'utf8')));
  await syncNow();
}

// Until Telegram is paired the code appears in this terminal, but only for local use.
const auth = createAuth({
  botToken: env.TELEGRAM_BOT_TOKEN,
  ownerId: () => store.data.ownerId,
  async deliver(code) {
    if (bot?.ready()) return bot.sendLoginCode(code);
    if (publicUrl) throw new Error('Pair Telegram first');
    console.log(`Login code (Telegram is not connected): ${code}`);
  },
});
const changed = (what) => { if (what === 'memory') { refreshInvites(store); store.save(); } return bot?.refreshCards(); }; // the website does not wait for Telegram
const loginHint = () => (bot?.ready() ? 'You get a 6-digit code in your Telegram chat.' : 'Telegram is not connected yet. The 6-digit code appears in the server terminal.');

await load().catch((e) => console.error(e.message));
createWeb(store, { auth, triage, accounts, syncNow, startAccount, addTraining, reset, changed, publicUrl, loginHint }).listen(port, '127.0.0.1', () => console.log(`Website: http://localhost:${port}`));
console.log(aiStatus().ready ? `Triage: ${aiStatus().name}${aiStatus().mode === 'own' ? ', her own account' : ''}` : 'Triage: keyword rules (no AI)');

if (bot) bot.start(); else console.log('Telegram: not connected. Add TELEGRAM_BOT_TOKEN to .env.');

setInterval(() => { if (accounts.anyActive()) syncNow().catch(() => {}); }, 60_000);

let preparing = false;
setInterval(() => {
  if (bot && !preparing) {
    preparing = true;
    bot.sendDueBriefs().catch((e) => console.error(e.message)).finally(() => { preparing = false; });
  }
  const d = new Date();
  const { day } = wallParts(d);
  if (!bot?.ready() || store.data.lastBrief === day || wallParts(d).time !== prefsOf(store).morning) return;
  store.data.lastBrief = day;
  store.save();
  bot.sendBrief().catch((e) => console.error(e.message));
}, 20_000);
