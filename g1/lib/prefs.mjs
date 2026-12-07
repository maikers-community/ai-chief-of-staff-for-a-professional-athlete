// When she wants to hear from the bot. Her choice is kept with her data and counts at once.
import { settings } from './calendar.mjs';

export const BRIEF_TIMES = [30, 60, 90, 120]; // minutes before a meeting
export const MORNING_TIMES = Array.from({ length: 13 }, (_, i) => `${String(5 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`); // 05:00 to 11:00

// brief: minutes, or 0 for off. morning: a time, or '' for off.
export function prefsOf(store, env = process.env) {
  return { brief: settings.briefMinutesBefore, morning: env.BRIEF_AT || '07:30', ...store.data.prefs };
}
export function savePrefs(store, { brief, morning }) {
  const now = prefsOf(store);
  const okBrief = brief === '0' || BRIEF_TIMES.includes(Number(brief)) || Number(brief) === now.brief;
  if (!okBrief || !(morning === '' || MORNING_TIMES.includes(morning) || morning === now.morning)) throw new Error('Choose a time from the list.');
  store.data.prefs = { brief: Number(brief), morning };
  store.save();
}
