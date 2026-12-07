// Which AI reads her emails: the one that comes with the app, her own account, or none.
// Her emails go only to the one she chose. If it fails, keyword rules take over, never another company.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';

export const COMPANIES = {
  anthropic: { name: 'Claude', company: 'Anthropic' },
  openai: { name: 'OpenAI', company: 'OpenAI', api: 'https://api.openai.com/v1' },
  mistral: { name: 'Mistral', company: 'Mistral', api: 'https://api.mistral.ai/v1' },
};
const NOT_TEXT = /embed|tts|whisper|image|audio|moderation|realtime|transcri|dall|sora|ocr|voxtral|instruct|search/i;

let file = null;
let choice = { mode: 'included' };
let http = (...a) => fetch(...a);

// The key lives in its own file, readable only by this user, and is never shown again.
export function openAi(path_, opts = {}) {
  file = path_;
  http = opts.fetch || ((...a) => fetch(...a));
  choice = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { mode: 'included' };
}
function choose(next) {
  if (file) {
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(next), { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  }
  choice = next;
}
export const useIncluded = () => choose({ mode: 'included' });
export const useNone = () => choose({ mode: 'none' });

const included = (env = process.env) => Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || fs.existsSync(path.join(os.homedir(), '.config/anthropic')));
export const aiAvailable = () => choice.mode === 'own' || (choice.mode === 'included' && included());
// For the pages. Without the key.
export function aiStatus() {
  const c = COMPANIES[choice.provider || 'anthropic'];
  const ready = aiAvailable();
  return { mode: choice.mode, ready, included: included(), provider: choice.provider || null, model: choice.model || null, name: ready ? c.name : null, company: ready ? c.company : null };
}

const clean = (key) => String(key || '').trim();
async function call(provider, key, route, body) {
  const res = await http(`${COMPANIES[provider].api}${route}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${key}`, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(120_000) });
  if (res.ok) return res.json();
  // The company's own message may repeat part of the key, so it is not passed on.
  throw Object.assign(new Error(`${COMPANIES[provider].name} answered ${res.status}`), { status: res.status });
}
const explain = (err, provider) => {
  const { name } = COMPANIES[provider];
  if (err.status === 401 || err.status === 403) return `${name} did not accept this key.`;
  if (err.status === 402 || err.status === 429) return `${name} says the limit is reached or there is no credit.`;
  return err.status ? `${name} could not do this with the chosen model.` : `${name} could not be reached.`;
};
const own = (key) => new Anthropic({ apiKey: key, authToken: null, fetch: http });

// Lists what the key may use. This costs nothing and sends none of her data.
export async function modelsFor(provider, key) {
  key = clean(key);
  if (!Object.hasOwn(COMPANIES, provider)) throw new Error('Choose a company.');
  if (!/^[\x21-\x7e]{16,400}$/.test(key)) throw new Error('This does not look like an API key.');
  let list;
  try { list = provider === 'anthropic' ? (await own(key).models.list({ limit: 50 })).data : (await call(provider, key, '/models')).data; } catch (err) { throw new Error(explain(err, provider)); }
  const when = (m) => (m.created_at ? Date.parse(m.created_at) / 1000 : m.created || 0);
  const ids = [...new Set(list.filter((m) => !NOT_TEXT.test(m.id) && m.capabilities?.completion_chat !== false).sort((a, b) => when(b) - when(a)).map((m) => m.id))].slice(0, 40);
  if (!ids.length) throw new Error('This key has no model that can read text.');
  return ids;
}

async function askOwn({ provider, key, model }, { schema, system, input }) {
  if (provider === 'anthropic') {
    const r = await own(key).beta.messages.parse({ model, max_tokens: 16000, output_config: { format: betaZodOutputFormat(schema) }, system, messages: [{ role: 'user', content: input }] });
    if (r.stop_reason !== 'end_turn' || !r.parsed_output) throw new Error(`Claude stopped early: ${r.stop_reason}`);
    return r.parsed_output;
  }
  const { $schema, ...shape } = z.toJSONSchema(schema);
  const r = await call(provider, key, '/chat/completions', { model, messages: [{ role: 'system', content: system }, { role: 'user', content: input }], response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema: shape } } });
  const c = r.choices?.[0];
  if (c?.finish_reason !== 'stop' || !c.message?.content) throw new Error(`${COMPANIES[provider].name} stopped early: ${c?.finish_reason}`);
  return schema.parse(JSON.parse(c.message.content));
}

// One short invented message shows whether the model can fill in our form.
export async function useOwn(provider, key, model) {
  const next = { mode: 'own', provider, key: clean(key), model };
  try {
    const r = await askOwn(next, { schema: z.object({ day: z.string() }), system: 'Return the weekday that is mentioned, in English.', input: 'The meeting is on Tuesday.' });
    if (!/tuesday/i.test(r.day)) throw Object.assign(new Error('wrong'), { status: 422 });
  } catch (err) { throw new Error(err.status || err.name === 'TypeError' || err.name === 'TimeoutError' ? explain(err, provider) : `${model} cannot sort emails reliably. Choose another model.`); }
  choose(next);
}

// `model` is for the AI that comes with the app. Her own account uses the model she picked.
export async function askAi({ schema, system, input, model }) {
  if (choice.mode === 'own') return askOwn(choice, { schema, system, input });
  if (choice.mode !== 'included') throw new Error('AI is switched off');
  const r = await new Anthropic().beta.messages.parse({
    model, max_tokens: 16000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    output_config: { effort: 'medium', format: betaZodOutputFormat(schema) }, system, messages: [{ role: 'user', content: input }],
  });
  if (r.stop_reason !== 'end_turn' || !r.parsed_output) throw new Error(`Claude stopped early: ${r.stop_reason}`);
  return r.parsed_output;
}
