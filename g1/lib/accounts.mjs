import crypto from 'node:crypto';
import fs from 'node:fs';
import { applyEvents, isOwn, readIcs, settings, wallParts, wallToDate, yearWindow } from './calendar.mjs';
import { calendarChanges } from './invites.mjs';
import { calendarLink, gmailLink, outlookLink } from './links.mjs';
import { importBuffer, mailId, removeEmails } from './mail.mjs';
import { readSentAnswers, setAnswer } from './status.mjs';

const DAY = 86_400_000;
const MAIL_DAYS = 14;
const MAIL_MAX = 50;
const WRITE_DAYS = 60; // federation events are copied into Google this far ahead

export const PROVIDERS = {
  microsoft: {
    name: 'Outlook',
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    api: 'https://graph.microsoft.com/v1.0',
    scope: 'openid email offline_access User.Read Mail.Read Calendars.Read',
    needs: ['mail.read', 'calendars.read'],
    extra: { prompt: 'select_account' },
  },
  google: {
    name: 'Google',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    api: 'https://www.googleapis.com',
    gmail: 'https://gmail.googleapis.com',
    scope: 'openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/calendar.events',
    needs: ['gmail.readonly', 'calendar.events'],
    extra: { access_type: 'offline', prompt: 'consent select_account' },
  },
};

