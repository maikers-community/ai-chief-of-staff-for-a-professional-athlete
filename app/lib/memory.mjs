// What the assistant has learned from her own choices. Counted by fixed rules, no model.
// Only three things are kept: when she agreed to meet, how long after training, and how she greets people.
// No health data, no email text. She can switch off or delete each one.
import { isOwn, kindOf, live, settings, wallParts, wallToDate } from './calendar.mjs';

const MIN = 60_000;
const LATEST = 12; // old habits fade: only the latest choices count
const ENOUGH = 5; // fewer choices than this prove nothing
const SHARE = 0.8;
const HARD_DAY = 240; // minutes of training
const GAPS = [120, 90, 60];

const EMPTY = { meetings: [], greetings: [], off: [] };
export const memoryOf = (store) => (store.data.memory ||= structuredClone(EMPTY));

const isTraining = (e) => !e.allDay && kindOf(e.title) === 'training';
const minutes = (e) => (Date.parse(e.end) - Date.parse(e.start)) / MIN;

// How a time sits in her training day.
export function around(cal, start) {
  const { day } = wallParts(start);
  const training = live(cal).filter((e) => isTraining(e) && wallParts(e.start).day === day);
  const before = training.map((e) => Date.parse(e.end)).filter((t) => t <= Date.parse(start));
  return { load: training.reduce((n, e) => n + minutes(e), 0), gap: before.length ? (Date.parse(start) - Math.max(...before)) / MIN : null };
}

// One entry per meeting. A later answer replaces the earlier one.
export function rememberMeeting(store, e, start, at = new Date().toISOString()) {
  const m = memoryOf(store);
  m.meetings = [...m.meetings.filter((x) => x.eventId !== e.id), { eventId: e.id, title: e.title, start, at, ...around(store.data.cal, start) }];
  store.save();
}

const GREETING = /^(hi|hello|hey|dear|hallo|liebe[rs]?|guten (?:tag|morgen)|sehr geehrte[rs]?|servus|moin)\b[^\n]{0,40}$/i;
export function rememberGreeting(store, email) {
  const to = (String(email.to).toLowerCase().match(/[^\s<>",;]+@[^\s<>",;]+/g) || []).filter((a) => !isOwn(a));
  const line = String(email.text).split('\n').map((l) => l.trim()).find(Boolean) || '';
  if (to.length !== 1 || !GREETING.test(line) || /^(guten tag|hello)\W*$/i.test(line)) return false; // the drafts start like that, so it is not her choice
  const m = memoryOf(store);
  if (m.greetings.some((g) => g.emailId === email.id)) return false;
  m.greetings.push({ emailId: email.id, to: to[0], line: line.replace(/[,!.]$/, ''), at: email.date });
  store.save();
  return true;
}

const latest = (list) => [...list].sort((a, b) => a.at.localeCompare(b.at)).slice(-LATEST);
const proven = (yes, of, enough = ENOUGH) => of >= enough && yes / of >= SHARE;

// Everything it has learned, each with the choices that prove it.
export function learned(memory) {
  const found = [];
  const meetings = latest(memory.meetings);
  const days = meetings.filter((m) => m.load !== null);
  const easy = days.filter((m) => m.load < HARD_DAY);
  if (proven(easy.length, days.length)) found.push({ id: 'easy-days', text: 'You keep hard training days free of meetings.', effect: 'New times avoid days with four hours of training or more.', yes: easy.length, of: days.length, proof: easy });
  const after = meetings.filter((m) => m.gap !== null);
  const gap = GAPS.find((g) => g > settings.bufferMinutes && proven(after.filter((m) => m.gap >= g).length, after.length));
  if (gap) {
    const yes = after.filter((m) => m.gap >= gap);
    found.push({ id: 'rest', value: gap, text: `You leave at least ${gap} minutes after training.`, effect: `New times start ${gap} minutes after training, not ${settings.bufferMinutes}.`, yes: yes.length, of: after.length, proof: yes });
  }
  for (const to of new Set(memory.greetings.map((g) => g.to))) {
    const all = latest(memory.greetings.filter((g) => g.to === to));
    const { line } = all.at(-1);
    const yes = all.filter((g) => g.line === line);
    if (proven(yes.length, all.length, 3)) found.push({ id: `greeting:${to}`, to, value: line, text: `You write “${line}” to ${to}.`, effect: 'Drafts to this person start the same way.', yes: yes.length, of: all.length, proof: yes });
  }
  return found.map((f) => ({ ...f, on: !memory.off.includes(f.id) }));
}

