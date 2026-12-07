import fs from 'node:fs';
import http from 'node:http';
import { dismiss, edit, pick } from './actions.mjs';
import { addCountdown, changeCountdown, removeCountdown } from './countdown.mjs';
import { canBrief, prepareBrief, setGoal } from './brief.mjs';
import { fmtDay, fmtTime, live } from './calendar.mjs';
import { fileURLToPath } from 'node:url';
import { aiStatus } from './ai.mjs';
import { esc } from './html.mjs';
import { importBuffer, importPath } from './mail.mjs';
import { createScreens } from './screens.mjs';
import { createSetup, setupOf } from './setup.mjs';
import { navbar, result, section, sprite } from './ui.mjs';

const asset = (f) => fs.readFileSync(new URL(`../public/${f}`, import.meta.url));
const ASSETS = { '/design.css': ['text/css', asset('design.css')], '/style.css': ['text/css', asset('style.css')], '/app.js': ['text/javascript', asset('app.js')],
  ...Object.fromEntries(['apple-touch-icon.png', 'favicon-32.png', 'icon-192.png'].map((f) => [`/${f}`, ['image/png', asset(f)]])) }; // served without login: a phone fetches its icon without her session

const DEMO_NOTE = '<p class="demo-note text-label soft">Demo with invented data</p>';
const html = (title, body, drawers = '', nav = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${esc(title)}</title><link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png"><link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><meta name="apple-mobile-web-app-title" content="Athlete"><link rel="stylesheet" href="/design.css"><link rel="stylesheet" href="/style.css"></head><body>${sprite(body + nav + drawers)}<main class="screen">${body}</main>${nav}${drawers}<script src="/app.js"></script></body></html>`;
const page = (title, body) => html(title, body);

export const DEMO = [['1-invitation', 'Federation invitation arrives'], ['2-forwarded', 'Same invitation, forwarded to Gmail'], ['3-moved', 'The meeting moves'], ['4-camp', 'Training camp changes city'], ['5-cancelled', 'A course is cancelled']];
const demoFile = (n) => fs.readFileSync(new URL(`../data/demo/${n}.eml`, import.meta.url));

export function createWeb(store, { auth, triage, accounts, syncNow = async () => {}, startAccount = async () => {}, addTraining = async () => {}, reset = async () => {}, changed = () => {}, publicUrl = '', loginHint, demo = false }) {
  const secure = publicUrl.startsWith('https:');
  const cookie = (name, value, age) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;

  const loginPage = (step, error) => page('Log in', `<div class="login"><h1 class="text-large">Log in</h1>
    ${error ? `<p class="text-body" role="alert">${esc(error)}</p>` : ''}
    ${step === 'code'
      ? `<form class="stack" method="post" action="/login/verify"><p class="field"><label class="text-body" for="code">${esc(loginHint())}</label><input class="text-body" id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required autofocus></p><button class="btn btn-main btn-wide text-strong">Log in</button></form>
         <form method="post" action="/login/code"><button class="btn btn-quiet btn-wide text-strong">Send a new code</button></form>`
      : `<p class="text-body soft">${esc(loginHint())}</p><form method="post" action="/login/code"><button class="btn btn-main btn-wide text-strong">Send code</button></form>`}</div>`);

  // Opened by a button in Telegram. The script sends Telegram's signed data and goes on to the page.
  const DESTINATION = /^\/(?:calendar|inbox|welcome|memory|accounts|ai|notifications|(?:invite|mail|brief)\/[0-9a-z]+(?:#draft)?)?$/;
  const appPage = (to) => page('Opening', `<div class="login" id="telegram" data-to="${esc(to)}"><h1 class="text-large">Opening…</h1><p class="text-body live" role="status"></p><p class="text-label"><a class="source-link" href="/login">Log in with a code</a></p></div>`);

  // Telegram cannot open other apps, but the phone's browser can. The email is in the address after the #,
  // which stays on the phone, so this page needs no login and shows nothing by itself.
  const goPage = page('Opening your email app', `<div class="login" id="go"><h1 class="text-large">Opening…</h1><p class="text-body">If nothing happens, tap the first button.</p>
    <a class="btn btn-main btn-wide text-strong" data-compose hidden></a><a class="btn btn-wide text-strong" data-original hidden>Original email on the web</a><p class="text-label soft" data-after>After sending, go back to Telegram.</p></div>`);

  const screens = createScreens(store, { accounts, demo });
  const show = (title, { body, drawers, views }, here) => html(title, (demo ? DEMO_NOTE : '') + body, drawers, here ? navbar(here, Boolean(accounts), demo, views) : '');
  const setup = createSetup(store, { accounts, startAccount, changed });
  const extra = (s, here) => show(s.title, s, here);
  const fold = (title, body, id = '') => demo ? '' : `<details class="fold section"${id && ` id="${id}"`}><summary class="text-strong">${title}</summary><div class="stack">${body}</div></details>`;
  const post = (action, label, csrf, { busy = '', main = false } = {}) => `<form method="post" action="${action}"${busy && ` data-busy="${busy}"`}><input type="hidden" name="csrf" value="${csrf}"><button class="btn ${main ? 'btn-main ' : ''}btn-wide text-strong">${label}</button></form>`;

  const home = (csrf, note, countNote) => show('Today', screens.todayScreen(csrf, note, countNote), '/');
  const inbox = (csrf, note) => show('All emails', screens.inboxScreen(note, fold('Import emails', `<form class="stack" id="import" data-csrf="${csrf}"><label class="text-label soft" for="files">.eml or .mbox files. Invitations in them go to the calendar.</label><input class="text-label" id="files" name="files" type="file" accept=".eml,.mbox" multiple required><button class="btn btn-wide text-strong">Import</button><p class="text-label live" role="status"></p></form>`)), '/inbox');
  const calendar = (csrf, note, query = new URLSearchParams()) => show('Calendar', screens.calendarScreen(csrf, query, note, fold('Demo', `${post('/demo/inbox', 'Load sample inbox (24 emails)', csrf, { busy: 'Sorting the emails. This takes about 20 seconds…' })}
      <p class="text-label soft">Each of these delivers one sample email.</p>${DEMO.map(([n, label]) => post(`/demo/${n}`, label, csrf)).join('')}
      <p class="text-label soft">${accounts?.anyActive() ? 'Starting over deletes all emails and drafts here and reads the accounts again.' : 'Starting over deletes all emails and drafts and reloads the samples.'}</p>${post('/demo/reset', 'Start over', csrf, { busy: 'Starting over…' })}`, 'demo')), '/calendar');
  const invitePage = (a, csrf, note) => show(store.data.cal.events[a.eventId].title, screens.invitePage(a, csrf, note));
  const brief = (e, csrf) => show(`Brief: ${e.title}`, screens.briefPage(e, csrf));
  const mail = (e, csrf, note) => show(e.subject, screens.mailPage(e, csrf, note));

  function accountsPage(csrf, note) {
    const say = (text, cls = 'soft') => `<p class="text-body ${cls}">${text}</p>`;
    const connect = (a, label) => `<a class="btn btn-main btn-wide text-strong" href="/connect/${a.id}">${label}</a>`;
    const list = accounts.status();
    const box = (a) => section(a.name, `<div class="stack">${!a.ready ? `${say(`Not set up. Add ${a.id.toUpperCase()}_CLIENT_ID and ${a.id.toUpperCase()}_CLIENT_SECRET to .env and restart. Redirect address:`)}<p class="draft-text text-label">${esc(accounts.redirect(a.id))}</p>`
      : !a.email ? `${say('Not connected. Use a test account.')}${connect(a, `Connect ${a.name}`)}`
        : `<p class="text-body break">${esc(a.email)}</p>${a.error ? say(esc(a.error), '') : ''}${a.expired ? `${say('Access has ended.', '')}${connect(a, 'Connect again')}`
          : a.active ? `<p class="text-label soft">${a.lastSync ? `Last read ${esc(fmtDay(a.lastSync))}, ${fmtTime(a.lastSync)}` : 'Not read yet'}</p>`
            : say(`Is this the right account? Starting reads its emails of the last 14 days and its calendar for twelve months from the start of this month. ${aiStatus().ready ? `The emails go to ${aiStatus().company} for sorting.` : 'The emails are sorted here, without AI.'}${a.id === 'google' ? ' Federation events of the next 60 days are written into this calendar.' : ''} No emails are sent.${list.some((x) => x.active) ? '' : ' The sample emails and drafts are removed.'}`, '')}
          ${a.active || a.expired ? '' : post(`/accounts/${a.id}/start`, 'Start', csrf, { busy: 'Working…', main: true })}${post(`/accounts/${a.id}/disconnect`, 'Disconnect', csrf, { busy: 'Working…' })}`}</div>`);
    const google = list.find((a) => a.id === 'google');
    const l = accounts.link();
    const linkBox = !l || list.find((a) => a.id === 'microsoft').active ? '' : section('Outlook calendar link', !l.ok ? say('OUTLOOK_ICS_URL in .env is not an Outlook link.', '') : `${l.error ? say(esc(l.error), '') : ''}<p class="text-label soft">${l.lastSync ? `Last read ${esc(fmtDay(l.lastSync))}, ${fmtTime(l.lastSync)}. Calendar only, no emails.` : google.active ? 'Not read yet.' : 'Connect Google first.'}</p>`);
    const body = `<header class="page-head"><h1 class="text-large">Accounts</h1></header>${result(note)}${list.map(box).join('')}${linkBox}
      <div class="stack section"><p class="text-body">Data: on this computer, for testing.</p><p class="text-body">AI: ${esc(setup.aiNow())}</p><a class="btn btn-wide text-strong" href="/ai">Change AI</a><a class="btn btn-wide text-strong" href="/notifications">Notifications</a><a class="btn btn-wide text-strong" href="/memory">What I have learned</a>${list.some((a) => a.active) ? `${post('/accounts/sync', 'Read now', csrf, { busy: 'Working…', main: true })}${google.active ? post('/accounts/training', 'Add sample training to Google', csrf, { busy: 'Working…' }) : ''}` : ''}
      <form method="post" action="/logout"><input type="hidden" name="csrf" value="${csrf}"><button class="btn btn-quiet btn-wide text-strong">Log out</button></form></div>`;
    return show('Accounts', { body, drawers: '' }, '/accounts');
  }

  async function read(req, limit) {
    const parts = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > limit) throw Object.assign(new Error('Too large'), { status: 413 }); parts.push(c); }
    return Buffer.concat(parts);
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://local');
    const p = url.pathname;
    const send = (status, body, headers = {}) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...headers }).end(body);
    const go = (to, headers = {}) => res.writeHead(303, { location: to, ...headers }).end();
    res.setHeader('content-security-policy', "default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'same-origin');
    res.setHeader('cache-control', 'no-store');
    if (ASSETS[p]) return send(200, ASSETS[p][1], { 'content-type': ASSETS[p][0] });

    const cookies = Object.fromEntries((req.headers.cookie || '').split(/;\s*/).map((c) => c.split('=')));
    if (req.method === 'POST') {
      const site = req.headers['sec-fetch-site'];
      let originHost = null;
      try { originHost = req.headers.origin && new URL(req.headers.origin).host; } catch { originHost = 'invalid'; }
      const allowed = [req.headers.host, publicUrl && new URL(publicUrl).host];
      if ((site && site !== 'same-origin') || (originHost && !allowed.includes(originHost))) return send(403, 'Request from another site');
    }

    if (p === '/go' && req.method === 'GET') return send(200, goPage);
    if (p === '/app' && req.method === 'GET') {
      const to = url.searchParams.get('to') || '/';
      return send(200, appPage(DESTINATION.test(to) ? to : '/'));
    }
    if (p === '/login/telegram' && req.method === 'POST') {
      const r = auth.telegram((await read(req, 8000)).toString());
      return r.error ? send(401, r.error) : send(200, 'ok', { 'set-cookie': cookie('sid', r.sid, 12 * 3600) });
    }
    if (p === '/login' && req.method === 'GET') return send(200, loginPage('start'));
    if (p === '/login/code' && req.method === 'POST') {
      const r = await auth.request();
      return r.error ? send(429, loginPage(cookies.challenge ? 'code' : 'start', r.error)) : send(200, loginPage('code'), { 'set-cookie': cookie('challenge', r.id, 300) });
    }
    if (p === '/login/verify' && req.method === 'POST') {
      const form = new URLSearchParams((await read(req, 2000)).toString());
      const r = auth.verify(cookies.challenge || '', form.get('code') || '');
      return r.error ? send(401, loginPage('code', r.error)) : go('/', { 'set-cookie': [cookie('sid', r.sid, 12 * 3600), cookie('challenge', '', 0)] });
    }

    if (p === '/enter' && req.method === 'GET') {
      const id = url.searchParams.get('to');
      const r = auth.enter(url.searchParams.get('ticket') || '');
      if (r.error || !['google', 'microsoft'].includes(id)) return send(400, page('Link expired', `<div class="login"><h1 class="text-large">Link expired</h1><p class="text-body">${esc(r.error || 'Unknown account.')}</p></div>`));
      return go(`/connect/${id}`, { 'set-cookie': cookie('sid', r.sid, 900) });
    }
    const session = auth.session(cookies.sid);
    if (!session) return req.method === 'GET' ? go('/login') : send(401, 'Log in first');
    const connecting = session.only === 'connect';
    if (connecting && !(req.method === 'GET' && /^\/connect\/(google|microsoft)(\/callback)?$/.test(p))) return send(403, page('Go back to Telegram', '<div class="login"><h1 class="text-large">Go back to Telegram</h1></div>'));
    if (req.method === 'GET') {
      if (p === '/memory') return send(200, extra(setup.memory(session.csrf), '/memory'));
      if (accounts && p === '/notifications') return send(200, extra(setup.notifications(session.csrf, url.searchParams.has('saved') ? 'Saved.' : ''), '/accounts'));
      if (accounts && p === '/ai') return send(200, extra(setup.aiPage(session.csrf), '/accounts'));
      if (accounts && p === '/welcome') return setupOf(store).done ? go('/') : send(200, extra(setup.welcome(session.csrf)));
      if (p === '/') return send(200, home(session.csrf));
      if (p === '/inbox') return send(200, inbox(session.csrf, /^\d+$/.test(url.searchParams.get('added') || '') ? `${url.searchParams.get('added')} new emails imported.` : ''));
      if (accounts && p === '/accounts') return send(200, accountsPage(session.csrf));
      const connect = accounts && p.match(/^\/connect\/(google|microsoft)(\/callback)?$/);
      if (connect && !connect[2]) { const to = accounts.begin(connect[1], cookies.sid); return to ? go(to) : connecting ? send(400, page('Not set up', '<div class="login"><h1 class="text-large">This account is not set up yet</h1></div>')) : go('/accounts'); }
      if (connect) {
        try { await accounts.finish(connect[1], cookies.sid, url.searchParams); } catch (err) {
          if (connecting) return send(400, page('Not connected', `<div class="login"><h1 class="text-large">Not connected</h1><p class="text-body">${esc(err.message)}</p><p class="text-body">Go back to Telegram and try again.</p></div>`));
          return send(400, setupOf(store).intro && !setupOf(store).done ? extra(setup.welcome(session.csrf, err.message)) : accountsPage(session.csrf, err.message));
        }
        if (connecting) { auth.logout(cookies.sid); return send(200, page('Connected', '<div class="login"><h1 class="text-large">Connected</h1><p class="text-body">Go back to Telegram to continue.</p></div>'), { 'set-cookie': cookie('sid', '', 0) }); }
        return go(setupOf(store).intro && !setupOf(store).done ? '/welcome' : '/accounts');
      }
      if (p === '/calendar') return send(200, calendar(session.csrf, '', url.searchParams));
      const waiting = p.startsWith('/invite/') && store.data.actions[p.slice(8)];
      if (waiting?.kind === 'invite') return send(200, invitePage(waiting, session.csrf));
      const meeting = p.startsWith('/brief/') && store.data.cal.events[p.slice(7)];
      if (meeting && canBrief(meeting)) return send(200, brief(meeting, session.csrf));
      const e = p.startsWith('/mail/') && store.data.emails[p.slice(6)];
      return e ? send(200, mail(e, session.csrf)) : send(404, page('Not found', '<div class="login"><h1 class="text-large">Not found</h1><a class="btn btn-wide text-strong" href="/">Today</a></div>'));
    }
    if (req.method !== 'POST') return send(405, 'Not allowed');
    if (p === '/import') {
      if (req.headers['x-csrf'] !== session.csrf) return send(403, 'Reload the page and try again');
      const added = await importBuffer(store, await read(req, 25 * 1024 * 1024));
      if (!req.headers['x-more']) await triage();
      return send(200, JSON.stringify({ added: added.length }), { 'content-type': 'application/json' });
    }
    const form = new URLSearchParams((await read(req, 40_000)).toString());
    if (form.get('csrf') !== session.csrf) return send(403, 'Reload the page and try again');
    if (p === '/ticket') return accounts && ['google', 'microsoft'].includes(form.get('to')) ? send(200, `${publicUrl || `http://${req.headers.host}`}/enter?to=${form.get('to')}&ticket=${auth.ticket()}`, { 'content-type': 'text/plain' }) : send(400, 'Unknown account');
    if (/^\/(welcome|memory)\//.test(p) || (accounts && /^\/(ai|notifications)\//.test(p))) {
      let to;
      try { to = await setup.act(p, form); } catch (err) { return send(200, p.startsWith('/notifications/') ? extra(setup.notifications(session.csrf, err.message), '/accounts') : p.startsWith('/ai/') ? extra(setup.aiPage(session.csrf, err.message), '/accounts') : extra(setup.welcome(session.csrf, err.message))); }
      return to ? go(to) : send(404, 'Not found');
    }
    if (p === '/logout') { auth.logout(cookies.sid); return go('/login', { 'set-cookie': cookie('sid', '', 0) }); }
    const meeting = /^\/(brief|goal)\//.test(p) && store.data.cal.events[p.split('/')[2]];
    if (meeting && canBrief(meeting)) {
      if (p.startsWith('/goal/')) setGoal(store, meeting, form.get('goal') || ''); else await prepareBrief(store, meeting);
      return go(`/brief/${meeting.id}`);
    }
    if (accounts && p.startsWith('/accounts/')) {
      const [, , id, what] = p.split('/');
      let note = 'Done.';
      try {
        if (id === 'sync') await syncNow();
        else if (id === 'training') await addTraining();
        else if (!['google', 'microsoft'].includes(id)) return send(404, 'Not found');
        else if (what === 'start') await startAccount(id);
        else if (what === 'disconnect') { accounts.disconnect(id); note = 'Disconnected. Emails already read stay until you start over.'; }
      } catch (err) { note = err.message; }
      return send(200, accountsPage(session.csrf, note));
    }
    if (p === '/demo/reset') { await reset(); return send(200, calendar(session.csrf, 'Started over.')); }
    if (p === '/demo/inbox') {
      const added = [];
      for (const folder of ['inbox', 'inbox-more']) added.push(...await importPath(store, fileURLToPath(new URL(`../data/${folder}`, import.meta.url))));
      await triage();
      return send(200, inbox(session.csrf, added.length ? `${added.length} sample emails loaded.` : 'The sample emails are already here.'));
    }
    if (p.startsWith('/demo/')) {
      const n = p.slice(6);
      if (!DEMO.some(([x]) => x === n)) return send(404, 'Not found');
      const before = live(store.data.cal).length;
      const added = await importBuffer(store, demoFile(n));
      await triage();
      const diff = live(store.data.cal).length - before;
      return send(200, calendar(session.csrf, !added.length ? 'This email was already delivered.' : `Email delivered. ${diff > 0 ? 'One new event.' : diff < 0 ? 'One event cancelled.' : 'No new event: the calendar already has it.'}`));
    }
    if (p === '/countdown' || p.startsWith('/countdown/')) {
      const given = { title: form.get('title'), date: form.get('date'), eventId: form.get('eventId'), large: form.get('large') === '1' }, id = p.slice(11);
      const r = !id ? addCountdown(store, given) : form.get('choice') === 'remove' ? removeCountdown(store, id) : changeCountdown(store, id, given);
      return send(r.ok ? 200 : 400, home(session.csrf, '', r.message));
    }
    // Picking a time keeps it free. It is not an answer.
    if (p.startsWith('/pick/')) {
      const r = pick(store, p.slice(6), form.get('version'), form.get('choice') || '');
      if (r.ok) changed();
      return send(r.ok ? 200 : 409, r.message, { 'content-type': 'text/plain; charset=utf-8' });
    }
    const a = p.startsWith('/action/') && store.data.actions[p.slice(8)];
    if (!a) return send(404, 'Not found');
    const version = Number(form.get('version'));
    let note = 'Unknown choice.';
    if (form.get('choice') === 'dismiss') note = dismiss(store, a.id, version, 'website').message;
    if (form.get('choice') === 'save') note = a.version !== version ? 'The draft has changed. Check the newest version first.' : edit(store, a.id, (form.get('body') || '').replace(/\r\n/g, '\n')) ? 'Draft saved.' : 'The draft is empty or closed.';
    changed(); // the card in Telegram follows
    if (form.get('back') === 'today') return send(200, home(session.csrf, note));
    if (form.get('back')?.startsWith('calendar')) return send(200, calendar(session.csrf, note, new URLSearchParams(form.get('back').split('?')[1])));
    if (a.status === 'gone') return send(200, home(session.csrf, 'You deleted this email in your mail app.'));
    if (form.get('back') === 'invite' || !store.data.items[a.threadId]) return send(200, invitePage(a, session.csrf, note));
    const source = store.data.items[a.threadId].sources[0];
    return send(200, mail(store.data.emails[source], session.csrf, note));
  }

  return http.createServer((req, res) => handle(req, res).catch((err) => {
    if (!err.status) console.error(err);
    if (!res.headersSent) res.writeHead(err.status || 500);
    res.end(err.status ? err.message : 'Something went wrong');
  }));
}
