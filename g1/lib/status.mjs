// Has she answered? Read from her own accounts: sent mail and calendar answers.
import { fmtDay, fmtTime, isOwn } from './calendar.mjs';
import { rememberGreeting, rememberMeeting } from './memory.mjs';

const ANSWERS = { ACCEPTED: 'accepted', TENTATIVE: 'tentative', DECLINED: 'declined', accepted: 'accepted', tentativelyAccepted: 'tentative', tentative: 'tentative', declined: 'declined' };
const senders = (s) => String(s).toLowerCase().match(/[^\s<>",;]+@[^\s<>",;]+/g) || [];
const mine = (s) => senders(s).some(isOwn);

// An answer counts only for the time it was given for. After a move she is asked again.
export function setAnswer(store, event, value, app, at = new Date().toISOString()) {
  const answer = ANSWERS[value];
  if (!answer || (event.answer?.start === event.start && event.answer.value === answer)) return false;
  event.answer = { value: answer, app, at, start: event.start };
  event.status = { accepted: 'confirmed', tentative: 'tentative', declined: 'cancelled' }[answer];
  const invites = Object.values(store.data.actions).filter((a) => a.kind === 'invite' && a.eventId === event.id);
  // After an email about it, the calendar answer is the more exact one.
  const a = invites.find((x) => x.status === 'pending') || [invites.at(-1)].find((x) => x?.answer === 'replied');
  if (a) Object.assign(a, { status: 'answered', answer, app, answeredAt: at });
  if (answer === 'accepted') rememberMeeting(store, event, event.start, at);
  return true;
}

const bare = (s) => String(s).toLowerCase().replace(/^(\s*(re|aw|fwd?|wg)\s*:)+/, '').trim();
// "Write in Outlook" starts a new email outside the conversation. It counts if it goes to the right
// person with the same subject, after their last email.
function writtenFor(store, m, a) {
  const { emails, cal } = store.data;
  if (!senders(m.to).includes(String(a.to).toLowerCase()) || bare(m.subject) !== bare(a.subject)) return false;
  const event = cal.events[a.eventId];
  const threads = new Set([a.threadId, ...(event?.sources || []).map((id) => emails[id]?.threadId)]);
  return Object.values(emails).every((x) => !threads.has(x.threadId) || mine(x.from) || x.date <= m.date);
}

// Outlook removes a declined meeting from the calendar, so the answer is taken from the mail it sends.
export function readSentAnswers(store) {
  const { emails, cal, actions } = store.data;
  for (const m of Object.values(emails).filter((x) => !x.checkedForAnswer).sort((a, b) => a.date.localeCompare(b.date))) {
    m.checkedForAnswer = true;
    if (!mine(m.from)) continue;
    rememberGreeting(store, m);
    const ics = (m.ics || '').replace(/\r?\n[ \t]/g, '');
    if (/^METHOD:REPLY/m.test(ics)) {
      const uid = ics.match(/^UID:(.+?)\r?$/m)?.[1];
      const said = ics.match(/PARTSTAT=([A-Z-]+)/)?.[1];
      const seq = Number(ics.match(/^SEQUENCE:(\d+)/m)?.[1] || 0);
      for (const e of Object.values(cal.events)) if (uid && seq >= (e.seq || 0) && e.keys.some((k) => k === uid)) setAnswer(store, e, said, m.open?.app, m.date);
    }
    // A normal reply: she wrote to the other side after the email the draft was for.
    const toOthers = senders(m.to).some((a) => !isOwn(a));
    const later = Object.values(emails).some((x) => x.threadId === m.threadId && x.date > m.date && !mine(x.from));
    // For an invitation this is an email such as "could we meet on Tuesday instead?".
    const about = (a) => (a.kind === 'reply' ? a.threadId === m.threadId : !ics && cal.events[a.eventId]?.sources.some((id) => emails[id]?.threadId === m.threadId));
    for (const a of Object.values(actions)) if (a.status === 'pending' && ((toOthers && !later && about(a)) || (!ics && writtenFor(store, m, a)))) {
      Object.assign(a, { status: 'answered', answer: 'replied', app: m.open?.app, answeredAt: m.date });
      const e = cal?.events[a.eventId];
      if (e?.asked && e.asked.instead === e.start) rememberMeeting(store, e, e.asked.start, m.date); // the time she offered
    }
  }
}

// One short line for the bot and the website.
export function statusOf(action) {
  if (action.status === 'pending') return { state: 'waiting', text: 'Not answered yet' };
  const when = action.answeredAt ? `, ${fmtDay(action.answeredAt)} ${fmtTime(action.answeredAt)}` : '';
  const where = action.app ? ` in ${action.app}` : '';
  if (action.status === 'answered') return { state: action.answer, text: `${{ accepted: 'Accepted', tentative: 'Answered "maybe"', declined: 'Declined', replied: 'Replied' }[action.answer]}${where}${when}` };
  return { state: 'closed', text: { dismissed: 'Dismissed', sent: 'Approved here, never sent' }[action.status] || 'No longer needed' };
}