export function switchMemory(store, id, on) {
  const m = memoryOf(store);
  m.off = on ? m.off.filter((x) => x !== id) : [...new Set([...m.off, id])];
  store.save();
}

// Deletes the choices behind it too, so it has to be learned again from the start.
export function forget(store, id) {
  const m = memoryOf(store);
  if (id === 'easy-days' || id === 'rest') for (const x of m.meetings) { if (id === 'rest') x.gap = null; else x.load = null; }
  else m.greetings = m.greetings.filter((g) => `greeting:${g.to}` !== id);
  m.meetings = m.meetings.filter((x) => x.gap !== null || x.load !== null);
  m.off = m.off.filter((x) => x !== id);
  store.save();
}
export function forgetAll(store) { store.data.memory = structuredClone(EMPTY); store.save(); }

// What freeSlots and the drafts use.
export function habits(memory) {
  const on = memory ? learned(memory).filter((f) => f.on) : [];
  return {
    easyDays: on.some((f) => f.id === 'easy-days'), rest: on.find((f) => f.id === 'rest')?.value || 0,
    greeting: (to) => on.find((f) => f.to === String(to).toLowerCase())?.value || null,
  };
}
export const suits = (cal, h, start) => {
  const { load, gap } = around(cal, start);
  return (!h.easyDays || load < HARD_DAY) && (!h.rest || gap === null || gap >= h.rest);
};

// Twelve invented weeks, to show what longer use brings. Never mixed with her real choices.
export function simulated(now = new Date(), to = 'kader@verband.test') {
  const monday = Date.parse(`${wallParts(now).day}T12:00Z`) - ((new Date(`${wallParts(now).day}T12:00Z`).getUTCDay() + 6) % 7) * 1440 * MIN;
  const day = (week, weekday) => new Date(monday - (week * 7 - weekday) * 1440 * MIN).toISOString().slice(0, 10);
  // weeks ago, weekday (0 = Monday), start, minutes of training that day, end of training
  const rows = [
    [12, 1, '10:30', 270, '10:00', 'Sponsor call'], [11, 2, '11:30', 120, '10:00', 'Team meeting'], [10, 4, '12:00', 120, '10:00', 'Federation call'],
    [9, 0, '11:30', 120, '10:00', 'Photo planning'], [8, 2, '12:00', 120, '10:00', 'Sponsor call'], [7, 4, '11:30', 120, '10:00', 'Interview'],
    [6, 0, '13:00', 120, '10:00', 'Team meeting'], [5, 3, '11:30', 270, '10:00', 'Federation call'], [4, 2, '11:30', 120, '10:00', 'Sponsor call'],
    [3, 4, '12:30', 120, '10:00', 'Contract talk'], [3, 0, '11:30', 120, '10:00', 'Camp planning'], [2, 2, '10:30', 120, '10:00', 'Interview'],
    [1, 4, '11:30', 120, '10:00', 'Federation call'],
  ];
  const clock = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  return {
    simulated: true, off: [],
    meetings: rows.map(([w, d, start, load, end, title], i) => { const at = wallToDate(day(w, d), start).toISOString(); return { eventId: `sim${i}`, title, start: at, at, load, gap: clock(start) - clock(end) }; }),
    greetings: [11, 8, 5, 2].map((w, i) => ({ emailId: `sim-mail${i}`, to, line: 'Hallo Petra', at: wallToDate(day(w, 1), '17:00').toISOString() })),
  };
}
