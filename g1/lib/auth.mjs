import crypto from 'node:crypto';

const token = () => crypto.randomBytes(32).toString('base64url');
const digest = (s) => crypto.createHash('sha256').update(s).digest();

// Telegram signs the data it gives to a Mini App with the bot token. Returns the user id, or null.
// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
export function telegramUser(initData, botToken, now = Date.now()) {
  const fields = new URLSearchParams(initData);
  const hash = fields.get('hash') || '';
  if (!botToken || !/^[0-9a-f]{64}$/.test(hash)) return null;
  fields.delete('hash');
  const text = [...fields].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest();
  if (!crypto.timingSafeEqual(hmac(hmac('WebAppData', botToken), text), Buffer.from(hash, 'hex'))) return null;
  const age = now - Number(fields.get('auth_date')) * 1000;
  if (!(age > -60_000 && age < 5 * 60_000)) return null; // an old link cannot be used again
  try { return JSON.parse(fields.get('user')).id ?? null; } catch { return null; }
}

// Passwordless login: a 6-digit code goes to the paired Telegram chat.
// The code works only in the browser that asked for it. Restarting logs everyone out.
export function createAuth({ deliver, botToken = '', ownerId = () => null, now = Date.now }) {
  const sessions = new Map();
  let challenge = null; // one at a time: there is one user
  let failures = [];
  let lastSent = -Infinity;
  const tickets = new Map();
  // Signing in to Google happens in the phone's browser, which has no session. The link works once, for two minutes,
  // and the session it opens can only connect an account.
  const enter = (ticket) => {
    const until = tickets.get(ticket);
    tickets.delete(ticket);
    if (!until || now() > until) return { error: 'This link has expired. Go back to Telegram and try again.' };
    const sid = token();
    sessions.set(sid, { csrf: token(), expires: now() + 15 * 60_000, only: 'connect' });
    return { sid };
  };
  const ticket = () => {
    for (const [k, until] of tickets) if (now() > until) tickets.delete(k);
    const t = token();
    tickets.set(t, now() + 2 * 60_000);
    return t;
  };
  const open = () => {
    const sid = token();
    sessions.set(sid, { csrf: token(), expires: now() + 12 * 60 * 60_000 });
    return { sid };
  };
  return {
    enter, ticket,
    async request() {
      if (now() - lastSent < 30_000) return { error: 'Wait 30 seconds before asking for another code.' };
      lastSent = now();
      const code = String(crypto.randomInt(1_000_000)).padStart(6, '0');
      const id = token();
      const next = { id, hash: digest(id + code), expires: now() + 5 * 60_000, tries: 0 };
      try { await deliver(code); } catch { return { error: 'The code could not be sent. Try again.' }; }
      challenge = next;
      return { id };
    },
    verify(id, code) {
      failures = failures.filter((t) => now() - t < 60 * 60_000);
      if (failures.length >= 20) return { error: 'Too many wrong codes. Try again in an hour.' };
      if (!challenge || challenge.id !== id || now() > challenge.expires) return { error: 'This code has expired. Ask for a new one.' };
      challenge.tries += 1;
      if (!crypto.timingSafeEqual(challenge.hash, digest(id + String(code).replace(/\s/g, '')))) {
        failures.push(now());
        if (challenge.tries >= 5) { challenge = null; return { error: 'Too many wrong codes. Ask for a new one.' }; }
        return { error: 'That code is not right.' };
      }
      challenge = null; // single use
      return open();
    },
    // Opened from a button in the bot: no code needed, but only for the paired person.
    telegram(initData) {
      const id = telegramUser(initData, botToken, now());
      return id !== null && id === ownerId() ? open() : { error: 'Telegram could not confirm that this is you.' };
    },
    session(sid) {
      const s = sessions.get(sid);
      if (!s) return null;
      if (now() > s.expires) { sessions.delete(sid); return null; }
      return s;
    },
    logout: (sid) => sessions.delete(sid),
  };
}
