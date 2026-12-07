import fs from 'node:fs';
import ICAL from 'ical.js';

export const settings = JSON.parse(fs.readFileSync(new URL('../data/settings.json', import.meta.url), 'utf8'));
const TZ = settings.timeZone;
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

// Outlook uses its own zone names.
const WINDOWS = {
  'W. Europe Standard Time': 'Europe/Berlin', 'Central Europe Standard Time': 'Europe/Budapest', 'Central European Standard Time': 'Europe/Warsaw',
  'Romance Standard Time': 'Europe/Paris', 'GMT Standard Time': 'Europe/London', 'E. Europe Standard Time': 'Europe/Chisinau', 'FLE Standard Time': 'Europe/Kiev',
  'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago', 'Mountain Standard Time': 'America/Denver', 'Pacific Standard Time': 'America/Los_Angeles',
  'Tokyo Standard Time': 'Asia/Tokyo', 'China Standard Time': 'Asia/Shanghai', 'AUS Eastern Standard Time': 'Australia/Sydney', UTC: 'UTC',
};
const validZone = (z) => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return true; } catch { return false; } };

export const isOwn = (address) => settings.ownAddresses.some((a) => a.toLowerCase() === address.toLowerCase());

export function wallParts(date, zone = TZ) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(date)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, utc: Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) };
}
// Clock time in a zone -> instant. The second pass settles days when clocks change.
export function wallToDate(day, time = '00:00', zone = TZ) {
  const want = Date.parse(`${day}T${time}:00Z`);
  let t = want - (wallParts(want, zone).utc - want);
  t = want - (wallParts(t, zone).utc - t);
  return new Date(t);
}

export const addDays = (day, n) => new Date(Date.parse(`${day}T12:00Z`) + n * DAY).toISOString().slice(0, 10);
export const addMonths = (month, n) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
// What is read from every calendar: twelve months from this one, with the full weeks at both ends.
export function yearWindow(now = Date.now()) {
  const month = wallParts(now).day.slice(0, 7);
  return { from: wallToDate(addDays(`${month}-01`, -6)).toISOString(), to: wallToDate(addDays(`${addMonths(month, 12)}-01`, 6)).toISOString() };
}

const two = (n) => String(n).padStart(2, '0');
function toIso(t, tzid) {
  const day = `${t.year}-${two(t.month)}-${two(t.day)}`;
  if (t.isDate) return wallToDate(day).toISOString();
  if (t.zone === ICAL.Timezone.utcTimezone) return t.toJSDate().toISOString();
  const name = WINDOWS[tzid] || tzid;
  if (name && validZone(name)) return wallToDate(day, `${two(t.hour)}:${two(t.minute)}`, name).toISOString();
  if (t.zone?.component) return new Date(t.toUnixTime() * 1000).toISOString();
  return wallToDate(day, `${two(t.hour)}:${two(t.minute)}`).toISOString();
}

