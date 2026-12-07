import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { dismiss, isOpen, pick } from '../lib/actions.mjs';
import { applyIcs, conflictsOf, fmtWhen, live, readIcs, wallToDate } from '../lib/calendar.mjs';
import { seedCalendar, syncInvites } from '../lib/invites.mjs';
import { importBuffer } from '../lib/mail.mjs';
import { openStore } from '../lib/store.mjs';
import { triageNew } from '../lib/triage.mjs';

const now = new Date('2026-12-07T09:30:00Z');
async function start(t) {
  t.mock.timers.enable({ apis: ['Date'], now });
  const store = openStore(null);
  seedCalendar(store, now);
  return store;
}
const demo = (n) => fs.readFileSync(new URL(`../data/demo/${n}.eml`, import.meta.url));
async function deliver(store, raw) {
  await importBuffer(store, Buffer.isBuffer(raw) ? raw : demo(raw));
  await triageNew(store, { useAi: false });
  return syncInvites(store, now);
}
const named = (store, title) => Object.values(store.data.cal.events).filter((e) => e.title === title);
const invite = (store) => Object.values(store.data.actions).filter((a) => a.kind === 'invite' && a.status === 'pending');
const ics = (props, method = 'REQUEST') => `BEGIN:VCALENDAR\nVERSION:2.0\nMETHOD:${method}\nBEGIN:VEVENT\n${props.join('\n')}\nEND:VEVENT\nEND:VCALENDAR`;

test('first sync: a meeting copied by hand is not added again', async (t) => {
  const store = await start(t);
  assert.equal(named(store, 'Treffen der Athletensprecher').length, 0);
  assert.equal(named(store, 'Verband Athletensprecher')[0].typedByHand, true);
  const count = live(store.data.cal).length;
  for (const origin of ['google', 'microsoft']) applyIcs(store.data.cal, fs.readFileSync(new URL(`../data/calendars/${origin}.ics`, import.meta.url), 'utf8'), { origin, now });
  assert.equal(live(store.data.cal).length, count);
});

test('a single moved date of a weekly meeting lands on the new day only', async (t) => {
  const store = await start(t);
  const days = named(store, 'Teamcall Kader').map((e) => e.start.slice(0, 10));
  assert.ok(days.includes('2026-12-15') && !days.includes('2026-12-14'));
});

test('invitation: added once, tentative, conflict found, free times avoid everything', async (t) => {
  const store = await start(t);
  const notices = await deliver(store, '1-invitation');
  assert.equal(notices[0].type, 'added');
  const [e] = named(store, 'Kadergespräch');
  assert.equal(e.status, 'tentative');
  assert.equal(fmtWhen(e), 'Thu 10 Dec, 15:00–16:00');
  assert.deepEqual(conflictsOf(store.data.cal, e).map((c) => [c.title, c.protected]), [['Intensive training', true]]);
  const [a] = invite(store);
  const slots = a.options.filter((o) => o.response === 'counter');
  assert.equal(slots.length, 2);
  for (const s of slots) assert.equal(live(store.data.cal).filter((o) => o.id !== e.id && o.start < s.end && s.start < o.end).length, 0);
  assert.ok(slots.every((s) => !/training|recovery/i.test(s.body)));

  assert.deepEqual(await deliver(store, '2-forwarded'), []);
  assert.equal(named(store, 'Kadergespräch').length, 1);
  assert.equal(e.sources.length, 2);
  assert.equal(a.to, 'hahn@verband.test');
});

test('picking a time is not an answer, and a move asks again', async (t) => {
  const store = await start(t);
  await deliver(store, '1-invitation');
  const [a] = invite(store);
  const [event] = named(store, 'Kadergespräch');
  const accept = `o${a.options.length - 1}`;
  assert.equal(pick(store, a.id, a.version + 1, accept).ok, false);
  for (const choice of ['o0', accept]) {
    assert.ok(pick(store, a.id, a.version, choice).ok);
    assert.equal(a.status, 'pending');
    assert.equal(event.status, 'tentative');
    assert.ok(isOpen(store, store.data.items[a.threadId]));
    assert.equal(Boolean(event.asked), choice === 'o0');
  }
  assert.equal(pick(store, a.id, a.version, 'send').ok, false);

  await deliver(store, '3-moved');
  const [e] = named(store, 'Kadergespräch');
  assert.equal(fmtWhen(e), 'Thu 17 Dec, 11:00–12:00');
  assert.equal(e.status, 'tentative');
  assert.equal(invite(store).length, 1);
  assert.deepEqual(invite(store)[0].options.map((o) => o.label), ['Accept']);
});