// Tokens open her whole inbox. They live in their own file, readable only by this user.
export function createAccounts(store, { file, env = process.env, base, providers = PROVIDERS, fetch: http = fetch, now = Date.now }) {
  let saved = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const flows = new Map();
  const persist = () => {
    for (const p of Object.keys(providers)) if (saved[p]?.email && !settings.ownAddresses.includes(saved[p].email)) settings.ownAddresses.push(saved[p].email);
    if (!file) return;
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(saved), { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  };
  if (Object.keys(saved).length) persist();
  // Second way into Outlook: the private link of a published calendar. Calendar only, no sign-in.
  const link = (env.OUTLOOK_ICS_URL || '').trim().replace(/^webcals?:/i, 'https:');
  const linkOk = /^https:\/\/outlook\.(live|office|office365)\.com\//i.test(link);
  const outlookAddress = (env.OUTLOOK_ADDRESS || '').trim().toLowerCase();
  if (outlookAddress && !settings.ownAddresses.includes(outlookAddress)) settings.ownAddresses.push(outlookAddress);
  const creds = (p) => ({ id: (env[`${p.toUpperCase()}_CLIENT_ID`] || '').trim(), secret: (env[`${p.toUpperCase()}_CLIENT_SECRET`] || '').trim() });
  const redirect = (p) => `${base}/connect/${p}/callback`;

  async function tokenCall(p, form) {
    const { id, secret } = creds(p);
    const res = await http(providers[p].token, { method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: secret, ...form }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(`${providers[p].name} sign-in: ${json.error || res.status}${json.error_description ? ` (${String(json.error_description).split(/[\r\n]/)[0].slice(0, 160)})` : ''}`), { code: json.error });
    return json;
  }
  const keep = (a, t) => Object.assign(a, { access: t.access_token, expires: now() + (t.expires_in - 60) * 1000, ...(t.refresh_token && { refresh: t.refresh_token }) });

  async function api(p, url, { method = 'GET', body, headers = {}, raw = false, allow = [] } = {}) {
    const a = saved[p];
    if (now() > a.expires) {
      try { keep(a, await tokenCall(p, { grant_type: 'refresh_token', refresh_token: a.refresh })); persist(); } catch (err) {
        if (err.code === 'invalid_grant') { a.expired = true; persist(); }
        throw err;
      }
    }
    for (let attempt = 1; ; attempt++) {
      const res = await http(url, { method, headers: { authorization: `Bearer ${a.access}`, ...(body && { 'content-type': 'application/json' }), ...headers }, body: body && JSON.stringify(body) });
      if (res.ok) return raw ? Buffer.from(await res.arrayBuffer()) : res.status === 204 ? null : res.json();
      if (allow.includes(res.status)) return { status: res.status };
      if ((res.status === 429 || res.status >= 500) && attempt < 3) { await new Promise((r) => setTimeout(r, Math.min(Number(res.headers.get('retry-after')) || attempt, 20) * 1000)); continue; }
      const detail = await res.json().catch(() => ({}));
      throw new Error(`${providers[p].name}: ${res.status} ${detail.error?.message || ''}`.slice(0, 250));
    }
  }

  /* ---------- sign-in ---------- */
  function begin(p, session) {
    const { id, secret } = creds(p);
    if (!providers[p] || !id || !secret) return null;
    const state = crypto.randomBytes(24).toString('base64url');
    const verifier = crypto.randomBytes(48).toString('base64url');
    for (const [k, f] of flows) if (now() > f.until) flows.delete(k);
    flows.set(state, { p, session, verifier, until: now() + 10 * 60_000 });
    return `${providers[p].authorize}?${new URLSearchParams({
      client_id: id, response_type: 'code', redirect_uri: redirect(p), scope: providers[p].scope, state,
      code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', ...providers[p].extra,
    })}`;
  }

  async function finish(p, session, params) {
    const f = flows.get(params.get('state'));
    flows.delete(params.get('state'));
    if (!f || f.p !== p || f.session !== session || now() > f.until) throw new Error('This sign-in has expired. Start again.');
    if (params.get('error')) throw new Error(params.get('error') === 'access_denied' ? 'You did not give access. Nothing was connected.' : `${providers[p].name} sign-in: ${params.get('error')} ${(params.get('error_description') || '').slice(0, 160)}`);
    const t = await tokenCall(p, { grant_type: 'authorization_code', code: params.get('code') || '', redirect_uri: redirect(p), code_verifier: f.verifier });
    const granted = String(t.scope || '').toLowerCase();
    if (providers[p].needs.some((s) => !granted.includes(s))) throw new Error('Mail or calendar access is missing. Connect again and tick every box.');
    if (!t.refresh_token) throw new Error('No lasting access was given. Connect again.');
    saved[p] = keep({ active: false }, t);
    const me = await api(p, p === 'google' ? 'https://openidconnect.googleapis.com/v1/userinfo' : `${providers[p].api}/me?$select=mail,userPrincipalName`);
    saved[p].email = String(me.email || me.mail || me.userPrincipalName || '').toLowerCase();
    persist();
  }

  /* ---------- reading ---------- */
  async function pullMail(p, list) {
    const seen = (saved[p].seen ||= []);
    let added = 0;
    // Emails read before there were links are read once more to add them.
    for (const { id, open } of list.filter((x) => !saved[p].linked || !seen.includes(x.id))) {
      const raw = p === 'google'
        ? Buffer.from((await api(p, `${providers.google.gmail}/gmail/v1/users/me/messages/${id}?format=raw`)).raw, 'base64url')
        : await api(p, `${providers.microsoft.api}/me/messages/${encodeURIComponent(id)}/$value`, { raw: true, headers: { prefer: 'IdType="ImmutableId"' } });
      const fresh = await importBuffer(store, raw, { single: true, open });
      added += fresh.length;
      if (!seen.includes(id)) seen.push(id);
    }
    saved[p].seen = seen.slice(-2000);
    saved[p].linked = true;
    persist();
    return added;
  }

  async function readMail(p) {
    const since = new Date(now() - MAIL_DAYS * DAY).toISOString();
    if (p === 'google') {
      const q = new URLSearchParams({ q: `newer_than:${MAIL_DAYS}d {in:inbox in:sent}`, maxResults: MAIL_MAX });
      return pullMail(p, ((await api(p, `${providers.google.gmail}/gmail/v1/users/me/messages?${q}`)).messages || []).map((m) => ({ id: m.id, open: gmailLink(m.id, saved.google.email) })));
    }
    const ids = [];
    for (const [folder, field] of [['inbox', 'receivedDateTime'], ['sentitems', 'sentDateTime']]) {
      const q = new URLSearchParams({ $select: 'id,webLink', $top: MAIL_MAX, $filter: `${field} ge ${since}`, $orderby: `${field} desc` });
      ids.push(...(await api(p, `${providers.microsoft.api}/me/mailFolders/${folder}/messages?${q}`, { headers: { prefer: 'IdType="ImmutableId"' } })).value.map((m) => ({ id: m.id, open: outlookLink(m.webLink) })));
    }
    return pullMail(p, ids);
  }

  // Emails she deleted in Gmail or Outlook leave here too. Archived or moved ones stay.
  // Only what the last 14 days show for certain: an incomplete list deletes nothing.
  async function dropDeleted(p) {
    const since = new Date(now() - MAIL_DAYS * DAY).toISOString(), sure = new Date(now() - (MAIL_DAYS - 1) * DAY).toISOString();
    const mine = Object.values(store.data.emails).filter((m) => m.open?.app === (p === 'google' ? 'Gmail' : 'Outlook') && m.date > sure && !isOwn(m.from.match(/[^\s<>",;]+@[^\s<>",;]+/)?.[0] || ''));
    if (!mine.length) return;
    const forget = (id) => { saved[p].seen = (saved[p].seen || []).filter((x) => x !== id); }; // taken out of the bin, it is read again
    if (p === 'google') {
      const r = await api(p, `${providers.google.gmail}/gmail/v1/users/me/messages?${new URLSearchParams({ q: `newer_than:${MAIL_DAYS}d`, maxResults: 500 })}`); // without bin and spam
      if (r.nextPageToken) return;
      const there = new Set((r.messages || []).map((m) => m.id));
      const remote = (m) => m.open.url.split('#all/')[1];
      const missing = mine.filter((m) => remote(m) && !there.has(remote(m)));
      const ids = new Map(missing.map((m) => [m.id, remote(m)]));
      for (const id of removeEmails(store, missing.map((m) => m.id))) forget(ids.get(id));
      return;
    }
    const prefer = { headers: { prefer: 'IdType="ImmutableId"' } };
    const bin = (await api(p, `${providers.microsoft.api}/me/mailFolders/deleteditems?$select=id`)).id;
    const r = await api(p, `${providers.microsoft.api}/me/messages?${new URLSearchParams({ $select: 'id,internetMessageId,parentFolderId', $top: 500, $filter: `receivedDateTime ge ${since}` })}`, prefer); // every folder, with the bin
    const copies = new Map();
    for (const m of r.value) if (m.internetMessageId) copies.set(mailId(m.internetMessageId), [...(copies.get(mailId(m.internetMessageId)) || []), m]);
    const gone = mine.filter((m) => {
      const found = copies.get(m.id);
      if (found) { m.known = true; return bin && found.every((x) => x.parentFolderId === bin); }
      return m.known && !r['@odata.nextLink']; // deleted for good. Only if it was found by its ID before.
    });
    for (const id of removeEmails(store, gone.map((m) => m.id))) for (const x of copies.get(id) || []) forget(x.id);
  }

  const utc = (t) => new Date(/Z$/.test(t) ? t : `${t.slice(0, 19)}Z`).toISOString();
  function fromGraph(e) {
    const answer = e.responseStatus?.response;
    const day = (t) => wallToDate(t.dateTime.slice(0, 10)).toISOString();
    return {
      key: e.iCalUId || e.id, remoteId: e.id, title: e.subject || '(no title)', location: e.location?.displayName || '',
      organizer: (e.organizer?.emailAddress?.address || '').toLowerCase(), organizerName: e.organizer?.emailAddress?.name || '',
      attendees: (e.attendees || []).map((a) => (a.emailAddress?.address || '').toLowerCase()).filter(Boolean),
      seq: 0, stamp: utc(e.lastModifiedDateTime), cancelled: Boolean(e.isCancelled), allDay: e.isAllDay,
      start: e.isAllDay ? day(e.start) : utc(e.start.dateTime), end: e.isAllDay ? day(e.end) : utc(e.end.dateTime),
      status: ['notResponded', 'tentativelyAccepted'].includes(answer) ? 'tentative' : 'confirmed',
      declined: answer === 'declined', response: answer,
    };
  }
  function fromGoogle(e) {
    const me = e.attendees?.find((a) => a.self)?.responseStatus;
    const at = (t) => (t.date ? wallToDate(t.date) : new Date(t.dateTime)).toISOString();
    return {
      key: e.recurringEventId ? `${e.iCalUID}|${at(e.originalStartTime)}` : e.iCalUID, remoteId: e.id, title: e.summary || '(no title)', location: e.location || '',
      organizer: e.organizer?.self ? '' : (e.organizer?.email || '').toLowerCase(), organizerName: e.organizer?.displayName || '',
      attendees: (e.attendees || []).map((a) => a.email.toLowerCase()),
      seq: e.sequence || 0, stamp: new Date(e.updated).toISOString(), cancelled: false, allDay: Boolean(e.start.date), start: at(e.start), end: at(e.end),
      status: e.status === 'tentative' || ['needsAction', 'tentative'].includes(me) ? 'tentative' : 'confirmed',
      declined: me === 'declined', response: me,
    };
  }

  // Remembers how far a calendar was read. Months that only now came into view, and what is over, are no news.
  function news(p, changes, range) {
    const { cal } = store.data;
    const known = cal.range?.[p]?.to || new Date(now() + 60 * DAY).toISOString(); // 60 days: before the whole year was read
    cal.range = { ...cal.range, [p]: range };
    const today = new Date(now()).toISOString();
    for (const c of changes) { const e = cal.events[c.id]; c.quiet = e.end < today || (c.type === 'added' && e.start >= known); }
    return changes;
  }

  async function readCalendar(p) {
    const { from, to } = yearWindow(now());
    const found = [];
    const links = new Map();
    const series = new Map();
    const own = new Map();
    if (p === 'google') {
      for (let page = ''; page !== undefined;) {
        const q = new URLSearchParams({ singleEvents: 'true', timeMin: from, timeMax: to, maxResults: 2500, ...(page && { pageToken: page }) });
        const r = await api(p, `${providers.google.api}/calendar/v3/calendars/primary/events?${q}`);
        for (const e of r.items) {
          if (e.recurringEventId) series.set(e.id, e.recurringEventId);
          if (e.organizer?.self) own.set(e.id, calendarLink(e.htmlLink, saved.google.email));
        }
        found.push(...r.items.filter((e) => e.status !== 'cancelled' && e.start && !e.extendedProperties?.private?.g1copy).map(fromGoogle));
        page = r.nextPageToken;
      }
    } else {
      const q = new URLSearchParams({ startDateTime: from, endDateTime: to, $top: 500, $select: 'id,seriesMasterId,iCalUId,subject,location,organizer,attendees,lastModifiedDateTime,isCancelled,isAllDay,start,end,responseStatus,webLink' });
      for (let url = `${providers.microsoft.api}/me/calendarView?${q}`; url;) {
        if (!url.startsWith(providers.microsoft.api)) throw new Error('Outlook: unexpected address for the next page');
        const r = await api(p, url, { headers: { prefer: 'outlook.timezone="UTC"' } });
        found.push(...r.value.map(fromGraph));
        for (const e of r.value) { links.set(e.id, outlookLink(e.webLink)); if (e.seriesMasterId) series.set(e.id, e.seriesMasterId); }
        url = r['@odata.nextLink'];
      }
    }
    // She answered in Outlook or Gmail: take that over before comparing the calendars.
    const answered = () => {
      for (const f of found) {
        const e = Object.values(store.data.cal.events).find((x) => x.remote?.[p] === f.remoteId || x.keys.includes(f.key));
        if (e && e.start === f.start && f.organizer && !settings.ownAddresses.includes(f.organizer)) setAnswer(store, e, f.response, p === 'google' ? 'Google Calendar' : 'Outlook');
      }
    };
    answered();
    const changes = applyEvents(store.data.cal, found.filter((e) => !e.declined), { origin: p, window: { from, to } });
    answered(); // also for events that were new or had moved
    for (const e of Object.values(store.data.cal.events)) {
      if (links.get(e.remote?.[p])) e.open = links.get(e.remote[p]);
      if (series.get(e.remote?.[p])) e.series = series.get(e.remote[p]);
      if (p === 'google') { const link = own.get(e.remote?.google); if (link && !e.typedByHand && !e.organizer) e.edit = link; else delete e.edit; }
    }
    return news(p, changes, { from, to });
  }

  async function readLink() {
    let text;
    try {
      const res = await http(link, { headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`answered ${res.status}`);
      text = await res.text();
    } catch (err) { throw new Error(`Outlook link: ${/^answered/.test(err.message) ? err.message : 'no connection'}`); } // never log the link: it opens the calendar
    if (!/^\s*BEGIN:VCALENDAR/.test(text) || !/END:VCALENDAR\s*$/.test(text)) throw new Error('Outlook link: this is not a calendar. Copy the ICS link, not the HTML link.');
    const { from, to } = yearWindow(now());
    const found = readIcs(text, new Date(now())).events.filter((e) => e.end > from && e.start < to && e.busy !== 'FREE').map(({ uid, exception, busy, ...e }) => ({
      ...e, remoteId: e.key, status: busy === 'TENTATIVE' ? 'tentative' : 'confirmed', content: JSON.stringify([e.title, e.start, e.end, e.location, busy, e.cancelled]),
    }));
    return news('link', applyEvents(store.data.cal, found, { origin: 'microsoft', window: { from, to } }), { from, to });
  }

  /* ---------- writing: federation events into Google ---------- */
  const googleId = (e) => `g1${crypto.createHash('sha256').update(e.keys[0]).digest('hex').slice(0, 40)}`; // same event, same id: never two copies
  const when = (e, side) => (e.allDay ? { date: wallParts(e[side]).day } : { dateTime: e[side], timeZone: settings.timeZone });
  const bodyOf = (e) => ({
    summary: e.status === 'cancelled' ? `${e.answer?.value === 'declined' ? 'Declined' : 'Cancelled'}: ${e.title}` : e.title, location: e.location, start: when(e, 'start'), end: when(e, 'end'),
    status: e.status === 'confirmed' ? 'confirmed' : 'tentative', transparency: e.status === 'cancelled' ? 'transparent' : 'opaque',
    description: `Copied from the federation calendar.${e.organizerName || e.organizer ? ` Organiser: ${e.organizerName || e.organizer}` : ''}`,
    extendedProperties: { private: { g1copy: '1' } },
  });
  async function writeGoogle() {
    const url = `${providers.google.api}/calendar/v3/calendars/primary/events`;
    for (const e of Object.values(store.data.cal.events)) {
      if (Date.parse(e.end) < now() || Date.parse(e.start) > now() + WRITE_DAYS * DAY) continue;
      // Her own entry that turned out to be a federation meeting: only time and place follow.
      if (e.typedByHand && e.remote?.google) {
        const body = { start: when(e, 'start'), end: when(e, 'end'), location: e.location };
        const hash = JSON.stringify(body);
        if (e.written === undefined) e.written = hash;
        else if (e.written !== hash) { await api('google', `${url}/${e.remote.google}?sendUpdates=none`, { method: 'PATCH', body, allow: [404, 410] }); e.written = hash; }
        continue;
      }
      if (e.origin !== 'microsoft' || e.remote?.google || (e.status === 'cancelled' && !e.written)) continue;
      const body = bodyOf(e);
      const hash = JSON.stringify(body);
      if (e.written === hash) continue;
      if (!e.written) {
        const made = await api('google', `${url}?sendUpdates=none`, { method: 'POST', body: { id: googleId(e), ...body }, allow: [409] });
        if (made?.status === 409) await api('google', `${url}/${googleId(e)}?sendUpdates=none`, { method: 'PATCH', body, allow: [404, 410] });
      } else await api('google', `${url}/${googleId(e)}?sendUpdates=none`, { method: 'PATCH', body, allow: [404, 410] }); // she deleted it: leave it deleted
      e.written = hash;
      store.save();
    }
    store.save();
  }

  return {
    redirect, begin, finish,
    status: () => Object.entries(providers).map(([id, p]) => ({ id, name: p.name, ready: Boolean(creds(id).id && creds(id).secret), ...(saved[id] && { email: saved[id].email, active: saved[id].active, expired: saved[id].expired, lastSync: saved[id].lastSync, error: saved[id].error }) })),
    link: () => (link ? { ok: linkOk, lastSync: saved.link?.lastSync, error: saved.link?.error } : null),
    anyActive: () => Object.values(saved).some((a) => a.active),
    activate(p) { if (!saved[p]) return false; saved[p].active = true; saved[p].first = true; persist(); return true; },
    disconnect(p) { delete saved[p]; delete store.data.cal?.range?.[p]; persist(); store.save(); },
    forgetMail() { for (const a of Object.values(saved)) Object.assign(a, { seen: [], first: true }); persist(); },
    // Mail first, so an invitation is linked to its email before the calendar shows it.
    async sync(readMails) {
      const notices = [];
      const active = Object.keys(providers).filter((p) => saved[p]?.active && !saved[p].expired);
      const ok = new Set();
      const guard = async (p, fn) => { try { const r = await fn(); ok.add(p); return r; } catch (err) { ok.delete(p); if (saved[p]) saved[p].error = err.message; console.error(err.message); return null; } };
      const useLink = linkOk && !active.includes('microsoft');
      if (useLink) saved.link ||= { first: true };
      const quiet = active.some((p) => saved[p].first) || (useLink && saved.link.first);
      // Her own calendar first: that is how copies typed by hand are recognised.
      if (active.includes('google')) await guard('google', () => readCalendar('google'));
      for (const p of active) await guard(p, async () => { await readMail(p); await dropDeleted(p); });
      notices.push(...await readMails());
      readSentAnswers(store);
      if (active.includes('microsoft') && ok.has('microsoft')) {
        const changes = await guard('microsoft', () => readCalendar('microsoft'));
        notices.push(...calendarChanges(store, changes || [], new Date(now())));
      }
      if (useLink) {
        try {
          notices.push(...calendarChanges(store, await readLink(), new Date(now())));
          saved.link = { lastSync: new Date(now()).toISOString() };
        } catch (err) { saved.link.error = err.message; console.error(err.message); }
      }
      if (ok.has('google')) await guard('google', writeGoogle);
      for (const p of active) if (saved[p] && ok.has(p)) Object.assign(saved[p], { lastSync: new Date(now()).toISOString(), error: null, first: false });
      persist();
      store.save();
      return quiet ? [] : notices; // the first sync brings weeks of old mail: no flood of messages
    },
    // For a test account: puts the sample training plan into the connected Google calendar.
    async addSampleTraining(text) {
      const { Component, parse } = (await import('ical.js')).default;
      for (const c of new Component(parse(text)).getAllSubcomponents('vevent')) {
        const at = (n) => ({ dateTime: c.getFirstPropertyValue(n).toString(), timeZone: settings.timeZone });
        const rule = c.getFirstPropertyValue('rrule');
        const id = `g1s${crypto.createHash('sha256').update(String(c.getFirstPropertyValue('uid'))).digest('hex').slice(0, 40)}`;
        await api('google', `${providers.google.api}/calendar/v3/calendars/primary/events?sendUpdates=none`, { method: 'POST', allow: [409], body: { id, summary: String(c.getFirstPropertyValue('summary')), start: at('dtstart'), end: at('dtend'), ...(rule && { recurrence: [`RRULE:${rule}`] }) } });
      }
    },
  };
}
