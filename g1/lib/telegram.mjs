import crypto from 'node:crypto';
import { dismiss, edit, inviteOf, isOpen, pendingFor, pick, pickedTime } from './actions.mjs';
import { conflictsOf, fmtDay, fmtTime, fmtWhen, live, wallParts } from './calendar.mjs';
import { describeInvite } from './invites.mjs';
import { SECTIONS, briefState, canBrief, dueBriefs, prepareBrief, setGoal, upcoming } from './brief.mjs';
import { decisions, freeTimes, goalOf, matter, nameOf, summaryOf } from './home.mjs';
import { NO_LINK, canWrite, openIn } from './links.mjs';
import { statusOf } from './status.mjs';
import { ranked } from './triage.mjs';

const OWNER_LABEL = { athlete: 'You decide', manager: 'Manager', none: 'No action' };
const COMMANDS = { today: 'open your day', brief: 'what matters now', prep: 'prepare for a meeting', week: 'your next 7 days', all: 'all emails' };
const HELP = Object.entries(COMMANDS).map(([k, v]) => `/${k}: ${v}`).join('\n');
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const sameText = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function createBot(store, { token, api = 'https://api.telegram.org', publicUrl = '', log = console.log, retryMs = 1000 }) {
  let stopped = false;
  let abort = new AbortController();
  let pairing = { code: crypto.randomBytes(6).toString('hex'), tries: 0 };
  const bot = { username: null, get pairingCode() { return pairing.code; } };

  async function callOnce(method, body, signal) {
    let res;
    try {
      res = await fetch(`${api}/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
    } catch (err) {
      throw new Error(`Telegram ${method}: ${err.name === 'AbortError' ? 'stopped' : 'no connection'}`); // never log the URL, it holds the token
    }
    const json = await res.json().catch(() => ({}));
    if (!json.ok) throw Object.assign(new Error(`Telegram ${method}: ${json.description || res.status}`), { status: res.status, retryAfter: json.parameters?.retry_after });
    return json.result;
  }

  // A lost card would hide a draft from her, so short outages are retried.
  // A card shown twice is harmless: each draft version can be sent only once.
  async function call(method, body = {}, signal) {
    for (let attempt = 1; ; attempt++) {
      try { return await callOnce(method, body, signal); } catch (err) {
        const temporary = !err.status || err.status === 429 || err.status >= 500;
        if (method === 'getUpdates' || stopped || !temporary || attempt === 4) throw err;
        await new Promise((r) => setTimeout(r, err.retryAfter ? err.retryAfter * 1000 : retryMs * 2 ** (attempt - 1)));
      }
    }
  }

  const message = (text, buttons) => ({
    chat_id: store.data.ownerId, text: cut(text, 4000), link_preview_options: { is_disabled: true },
    ...(buttons && { reply_markup: { inline_keyboard: buttons } }),
  });
  const say = (text, buttons) => call('sendMessage', message(text, buttons));

  // Opens the website inside Telegram and logs her in (see /app in web.mjs).
  const pageButton = (text, path) => ({ text, web_app: { url: `${publicUrl}/app?to=${encodeURIComponent(path)}` } });
  const mailButton = (text, id) => (publicUrl ? pageButton(text, `/mail/${id}`) : { text, callback_data: `mail:${id}` });
  const sourceButton = (id) => [mailButton('Original email', id)];

  // Copy, then jump to the email. Telegram's copy button takes 256 characters; longer texts come as their own message.
  function answerButtons(a, body, choice = '') {
    const to = openIn(store, a);
    return [
      ...(body ? [body.length <= 256 ? { text: 'Copy reply', copy_text: { text: body } } : { text: 'Copy reply', callback_data: `copy${choice}:${a.id}:${a.version}` }] : []),
      // Telegram cannot open the Outlook app itself, the website can (see eventLink in screens.mjs).
      ...(to ? [a.kind !== 'invite' ? { text: `${to.app} on the web`, url: to.url } : publicUrl && to.app === 'Outlook' ? pageButton('Accept or decline', `/invite/${a.id}`) : { text: `Accept or decline in ${to.app}`, url: to.url }] : []),
    ];
  }
  const dismissButton = (a) => ({ text: 'Dismiss', callback_data: `dismiss:${a.id}:${a.version}` });

  // The card as it should look now. `before` is the old time of a moved meeting, `note` a reminder that belongs to it.
  function cardOf(a, { before, note } = {}) {
    const item = store.data.items[a.threadId];
    const e = a.kind === 'invite' && store.data.cal.events[a.eventId];
    const [text, buttons] = a.status === 'pending' ? (e ? inviteCard(a, before) : itemCard(item, a))
      : [[...(e ? [e.title, fmtWhen(e)] : [item?.from || a.to, item?.summary || a.subject]), '', statusOf(a).text].join('\n')];
    return [note ? `${text}\n\n${note}` : text, buttons];
  }
  const printOf = (card) => crypto.createHash('sha256').update(JSON.stringify(card)).digest('hex').slice(0, 12);

  // Returns false if Telegram no longer allows it (after 48 hours).
  const remove = (id) => call('deleteMessage', { message_id: id, chat_id: store.data.ownerId }).then(() => true, (err) => { log(err.message); return false; });

  // One card per matter: when it is shown again further down, the older one goes away.
  async function dropCards(a) {
    const old = a.cards || [];
    for (const v of store.data.views || []) if (v.open === a.id) v.open = null;
    a.cards = [];
    for (const c of old) if (!(await remove(c.id ?? c))) a.cards.push(c);
    store.save();
  }

  // Remembers where the card is, so that it can follow the status.
  async function sayCard(a, { before, note } = {}) {
    const extra = { ...(before?.start && { before: { start: before.start, end: before.end } }), ...(note && { note }) };
    const card = cardOf(a, extra);
    const sent = await say(...card);
    if (!sent?.message_id) return;
    await dropCards(a);
    a.cards = [...a.cards, { id: sent.message_id, print: printOf(card), ...extra }].slice(-5);
    store.save();
  }

  // Lists: the brief, or several calendar updates. One message each. "Open 1" shows the card
  // in the same message, and "Back" returns to the list.
  const openButtons = (keys) => {
    const all = keys.flatMap((key, i) => (key ? [{ text: `Open ${i + 1}`, callback_data: `open:${key}` }] : []));
    return Array.from({ length: Math.ceil(all.length / 3) }, (_, i) => all.slice(i * 3, i * 3 + 3));
  };
  const itemOf = (emailId) => Object.values(store.data.items).find((i) => i.sources.includes(emailId));
  const today = () => wallParts(Date.now()).day;

  function viewOf(v) {
    const a = store.data.actions[v.open];
    const item = !a && v.open && itemOf(v.open);
    if (a || item) {
      const [text, buttons = []] = a ? cardOf(a, v.rows?.find((r) => r.action === a.id)) : itemCard(item);
      return [text, [...buttons, [{ text: '‹ Back', callback_data: 'back' }]]];
    }
    return v.rows ? updatesList(v.rows) : briefList();
  }

  async function sayView(v) {
    const card = viewOf(v);
    const sent = await say(...card);
    if (!sent?.message_id) return;
    const views = store.data.views || [];
    const old = v.rows ? [] : views.filter((x) => !x.rows); // there is one brief at a time
    store.data.views = [...views.filter((x) => !old.includes(x)), { ...v, id: sent.message_id, print: printOf(card), day: today() }].slice(-6);
    store.save();
    for (const x of old) await remove(x.id);
  }

  // Brings the messages in the chat up to date: answered, changed, dismissed, or a new website address.
  async function refresh() {
    if (!bot.ready()) return;
    const update = async (c, card) => {
      const print = printOf(card);
      if (c.print === print) return;
      try { await call('editMessageText', { ...message(...card), message_id: c.id }); } catch (err) {
        log(err.message);
        if (err.status !== 400) return; // try again next time; 400 means the message is gone
      }
      c.print = print;
      store.save();
    };
    for (const a of Object.values(store.data.actions)) {
      if (a.cards) a.cards = a.cards.map((c) => (typeof c === 'number' ? { id: c } : c)); // saved by an earlier version
      for (const c of a.cards || []) await update(c, cardOf(a, c));
    }
    // Yesterday's brief stays as it was, unless she opens something in it.
    for (const v of store.data.views || []) if (v.rows || v.open || v.day === today()) await update(v, viewOf(v));
  }
  let refreshing = Promise.resolve();
  bot.refreshCards = () => (refreshing = refreshing.then(refresh).catch((err) => log(err.message)));

  function inviteCard(a, before) {
    const { e, clash } = describeInvite(store, a);
    const other = a.options.filter((o) => o.response === 'counter');
    const picked = pickedTime(store, a);
    const option = picked && other.find((o) => o.start === picked.start);
    const source = e.sources.at(-1);
    const to = openIn(store, a);
    const lines = [
      clash.length ? `${e.title} ${before?.start ? 'has moved and now overlaps' : 'overlaps'} with ${clash.map((c) => c.title).join(' and ')}.` : `${before?.start ? 'Moved' : 'Invitation'}: ${e.title}`,
      '', fmtWhen(e), `${e.organizerName || e.organizer}${e.location ? `, ${/^online$/i.test(e.location) ? 'online' : e.location}` : ''}`,
      ...(before?.start ? [`Before: ${fmtWhen({ ...e, ...before })}`] : []),
      ...(clash.length ? [freeTimes(other.length)] : []),
      ...(picked ? [`You picked ${fmtDay(picked.start)}, ${fmtTime(picked.start)}.`] : []),
      // Without a website she reads the reply here.
      ...(option && !publicUrl ? ['', `Reply to ${a.to}:`, option.body] : []),
      '', statusOf(a).text, ...(to ? [] : [NO_LINK]),
    ];
    const rows = clash.length && publicUrl ? [[pageButton(other.length ? 'Compare times' : 'See the day', `/invite/${a.id}`)]]
      : [...(clash.length && other.length ? [other.map((o) => ({ text: o.label, callback_data: `o${a.options.indexOf(o)}:${a.id}:${a.version}` }))] : []),
        answerButtons(a, option?.body, option ? a.options.indexOf(option) : '')];
    return [lines.join('\n'), [...rows.filter((x) => x.length), [dismissButton(a)], ...(source && !(clash.length && publicUrl) ? [sourceButton(source)] : [])]];
  }

  function itemCard(item, a) {
    const lines = [
      // The same sentence as on the home screen.
      matter(store, { who: nameOf(item.from), ask: item.ask, deadline: item.deadline, suspicious: item.suspicious, reply: Boolean(a) }).map((p) => p.text ?? p).join(''),
      '', item.summary, item.from,
      ...(item.owner === 'manager' ? ['For your manager.'] : []),
      ...(item.suspicious ? ['', 'I did not follow anything it asks for.'] : []),
      ...(a ? ['', `Draft to ${a.to}:`, a.body, '', statusOf(a).text, ...(openIn(store, a) ? [] : [NO_LINK])] : []),
    ];
    // The page opens the app with the reply filled in, and shows the original email.
    const write = a && publicUrl && canWrite(openIn(store, a));
    return [lines.join('\n'), [
      ...(write ? [[pageButton(`Answer in ${openIn(store, a).app}`, `/mail/${item.sources[0]}#draft`)]] : []),
      ...(a ? [write ? answerButtons(a, a.body).slice(0, 1) : answerButtons(a, a.body), [{ text: 'Change', callback_data: `edit:${a.id}:${a.version}` }, dismissButton(a)]] : []),
      ...(write ? [] : [sourceButton(item.sources[0])]),
    ]];
  }

  // Two lines for a list: what it is about, and when.
  const overlaps = (e) => conflictsOf(store.data.cal, e).map((c) => c.title).join(' and ');
  const eventLines = (e, title = e.title) => `${title}\n${fmtWhen(e)}${overlaps(e) ? ` · overlaps with ${overlaps(e)}` : ''}`;

  // The sentence of the home screen, then what is open, then her day.
  function briefList() {
    const mine = decisions(store);
    const top = mine.slice(0, 3);
    const manager = ranked(store).filter((i) => i.owner === 'manager' && isOpen(store, i)).length;
    const rest = [mine.length > top.length && `${mine.length - top.length} more for you`, manager && `${manager} for your manager`].filter(Boolean);
    const rows = top.map((d, n) => {
      const e = d.eventId && store.data.cal.events[d.eventId];
      if (e) return `${n + 1}. ${e.title}\n${fmtWhen(e)} · ${d.who}`;
      return `${n + 1}. ${cut(d.who, 40)}${d.deadline ? ` · by ${fmtDay(`${d.deadline}T12:00:00Z`)}` : ''}\n${d.suspicious ? 'Suspicious. ' : ''}${cut(d.ask ? d.ask[0].toUpperCase() + d.ask.slice(1) : d.summary, 110)}`;
    });
    return [[
      summaryOf(store).text,
      ...(top.length ? ['', 'Open for you', rows.join('\n\n')] : []),
      ...(rest.length ? ['', `${rest.join(', ')}.`] : []),
      ...(store.data.cal ? ['', agenda(1)] : []),
    ].join('\n'), [
      ...openButtons(top.map((d) => d.key)),
      ...(publicUrl && rest.length ? [[pageButton('All emails', '/inbox')]] : []),
    ]];
  }

  // Invitations to answer come first, with a number. The rest is only for information.
  function updatesList(rows) {
    const ask = rows.filter((r) => r.action);
    const info = rows.filter((r) => !r.action);
    const shownAsk = ask.slice(0, 6);
    const shownInfo = info.slice(0, 6);
    const more = rows.length - shownAsk.length - shownInfo.length;
    const closed = (r) => { const a = store.data.actions[r.action]; return a?.status === 'pending' ? '' : `\n${a ? statusOf(a).text : 'No longer needed'}`; };
    return [[
      `${rows.length} calendar updates${ask.length ? `, ${ask.length} to answer` : ''}`,
      ...shownAsk.map((r, i) => `${i + 1}. ${r.text}${r.note ? `\n${r.note}` : ''}${closed(r)}`),
      ...shownInfo.map((r) => `${r.text}${r.note ? `\n${r.note}` : ''}`),
      ...(more > 0 ? [`${more} more in your calendar.`] : []),
    ].join('\n\n'), [
      ...openButtons(shownAsk.map((r) => store.data.actions[r.action]?.status === 'pending' && r.action)),
      ...(publicUrl ? [[pageButton('Calendar', '/calendar')]] : []),
    ]];
  }

  function agenda(days) {
    if (!store.data.cal) return 'No calendar yet.';
    const now = Date.now();
    const until = wallParts(now + (days - 1) * 86_400_000).day;
    const today = wallParts(now).day;
    const groups = {};
    for (const e of live(store.data.cal)) {
      const day = wallParts(e.start).day;
      const lastDay = wallParts(Date.parse(e.end) - 1).day;
      if (lastDay < today || day > until) continue;
      (groups[day < today ? today : day] ||= []).push(`${e.allDay ? 'All day' : `${fmtTime(e.start)}–${fmtTime(e.end)}`}  ${e.title}${e.status === 'tentative' ? ' (tentative)' : ''}${conflictsOf(store.data.cal, e).length ? ' · conflict' : ''}`);
    }
    return Object.keys(groups).sort().map((d) => `${d === today ? 'Today' : fmtDay(`${d}T12:00:00Z`)}\n${groups[d].join('\n')}`).join('\n\n') || 'Nothing in your calendar.';
  }

  // Every line ends with the number of the email it comes from.
  bot.sendPrep = async (e) => {
    const b = await prepareBrief(store, e);
    const refs = [];
    const ref = (id) => { if (!refs.includes(id)) refs.push(id); return `[${refs.indexOf(id) + 1}]`; };
    const goal = goalOf(e);
    const lines = [`${e.title}, ${fmtTime(e.start)}`, ...(goal ? [`${goal.own ? 'Your goal' : 'Suggested goal'}: ${goal.text}`] : []), '', `${fmtWhen(e)}${e.location ? ` · ${e.location}` : ''}${e.status === 'tentative' ? ' · tentative' : ''}`];
    if (goal && !goal.own) lines.push(`Goal from email ${ref(goal.emailId)}`); // not in the first lines, which the lock screen shows
    if (!b.contact) lines.push('', 'I found no emails with these people, so there is nothing to summarise.');
    for (const [key, name] of Object.entries(SECTIONS)) {
      const rows = key === 'who' && b.contact ? [`${b.contact.text}. Last email ${fmtDay(b.contact.last)}. ${ref(b.contact.emailId)}`] : [];
      for (const p of b.points.filter((x) => x.section === key && key !== 'goal')) rows.push(`• ${p.text} ${ref(p.emailId)}`);
      if (rows.length) lines.push('', name, ...rows);
    }
    if (b.contact && b.by === 'rules') lines.push('', 'Original sentences, not summarised by AI.');
    const emails = refs.map((id, i) => mailButton(`Email ${i + 1}`, id));
    const buttons = Array.from({ length: Math.ceil(emails.length / 3) }, (_, i) => emails.slice(i * 3, i * 3 + 3));
    const invite = inviteOf(store, e.id); // she may open the brief before she has answered
    const answer = invite?.status === 'pending' ? answerButtons(invite) : [];
    if (answer.length) lines.push('', 'You have not answered this invitation yet.');
    await say(lines.join('\n'), [...(answer.length ? [answer] : []), ...buttons, [{ text: e.goal ? 'Change my goal' : 'Set my goal', callback_data: `goal:${e.id}` }]]);
  };

  bot.sendDueBriefs = async () => {
    if (!bot.ready()) return;
    for (const e of dueBriefs(store)) {
      e.briefSent = e.start; // marked first, so a slow answer cannot send it twice
      store.save();
      await bot.sendPrep(e).catch((err) => { e.briefSent = null; store.save(); throw err; });
    }
  };

  // Everything that happened to one event since the last sync, as one row.
  function rowOf(e, list) {
    const n = list.findLast((x) => ['added', 'moved', 'cancelled'].includes(x.type)) || list[0];
    const moved = !list.some((x) => x.type === 'added') && list.find((x) => x.type === 'moved'); // she never saw the time before
    const place = list.findLast((x) => x.type === 'whereabouts');
    const a = ['added', 'moved'].includes(n.type) && Object.values(store.data.actions).find((x) => x.kind === 'invite' && x.eventId === e.id && x.status === 'pending');
    const text = n.type === 'cancelled' ? `Cancelled: ${e.title}\n${fmtWhen(e)}. The time is free again.`
      : n.type === 'linked' ? `Already in your calendar: ${e.title}\n${fmtWhen(e)}. Not added again.`
        : n.type === 'whereabouts' ? eventLines(e)
          : `${eventLines(e, a ? `${moved ? 'Moved: ' : ''}${e.title}` : `${moved ? 'Moved' : 'Added'}: ${e.title}`)}${moved?.before?.start ? `\nBefore: ${fmtWhen({ ...e, start: moved.before.start, end: moved.before.end })}` : ''}`;
    return {
      text, emailId: n.emailId, quiet: n.type === 'linked' && !place, rank: place ? 0 : ['cancelled', 'moved', 'added', 'linked'].indexOf(n.type) + 1,
      ...(a && { action: a.id }), ...(moved?.before?.start && { before: { start: moved.before.start, end: moved.before.end } }),
      ...(place && { note: `Check your whereabouts: now in ${e.location || 'an unknown place'}${place.before?.location ? `, before in ${place.before.location}` : ''}. If you file them, this may need an update. I cannot do that for you.` }),
    };
  }

  // Tells her what changed in the calendar, without being asked. One sync, one message.
  bot.sendNotices = async (notices) => {
    if (!bot.ready() || !notices.length) return;
    const rows = Object.entries(Object.groupBy(notices, (n) => n.eventId)).map(([id, list]) => rowOf(store.data.cal.events[id], list)).sort((a, b) => a.rank - b.rank);
    if (rows.length > 1) {
      await sayView({ rows });
      for (const r of rows) if (r.action) await dropCards(store.data.actions[r.action]);
      return;
    }
    const [r] = rows;
    if (r.action) await sayCard(store.data.actions[r.action], r);
    else await call('sendMessage', { ...message(r.note ? `${r.text}\n\n${r.note}` : r.text, r.emailId && [sourceButton(r.emailId)]), ...(r.quiet && { disable_notification: true }) });
  };

  bot.sendBrief = () => sayView({});
  // A new athlete connects her accounts first. Without a public address that only works on the computer.
  bot.sendSetup = () => (publicUrl && !store.data.setup?.done ? call('sendMessage', { chat_id: store.data.ownerId, text: 'Set up takes about three minutes: two accounts and your training.', reply_markup: { inline_keyboard: [[pageButton('Set up', '/welcome')]] } }) : bot.sendBrief());

  async function onMessage(msg) {
    const text = msg.text || '';
    if (msg.chat.type !== 'private' || !msg.from) return;
    if (!store.data.ownerId) {
      const code = text.match(/^\/start\s+(\S+)$/)?.[1] || '';
      if (pairing.tries >= 10) return;
      if (!/^[0-9a-f]{12}$/.test(code) || !sameText(code, pairing.code)) { if (code) pairing.tries += 1; return; }
      store.data.ownerId = msg.from.id;
      store.save();
      log('Telegram: paired.');
      await setMenu();
      await say(`Connected. I only answer you. I never send emails: you answer in Gmail or Outlook, and I show the status.\n\n${HELP}`);
      return bot.sendSetup();
    }
    if (msg.from.id !== store.data.ownerId) return; // strangers get no answer at all
    if (store.data.editing?.startsWith('goal:') && text && !text.startsWith('/')) {
      const e = store.data.cal?.events[store.data.editing.slice(5)];
      store.data.editing = null;
      if (!e) return say('That meeting no longer exists.');
      setGoal(store, e, text);
      return say(`Saved for ${e.title}:\n${e.goal}`);
    }
    if (store.data.editing && text && !text.startsWith('/')) {
      const a = edit(store, store.data.editing, text);
      store.data.editing = null;
      store.save();
      if (!a) return say('That draft is already closed.');
      await sayCard(a);
      return bot.refreshCards();
    }
    if (store.data.editing) { store.data.editing = null; store.save(); }
    if (text === '/prep') {
      const next = upcoming(store).filter((e) => briefState(store, e).mails.length).slice(0, 6);
      return next.length ? say('Which meeting?', next.map((e) => [{ text: cut(`${fmtDay(e.start)}, ${fmtTime(e.start)} · ${e.title}`, 60), callback_data: `prep:${e.id}` }])) : say('No meetings with emails in the next two weeks.');
    }
    if (text === '/today') return say(`${summaryOf(store).text}\n\n${agenda(1)}`, publicUrl ? [[pageButton('Open Today', '/')]] : undefined);
    if (text === '/week') return say(agenda(7));
    if (text === '/all') {
      const all = ranked(store);
      const shown = publicUrl ? all.slice(0, 8) : all;
      const rows = shown.map((i) => `${cut(nameOf(i.from), 40)} · ${OWNER_LABEL[i.owner]}${i.deadline ? ` · by ${fmtDay(`${i.deadline}T12:00:00Z`)}` : ''}\n${cut(i.summary, 80)}`);
      if (all.length > shown.length) rows.push(`${all.length - shown.length} more on the website.`);
      return say(rows.join('\n\n') || 'The inbox is empty.', publicUrl && all.length ? [[pageButton('All emails', '/inbox')]] : undefined);
    }
    if (/^(\/brief|\/start|hi|hello|morning|hallo|早)/i.test(text)) return bot.sendBrief();
    return say(HELP);
  }

  async function onTap(q) {
    const answer = (text) => call('answerCallbackQuery', { callback_query_id: q.id, ...(text && { text: cut(text, 190) }) })
      .catch((e) => log(e.message)); // an expired tap must not block the rest
    if (q.from.id !== store.data.ownerId || q.message?.chat?.type !== 'private') return answer();
    const [kind, id, version] = (q.data || '').split(':');
    let view = store.data.views?.find((v) => v.id === q.message.message_id);
    if (kind === 'open' || kind === 'back') {
      if (kind === 'open' && !store.data.actions[id] && !itemOf(id)) return answer('This no longer exists.');
      if (!view) { view = { id: q.message.message_id }; store.data.views = [...(store.data.views || []), view].slice(-6); } // an old list
      Object.assign(view, { open: kind === 'open' ? id : null, day: today() });
      store.save();
      await answer();
      return bot.refreshCards();
    }
    if (kind === 'mail') {
      await answer();
      const e = store.data.emails[id];
      const body = e?.text.replace(/http(s?):/gi, 'hxxp$1:');
      return e ? say(`${e.subject}\nFrom: ${e.from}\n${e.date.slice(0, 10)}\n\n${cut(body, 3500)}`) : say('Email not found.');
    }
    if (kind === 'prep' || kind === 'goal') {
      const e = store.data.cal?.events[id];
      if (!e || !canBrief(e)) return answer('That meeting no longer exists.');
      if (kind === 'prep') {
        await answer(briefState(store, e).fresh ? '' : 'Reading the emails. This takes a moment.');
        bot.sendPrep(e).catch((err) => log(err.message)); // other taps keep working meanwhile
        return undefined;
      }
      store.data.editing = `goal:${id}`;
      store.save();
      await answer();
      return say(`What do you want to get out of "${e.title}"? Send it as one message.`);
    }
    if (kind === 'edit') {
      const a = store.data.actions[id];
      if (a?.kind !== 'reply' || a.status !== 'pending' || a.version !== Number(version)) return answer('This draft has changed or is closed.');
      store.data.editing = id;
      store.save();
      await answer();
      return say('Send me the new text as one message. I will show it again, ready to copy.');
    }
    const a = store.data.actions[id];
    if (!a) return answer('This draft no longer exists.');
    const copy = kind.match(/^copy(\d?)$/);
    if (copy) {
      if (a.status !== 'pending' || a.version !== Number(version)) return answer('This draft has changed or is closed.');
      const text = copy[1] ? a.options[Number(copy[1])].body : a.body;
      await answer('Copy the next message.');
      return call('sendMessage', { ...message(text), entities: [{ type: 'pre', offset: 0, length: text.length }] });
    }
    // Cards from before this version still have a Send button.
    const result = kind === 'send' ? { stale: a.status === 'pending', message: 'Nothing was sent. Copy the reply and send it from your email.' }
      : kind === 'dismiss' ? dismiss(store, id, version, 'telegram') : pick(store, id, version, kind);
    await answer(result.message);
    if (result.stale && !view) await sayCard(a, a.cards?.at(-1)); // show the newest card right away
    if (result.ok) {
      if (store.data.editing === id) store.data.editing = null;
      if (!view && !a.cards?.some((c) => c.id === q.message.message_id)) a.cards = [...(a.cards || []), { id: q.message.message_id }].slice(-5);
      store.save();
    }
    return bot.refreshCards();
  }

  bot.handle = async (u) => {
    if (u.message) await onMessage(u.message);
    else if (u.callback_query) await onTap(u.callback_query);
  };

  bot.sendLoginCode = (code) => say(`Login code: ${code}\nValid for 5 minutes. If you did not ask for it, ignore this message.`);
  bot.ready = () => Boolean(bot.username && store.data.ownerId);

  // A command can only answer with a message. The button beside the text field opens the page itself.
  async function setMenu() {
    try {
      await call('setMyCommands', { commands: Object.entries(COMMANDS).map(([command, v]) => ({ command, description: v[0].toUpperCase() + v.slice(1) })) });
      if (store.data.ownerId) await call('setChatMenuButton', { chat_id: store.data.ownerId, menu_button: publicUrl ? { type: 'web_app', ...pageButton('Today', '/') } : { type: 'commands' } });
    } catch (err) { log(err.message); }
  }

  bot.start = async () => {
    while (!stopped) {
      try {
        if (!bot.username) {
          bot.username = (await call('getMe')).username;
          bot.refreshCards();
          setMenu();
          log(store.data.ownerId ? `Telegram: @${bot.username} is running.` : `Telegram: open this link on your phone to pair:\n  https://t.me/${bot.username}?start=${pairing.code}`);
        }
        const updates = await call('getUpdates', { offset: store.data.tgOffset, timeout: 25, allowed_updates: ['message', 'callback_query'] }, abort.signal);
        for (const u of updates) {
          store.data.tgOffset = u.update_id + 1; // saved first, so a crash cannot repeat a tap
          store.save();
          await bot.handle(u).catch((e) => log(e.message));
        }
      } catch (err) {
        if (stopped) break;
        log(err.message);
        if (err.status === 401 || err.status === 404) { log('Telegram: the token is wrong. Check TELEGRAM_BOT_TOKEN in .env.'); break; }
        await new Promise((r) => setTimeout(r, (err.retryAfter || 3) * 1000));
      }
    }
  };
  bot.stop = () => { stopped = true; abort.abort(); };
  return bot;
}
