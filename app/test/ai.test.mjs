import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';
import { aiAvailable, aiStatus, askAi, modelsFor, openAi, useIncluded, useNone, useOwn } from '../lib/ai.mjs';
import { openStore } from '../lib/store.mjs';
import { triageNew } from '../lib/triage.mjs';

const KEY = 'test-key-for-unit-tests';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const answer = (o) => json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(o) } }] });
function start(t, reply) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ai-')), 'ai.json');
  const seen = [];
  openAi(file, { fetch: async (url, init) => { seen.push({ url: String(url), init }); return reply(String(url), init); } });
  t.after(() => openAi(null));
  return { file, seen };
}

test('own AI: key checked, model tested, then only that company is asked', async (t) => {
  const { file, seen } = start(t, (url, init) => (url.endsWith('/models') ? json({ data: [{ id: 'old', created: 1 }, { id: 'new', created: 2 }, { id: 'text-embedding', created: 3 }] }) : answer(init.body.includes('weekday') ? { day: 'Tuesday' } : { ok: true })));
  assert.deepEqual(await modelsFor('mistral', ` ${KEY}\n`), ['new', 'old']);
  assert.ok(!fs.existsSync(file)); // nothing is kept before she decides
  await useOwn('mistral', KEY, 'new');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.ok(!JSON.stringify(aiStatus()).includes(KEY));
  assert.deepEqual(await askAi({ schema: z.object({ ok: z.boolean() }), system: 's', input: 'i', model: 'claude-sonnet-5-5' }), { ok: true });
  assert.ok(seen.every((r) => r.url.startsWith('https://api.mistral.ai/v1/')));
  const body = JSON.parse(seen.at(-1).init.body);
  assert.equal(body.model, 'new');
  assert.equal(body.response_format.json_schema.schema.additionalProperties, false);
  openAi(file); // after a restart
  assert.deepEqual([aiStatus().mode, aiStatus().name, aiStatus().model], ['own', 'Mistral', 'new']);
  useIncluded();
  assert.ok(!fs.readFileSync(file, 'utf8').includes(KEY)); // switching away deletes the key
});

test('own AI: a refused key or an unfit model changes nothing, and no message repeats the key', async (t) => {
  let status = 401;
  start(t, () => (status === 200 ? answer({ day: 'Monday' }) : json({ error: { message: `bad key ${KEY}` } }, status)));
  useNone();
  await assert.rejects(modelsFor('openai', KEY), (e) => /did not accept/.test(e.message) && !e.message.includes(KEY));
  await assert.rejects(modelsFor('anthropic', KEY), (e) => /did not accept/.test(e.message) && !e.message.includes(KEY));
  await assert.rejects(modelsFor('somewhere', KEY), /Choose a company/);
  await assert.rejects(modelsFor('openai', 'short'), /does not look like/);
  status = 200;
  await assert.rejects(useOwn('openai', KEY, 'x'));
  assert.equal(aiStatus().mode, 'none');
});

test('own AI: if it fails, keyword rules sort the email and no other company gets it', async (t) => {
  let down = false;
  const { seen } = start(t, () => (down ? json({}, 500) : answer({ day: 'Tuesday' })));
  await useOwn('openai', KEY, 'x');
  down = true;
  const store = openStore(null);
  store.data.emails.a = { id: 'a', threadId: 'a', from: 'Jo <jo@x.test>', to: 'mara@maratestfeld.test', subject: 'Photo', text: 'Can you answer by tomorrow please?', date: '2026-12-07T08:00:00Z' };
  t.mock.method(console, 'error', () => {});
  await triageNew(store, { now: new Date('2026-12-07T09:00:00Z') });
  assert.equal(store.data.items.a.by, 'rules');
  assert.ok(seen.every((r) => r.url.startsWith('https://api.openai.com/v1/')));
  useNone();
  assert.equal(aiAvailable(), false);
  await assert.rejects(askAi({ schema: z.object({}), system: '', input: '' }), /switched off/);
});
