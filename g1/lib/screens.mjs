// Today, Calendar and what opens from them, as HTML. What is shown, and in which order, is decided in home.mjs.
import { actionFor, inviteOf, isOpen, pendingFor, pickedTime } from './actions.mjs';
import { briefState } from './brief.mjs';
import { conflictsOf, dayAround, fmtDay, fmtTime, fmtWhen, isOwn, isProtected, live, wallParts, wallToDate } from './calendar.mjs';
import { briefStatus, dayWord, decisions, freeTimes, goalOf, homeOf, kindOf, nameOf } from './home.mjs';
import { esc } from './html.mjs';
import { NO_LINK, canWrite, openIn } from './links.mjs';
import { statusOf } from './status.mjs';
import { ranked } from './triage.mjs';
import { board, dayLine, drawer, hoursOf, ico, notice, opens, peek, result, row, rows, section, status } from './ui.mjs';

const DAY = 86_400_000;
const NUMBER = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const count = (n) => NUMBER[n] || String(n);
const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const upper = (s) => s && s[0].toUpperCase() + s.slice(1);

// The kinds of home.mjs, with their own icons for strength training and races.
export function iconOf({ title }) {
  if (/\b(strength|krafttraining|gym|weights)\b/i.test(title)) return 'strength';
  if (/\brace\b|wettkampf|competition/i.test(title)) return 'competition';
  return kindOf(title);
}

const addDays = (day, n) => new Date(Date.parse(`${day}T12:00Z`) + n * DAY).toISOString().slice(0, 10);
const noon = (day) => `${day}T12:00:00Z`;
const minutes = (iso) => { const [h, m] = fmtTime(iso).split(':').map(Number); return h * 60 + m; };
// Minutes on one day. Something that began the day before starts at 0.
const spanOn = (e, day) => ({ from: wallParts(e.start).day < day ? 0 : minutes(e.start), to: wallParts(e.end).day > day ? 1440 : minutes(e.end) });
const onDay = (e, day) => wallParts(e.start).day <= day && wallParts(Math.max(Date.parse(e.start), Date.parse(e.end) - 1)).day >= day;
const times = (e) => (e.allDay ? 'All day' : `${fmtTime(e.start)}–${fmtTime(e.end)}`);
const blockOf = (e, day, kind = iconOf(e)) => ({ ...spanOn(e, day), kind, title: e.title, time: times(e) });

// The part of the event that lies on the training, or on the first other event.
export function overlapSpan(e, clash) {
  const main = clash.find((c) => isProtected(c.title)) || clash[0];
  const start = e.start > main.start ? e.start : main.start, end = e.end < main.end ? e.end : main.end;
  const min = Math.round((Date.parse(end) - Date.parse(start)) / 60_000), h = Math.floor(min / 60), m = min % 60;
  return { start, end, with: main, words: !h ? `${m} min` : m ? `${h} h ${m} min` : h === 1 ? '1 hour' : `${h} hours` };
}

