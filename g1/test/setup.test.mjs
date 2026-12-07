import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aiStatus, openAi } from '../lib/ai.mjs';
import { createAuth } from '../lib/auth.mjs';
import { isProtected, settings } from '../lib/calendar.mjs';
import { seedCalendar } from '../lib/invites.mjs';
import { comparison } from '../lib/setup.mjs';
import { openStore } from '../lib/store.mjs';
import { createWeb } from '../lib/web.mjs';

async function site(t) {
  openAi(null);
  t.after(() => openAi(null));
  const store = openStore(null);
  const acc = { google: { id: 'google', name: 'Google', ready: true }, microsoft: { id: 'microsoft', name: 'Outlook', ready: true } };
  const accounts = {
    status: () => Object.values(acc), anyActive: () => Object.values(acc).some((a) => a.active), link: () => null, redirect: (id) => id,
    begin: (id, sid) => `https://signin.test/${id}?for=${sid.length}`, finish: async (id) => { acc[id].email = `mara@${id}.test`; }, disconnect: (id) => { delete acc[id].email; },
  };
  let code;
  const auth = createAuth({ deliver: async (c) => { code = c; } });
  const web = createWeb(store, { auth, accounts, triage: async () => {}, startAccount: async (id) => { acc[id].active = true; seedCalendar(store, new Date('2026-12-07T09:30:00Z')); }, loginHint: () => '' });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  t.after(() => { web.close(); delete settings.titles; });
  const base = `http://127.0.0.1:${web.address().port}`;
  const get = (p, cookie = '') => fetch(base + p, { headers: { cookie }, redirect: 'manual' });
  const post = (p, form, cookie = '') => fetch(base + p, { method: 'POST', body: new URLSearchParams(form), headers: { cookie }, redirect: 'manual' });
  const challenge = (await post('/login/code', {})).headers.get('set-cookie').split(';')[0];
  const cookie = (await post('/login/verify', { code }, challenge)).headers.get('set-cookie').match(/sid=[^;]+/)[0];
  const page = async () => { const html = await (await get('/welcome', cookie)).text(); return { html, title: html.match(/<h1[^>]*>([^<]+)/)[1], csrf: html.match(/name="csrf" value="([^"]+)|data-csrf="([^"]+)/).slice(1).find(Boolean) }; };
  return { store, acc, get, post, cookie, page, base };
}

test('setup: from nothing to the first day, with Outlook left out', async (t) => {
  const { store, post, get, cookie, page } = await site(t);
  let p = await page();
  assert.equal(p.title, 'Less admin, more training');
  const { csrf } = p;
  assert.equal((await post('/welcome/intro', { csrf: 'wrong' }, cookie)).status, 403);
  await post('/welcome/intro', { csrf }, cookie);
  assert.equal((await page()).title, 'Where should your data live?');
  assert.match(await (await post('/welcome/place', { csrf, place: 'eu' }, cookie)).text(), /not available yet/); // planned is not a choice
  await post('/welcome/place', { csrf, place: 'computer' }, cookie);
  assert.equal((await page()).title, 'Who may read your emails?'); // before any account is connected
  await post('/welcome/ai/none', { csrf }, cookie);
  assert.deepEqual([aiStatus().mode, aiStatus().ready], ['none', false]);
  assert.equal((await page()).title, 'Connect Google');
  assert.equal((await get('/connect/google/callback?code=x', cookie)).headers.get('location'), '/welcome');
  p = await page();
  assert.match(p.html, /mara@google\.test/);
  assert.match(p.html, /Is this the right account\? Its emails are sorted here, without AI/); // nothing is read before she says yes
  assert.equal(store.data.cal, null);
  await post('/welcome/start/google', { csrf }, cookie);
  assert.equal((await page()).title, 'Connect your federation account');
  await post('/welcome/no-outlook', { csrf }, cookie);
  p = await page();
  assert.equal(p.title, 'What should I protect?');
  assert.match(p.html, /value="Morning training"/);
  // She protects the family dinner and gives up the recovery hour.
  await post('/welcome/training', [['csrf', csrf], ['title', 'Recovery'], ['title', 'Dinner with family'], ['on', '1']], cookie);
  assert.deepEqual([isProtected('Recovery'), isProtected('Dinner with family'), isProtected('Morning training')], [false, true, true]);
  assert.equal((await page()).title, 'Share with your manager');
  assert.equal((await post('/welcome/share', { csrf }, cookie)).headers.get('location'), '/');
  assert.deepEqual([store.data.setup.done, store.data.setup.shared], [true, false]);
  assert.equal((await get('/welcome', cookie)).headers.get('location'), '/');
});

test('setup: the sign-in link for the browser works once and only connects an account', async (t) => {
  const { post, get, cookie, page, acc, base } = await site(t);
  const { csrf } = await page();
  assert.equal((await post('/ticket', { csrf, to: 'google' })).status, 401);
  const link = (await (await post('/ticket', { csrf, to: 'google' }, cookie)).text()).replace(base, '');
  const opened = await get(link);
  assert.equal(opened.headers.get('location'), '/connect/google');
  const browser = opened.headers.get('set-cookie').split(';')[0];
  assert.equal((await get(link)).status, 400);
  for (const path of ['/', '/inbox', '/memory', '/accounts', '/welcome']) assert.equal((await get(path, browser)).status, 403);
  assert.match((await get('/connect/google', browser)).headers.get('location'), /^https:\/\/signin\.test\/google/);
  const back = await get('/connect/google/callback?code=x', browser);
  assert.match(await back.text(), /Go back to Telegram/);
  assert.equal(acc.google.email, 'mara@google.test');
  assert.equal((await get('/connect/google', browser)).headers.get('location'), '/login'); // that session is over
});

test('memory page: the simulation is marked and stays apart from her own data', async (t) => {
  const { store, get, cookie } = await site(t);
  const c = comparison();
  assert.deepEqual(c.first, { times: ['Tue 8 Dec, 10:30', 'Wed 9 Dec, 12:30'], hello: 'Guten Tag,' });
  assert.deepEqual(c.later, { times: ['Wed 9 Dec, 12:30', 'Fri 11 Dec, 11:30'], hello: 'Hallo Petra,' });
  const html = await (await get('/memory', cookie)).text();
  assert.match(html, /Nothing yet/);
  assert.match(html, /Simulation with invented data/);
  assert.deepEqual(store.data.memory, { meetings: [], greetings: [], off: [] });
});
