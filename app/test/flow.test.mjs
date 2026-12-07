import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createAuth } from '../lib/auth.mjs';
import { briefState } from '../lib/brief.mjs';
import { importBuffer, importPath } from '../lib/mail.mjs';
import { calendarChanges, seedCalendar, syncInvites } from '../lib/invites.mjs';
import { openStore } from '../lib/store.mjs';
import { createBot } from '../lib/telegram.mjs';
import { checkItem, ranked, triageNew } from '../lib/triage.mjs';
import { createWeb } from '../lib/web.mjs';

const inbox = fileURLToPath(new URL('../data/inbox', import.meta.url));
async function filled() {
  const store = openStore(null);
  seedCalendar(store);
  await importPath(store, inbox);
  await triageNew(store, { useAi: false });
  return store;
}

async function fakeTelegram(t) {
  const calls = [];
  let updates = [];
  const srv = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const method = req.url.split('/').pop(), body = JSON.parse(raw || '{}');
    let result = true;
    if (method === 'getMe') result = { username: 'test_bot' };
    else if (method === 'getUpdates') { result = updates.filter((u) => u.update_id >= body.offset); updates = []; await new Promise((r) => setTimeout(r, 5)); }
    else { calls.push({ method, ...body }); if (method === 'sendMessage') result = { message_id: 100 + calls.length }; }
    res.end(JSON.stringify({ ok: true, result }));
  }).listen(0, '127.0.0.1');
  await once(srv, 'listening');
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  return { calls, push: (u) => updates.push(u), api: `http://127.0.0.1:${srv.address().port}` };
}
const until = async (fn) => { for (let i = 0; i < 300; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 10)); } throw new Error('timed out'); };
const msg = (id, text) => ({ message: { text, from: { id }, chat: { id, type: 'private' } } });
const tap = (id, data, on = 1) => ({ callback_query: { id: 'q', data, from: { id }, message: { message_id: on, text: 'card', chat: { id, type: 'private' } } } });

test('import: threads are grouped, repeats ignored, mbox works', async () => {
  const store = await filled();
  assert.equal(Object.keys(store.data.emails).length, 14);
  assert.equal(Object.keys(store.data.items).length, 11);
  assert.equal((await importPath(store, inbox)).length, 0);
  const files = fs.readdirSync(inbox).map((f) => `From x@y.test Mon Dec  7 00:00:00 2026\n${fs.readFileSync(`${inbox}/${f}`, 'latin1')}`);
  const mbox = openStore(null);
  assert.equal((await importBuffer(mbox, Buffer.from(files.join('\n'), 'latin1'))).length, 14);
  assert.ok(Object.values(mbox.data.emails).some((e) => e.text.includes('bestätige')));
});

test('triage: phishing has no draft, every item has a source', async () => {
  const store = await filled();
  const bad = ranked(store).find((i) => i.from.includes('event-check'));
  assert.ok(bad.suspicious);
  assert.ok(!Object.values(store.data.actions).some((a) => a.threadId === bad.threadId));
  const find = (x) => ranked(store).find((i) => i.from.includes(x));
  assert.equal(find('nordlauf').deadline, '2026-12-09');
  assert.equal(ranked(store).find((i) => i.subject.startsWith('Kader')).deadline, null); // a meeting date is not a deadline
  assert.ok(Object.values(store.data.actions).some((a) => a.to === 'krug@schule.test'));
  assert.match(Object.values(store.data.actions).find((a) => a.subject.includes('Kader')).body, /Vielen Dank/);
  assert.match(Object.values(store.data.actions).find((a) => a.to === 'krug@schule.test').body, /Thank you/);
  for (const i of ranked(store)) assert.ok(store.data.emails[i.sources[0]]);
});

test('triage: model output is checked, and a model failure falls back to rules', async () => {
  const thread = { emails: [{ id: 'a', replyTo: 'x@y.test' }] };
  assert.deepEqual(checkItem({ sources: ['made-up'], suspicious: true, draftReply: 'hi' }, thread), { ask: null, deadline: null, sources: ['a'], suspicious: true, draftReply: null });
  const store = openStore(null);
  await importPath(store, inbox);
  await triageNew(store, { useAi: true, ask: async () => { throw new Error('offline'); } });
  assert.ok(ranked(store).every((i) => i.by === 'rules'));
});

