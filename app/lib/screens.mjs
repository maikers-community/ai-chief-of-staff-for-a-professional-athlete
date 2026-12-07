// Today, Calendar and what opens from them, as HTML. What is shown, and in which order, is decided in home.mjs.
import { actionFor, inviteOf, isOpen, pendingFor, pickedTime } from './actions.mjs';
import { briefState } from './brief.mjs';
import { addDays, conflictsOf, dayAround, fmtDay, fmtTime, fmtWhen, isOwn, isProtected, live, wallParts } from './calendar.mjs';
import { countdownSuggestions, countdownsOf } from './countdown.mjs';
import { briefStatus, dayWord, decisions, freeTimes, goalOf, homeOf, kindOf, monthOf, nameOf, rangeOf, weekOf, yearOf } from './home.mjs';
import { esc } from './html.mjs';
import { readable } from './mail.mjs';
import { NO_LINK, canWrite, openIn } from './links.mjs';
import { statusOf } from './status.mjs';
import { ranked } from './triage.mjs';
import { board, dayLine, drawer, hoursOf, ico, mini, month, notice, opens, peek, period, result, row, rows, section, status } from './ui.mjs';

const DAY = 86_400_000;
const NUMBER = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const count = (n) => NUMBER[n] || String(n);
const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const upper = (s) => s && s[0].toUpperCase() + s.slice(1);

// The kinds of home.mjs, with their own icons for strength training and camps.
export function iconOf({ title }) {
  if (/\b(strength|krafttraining|gym|weights)\b/i.test(title)) return 'strength';
  return { camp: 'place' }[kindOf(title)] || kindOf(title);
}

const noon = (day) => `${day}T12:00:00Z`;
const minutes = (iso) => { const [h, m] = fmtTime(iso).split(':').map(Number); return h * 60 + m; };
// Minutes on one day. Something that began the day before starts at 0.
const spanOn = (e, day) => ({ from: wallParts(e.start).day < day ? 0 : minutes(e.start), to: wallParts(e.end).day > day ? 1440 : minutes(e.end) });
const onDay = (e, day) => wallParts(e.start).day <= day && wallParts(Math.max(Date.parse(e.start), Date.parse(e.end) - 1)).day >= day;
const isLong = (e) => Boolean(e.allDay) || Date.parse(e.end) - Date.parse(e.start) >= DAY;
const times = (e) => (e.allDay ? 'All day' : `${fmtTime(e.start)}–${fmtTime(e.end)}`);
const blockOf = (e, day, kind = iconOf(e)) => ({ ...spanOn(e, day), kind, title: e.title, time: times(e) });

// The part of the event that lies on the training, or on the first other event.
export function overlapSpan(e, clash) {
  const main = clash.find((c) => isProtected(c.title)) || clash[0];
  const start = e.start > main.start ? e.start : main.start, end = e.end < main.end ? e.end : main.end;
  const min = Math.round((Date.parse(end) - Date.parse(start)) / 60_000), h = Math.floor(min / 60), m = min % 60;
  return { start, end, with: main, words: !h ? `${m} min` : m ? `${h} h ${m} min` : h === 1 ? '1 hour' : `${h} hours` };
}

