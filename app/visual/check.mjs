// Opens every screen of the Mini App in Chrome, measures it, and compares it with the saved pictures.
//   npm run visual              sample data at a fixed time, compared with visual/baseline
//   npm run visual -- --update  accept the pictures as the new baseline
//   npm run visual -- --live    the real data in data/state.json, read only: measured, not compared
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { mock } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { pick } from '../lib/actions.mjs';
import { createAuth } from '../lib/auth.mjs';
import { addCountdown, countdownSuggestions } from '../lib/countdown.mjs';
import { prepareBrief } from '../lib/brief.mjs';
import { applyIcs } from '../lib/calendar.mjs';
import { briefStatus, decisions, summaryOf, weekOf } from '../lib/home.mjs';
import { esc } from '../lib/html.mjs';
import { calendarChanges, seedCalendar, syncInvites } from '../lib/invites.mjs';
import { importPath } from '../lib/mail.mjs';
import { openStore } from '../lib/store.mjs';
import { triageNew } from '../lib/triage.mjs';
import { createWeb } from '../lib/web.mjs';
import { LOGO, fromDesign, logoFile } from '../scripts/sync-design.mjs';
import { measure, styles } from './measure.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const LIVE = process.argv.includes('--live'), UPDATE = process.argv.includes('--update');
const OUT = here(LIVE ? './out-live' : './out'), BASE = here('./baseline');
const NOW = new Date('2026-12-07T11:10:00Z'); // 12:10 in Berlin, the time in the design
const MEANT = { '.section marginTop': '56px' }; // where the app differs from the design on purpose
const CHANGED = 0.001; // share of pixels that may differ
if (!LIVE) mock.timers.enable({ apis: ['Date'], now: NOW });
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(BASE, { recursive: true });

// ---- Data ----
async function sample(...files) {
  const store = openStore(null);
  seedCalendar(store);
  for (const f of files) await importPath(store, here(`../data/${f}`));
  await triageNew(store, { useAi: false });
  syncInvites(store);
  return store;
}
const invitation = (store) => Object.values(store.data.actions).find((a) => a.kind === 'invite' && a.status === 'pending' && decisions(store).find((d) => d.actionId === a.id)?.overlap);
const event = (store, title) => Object.values(store.data.cal.events).find((e) => e.title === title);

