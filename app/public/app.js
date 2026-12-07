document.querySelector('#import')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target, status = form.querySelector('[role=status]'), button = form.querySelector('button');
  button.disabled = true;
  let added = 0;
  try {
    const files = [...form.files.files];
    for (const [i, file] of files.entries()) {
      const last = i === files.length - 1; // the server sorts once, after the last file
      status.textContent = last ? 'Sorting the emails. This can take half a minute…' : `Reading ${i + 1} of ${files.length}…`;
      const res = await fetch('/import', { method: 'POST', headers: { 'x-csrf': form.dataset.csrf, 'content-type': 'application/octet-stream', ...(last ? {} : { 'x-more': '1' }) }, body: file });
      if (!res.ok) throw new Error(await res.text());
      added += (await res.json()).added;
    }
    location.href = `/inbox?added=${added}`;
  } catch (err) { status.textContent = `Import failed: ${err.message}`; button.disabled = false; }
});

for (const form of document.querySelectorAll('form[data-busy]')) form.addEventListener('submit', () => {
  const button = form.querySelector('button');
  button.textContent = form.dataset.busy;
  button.disabled = true;
});

// Inside Telegram. Its data arrives after the # of the address, which never reaches the server by itself.
// These are the same messages Telegram's own script sends; leaving that script out keeps other sites' code off her emails.
const inTelegram = window.TelegramWebviewProxy || (window.external && 'notify' in window.external);
function tellTelegram(eventType, eventData = {}) {
  if (window.TelegramWebviewProxy) window.TelegramWebviewProxy.postEvent(eventType, JSON.stringify(eventData));
  else if (inTelegram) window.external.notify(JSON.stringify({ eventType, eventData }));
}

// Telegram's own bars take the colour of the page, also when the phone changes between light and dark.
const dark = matchMedia('(prefers-color-scheme: dark)');
function paintTelegram() {
  const color = getComputedStyle(document.documentElement).getPropertyValue('--ground').trim();
  for (const part of ['header', 'background', 'bottom_bar']) tellTelegram(`web_app_set_${part}_color`, { color });
}
if (inTelegram) { paintTelegram(); dark.addEventListener('change', paintTelegram); }

const opening = document.querySelector('#telegram');
if (opening) (async () => {
  tellTelegram('web_app_ready');
  tellTelegram('web_app_expand');
  const status = opening.querySelector('[role=status]');
  const initData = new URLSearchParams(location.hash.slice(1)).get('tgWebAppData');
  if (!initData) { opening.querySelector('h1').textContent = 'Open this from Telegram'; return; }
  try {
    const res = await fetch('/login/telegram', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: initData });
    if (!res.ok) throw new Error(await res.text());
    location.replace(opening.dataset.to);
  } catch (err) { opening.querySelector('h1').textContent = 'Not logged in'; status.textContent = `${err.message} Close this and tap the button in the chat again.`; }
})();

for (const button of document.querySelectorAll('[data-close]')) {
  button.hidden = !inTelegram;
  button.addEventListener('click', () => tellTelegram('web_app_close'));
}

// Some app browsers have no clipboard access, so there is an older way as well.
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* try the older way */ }
  const box = Object.assign(document.createElement('textarea'), { value: text, readOnly: true, className: 'hide' });
  document.body.append(box);
  box.select();
  const ok = document.execCommand('copy');
  box.remove();
  return ok;
}

// Keeps the picked time free. Says so only if that failed.
async function pick(button, status) {
  if (!button.dataset.pick) return;
  const form = button.closest('form');
  const body = new URLSearchParams({ csrf: form.elements.csrf.value, version: form.elements.version.value, choice: button.dataset.pick });
  try {
    const res = await fetch(form.getAttribute('action').replace('/action/', '/pick/'), { method: 'POST', body, keepalive: true });
    if (!res.ok) status.textContent = `${await res.text()} Reload this page before you answer.`;
  } catch { status.textContent = 'No connection. The time is not kept free.'; }
}
const statusNear = (el) => (el.closest('.draft') || el.closest('.panel') || el.closest('form'))?.querySelector('[role=status]');

for (const button of document.querySelectorAll('[data-copy]')) button.addEventListener('click', async () => {
  const from = document.getElementById(button.dataset.copy), status = statusNear(button);
  const copied = await copyText(from.value ?? from.textContent);
  status.textContent = copied ? 'Not answered until you send it.' : 'Copying did not work. Press and hold the text instead.';
  if (copied) { button.textContent = 'Copied'; setTimeout(() => { button.textContent = 'Copy reply'; }, 2000); }
  await pick(button, status);
});