test('triage: many threads are sorted at once, each gets its own result', async () => {
  const store = openStore(null);
  for (let i = 0; i < 30; i++) await importBuffer(store, Buffer.from(`From: a${i}@b.test\nSubject: Mail ${i}\nMessage-ID: <m${i}@x>\n\nText ${i}`));
  let open = 0, most = 0, calls = 0;
  const ask = async (batch) => {
    calls += 1; most = Math.max(most, ++open);
    await new Promise((r) => setTimeout(r, 10)); open -= 1;
    if (batch.some((t) => t.emails[0].subject === 'Mail 0')) throw new Error('one batch fails');
    return batch.map((t) => ({ threadId: t.threadId, summary: t.emails[0].text, priority: 'soon', owner: 'athlete', reason: '', deadline: null, suspicious: false, sources: [t.emails[0].id], draftReply: null }));
  };
  await triageNew(store, { useAi: true, ask });
  assert.equal(calls, 4);
  assert.equal(most, 4);
  const items = ranked(store);
  assert.equal(items.length, 30);
  assert.equal(items.filter((i) => i.by === 'rules').length, 8);
  for (const i of items.filter((x) => x.by === 'claude')) assert.equal(i.summary, i.subject.replace('Mail', 'Text'));
});

test('telegram: pairing, strangers, change, copy, nothing is sent', async (t) => {
  const tg = await fakeTelegram(t);
  const store = await filled();
  const bot = createBot(store, { token: 'T', api: tg.api, log() {} });
  let n = 1;
  const send = (u) => tg.push({ update_id: n++, ...u });
  const running = bot.start();
  t.after(async () => { bot.stop(); await running; });

  await bot.handle(msg(99, '/start 000000000000'));
  assert.equal(store.data.ownerId, null);
  send(msg(7, `/start ${bot.pairingCode}`));
  const button = (c, text) => c.reply_markup?.inline_keyboard.flat().find((b) => b.text === text);
  const list = await until(() => tg.calls.find((c) => button(c, 'Open 1')));
  assert.equal(store.data.ownerId, 7);
  assert.equal(tg.calls.filter((c) => c.method === 'sendMessage').length, 2); // the welcome and one brief
  assert.match(list.text, /^.+\.\n\nOpen for you\n1\. [\s\S]+\n\n2\. [\s\S]+\n\n3\. /);
  assert.ok(list.text.length < 1000);
  assert.deepEqual(tg.calls.find((c) => c.method === 'setChatMenuButton').menu_button, { type: 'commands' }); // no website address
  const listId = await until(() => store.data.views?.[0]?.id);
  // Open shows the card in the same message, Back returns to the list.
  const withDraft = button(list, 'Open 1').callback_data;
  await bot.handle(tap(99, withDraft, listId));
  assert.equal(store.data.views[0].open, undefined);
  await bot.handle(tap(7, withDraft, listId));
  const card = tg.calls.at(-1);
  assert.equal(card.method, 'editMessageText');
  assert.equal(card.message_id, listId);
  await bot.handle(tap(7, button(card, '‹ Back').callback_data, listId));
  assert.equal(tg.calls.at(-1).text, list.text);
  await bot.handle(tap(7, withDraft, listId));
  assert.ok(!tg.calls.some((c) => button(c, 'Send')));
  assert.match(card.text, /Not answered yet\nNo link/); // a sample email
  assert.ok(button(card, 'Copy reply').copy_text.text.length <= 256);
  const change = button(card, 'Change').callback_data;
  const id = change.split(':')[1];
  const a = store.data.actions[id];

  const before = tg.calls.length;
  await bot.handle(msg(99, '/brief'));
  assert.equal(tg.calls.length, before);
  await bot.handle(tap(99, `dismiss:${id}:1`));
  assert.equal(a.status, 'pending');

  store.data.emails[store.data.items[a.threadId].sources[0]].open = { app: 'Gmail', url: 'https://mail.google.com/x' };
  await bot.handle(tap(7, change));
  await bot.handle(msg(7, 'My own words. '.repeat(30))); // too long for Telegram's copy button
  const fresh = tg.calls.filter((c) => button(c, 'Change')).at(-1);
  assert.equal(button(fresh, 'Gmail on the web').url, 'https://mail.google.com/x');
  await bot.handle(tap(7, button(fresh, 'Copy reply').callback_data));
  assert.equal(tg.calls.at(-1).text, a.body);
  assert.equal(tg.calls.at(-1).entities[0].length, a.body.length);

  // With a website, the first button leads to the page that opens the app.
  const withSite = createBot(store, { token: 'T', api: tg.api, publicUrl: 'https://app.test', log() {} });
  withSite.username = 'test_bot';
  await withSite.sendBrief();
  assert.ok(tg.calls.some((c) => c.method === 'deleteMessage' && c.message_id === listId)); // one brief at a time
  const second = store.data.views.at(-1);
  await withSite.handle(tap(7, `open:${id}`, second.id));
  const answer = tg.calls.map((c) => button(c, 'Answer in Gmail')).find(Boolean);
  assert.match(decodeURIComponent(answer.web_app.url), /^https:\/\/app\.test\/app\?to=\/mail\/\w+#draft$/);

  await bot.handle(tap(7, `send:${id}:${a.version}`)); // a button from an old card
  assert.equal(a.status, 'pending');
  await bot.handle(tap(7, `dismiss:${id}:1`)); // an old version
  assert.equal(a.status, 'pending');
  await bot.handle(tap(7, `dismiss:${id}:${a.version}`));
  assert.equal(a.status, 'dismissed');
  assert.ok(tg.calls.some((c) => c.method === 'editMessageText' && c.message_id === 1 && /Dismissed$/.test(c.text)));
});

test('telegram: one sync is one message, and a matter has one card', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-07T09:30:00Z') });
  const tg = await fakeTelegram(t);
  const store = openStore(null);
  seedCalendar(store);
  store.data.ownerId = 7;
  const bot = createBot(store, { token: 'T', api: tg.api, log() {} });
  bot.username = 'test_bot';
  const deliver = async (...names) => {
    for (const n of names) await importPath(store, fileURLToPath(new URL(`../data/demo/${n}.eml`, import.meta.url)));
    await triageNew(store, { useAi: false });
    tg.calls.length = 0;
    await bot.sendNotices(syncInvites(store));
    return tg.calls.filter((c) => c.method === 'sendMessage');
  };
  const names = fs.readdirSync(new URL('../data/demo/', import.meta.url)).map((f) => f.replace('.eml', '')).sort();
  const [first] = await deliver(names[0]);
  assert.match(first.text, /^Kadergespräch overlaps with/);
  const a = Object.values(store.data.actions).find((x) => x.kind === 'invite');
  const old = a.cards[0].id;
  const sent = await deliver(...names.slice(1, 4)); // forwarded, moved, and a camp in a new city
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /^2 calendar updates/);
  assert.match(sent[0].text, /Moved: Kadergespräch\n.+\nBefore: /);
  assert.match(sent[0].text, /Check your whereabouts: now in /);
  assert.ok(tg.calls.some((c) => c.method === 'deleteMessage' && c.message_id === old));
  const view = store.data.views.at(-1);
  await bot.handle(tap(7, `open:${a.id}`, view.id));
  assert.match(tg.calls.at(-1).text, /Kadergespräch[\s\S]+Before: [\s\S]+Not answered yet/);
  await bot.handle(tap(7, `dismiss:${a.id}:${a.version}`, view.id));
  await bot.handle(tap(7, 'back', view.id));
  assert.match(tg.calls.at(-1).text, /Kadergespräch[\s\S]+Dismissed/);
  assert.ok(!JSON.stringify(tg.calls.at(-1).reply_markup).includes(`open:${a.id}`));
});