async function scenarios() {
  if (LIVE) {
    const store = openStore(here('../data/state.json'));
    store.save = () => {}; // the running app owns this file
    return { live: store };
  }
  const overlap = await sample('inbox', 'demo/1-invitation.eml');
  await prepareBrief(overlap, event(overlap, 'Nordlauf call'), { useAi: false });
  const google = { app: 'Gmail', url: 'https://mail.google.com/mail/?authuser=x#all/1' };
  for (const m of Object.values(overlap.data.emails)) m.open = google;
  for (const e of Object.values(overlap.data.cal.events)) if (e.origin === 'google' && !e.typedByHand) Object.assign(e, { edit: { app: 'Google Calendar', url: 'https://www.google.com/calendar/event?eid=x&authuser=x' }, ...(/training/i.test(e.title) && { series: 's' }) });
  const picked = await sample('inbox', 'demo/1-invitation.eml');
  const a = invitation(picked);
  pick(picked, a.id, a.version, 'o0');
  const quiet = await sample();
  // Half hours, a very long German title, an early and a late event.
  const hard = await sample('inbox');
  const ics = (uid, from, to, title) => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTAMP:20261207T080000Z\r\nDTSTART;TZID=Europe/Berlin:${from}\r\nDTEND;TZID=Europe/Berlin:${to}\r\nSUMMARY:${title}\r\nORGANIZER;CN=Dr. Maximiliane Schulze-Wohlgemuth:mailto:m@verband.test\r\nEND:VEVENT\r\n`;
  const file = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nMETHOD:REQUEST\r\n${ics('h1', '20261210T153000', '20261210T171500', 'Leistungsdiagnostikvorbesprechung mit dem Bundesstützpunkt')}${ics('h2', '20261208T053000', '20261208T061500', 'Frühflug')}${ics('h3', '20261209T213000', '20261209T224500', 'Abendessen mit dem Team')}END:VCALENDAR\r\n`;
  calendarChanges(hard, applyIcs(hard.data.cal, file, { origin: 'microsoft' }));
  // Two overlaps in one week, and something that lasts all day.
  const full = await sample('inbox', 'demo/1-invitation.eml');
  const allDay = 'BEGIN:VEVENT\r\nUID:f2\r\nDTSTAMP:20261207T080000Z\r\nDTSTART;VALUE=DATE:20261207\r\nDTEND;VALUE=DATE:20261209\r\nSUMMARY:Medientage\r\nLOCATION:Musterstadt\r\nEND:VEVENT\r\n';
  const two = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nMETHOD:REQUEST\r\n${ics('f1', '20261208T143000', '20261208T170000', 'Sponsorentermin')}${allDay}END:VCALENDAR\r\n`;
  calendarChanges(full, applyIcs(full.data.cal, two, { origin: 'microsoft' }));
  // Seen on a phone: an accepted meeting on top of training, from an invitation without a message.
  const blank = await sample();
  const only = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nMETHOD:REQUEST\r\n${ics('n1', '20261208T143000', '20261208T170000', 'Meeting')}END:VCALENDAR\r\n`;
  applyIcs(blank.data.cal, only, { origin: 'microsoft', source: 'n1' });
  const outlook = { app: 'Outlook', url: 'https://outlook.live.com/owa/?ItemID=x' };
  blank.data.emails.n1 = { id: 'n1', threadId: 'n1', from: 'Max Muster <m@verband.test>', to: 'mara@maratestfeld.test', replyTo: 'm@verband.test', subject: 'Meeting', date: '2026-12-07T08:00:00.000Z', text: '', ics: only, open: outlook };
  Object.assign(event(blank, 'Meeting'), { status: 'confirmed', open: outlook });
  for (const e of Object.values(blank.data.cal.events)) if (e.origin === 'google') e.edit = { app: 'Google Calendar', url: 'https://www.google.com/calendar/event?eid=x&authuser=x' };
  // Countdowns: from the calendar, her own, today and tomorrow, more than four.
  for (const s of countdownSuggestions(overlap).slice(0, 2)) addCountdown(overlap, { eventId: s.eventId });
  addCountdown(overlap, { title: 'Trip home', date: '2026-12-20' });
  for (const [title, date] of [['Anreise', '2026-12-07'], ['Qualifikationsnormfristverlängerungsantrag', '2026-12-08'], ['Pass', '2027-02-01'], ['Visum', '2027-03-01'], ['Ferien', '2027-07-01']]) addCountdown(full, { title, date, large: date === '2026-12-07' });
  addCountdown(hard, { title: 'Qualifikationsnormfristverlängerungsantrag', date: '2026-12-08' });
  // One calendar was not read to the end.
  hard.data.cal.range = { google: { from: '2026-11-30T23:00:00.000Z', to: '2027-02-14T23:00:00.000Z' } };
  return { overlap, picked, quiet, hard, full, blank };
}

