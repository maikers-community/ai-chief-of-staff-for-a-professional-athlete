import fs from 'node:fs';
import crypto from 'node:crypto';
import { applyIcs, conflictsOf, fmtDay, fmtTime, freeSlots, isOwn, settings, yearWindow } from './calendar.mjs';
import { habits, suits } from './memory.mjs';

const file = (n) => fs.readFileSync(new URL(`../data/calendars/${n}.ics`, import.meta.url), 'utf8');
export const isGerman = (s) => /\b(und|ich|bitte|der|die|liebe|hier|zum|aus)\b/i.test(s);

// First run: her Google calendar, then the federation's Microsoft calendar on top.
export function seedCalendar(store, now = new Date()) {
  if (store.data.cal) return;
  store.data.cal = { events: {}, read: [], range: { sample: yearWindow(now) } };
  applyIcs(store.data.cal, file('google'), { origin: 'google', now });
  applyIcs(store.data.cal, file('microsoft'), { origin: 'microsoft', now });
  store.save();
}

function replies(e, german, slots, greeting) {
  const hello = `${greeting || (german ? 'Guten Tag' : 'Hello')},`;
  const accept = german ? `${hello}\n\ndanke für die Einladung. Ich nehme gern teil.\n\nViele Grüße` : `${hello}\n\nthank you for the invitation. I will be there.\n\nBest regards`;
  const move = (s) => (german
    ? `${hello}\n\ndanke für die Einladung. Zu dieser Zeit kann ich leider nicht. Würde ${fmtDay(s.start, 'de-DE', true)}, ${fmtTime(s.start)} Uhr passen?\n\nViele Grüße`
    : `${hello}\n\nthank you for the invitation. I cannot make that time. Would ${fmtDay(s.start, 'en-GB', true)} at ${fmtTime(s.start)} work?\n\nBest regards`);
  return [
    ...slots.map((s) => ({ label: `${fmtDay(s.start)}, ${fmtTime(s.start)}`, response: 'counter', start: s.start, end: s.end, body: move(s) })),
    { label: slots.length ? 'Accept anyway' : 'Accept', response: 'accept', start: e.start, body: accept },
  ];
}

export function optionsFor(cal, e, german, now, memory) {
  const h = habits(memory);
  const fits = h.easyDays || h.rest ? (start) => suits(cal, h, start) : null;
  return replies(e, german, conflictsOf(cal, e).length ? freeSlots(cal, e, now, fits) : [], h.greeting(e.organizer));
}

function inviteFor(store, e, threadId, german, now) {
  const { cal, actions } = store.data;
  const clash = conflictsOf(cal, e);
  const options = optionsFor(cal, e, german, now, store.data.memory);
  const shown = JSON.stringify([e.start, e.end, e.location, clash.map((c) => [c.title, c.start, c.end]), options]);
  let a = Object.values(actions).find((x) => x.kind === 'invite' && x.eventId === e.id && x.status === 'pending');
  if (!a) { a = { id: crypto.randomBytes(5).toString('hex'), version: 0, kind: 'invite', eventId: e.id, status: 'pending' }; actions[a.id] = a; }
  if (a.shown !== shown) a.version += 1;
  Object.assign(a, { threadId, german, shown, options, to: e.organizer, subject: `Re: ${e.title}` });
  return a;
}

// Free times can change with every answer and every new event. A changed card gets a new version.
export function refreshInvites(store, now = new Date()) {
  for (const a of Object.values(store.data.actions)) if (a.kind === 'invite' && a.status === 'pending') inviteFor(store, store.data.cal.events[a.eventId], a.threadId, a.german, now);
}

// Kept at the event, so that the home screen can still show it (see home.mjs).
function placeNotice(e, c, emailId, now) {
  e.placeChange = { from: c.before?.location || '', at: now.toISOString() };
  return { type: 'whereabouts', eventId: e.id, before: c.before, emailId };
}

function settle(store, threadId, reason) {
  const item = store.data.items[threadId];
  if (item) Object.assign(item, { priority: 'none', owner: 'none', reason, deadline: null });
}