test('move before an answer: the old card no longer works', async (t) => {
  const store = await start(t);
  await deliver(store, '1-invitation');
  const a = invite(store)[0], version = a.version, thread = a.threadId;
  await deliver(store, '3-moved');
  assert.equal(pick(store, a.id, version, 'o0').ok, false);
  assert.equal(isOpen(store, store.data.items[thread]), false);
});

test('an old update that arrives late changes nothing', async (t) => {
  const store = await start(t);
  await deliver(store, '3-moved');
  await deliver(store, '1-invitation');
  assert.equal(fmtWhen(named(store, 'Kadergespräch')[0]), 'Thu 17 Dec, 11:00–12:00');
});

test('camp: the place changes and the whereabouts reminder appears', async (t) => {
  const store = await start(t);
  const notices = await deliver(store, '4-camp');
  assert.ok(notices.some((n) => n.type === 'whereabouts' && n.before.location === 'Musterstadt'));
  assert.equal(named(store, 'Trainingslager').length, 1);
  assert.equal(named(store, 'Trainingslager')[0].location, 'Beispielhausen');
});

test('cancelled: kept and marked, not deleted', async (t) => {
  const store = await start(t);
  assert.deepEqual((await deliver(store, '5-cancelled')).map((n) => n.type), ['cancelled']);
  assert.equal(named(store, 'Anti-Doping-Schulung')[0].status, 'cancelled');
});

test('only the organiser can change an event, and suspicious invitations stay out', async (t) => {
  const store = await start(t);
  const cal = store.data.cal;
  const fake = ics(['UID:f-doping@verband.test', 'SEQUENCE:9', 'DTSTAMP:20261207T120000Z', 'SUMMARY:x', 'DTSTART:20261220T100000Z', 'DTEND:20261220T110000Z', 'ORGANIZER:mailto:someone@else.test']);
  assert.deepEqual(applyIcs(cal, fake, { origin: 'microsoft', now }).map((c) => c.type), ['ignored']);
  const count = live(cal).length;
  const raw = demo('1-invitation').toString().replace('hier ist die Einladung', 'verify your account').replace('<c1@', '<evil@');
  await deliver(store, Buffer.from(raw));
  assert.equal(live(cal).length, count);
});

test('time zones: Outlook names, other countries, clock change', () => {
  const at = (tz, time) => readIcs(ics(['UID:z', `DTSTART;TZID=${tz}:${time}`, `DTEND;TZID=${tz}:${time.replace('T09', 'T10')}`]), now).events[0].start;
  assert.equal(at('W. Europe Standard Time', '20261210T090000'), '2026-12-10T08:00:00.000Z');
  assert.equal(at('America/New_York', '20261210T090000'), '2026-12-10T14:00:00.000Z');
  assert.equal(wallToDate('2027-03-27', '09:00').toISOString(), '2027-03-27T08:00:00.000Z');
  assert.equal(wallToDate('2027-03-29', '09:00').toISOString(), '2027-03-29T07:00:00.000Z');
});

test('cancelling a whole series cancels every date', async (t) => {
  const store = await start(t);
  applyIcs(store.data.cal, ics(['UID:f-call@verband.test', 'SEQUENCE:1', 'DTSTAMP:20261207T120000Z', 'SUMMARY:Teamcall Kader', 'DTSTART;TZID=Europe/Berlin:20261130T180000', 'DTEND;TZID=Europe/Berlin:20261130T183000', 'ORGANIZER:mailto:hahn@verband.test'], 'CANCEL'), { origin: 'microsoft', now });
  assert.ok(named(store, 'Teamcall Kader').every((e) => e.status === 'cancelled'));
});

test('two open invitations: a time offered to one is no longer offered to the other', async (t) => {
  const store = await start(t);
  await deliver(store, '1-invitation');
  const second = demo('1-invitation').toString().replaceAll('f-kader@', 'other@').replaceAll('Kadergespräch', 'Pressetermin').replace('<c1@', '<c9@');
  await deliver(store, Buffer.from(second));
  const [a, b] = invite(store);
  const old = b.version;
  assert.equal(a.options[0].start, b.options[0].start);
  assert.ok(pick(store, a.id, a.version, 'o0').ok);
  const result = pick(store, b.id, old, 'o0');
  assert.ok(!result.ok && result.stale);
  const taken = store.data.cal.events[a.eventId].asked;
  for (const o of b.options.filter((x) => x.response === 'counter')) assert.ok(o.end <= taken.start || o.start >= taken.end);
  assert.ok(pick(store, b.id, b.version, 'o0').ok);
  assert.ok(dismiss(store, a.id, a.version, 'test').ok); // gives the time back
  assert.equal(b.options[0].start, taken.start);
});