// ---- Screens ----
const opener = (id) => async (page) => { await page.locator(`[popovertarget="${id}"]:not(.drawer-close):visible`).first().click(); await page.locator(`#${id}`).waitFor({ state: 'visible' }); };
function screensOf(name, store) {
  const list = [['today', '/'], ['calendar', '/calendar'], ['inbox', '/inbox']];
  const at = (view, day, open) => `/calendar?view=${view}&at=${day}${open ? '&open=1' : ''}`;
  const now = new Date().toISOString().slice(0, 10);
  list.push(['calendar-month', at('month', now.slice(0, 7))], ['calendar-year', '/calendar?view=year']);
  if (name === 'overlap') list.push(['calendar-camp', at('week', '2027-01-11')], ['calendar-two-months', at('week', '2026-12-28')], ['calendar-sunday-start', at('month', '2027-08')], ['calendar-last-month', at('month', '2027-11')], ['calendar-january', at('month', '2027-01')]);
  if (name === 'hard') list.push(['calendar-not-read', at('week', '2027-02-15')], ['calendar-half-read', at('month', '2027-02')]);
  const all = decisions(store);
  const drawers = all.slice(0, 3).map((d, i) => [`today-drawer-${i + 1}`, '/', opener(`m-${d.key}`)]);
  const settled = Object.values(store.data.cal.events).filter((e) => e.sources.length && e.end > new Date().toISOString() && e.status !== 'cancelled' && !Object.values(store.data.actions).some((a) => a.eventId === e.id && a.status === 'pending') && weekOf(store).days.some((d) => d.day === weekOf(store).open && d.events.some((x) => x.id === e.id)));
  for (const e of settled.slice(0, 1)) drawers.push(['calendar-settled-meeting', '/calendar', async (page) => { await page.locator('.day-list:visible button.row', { hasText: e.title }).last().click(); await page.locator('.drawer:popover-open').waitFor(); }]);
  if (['overlap', 'hard'].includes(name)) list.push(['calendar-views', '/calendar', async (page) => { await page.locator('[popovertarget=views]').click(); await page.locator('.views').waitFor(); }]);
  if (name === 'blank') list.push(['mail-without-text', '/mail/n1']);
  const own = weekOf(store).days.find((d) => d.day === weekOf(store).open).events.map((x) => store.data.cal.events[x.id]).find((e) => e.edit && e.end > new Date().toISOString() && briefStatus(store, e) === null);
  if (own) drawers.push(['calendar-change-training', '/calendar', opener(`event-${own.id}`)]);
  if (['overlap', 'quiet'].includes(name) || LIVE) drawers.push(['countdown-add', '/', opener('c-add')]);
  for (const [i, c] of (store.data.countdowns || []).slice(0, name === 'overlap' ? 3 : 0).entries()) drawers.push([`countdown-change-${i + 1}`, '/', opener(`c-${c.id}`)]);
  const a = invitation(store);
  if (a) list.push(['invite', `/invite/${a.id}`]);
  if (a && store.data.actions[a.id].options.length > 1) drawers.push(['today-other-time', '/', async (page) => { await opener(`m-${a.id}`)(page); await page.locator(`#m-${a.id} .day:not(.day-clash) > label`).first().click(); }]);
  const brief = Object.values(store.data.cal.events).find((e) => e.brief && e.end > new Date().toISOString());
  if (brief) list.push(['brief', `/brief/${brief.id}`]);
  const empty = Object.values(store.data.cal.events).find((e) => e.end > new Date().toISOString() && briefStatus(store, e) === 'empty');
  if (empty) list.push(['brief-empty', `/brief/${empty.id}`]);
  const mail = Object.values(store.data.items).find((i) => i.suspicious) || Object.values(store.data.items)[0];
  if (mail) list.push(['mail', `/mail/${mail.sources[0]}`]);
  if (['overlap', 'full'].includes(name) || LIVE) list.push(['accounts', '/accounts']);
  return [...list, ...drawers];
}
const VIEWS = [['light', 390, 'light'], ['dark', 390, 'dark'], ['narrow', 320, 'light']];

const problems = [], shots = [];
const fail = (shot, what) => problems.push({ shot, what });

