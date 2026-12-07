import crypto from 'node:crypto';
import { refreshInvites } from './invites.mjs';
import { statusOf } from './status.mjs';

// Drafts and choices. Nothing is sent from here: she answers in Gmail or Outlook,
// and status.mjs notices the answer there.
export function propose(store, { threadId, to, subject, body }) {
  const open = Object.values(store.data.actions).find((a) => a.kind === 'reply' && a.threadId === threadId && a.status === 'pending');
  if (open) { Object.assign(open, { to, body, version: open.version + 1 }); return open; }
  const id = crypto.randomBytes(5).toString('hex');
  const action = { id, version: 1, kind: 'reply', threadId, to, subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`, body, status: 'pending' };
  store.data.actions[id] = action;
  return action;
}

export function edit(store, id, body) {
  const a = store.data.actions[id];
  if (!a || a.kind !== 'reply' || a.status !== 'pending' || !body.trim()) return null;
  a.body = body.trim().slice(0, 3000);
  a.version += 1;
  store.save();
  return a;
}

function check(a, version) {
  if (!a) return { ok: false, message: 'This draft no longer exists.' };
  if (a.status !== 'pending') return { ok: false, message: `Already closed: ${statusOf(a).text}.` };
  if (a.version !== Number(version)) return { ok: false, stale: true, message: 'This has changed. Check the newest version first.' };
  return null;
}

export function dismiss(store, id, version, via) {
  const a = store.data.actions[id];
  const no = check(a, version);
  if (no) return no;
  a.status = 'dismissed';
  if (a.kind === 'invite') { store.data.cal.events[a.eventId].asked = null; refreshInvites(store); } // the time she had picked is free again
  store.data.log.push({ at: new Date().toISOString(), via, choice: 'dismiss', actionId: id, version: a.version, to: a.to, subject: a.subject });
  store.save();
  return { ok: true, message: 'Dismissed.' };
}

// She picks a time for an invitation: 'o0', 'o1', … is its position. This is not an answer.
// It only keeps the time from being offered to somebody else.
export function pick(store, id, version, choice) {
  const a = store.data.actions[id];
  const no = check(a, version);
  if (no) return no;
  const option = a.kind === 'invite' && /^o\d$/.test(choice) ? a.options[Number(choice.slice(1))] : null;
  if (!option) return { ok: false, message: 'Unknown choice.' };
  if (option.start < new Date().toISOString()) return { ok: false, message: 'That time has passed.' };
  const e = store.data.cal.events[a.eventId];
  e.asked = option.response === 'counter' ? { start: option.start, end: option.end, instead: e.start } : null;
  refreshInvites(store);
  store.save();
  return { ok: true, option, message: option.response === 'counter' ? `${option.label} is kept free. Not answered yet.` : 'Not answered yet. Accept it in your calendar or email.' };
}

// The time she picked, as long as the meeting has not moved since.
export function pickedTime(store, a) {
  const e = store.data.cal?.events[a.eventId];
  return e?.asked && e.asked.instead === e.start ? e.asked : null;
}

// What the status line of a conversation or an event is about: the open action, or the latest one.
export const actionFor = (store, threadId) => pendingFor(store, threadId) || Object.values(store.data.actions).findLast((a) => a.threadId === threadId);
export function inviteOf(store, eventId) {
  const all = Object.values(store.data.actions).filter((a) => a.kind === 'invite' && a.eventId === eventId);
  return all.find((a) => a.status === 'pending') || all.at(-1);
}

export function pendingFor(store, threadId) {
  const open = Object.values(store.data.actions).filter((a) => a.threadId === threadId && a.status === 'pending');
  return open.find((a) => a.kind === 'invite') || open[0];
}

// Open = somebody still has to act, and no answer has been given yet.
export const isOpen = (store, item) => item.priority !== 'none'
  && Boolean(pendingFor(store, item.threadId) || !Object.values(store.data.actions).some((a) => a.threadId === item.threadId));