// Letters and digits only, so that nothing on the way changes the text.
const pack = (o) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const unpack = (s) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))));

for (const link of document.querySelectorAll('[data-write]')) link.addEventListener('click', (e) => {
  const from = document.getElementById(link.dataset.write), { app, to, subject, web } = link.dataset;
  link.href = `/go#${pack({ app, to, subject, web, body: from.value ?? from.textContent })}`;
  if (inTelegram) { e.preventDefault(); tellTelegram('web_app_open_link', { url: link.href }); }
  const status = statusNear(link);
  status.textContent = 'Not answered until you send it.';
  pick(link, status);
});

for (const link of document.querySelectorAll('a[data-day]')) link.addEventListener('click', (e) => {
  const { account, day, web } = link.dataset;
  link.href = `/go#${pack({ app: 'Outlook', account, day, web })}`;
  if (inTelegram) { e.preventDefault(); tellTelegram('web_app_open_link', { url: link.href }); }
  pick(link, statusNear(link));
});

for (const link of document.querySelectorAll('a[data-read]')) link.addEventListener('click', (e) => {
  const { read, subject, from, account, web } = link.dataset;
  link.href = `/go#${pack({ app: read, find: subject, from, account, web })}`;
  if (inTelegram) { e.preventDefault(); tellTelegram('web_app_open_link', { url: link.href }); }
});

const APPS = {
  Outlook: { open: 'ms-outlook://', compose: 'ms-outlook://compose?', web: /^https:\/\/outlook\.(live|office|office365)\.com\// },
  Gmail: { open: 'googlegmail://', compose: 'googlegmail:///co?', web: /^https:\/\/mail\.google\.com\/mail\// },
};
const going = document.querySelector('#go');
// A second reply opened in the same browser tab changes only the part after the #. Without this, the first reply stays.
if (going) addEventListener('hashchange', () => location.reload());
if (going) try {
  const m = unpack(location.hash.slice(1)), kind = APPS[m.app], app = going.querySelector('[data-compose]'), original = going.querySelector('[data-original]');
  if (m.day) {
    app.href = `ms-outlook://events?view=day&date=${encodeURIComponent(m.day)}`;
    original.textContent = 'Outlook on the web';
    going.querySelector('[data-after]').textContent = `Tap the meeting and answer it there, with ${m.account}. Then go back to Telegram.`;
  } else if (m.find !== undefined) {
    app.href = kind.open;
    going.querySelector('[data-after]').textContent = `Look for “${m.find || '(no subject)'}” from ${m.from}${m.account ? `, in ${m.account}` : ''}. The app cannot open one email directly; the web can.`;
  } else app.href = kind.compose + ['to', 'subject', 'body'].map((k) => `${k}=${encodeURIComponent(m[k])}`).join('&');
  app.textContent = m.day ? 'Show that day in Outlook' : `Open the ${m.app} app`;
  going.querySelector('h1').textContent = `Opening ${m.app}…`;
  app.hidden = false;
  if (kind.web.test(m.web)) { original.href = m.web; original.hidden = false; }
  location.href = app.href;
} catch { going.querySelector('h1').textContent = 'Open this from Telegram'; }

for (const link of document.querySelectorAll('[data-open]')) link.addEventListener('click', (e) => {
  if (inTelegram) { e.preventDefault(); tellTelegram('web_app_open_link', { url: link.href }); }
  pick(link, statusNear(link));
});

// Google does not allow signing in inside Telegram, so it opens in the phone's browser with a one-time link.
for (const link of document.querySelectorAll('[data-connect]')) link.addEventListener('click', async (e) => {
  if (!inTelegram) return;
  e.preventDefault();
  const status = link.parentElement.querySelector('[role=status]');
  try {
    const res = await fetch('/ticket', { method: 'POST', body: new URLSearchParams({ csrf: link.dataset.csrf, to: link.dataset.connect }) });
    if (!res.ok) throw new Error(await res.text());
    tellTelegram('web_app_open_link', { url: await res.text() });
  } catch (err) { status.textContent = `${err.message || 'No connection'}. Try again.`; }
});
// Back from the browser: show whether the account is connected.
if (document.querySelector('#setup [data-connect]')) document.addEventListener('visibilitychange', () => { if (!document.hidden) location.reload(); });

// Back from another view: the page returns as it was left, with the menu open.
addEventListener('pageshow', (e) => { if (e.persisted) document.querySelector('#views:popover-open')?.hidePopover(); });
