// First steps for a new athlete, and the page with what the assistant has learned. Both for the phone.
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { COMPANIES, aiStatus, modelsFor, useIncluded, useNone, useOwn } from './ai.mjs';
import { applyIcs, conflictsOf, isProtected, live, settings } from './calendar.mjs';
import { esc } from './html.mjs';
import { optionsFor, seedCalendar } from './invites.mjs';
import { forget, forgetAll, learned, memoryOf, simulated, switchMemory } from './memory.mjs';
import { BRIEF_TIMES, MORNING_TIMES, prefsOf, savePrefs } from './prefs.mjs';
import { result, section } from './ui.mjs';

const STEPS = ['intro', 'place', 'ai', 'google', 'outlook', 'training', 'share'];
// Where the app and her data can live. Only what really runs can be chosen.
export const PLACES = [
  { id: 'computer', name: 'This computer', text: 'For testing only. The app stops when the computer sleeps, and the data is not encrypted.', ready: true },
  { id: 'eu', name: 'Cloud in the EU', text: 'Always on. Encrypted, and apart from other athletes.' },
  { id: 'own', name: 'Your own server', text: 'The data stays with you or your management, who also look after the server.' },
];
export const setupOf = (store) => (store.data.setup ||= {});
// What she said about her own calendar entries counts more than the word list.
export const useTraining = (store) => { settings.titles = store.data.setup?.titles || {}; };

export function stepOf(store, accounts) {
  const s = setupOf(store);
  const is = (id) => accounts.status().find((a) => a.id === id);
  if (s.done) return 'done';
  if (!s.intro) return 'intro';
  if (!s.place) return 'place';
  if (!s.ai) return 'ai'; // before any email is read
  if (!is('google').active) return 'google';
  if (!is('microsoft').active && !s.noOutlook) return 'outlook';
  if (!s.titles) return 'training';
  return 'share';
}

// Her own entries, the most frequent first. Invitations are never training.
export function ownTitles(store, now = Date.now()) {
  const n = new Map();
  const soon = (e) => Date.parse(e.end) > now && Date.parse(e.start) < now + 60 * 86_400_000;
  for (const e of store.data.cal ? live(store.data.cal) : []) if (soon(e) && !e.organizer && !e.allDay && e.origin !== 'microsoft') n.set(e.title, (n.get(e.title) || 0) + 1);
  return [...n].map(([title, times]) => ({ title, times, on: isProtected(title) })).sort((a, b) => b.on - a.on || b.times - a.times).slice(0, 12);
}

// The simulation uses the sample calendar and invitation, never her own.
export function comparison() {
  const now = new Date('2026-12-07T09:30:00Z');
  const store = { data: { cal: null }, save() {} };
  seedCalendar(store, now);
  const eml = fs.readFileSync(fileURLToPath(new URL('../data/demo/1-invitation.eml', import.meta.url)), 'utf8');
  const [change] = applyIcs(store.data.cal, eml.slice(eml.indexOf('BEGIN:VCALENDAR'), eml.indexOf('END:VCALENDAR') + 13), { origin: 'microsoft', now });
  const e = store.data.cal.events[change.id];
  const memory = simulated(now, e.organizer);
  const offer = (m) => { const o = optionsFor(store.data.cal, e, true, now, m).filter((x) => x.response === 'counter'); return { times: o.map((x) => x.label), hello: o[0].body.split('\n')[0] }; };
  return { title: e.title, with: conflictsOf(store.data.cal, e)[0].title, first: offer(null), later: offer(memory), learned: learned(memory) };
}

