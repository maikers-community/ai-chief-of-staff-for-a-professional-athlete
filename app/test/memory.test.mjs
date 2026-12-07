import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { importPath } from '../lib/mail.mjs';
import { optionsFor, refreshInvites, seedCalendar, syncInvites } from '../lib/invites.mjs';
import { forget, learned, memoryOf, rememberGreeting, rememberMeeting, simulated, switchMemory } from '../lib/memory.mjs';
import { openStore } from '../lib/store.mjs';

const NOW = new Date('2026-12-07T09:30:00Z');
async function start() {
  const store = openStore(null);
  seedCalendar(store, NOW);
  await importPath(store, fileURLToPath(new URL('../data/demo/1-invitation.eml', import.meta.url)));
  syncInvites(store, NOW);
  const a = Object.values(store.data.actions).find((x) => x.kind === 'invite');
  return { store, a, e: store.data.cal.events[a.eventId] };
}
const labels = (o) => o.map((x) => x.label);

test('memory: the same invitation, on day one and after twelve simulated weeks', async () => {
  const { store, a, e } = await start();
  assert.deepEqual(labels(a.options), ['Tue 8 Dec, 10:30', 'Wed 9 Dec, 12:30', 'Accept anyway']);
  const sim = simulated(NOW, e.organizer);
  const later = optionsFor(store.data.cal, e, a.german, NOW, sim);
  assert.deepEqual(labels(later), ['Wed 9 Dec, 12:30', 'Fri 11 Dec, 11:30', 'Accept anyway']);
  assert.match(later[0].body, /^Hallo Petra,\n/);
  assert.deepEqual(learned(sim).map((f) => [f.id, f.yes, f.of]), [['easy-days', 11, 12], ['rest', 11, 12], [`greeting:${e.organizer.toLowerCase()}`, 4, 4]]);
  assert.equal(store.data.memory, undefined); // the simulation leaves her own data alone
});

test('memory: too few or mixed choices teach nothing', () => {
  const sim = simulated(NOW);
  assert.deepEqual(learned({ ...sim, meetings: sim.meetings.slice(1, 5), greetings: sim.greetings.slice(0, 2) }), []);
  assert.deepEqual(learned({ ...sim, greetings: [], meetings: sim.meetings.map((m, i) => (i % 2 ? { ...m, load: 270, gap: 30 } : m)) }), []);
});

test('memory: switched off it has no effect, forgotten it has to be learned again', async () => {
  const { store, a, e } = await start();
  store.data.memory = simulated(NOW, e.organizer);
  refreshInvites(store, NOW);
  assert.equal(a.options[0].label, 'Wed 9 Dec, 12:30');
  for (const f of learned(store.data.memory)) switchMemory(store, f.id, false);
  refreshInvites(store, NOW);
  assert.equal(a.options[0].label, 'Tue 8 Dec, 10:30');
  assert.match(a.options[0].body, /^Guten Tag/);
  forget(store, 'easy-days');
  assert.ok(!learned(store.data.memory).some((f) => f.id === 'easy-days')); // the other habits stay
  assert.ok(learned(store.data.memory).some((f) => f.id === 'rest'));
  for (const f of learned(store.data.memory)) { forget(store, f.id); switchMemory(store, f.id, true); }
  assert.deepEqual(learned(store.data.memory), []);
  assert.equal(store.data.memory.meetings.length, 0);
});

test('memory: records her choice once per meeting, and greetings without the email text', async () => {
  const { store, e } = await start();
  rememberMeeting(store, e, '2026-12-08T09:30:00.000Z');
  rememberMeeting(store, e, '2026-12-09T11:30:00.000Z');
  assert.deepEqual(memoryOf(store).meetings.map((m) => [m.start, m.load, m.gap]), [['2026-12-09T11:30:00.000Z', 120, 150]]);
  const mail = { id: 'm1', to: 'Petra <petra@verband.example>', date: '2026-12-07T10:00:00Z', text: 'Hallo Petra,\n\nmein Knie tut weh.' };
  assert.equal(rememberGreeting(store, mail), true);
  assert.equal(rememberGreeting(store, mail), false);
  assert.ok(!JSON.stringify(store.data.memory).includes('Knie'));
});