test('telegram: a dropped connection does not lose the new draft card', async (t) => {
  let drops = 2;
  const sent = [];
  const srv = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    if (req.url.endsWith('sendMessage') && drops-- > 0) return req.socket.destroy();
    sent.push(JSON.parse(raw));
    res.end('{"ok":true,"result":true}');
  }).listen(0, '127.0.0.1');
  await once(srv, 'listening');
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  const store = await filled();
  store.data.ownerId = 7;
  store.data.editing = Object.keys(store.data.actions)[0];
  const bot = createBot(store, { token: 'T', api: `http://127.0.0.1:${srv.address().port}`, log() {}, retryMs: 1 });
  await bot.handle(msg(7, 'New text'));
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /New text/);
});

test('login: single use, bound to the browser, limited tries, expiry', async () => {
  let time = 0, code;
  const auth = createAuth({ deliver: async (c) => { code = c; }, now: () => time });
  const a = await auth.request();
  assert.ok((await auth.request()).error);
  assert.ok(auth.verify('other-browser', code).error);
  const { sid } = auth.verify(a.id, code);
  assert.ok(auth.session(sid));
  assert.ok(auth.verify(a.id, code).error);
  time += 13 * 3600_000;
  assert.equal(auth.session(sid), null);
  const b = await auth.request();
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.ok(auth.verify(b.id, wrong).error);
  assert.ok(auth.verify(b.id, code).error);
  time += 31_000;
  const c = await auth.request();
  time += 6 * 60_000;
  assert.ok(auth.verify(c.id, code).error);
});

