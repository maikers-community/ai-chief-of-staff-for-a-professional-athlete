// Where an email or event lives in her own app. She answers there herself; we send nothing.
const OUTLOOK = /^https:\/\/outlook\.(live|office|office365)\.com\//i;

export const outlookLink = (url) => (OUTLOOK.test(url || '') ? { app: 'Outlook', url } : null);
export const gmailLink = (messageId, account) => (/^[0-9a-f]+$/i.test(messageId) ? { app: 'Gmail', url: `https://mail.google.com/mail/?authuser=${encodeURIComponent(account)}#all/${messageId}` } : null);
// Her own event, to change or delete it there. authuser: the phone may be signed in to several accounts.
export const calendarLink = (url, account) => (/^https:\/\/(www|calendar)\.google\.com\/calendar\//i.test(url || '') ? { app: 'Google Calendar', url: `${url}${url.includes('?') ? '&' : '?'}authuser=${encodeURIComponent(account)}` } : null);

// The place to answer an action: its email, or the calendar event if there is no email.
// Returns { app, url } or null (sample emails and imported files live nowhere else).
export function openIn(store, action) {
  const { emails, cal } = store.data;
  const event = action.eventId && cal?.events[action.eventId];
  const ids = event ? event.sources.toReversed() : Object.values(emails).filter((m) => m.threadId === action.threadId).sort((a, b) => b.date.localeCompare(a.date)).map((m) => m.id);
  return ids.map((id) => emails[id]?.open).find(Boolean) || event?.open || null;
}

export const NO_LINK = 'No link to Gmail or Outlook: this is a sample or imported email.';

// Apps that can be opened with a filled-in email (the links are in app.js). Both were tried on an iPhone.
// No app is known to open a given email. For reading, /go opens the app and names the email; the web opens the email itself.
export const canWrite = (to) => ['Outlook', 'Gmail'].includes(to?.app);
