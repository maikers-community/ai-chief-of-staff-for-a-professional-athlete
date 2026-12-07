// Sorts a labelled inbox with Claude and compares the result with the answers.
// Usage: npm run eval -- eval/set-a.json     (costs API usage)
import fs from 'node:fs';
import { importBuffer } from '../lib/mail.mjs';
import { openStore } from '../lib/store.mjs';
import { PRIORITIES, aiAvailable, triageNew } from '../lib/triage.mjs';

const file = process.argv[2] || 'eval/set-a.json';
const set = JSON.parse(fs.readFileSync(file, 'utf8'));
if (!aiAvailable()) throw new Error('Set ANTHROPIC_API_KEY in .env first.');

const word = (s) => `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`;
const address = (s) => s.replace(/^(.*?)\s*<(.+)>$/, (_, n, a) => `${n ? `${word(n.replace(/"/g, ''))} ` : ''}<${a}>`);
const eml = (t, m, i) => Buffer.from([
  `From: ${address(m.from)}`, `To: ${m.to}`, ...(m.cc ? [`Cc: ${m.cc}`] : []), ...(m.replyTo ? [`Reply-To: ${m.replyTo}`] : []), `Subject: ${word(m.subject)}`,
  `Date: ${new Date(m.date).toUTCString()}`, `Message-ID: <${t.id}-${i}@eval.test>`, ...(i ? [`References: <${t.id}-0@eval.test>`] : []),
  'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', Buffer.from(m.text).toString('base64').replace(/.{76}/g, '$&\n'), ''].join('\n'));

const store = openStore(null);
const thread = {};
for (const t of set) for (const [i, m] of t.emails.entries()) {
  const [id] = await importBuffer(store, eml(t, m, i), { single: true });
  if (!id) throw new Error(`${t.id}: email ${i} was not imported`);
  thread[t.id] = store.data.emails[id].threadId;
}
const started = Date.now();
await triageNew(store, { useAi: true, now: new Date('2026-12-07T09:00:00Z') });

const score = { priority: 0, owner: 0, deadline: 0, suspicious: 0, all: 0 };
const wrong = [];
let missed = 0, falseAlarm = 0, urgent = 0;
for (const t of set) {
  const got = store.data.items[thread[t.id]], want = t.expected;
  if (got.by !== 'claude') throw new Error(`${t.id} was not sorted by Claude`);
  const ok = { priority: want.priority.includes(got.priority), owner: want.owner.includes(got.owner), deadline: got.deadline === want.deadline, suspicious: got.suspicious === want.suspicious };
  for (const k of Object.keys(ok)) score[k] += ok[k];
  if (want.priority[0] === 'urgent') { urgent += 1; if (!ok.priority) missed += 1; }
  if (got.priority === 'urgent' && !want.priority.includes('urgent')) falseAlarm += 1;
  if (Object.values(ok).every(Boolean)) { score.all += 1; continue; }
  wrong.push({ id: t.id, subject: t.emails.at(-1).subject, fields: Object.keys(ok).filter((k) => !ok[k]).map((k) => `${k}: got ${got[k]}, want ${[].concat(want[k]).join(' or ')}`), off: Math.abs(PRIORITIES.indexOf(got.priority) - PRIORITIES.indexOf(want.priority[0])), summary: got.summary, reason: got.reason, why: want.why });
}
console.log(`${file}: ${set.length} threads, ${((Date.now() - started) / 1000).toFixed(0)} s`);
for (const [k, v] of Object.entries(score)) console.log(`  ${k.padEnd(11)} ${v}/${set.length}`);
console.log(`  urgent missed ${missed}/${urgent}, false alarms ${falseAlarm}`);
for (const w of wrong) console.log(`\n${w.id} ${w.subject}\n  ${w.fields.join('\n  ')}\n  said: ${w.summary} (${w.reason})\n  answer: ${w.why}`);