function compare(name, png) {
  const base = path.join(BASE, `${name}.png`);
  if (LIVE) return '';
  if (UPDATE) { fs.writeFileSync(base, png); return 'saved'; }
  if (!fs.existsSync(base)) { fail(name, 'No baseline picture. Look at it, then run with --update.'); return 'new'; }
  const a = PNG.sync.read(fs.readFileSync(base)), b = PNG.sync.read(png);
  if (a.width !== b.width || a.height !== b.height) { fail(name, `Size changed from ${a.width}×${a.height} to ${b.width}×${b.height}`); return 'changed'; }
  const diff = new PNG({ width: a.width, height: a.height });
  const share = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0.15 }) / (a.width * a.height);
  if (share <= CHANGED) return 'same';
  fs.writeFileSync(path.join(OUT, `${name}.diff.png`), PNG.sync.write(diff));
  fail(name, `${(share * 100).toFixed(2)}% of the picture changed`);
  return 'changed';
}

// Chrome can be caught in the middle of drawing: wait until two pictures in a row are the same.
async function still(page) {
  let last = await page.screenshot();
  for (let i = 0; i < 20; i++) {
    await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 60))); }));
    const next = await page.screenshot();
    if (next.equals(last)) return next;
    last = next;
  }
  throw new Error('The picture never stands still');
}

// A drawer must also close: with its button, and with Esc.
async function closes(page, name) {
  const menu = page.locator('.views:popover-open');
  if (await menu.count()) { // tapping the tab again, and tapping beside it
    await page.locator('[popovertarget=views]').click();
    if (await menu.count()) fail(name, 'The tab does not close its menu');
    await page.locator('[popovertarget=views]').click();
    await page.mouse.click(8, 8);
    if (await menu.count()) fail(name, 'Tapping beside the menu does not close it');
    return;
  }
  const open = page.locator('.drawer:popover-open');
  const id = await open.getAttribute('id');
  await open.locator('.drawer-close').click();
  if (await page.locator('.drawer:popover-open').count()) fail(name, 'The close button does not close the drawer');
  await opener(id)(page);
  await page.keyboard.press('Escape');
  if (await page.locator('.drawer:popover-open').count()) fail(name, 'Esc does not close the drawer');
}