test('website: closed without login, then save, pick and dismiss', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-07T09:30:00Z') });
  const store = await filled();
  let code;
  const auth = createAuth({ deliver: async (c) => { code = c; } });
  const srv = createWeb(store, { auth, triage: async () => { await triageNew(store, { useAi: false }); syncInvites(store); }, loginHint: () => 'Code' }).listen(0, '127.0.0.1');
  await once(srv, 'listening');
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  const base = `http://127.0.0.1:${srv.address().port}`;
  const action = Object.values(store.data.actions)[0];
  const mailId = store.data.items[action.threadId].sources[0];
  const get = (p, cookie = '') => fetch(base + p, { redirect: 'manual', headers: { cookie } });
  const post = (p, form, cookie = '', headers = {}) => fetch(base + p, { method: 'POST', redirect: 'manual', headers: { cookie, ...headers }, body: new URLSearchParams(form) });

  for (const p of ['/', `/mail/${mailId}`]) assert.equal((await get(p)).headers.get('location'), '/login');
  assert.equal((await post(`/action/${action.id}`, { choice: 'dismiss', version: 1 })).status, 401);
  assert.equal((await fetch(base + '/import', { method: 'POST', body: 'x' })).status, 401);
  // The phone fetches the home screen icon without her session.
  const first = await get('/login'), icons = [...(await first.text()).matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(icons.length, 3);
  assert.match(first.headers.get('content-security-policy'), /^default-src 'none'; img-src 'self';/);
  for (const i of icons) { const r = await get(i); assert.deepEqual([r.status, r.headers.get('content-type')], [200, 'image/png']); }

  const asked = await post('/login/code', {});
  const challenge = asked.headers.get('set-cookie').split(';')[0];
  const done = await post('/login/verify', { code }, challenge);
  const sid = done.headers.getSetCookie().find((c) => c.startsWith('sid='));
  assert.match(sid, /HttpOnly/);
  const cookie = sid.split(';')[0];
  const html = await (await get(`/mail/${mailId}`, cookie)).text();
  const csrf = html.match(/name="csrf" value="([^"]+)"/)[1];

  const form = { choice: 'save', version: action.version, body: 'My own words' };
  assert.match(html, /Not answered yet/);
  assert.equal((await post(`/action/${action.id}`, form, cookie)).status, 403);
  assert.equal((await post(`/action/${action.id}`, { ...form, csrf }, cookie, { origin: 'https://evil.test' })).status, 403);
  assert.notEqual(action.body, 'My own words');
  assert.match(await (await post(`/action/${action.id}`, { ...form, csrf }, cookie)).text(), /Draft saved/);
  assert.match(await (await post(`/action/${action.id}`, { ...form, csrf }, cookie)).text(), /draft has changed/);
  await post(`/action/${action.id}`, { csrf, choice: 'send', version: action.version }, cookie);
  assert.equal(action.body, 'My own words');
  assert.equal(action.status, 'pending'); // there is no way to send

  const evil = 'From: <script>alert(1)</script> <a@b.test>\nSubject: <img src=x onerror=alert(1)>\nMessage-ID: <e@b.test>\n\nCan you answer this long question, please? <script>alert(1)</script>';
  const early = await fetch(base + '/import', { method: 'POST', headers: { cookie, 'x-csrf': csrf, 'x-more': '1' }, body: 'From: first@b.test\nSubject: First of two\nMessage-ID: <first@b.test>\n\nHello there.' });
  assert.deepEqual(await early.json(), { added: 1 });
  assert.ok(!ranked(store).some((i) => i.subject === 'First of two'));
  const up = await fetch(base + '/import', { method: 'POST', headers: { cookie, 'x-csrf': csrf }, body: evil });
  assert.deepEqual(await up.json(), { added: 1 });
  assert.ok(ranked(store).some((i) => i.subject === 'First of two'));
  assert.ok(!/<script>alert|<img/.test(await (await get('/', cookie)).text()));
  for (const n of ['1-invitation', '2-forwarded']) assert.equal((await post(`/demo/${n}`, { csrf }, cookie)).status, 200);
  const calendar = await (await get('/calendar', cookie)).text();
  const open = Object.values(store.data.actions).find((x) => x.kind === 'invite' && x.status === 'pending');
  assert.ok(calendar.includes(`popovertarget="m-${open.id}"`) && calendar.includes(`popover id="m-${open.id}"`)); // the row opens its drawer
  const answer = await (await get(`/mail/${store.data.cal.events[open.eventId].sources.at(-1)}`, cookie)).text();
  const [, inviteId] = answer.match(/action="\/action\/([0-9a-f]+)"/);
  const version = answer.match(/name="version" value="(\d+)"/)[1];
  assert.equal((await post(`/pick/${inviteId}`, { version, choice: 'o0' }, cookie)).status, 403);
  assert.equal((await post(`/pick/${inviteId}`, { csrf, version: 99, choice: 'o0' }, cookie)).status, 409);
  assert.equal((await post(`/pick/${inviteId}`, { csrf, version, choice: 'o0' }, cookie)).status, 200);
  assert.match(await (await get(`/invite/${inviteId}`, cookie)).text(), /checked[\s\S]*Picked \d\d:\d\d[\s\S]*Not answered yet/);
  const calEvent = Object.values(store.data.cal.events).find((e) => e.title === 'Anti-Doping-Schulung');
  calEvent.status = 'tentative';
  calendarChanges(store, [{ type: 'added', id: calEvent.id }]);
  const noMail = Object.values(store.data.actions).find((x) => x.eventId === calEvent.id).id;
  for (const at of ['view=month&at=2026-12', 'view=week&at=2026-12-15&open=1']) assert.ok((await (await get(`/calendar?${at}`, cookie)).text()).includes(`popovertarget="m-${noMail}"`));
  // Every address of the calendar works, also a wrong one.
  for (const at of ['view=year', 'view=month&at=2027-01', 'view=week&at=2099-01-01', 'view=month&at=2026-13', 'view=x&at=<script>', 'at=2027-02-30']) {
    const r = await get(`/calendar?${at}`, cookie);
    assert.ok(r.status === 200 && !(await r.text()).includes('<script>"'), at);
  }
  assert.match(await (await get('/calendar?view=week&at=2099-01-01', cookie)).text(), /not read yet/); // unknown is not free
  // Countdowns: her own, from the calendar, changed and removed.
  assert.equal((await post('/countdown', { title: 'Trip', date: '2026-12-20' }, cookie)).status, 403);
  const wrongDay = await post('/countdown', { csrf, title: 'Trip', date: '2026-12-01' }, cookie);
  assert.ok(wrongDay.status === 400 && (await wrongDay.text()).includes('Choose a day from today on.'));
  assert.match(await (await post('/countdown', { csrf, title: '<b>Trip</b>', date: '2026-12-20', large: '1' }, cookie)).text(), /Countdown added[\s\S]*>13<[\s\S]*&#60;b&#62;Trip/);
  const [trip] = store.data.countdowns;
  await post(`/countdown/${trip.id}`, { csrf, choice: 'save', title: 'Trip home', date: '2026-12-21' }, cookie);
  assert.deepEqual([trip.title, trip.date, trip.large], ['Trip home', '2026-12-21', false]);
  await post('/countdown', { csrf, eventId: calEvent.id }, cookie);
  assert.equal(store.data.countdowns.length, 2);
  for (const c of [...store.data.countdowns]) await post(`/countdown/${c.id}`, { csrf, choice: 'remove' }, cookie);
  assert.equal(store.data.countdowns.length, 0);
  assert.match(await (await get(`/invite/${noMail}`, cookie)).text(), /Anti-Doping-Schulung/);
  assert.match(await (await post(`/action/${noMail}`, { csrf, version: store.data.actions[noMail].version, choice: 'dismiss' }, cookie)).text(), /Dismissed/);
  // With a connected account the inbox starts empty: the button fills it once.
  Object.assign(store.data, { emails: {}, items: {}, actions: {} });
  assert.equal((await post('/demo/inbox', {}, cookie)).status, 403);
  assert.match(await (await post('/demo/inbox', { csrf }, cookie)).text(), /24 sample emails loaded/);
  assert.match(await (await post('/demo/inbox', { csrf }, cookie)).text(), /already here/);
  assert.equal(Object.keys(store.data.emails).length, 24);
  assert.match(await (await get('/calendar', cookie)).text(), /Nordlauf call[\s\S]{0,300}Meeting brief/);
  await post('/logout', { csrf }, cookie);
  assert.equal((await get('/', cookie)).status, 303);
});

