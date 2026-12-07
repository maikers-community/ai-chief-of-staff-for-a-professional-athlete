import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { createAccounts } from '../lib/accounts.mjs';
import { conflictsOf } from '../lib/calendar.mjs';
import { syncInvites } from '../lib/invites.mjs';
import { importBuffer } from '../lib/mail.mjs';
import { openIn, outlookLink } from '../lib/links.mjs';
import { statusOf } from '../lib/status.mjs';
import { openStore } from '../lib/store.mjs';
import { triageNew } from '../lib/triage.mjs';

const NOW = Date.parse('2026-12-07T09:30:00Z');
const env = { GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 'gs', MICROSOFT_CLIENT_ID: 'm', MICROSOFT_CLIENT_SECRET: 'ms' };
const demo = (n) => fs.readFileSync(new URL(`../data/demo/${n}.eml`, import.meta.url));

function cloud() {
  const c = { calls: [], outlookMail: {}, gmail: {}, outlook: [], google: [], scope: null, refresh: 'ok' };
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
  c.fetch = async (url, opt = {}) => {
    const u = new URL(url), method = opt.method || 'GET';
    if (u.host === 'outlook.live.com') return new Response(c.ics, { status: c.icsStatus || 200 });
    c.calls.push({ method, url: String(url), body: opt.body });
    if (/token$/.test(u.pathname)) {
      const f = new URLSearchParams(opt.body), ms = u.host.includes('microsoft');
      if (f.get('grant_type') === 'refresh_token' && c.refresh !== 'ok') return json({ error: 'invalid_grant' }, 400);
      c.verifier = f.get('code_verifier') || c.verifier;
      return json({ access_token: 'A', refresh_token: 'R', expires_in: 3600, scope: c.scope ?? (ms ? 'Mail.Read Calendars.Read' : 'openid https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/calendar.events') });
    }
    if (u.pathname.endsWith('/userinfo')) return json({ email: 'test.athlete@gmail.test' });
    if (u.pathname === '/v1.0/me') return json({ userPrincipalName: 'test.athlete@outlook.test' });
    if (u.pathname.endsWith('/mailFolders/inbox/messages')) return json({ value: Object.keys(c.outlookMail).map((id) => ({ id, webLink: `https://outlook.live.com/owa/?ItemID=${id}` })) });
    if (u.pathname.endsWith('/mailFolders/sentitems/messages')) return json({ value: Object.keys(c.outlookSent || {}).map((id) => ({ id, webLink: `https://outlook.live.com/owa/?ItemID=${id}` })) });
    if (u.pathname.endsWith('/mailFolders/deleteditems')) return json({ id: 'BIN' });
    if (u.pathname === '/v1.0/me/messages') return json({ ...(c.more && { '@odata.nextLink': 'x' }), value: [[c.outlookMail, 'INBOX'], [c.outlookSent || {}, 'SENT'], [c.bin || {}, 'BIN'], [c.archive || {}, 'ARCHIVE']].flatMap(([box, parentFolderId]) => Object.entries(box).map(([id, raw]) => ({ id, parentFolderId, internetMessageId: String(raw).match(/^Message-ID:\s*(\S+)/im)?.[1] }))) });
    if (u.pathname.endsWith('/$value')) return new Response(c.outlookMail[u.pathname.split('/').at(-2)] || c.outlookSent[u.pathname.split('/').at(-2)]);
    if (u.pathname === '/v1.0/me/calendarView') return json({ value: c.outlook });
    if (u.pathname === '/gmail/v1/users/me/messages') return json({ ...(c.more && { nextPageToken: 'x' }), messages: [...Object.keys(c.gmail), ...(u.searchParams.get('q').includes('in:inbox') ? [] : Object.keys(c.gmailArchive || {}))].map((id) => ({ id })) });
    if (u.pathname.startsWith('/gmail/v1/users/me/messages/')) return json({ raw: c.gmail[u.pathname.split('/').at(-1)].toString('base64url') });
    const id = u.pathname.split('/events/')[1];
    if (u.pathname.endsWith('/calendars/primary/events') && method === 'GET') return json({ items: c.google });
    const event = opt.body && { iCalUID: 'copy', updated: '2026-12-07T09:30:00Z', ...JSON.parse(opt.body) };
    if (method === 'POST') { if (c.google.some((e) => e.id === event.id)) return json({}, 409); c.google.push(event); return json(event); }
    if (method === 'PATCH') { const e = c.google.find((x) => x.id === id); if (!e) return json({}, 404); Object.assign(e, JSON.parse(opt.body)); return json(e); }
    throw new Error(`unexpected ${method} ${url}`);
  };
  return c;
}
const google = (id, summary, start, end, more = {}) => ({ id, iCalUID: `${id}@google.com`, summary, start: { dateTime: start }, end: { dateTime: end }, updated: '2026-12-01T08:00:00Z', organizer: { self: true }, status: 'confirmed', ...more });
const outlook = (id, subject, start, end, more = {}) => ({ id, iCalUId: `${id}@outlook`, subject, start: { dateTime: `${start}.0000000` }, end: { dateTime: `${end}.0000000` }, isAllDay: false, isCancelled: false, location: { displayName: 'Online' }, organizer: { emailAddress: { name: 'Petra Hahn', address: 'hahn@verband.test' } }, lastModifiedDateTime: '2026-12-01T08:00:00Z', responseStatus: { response: 'accepted' }, ...more });

