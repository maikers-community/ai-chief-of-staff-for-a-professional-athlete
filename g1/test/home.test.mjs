import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { dismiss } from '../lib/actions.mjs';
import { prepareBrief, setGoal } from '../lib/brief.mjs';
import { briefStatus, dayOf, daysOf, dayWord, decisions, goalOf, homeOf, overlapOf, summaryOf } from '../lib/home.mjs';
import { importPath } from '../lib/mail.mjs';
import { seedCalendar, syncInvites } from '../lib/invites.mjs';
import { openStore } from '../lib/store.mjs';
import { triageNew } from '../lib/triage.mjs';

const NOW = new Date('2026-12-07T09:30:00Z');
const path = (p) => fileURLToPath(new URL(`../data/${p}`, import.meta.url));
async function start(t, ...files) {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const store = openStore(null);
  seedCalendar(store);
  for (const f of files) await importPath(store, path(f));
  await triageNew(store, { useAi: false });
  syncInvites(store);
  return store;
}
const item = (more) => ({ summary: 'S', priority: 'soon', owner: 'athlete', deadline: null, suspicious: false, ask: null, date: '2026-12-07', ...more });

test('home: an overlap comes first, with both events and the free times', async (t) => {
  const store = await start(t, 'inbox', 'demo/1-invitation.eml');
  const home = homeOf(store);
  assert.equal(home.summary.kind, 'overlap');
  assert.equal(home.summary.text, "Thursday's Kadergespräch overlaps with Intensive training. Two other times are free.");
  assert.equal(home.summary.parts.map((p) => p.text).join(''), home.summary.text);
  assert.equal(home.summary.parts.filter((p) => p.fact).length, 3);
  assert.equal(home.summary.parts.filter((p) => p.clash).length, 1);
  assert.equal(home.overlap.minutes, 60);
  assert.equal(home.overlap.with.kind, 'training');
  assert.equal(home.overlap.free.length, 2);
  assert.ok(home.overlap.free.every((f) => f.body && /^o\d$/.test(f.choice) && Array.isArray(f.around)));
  assert.equal(home.also.length, 2);
  assert.ok(!home.also.some((d) => d.key === home.summary.key));
  dismiss(store, home.overlap.actionId, home.overlap.version, 'test'); // decided, so it no longer leads
  assert.notEqual(summaryOf(store).kind, 'overlap');
});

test('home: place, deadline, request and nothing, in this order', async (t) => {
  const store = await start(t, 'demo/4-camp.eml');
  for (const a of Object.values(store.data.actions)) a.status = 'dismissed';
  assert.match(summaryOf(store).text, /^.+ moved to .+\. Check your whereabouts\.$/);
  assert.notEqual(summaryOf(store, NOW.getTime() + 3 * 86_400_000).kind, 'place');
  for (const e of Object.values(store.data.cal.events)) delete e.placeChange;
  store.data.actions = {};
  store.data.items = {
    a: item({ threadId: 'a', sources: ['a'], from: 'Lena Vogt <l@x.test>', ask: 'a phone interview' }),
    b: item({ threadId: 'b', sources: ['b'], from: 'Jonas Weber <j@x.test>', ask: 'a yes or no', deadline: '2026-12-09', priority: 'later' }),
    c: item({ threadId: 'c', sources: ['c'], from: 'Bad <b@x.test>', suspicious: true, deadline: '2026-12-08', priority: 'urgent' }),
  };
  assert.equal(summaryOf(store).text, 'Jonas Weber needs a yes or no by Wednesday. One more can wait.');
  store.data.items.a.deadline = '2026-12-09';
  assert.match(summaryOf(store).text, / One more is open\.$/); // it cannot wait longer than the first
  store.data.items.a.deadline = null;
  delete store.data.items.b;
  assert.equal(summaryOf(store).text, 'Lena Vogt asks for a phone interview. No deadline.');
  store.data.items.a.ask = null;
  assert.equal(summaryOf(store).text, 'An email from Lena Vogt needs a look. No deadline.');
  delete store.data.items.a;
  assert.match(summaryOf(store).text, /^Nothing needs you today\./); // a suspicious email never leads
  assert.equal(decisions(store).length, 1);
  assert.match(summaryOf(store, Date.parse('2026-12-07T06:30:00Z')).text, /^Nothing needs you today\. After Morning training, you are free until 18:00\.$/);
});

test('home: her day, the next days, and day names', async (t) => {
  const store = await start(t, 'demo/1-invitation.eml');
  const { steps } = dayOf(store);
  assert.deepEqual(steps.map((s) => s.type), ['event', 'free', 'event']);
  assert.ok(steps[0].past && !steps[1].past && steps[1].now);
  const days = daysOf(store);
  assert.deepEqual(days.map((d) => d.day), ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']);
  assert.deepEqual(days.map((d) => d.overlaps), [false, false, false, true, false]);
  assert.deepEqual(['2026-12-07', '2026-12-08', '2026-12-10', '2026-12-14'].map((d) => dayWord(d)), ['today', 'tomorrow', 'Thursday', 'Mon 14 Dec']);
  const a = Object.values(store.data.actions)[0];
  assert.equal(overlapOf(store, a).clashes.length, 1);
  assert.deepEqual(homeOf(openStore(null)).day.steps, []); // no calendar yet
});

test('home: the state of a brief, and her goal before a suggestion', async (t) => {
  const store = await start(t, 'inbox');
  const find = (title) => Object.values(store.data.cal.events).find((e) => e.title === title);
  const e = find('Nordlauf call');
  assert.equal(briefStatus(store, find('Morning training')), null);
  assert.equal(briefStatus(store, e), 'missing');
  await prepareBrief(store, e, { useAi: false });
  assert.equal(briefStatus(store, e), 'ready');
  e.location = 'Elsewhere';
  assert.equal(briefStatus(store, e), 'outdated');
  assert.equal(goalOf(e), null);
  e.brief.points.push({ section: 'goal', text: 'Agree on a date', emailId: 'x', quote: 'q' });
  assert.deepEqual(goalOf(e), { own: false, text: 'Agree on a date', emailId: 'x', quote: 'q' });
  setGoal(store, e, 'Mine');
  assert.deepEqual(goalOf(e), { own: true, text: 'Mine' });
});
