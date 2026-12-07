import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { createAuth, telegramUser } from '../lib/auth.mjs';
import { importBuffer } from '../lib/mail.mjs';
import { seedCalendar, syncInvites } from '../lib/invites.mjs';
import { createScreens } from '../lib/screens.mjs';
import { openStore } from '../lib/store.mjs';
import { setAnswer } from '../lib/status.mjs';
import { createBot } from '../lib/telegram.mjs';
import { triageNew } from '../lib/triage.mjs';
import { createWeb } from '../lib/web.mjs';

const TOKEN = '1:test';
const NOW = new Date('2026-12-07T09:30:00Z');
const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest();
function signed(id, { token = TOKEN, at = NOW } = {}) {
  const f = { auth_date: String(at.getTime() / 1000), query_id: 'AA+b/c=', signature: 'x_y', user: JSON.stringify({ id, first_name: 'Märа & Co' }) };
  const text = Object.keys(f).sort().map((k) => `${k}=${f[k]}`).join('\n');
  return new URLSearchParams({ ...f, hash: hmac(hmac('WebAppData', token), text).toString('hex') }).toString();
}

test('telegram login: only fresh data signed for this bot', () => {
  const now = NOW.getTime();
  assert.equal(telegramUser(signed(7), TOKEN, now), 7);
  assert.equal(telegramUser(signed(7, { token: '2:other' }), TOKEN, now), null);
  assert.equal(telegramUser(signed(99).replace('99', '7'), TOKEN, now), null);
  assert.equal(telegramUser(signed(7), TOKEN, now + 6 * 60_000), null);
  assert.equal(telegramUser(signed(7), TOKEN, now - 2 * 60_000), null);
  assert.equal(telegramUser(signed(7, { token: '' }), '', now), null);
  for (const bad of ['', 'hash=00', `hash=${'0'.repeat(64)}`]) assert.equal(telegramUser(bad, TOKEN, now), null);
  let owner = null;
  const auth = createAuth({ botToken: TOKEN, ownerId: () => owner, now: () => now });
  assert.ok(auth.telegram(signed(7)).error); // nobody is paired yet
  owner = 7;
  assert.ok(auth.telegram(signed(99)).error);
  assert.ok(auth.session(auth.telegram(signed(7)).sid));
});