// Her way through the app inside Telegram: log in, compare, open the reply, dismiss. Telegram itself is simulated.
async function walk() {
  const store = await sample('inbox', 'demo/1-invitation.eml');
  store.data.ownerId = 7;
  const a = invitation(store), botToken = '1:test';
  for (const m of Object.values(store.data.emails)) m.open = { app: 'Gmail', url: 'https://mail.google.com/mail/?authuser=x#all/1' };
  const web = createWeb(store, { auth: createAuth({ botToken, ownerId: () => 7 }), triage: async () => {}, loginHint: () => '' }).listen(0, '127.0.0.1');
  await once(web, 'listening');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const step = async (what, ok) => { try { if (await ok() === false) fail('walk', what); } catch (err) { fail('walk', `${what}: ${err.message.split('\n')[0]}`); } };
  try {
    const events = [];
    let mailPage = '';
    await context.exposeFunction('sent', (type, data) => { events.push([type, JSON.parse(data)]); });
    await context.addInitScript(() => { window.TelegramWebviewProxy = { postEvent: (type, data) => window.sent(type, data) }; });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.on('pageerror', (e) => fail('walk', `Script error: ${e.message}`));
    const fields = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 7 }) };
    const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest();
    const hash = hmac(hmac('WebAppData', botToken), Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n')).toString('hex');
    const base = `http://127.0.0.1:${web.address().port}`;
    await step('Telegram logs her in and Today opens', async () => { await page.goto(`${base}/app?to=%2F#${new URLSearchParams({ tgWebAppData: new URLSearchParams({ ...fields, hash }).toString() })}`); await page.locator('h1', { hasText: 'Today' }).waitFor(); });
    await step("Telegram's bars take the page colour", () => events.some(([t, d]) => t === 'web_app_set_header_color' && d.color === '#ffffff'));
    await step('The overlap opens from the drawing', () => page.locator('.peek').click());
    const drawer = page.locator(`#m-${a.id}`);
    await step('A free day shows its own reply', async () => { await drawer.locator('.day:not(.day-clash) > label').first().click(); return await drawer.locator('.draft:visible .draft-text').textContent() === a.options[0].body; });
    await step('Looking at a time picks nothing', () => !store.data.cal.events[a.eventId].asked);
    await step('"Open in Gmail" goes through Telegram, with the reply', async () => {
      const kept = page.waitForResponse((r) => r.url().includes('/pick/'));
      await drawer.locator('[data-write]:visible').click();
      if ((await kept).status() !== 200) return false;
      const link = events.find(([t]) => t === 'web_app_open_link')?.[1].url;
      return JSON.parse(Buffer.from(link.split('#')[1], 'base64url')).body === a.options[0].body;
    });
    await step('The time is kept free, and it is not an answer', () => store.data.cal.events[a.eventId].asked?.start === a.options[0].start && a.status === 'pending');
    await step('Dismiss closes it, and the next matter leads', async () => { await page.reload(); await page.locator('.peek').click(); await drawer.getByRole('button', { name: 'Dismiss' }).click(); await page.getByText('Dismissed.').waitFor(); return a.status === 'dismissed' && await page.locator('.peek').count() === 0 && await page.locator('.day-summary').textContent() === summaryOf(store).text; });
    await step('A changed reply is saved', async () => {
      const d = decisions(store).find((x) => x.reply);
      await page.goto(`${base}/mail/${d.emailId}`);
      await page.getByText('Change reply').click();
      await page.locator('textarea[name=body]').fill('My own words');
      await page.getByRole('button', { name: 'Save changes' }).click();
      await page.getByText('Draft saved.').waitFor();
      mailPage = `${base}/mail/${d.emailId}`;
      return store.data.actions[d.actionId].body === 'My own words';
    });
    await step('An answered meeting can still be written about, in the app', async () => {
      const e = event(store, 'Kadergespräch');
      events.length = 0;
      await page.goto(`${base}/calendar`);
      await page.locator('.day-list:visible button.row', { hasText: e.title }).click();
      await page.locator('.drawer:popover-open [data-write]').click();
      await page.waitForTimeout(50);
      const mail = JSON.parse(Buffer.from(events.find(([t]) => t === 'web_app_open_link')[1].url.split('#')[1], 'base64url'));
      return mail.to === e.organizer && mail.body === '' && mail.app === 'Gmail';
    });
    await step('An email without a draft opens the mail app, and says which email', async () => {
      const item = Object.values(store.data.items).find((i) => !i.suspicious && !Object.values(store.data.actions).some((x) => x.threadId === i.threadId && x.status === 'pending') && !store.data.emails[i.sources[0]].ics);
      events.length = 0;
      await page.goto(`${base}/mail/${item.sources[0]}`);
      await page.getByRole('link', { name: 'Open Gmail' }).click();
      await page.waitForTimeout(50);
      await page.goto(events.find(([t]) => t === 'web_app_open_link')[1].url, { waitUntil: 'commit' }); // it goes on to the app, which is not here
      await page.getByText(`Look for “${store.data.emails[item.sources[0]].subject}”`).waitFor();
      await page.screenshot({ path: path.join(OUT, 'walk-go-read.png') });
      return await page.locator('[data-compose]').getAttribute('href') === 'googlegmail://' && await page.locator('[data-original]').isVisible();
    });
    // Seen while filming: the second reply opened in the tab of the first one, and the first was sent again.
    await step('A second reply in the same browser tab replaces the first', async () => {
      const go = (subject) => `${base}/go#${Buffer.from(JSON.stringify({ app: 'Gmail', to: 'a@b.test', subject, web: '', body: 'x' })).toString('base64url')}`;
      for (const subject of ['First', 'Second']) { await page.goto(go(subject), { waitUntil: 'commit' }); await page.locator(`[data-compose][href*="subject=${subject}"]`).waitFor(); }
    });
    await step('Year, month, day, and back again', async () => {
      await page.goto(`${base}/calendar`);
      await page.getByRole('button', { name: /Change view/ }).click();
      await page.getByRole('link', { name: 'Year', exact: true }).click();
      await page.locator('a.mini').nth(1).click();
      await page.locator('h1', { hasText: 'January 2027' }).waitFor();
      await page.getByRole('link', { name: '13 January' }).click();
      await page.locator('h2:visible', { hasText: 'Wednesday 13 January' }).waitFor();
      await page.getByRole('link', { name: 'Later' }).click();
      await page.locator('h1', { hasText: '18–24 Jan' }).waitFor();
      await page.goBack();
      await page.goBack();
      await page.locator('h1', { hasText: 'January 2027' }).waitFor();
    });
    await step('A countdown can be added, changed and removed', async () => {
      await page.goto(base);
      await page.locator('.head-action').click();
      await page.locator('#c-add').getByRole('button', { name: /Indoor race/ }).click();
      await page.getByText('Countdown added.').waitFor();
      const inView = await page.locator('#countdown').evaluate((e) => e.getBoundingClientRect().top < innerHeight);
      await page.locator('.head-action').click();
      await page.getByLabel('What').last().fill('Trip home');
      await page.locator('#c-new-d').fill('2026-12-20');
      await page.locator('#c-add .switch-row').click();
      await page.getByRole('button', { name: 'Add countdown' }).click();
      await page.locator('.text-count', { hasText: '13' }).waitFor();
      await page.locator('.count-main').click();
      await page.locator('.drawer:popover-open').getByRole('button', { name: 'Remove countdown' }).click();
      await page.locator('.text-count', { hasText: '47' }).waitFor();
      return inView && store.data.countdowns.length === 1;
    });
    await step('"Back to chat" closes the Mini App', async () => { await page.goto(mailPage); await page.getByRole('button', { name: 'Back to chat' }).click(); await page.waitForTimeout(50); return events.some(([t]) => t === 'web_app_close'); });
  } finally { await context.close(); web.closeAllConnections(); web.close(); }
}

