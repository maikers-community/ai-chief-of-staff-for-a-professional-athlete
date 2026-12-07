// A demo for visitors, with invented data only. Own process, no keys, no accounts, no bot.
// Everyone gets their own copy, so nobody sees or changes what others do.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { useNone } from './lib/ai.mjs';
import { openStore } from './lib/store.mjs';
import { createWeb } from './lib/web.mjs';

const secret = Object.keys(process.env).find((k) => /^(ANTHROPIC|TELEGRAM|GOOGLE|MICROSOFT|OUTLOOK)_/.test(k) && process.env[k]);
if (secret) { console.error(`The demo runs without keys, but ${secret} is set.`); process.exit(1); }

// The invented calendar is about the week of 7 December 2026. After that day the demo stays on it; only the time of day moves on.
const DAY = 86_400_000;
const RealDate = Date;
const shown = () => { const now = RealDate.now(); return now - Math.max(0, Math.floor((now - RealDate.parse('2026-12-07T00:00:00+01:00')) / DAY)) * DAY; };
globalThis.Date = class extends RealDate {
  constructor(...given) { super(...(given.length ? given : [shown()])); }
  static now() { return shown(); }
};

useNone(); // also when this computer has an AI login of its own

const MAX = 200;
const LIFE = 3 * 60 * 60_000;
const snapshot = fs.readFileSync(new URL('./data/demo/snapshot.json', import.meta.url), 'utf8');
const visitors = new Map(); // in the order of the last visit
const publicUrl = (process.env.DEMO_URL || '').replace(/\/$/, '');

function visitor(id) {
  let v = visitors.get(id);
  if (v && Date.now() - v.seen > LIFE) { visitors.delete(id); v = null; }
  if (!v) {
    id = crypto.randomBytes(24).toString('base64url');
    const store = openStore(null);
    Object.assign(store.data, JSON.parse(snapshot));
    const csrf = crypto.randomBytes(24).toString('base64url');
    v = { id, web: createWeb(store, { auth: { session: () => ({ csrf }), logout() {} }, triage: async () => {}, accounts: null, publicUrl, loginHint: () => '', demo: true }) };
  }
  visitors.delete(v.id);
  visitors.set(v.id, v);
  v.seen = Date.now();
  if (visitors.size > MAX) visitors.delete(visitors.keys().next().value);
  return v;
}

const ALLOWED = /^\/(?:pick|action|goal|memory|countdown)(?:\/|$)/; // nothing that uploads, signs in or calls an AI
const port = Number(process.env.DEMO_PORT || 4300);
http.createServer((req, res) => {
  const path = req.url.split('?')[0];
  // "/pick/../ai" would pass the list below and then become "/ai".
  let clean = null;
  try { clean = new URL(req.url, 'http://local').pathname; } catch { /* not an address */ }
  if (clean !== path) return res.writeHead(404).end('Not part of the demo');
  if (/^\/(?:login|app|go|connect|ticket|enter|welcome|ai|notifications|accounts|import|demo)(?:\/|$)/.test(path) || !['GET', 'POST'].includes(req.method) || (req.method === 'POST' && !ALLOWED.test(path))) return res.writeHead(404).end('Not part of the demo');
  if (/\.(css|js)$/.test(path)) return (visitors.values().next().value || visitor()).web.emit('request', req, res);
  const known = (req.headers.cookie || '').match(/(?:^|;\s*)visitor=([\w-]+)/)?.[1];
  const v = visitor(known);
  if (v.id !== known) res.setHeader('set-cookie', `visitor=${v.id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=10800${publicUrl.startsWith('https:') ? '; Secure' : ''}`);
  return v.web.emit('request', req, res);
}).listen(port, '127.0.0.1', () => console.log(`Demo: http://localhost:${port}`));