// ICS text -> flat list of dated events. Key = UID, plus the original date for repeats.
export function readIcs(text, now = new Date()) {
  const root = new ICAL.Component(ICAL.parse(text));
  const method = String(root.getFirstPropertyValue('method') || 'PUBLISH').toUpperCase();
  for (const z of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(z);
  const [from, to] = Object.values(yearWindow(now)).map(Date.parse);
  const events = [], series = [];

  const base = (c) => {
    const org = c.getFirstProperty('organizer');
    return {
      uid: String(c.getFirstPropertyValue('uid') || ''),
      title: String(c.getFirstPropertyValue('summary') || '(no title)'),
      location: String(c.getFirstPropertyValue('location') || ''),
      organizer: org ? String(org.getFirstValue()).replace(/^mailto:/i, '').toLowerCase() : '',
      attendees: c.getAllProperties('attendee').map((a) => String(a.getFirstValue()).replace(/^mailto:/i, '').toLowerCase()),
      busy: String(c.getFirstPropertyValue('x-microsoft-cdo-busystatus') || '').toUpperCase(),
      organizerName: String(org?.getParameter('cn') || ''),
      seq: Number(c.getFirstPropertyValue('sequence') || 0),
      stamp: c.getFirstPropertyValue('dtstamp') ? toIso(c.getFirstPropertyValue('dtstamp')) : '',
      cancelled: method === 'CANCEL' || String(c.getFirstPropertyValue('status') || '').toUpperCase() === 'CANCELLED',
    };
  };
  for (const c of root.getAllSubcomponents('vevent')) {
    const b = base(c);
    const startProp = c.getFirstProperty('dtstart');
    if (!b.uid || !startProp) continue;
    const ev = new ICAL.Event(c);
    const tzid = startProp.getParameter('tzid');
    const endTz = c.getFirstProperty('dtend')?.getParameter('tzid') || tzid;
    const at = (start, end, key) => ({ ...b, key, start: toIso(start, tzid), end: toIso(end, endTz), allDay: start.isDate });
    const rid = c.getFirstProperty('recurrence-id');
    if (rid) { events.push({ ...at(ev.startDate, ev.endDate, `${b.uid}|${toIso(rid.getFirstValue(), rid.getParameter('tzid'))}`), exception: true }); continue; }
    if (!ev.isRecurring()) { events.push(at(ev.startDate, ev.endDate, b.uid)); continue; }
    series.push({ uid: b.uid, seq: b.seq, stamp: b.stamp, organizer: b.organizer, cancelled: b.cancelled });
    const it = ev.iterator();
    for (let i = 0, t; i < 5000 && (t = it.next()); i++) {
      const start = Date.parse(toIso(t, tzid));
      if (start > to) break;
      if (start < from) continue;
      const end = t.clone(); end.addDuration(ev.duration);
      events.push(at(t, end, `${b.uid}|${new Date(start).toISOString()}`));
    }
  }
  // A moved single date replaces the one the rule produced.
  const moved = new Set(events.filter((e) => e.exception).map((e) => e.key));
  return { method, series, events: events.filter((e) => e.exception || !moved.has(e.key)) };
}

const newer = (a, b) => a.seq > b.seq || (a.seq === b.seq && a.stamp > b.stamp);
const words = (s) => new Set(s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').match(/[a-z0-9]{4,}/g) || []);
const sharesWord = (a, b) => [...words(a)].some((w) => [...words(b)].some((x) => x.includes(w) || w.includes(x)));
// Short words count only alone: "race" is not in "terrace", "camp" is not in "campaign". Long ones also inside German compounds.
const hasWord = (title, list) => list.some((w) => (w.length > 4 ? title.toLowerCase().includes(w) : new RegExp(`\\b${w}s?\\b`, 'i').test(title)));
const kindByWords = (title) => (hasWord(title, settings.competitionWords) ? 'competition' : hasWord(title, settings.campWords) ? 'camp'
  : /recovery|regeneration/i.test(title) ? 'recovery' : hasWord(title, settings.protectedWords) ? 'training' : 'meeting');
// Her own answer about a title (setup.mjs) counts more than the word lists.
export function kindOf(title) {
  const said = settings.titles?.[title.toLowerCase()];
  const kind = kindByWords(title);
  return said === false ? 'meeting' : said && kind === 'meeting' ? 'training' : kind;
}
export const isProtected = (title) => kindOf(title) !== 'meeting';
export const byStart = (a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
export const live = (cal) => Object.values(cal.events).filter((e) => e.status !== 'cancelled').sort(byStart);
export const isRepeating = (e) => Boolean(e.series) || e.keys.some((k) => k.includes('|'));

// Applies one ICS file to the calendar. Nothing is ever deleted: cancelled events stay, marked.
export function applyIcs(cal, text, { origin, source = null, now = new Date() }) {
  const changes = [];
  const { method, events, series } = readIcs(text, now);
  if (!['PUBLISH', 'REQUEST', 'CANCEL'].includes(method)) return changes;
  const byKey = (key) => Object.values(cal.events).find((e) => e.keys.includes(key));

  function update(old, inc) {
    if (source && !old.sources.includes(source)) old.sources.push(source);
    if (origin !== 'google' && old.organizer && inc.organizer !== old.organizer) return changes.push({ type: 'ignored', id: old.id });
    if (!newer(inc, old)) return changes.push({ type: 'same', id: old.id });
    const before = { start: old.start, end: old.end, location: old.location, status: old.status };
    Object.assign(old, { seq: inc.seq, stamp: inc.stamp });
    if (inc.cancelled) { old.status = 'cancelled'; return changes.push({ type: before.status === 'cancelled' ? 'same' : 'cancelled', id: old.id, before }); }
    const timeMoved = before.start !== inc.start || before.end !== inc.end;
    const placeMoved = before.location !== inc.location;
    Object.assign(old, { start: inc.start, end: inc.end, allDay: inc.allDay, location: inc.location, ...(old.typedByHand ? {} : { title: inc.title }) });
    // A yes to the old time is not a yes to the new one.
    if (timeMoved || before.status === 'cancelled') old.status = origin === 'google' ? 'confirmed' : 'tentative';
    changes.push({ type: timeMoved || before.status === 'cancelled' ? 'moved' : placeMoved ? 'place' : 'same', id: old.id, before, placeMoved });
  }

  // CANCEL for a whole series often has no rule in it: cancel every date of that UID.
  if (method === 'CANCEL') {
    for (const inc of events.filter((e) => !e.exception)) {
      if (byKey(inc.key)) continue;
      for (const old of Object.values(cal.events).filter((e) => e.keys.some((k) => k.startsWith(`${inc.uid}|`)))) update(old, inc);
    }
  }
  for (const inc of events) {
    const old = byKey(inc.key);
    if (old) { update(old, inc); continue; }
    if (inc.cancelled) continue;
    // She may have copied this one by hand: same start and a shared word in the title.
    const twin = origin !== 'google' && live(cal).find((e) => e.origin === 'google' && !e.typedByHand && !e.organizer && e.start === inc.start && sharesWord(e.title, inc.title));
    if (twin) {
      Object.assign(twin, { typedByHand: true, seq: inc.seq, stamp: inc.stamp, organizer: inc.organizer, organizerName: inc.organizerName, location: twin.location || inc.location, end: inc.end });
      twin.keys.push(inc.key);
      if (source) twin.sources.push(source);
      changes.push({ type: 'linked', id: twin.id });
      continue;
    }
    const id = (cal.nextId = (cal.nextId || 0) + 1).toString(36);
    const { key, uid, cancelled, exception, ...rest } = inc;
    cal.events[id] = { ...rest, id, keys: [key], origin, sources: source ? [source] : [], status: method === 'REQUEST' && origin !== 'google' ? 'tentative' : 'confirmed' };
    changes.push({ type: 'added', id });
  }
  // A changed series drops dates it no longer contains.
  for (const s of series) {
    const keep = new Set(events.map((e) => e.key));
    for (const old of live(cal)) {
      if (old.start < now.toISOString() || !old.keys.some((k) => k.startsWith(`${s.uid}|`)) || old.keys.some((k) => keep.has(k))) continue;
      if (!newer(s, old) || (old.organizer && s.organizer !== old.organizer)) continue;
      const before = { status: old.status };
      old.status = 'cancelled';
      changes.push({ type: 'cancelled', id: old.id, before });
    }
  }
  return changes;
}

export function conflictsOf(cal, e) {
  if (e.allDay || e.status === 'cancelled') return [];
  return Object.values(cal.events).filter((o) => o.status !== 'cancelled' && o.id !== e.id && !o.allDay && o.start < e.end && e.start < o.end).sort(byStart).map((o) => ({ ...o, protected: isProtected(o.title) }));
}

// What else is on the day of a possible time, for the comparison page.
export function dayAround(cal, e, start) {
  const { day } = wallParts(start);
  return live(cal).filter((o) => o.id !== e.id && wallParts(o.start).day <= day && wallParts(Date.parse(o.end) - 1).day >= day)
    .map((o) => ({ ...o, protected: isProtected(o.title) }));
}

// Two free times on different working days, clear of everything in the calendar.
// `suits` is what she usually prefers (memory.mjs). If too few times suit her, the plain ones fill up.
export function freeSlots(cal, e, now = new Date(), suits = null) {
  const length = Date.parse(e.end) - Date.parse(e.start);
  // A time she has already offered to someone else is taken until that meeting moves.
  const offered = live(cal).filter((o) => o.id !== e.id && o.status === 'tentative' && o.asked?.instead === o.start).map((o) => o.asked);
  const busy = [...live(cal).filter((o) => o.id !== e.id), ...offered];
  const first = wallParts(now.getTime() + DAY).day;
  const slots = [];
  for (let i = 0; i < 14 && slots.length < 2; i++) {
    const day = new Date(Date.parse(`${first}T12:00Z`) + i * DAY).toISOString().slice(0, 10);
    if ([0, 6].includes(new Date(`${day}T12:00Z`).getUTCDay())) continue;
    const close = wallToDate(day, settings.meetingHours.to).getTime();
    for (let t = wallToDate(day, settings.meetingHours.from).getTime(); t + length <= close; t += 30 * MIN) {
      const free = busy.every((o) => {
        const gap = o.allDay ? 0 : settings.bufferMinutes * MIN;
        return t >= Date.parse(o.end) + gap || t + length <= Date.parse(o.start) - gap;
      });
      if (free && new Date(t).toISOString() !== e.start && (!suits || suits(new Date(t).toISOString()))) { slots.push({ start: new Date(t).toISOString(), end: new Date(t + length).toISOString() }); break; }
    }
  }
  if (suits && slots.length < 2) {
    const days = slots.map((s) => wallParts(s.start).day);
    slots.push(...freeSlots(cal, e, now).filter((s) => !days.includes(wallParts(s.start).day)).slice(0, 2 - slots.length));
  }
  return slots;
}

export const fmtDay = (iso, locale = 'en-GB', long = false) => new Intl.DateTimeFormat(locale, { timeZone: TZ, weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short' }).format(new Date(iso));
export const fmtTime = (iso) => wallParts(iso).time;
export function fmtWhen(e) {
  if (!e.allDay) return `${fmtDay(e.start)}, ${fmtTime(e.start)}–${fmtTime(e.end)}`;
  const last = new Date(Date.parse(e.end) - 12 * 60 * MIN).toISOString();
  return fmtDay(e.start) === fmtDay(last) ? fmtDay(e.start) : `${fmtDay(e.start)} – ${fmtDay(last)}`;
}

// Events read directly from a connected calendar. That calendar is right about
// its own events, so the latest change wins, and what is gone there counts as cancelled.
export function applyEvents(cal, found, { origin, window }) {
  const changes = [];
  const all = () => Object.values(cal.events);
  for (const inc of found) {
    const { key, remoteId, cancelled, declined, status, ...rest } = inc;
    let old = all().find((e) => e.remote?.[origin] === remoteId || e.keys.includes(key));
    // Outlook gives each date of a series its own id, so match those by time and title.
    if (!old) old = all().find((e) => e.status !== 'cancelled' && !e.remote?.[origin] && e.start === inc.start && (e.title === inc.title
      || (origin === 'microsoft' && e.origin === 'google' && !e.organizer && sharesWord(e.title, inc.title))));
    if (!old) {
      if (cancelled) continue;
      const id = (cal.nextId = (cal.nextId || 0) + 1).toString(36);
      cal.events[id] = { ...rest, id, keys: [key], origin, sources: [], status, remote: { [origin]: remoteId }, ...(inc.content ? { feedContent: inc.content } : { feedStamp: inc.stamp }) };
      delete cal.events[id].content;
      changes.push({ type: 'added', id });
      continue;
    }
    const firstTime = !old.remote?.[origin];
    old.remote = { ...old.remote, [origin]: remoteId };
    if (!old.keys.includes(key)) old.keys.push(key);
    if (origin === 'microsoft' && old.origin === 'google' && firstTime) {
      // Typed by hand, or the same invitation in both accounts.
      if (!old.organizer) Object.assign(old, { typedByHand: true, organizer: inc.organizer, organizerName: inc.organizerName, attendees: inc.attendees });
      changes.push({ type: 'linked', id: old.id });
    }
    // Google follows the federation for shared events, not the other way round.
    if (origin === 'google' && (old.origin === 'microsoft' || old.typedByHand)) continue;
    if (inc.content) {
      // A published link has no reliable change time and can lag behind the emails:
      // act only when the link itself shows something new, and never go back to an older version.
      const known = old.feedContent;
      old.feedContent = inc.content;
      if (known === inc.content || inc.seq < old.seq) continue;
    } else {
      if (old.feedStamp && inc.stamp <= old.feedStamp) continue;
      old.feedStamp = inc.stamp;
    }
    const before = { start: old.start, end: old.end, location: old.location, status: old.status };
    if (cancelled) { old.status = 'cancelled'; if (before.status !== 'cancelled') changes.push({ type: 'cancelled', id: old.id, before }); continue; }
    const moved = before.start !== inc.start || before.end !== inc.end;
    Object.assign(old, { start: inc.start, end: inc.end, allDay: inc.allDay, location: inc.location, ...(old.typedByHand ? {} : { title: inc.title }) });
    if (!old.typedByHand && (moved || status === 'confirmed' || before.status === 'cancelled')) old.status = status;
    const placeMoved = before.location !== inc.location;
    if (moved || placeMoved) changes.push({ type: moved ? 'moved' : 'place', id: old.id, before, placeMoved });
  }
  const ids = new Set(found.map((e) => e.remoteId));
  for (const e of all()) {
    if (e.status === 'cancelled' || !e.remote?.[origin] || ids.has(e.remote[origin]) || e.end <= window.from || e.start >= window.to) continue;
    if (origin === 'google' && e.origin === 'microsoft') continue;
    const before = { status: e.status };
    e.status = 'cancelled';
    changes.push({ type: 'cancelled', id: e.id, before });
  }
  return changes;
}