const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
try {
  // The copied styles are the current design.
  if (fs.existsSync(here('../../design'))) {
    for (const [f, text] of Object.entries(fromDesign())) if (fs.readFileSync(here(`../public/${f}`), 'utf8') !== text) fail('design', `${f} is older than design/. Run npm run design.`);
    for (const f of LOGO) if (!fs.readFileSync(here(`../public/${f}`)).equals(logoFile(f))) fail('design', `${f} is older than design/. Run npm run design.`);
  }
  if (!LIVE) await walk();
  for (const [name, store] of Object.entries(await scenarios())) {
    let code;
    const auth = createAuth({ deliver: async (c) => { code = c; } });
    const account = (id, label, email) => ({ id, name: label, ready: true, active: true, email, lastSync: new Date().toISOString() });
    const accounts = { anyActive: () => true, link: () => null, status: () => [account('google', 'Google', 'mara@gmail.test'), { ...account('microsoft', 'Outlook', 'mara@outlook.test'), active: name !== 'full' }] };
    const web = createWeb(store, { auth, accounts, triage: async () => {}, loginHint: () => 'You get a 6-digit code in your Telegram chat.' }).listen(0, '127.0.0.1');
    await once(web, 'listening');
    const base = `http://127.0.0.1:${web.address().port}`;
    const { id } = await auth.request();
    const { sid } = auth.verify(id, code);
    for (const [view, width, colorScheme] of VIEWS) {
      const context = await browser.newContext({ viewport: { width, height: 844 }, colorScheme, deviceScaleFactor: 2, reducedMotion: 'reduce', locale: 'en-GB' });
      await context.addCookies([{ name: 'sid', value: sid, url: base }]);
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      let now = '';
      page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) fail(now, `Console: ${m.text()}`); });
      page.on('pageerror', (e) => fail(now, `Script error: ${e.message}`));
      page.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) fail(now, `${r.status()} for ${new URL(r.url()).pathname}`); });
      for (const [screen, url, act] of screensOf(name, store)) {
        now = `${name}-${screen}-${view}`;
        try {
          await page.goto(base + url);
          if (act) await act(page);
          for (const p of await page.evaluate(measure)) fail(now, p);
          if (screen === 'today') {
            const said = await page.locator('.day-summary').evaluate((e) => e.textContent);
            const want = summaryOf(store).text;
            if (said !== want && !said.includes('…')) fail(now, `The sentence is "${said}", the bot says "${want}"`);
          }
          // A tall window instead of a full-page picture, so that the bar stays at the bottom.
          if (!act) await page.setViewportSize({ width, height: Math.max(844, await page.evaluate(() => document.documentElement.scrollHeight)) });
          const png = await still(page);
          await page.setViewportSize({ width, height: 844 });
          fs.writeFileSync(path.join(OUT, `${now}.png`), png);
          shots.push({ name: now, state: compare(now, png) });
          if (act) await closes(page, now);
        } catch (err) { fail(now, `Could not be checked: ${err.message.split('\n')[0]}`); }
      }
      // The same classes must look the same as in the design's own preview.
      if (name === 'overlap' && view !== 'narrow' && fs.existsSync(here('../../design/project'))) {
        now = `design-${view}`;
        const preview = (f) => fs.readFileSync(here(`../../design/project/components/${f}/preview.html`), 'utf8');
        for (const [file, url] of [['TodayScreen', '/'], ['CalendarScreen', '/calendar']]) {
          await page.goto(base + url);
          const app = await page.evaluate(styles, '');
          const other = await context.newPage();
          await other.setContent(preview(file).replace('<style>', `<style>${fromDesign()['design.css']}`));
          const design = await other.evaluate(styles, `[data-theme="${colorScheme}"] `);
          await other.screenshot({ path: path.join(OUT, `design-${file}-${view}.png`), clip: { x: colorScheme === 'dark' ? 430 : 0, y: 0, width: 390, height: 844 } }).catch(() => {});
          await other.close();
          for (const [cls, want] of Object.entries(design)) for (const [prop, v] of Object.entries(want)) if (app[cls] && app[cls][prop] !== v && app[cls][prop] !== MEANT[`${cls} ${prop}`]) fail(now, `${file} ${cls}: ${prop} is ${app[cls][prop]}, in the design ${v}`);
        }
      }
      await context.close();
    }
    web.closeAllConnections();
    web.close();
  }
} finally { await browser.close(); }