test('telegram brief: no marks on the lock screen, the goal has its source, and she can answer from it', async (t) => {
  const tg = await fakeTelegram(t);
  const store = openStore(null);
  store.data.ownerId = 7;
  store.data.emails.a = { id: 'a', threadId: 'a', from: 'Jo <jo@x.test>', to: 'mara@maratestfeld.test', subject: 'Photo', text: 'We still need a location for March.', date: '2026-12-07T08:00:00Z' };
  const e = { id: 'm', keys: ['m'], title: 'Photo call', start: '2026-12-07T15:30:00.000Z', end: '2026-12-07T16:00:00.000Z', status: 'tentative', organizer: 'jo@x.test', sources: [], open: { app: 'Outlook', url: 'https://outlook.live.com/item' } };
  store.data.cal = { read: [], events: { m: e } };
  store.data.actions.i = { id: 'i', version: 1, kind: 'invite', eventId: 'm', threadId: 'cal:m', status: 'pending', options: [] };
  const { key } = briefState(store, e);
  const point = (section, text) => ({ section, text, emailId: 'a', quote: 'We still need a location' });
  e.brief = { key, by: 'claude', points: [point('open', 'The location is open.'), point('goal', 'Settle the location.')], contact: { text: 'Jo (jo@x.test)', last: '2026-12-07T08:00:00Z', emailId: 'a' } };
  const bot = createBot(store, { token: 'T', api: tg.api, log() {} });
  const send = async () => { tg.calls.length = 0; await bot.sendPrep(e); const c = tg.calls.find((x) => x.method === 'sendMessage'); return { text: c.text, buttons: c.reply_markup.inline_keyboard.flat() }; };
  const first = await send();
  assert.match(first.text, /^Photo call, 16:30\nSuggested goal: Settle the location\.\n\n.*tentative\nGoal from email \[1\]\n/);
  assert.equal(first.buttons[0].text, 'Accept or decline in Outlook');
  assert.equal(first.buttons[0].url, 'https://outlook.live.com/item');
  Object.assign(store.data.actions.i, { status: 'answered', answer: 'accepted' });
  assert.ok(!(await send()).buttons.some((b) => /Accept/.test(b.text)));
});