export function createScreens(store, { accounts, demo = false }) {
  const cal = () => store.data.cal || { events: {} };
  const emails = () => store.data.emails;
  const today = () => wallParts(Date.now()).day;
  const hidden = (csrf, a, back) => `<input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="version" value="${a.version}"><input type="hidden" name="back" value="${back}">`;
  const events = () => live(cal());

  // Of two events that overlap, the one that could move: an open invitation, then a federation event, then not training.
  const weight = (e) => (inviteOf(store, e.id)?.status === 'pending' ? 4 : 0) + (e.origin === 'microsoft' || e.typedByHand ? 2 : 0) + (isProtected(e.title) ? 0 : 1);
  const clashOf = (e) => conflictsOf(cal(), e).filter((o) => { const a = weight(e), b = weight(o); return a > b || (a === b && (e.start > o.start || (e.start === o.start && e.id > o.id))); });

  // "Wed" this week, "24 Dec" later.
  const near = (day) => day >= today() && day < addDays(today(), 7);
  const due = (d) => (!d ? '' : d < today() ? `Due ${fmtDay(noon(d)).split(' ').slice(1).join(' ')}` : d === today() ? 'By today' : near(d) ? `By ${fmtDay(noon(d)).slice(0, 3)}` : `By ${fmtDay(noon(d)).split(' ').slice(1).join(' ')}`);
  // "on Thursday", "today"
  const onWord = (d) => (/^to/.test(dayWord(d)) ? dayWord(d) : `on ${dayWord(d)}`);

  // One of decisions() with what its drawer needs.
  const matter = (d) => {
    const a = d.actionId ? store.data.actions[d.actionId] : null, e = d.eventId ? cal().events[d.eventId] : null;
    return { d, a, e, clash: e ? conflictsOf(cal(), e) : [] };
  };
  const ofInvite = (a) => { const e = cal().events[a.eventId]; return { a, e, clash: conflictsOf(cal(), e), d: { key: a.id, who: e.organizerName || e.organizer } }; };
  const idOf = (m) => `m-${m.d.key}`;

  function matterRow(m, link) {
    const what = m.clash.length ? `<span class="row-line text-label over">${esc(m.e.title)} overlaps with ${esc(overlapSpan(m.e, m.clash).with.title)}</span>` : `<span class="row-line text-label soft">${esc(m.e ? `Invitation: ${m.e.title}` : upper(m.d.what))}</span>`;
    const href = m.e ? `/invite/${m.a.id}` : `/mail/${m.d.emailId}`;
    return row({ title: m.d.who, sub: `${what}${m.d.suspicious ? suspicious : ''}`, side: m.e ? fmtDay(m.e.start) : due(m.d.deadline), ...(link ? { href } : { drawer: idOf(m) }) });
  }
  const suspicious = `<span class="inline-icon text-label">${ico('suspicious')}Suspicious</span>`;

  // ---- Replies ----
  // Where she answers, with the address of the connected account.
  const accountOf = (to) => accounts?.status().find((x) => x.name === to.app || (x.id === 'google' && to.app === 'Gmail'))?.email;
  function answerIn(a) {
    const to = openIn(store, a);
    return to && { ...to, account: accountOf(to) };
  }
  // data-pick: the script tells the server which time she picked when she copies or opens.
  // Opens the day in the Outlook app, where she taps the meeting. A link to the meeting itself only brought the app to the front on an iPhone.
  // Microsoft documents neither, so /go also offers the web.
  const eventLink = (to, e, text, cls, choice = '') => (to.app === 'Outlook' && e.remote?.microsoft && to.account
    ? `<a class="btn ${cls} text-strong" href="${esc(to.url)}" target="_blank" rel="noopener noreferrer" data-account="${esc(to.account)}" data-day="${wallParts(e.start).day}" data-web="${esc(to.url)}"${choice && ` data-pick="${choice}"`}>${text}</a>` : webLink(to, text, cls, choice));
  const webLink = (to, text, cls, choice = '') => `<a class="btn ${cls} text-strong" href="${esc(to.url)}" target="_blank" rel="noopener noreferrer" data-open${choice && ` data-pick="${choice}"`}>${text}</a>`;
  // The script builds the link when she taps, from the text as it is then. See /go in web.mjs.
  const writeLink = (a, to, text, choice = '', { cls = 'btn-main', label = `Open in ${to.app}` } = {}) => `<a class="btn ${cls} text-strong" href="/go" target="_blank" data-write="${text}" data-app="${to.app}" data-to="${esc(a.to)}" data-subject="${esc(a.subject)}" data-web="${esc(to.url)}"${choice && ` data-pick="${choice}"`}>${label}</a>`;

  // Demo only: the sample emails are in no account, so the phone's own email app opens with the reply filled in.
  const mailLink = (a, body, choice = '', cls = 'btn-main', label = 'Open in email app') => `<a class="btn ${cls} text-strong" href="${esc(`mailto:${encodeURIComponent(a.to).replace('%40', '@')}?subject=${encodeURIComponent(a.subject)}&body=${encodeURIComponent(body.replace(/\r?\n/g, '\r\n'))}`)}" data-open${choice && ` data-pick="${choice}"`}>${label}</a>`;
  const DEMO_LINK = 'The address is invented, so a reply sent to it does not arrive.';

  function draft(a, body, id, choice = '') {
    const to = answerIn(a);
    const write = canWrite(to);
    return `<div class="draft"><p class="text-label soft">Reply to ${esc(a.to)}</p><p class="draft-text text-body" id="${id}">${esc(body)}</p>
      <div class="btn-row">${write ? writeLink(a, to, id, choice) : demo ? mailLink(a, body, choice) : ''}<button type="button" class="btn ${write || demo ? '' : 'btn-main'} text-strong" data-copy="${id}"${choice && ` data-pick="${choice}"`}>Copy reply</button></div>
      ${status(statusOf(a))}<p class="text-label live" role="status"></p>
      ${!to ? `<p class="text-label soft">${demo ? DEMO_LINK : NO_LINK}</p>` : write && to.account ? `<p class="text-label soft">Check that "From" is <strong>${esc(to.account)}</strong>. An answer from another account is not noticed here.</p>` : ''}</div>`;
  }
  const dismissButton = '<button class="btn btn-quiet btn-wide text-strong" name="choice" value="dismiss" formnovalidate>Dismiss</button>';

  function mailForm(a, csrf, back) {
    return `<form class="stack" method="post" action="/action/${a.id}">${hidden(csrf, a, back)}${draft(a, a.body, `d-${a.id}`)}
      <details class="goal-edit"><summary class="text-strong">Change reply</summary><label class="text-label soft" for="e-${a.id}">Your reply</label><textarea class="draft-text text-body" id="e-${a.id}" name="body" rows="7" maxlength="3000" required>${esc(a.body)}</textarea><button class="btn btn-wide text-strong" name="choice" value="save">Save changes</button></details>${dismissButton}</form>`;
  }

  // The asked time and the free times side by side. Opening a day is not an answer: form="" keeps the radio buttons out of the form.
  function clashForm({ a, e, clash }, csrf, back) {
    const to = answerIn(a);
    const picked = pickedTime(store, a);
    const over = overlapSpan(e, clash);
    const askedDay = wallParts(e.start).day;
    const band = spanOn(over, askedDay);
    // A free time that has passed is no longer offered. flatMap keeps the position, which is what /pick expects.
    const days = a.options.flatMap((o, i) => {
      if (o.response === 'counter' && Date.parse(o.start) <= Date.now()) return [];
      const { day } = wallParts(o.start), asked = o.response === 'accept';
      const label = fmtDay(o.start), mine = !asked && picked?.start === o.start;
      const around = dayAround(cal(), e, o.start).filter((x) => !x.allDay).map((x) => blockOf(x, day));
      return {
        o, i, mine, start: o.start, clash: asked, short: label.split(' ').slice(0, 2).join(' '), long: label,
        sub: asked ? 'Overlap' : fmtTime(o.start), subLong: asked ? `${over.words} overlap` : `${mine ? 'Picked' : 'Free'} ${fmtTime(o.start)}–${fmtTime(o.end)}`,
        blocks: [...around, asked ? blockOf(e, day, 'clash') : blockOf({ ...o, title: e.title }, day, 'free')],
      };
    }).sort((x, y) => x.start.localeCompare(y.start));
    const id = `b-${a.id}`;
    const free = days.filter((d) => !d.clash);
    const first = days.findIndex((d) => !d.clash);
    const mine = days.findIndex((d) => d.mine);
    const asked = `<p class="text-body">${esc(e.title)} ${clash.every((c) => c.protected) ? `takes ${over.words} out of` : `overlaps for ${over.words} with`} ${esc(clash.map((c) => c.title).join(' and '))}. ${free.length ? `${free.map((d) => d.long).join(' and ')} ${free.length === 1 ? 'has' : 'have'} a free time.` : freeTimes(0)}</p>
      ${free.length ? `<label class="btn btn-main btn-wide text-strong" for="${id}-${first}">See ${days[first].long.slice(0, 3)} ${days[first].sub}</label>` : ''}
      ${to ? eventLink(to, e, `Accept anyway in ${to.app}`, free.length ? 'btn-quiet' : 'btn-main', `o${a.options.findIndex((o) => o.response === 'accept')}`) : demo ? mailLink(a, a.options.find((o) => o.response === 'accept').body, `o${a.options.findIndex((o) => o.response === 'accept')}`, free.length ? 'btn-quiet' : 'btn-main', 'Accept anyway by email') : `<p class="text-label soft">${NO_LINK}</p>`}${clash.filter(canChange).map((c) => webLink(c.edit, `Move ${esc(c.title)} instead`, 'btn-quiet')).join('')}${status(statusOf(a))}<p class="text-label live" role="status"></p>`;
    return `<form class="clash" method="post" action="/action/${a.id}">${hidden(csrf, a, back)}
      ${board(id, days, { open: mine >= 0 ? mine : days.findIndex((d) => d.clash), range: hoursOf(days.flatMap((d) => d.blocks), band), over: band, choose: true })}
      ${days.map((d, n) => `<div class="panel panel-${n}">${d.clash ? asked : draft(a, d.o.body, `r-${a.id}-${d.i}`, `o${d.i}`)}</div>`).join('')}${dismissButton}</form>`;
  }

  function inviteForm(m, csrf, back) {
    if (m.clash.length) return clashForm(m, csrf, back);
    const to = answerIn(m.a);
    return `<form class="stack" method="post" action="/action/${m.a.id}">${hidden(csrf, m.a, back)}<p class="text-body">${esc(fmtWhen(m.e))}. It overlaps with nothing.</p>
      ${to ? eventLink(to, m.e, `Accept or decline in ${to.app}`, 'btn-main btn-wide') : `<p class="text-label soft">${NO_LINK}</p>`}${status(statusOf(m.a))}<p class="text-label live" role="status"></p>${dismissButton}</form>`;
  }

  // An invitation often comes without a message. Then there is nothing to unfold, only where it is.
  const onWeb = (mail, icon = '') => (mail.open ? `<a class="source-link" href="${esc(mail.open.url)}" target="_blank" rel="noopener noreferrer" data-open>${icon}Original in ${mail.open.app} on the web</a>` : '');
  // An email without a draft. No app opens a given email, so /go says which one to look for. Not for suspicious ones.
  const readLink = (mail, suspect) => (!suspect && canWrite(mail?.open) ? `<a class="btn btn-main btn-wide text-strong" href="${esc(mail.open.url)}" target="_blank" rel="noopener noreferrer" data-read="${mail.open.app}" data-subject="${esc(mail.subject)}" data-from="${esc(nameOf(mail.from))}" data-account="${esc(accountOf(mail.open) || '')}" data-web="${esc(mail.open.url)}">Open ${mail.open.app}</a>` : '');
  const NO_TEXT = (mail) => (mail.ics ? 'The invitation came without a message.' : 'This email has no text.');
  function original(mail, isOpenNow) {
    if (!mail) return '';
    if (!mail.text.trim()) return `<div class="original text-label"><p class="soft">${NO_TEXT(mail)}</p>${onWeb(mail, ico('mail'))}</div>`;
    const more = Object.values(emails()).some((o) => o.threadId === mail.threadId && o.id !== mail.id);
    return `<details class="original"${isOpenNow ? ' open' : ''}><summary class="text-label">${ico('mail')}Original email</summary><p class="draft-text text-body">${esc(readable(mail.text))}</p>
      <p class="links text-label">${more ? `<a class="source-link" href="/mail/${mail.id}">Whole conversation</a>` : ''}${onWeb(mail)}</p></details>`;
  }
  // Her own events are changed in her calendar, not here. The next sync brings the new time back.
  const canChange = (e) => Boolean(e.edit) && e.status !== 'cancelled' && e.end > new Date().toISOString();
  const changeBody = (e) => `<div class="stack"><p class="text-body">Move or delete it in Google Calendar.${e.series ? ' Google asks whether you mean only this day or all of them.' : ''} It changes here about a minute later.</p>${webLink(e.edit, 'Change in Google Calendar', 'btn-main btn-wide')}</div>`;
  // A meeting that is already answered, or needs no answer. She can still move her training, or write to the other side.
  function meetingBody(e, main) {
    if (e.status === 'cancelled' || e.end <= new Date().toISOString()) return '';
    const clash = clashOf(e), over = clash.length && overlapSpan(e, clash), movable = clash.filter(canChange), to = openIn(store, { eventId: e.id });
    const write = e.organizer && !isOwn(e.organizer) && canWrite(to);
    if (!over && !write) return '';
    const button = (first) => (main && first ? 'btn-main btn-wide' : 'btn-wide');
    return `<div class="stack">${over ? `<p class="text-body">Overlaps with ${esc(over.with.title)} for ${over.words}.</p>` : ''}
      ${movable.map((c, i) => webLink(c.edit, `Move ${esc(c.title)}`, button(!i))).join('')}
      ${write ? `<div class="draft"><p id="w-${e.id}" hidden></p>${writeLink({ to: e.organizer, subject: `Re: ${e.title}` }, to, `w-${e.id}`, '', { cls: button(!movable.length), label: `Write in ${to.app}` })}<p class="text-label live" role="status"></p></div>` : ''}</div>`;
  }
  const sourceOf = (e) => emails()[e.sources.at(-1)];
  const hasBrief = (e) => !['empty', null].includes(briefStatus(store, e));

  // What one matter shows, in a drawer or as a page of its own.
  function matterBody(m, csrf, back) {
    if (m.e) {
      const mail = sourceOf(m.e);
      return `${inviteForm(m, csrf, back)}${hasBrief(m.e) ? `<a class="source-link text-label" href="/brief/${m.e.id}">${ico('meeting')}Meeting brief</a>` : ''}${mail ? original(mail) : '<p class="text-label soft">From the federation calendar. There is no email for it here.</p>'}`;
    }
    return `<div class="stack">${m.d.suspicious ? notice('suspicious', 'This email looks suspicious', 'Nothing it asks for was done.') : ''}<p class="text-body">${esc(upper(m.d.summary))}</p>${m.a ? mailForm(m.a, csrf, back) : readLink(emails()[m.d.emailId], m.d.suspicious)}${original(emails()[m.d.emailId])}</div>`;
  }
  const matterSub = (m) => (m.e ? [m.d.who, m.e.location].filter(Boolean).join(', ') : m.d.deadline ? `${m.d.deadline < today() ? 'Was due' : 'By'} ${fmtDay(noon(m.d.deadline))}` : emails()[m.d.emailId]?.subject || '');
  const matterDrawer = (m, csrf, back) => drawer(idOf(m), m.e ? m.e.title : m.d.who, matterSub(m), matterBody(m, csrf, back));

  // ---- Meeting brief ----
  function briefBody(e, csrf) {
    const { mails, fresh } = briefState(store, e);
    const b = e.brief && emails()[e.brief.contact?.emailId] ? e.brief : null;
    const from = (id) => { const m = emails()[id]; return m && `${[...m.from.matchAll(/[^\s<>",;]+@[^\s<>",;]+/g)].some(([x]) => isOwn(x)) ? 'You' : nameOf(m.from)}, ${fmtDay(m.date)}`; };
    const quote = (p) => `<blockquote class="text-body">${p.quote ? esc(p.quote) : ''}<a class="source-link text-label" href="/mail/${p.emailId}">Original email</a></blockquote>`;
    const points = (b?.points || []).filter((p) => emails()[p.emailId]);
    const part = (title, list) => (list.length ? `<section class="brief-part"><h3 class="text-heading section-head">${title}</h3>${rows(list.map((p) => `<li><details class="point"><summary><span class="text-body">${esc(p.text)}</span><span class="point-source text-label">${ico('mail')}${esc(from(p.emailId))}</span></summary>${quote(p)}</details></li>`))}</section>` : '');
    const of = (key, n) => points.filter((p) => p.section === key).slice(0, n);
    const prepare = (label, main) => `<form method="post" action="/brief/${e.id}" data-busy="Reading the emails…"><input type="hidden" name="csrf" value="${csrf}"><button class="btn ${main ? 'btn-main ' : ''}btn-wide text-strong">${label}</button></form>`;
    const g = goalOf(e), idea = g && !g.own && emails()[g.emailId] ? g : null;
    const goalForm = (inner) => `<form method="post" action="/goal/${e.id}"><input type="hidden" name="csrf" value="${csrf}">${inner}</form>`;
    const edit = `<details class="goal-edit"${mails.length || e.goal ? '' : ' open'}><summary class="text-strong">${e.goal ? 'Change goal' : idea ? 'Write my own' : 'Write down your goal'}</summary>${goalForm(`<label class="text-label soft" for="g-${e.id}">Your goal for this meeting</label><textarea class="draft-text text-body" id="g-${e.id}" name="goal" rows="2" maxlength="500">${esc(e.goal)}</textarea><button class="btn btn-wide text-strong">Save goal</button>`)}</details>`;
    const goal = e.goal ? `<section class="goal"><p class="text-label soft">Your goal</p><p class="text-summary">${esc(e.goal)}</p>${edit}</section>`
      : idea ? `<section class="goal"><p class="text-label soft">Suggested goal</p><p class="text-summary">${esc(idea.text)}</p><details class="goal-source"><summary class="point-source text-label">${ico('mail')}${esc(from(idea.emailId))}</summary>${quote(idea)}</details>${goalForm(`<input type="hidden" name="goal" value="${esc(idea.text)}"><button class="btn ${fresh ? 'btn-main ' : ''}btn-wide text-strong">Use this goal</button>`)}${edit}</section>`
        : `<section class="goal">${edit}</section>`;
    const people = of('who', 2);
    if (!mails.length) return `<p class="text-body">There are no emails with these people.</p>${goal}`;
    if (!b) return `<div class="stack">${prepare('Prepare brief', true)}${e.goal ? goal : ''}</div>`;
    return `${fresh ? '' : `<div class="stack brief-old"><p class="text-label soft">The meeting or its emails have changed since this brief was written.</p>${prepare('Update brief', true)}</div>`}${goal}
      ${part('Still open', of('open', 4))}${part('Last time', of('before', 3))}${part('Who', people.length ? people : [{ text: b.contact.text, emailId: b.contact.emailId }])}
      ${b.by === 'rules' ? '<p class="text-label soft brief-part">Original sentences, not summarised by AI.</p>' : ''}`;
  }

  // ---- One event, wherever it is listed ----
  // Returns the drawer it opens, if there is more to see: the overlap or invitation, the brief, or the email.
  function detail(e, csrf, back, drawers) {
    const a = inviteOf(store, e.id);
    const add = (id, make) => { if (!drawers.has(id)) drawers.set(id, make()); return id; };
    if (a?.status === 'pending' && e.status !== 'cancelled') { const m = ofInvite(a); return add(idOf(m), () => matterDrawer(m, csrf, back)); }
    if (hasBrief(e)) return add(`brief-${e.id}`, () => drawer(`brief-${e.id}`, e.title, [fmtWhen(e), e.location].filter(Boolean).join(', '), `${clashOf(e).length ? `<div class="brief-old">${meetingBody(e, false)}</div>` : ''}${briefBody(e, csrf)}${canChange(e) ? `<p class="brief-part">${webLink(e.edit, 'Change in Google Calendar', 'btn-wide')}</p>` : ''}`));
    if (canChange(e)) return add(`event-${e.id}`, () => drawer(`event-${e.id}`, e.title, [fmtWhen(e), e.location].filter(Boolean).join(', '), changeBody(e)));
    const mail = sourceOf(e);
    return mail && add(`event-${e.id}`, () => drawer(`event-${e.id}`, e.title, [fmtWhen(e), e.organizer && !isOwn(e.organizer) && (e.organizerName || e.organizer), e.location].filter(Boolean).join(', '), `<div class="stack">${a ? status(statusOf(a)) : ''}${meetingBody(e, true)}</div>${original(mail, !clashOf(e).length)}`));
  }

  function eventRow(e, csrf, drawers, { back = 'calendar', side = '', when = '' } = {}) {
    const clash = clashOf(e);
    const a = inviteOf(store, e.id);
    const cancelled = e.status === 'cancelled', declined = cancelled && e.answer?.value === 'declined';
    const more = [when, e.location, !cancelled && hasBrief(e) ? (briefStatus(store, e) === 'ready' ? 'Brief ready' : 'Meeting brief') : ''].filter(Boolean).join(', ');
    const sub = [
      clash.length ? `<span class="text-label over">Overlaps with ${esc(clash.map((c) => c.title).join(', '))}</span>` : '',
      cancelled && !declined ? '<span class="text-label">Cancelled</span>' : a ? status(statusOf(a)) : '',
      more ? `<span class="text-label soft">${esc(more)}</span>` : '',
    ].join('');
    return row({ icon: cancelled ? 'cancelled' : clash.length ? 'clash' : iconOf(e), title: e.title, sub, side: side || (isLong(e) ? 'All day' : times(e)), cls: cancelled ? 'agenda-cancelled' : '', drawer: detail(e, csrf, back, drawers) });
  }

  // ---- Today ----
  function daySteps(steps, csrf, drawers) {
    return steps.filter((s) => s.type === 'event' || !s.past).map((s) => {
      if (s.type === 'free') return { time: fmtTime(s.now ? Date.now() : s.start), title: `Free until ${fmtTime(s.end)}`, state: s.now ? 'now' : '' };
      const e = cal().events[s.id], clash = clashOf(e), day = today();
      return {
        time: wallParts(e.start).day < day ? '00:00' : fmtTime(e.start), icon: clash.length ? 'clash' : iconOf(e), title: e.title, over: clash.length > 0, state: s.past ? 'past' : '',
        sub: clash.length ? `Overlaps with ${overlapSpan(e, clash).with.title}` : [`Until ${fmtTime(e.end)}`, hasBrief(e) ? (briefStatus(store, e) === 'ready' ? 'brief ready' : 'meeting brief') : e.location].filter(Boolean).join(', '),
        drawer: detail(e, csrf, 'today', drawers),
      };
    });
  }

  function sentence(parts, csrf, drawers) {
    return `<p class="day-summary text-summary">${parts.map((p) => {
      if (!p.fact) return esc(p.text);
      const icon = p.clash ? 'clash' : p.icon === 'email' ? 'mail' : p.icon;
      const id = p.opens ? `m-${p.opens}` : p.opensEvent ? detail(cal().events[p.opensEvent], csrf, 'today', drawers) : '';
      const inner = `${icon ? ico(icon) : ''}${esc(short(p.text, 60))}`, cls = `fact${p.clash ? ' fact-clash' : ''}`;
      return id ? `<button type="button" class="${cls}"${opens(id)}>${inner}</button>` : `<span class="${cls}">${inner}</span>`;
    }).join('')}</p>`;
  }

  // ---- Countdown ----
  const countIcon = (c) => ({ competition: 'competition', camp: 'place' }[c.kind] || (c.eventId ? iconOf(cal().events[c.eventId]) : 'calendar'));
  const countSub = (c) => [fmtDay(noon(c.date)), c.eventId && cal().events[c.eventId].location].filter(Boolean).join(', ');
  const countForm = (action, csrf, inner) => `<form class="stack" method="post" action="${action}#countdown"><input type="hidden" name="csrf" value="${csrf}">${inner}</form>`;
  const countField = (id, label, attrs) => `<p class="field"><label class="text-label soft" for="${id}">${label}</label><input class="text-body" id="${id}" ${attrs} required></p>`;
  const countFields = (id, c) => `${countField(`${id}-t`, 'What', `type="text" name="title" maxlength="80" autocomplete="off" value="${esc(c?.title)}"`)}${countField(`${id}-d`, 'Date', `type="date" name="date" min="${today()}" value="${c?.date || ''}"`)}`;
  const countSwitch = (id, on) => `<label class="switch-row text-body" for="${id}-m">Show large<input type="checkbox" role="switch" name="large" value="1" id="${id}-m"${on ? ' checked' : ''}></label>`;

  function countdown(csrf, note, drawers) {
    const { large, all } = countdownsOf(store);
    const others = all.filter((c) => c !== large);
    for (const c of all) {
      const id = `c-${c.id}`;
      drawers.set(id, drawer(id, c.title, `${c.text}, ${countSub(c)}`, countForm(`/countdown/${c.id}`, csrf, `${c.eventId ? '<p class="text-body">From your calendar. When the event moves, this follows.</p>' : countFields(id, c)}${countSwitch(id, c.marked)}
        <button class="btn btn-main btn-wide text-strong" name="choice" value="save">Save</button><button class="btn btn-quiet text-strong" name="choice" value="remove" formnovalidate>Remove countdown</button>`)));
    }
    const offers = countdownSuggestions(store).map((s) => `<li><form method="post" action="/countdown#countdown"><input type="hidden" name="csrf" value="${csrf}"><button class="row" name="eventId" value="${esc(s.eventId)}">${ico(iconOf(s))}<span class="row-main"><span class="text-strong">${esc(s.title)}</span><span class="text-label soft">${esc(fmtDay(noon(s.date)))}</span></span><span class="row-side text-strong">Add</span></button></form></li>`);
    drawers.set('c-add', drawer('c-add', 'New countdown', offers.length ? 'From your calendar, or your own' : 'Your own', `${offers.length ? `${rows(offers)}<h3 class="text-heading count-own">Your own</h3>` : ''}${countForm('/countdown', csrf, `${countFields('c-new')}${countSwitch('c-new')}<button class="btn btn-main btn-wide text-strong">Add countdown</button>`)}`));
    const big = large && `<button type="button" class="count-main"${opens(`c-${large.id}`)}><span class="count-number"><span class="text-count">${large.days || 'Today'}</span>${large.days ? `<span class="text-heading">${large.days === 1 ? 'day' : 'days'} to</span>` : ''}</span><span class="count-what">${ico(countIcon(large))}<span class="row-main"><span class="text-strong">${esc(large.title)}</span><span class="text-label soft">${esc(countSub(large))}</span></span>${ico('open', 'icon-open')}</span></button>`;
    const line = (c) => row({ icon: countIcon(c), title: c.title, sub: `<span class="text-label soft">${esc(countSub(c))}</span>`, side: c.text, drawer: `c-${c.id}` });
    return `<section class="section count" id="countdown"><header class="count-head"><h2 class="text-heading">Countdown</h2><button type="button" class="head-action text-strong"${opens('c-add')}>Add</button></header>${result(note)}
      ${big || '<p class="text-body soft">Count the days to a race or a camp.</p>'}${others.length ? rows(others.slice(0, 3).map(line)) : ''}${others.length > 3 ? `<details class="fold"><summary class="text-strong">${others.length - 3} more</summary>${rows(others.slice(3).map(line))}</details>` : ''}</section>`;
  }

  function todayScreen(csrf, note, countNote) {
    const drawers = new Map();
    const home = homeOf(store);
    const first = decisions(store).find((d) => d.key === home.summary.key);
    for (const d of [first, ...home.also].filter(Boolean)) { const m = matter(d); drawers.set(idOf(m), matterDrawer(m, csrf, 'today')); }
    let drawing = '';
    if (home.overlap) {
      const m = matter(first), day = wallParts(m.e.start).day, over = overlapSpan(m.e, m.clash);
      drawing = `<div class="today-peek">${peek({ day: fmtDay(m.e.start), words: `${over.words} overlap`, over: spanOn(over, day), drawer: idOf(m), blocks: [...m.clash.map((c) => blockOf(c, day)), blockOf(m.e, day, 'clash')] })}</div>`;
    }
    const whole = home.day.allDay.map((s) => eventRow(cal().events[s.id], csrf, drawers, { back: 'today' }));
    const steps = daySteps(home.day.steps, csrf, drawers);
    const inbox = row({ title: `All emails (${Object.keys(store.data.items).length})`, side: home.more ? `${home.more} more open` : '', href: '/inbox' });
    const body = `<header class="page-head"><h1 class="text-large">Today</h1><span class="text-label soft">${esc(fmtDay(Date.now()))}</span></header>${result(note)}${sentence(home.summary.parts, csrf, drawers)}${drawing}
      ${section(home.also.length ? (first ? 'Also open for you' : 'Open for you') : 'Emails', rows([...home.also.map((d) => matterRow(matter(d))), inbox]))}
      ${section('Your day', `${whole.length ? `<div class="all-day">${rows(whole)}</div>` : ''}${steps.length ? dayLine(steps) : whole.length ? '' : '<p class="text-body soft">Nothing planned.</p>'}`)}${countdown(csrf, countNote, drawers)}`;
    return { body, drawers: [...drawers.values()].join('') };
  }

  // ---- Calendar ----
  const address = (view, at, pick) => `/calendar?view=${view}&at=${at}${pick ? '&open=1' : ''}`;
  const dated = (day, options) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options }).format(new Date(noon(day))).replace(',', '');
  const monthName = (m) => `${dated(`${m}-01`, { month: 'long' })}${m.slice(0, 4) === today().slice(0, 4) ? '' : ` ${m.slice(0, 4)}`}`;
  const lastDay = (e) => wallParts(Math.max(Date.parse(e.start), Date.parse(e.end) - 1)).day;
  const nth = (day) => { const n = Number(day.slice(8)); return `the ${n}${n > 10 && n < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`; };
  const fact = (text, icon) => `<span class="fact">${icon ? ico(icon) : ''}${esc(text)}</span>`;
  const say = (html) => `<p class="day-summary text-summary">${html}</p>`;
  // "One overlap" opens the first one, if it can be answered or has an email.
  function overlapFact(n, first, csrf, back, drawers) {
    const id = detail(first, csrf, back, drawers), inner = `${ico('clash')}${count(n)} ${n === 1 ? 'overlap' : 'overlaps'}`;
    return id ? `<button type="button" class="fact fact-clash"${opens(id)}>${inner}</button>` : `<span class="fact fact-clash">${inner}</span>`;
  }
  const notRead = () => `The calendars were read until ${dated(rangeOf(store).to, { day: 'numeric', month: 'long', year: 'numeric' })}. What comes later is not known yet.`;

  function weekView(csrf, at, pick, drawers) {
    const w = weekOf(store, at, Date.now(), pick), now = new Date().toISOString(), back = `calendar?view=week&at=${at}`;
    const of = (list) => list.map((x) => cal().events[x.id]);
    const days = w.days.map((d) => ({ ...d, events: of(d.events) }));
    const long = of(w.long), bars = long.filter((e) => e.status !== 'cancelled');
    const clashes = [...new Set(days.flatMap((d) => d.events))].filter((e) => e.end > now && e.status !== 'cancelled' && clashOf(e).length);
    // The two lines across the board belong to one overlap: the one on the open day, or else the first.
    const startsOn = (e, day) => wallParts(e.start).day === day;
    const drawn = clashes.find((e) => startsOn(e, w.open)) || clashes.find((e) => wallParts(e.start).day >= w.first);
    const held = events().filter((e) => inviteOf(store, e.id)?.status === 'pending' && pickedTime(store, inviteOf(store, e.id))).map((e) => ({ ...e.asked, title: e.title }));
    const on = (e, day) => wallParts(e.start).day <= day && lastDay(e) >= day;
    const cols = days.map(({ day, known, today: isToday, events: list }) => {
      const shown = list.filter((e) => e.status !== 'cancelled'), over = clashes.find((e) => startsOn(e, day)), bar = bars.find((e) => on(e, day));
      const meetings = shown.filter((e) => iconOf(e) === 'meeting');
      const sub = over ? `${overlapSpan(over, clashOf(over)).words.replace('hours', 'h')} overlap` : isToday ? 'Today' : bar ? bar.title : meetings.length > 1 ? `${meetings.length} meetings` : meetings[0]?.title || (shown.length ? shown.every((e) => isProtected(e.title)) && iconOf(shown[0]) !== 'competition' ? 'Training' : shown[0].title : known ? 'Nothing planned' : 'Not read yet');
      return {
        clash: Boolean(drawn && startsOn(drawn, day)), short: dated(day, { weekday: 'short' }), long: fmtDay(noon(day)), sub: String(Number(day.slice(8))), subLong: sub,
        blocks: [...shown.map((e) => blockOf(e, day, clashes.includes(e) ? 'clash' : iconOf(e))).sort((x, y) => (x.kind === 'clash') - (y.kind === 'clash')), ...held.filter((h) => startsOn(h, day)).map((h) => blockOf(h, day, 'free'))],
      };
    });
    const band = drawn && spanOn(overlapSpan(drawn, clashOf(drawn)), wallParts(drawn.start).day);
    const lists = days.map(({ day, known, events: list }, i) => {
      const items = [...long.filter((e) => on(e, day)).map((e) => ['', eventRow(e, csrf, drawers, { back })]), ...list.map((e) => [e.start, eventRow(e, csrf, drawers, { back })])];
      for (const h of held) if (startsOn(h, day)) items.push([h.start, row({ icon: 'free', title: h.title, sub: '<span class="text-label soft">You picked this time. Not agreed yet.</span>', side: times(h) })]);
      items.sort((x, y) => x[0].localeCompare(y[0]));
      return `<section class="section day-list list-${i}"><h2 class="text-heading section-head">${dated(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>${items.length ? rows(items.map((x) => x[1])) : `<p class="text-body soft">${known ? 'Nothing planned.' : esc(notRead())}</p>`}</section>`;
    }).join('');

    const weekday = (day) => dated(day, { weekday: 'long' });
    const during = (e) => { const from = wallParts(e.start).day, to = lastDay(e); return from <= w.first && to >= w.last ? 'all week' : from === to ? `on ${weekday(from)}` : from <= w.first ? `until ${weekday(to)}` : to >= w.last ? `from ${weekday(from)}` : `${weekday(from)} to ${weekday(to)}`; };
    const season = [...bars, ...days.flatMap((d) => d.events)].find((e) => e.status !== 'cancelled' && ['camp', 'competition'].includes(kindOf(e.title)));
    const thisWeek = days.some((d) => d.today), first = clashes[0];
    const when = first && (thisWeek ? onWord(wallParts(first.start).day) : `on ${weekday(wallParts(first.start).day)}`);
    const sentence = first ? `${overlapFact(clashes.length, first, csrf, back, drawers)}, ${clashes.length > 1 ? 'the first ' : ''}${when}.`
      : season ? `${fact(season.title, iconOf(season))}${season.location ? ` in ${esc(season.location)}` : ''}, ${during(season)}.`
        : days.some((d) => d.known) ? `${fact('No overlaps')} this week.` : `This week is ${fact(days.some((d) => d.events.length) ? 'not fully read yet' : 'not read yet')}.`;
    const part = (day) => dated(day, { day: 'numeric', month: 'short' });
    const title = w.first.slice(0, 7) === w.last.slice(0, 7) ? `${Number(w.first.slice(8))}–${part(w.last)}` : `${part(w.first)} – ${part(w.last)}`;
    return {
      at: thisWeek ? today() : w.open,
      html: `${period(title, [w.before && address('week', w.before), w.after && address('week', w.after)])}${say(sentence)}
        <div class="week">${bars.map((e) => `<p class="allday text-label">${ico(iconOf(e))}<span><b>${esc(e.title)}</b>${e.location ? `, ${esc(e.location)}` : ''}${during(e) === 'all week' ? '' : `, ${during(e)}`}</span></p>`).join('')}${board('week', cols, { open: days.findIndex((d) => d.day === w.open), range: hoursOf(cols.flatMap((c) => c.blocks), band), over: band })}${lists}</div>`,
    };
  }

  // Classes of one day in Month and Year: today, camps and competitions as bars, overlaps.
  function dayClasses(d, season) {
    const bar = season.find((s) => s.from <= d.day && s.to >= d.day);
    const over = d.mark?.kind === 'overlap';
    return [d.today ? 'today' : !over && (d.day < today() || !d.known) ? 'past' : '', ...(bar ? ['span', bar.from === d.day ? 'span-from' : '', bar.to === d.day ? 'span-to' : ''] : []), over ? 'over-day' : ''].filter(Boolean);
  }

  function monthView(csrf, at, drawers) {
    const m = monthOf(store, at.slice(0, 7)), now = new Date().toISOString(), back = `calendar?view=month&at=${m.month}`;
    const cells = m.days.map((d) => {
      const kind = d.mark?.kind, start = m.season.find((s) => s.from === d.day && s.kind === 'camp');
      const icon = kind === 'overlap' ? 'clash' : kind === 'competition' ? 'competition' : kind === 'camp' ? start && 'place' : kind === 'meeting' ? 'meeting' : null;
      return { day: d.day, classes: dayClasses(d, m.season), icon, href: address('week', d.day, true), words: `${dated(d.day, { day: 'numeric', month: 'long' })}${!d.known ? ', not read yet' : d.mark ? `, ${kind === 'overlap' ? 'overlap: ' : ''}${d.mark.title}` : ''}` };
    });
    const list = events().filter((e) => e.end > now && wallParts(e.start).day <= m.last && lastDay(e) >= m.first);
    const clashes = list.filter((e) => clashOf(e).length && wallParts(e.start).day >= m.first);
    const shown = list.filter((e) => clashes.includes(e) || !['training', 'recovery'].includes(kindOf(e.title)));
    const side = (e) => { const from = wallParts(e.start).day, to = lastDay(e); return from === to ? `${dated(from, { weekday: 'short' })} ${Number(from.slice(8))}` : from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}–${dated(to, { day: 'numeric', month: 'short' })}` : `${dated(from, { day: 'numeric', month: 'short' })} – ${dated(to, { day: 'numeric', month: 'short' })}`; };
    const season = m.season.filter((s) => s.to >= today()).slice(0, 2).map((s) => `${fact(s.title, { camp: 'place' }[s.kind] || s.kind)} ${s.from === s.to ? `on ${nth(s.from)}` : s.from < m.first ? `until ${s.to > m.last ? 'the end of the month' : nth(s.to)}` : `from ${nth(s.from)}`}`);
    const first = clashes[0] && wallParts(clashes[0].start).day;
    const known = m.days.some((d) => d.known);
    const sentence = first ? `${overlapFact(clashes.length, clashes[0], csrf, back, drawers)}, ${clashes.length > 1 ? 'the first ' : ''}on ${dated(first, { weekday: 'long' })} ${Number(first.slice(8))}.`
      : season.length ? `${season.join(', ')}.` : !known ? `This month is ${fact('not read yet')}.` : shown.length ? `${fact('No overlaps')} this month.` : list.length ? `Only ${fact('training')} so far.` : `${fact('Nothing planned')} so far.`;
    return {
      at: m.month === today().slice(0, 7) ? today() : m.first,
      html: `${period(monthName(m.month), [m.before && address('month', m.before), m.after && address('month', m.after)])}${say(sentence)}${month(cells)}${known && m.days.at(-1).known ? '' : `<p class="text-label soft known">${esc(notRead())}</p>`}
        ${shown.length ? section('This month', rows(shown.map((e) => eventRow(e, csrf, drawers, { back, side: side(e), when: isLong(e) ? '' : times(e) })))) : ''}`,
    };
  }

  function yearView() {
    const y = yearOf(store);
    // Months that were not read are left out: an empty month would look free.
    const months = y.months.filter((m) => m.days.some((d) => d.known));
    const season = [...new Map(months.flatMap((m) => m.season).filter((s) => s.to >= today()).map((s) => [s.id, s])).values()];
    const over = months.flatMap((m) => m.overlaps).filter((d) => d >= today());
    const inMonth = (day) => `in ${dated(day, { month: 'long' })}`;
    const part = (list, icon, one, many, href) => {
      if (!list.length) return null;
      const words = `${count(list.length).toLowerCase()} ${list.length === 1 ? one : many}`, day = list[0].from || list[0];
      const inner = (text) => (href ? `<a class="fact fact-clash" href="${esc(href)}">${ico(icon)}${text}</a>` : fact(text, icon));
      return (start) => `${inner(start ? upper(words) : words)}${list.length > 1 ? ', the first' : ''} ${inMonth(day)}`;
    };
    const parts = [part(over, 'clash', 'day with an overlap', 'days with overlaps', over[0] && address('week', over[0], true)), part(season.filter((s) => s.kind === 'competition'), 'competition', 'competition', 'competitions'), part(season.filter((s) => s.kind === 'camp'), 'place', 'camp', 'camps')].filter(Boolean);
    const name = (m, i) => `${dated(m.first, { month: 'long' })}${i && m.month.endsWith('-01') ? ` ${m.month.slice(0, 4)}` : ''}`;
    const words = (m) => [monthName(m.month), ...m.season.map((s) => s.title), m.overlaps.length && `${m.overlaps.length} ${m.overlaps.length === 1 ? 'day' : 'days'} with an overlap`].filter(Boolean).join(', ');
    return {
      at: today(),
      html: `${period('12 months')}${say(parts.length ? `${parts.map((p, i) => p(!i)).join(', ')}.` : `${fact('No competitions or camps')} so far.`)}
        <div class="year">${months.map((m, i) => mini({ name: name(m, i), words: words(m), href: address('month', m.month), days: m.days.map((d) => ({ day: d.day, classes: dayClasses(d, m.season) })) })).join('')}</div>${y.range.complete ? '' : `<p class="text-label soft known">${esc(notRead())}</p>`}`,
    };
  }

  // query: view (week, month, year), at (a day or a month), open (that day is open).
  function calendarScreen(csrf, query, note, extra = '') {
    const drawers = new Map();
    const given = query.get('at') || '', day = /^\d{4}-\d\d$/.test(given) ? `${given}-01` : given;
    const real = /^20\d\d-\d\d-\d\d$/.test(day) && !Number.isNaN(Date.parse(noon(day))) && new Date(noon(day)).toISOString().slice(0, 10) === day;
    const at = real ? day : today();
    const view = ['month', 'year'].includes(query.get('view')) ? query.get('view') : 'week';
    const v = view === 'year' ? yearView() : view === 'month' ? monthView(csrf, at, drawers) : weekView(csrf, at, real && query.get('open') === '1', drawers);
    const views = [['Week', address('week', v.at), view === 'week'], ['Month', address('month', v.at.slice(0, 7)), view === 'month'], ['Year', '/calendar?view=year', view === 'year']];
    return { body: `${result(note)}${v.html}${extra}`, drawers: [...drawers.values()].join(''), views };
  }

  // ---- All emails ----
  function inboxScreen(note, extra = '') {
    const open = decisions(store).map(matter), mine = new Set(open.map((m) => m.a?.threadId || emails()[m.d.emailId]?.threadId));
    const rest = ranked(store).filter((i) => !mine.has(i.threadId));
    const closed = Object.values(store.data.actions).filter((a) => !['pending', 'gone'].includes(a.status)).toReversed();
    const line = (i) => row({ title: nameOf(i.from), sub: `<span class="row-line text-label soft">${esc(upper(i.summary))}</span>${i.suspicious ? suspicious : ''}${actionFor(store, i.threadId) ? status(statusOf(actionFor(store, i.threadId))) : ''}`, side: due(i.deadline), href: `/mail/${i.sources[0]}` });
    const manager = rest.filter((i) => i.owner === 'manager' && isOpen(store, i)), others = rest.filter((i) => !manager.includes(i));
    const body = `<header class="page-head"><h1 class="text-large">All emails</h1></header>${result(note)}${ranked(store).some((i) => i.by === 'rules') ? '<p class="text-label soft">Sorted by simple keyword rules, not by AI.</p>' : ''}
      ${section('Open for you', open.length ? rows(open.map((m) => matterRow(m, true))) : '<p class="text-body soft">Nothing to decide.</p>')}
      ${manager.length ? section('For your manager', rows(manager.map(line))) : ''}${others.length ? section('Nothing to do', rows(others.map(line))) : ''}
      ${closed.length ? section('Answered and dismissed', rows(closed.map((a) => row({ title: a.subject.replace(/^re: /i, ''), sub: status(statusOf(a)) })))) : ''}${extra}`;
    return { body, drawers: '' };
  }

  // ---- One matter as a page, opened from the chat ----
  const single = (title, sub, body, note) => ({ body: `<header class="single-head"><h1 class="text-large">${esc(title)}</h1><p class="text-label soft">${sub}</p></header>${result(note)}${body}<div class="btn-row single-end"><button type="button" class="btn text-strong" data-close hidden>Back to chat</button><a class="btn btn-quiet text-strong" href="/">Today</a><a class="btn btn-quiet text-strong" href="/calendar">Calendar</a></div>`, drawers: '' });

  function invitePage(a, csrf, note) {
    const e = cal().events[a.eventId];
    const m = ofInvite(a);
    const sub = esc([fmtWhen(e), m.d.who, e.location].filter(Boolean).join(', '));
    return single(e.title, sub, a.status === 'pending' ? matterBody(m, csrf, 'invite') : `${status(statusOf(a))}${original(sourceOf(e))}`, note);
  }
  const briefPage = (e, csrf) => single(e.title, esc([fmtWhen(e), e.location, e.status === 'tentative' ? 'tentative' : ''].filter(Boolean).join(', ')), briefBody(e, csrf));

  function mailPage(mail, csrf, note) {
    const item = store.data.items[mail.threadId];
    // A forwarded copy of an invitation offers the same answer as the first one.
    const a = pendingFor(store, mail.threadId) || Object.values(store.data.actions).find((x) => x.kind === 'invite' && x.status === 'pending' && cal().events[x.eventId].sources.includes(mail.id));
    const last = a || actionFor(store, mail.threadId);
    const others = Object.values(emails()).filter((o) => o.threadId === mail.threadId && o.id !== mail.id).sort((x, y) => x.date.localeCompare(y.date));
    const e = a?.kind === 'invite' && cal().events[a.eventId];
    const body = `<div class="stack">${item?.suspicious ? notice('suspicious', 'This email looks suspicious', 'Nothing it asks for was done.') : ''}${mail.text.trim() ? `<p class="draft-text text-body">${esc(readable(mail.text))}</p>` : `<p class="text-body soft">${NO_TEXT(mail)}</p>`}${a ? '' : readLink(mail, item?.suspicious)}${mail.open ? `<p class="text-label">${onWeb(mail, ico('mail'))}</p>` : ''}</div>
      <div id="draft">${a ? `<section class="section">${e ? `<h2 class="text-heading">${esc(e.title)}</h2><p class="text-label soft section-head">${esc(fmtWhen(e))}</p>${inviteForm(ofInvite(a), csrf, 'mail')}` : mailForm(a, csrf, 'mail')}</section>` : last ? `<p class="section">${status(statusOf(last))}</p>` : ''}</div>
      ${others.length ? section('Same conversation', rows(others.map((o) => row({ title: nameOf(o.from), sub: `<span class="row-line text-label soft">${esc(o.subject)}</span>`, side: fmtDay(o.date), href: `/mail/${o.id}` })))) : ''}`;
    return single(mail.subject, `${esc(nameOf(mail.from))}, ${esc(fmtDay(mail.date))} ${fmtTime(mail.date)}<br>To ${esc(nameOf(mail.to))}`, body, note);
  }

  return { todayScreen, calendarScreen, inboxScreen, invitePage, briefPage, mailPage };
}