// ---- Report ----
const of = (n) => problems.filter((p) => p.shot === n);
const order = [...shots].sort((a, b) => of(b.name).length - of(a.name).length);
const general = problems.filter((p) => !shots.some((s) => s.name === p.shot));
fs.writeFileSync(path.join(OUT, 'report.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><title>Visual check</title><style>body{font:15px/1.4 system-ui;margin:24px;background:#f2f2f7;color:#000}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:24px;align-items:start}figure{margin:0}img{width:100%;border:1px solid #dcdce0}li{color:#b3260a}</style>
<h1>${problems.length ? `${problems.length} problems` : 'No problems'} in ${shots.length} pictures</h1><ul>${general.map((p) => `<li>${esc(p.shot)}: ${esc(p.what)}</li>`).join('')}</ul><main>${order.map((s) => `<figure><figcaption><b>${s.name}</b> ${s.state}<ul>${of(s.name).map((p) => `<li>${esc(p.what)}</li>`).join('')}</ul></figcaption><a href="${s.name}.png"><img loading="lazy" src="${s.name}.png" alt=""></a>${fs.existsSync(path.join(OUT, `${s.name}.diff.png`)) ? `<img loading="lazy" src="${s.name}.diff.png" alt="Difference">` : ''}</figure>`).join('')}</main></html>`);
for (const p of problems) console.log(`${p.shot}: ${p.what}`);
console.log(`${shots.length} pictures, ${problems.length} problems. Report: ${path.join(OUT, 'report.html')}`);
process.exit(problems.length ? 1 : 0);