async function connect(accounts, p) {
  const to = new URL(accounts.begin(p, 'S'));
  await accounts.finish(p, 'S', new URLSearchParams({ state: to.searchParams.get('state'), code: 'C' }));
  return to;
}
async function setup(more = {}, connected = ['google', 'microsoft']) {
  const c = cloud(), store = openStore(null);
  store.data.cal = { events: {}, read: [] };
  let time = NOW;
  const accounts = createAccounts(store, { env: { ...env, ...more }, base: 'http://localhost:4200', fetch: c.fetch, now: () => time });
  const sync = () => accounts.sync(async () => { await triageNew(store, { useAi: false }); return syncInvites(store, new Date(NOW)); });
  for (const p of connected) { await connect(accounts, p); accounts.activate(p); }
  return { c, store, accounts, sync, later: (ms) => { time += ms; } };
}
const writes = (c) => c.calls.filter((x) => x.method !== 'GET' && !/token$/.test(new URL(x.url).pathname));

test('sign-in: bound to one session, PKCE, needs every permission, waits for Start', async () => {
  const c = cloud(), store = openStore(null);
  const accounts = createAccounts(store, { env, base: 'http://localhost:4200', fetch: c.fetch, now: () => NOW });
  assert.equal(createAccounts(store, { env: {}, base: 'x' }).begin('google', 'S'), null);
  const to = new URL(accounts.begin('microsoft', 'S'));
  assert.equal(to.searchParams.get('redirect_uri'), 'http://localhost:4200/connect/microsoft/callback');
  assert.equal(to.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(!/send|readwrite/i.test(to.searchParams.get('scope')));
  const params = new URLSearchParams({ state: to.searchParams.get('state'), code: 'C' });
  await assert.rejects(accounts.finish('microsoft', 'OTHER', params), /expired/);
  await assert.rejects(accounts.finish('microsoft', 'S', params), /expired/);
  c.scope = 'Mail.Read';
  await assert.rejects(connect(accounts, 'microsoft'), /tick every box/);
  c.scope = null;
  await connect(accounts, 'microsoft');
  assert.equal(accounts.anyActive(), false);
  assert.ok(c.verifier.length >= 43);
});

test('sync: Outlook event appears in Google once, follows a move, stays when cancelled', async () => {
  const { c, store, sync } = await setup();
  c.google.push(google('t1', 'Intensive training', '2026-12-10T14:00:00+01:00', '2026-12-10T16:30:00+01:00'), google('hand', 'Verband Athletensprecher', '2026-12-11T13:00:00+01:00', '2026-12-11T14:00:00+01:00'));
  c.outlook.push(outlook('o1', 'Schulung', '2026-12-15T09:30:00', '2026-12-15T10:30:00'), outlook('o2', 'Treffen der Athletensprecher', '2026-12-11T12:00:00', '2026-12-11T13:00:00'));
  assert.deepEqual(await sync(), []); // first time: no messages
  assert.equal(c.google.length, 3);
  const copy = c.google.at(-1);
  assert.match(copy.id, /^[a-v0-9]{5,}$/);
  assert.equal(copy.attendees, undefined);
  const n = writes(c).length;
  await sync();
  assert.equal(writes(c).length, n);

  Object.assign(c.outlook[0], outlook('o1', 'Schulung', '2026-12-16T09:30:00', '2026-12-16T10:30:00', { lastModifiedDateTime: '2026-12-07T10:00:00Z' }));
  assert.deepEqual((await sync()).map((x) => x.type), ['moved']);
  assert.equal(copy.start.dateTime, '2026-12-16T09:30:00.000Z');
  c.outlook.shift();
  assert.deepEqual((await sync()).map((x) => x.type), ['cancelled']);
  assert.equal(copy.summary, 'Cancelled: Schulung');
  assert.equal(c.google.length, 3);

  // Moving a meeting she typed by hand moves her own entry.
  Object.assign(c.outlook[0], outlook('o2', 'Treffen der Athletensprecher', '2026-12-11T14:00:00', '2026-12-11T15:00:00', { lastModifiedDateTime: '2026-12-07T11:00:00Z' }));
  await sync();
  assert.equal(c.google.find((e) => e.id === 'hand').start.dateTime, '2026-12-11T14:00:00.000Z');
  assert.equal(c.google.find((e) => e.id === 'hand').summary, 'Verband Athletensprecher');
  assert.ok(writes(c).every((x) => x.url.includes('/calendars/primary/events') && x.url.includes('sendUpdates=none')));
  assert.equal(Object.values(store.data.cal.events).filter((e) => /Athletensprecher/.test(e.title)).length, 1);
});

test('sync: an emailed invitation asks once, also when the calendar had it first', async () => {
  for (const first of ['outlook', 'gmail']) {
    const { c, store, sync } = await setup();
    c.google.push(google('t1', 'Intensive training', '2026-12-10T14:00:00+01:00', '2026-12-10T16:30:00+01:00'));
    await sync();
    const uid = 'f-kader@verband.test';
    if (first === 'gmail') {
      c.gmail.a = demo('2-forwarded');
      c.google.push(google('auto', 'Kadergespräch', '2026-12-10T15:00:00+01:00', '2026-12-10T16:00:00+01:00', { iCalUID: uid, organizer: { email: 'hahn@verband.test' }, attendees: [{ email: 'x@y.test', self: true, responseStatus: 'needsAction' }], updated: '2026-12-07T09:10:00Z' }));
    } else {
      c.outlookMail.a = demo('1-invitation');
      c.outlook.push(outlook('k', 'Kadergespräch', '2026-12-10T14:00:00', '2026-12-10T15:00:00', { iCalUId: uid, responseStatus: { response: 'notResponded' } }));
    }
    const notices = await sync();
    assert.deepEqual(notices.map((n) => n.type), ['added'], first);
    const open = Object.values(store.data.actions).filter((a) => a.kind === 'invite');
    assert.equal(open.length, 1);
    assert.equal(open[0].options.length, 3);
    assert.equal(c.google.filter((e) => e.summary === 'Kadergespräch').length, 1);
    c.gmail.b = demo('2-forwarded');
    assert.deepEqual(await sync(), []);
    assert.equal(Object.values(store.data.actions).filter((a) => a.kind === 'invite').length, 1);
  }
});

test('sync: a whole year, without a flood from a series or from months that come into view', async () => {
  const { c, store, sync } = await setup();
  c.google.push(google('t1', 'Intensive training', '2026-12-10T14:00:00+01:00', '2026-12-10T16:30:00+01:00'));
  await sync();
  const asked = new URL(c.calls.findLast((x) => x.url.includes('calendarView')).url).searchParams;
  assert.ok(asked.get('startDateTime') < '2026-12-01' && asked.get('endDateTime') > '2027-12-01');
  const date = (i) => new Date(Date.parse('2026-12-14T12:00:00Z') + i * 7 * 86_400_000).toISOString().slice(0, 10);
  const weekly = Array.from({ length: 40 }, (_, i) => outlook(`w${i}`, 'Weekly call', `${date(i)}T12:00:00`, `${date(i)}T12:30:00`, { seriesMasterId: 'W', responseStatus: { response: 'notResponded' } }));
  c.outlook.push(...weekly);
  assert.deepEqual((await sync()).map((n) => n.type), ['added']);
  assert.equal(Object.values(store.data.actions).length, 1);
  // Saved by a version that read 60 days: what lies behind them is no news.
  delete store.data.cal.range;
  c.outlook.push(outlook('far', 'Far meeting', '2027-08-02T09:00:00', '2027-08-02T10:00:00'), outlook('old', 'Past meeting', '2026-12-02T09:00:00', '2026-12-02T10:00:00'));
  assert.deepEqual(await sync(), []);
  c.outlook.push(outlook('far2', 'New far meeting', '2027-08-03T09:00:00', '2027-08-03T10:00:00'));
  assert.deepEqual((await sync()).map((n) => n.type), ['added']);
});

test('sync: one broken account does not stop or empty the other', async () => {
  const { c, store, accounts, sync, later } = await setup();
  c.outlook.push(outlook('o1', 'Schulung', '2026-12-15T09:30:00', '2026-12-15T10:30:00'));
  await sync();
  const real = c.fetch;
  later(2 * 3600_000);
  c.refresh = 'bad';
  await sync();
  assert.ok(accounts.status().every((a) => a.expired));
  assert.equal(Object.values(store.data.cal.events)[0].status, 'confirmed');
  assert.ok(real);
});

const published = (...events) => `BEGIN:VCALENDAR\r\nMETHOD:PUBLISH\r\nVERSION:2.0\r\n${events.map((e) => `BEGIN:VEVENT\r\n${Object.entries({ DTSTAMP: '20261207T080000Z', ...e }).map(([k, v]) => `${k}:${v}`).join('\r\n')}\r\nEND:VEVENT\r\n`).join('')}END:VCALENDAR\r\n`;
const entry = (uid, title, start, end, more = {}) => ({ UID: uid, SUMMARY: title, 'DTSTART;TZID=W. Europe Standard Time': start, 'DTEND;TZID=W. Europe Standard Time': end, 'X-MICROSOFT-CDO-BUSYSTATUS': 'BUSY', ...more });
const LINK = { OUTLOOK_ICS_URL: 'https://outlook.live.com/owa/calendar/secret/calendar.ics' };

test('Outlook link: added to Google once, asks without an email, follows changes', async () => {
  const { c, store, sync } = await setup(LINK, ['google']);
  c.google.push(google('t1', 'Intensive training', '2026-12-10T14:00:00+01:00', '2026-12-10T16:30:00+01:00'));
  const own = entry('a', 'Schulung', '20261215T103000', '20261215T113000');
  c.ics = published(own);
  assert.deepEqual(await sync(), []); // first time: no messages
  assert.equal(c.google.filter((e) => e.summary === 'Schulung').length, 1);

  const invited = (start, end, more) => entry('f-kader@verband.test', 'Kadergespräch', start, end, { LOCATION: 'Online', 'X-MICROSOFT-CDO-BUSYSTATUS': 'TENTATIVE', 'ORGANIZER;CN=Petra Hahn': 'mailto:hahn@verband.test', ...more });
  c.ics = published(own, invited('20261210T150000', '20261210T160000'));
  assert.deepEqual((await sync()).map((n) => n.type), ['added']);
  const [a] = Object.values(store.data.actions);
  assert.equal(a.to, 'hahn@verband.test');
  assert.equal(a.options.length, 3);
  const n = writes(c).length;
  assert.deepEqual(await sync(), []);
  assert.equal(writes(c).length, n);

  // The same invitation also arrives as a forwarded email: no second event, no second question.
  c.gmail.x = demo('2-forwarded');
  assert.deepEqual(await sync(), []);
  assert.equal(Object.values(store.data.actions).filter((x) => x.kind === 'invite').length, 1);
  // The email about the move is faster than the link: the old link must not move it back.
  c.gmail.y = demo('3-moved');
  assert.deepEqual((await sync()).map((x) => x.type), ['moved']);
  assert.deepEqual(await sync(), []);
  const kader = () => c.google.filter((e) => e.summary.includes('Kadergespräch'));
  assert.equal(kader().length, 1);
  assert.equal(kader()[0].start.dateTime, '2026-12-17T10:00:00.000Z');

  // Same DTSTAMP, new time: still noticed.
  c.ics = published(entry('a', 'Schulung', '20261216T103000', '20261216T113000'), invited('20261217T110000', '20261217T120000', { SEQUENCE: 1 }));
  assert.deepEqual((await sync()).map((x) => x.type), ['moved']);
  c.ics = published(entry('a', 'Schulung', '20261216T103000', '20261216T113000'));
  assert.deepEqual((await sync()).map((x) => x.type), ['cancelled']);
  assert.equal(kader()[0].summary, 'Cancelled: Kadergespräch');
  assert.ok(Object.values(store.data.actions).every((x) => x.status !== 'pending'));
});

test('Outlook link: a broken link cancels nothing and is never shown', async () => {
  const { c, store, accounts, sync } = await setup(LINK, ['google']);
  c.ics = published(entry('a', 'Schulung', '20261215T103000', '20261215T113000'));
  await sync();
  for (const [body, status] of [['<html>Sign in</html>', 200], ['', 500], [published().slice(0, 30), 200]]) {
    Object.assign(c, { ics: body, icsStatus: status });
    assert.deepEqual(await sync(), []);
    assert.match(accounts.link().error, /^Outlook link/);
    assert.ok(!accounts.link().error.includes('secret'));
  }
  assert.equal(Object.values(store.data.cal.events)[0].status, 'confirmed');
  assert.equal(createAccounts(store, { env: { OUTLOOK_ICS_URL: 'https://example.com/x.ics' }, base: 'x' }).link().ok, false);
});

test('links: every action opens in the account it came from', async () => {
  const { c, store, sync } = await setup();
  await sync();
  c.outlookMail.inv = demo('1-invitation');
  c.gmail.abc123 = Buffer.from('From: Tom <tom@mail.test>\nTo: test.athlete@gmail.test\nSubject: Dinner?\nMessage-ID: <d@x>\n\nAre you around on Saturday evening?');
  c.outlook.push(outlook('only', 'Nur im Kalender', '2026-12-18T10:00:00', '2026-12-18T11:00:00', { responseStatus: { response: 'notResponded' }, webLink: 'https://outlook.live.com/owa/?itemid=only' }));
  await sync();
  const actions = Object.values(store.data.actions);
  const open = (t) => openIn(store, actions.find((a) => a.subject.includes(t)));
  assert.deepEqual(open('Kader'), { app: 'Outlook', url: 'https://outlook.live.com/owa/?ItemID=inv' });
  assert.deepEqual(open('Dinner'), { app: 'Gmail', url: 'https://mail.google.com/mail/?authuser=test.athlete%40gmail.test#all/abc123' });
  assert.deepEqual(open('Nur im'), { app: 'Outlook', url: 'https://outlook.live.com/owa/?itemid=only' });
  assert.equal(outlookLink('https://evil.test/?x=outlook.live.com'), null);
  assert.equal(openIn(store, { threadId: 'sample' }), null);

  // An email that was already here, without a link, gets one. It is not added twice.
  const old = await setup();
  old.c.outlookMail.inv = demo('1-invitation');
  await importBuffer(old.store, demo('1-invitation'));
  await old.sync();
  const mails = Object.values(old.store.data.emails);
  assert.deepEqual(mails.map((m) => m.open?.app), ['Outlook']);
  const reads = () => old.c.calls.filter((x) => x.url.includes('/$value')).length;
  const before = reads();
  await old.sync();
  assert.equal(reads(), before);
});

test('status: an answer given in Outlook or Gmail is noticed', async () => {
  const uid = 'f-kader@verband.test';
  const kader = (response, more = {}) => outlook('k', 'Kadergespräch', '2026-12-10T14:00:00', '2026-12-10T15:00:00', { iCalUId: uid, responseStatus: { response }, lastModifiedDateTime: '2026-12-07T10:00:00Z', ...more });
  const begin = async () => {
    const s = await setup();
    await s.sync();
    s.c.outlookMail.inv = demo('1-invitation');
    s.c.outlook.push(kader('notResponded'));
    await s.sync();
    s.action = Object.values(s.store.data.actions).find((a) => a.kind === 'invite');
    s.event = s.store.data.cal.events[s.action.eventId];
    s.copy = s.c.google.find((e) => e.summary === 'Kadergespräch');
    assert.equal(statusOf(s.action).text, 'Not answered yet');
    return s;
  };
  // Accepted, then the organiser moves it: she is asked again.
  const a = await begin();
  a.c.outlook[0] = kader('accepted', { lastModifiedDateTime: '2026-12-07T10:05:00Z' });
  assert.deepEqual(await a.sync(), []);
  assert.match(statusOf(a.action).text, /^Accepted in Outlook/);
  assert.equal(a.copy.status, 'confirmed');
  a.c.outlook[0] = outlook('k', 'Kadergespräch', '2026-12-17T10:00:00', '2026-12-17T11:00:00', { iCalUId: uid, responseStatus: { response: 'notResponded' }, lastModifiedDateTime: '2026-12-07T10:10:00Z' });
  assert.deepEqual((await a.sync()).map((n) => n.type), ['moved']);
  assert.equal(Object.values(a.store.data.actions).filter((x) => x.kind === 'invite' && x.status === 'pending').length, 1);

  // Declined: Outlook takes the meeting out of the calendar and sends a reply.
  const d = await begin();
  d.c.outlook.length = 0;
  d.c.outlookSent = { no: Buffer.from(`From: test.athlete@outlook.test\nTo: hahn@verband.test\nSubject: Declined: Kadergespräch\nMessage-ID: <no@x>\nDate: Mon, 07 Dec 2026 10:05:00 +0000\nMIME-Version: 1.0\nContent-Type: text/calendar; method=REPLY; charset=utf-8\n\nBEGIN:VCALENDAR\nMETHOD:REPLY\nBEGIN:VEVENT\nUID:${uid}\nSEQUENCE:0\nATTENDEE;PARTSTAT=DECLINED:mailto:test.athlete@outlook.test\nDTSTART:20261210T140000Z\nDTEND:20261210T150000Z\nEND:VEVENT\nEND:VCALENDAR\n`) };
  assert.deepEqual(await d.sync(), []); // not reported as cancelled by the organiser
  assert.match(statusOf(d.action).text, /^Declined in Outlook/);
  assert.equal(d.copy.summary, 'Declined: Kadergespräch');

  // A normal email, answered in Gmail.
  const r = await setup();
  r.c.gmail.a1 = Buffer.from('From: Tom <tom@mail.test>\nTo: test.athlete@gmail.test\nSubject: Dinner?\nMessage-ID: <d@x>\nDate: Mon, 07 Dec 2026 08:00:00 +0000\n\nAre you around on Saturday evening?');
  await r.sync();
  const draft = Object.values(r.store.data.actions)[0];
  assert.equal(statusOf(draft).state, 'waiting');
  r.c.gmail.a2 = Buffer.from('From: test.athlete@gmail.test\nTo: Tom <tom@mail.test>\nSubject: Re: Dinner?\nMessage-ID: <d2@x>\nIn-Reply-To: <d@x>\nReferences: <d@x>\nDate: Mon, 07 Dec 2026 09:00:00 +0000\n\nYes, see you there!');
  await r.sync();
  assert.match(statusOf(draft).text, /^Replied in Gmail/);

  // An invitation answered by email with another time, then accepted after all.
  const m = await begin();
  m.c.outlookSent = { p: Buffer.from(`From: test.athlete@outlook.test\nTo: hahn@verband.test\nSubject: Re: Einladung\nMessage-ID: <p@x>\nIn-Reply-To: <c1@sample.test>\nReferences: <c1@sample.test>\nDate: Mon, 07 Dec 2026 10:05:00 +0000\n\nWould Tuesday work?`) };
  await m.sync();
  assert.match(statusOf(m.action).text, /^Replied in Outlook/);
  assert.equal(m.event.status, 'tentative');

  // "Write in Outlook" starts a new email: same person and subject, but not in the conversation.
  const w = await begin();
  const sent = (id, to, subject, date = '10:05') => Buffer.from(`From: test.athlete@outlook.test\nTo: ${to}\nSubject: ${subject}\nMessage-ID: <${id}@x>\nDate: Mon, 07 Dec 2026 ${date}:00 +0000\n\nWould Tuesday work?`);
  w.c.outlookSent = { a: sent('a', 'hahn@verband.test', 'Something else'), b: sent('b', 'other@verband.test', w.action.subject), c: sent('c', 'hahn@verband.test', w.action.subject, '08:00') };
  await w.sync();
  assert.equal(statusOf(w.action).state, 'waiting'); // other subject, other person, before the invitation
  w.c.outlookSent.d = sent('d', 'Petra Hahn <Hahn@verband.test>', w.action.subject);
  await w.sync();
  assert.match(statusOf(w.action).text, /^Replied in Outlook/);

  m.c.outlook[0] = kader('accepted', { lastModifiedDateTime: '2026-12-07T10:06:00Z' });
  await m.sync();
  assert.match(statusOf(m.action).text, /^Accepted in Outlook/);
});

test('her own training opens in Google Calendar, and moving it there ends the overlap', async () => {
  const { c, store, sync } = await setup();
  const htmlLink = 'https://www.google.com/calendar/event?eid=abc';
  c.google.push(
    google('tr', 'Intensive training', '2026-12-10T14:00:00+01:00', '2026-12-10T16:30:00+01:00', { htmlLink }),
    google('odd', 'Dinner', '2026-12-12T18:00:00+01:00', '2026-12-12T20:00:00+01:00', { htmlLink: 'https://evil.test/calendar/' }),
    google('theirs', 'Sponsor lunch', '2026-12-11T12:00:00+01:00', '2026-12-11T13:00:00+01:00', { htmlLink, organizer: { email: 'x@sponsor.test' } }),
  );
  await importBuffer(store, demo('1-invitation'));
  await sync();
  const find = (title) => Object.values(store.data.cal.events).find((e) => e.title === title);
  assert.deepEqual(find('Intensive training').edit, { app: 'Google Calendar', url: `${htmlLink}&authuser=test.athlete%40gmail.test` });
  assert.ok(!find('Dinner').edit && !find('Sponsor lunch').edit && !find('Kadergespräch').edit); // only hers, and only to Google
  assert.equal(conflictsOf(store.data.cal, find('Kadergespräch')).length, 1);
  Object.assign(c.google.find((e) => e.id === 'tr'), { start: { dateTime: '2026-12-10T10:00:00+01:00' }, end: { dateTime: '2026-12-10T12:30:00+01:00' }, updated: '2026-12-07T09:40:00Z' });
  await sync();
  assert.equal(conflictsOf(store.data.cal, find('Kadergespräch')).length, 0);
});

test('sync: an email deleted in the mail app leaves, archived ones and invitations stay', async () => {
  const { c, store, sync } = await setup();
  const raw = (n) => Buffer.from(`Message-ID: <${n}@konto.test>\nFrom: Team <team@konto.test>\nTo: test.athlete@outlook.test\nSubject: ${n}\nDate: Mon, 7 Dec 2026 09:00:00 +0100\n\nCould you answer this question?`);
  const move = (from, to, id) => { if (to) to[id] = from[id]; delete from[id]; };
  const subjects = () => Object.values(store.data.emails).map((m) => m.subject).sort();
  Object.assign(c, { bin: {}, archive: {}, gmailArchive: {} });
  for (const n of ['binned', 'archived', 'erased', 'kept']) c.outlookMail[n] = raw(n);
  c.outlookMail.invite = demo('1-invitation');
  Object.assign(c.gmail, { aa: raw('g-deleted'), bb: raw('g-archived') });
  await sync();
  const all = subjects();
  assert.equal(all.length, 7);
  const draft = Object.values(store.data.actions).find((a) => a.subject === 'Re: binned');
  assert.equal(draft.status, 'pending');
  move(c.outlookMail, c.bin, 'binned');
  move(c.outlookMail, c.archive, 'archived');
  move(c.outlookMail, null, 'erased');
  move(c.outlookMail, c.bin, 'invite'); // Outlook does this itself when she answers
  move(c.gmail, null, 'aa');
  move(c.gmail, c.gmailArchive, 'bb');
  c.more = true; // an incomplete list proves only what is in the bin
  await sync();
  assert.deepEqual(subjects(), all.filter((s) => s !== 'binned'));
  c.more = false;
  await sync();
  assert.deepEqual(subjects(), all.filter((s) => !['binned', 'erased', 'g-deleted'].includes(s)));
  assert.equal(Object.keys(store.data.items).length, 4);
  assert.equal(draft.status, 'gone');
  move(c.bin, c.outlookMail, 'binned'); // taken out of the bin again
  await sync();
  assert.ok(subjects().includes('binned'));
});
