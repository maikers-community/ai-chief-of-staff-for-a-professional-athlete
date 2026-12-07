// What the home screen, the calendar page and the bot show first. Returns data, no HTML.
// The sentences are fixed and filled with data. No model writes them.
import { isOpen, pendingFor, pickedTime } from './actions.mjs';
import { briefState, canBrief } from './brief.mjs';
import { conflictsOf, dayAround, fmtDay, fmtTime, isProtected, live, settings, wallParts } from './calendar.mjs';
import { statusOf } from './status.mjs';
import { ranked } from './triage.mjs';

const MIN = 60_000;
const DAY = 1440 * MIN;
const PLACE_DAYS = 2; // a changed place stays in the sentence this long
const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const count = (n) => NUMBERS[n] || String(n);

export const nameOf = (from) => String(from).replace(/<.*>/, '').replace(/"/g, '').trim() || String(from).replace(/[<>]/g, '');
export const freeTimes = (n) => (n ? `${count(n)} other ${n === 1 ? 'time is' : 'times are'} free.` : 'No other time is free in the next two weeks.');
const addDays = (day, n) => new Date(Date.parse(`${day}T12:00Z`) + n * DAY).toISOString().slice(0, 10);
const noon = (day) => `${day}T12:00:00Z`;

// today, tomorrow, Thursday, then Thu 17 Dec.
export function dayWord(day, now = Date.now()) {
  const today = wallParts(now).day;
  if (day === today) return 'today';
  if (day === addDays(today, 1)) return 'tomorrow';
  return day > today && day < addDays(today, 7) ? new Date(noon(day)).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' }) : fmtDay(noon(day));
}

export const kindOf = (title) => (/recovery|regeneration/i.test(title) ? 'recovery' : isProtected(title) ? 'training' : 'meeting');
const short = (e) => ({ id: e.id, title: e.title, start: e.start, end: e.end, allDay: Boolean(e.allDay), location: e.location || '', kind: kindOf(e.title) });

// ready, outdated (new emails or a change since), missing (not prepared yet), empty (no emails), or null: not a meeting.
export function briefStatus(store, e) {
  if (!canBrief(e)) return null;
  const { mails, fresh } = briefState(store, e);
  if (!mails.length) return 'empty';
  return fresh ? 'ready' : e.brief ? 'outdated' : 'missing';
}

// Her own goal, or the first suggestion with its source. null if there is neither.
export function goalOf(e) {
  if (e.goal) return { own: true, text: e.goal };
  const p = e.brief?.points.find((x) => x.section === 'goal');
  return p ? { own: false, text: p.text, emailId: p.emailId, quote: p.quote } : null;
}

function eventOf(store, e, now) {
  const a = Object.values(store.data.actions).filter((x) => x.kind === 'invite' && x.eventId === e.id);
  const action = a.find((x) => x.status === 'pending') || a.at(-1);
  return {
    ...short(e), status: e.status, past: Date.parse(e.end) <= now, clash: conflictsOf(store.data.cal, e).map(short),
    brief: briefStatus(store, e), actionId: action?.id || null, answer: action ? statusOf(action) : null,
  };
}

const onDay = (e, day) => wallParts(e.start).day <= day && wallParts(Date.parse(e.end) - 1).day >= day;

// One day from top to bottom: events, and free stretches of an hour or more between them.
export function dayOf(store, now = Date.now(), day = wallParts(now).day) {
  const events = store.data.cal ? live(store.data.cal).filter((e) => onDay(e, day)).map((e) => eventOf(store, e, now)) : [];
  const steps = [];
  let end = null;
  for (const e of events.filter((x) => !x.allDay)) {
    if (end && Date.parse(e.start) - Date.parse(end) >= 60 * MIN) steps.push({ type: 'free', start: end, end: e.start, past: Date.parse(e.start) <= now });
    steps.push({ type: 'event', ...e });
    if (!end || e.end > end) end = e.end;
  }
  for (const s of steps) s.now = Date.parse(s.start) <= now && now < Date.parse(s.end);
  return { day, allDay: events.filter((x) => x.allDay), steps };
}

// The next days, with cancelled events, for the calendar page.
export function daysOf(store, now = Date.now(), length = 5) {
  const all = Object.values(store.data.cal?.events || {}).sort((a, b) => a.start.localeCompare(b.start));
  return Array.from({ length }, (_, i) => {
    const day = addDays(wallParts(now).day, i);
    const events = all.filter((e) => onDay(e, day)).map((e) => eventOf(store, e, now));
    return { day, events, overlaps: events.some((e) => e.clash.length) };
  });
}

// Everything the comparison needs: both events, how long they overlap, and the free times with their days.
export function overlapOf(store, a, now = Date.now()) {
  const { cal } = store.data;
  const e = cal.events[a.eventId];
  const clashes = conflictsOf(cal, e);
  if (!clashes.length) return null;
  const main = clashes.find((c) => c.protected) || clashes[0];
  const start = e.start > main.start ? e.start : main.start;
  const end = e.end < main.end ? e.end : main.end;
  const around = (at) => dayAround(cal, e, at).map(short);
  const picked = pickedTime(store, a);
  return {
    actionId: a.id, version: a.version, meeting: short(e), organizer: e.organizerName || e.organizer, with: short(main), clashes: clashes.map(short),
    start, end, minutes: (Date.parse(end) - Date.parse(start)) / MIN, around: around(e.start), status: statusOf(a),
    free: a.options.flatMap((o, i) => (o.response === 'counter' && Date.parse(o.start) > now
      ? [{ choice: `o${i}`, start: o.start, end: o.end, body: o.body, picked: o.start === picked?.start, around: around(o.start) }] : [])),
  };
}

// Everything that waits for her, the most important first. An invitation can come from a calendar without an email.
export function decisions(store, now = Date.now()) {
  const { actions, cal, items } = store.data;
  const future = (a) => a.kind !== 'invite' || Date.parse(cal.events[a.eventId].end) > now;
  const mails = ranked(store).filter((i) => i.owner === 'athlete' && isOpen(store, i)).map((item) => ({ item, action: pendingFor(store, item.threadId) || null })).filter((d) => !d.action || future(d.action));
  const extra = Object.values(actions).filter((a) => a.kind === 'invite' && a.status === 'pending' && !items[a.threadId] && future(a)).map((action) => ({ item: null, action }));
  const all = [...mails, ...extra].map(({ item, action }) => {
    const event = action?.kind === 'invite' ? cal.events[action.eventId] : null;
    return {
      key: action?.id || item.sources[0], actionId: action?.id || null, emailId: event?.sources.at(-1) || item?.sources[0] || null, eventId: event?.id || null,
      who: event ? event.organizerName || event.organizer : nameOf(item.from), what: event ? event.title : item.ask || item.summary,
      ask: item?.ask || null, summary: item?.summary || '', deadline: item?.deadline || null, suspicious: Boolean(item?.suspicious), reply: action?.kind === 'reply',
      overlap: event ? conflictsOf(cal, event).length > 0 : false, start: event?.start || null,
    };
  });
  // The same order as the sentence: the earliest overlap, then the earliest deadline, then the rest as ranked.
  const group = (d) => (d.overlap ? 0 : d.deadline && !d.suspicious ? 1 : d.suspicious ? 3 : 2);
  return all.sort((a, b) => group(a) - group(b) || (group(a) === 0 ? a.start.localeCompare(b.start) : group(a) === 1 ? a.deadline.localeCompare(b.deadline) : 0));
}

// A sentence as parts: plain strings, and { text, fact: true, … } for the words that can be read alone.
const fact = (text, more) => ({ text, fact: true, ...more });
const sentence = (kind, parts, more = {}) => ({ kind, text: parts.map((p) => p.text ?? p).join(''), parts: parts.map((p) => (typeof p === 'string' ? { text: p } : p)), ...more });
const upper = (s) => s[0].toUpperCase() + s.slice(1);

// What one matter is about. Also the first line of its card in Telegram.
export function matter(store, d, now = Date.now()) {
  const e = d.eventId && store.data.cal.events[d.eventId];
  if (e) {
    const word = dayWord(wallParts(e.start).day, now);
    const title = fact(e.title, { icon: 'meeting', opens: d.key, ...(d.overlap && { clash: true }) });
    if (!d.overlap) return [fact(d.who), ' invites you to ', title, /^t/.test(word) ? ` ${word}.` : ` on ${word}.`];
    const { with: other } = overlapOf(store, store.data.actions[d.actionId], now);
    const near = !word.includes(' ');
    return [...(near ? [`${upper(word)}'s `] : []), title, ...(near ? [] : [` on ${word}`]), ' overlaps with ', fact(other.title, { icon: other.kind }), '.'];
  }
  const who = fact(d.who, { icon: 'email', opens: d.key });
  if (d.suspicious) return ['An email from ', who, ' looks suspicious.'];
  if (d.deadline) return [who, d.deadline < wallParts(now).day ? ' needed ' : ' needs ', d.ask ? fact(d.ask) : 'an answer', ' by ', fact(dayWord(d.deadline, now)), '.'];
  if (d.ask) return [who, ' asks for ', fact(d.ask), '.'];
  return d.reply ? [who, ' waits for your answer.'] : ['An email from ', who, ' needs a look.'];
}

export function summaryOf(store, now = Date.now()) {
  const open = decisions(store, now);
  const [first] = open;
  if (first?.overlap) {
    const clash = overlapOf(store, store.data.actions[first.actionId], now);
    const free = freeTimes(clash.free.length);
    const words = clash.free.length ? free.match(/^\w+ other times?/)[0] : '';
    return sentence('overlap', [...matter(store, first, now), ' ', ...(words ? [fact(words), free.slice(words.length)] : [free])], { key: first.key });
  }
  const moved = (store.data.cal ? live(store.data.cal) : []).find((e) => e.placeChange && Date.parse(e.end) > now && now - Date.parse(e.placeChange.at) < PLACE_DAYS * DAY);
  if (moved && settings.whereaboutsReminder) return sentence('place', [fact(moved.title, { icon: kindOf(moved.title), opensEvent: moved.id }), ' moved to ', fact(moved.location || 'an unknown place'), '. Check your ', fact('whereabouts'), '.'], { eventId: moved.id });
  // A suspicious email never leads the day.
  if (first && !first.suspicious) {
    if (!first.deadline) return sentence('request', [...matter(store, first, now), ' No deadline.'], { key: first.key });
    const rest = open.slice(1).filter((d) => !d.suspicious);
    const wait = rest.every((d) => !d.deadline || d.deadline > first.deadline);
    const more = rest.length ? [` ${count(rest.length)} more ${wait ? 'can wait' : rest.length === 1 ? 'is open' : 'are open'}.`] : [];
    return sentence('deadline', [...matter(store, first, now), ...more], { key: first.key });
  }
  const steps = dayOf(store, now).steps.filter((s) => s.type === 'event' && !s.past);
  const training = steps.find((s) => s.kind === 'training');
  const from = training ? training.end : new Date(now).toISOString();
  const busy = steps.some((s) => s !== training && s.start <= from && s.end > from);
  const next = steps.find((s) => s.start > from);
  const free = busy || (!training && !next) ? [] : [training ? ' After ' : ' You are free', ...(training ? [fact(training.title, { icon: 'training' }), ', you are free'] : []), ...(next ? [' until ', fact(fmtTime(next.start))] : [' for the rest of the day']), '.'];
  return sentence('nothing', [fact('Nothing needs you'), ' today.', ...free]);
}

// The home screen in one call. `also` leaves out what the sentence already says: three matters at most in all.
export function homeOf(store, now = Date.now()) {
  const summary = summaryOf(store, now);
  const open = decisions(store, now);
  const rest = open.filter((d) => d.key !== summary.key);
  const also = rest.slice(0, summary.key ? 2 : 3);
  return {
    summary, overlap: summary.kind === 'overlap' ? overlapOf(store, store.data.actions[summary.key], now) : null,
    also, more: rest.length - also.length, day: dayOf(store, now),
  };
}
