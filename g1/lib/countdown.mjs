// Days until a race, a camp or anything else she chooses. Kept with her data; never written into a calendar.
import crypto from 'node:crypto';
import { isRepeating, kindOf, live, wallParts } from './calendar.mjs';

const noon = (day) => Date.parse(`${day}T12:00Z`);
const realDay = (d) => /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(noon(d)) && new Date(noon(d)).toISOString().slice(0, 10) === d;
const list = (store) => (store.data.countdowns ||= []);
// Linked by the calendar's own key. Event ids start again after "Start over".
const eventOf = (store, c) => Object.values(store.data.cal?.events || {}).find((e) => e.keys.includes(c.eventKey));

const show = (store, c, today) => {
  const e = c.eventKey ? eventOf(store, c) : null;
  if (c.eventKey && (!e || e.status === 'cancelled')) return null;
  const title = e ? e.title : c.title;
  const date = e ? wallParts(e.start).day : c.date;
  const days = Math.round((noon(date) - noon(today)) / 86_400_000);
  const kind = ['competition', 'camp'].includes(kindOf(title)) ? kindOf(title) : null;
  return days < 0 ? null : { id: c.id, title, date, days, text: days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `${days} days`, kind, eventId: e?.id || null, marked: Boolean(c.large) };
};

// { large, others, more }: at most four for the home screen. `all` has every one, sorted by date.
export function countdownsOf(store, now = Date.now()) {
  const today = wallParts(now).day;
  const all = list(store).map((c) => show(store, c, today)).filter(Boolean).sort((a, b) => a.days - b.days || a.title.localeCompare(b.title));
  const large = all.find((c) => c.marked) || all.find((c) => c.kind === 'competition') || all.find((c) => c.kind === 'camp') || all[0] || null;
  const rest = all.filter((c) => c !== large);
  return { large, others: rest.slice(0, 3), more: Math.max(0, rest.length - 3), all };
}

// From her calendar: competitions and camps first, then other single events. Four at most.
export function countdownSuggestions(store, now = Date.now()) {
  const today = wallParts(now).day;
  const taken = new Set(list(store).map((c) => c.eventKey).filter(Boolean));
  const season = (e) => ['competition', 'camp'].includes(kindOf(e.title));
  const free = (store.data.cal ? live(store.data.cal) : []).filter((e) => wallParts(e.start).day >= today && !isRepeating(e) && !['training', 'recovery'].includes(kindOf(e.title)) && !e.keys.some((k) => taken.has(k)));
  return [...free.filter(season), ...free.filter((e) => !season(e))].slice(0, 4).map((e) => ({ eventId: e.id, title: e.title, date: wallParts(e.start).day, kind: kindOf(e.title) }));
}

const no = (message) => ({ ok: false, message });
function check({ title, date }, now) {
  if (!String(title || '').trim()) return 'Give it a name.';
  if (!realDay(String(date || '')) || date < wallParts(now).day) return 'Choose a day from today on.';
  return null;
}
const setLarge = (store, c, large) => { if (large) for (const x of list(store)) x.large = false; c.large = Boolean(large); };

// With eventId the name and date come from the event. Otherwise both are needed.
export function addCountdown(store, { title, date, eventId, large = false }, now = Date.now()) {
  const c = { id: crypto.randomBytes(5).toString('hex') };
  if (eventId) {
    const e = store.data.cal?.events[eventId];
    if (!e || e.status === 'cancelled' || wallParts(e.start).day < wallParts(now).day) return no('That event is no longer in your calendar.');
    if (list(store).some((x) => e.keys.includes(x.eventKey))) return no('This event already has a countdown.');
    c.eventKey = e.keys[0];
  } else {
    const wrong = check({ title, date }, now);
    if (wrong) return no(wrong);
    Object.assign(c, { title: String(title).trim().slice(0, 80), date });
  }
  list(store).push(c);
  setLarge(store, c, large);
  store.save();
  return { ok: true, message: 'Countdown added.', id: c.id };
}

// For one from the calendar only `large` can change.
export function changeCountdown(store, id, { title, date, large = false }, now = Date.now()) {
  const c = list(store).find((x) => x.id === id);
  if (!c) return no('This countdown no longer exists.');
  if (!c.eventKey) {
    const wrong = check({ title, date }, now);
    if (wrong) return no(wrong);
    Object.assign(c, { title: String(title).trim().slice(0, 80), date });
  }
  setLarge(store, c, large);
  store.save();
  return { ok: true, message: 'Saved.', id };
}

export function removeCountdown(store, id) {
  if (!list(store).some((x) => x.id === id)) return no('This countdown no longer exists.');
  store.data.countdowns = list(store).filter((x) => x.id !== id);
  store.save();
  return { ok: true, message: 'Countdown removed.' };
}