test('mini app: short conflict card, compare, pick, and the card follows the status', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const calls = [];
  const tg = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    calls.push({ method: req.url.split('/').pop(), ...JSON.parse(raw || '{}') });
    res.end(JSON.stringify({ ok: true, result: { message_id: calls.length } }));
  }).listen(0, '127.0.0.1');
  await once(tg, 'listening');
  const store = openStore(null);
  seedCalendar(store);
  store.data.ownerId = 7;
  const bot = createBot(store, { token: TOKEN, api: `http://127.0.0.1:${tg.address().port}`, publicUrl: 'https://app.test', log() {} });
  bot.username = 'test_bot';
  const auth = createAuth({ botToken: TOKEN, ownerId: () => store.data.ownerId });
  const web = createWeb(store, { auth, triage: async () => {}, accounts: { anyActive: () => true, status: () => [{ id: 'google', name: 'Google', email: 'g@gmail.test' }, { id: 'microsoft', name: 'Outlook', email: 'me@outlook.test' }] }, changed: () => bot.refreshCards(), publicUrl: 'https://app.test', loginHint: () => '' }).listen(0, '127.0.0.1');
  await once(web, 'listening');
  t.after(() => { for (const s of [tg, web]) { s.closeAllConnections(); s.close(); } });

  await importBuffer(store, fs.readFileSync(new URL('../data/demo/1-invitation.eml', import.meta.url)));
  await triageNew(store, { useAi: false });
  await bot.sendNotices(syncInvites(store));
  const card = calls.find((c) => c.reply_markup);
  assert.match(card.text, /^Kadergespräch overlaps with/);
  assert.ok(!card.text.includes('Viele Grüße')); // the reply is read on the page
  const buttons = card.reply_markup.inline_keyboard.flat();
  assert.ok(!buttons.some((b) => /^o\d/.test(b.callback_data || ''))); // nothing can be sent unseen
  const url = new URL(buttons[0].web_app.url);
  assert.equal(url.origin, 'https://app.test');

  const base = `http://127.0.0.1:${web.address().port}`;
  const to = url.searchParams.get('to');
  assert.match(await (await fetch(base + url.pathname + url.search)).text(), new RegExp(`data-to="${to}"`));
  for (const bad of ['https://evil.test', '//evil.test', '/\\evil.test', '/logout']) assert.match(await (await fetch(`${base}/app?to=${encodeURIComponent(bad)}`)).text(), /data-to="\/"/);

  const login = (body, headers = {}) => fetch(`${base}/login/telegram`, { method: 'POST', body, headers });
  assert.equal((await login(signed(99))).status, 401);
  assert.equal((await login(signed(7), { origin: 'https://evil.test' })).status, 403);
  const ok = await login(signed(7));
  assert.match(ok.headers.get('set-cookie'), /HttpOnly.*Secure/);
  const cookie = ok.headers.get('set-cookie').split(';')[0];

  const html = await (await fetch(base + to, { headers: { cookie } })).text();
  assert.equal(html.match(/class="day( day-clash)?"/g).length, 3); // the asked time and two free times
  assert.equal(html.match(/>Free \d\d:\d\d–\d\d:\d\d</g).length, 2);
  assert.ok(!html.includes('style='));
  assert.equal(html.match(/type="radio" form=""/g).length, 3); // Enter must not send
  const a = store.data.actions[to.slice(8)];
  for (const o of a.options.filter((x) => x.response === 'counter')) assert.ok(html.includes(o.body));
  assert.ok(!/Open in|simulated/.test(html) && html.includes('sample or imported')); // nowhere to jump to
  store.data.cal.events[a.eventId].open = { app: 'Outlook', url: 'https://outlook.live.com/owa/?a=1&b=2' };
  const linked = await (await fetch(base + to, { headers: { cookie } })).text();
  assert.equal(linked.match(/data-write="r-[0-9a-f]+-\d" data-app="Outlook" data-to="hahn@verband\.test" data-subject="Re: Kadergespräch"/g).length, 2); // not for the time that clashes
  assert.equal(linked.match(/"From" is <strong>me@outlook\.test/g).length, 2);
  const go = await (await fetch(`${base}/go`)).text(); // works without login, so it must not show anything of hers
  assert.ok(/id="go"/.test(go) && !/hahn|Kader|csrf/.test(go));
  assert.match(linked, /href="https:\/\/outlook\.live\.com\/owa\/\?a=1&#38;b=2" target="_blank"/);
  const firstFree = a.options[0].start;
  a.options[0].start = '2026-12-07T09:00:00.000Z'; // has passed
  const later = await (await fetch(base + to, { headers: { cookie } })).text();
  assert.ok(later.match(/>Free \d\d:\d\d/g).length === 1 && later.includes('data-pick="o1"') && !later.includes('data-pick="o0"'));
  a.options[0].start = firstFree;
  const form = { csrf: html.match(/name="csrf" value="([^"]+)"/)[1], version: a.version, choice: 'o0' };
  assert.equal((await fetch(`${base}/pick/${a.id}`, { method: 'POST', headers: { cookie }, body: new URLSearchParams(form) })).status, 200);
  await bot.refreshCards();
  const edits = () => calls.filter((c) => c.method === 'editMessageText');
  assert.equal(edits().length, 1);
  assert.equal(edits()[0].message_id, calls.indexOf(card) + 1);
  assert.match(edits()[0].text, /You picked Tue 8 Dec, 10:30\.\n\nNot answered yet$/);
  await bot.refreshCards();
  assert.equal(edits().length, 1); // nothing new, nothing edited
  await bot.handle({ message: { text: '/today', from: { id: 7 }, chat: { id: 7, type: 'private' } } });
  assert.match(calls.at(-1).text, /^Thursday's Kadergespräch overlaps[\s\S]+\n\nToday\n/);
  assert.equal(calls.at(-1).reply_markup.inline_keyboard[0][0].web_app.url, 'https://app.test/app?to=%2F');
  setAnswer(store, store.data.cal.events[a.eventId], 'declined', 'Outlook');
  await bot.refreshCards();
  assert.match(edits()[1].text, /Declined in Outlook/);
  assert.equal(edits()[1].reply_markup, undefined); // the buttons are gone
  assert.match(await (await fetch(`${base}/calendar`, { headers: { cookie } })).text(), /Kadergespräch[\s\S]{0,200}Declined in Outlook/);
});

test('an email without a draft opens her mail app, a suspicious one does not', async () => {
  const store = openStore(null);
  const mail = { id: 'm1', threadId: 't1', from: 'Account "team" <team@konto.test>', to: 'me@outlook.test', subject: 'New <app>', date: '2026-12-07T09:00:00.000Z', text: 'An app was connected.', open: { app: 'Outlook', url: 'https://outlook.live.com/owa/?ItemID=1' } };
  store.data.emails.m1 = mail;
  store.data.items.t1 = { threadId: 't1', summary: 'x', priority: 'later', owner: 'athlete', suspicious: false, sources: ['m1'], subject: mail.subject, from: mail.from, date: mail.date };
  const { mailPage } = createScreens(store, { accounts: null });
  const html = mailPage(mail, 'x').body;
  assert.match(html, /data-read="Outlook" data-subject="New &#60;app&#62;"/);
  assert.match(html, />Open Outlook<\/a>/);
  assert.match(html, /Original in Outlook on the web/);
  store.data.items.t1.suspicious = true;
  assert.ok(!mailPage(mail, 'x').body.includes('data-read'));
  store.data.items.t1.suspicious = false;
  assert.ok(!mailPage({ ...mail, open: undefined }, 'x').body.includes('data-read')); // a sample lives in no app
});