export function createSetup(store, { accounts, startAccount, changed = () => {} }) {
  const field = (csrf) => `<input type="hidden" name="csrf" value="${csrf}">`;
  const button = (action, label, csrf, { kind = 'btn-main', busy = '', more = '' } = {}) => `<form method="post" action="${action}"${busy && ` data-busy="${busy}"`}>${field(csrf)}${more}<button class="btn ${kind} btn-wide text-strong">${label}</button></form>`;
  const p = (text, cls = '') => `<p class="text-body ${cls}">${text}</p>`;
  const list = (items) => `<ul class="rows">${items.map(([a, b]) => `<li class="row"><span class="row-main"><span class="text-strong">${a}</span><span class="text-label soft">${b}</span></span></li>`).join('')}</ul>`;

  function connect(id, name, csrf) {
    const a = accounts.status().find((x) => x.id === id);
    if (!a.ready) return p(`${name} is not set up on the server yet.`);
    if (!a.email || a.expired) return `<a class="btn btn-main btn-wide text-strong" href="/connect/${id}" data-connect="${id}" data-csrf="${csrf}">Connect ${name}</a><p class="text-label soft live" role="status">${name} opens in your browser. Come back here afterwards.</p>`;
    return `${p(`<span class="break">${esc(a.email)}</span>`)}${p(`Is this the right account? ${aiStatus().ready ? `Its emails go to ${aiStatus().company} for sorting.` : 'Its emails are sorted here, without AI.'}`)}${button(`/welcome/start/${id}`, 'Yes, start reading', csrf, { busy: 'Reading. This can take a minute…' })}${button(`/welcome/other/${id}`, 'Use another account', csrf, { kind: 'btn-quiet' })}`;
  }

  // Between the two steps the key waits here, never in the page. It is dropped after ten minutes.
  let waiting = null;
  const aiChoices = (csrf, root) => {
    const a = aiStatus();
    if (waiting && Date.now() > waiting.until) waiting = null;
    if (waiting) return `${p(`${COMPANIES[waiting.provider].name} accepted the key. Which model should read your emails?`)}<form class="stack" method="post" action="${root}/model" data-busy="Testing…">${field(csrf)}<p class="field"><label class="text-body" for="model">Model</label><select class="text-body" id="model" name="model">${waiting.models.map((m) => `<option>${esc(m)}</option>`).join('')}</select></p><p class="text-label soft">One short invented message is sent to test it.</p><button class="btn btn-main btn-wide text-strong">Test and use</button></form>${button(`${root}/cancel`, 'Back', csrf, { kind: 'btn-quiet' })}`;
    return `${a.included ? `<div class="choice-ai"><p class="text-strong">Included: Claude</p><p class="text-label soft">Nothing to set up. Your emails go to Anthropic.</p>${button(`${root}/included`, 'Use Claude', csrf)}</div>` : ''}
      <details class="fold choice-ai"><summary class="text-strong">My own AI account</summary><p class="text-label soft">Your emails go only to the company you choose, under your contract with it. You pay for the use there.</p>
        <form class="stack" method="post" action="${root}/key" data-busy="Checking…" autocomplete="off">${field(csrf)}<p class="field"><label class="text-body" for="provider">Company</label><select class="text-body" id="provider" name="provider">${Object.entries(COMPANIES).map(([id, c]) => `<option value="${id}">${c.name === c.company ? c.name : `${c.company} (${c.name})`}</option>`).join('')}</select></p>
        <p class="field"><label class="text-body" for="key">API key</label><input class="text-body" id="key" name="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required maxlength="400"></p><p class="text-label soft">Create a key only for this app, with a spending limit. It is stored on the server and not shown again.</p><button class="btn btn-wide text-strong">Check key</button></form></details>
      <details class="fold choice-ai"><summary class="text-strong">No AI</summary><p class="text-label soft">No AI company gets your emails. Simple keyword rules sort them, and they make more mistakes. Meeting briefs show original sentences.</p>${button(`${root}/none`, 'Continue without AI', csrf, { kind: '' })}</details>`;
  };
  async function chooseAi(what, form) {
    if (what === 'included' && aiStatus().included) useIncluded();
    else if (what === 'none') useNone();
    else if (what === 'cancel') { waiting = null; return false; }
    else if (what === 'key') {
      const provider = form.get('provider'), key = form.get('key') || '';
      waiting = { provider, key, models: await modelsFor(provider, key), until: Date.now() + 600_000 };
      return false;
    } else if (what === 'model') {
      if (!waiting || Date.now() > waiting.until || !waiting.models.includes(form.get('model'))) { waiting = null; throw new Error('Enter the key again.'); }
      await useOwn(waiting.provider, waiting.key, form.get('model'));
    } else throw new Error('Unknown choice.');
    waiting = null;
    setupOf(store).ai = true;
    store.save();
    return true;
  }
  const aiNow = () => { const a = aiStatus(); return !a.ready ? 'No AI. Keyword rules sort your emails.' : a.mode === 'own' ? `Your own ${a.name} account, ${a.model}.` : 'Included: Claude, from Anthropic.'; };
  const aiPage = (csrf, note = '') => ({ title: 'AI', drawers: '', body: `<header class="page-head"><h1 class="text-large">AI</h1></header>${result(note)}<div class="stack"><p class="text-body">Now: ${esc(aiNow())}</p><p class="text-label soft">A change counts for new emails and briefs.</p>${aiChoices(csrf, '/ai')}</div>` });

  const SCREENS = {
    intro: (csrf) => ['Less admin, more training', `${list([
      ['Reads two accounts', 'Emails of the last 14 days and twelve months of calendar, from the start of this month. An AI sorts the emails. You choose which one.'],
      ['Puts meetings in one calendar', 'Federation meetings of the next 60 days go into your Google Calendar.'],
      ['Never sends an email', 'You answer in Gmail or Outlook yourself.'],
      ['You can stop at any time', 'Disconnect an account under Accounts.']])}${button('/welcome/intro', 'Start', csrf)}`],
    place: (csrf) => ['Where should your data live?', `${p('Emails, calendar and account access are kept there.')}<form class="stack" method="post" action="/welcome/place">${field(csrf)}<ul class="rows">${PLACES.map((x) => `<li><label class="row tick"><input type="radio" name="place" value="${x.id}"${x.ready ? ' checked' : ' disabled'}><span class="row-main"><span class="text-strong">${x.name}</span><span class="text-label soft">${x.text}</span></span>${x.ready ? '' : '<span class="row-side text-label soft">Planned</span>'}</label></li>`).join('')}</ul><button class="btn btn-main btn-wide text-strong">Continue</button></form>`],
    ai: (csrf) => ['Who may read your emails?', `${p('An AI reads them to sort them, write drafts and prepare your meetings. The calendar works without it.')}${aiChoices(csrf, '/welcome/ai')}`],
    google: (csrf) => ['Connect Google', `${p('Your main email and the calendar you already use.')}${connect('google', 'Google', csrf)}`],
    outlook: (csrf) => ['Connect your federation account', `${p('Meeting invitations from your federation arrive there.')}${connect('microsoft', 'Outlook', csrf)}
      <details class="fold section"><summary class="text-strong">My federation does not allow it</summary><div class="stack">${p('Forward invitations from Outlook to your Gmail. They go into your calendar too, without duplicates.')}${button('/welcome/no-outlook', 'Continue without Outlook', csrf, { kind: '' })}</div></details>`],
    training: (csrf) => {
      const titles = ownTitles(store);
      return ['What should I protect?', titles.length
        ? `${p('Training, recovery and competitions. I mark every meeting that overlaps with them.')}<form class="stack" method="post" action="/welcome/training">${field(csrf)}<ul class="rows">${titles.map((t, i) => `<li><label class="row tick"><input type="checkbox" name="on" value="${i}"${t.on ? ' checked' : ''}><input type="hidden" name="title" value="${esc(t.title)}"><span class="row-main"><span class="text-strong">${esc(t.title)}</span><span class="text-label soft">${t.times === 1 ? 'Once' : `${t.times} times`} in the next 60 days</span></span></label></li>`).join('')}</ul><button class="btn btn-main btn-wide text-strong">Protect these</button></form>`
        : `${p('There is no training in your Google Calendar yet. Add it there, with “training” or “recovery” in the title, and it is protected.')}${button('/welcome/training', 'Continue', csrf)}`];
    },
    share: (csrf) => ['Share with your manager', `${p('Your manager can see the same calendar, with the federation meetings in it. You share it in Google, so you decide who sees it.')}
      <ol class="steps text-body"><li>Open Google Calendar settings on a computer.</li><li>Choose your calendar, then “Share with specific people”.</li><li>Add your manager and pick what they may see.</li></ol>
      ${p('Doctor and private appointments are in this calendar too. “See only free/busy” hides the details.')}
      <a class="btn btn-wide text-strong" href="https://calendar.google.com/calendar/r/settings" target="_blank" rel="noreferrer" data-open>Open Google Calendar settings</a>
      ${button('/welcome/share', 'I shared it', csrf, { more: '<input type="hidden" name="shared" value="1">' })}${button('/welcome/share', 'Not now', csrf, { kind: 'btn-quiet' })}`],
  };
  function welcome(csrf, note = '') {
    const step = stepOf(store, accounts);
    const [title, body] = SCREENS[step](csrf);
    return { title, body: `<div class="setup" id="setup"><p class="text-label soft">Step ${STEPS.indexOf(step) + 1} of ${STEPS.length}</p><h1 class="text-large">${title}</h1>${result(note)}<div class="stack">${body}</div></div>`, drawers: '' };
  }

  function memory(csrf, note = '') {
    const mine = learned(memoryOf(store));
    const c = comparison();
    const id = (f) => `<input type="hidden" name="id" value="${esc(f.id)}">`;
    const item = (f) => `<li class="learned"><p class="text-strong">${esc(f.text)}</p><p class="text-label soft">${f.yes} of your last ${f.of} ${f.to ? 'emails to this person' : 'meetings'}. ${f.on ? esc(f.effect) : 'Switched off.'}</p><div class="btn-row">${button(`/memory/${f.on ? 'off' : 'on'}`, f.on ? 'Switch off' : 'Switch on', csrf, { kind: '', more: id(f) })}${button('/memory/forget', 'Forget', csrf, { kind: 'btn-quiet', more: id(f) })}</div></li>`;
    const col = (name, o) => `<div><p class="text-label soft">${name}</p>${o.times.map((t) => `<p class="text-strong">${esc(t)}</p>`).join('')}<p class="text-label">“${esc(o.hello)}”</p></div>`;
    return { title: 'What I have learned', drawers: '', body: `<header class="page-head"><h1 class="text-large">What I have learned</h1></header>${result(note)}
      ${mine.length ? `<ul class="learned-list">${mine.map(item).join('')}</ul>` : p('Nothing yet. After five meetings you agreed to, I start to see what suits you.')}
      ${memoryOf(store).meetings.length || memoryOf(store).greetings.length ? button('/memory/forget-all', 'Forget everything', csrf, { kind: 'btn-quiet' }) : ''}
      ${section('After 12 weeks', `<div class="stack"><p class="text-label soft">Simulation with invented data. It does not change your own suggestions.</p>${p(`${esc(c.title)} overlaps with ${esc(c.with)}. The times I suggest instead:`)}<div class="versus">${col('On day one', c.first)}${col('After 12 weeks', c.later)}</div>
        <ul class="learned-list">${c.learned.map((f) => `<li class="learned"><p class="text-strong">${esc(f.text)}</p><p class="text-label soft">${f.yes} of the last ${f.of} ${f.to ? 'emails to this person' : 'meetings'}</p></li>`).join('')}</ul></div>`)}
      <p class="text-label soft section">I only count when you meet, how long after training, and how you greet people. No health data and no email text.</p>` };
  }

  const length = (n) => (n < 60 ? `${n} minutes` : n === 60 ? '1 hour' : `${n / 60} hours`);
  function notifications(csrf, note = '') {
    const now = prefsOf(store);
    const list = (name, label, all, chosen, hint) => `<p class="field"><label class="text-body" for="${name}">${label}</label><select class="text-body" id="${name}" name="${name}">${all.map(([v, t]) => `<option value="${v}"${String(v) === String(chosen) ? ' selected' : ''}>${t}</option>`).join('')}</select></p><p class="text-label soft">${hint}</p>`;
    const add = (all, v) => (v && !all.includes(v) ? [...all, v].sort((a, b) => (a < b ? -1 : 1)) : all);
    return { title: 'Notifications', drawers: '', body: `<header class="page-head"><h1 class="text-large">Notifications</h1></header>${result(note)}<form class="stack" method="post" action="/notifications/save">${field(csrf)}
      ${list('brief', 'Meeting brief', [...add(BRIEF_TIMES, now.brief).map((n) => [n, `${length(n)} before`]), [0, 'Off']], now.brief, 'Only for meetings with emails to prepare from. During training, it comes 15 minutes before the training starts.')}
      ${list('morning', 'Morning summary', [...add(MORNING_TIMES, now.morning).map((t) => [t, t]), ['', 'Off']], now.morning, 'What needs you, and your day.')}
      <button class="btn btn-main btn-wide text-strong">Save</button></form><p class="text-label soft section">New invitations and calendar changes are always sent at once. To silence everything, mute the chat in Telegram.</p>` };
  }

  // Returns where to go next, or null if the path is not one of these.
  async function act(path, form) {
    const s = setupOf(store);
    if (path.startsWith('/memory/')) {
      const what = path.slice(8), id = form.get('id') || '';
      if (what === 'on' || what === 'off') switchMemory(store, id, what === 'on');
      else if (what === 'forget') forget(store, id);
      else if (what === 'forget-all') forgetAll(store);
      else return null;
      changed('memory');
      return '/memory';
    }
    if (path === '/notifications/save') { savePrefs(store, { brief: form.get('brief') || '', morning: form.get('morning') ?? 'missing' }); return '/notifications?saved=1'; }
    if (path.startsWith('/ai/')) { await chooseAi(path.slice(4), form); return '/ai'; }
    const [, root, what, id] = path.split('/');
    if (root !== 'welcome' || !accounts) return null;
    if (what === 'intro') s.intro = true;
    else if (what === 'place') { if (!PLACES.some((x) => x.ready && x.id === form.get('place'))) throw new Error('This place is not available yet.'); s.place = form.get('place'); }
    else if (what === 'ai') await chooseAi(id, form);
    else if (what === 'no-outlook') s.noOutlook = true;
    else if (what === 'start' && ['google', 'microsoft'].includes(id)) await startAccount(id);
    else if (what === 'other' && ['google', 'microsoft'].includes(id) && !accounts.status().find((a) => a.id === id).active) accounts.disconnect(id);
    else if (what === 'training') {
      const on = new Set(form.getAll('on'));
      s.titles = Object.fromEntries(form.getAll('title').map((t, i) => [t.toLowerCase(), on.has(String(i))]));
      useTraining(store);
      changed('memory'); // free times depend on it
    } else if (what === 'share') Object.assign(s, { shared: form.get('shared') === '1', done: true });
    else return null;
    store.save();
    return s.done ? '/' : '/welcome';
  }
  return { welcome, memory, act, aiPage, aiNow, notifications };
}
