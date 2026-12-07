import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { simpleParser } from 'mailparser';
import { isOwn } from './calendar.mjs';

const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 10);

export function splitMbox(buf) {
  const text = buf.toString('latin1');
  if (!text.startsWith('From ')) return [buf];
  return text.split(/(?:^|\r?\n)From [^\r\n]*\r?\n(?=[A-Za-z-]+:)/).filter((p) => p.trim())
    .map((p) => Buffer.from(p.replace(/^>(>*From )/gm, '$1'), 'latin1'));
}

// The id of a stored email, from its Message-ID.
export const mailId = (messageId) => hash(messageId);

// Adds new emails to the store. The Message-ID makes a repeated import harmless.
export async function importBuffer(store, buf, { single = false, open = null } = {}) {
  const added = [];
  for (const raw of single ? [buf] : splitMbox(buf)) {
    const m = await simpleParser(raw, { skipImageLinks: true });
    if (!m.from && !m.subject) continue;
    const messageId = m.messageId || hash(raw);
    const id = hash(messageId);
    if (store.data.emails[id]) { if (open) store.data.emails[id].open ||= open; continue; }
    const ics = m.attachments.find((a) => /calendar|ics/i.test(a.contentType) || /\.ics$/i.test(a.filename || ''));
    const refs = [].concat(m.references || [], m.inReplyTo || []);
    store.data.emails[id] = {
      id,
      threadId: hash(refs[0] || messageId),
      from: m.from?.value?.map((a) => (a.name ? `${a.name} <${a.address}>` : a.address)).join(', ') || '(unknown sender)',
      replyTo: (m.replyTo || m.from)?.value?.[0]?.address || '',
      to: [].concat(m.to || []).map((a) => a.text).join(', '),
      subject: m.subject || '(no subject)',
      date: (m.date || new Date()).toISOString(),
      text: (m.text || '').trim(),
      ...(open && { open }),
      ...(ics && { ics: ics.content.toString('utf8') }),
    };
    added.push(id);
  }
  if (added.length) store.save();
  return added;
}

export async function importPath(store, target) {
  const files = fs.statSync(target).isDirectory()
    ? fs.readdirSync(target).filter((f) => /\.(eml|mbox)$/i.test(f)).sort().map((f) => path.join(target, f))
    : [target];
  let added = [];
  for (const f of files) added = added.concat(await importBuffer(store, fs.readFileSync(f)));
  return added;
}

// For reading only: the line a mail app adds at the end says nothing. The stored text stays as it was sent.
const APP_LINE = /\s*(?:sent from (?:my |outlook|mail for|yahoo|samsung)|get outlook for|von meinem [^\n]{1,30} gesendet|gesendet (?:von|mit) (?:meinem |outlook|der outlook))[^\n]{0,160}\s*$/i;
export const readable = (text) => String(text).replace(APP_LINE, '').trimEnd();

// She deleted these in her mail app. An invitation stays: Outlook deletes its email by itself when she answers.
export function removeEmails(store, ids) {
  const { emails, items, actions, cal } = store.data;
  const kept = new Set(Object.values(cal?.events || {}).flatMap((e) => e.sources || []));
  const gone = ids.filter((id) => emails[id] && !emails[id].ics && !kept.has(id));
  for (const id of gone) {
    const { threadId } = emails[id];
    delete emails[id];
    const left = threadEmails(store, threadId), item = items[threadId];
    if (!left.length) delete items[threadId];
    else if (item) item.sources = item.sources.filter((s) => s !== id).concat(left.at(-1).id).slice(0, Math.max(1, item.sources.length - 1)); // sorted again with the same sync
    if (left.every((m) => isOwn(m.from.match(/[^\s<>",;]+@[^\s<>",;]+/)?.[0] || ''))) for (const a of Object.values(actions)) if (a.kind === 'reply' && a.threadId === threadId && a.status === 'pending') a.status = 'gone';
  }
  if (gone.length) store.save();
  return gone;
}

export function threadEmails(store, threadId) {
  return Object.values(store.data.emails).filter((e) => e.threadId === threadId).sort((a, b) => a.date.localeCompare(b.date));
}