// Reads invitations from emails that were not read before. Runs after triage,
// so invitations in suspicious emails never reach the calendar.
export function syncInvites(store, now = new Date()) {
  const { cal, emails, items, actions } = store.data;
  const notices = [];
  const todo = Object.values(emails).filter((m) => m.ics && !cal.read.includes(m.id)).sort((a, b) => a.date.localeCompare(b.date));
  for (const m of todo) {
    cal.read.push(m.id);
    if (items[m.threadId]?.suspicious) continue;
    let changes = [];
    try { changes = applyIcs(cal, m.ics, { origin: 'microsoft', source: m.id, now }); } catch (err) { console.error(`Calendar: could not read the invitation in "${m.subject}": ${err.message}`); continue; }
    // Gmail and Outlook may put an invitation into the calendar before we read the email. She still has to answer it.
    for (const c of changes) {
      const e = cal.events[c.id];
      if (c.type === 'same' && e.status === 'tentative' && e.remote && !Object.values(actions).some((a) => a.eventId === e.id)) c.type = 'added';
    }
    if (changes.length && changes.every((c) => c.type === 'same' || c.type === 'ignored')) settle(store, m.threadId, changes.some((c) => c.type === 'ignored') ? 'Not from the organiser, calendar unchanged' : 'Already in your calendar');
    let asked = false;
    const first = {}; // a series counts as one notice
    for (const c of changes) {
      const e = cal.events[c.id];
      const open = Object.values(actions).find((a) => a.kind === 'invite' && a.eventId === e.id && a.status === 'pending');
      if (c.type === 'cancelled') {
        if (open) { open.status = 'closed'; settle(store, open.threadId, 'Cancelled by the organiser'); }
        settle(store, m.threadId, 'Cancelled by the organiser, calendar updated');
      }
      if (['added', 'moved', 'linked', 'place'].includes(c.type) && open && open.threadId !== m.threadId) settle(store, open.threadId, 'Replaced by a newer invitation');
      const needsAnswer = ['added', 'moved'].includes(c.type) && e.organizer && !isOwn(e.organizer) && e.end > now.toISOString();
      if (needsAnswer && !asked) { inviteFor(store, e, m.threadId, isGerman(m.text), now); asked = true; } else if (open && c.type === 'place') inviteFor(store, e, m.threadId, open.german, now);
      if (!['same', 'ignored'].includes(c.type) && !first[c.type]) { first[c.type] = true; notices.push({ type: c.type, eventId: e.id, before: c.before, emailId: m.id }); }
      if (settings.whereaboutsReminder && c.placeMoved && e.status !== 'cancelled' && !/^(online|https?:)/i.test(e.location)) notices.push(placeNotice(e, c, m.id, now));
    }
  }
  // Other open invitations may have lost a free time.
  if (todo.length) refreshInvites(store, now);
  store.save();
  return notices;
}

export function describeInvite(store, a) {
  const e = store.data.cal.events[a.eventId];
  return { e, clash: conflictsOf(store.data.cal, e) };
}

// The same follow-up for changes that came from a connected calendar, where there may be no email.
export function calendarChanges(store, changes, now = new Date()) {
  const { cal, actions } = store.data;
  const notices = [];
  const told = new Set();
  for (const c of changes) {
    const e = cal.events[c.id];
    // A series is one question and one notice, not one for every date.
    const again = c.type === 'added' && e.series && (told.has(e.series) || Object.values(actions).some((a) => a.kind === 'invite' && a.eventId !== e.id && cal.events[a.eventId]?.series === e.series));
    if (e.series && c.type === 'added') told.add(e.series);
    const open = Object.values(actions).find((a) => a.kind === 'invite' && a.eventId === e.id && a.status === 'pending');
    if (c.type === 'cancelled' && open) { open.status = 'closed'; settle(store, open.threadId, 'Cancelled by the organiser'); }
    const ask = !again && ['added', 'moved'].includes(c.type) && e.status === 'tentative' && e.organizer && !isOwn(e.organizer) && e.end > now.toISOString();
    if (ask || (open && e.status !== 'cancelled')) inviteFor(store, e, open?.threadId || `cal:${e.id}`, open ? open.german : isGerman(e.title), now);
    if (c.quiet || again) continue;
    if (['added', 'moved', 'cancelled', 'linked'].includes(c.type)) notices.push({ type: c.type, eventId: e.id, before: c.before, emailId: e.sources.at(-1) });
    if (settings.whereaboutsReminder && c.placeMoved && e.status !== 'cancelled' && e.location && !/^(online|https?:|microsoft teams)/i.test(e.location)) notices.push(placeNotice(e, c, e.sources.at(-1), now));
  }
  if (changes.length) refreshInvites(store, now);
  return notices;
}
