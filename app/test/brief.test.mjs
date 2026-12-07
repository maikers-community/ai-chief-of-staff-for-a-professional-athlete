import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readable } from '../lib/mail.mjs';
import { fileURLToPath } from 'node:url';
import { briefState, briefTime, canBrief, checkPoints, dueBriefs, prepareBrief, relatedEmails, withoutHealth } from '../lib/brief.mjs';
import { seedCalendar } from '../lib/invites.mjs';
import { importBuffer, importPath } from '../lib/mail.mjs';
import { openStore } from '../lib/store.mjs';
import { ranked, triageNew } from '../lib/triage.mjs';

const now = new Date('2026-12-07T09:30:00Z');
async function start() {
  const store = openStore(null);
  seedCalendar(store, now);
  await importPath(store, fileURLToPath(new URL('../data/inbox', import.meta.url)));
  await triageNew(store, { useAi: false, now });
  return store;
}
const event = (store, title) => Object.values(store.data.cal.events).find((e) => e.title === title && e.start > now.toISOString());

test('brief: only emails with these people, nothing about health', async () => {
  const store = await start();
  const mails = relatedEmails(store, event(store, 'Nordlauf call'));
  assert.equal(mails.length, 5);
  assert.ok(mails.every((m) => /nordlauf/.test(m.from + m.to)));
  assert.ok(!/calf|injury|recovery/i.test(JSON.stringify(mails)));
  assert.ok(/48 hours/.test(JSON.stringify(mails)));
  assert.equal(withoutHealth('Die Wade sollten wir ansehen. Bis bald.'), 'Bis bald.');
  assert.ok(relatedEmails(store, event(store, 'Teamcall Kader')).every((m) => /verband/.test(m.from)));
});

test('brief: a point needs a real quote from the named email', async () => {
  const store = await start();
  const e = event(store, 'Nordlauf call');
  const mails = relatedEmails(store, e);
  const notes = mails[0].id;
  const good = { section: 'before', text: 'Two store appearances in 2027.', emailId: notes, quote: 'two store appearances in 2027 instead of three' };
  const bad = [
    { ...good, quote: 'five store appearances in 2027' }, { ...good, emailId: 'nope' }, { ...good, emailId: mails.at(-1).id },
    { ...good, quote: 'two' }, { ...good, text: 'Her calf injury is better.' },
  ];
  assert.deepEqual(checkPoints([good, ...bad], mails), [good]);
  let calls = 0;
  const ask = async () => { calls += 1; return [good, ...bad]; };
  const [a, b] = await Promise.all([prepareBrief(store, e, { useAi: true, ask }), prepareBrief(store, e, { useAi: true, ask })]);
  assert.equal(a, b);
  await prepareBrief(store, e, { useAi: true, ask });
  assert.equal(calls, 1);
  assert.deepEqual(a.points, [good]);

  await importBuffer(store, Buffer.from('From: Jonas <jonas@nordlauf.test>\nTo: mara@maratestfeld.test\nSubject: One more thing\nMessage-ID: <new@x>\n\nPlease bring the signed form to the call.'));
  assert.equal(briefState(store, e).fresh, false);
});

test('brief: works without AI, with original sentences', async () => {
  const store = await start();
  const b = await prepareBrief(store, event(store, 'Nordlauf call'), { useAi: false });
  assert.equal(b.by, 'rules');
  assert.ok(b.points.some((p) => p.section === 'open') && b.points.every((p) => store.data.emails[p.emailId].text.includes(p.quote)));
});

test('brief: sent once, before the meeting, not during training', async () => {
  const store = await start();
  const e = event(store, 'Nordlauf call');
  assert.equal(new Date(briefTime(store, e)).toISOString(), '2026-12-09T09:00:00.000Z');
  assert.ok(!dueBriefs(store, Date.parse('2026-12-09T08:59:00Z')).includes(e));
  assert.ok(dueBriefs(store, Date.parse('2026-12-09T09:01:00Z')).includes(e));
  e.briefSent = e.start;
  assert.ok(!dueBriefs(store, Date.parse('2026-12-09T09:01:00Z')).includes(e));
  const course = event(store, 'Anti-Doping-Schulung'); // 10:30, training until 10:00
  assert.equal(new Date(briefTime(store, course)).toISOString(), '2026-12-15T06:45:00.000Z');
  assert.equal(canBrief(event(store, 'Intensive training')), false);
});

test('triage: a conversation she answered last waits for the other side', async () => {
  const store = openStore(null);
  await importBuffer(store, Buffer.from('From: Mara <mara@maratestfeld.test>\nTo: a@b.test\nSubject: Question\nMessage-ID: <q@x>\n\nIs the contract ready? This is urgent.'));
  await triageNew(store, { useAi: false });
  assert.equal(ranked(store)[0].priority, 'none');
  assert.equal(Object.keys(store.data.actions).length, 0);
});

test('email text: the line of the mail app is hidden, everything else stays', () => {
  assert.equal(readable('Best,\nAlex\n\n\nSent from Outlook for iOS<https://aka.ms/o0ukef>\n'), 'Best,\nAlex');
  assert.equal(readable('Grüße\n\nVon meinem iPhone gesendet'), 'Grüße');
  for (const text of ['Sent from my iPhone by mistake.\n\nPlease answer by Friday.', 'The shoes were sent from Hamburg.', 'Hello']) assert.equal(readable(text), text);
});