export function createScreens(store, { accounts }) {
  const cal = () => store.data.cal || { events: {} };
  const emails = () => store.data.emails;
  const today = () => wallParts(Date.now()).day;
  const hidden = (csrf, a, back) => `<input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="version" value="${a.version}"><input type="hidden" name="back" value="${back}">`;
  const events = () => live(cal());

  // Of two events that overlap, the one that could move: an open invitation, then a federation event, then not training.
  const weight = (e) => (inviteOf(store, e.id)?.status === 'pending' ? 4 : 0) + (e.origin === 'microsoft' || e.typedByHand ? 2 : 0) + (isProtected(e.title) ? 0 : 1);
  const clashOf = (e) => conflictsOf(cal(), e).filter((o) => { const a = weight(e), b = weight(o); return a > b || (a === b && a > 0 && (e.start > o.start || (e.start === o.start && e.id > o.id))); });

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
  function answerIn(a) {
    const to = openIn(store, a);
    return to && { ...to, account: accounts?.status().find((x) => x.name === to.app || (x.id === 'google' && to.app === 'Gmail'))?.email };
  }
  // data-pick: the script tells the server which time she picked when she copies or opens.
  const webLink = (to, text, cls, choice = '') => `<a class="btn ${cls} text-strong" href="${esc(to.url)}" target="_blank" rel="noopener noreferrer" data-open${choice && ` data-pick="${choice}"`}>${text}</a>`;
  // The script builds the link when she taps, from the text as it is then. See /go in web.mjs.
  const writeLink = (a, to, text, choice = '') => `<a class="btn btn-main text-strong" href="/go" target="_blank" data-write="${text}" data-app="${to.app}" data-to="${esc(a.to)}" data-subject="${esc(a.subject)}" data-web="${esc(to.url)}"${choice && ` data-pick="${choice}"`}>Open in ${to.app}</a>`;

  function draft(a, body, id, choice = '') {
    const to = answerIn(a);
    const write = canWrite(to);
    return `<div class="draft"><p class="text-label soft">Reply to ${esc(a.to)}</p><p class="draft-text text-body" id="${id}">${esc(body)}</p>
      <div class="btn-row">${write ? writeLink(a, to, id, choice) : ''}<button type="button" class="btn ${write ? '' : 'btn-main'} text-strong" data-copy="${id}"${choice && ` data-pick="${choice}"`}>Copy reply</button></div>
      ${status(statusOf(a))}<p class="text-label live" role="status"></p>
      ${!to ? `<p class="text-label soft">${NO_LINK}</p>` : write && to.account ? `<p class="text-label soft">Check that "From" is <strong>${esc(to.account)}</strong>. An answer from another account is not noticed here.</p>` : ''}</div>`;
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
      ${to ? webLink(to, `Accept anyway in ${to.app}`, free.length ? 'btn-quiet' : 'btn-main', `o${a.options.findIndex((o) => o.response === 'accept')}`) : `<p class="text-label soft">${NO_LINK}</p>`}${status(statusOf(a))}<p class="text-label live" role="status"></p>`;
    return `<form class="clash" method="post" action="/action/${a.id}">${hidden(csrf, a, back)}
      ${board(id, days, { open: mine >= 0 ? mine : days.findIndex((d) => d.clash), range: hoursOf(days.flatMap((d) => d.blocks), band), over: band, choose: true })}
      ${days.map((d, n) => `<div class="panel panel-${n}">${d.clash ? asked : draft(a, d.o.body, `r-${a.id}-${d.i}`, `o${d.i}`)}</div>`).join('')}${dismissButton}</form>`;
  }

  function inviteForm(m, csrf, back) {
    if (m.clash.length) return clashForm(m, csrf, back);
    const to = answerIn(m.a);
    return `<form class="stack" method="post" action="/action/${m.a.id}">${hidden(csrf, m.a, back)}<p class="text-body">${esc(fmtWhen(m.e))}. It overlaps with nothing.</p>
      ${to ? webLink(to, `Answer in ${to.app}`, 'btn-main btn-wide') : `<p class="text-label soft">${NO_LINK}</p>`}${status(statusOf(m.a))}<p class="text-label live" role="status"></p>${dismissButton}</form>`;
  }

  function original(mail, isOpenNow) {
    if (!mail) return '';
    return `<details class="original"${isOpenNow ? ' open' : ''}><summary class="text-label">${ico('mail')}Original email</summary><p class="draft-text text-body">${esc(mail.text)}</p>
      <p class="links text-label"><a class="source-link" href="/mail/${mail.id}">Whole conversation</a>${mail.open ? `<a class="source-link" href="${esc(mail.open.url)}" target="_blank" rel="noopener noreferrer" data-open>${mail.open.app} on the web</a>` : ''}</p></details>`;
  }
  const sourceOf = (e) => emails()[e.sources.at(-1)];
  const hasBrief = (e) => !['empty', null].includes(briefStatus(store, e));

  // What one matter shows, in a drawer or as a page of its own.
  function matterBody(m, csrf, back) {
    if (m.e) {
      const mail = sourceOf(m.e);
      return `${inviteForm(m, csrf, back)}${hasBrief(m.e) ? `<a class="source-link text-label" href="/brief/${m.e.id}">${ico('meeting')}Meeting brief</a>` : ''}${mail ? original(mail) : '<p class="text-label soft">From the federation calendar. There is no email for it here.</p>'}`;
    }
    return `<div class="stack">${m.d.suspicious ? notice('suspicious', 'This email looks suspicious', 'Nothing it asks for was done.') : ''}<p class="text-body">${esc(upper(m.d.summary))}</p>${m.a ? mailForm(m.a, csrf, back) : ''}${original(emails()[m.d.emailId])}</div>`;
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
    if (hasBrief(e)) return add(`brief-${e.id}`, () => drawer(`brief-${e.id}`, e.title, [fmtWhen(e), e.location].filter(Boolean).join(', '), briefBody(e, csrf)));
    const mail = sourceOf(e);
    return mail && add(`event-${e.id}`, () => drawer(`event-${e.id}`, e.title, [fmtWhen(e), e.location].filter(Boolean).join(', '), `${a ? status(statusOf(a)) : ''}${original(mail, true)}`));
  }

  function eventRow(e, csrf, drawers, withDate) {
    const clash = clashOf(e);
    const a = inviteOf(store, e.id);
    const cancelled = e.status === 'cancelled', declined = cancelled && e.answer?.value === 'declined';
    const last = e.allDay && fmtDay(Date.parse(e.end) - DAY / 2);
    const when = !withDate ? '' : !e.allDay ? times(e) : last === fmtDay(e.start) ? 'All day' : `Until ${last}`;
    const more = [when, e.location, !cancelled && hasBrief(e) ? (briefStatus(store, e) === 'ready' ? 'Brief ready' : 'Meeting brief') : ''].filter(Boolean).join(', ');
    const sub = [
      clash.length ? `<span class="text-label over">Overlaps with ${esc(clash.map((c) => c.title).join(', '))}</span>` : '',
      cancelled && !declined ? '<span class="text-label">Cancelled</span>' : a ? status(statusOf(a)) : '',
      more ? `<span class="text-label soft">${esc(more)}</span>` : '',
    ].join('');
    return row({ icon: cancelled ? 'cancelled' : clash.length ? 'clash' : iconOf(e), title: e.title, sub, side: withDate ? fmtDay(e.start) : times(e), cls: cancelled ? 'agenda-cancelled' : '', drawer: detail(e, csrf, 'calendar', drawers) });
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

  function todayScreen(csrf, note) {
    const drawers = new Map();
    const home = homeOf(store);
    const first = decisions(store).find((d) => d.key === home.summary.key);
    for (const d of [first, ...home.also].filter(Boolean)) { const m = matter(d); drawers.set(idOf(m), matterDrawer(m, csrf, 'today')); }
    let drawing = '';
    if (home.overlap) {
      const m = matter(first), day = wallParts(m.e.start).day, over = overlapSpan(m.e, m.clash);
      drawing = `<div class="today-peek">${peek({ day: fmtDay(m.e.start), words: `${over.words} overlap`, over: spanOn(over, day), drawer: idOf(m), blocks: [...m.clash.map((c) => blockOf(c, day)), blockOf(m.e, day, 'clash')] })}</div>`;
    }
    const whole = home.day.allDay.map((s) => eventRow(cal().events[s.id], csrf, drawers));
    const steps = daySteps(home.day.steps, csrf, drawers);
    const inbox = row({ title: `All emails (${Object.keys(store.data.items).length})`, side: home.more ? `${home.more} more open` : '', href: '/inbox' });
    const body = `<header class="page-head"><h1 class="text-large">Today</h1><span class="text-label soft">${esc(fmtDay(Date.now()))}</span></header>${result(note)}${sentence(home.summary.parts, csrf, drawers)}${drawing}
      ${section(home.also.length ? (first ? 'Also open for you' : 'Open for you') : 'Emails', rows([...home.also.map((d) => matterRow(matter(d))), inbox]))}
      ${section('Your day', `${whole.length ? `<div class="all-day">${rows(whole)}</div>` : ''}${steps.length ? dayLine(steps) : whole.length ? '' : '<p class="text-body soft">Nothing planned.</p>'}`)}`;
    return { body, drawers: [...drawers.values()].join('') };
  }

  // ---- Calendar ----
  function calendarScreen(csrf, note, extra = '') {
    const drawers = new Map();
    const days = Array.from({ length: 5 }, (_, i) => addDays(today(), i));
    const everything = Object.values(cal().events).sort((a, b) => a.start.localeCompare(b.start));
    const now = new Date().toISOString();
    const clashes = events().filter((e) => e.end > now && clashOf(e).length);
    const inView = clashes.filter((e) => days.some((d) => onDay(e, d)));
    const drawn = inView.find((e) => wallParts(e.start).day >= days[0]) || null; // the two lines across the board belong to the first overlap
    const held = events().filter((e) => inviteOf(store, e.id)?.status === 'pending' && pickedTime(store, inviteOf(store, e.id))).map((e) => ({ ...e.asked, title: e.title }));
    const cols = days.map((d) => {
      const list = events().filter((e) => !e.allDay && onDay(e, d));
      const label = fmtDay(noon(d)), over = inView.filter((e) => wallParts(e.start).day === d);
      const meetings = list.filter((e) => iconOf(e) === 'meeting');
      const main = over.length ? `${overlapSpan(over[0], clashOf(over[0])).words.replace('hours', 'h')} overlap` : d === days[0] ? 'Today' : meetings.length === 1 ? short(meetings[0].title, 22) : meetings.length ? `${meetings.length} meetings` : list.length ? 'No meetings' : 'Nothing planned';
      return {
        clash: drawn && wallParts(drawn.start).day === d, short: label.slice(0, 3), long: label, sub: String(Number(d.slice(8))), subLong: main,
        blocks: [...list.map((e) => blockOf(e, d, clashOf(e).length ? 'clash' : iconOf(e))).sort((x, y) => (x.kind === 'clash') - (y.kind === 'clash')), ...held.filter((h) => wallParts(h.start).day === d).map((h) => blockOf(h, d, 'free'))],
      };
    });
    const band = drawn && spanOn(overlapSpan(drawn, clashOf(drawn)), wallParts(drawn.start).day);
    const open = Math.max(0, cols.findIndex((c) => c.clash));
    const lists = days.map((d, i) => {
      const list = everything.filter((e) => onDay(e, d)).map((e) => [e.allDay ? '' : e.start, eventRow(e, csrf, drawers)]);
      for (const h of held) if (wallParts(h.start).day === d) list.push([h.start, row({ icon: 'free', title: h.title, sub: '<span class="text-label soft">You picked this time. Not agreed yet.</span>', side: times(h) })]);
      list.sort((x, y) => x[0].localeCompare(y[0]));
      return `<section class="section day-list list-${i}"><h2 class="text-heading section-head">${esc(new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(noon(d))).replace(',', ''))}</h2>${list.length ? rows(list.map((x) => x[1])) : '<p class="text-body soft">Nothing planned.</p>'}</section>`;
    }).join('');
    // After these five days: everything except training for two weeks, then only what the federation sent.
    const end = wallToDate(addDays(today(), 5)).toISOString(), twoWeeks = wallToDate(addDays(today(), 14)).toISOString();
    const later = everything.filter((e) => e.start >= end && (e.start < twoWeeks ? !isProtected(e.title) || clashOf(e).length : e.origin === 'microsoft')).slice(0, 15);

    const week = [1, 2, 3].includes(new Date(noon(days[0])).getUTCDay()) ? 'this week' : 'in the next five days';
    const after = clashes.filter((e) => !inView.includes(e));
    const target = inView[0] && detail(inView[0], csrf, 'calendar', drawers);
    const words = `${count(inView.length)} ${inView.length === 1 ? 'overlap' : 'overlaps'}`;
    const conclusion = inView.length
      ? `${target ? `<button type="button" class="fact fact-clash"${opens(target)}>${ico('clash')}${words}</button>` : `<span class="fact fact-clash">${ico('clash')}${words}</span>`} ${week}, ${inView.length > 1 ? 'the first ' : ''}${onWord(wallParts(inView[0].start).day)}.`
      : `<span class="fact">No overlaps</span> ${week}.${after.length ? ` ${count(after.length)} later, ${after.length > 1 ? 'the first ' : ''}on <span class="fact">${esc(fmtDay(after[0].start))}</span>.` : ''}`;
    const body = `<header class="page-head"><h1 class="text-large">Calendar</h1></header>${result(note)}<p class="day-summary text-summary">${conclusion}</p>
      <div class="week">${board('week', cols, { open, range: hoursOf(cols.flatMap((c) => c.blocks), band), over: band })}${lists}</div>
      ${later.length ? section('Later', rows(later.map((e) => eventRow(e, csrf, drawers, true)))) : ''}${extra}`;
    return { body, drawers: [...drawers.values()].join('') };
  }

  // ---- All emails ----
  function inboxScreen(note, extra = '') {
    const open = decisions(store).map(matter), mine = new Set(open.map((m) => m.a?.threadId || emails()[m.d.emailId]?.threadId));
    const rest = ranked(store).filter((i) => !mine.has(i.threadId));
    const closed = Object.values(store.data.actions).filter((a) => a.status !== 'pending').toReversed();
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
    const body = `<div class="stack">${item?.suspicious ? notice('suspicious', 'This email looks suspicious', 'Nothing it asks for was done.') : ''}<p class="draft-text text-body">${esc(mail.text)}</p>${mail.open ? `<a class="source-link text-label" href="${esc(mail.open.url)}" target="_blank" rel="noopener noreferrer" data-open>${ico('mail')}${mail.open.app} on the web</a>` : ''}</div>
      <div id="draft">${a ? `<section class="section">${e ? `<h2 class="text-heading">${esc(e.title)}</h2><p class="text-label soft section-head">${esc(fmtWhen(e))}</p>${inviteForm(ofInvite(a), csrf, 'mail')}` : mailForm(a, csrf, 'mail')}</section>` : last ? `<p class="section">${status(statusOf(last))}</p>` : ''}</div>
      ${others.length ? section('Same conversation', rows(others.map((o) => row({ title: nameOf(o.from), sub: `<span class="row-line text-label soft">${esc(o.subject)}</span>`, side: fmtDay(o.date), href: `/mail/${o.id}` })))) : ''}`;
    return single(mail.subject, `${esc(nameOf(mail.from))}, ${esc(fmtDay(mail.date))} ${fmtTime(mail.date)}<br>To ${esc(nameOf(mail.to))}`, body, note);
  }

  return { todayScreen, calendarScreen, inboxScreen, invitePage, briefPage, mailPage };
}
