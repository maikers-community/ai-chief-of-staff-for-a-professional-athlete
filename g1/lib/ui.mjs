// The components of design/ as functions. Same markup as design/build.py, filled with real data.
// Positions are classes (at-N, to-N: quarter hours from the top), because the page allows no inline styles.
import fs from 'node:fs';
import { esc } from './html.mjs';

const ICONS = JSON.parse(fs.readFileSync(new URL('../public/icons.json', import.meta.url), 'utf8'));
// Each icon is in the page once (see sprite). A month or a week repeats them very often.
export const ico = (k, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${k}"/></svg>`;
export const sprite = (html) => `<svg width="0" height="0" class="hide" aria-hidden="true">${[...new Set([...html.matchAll(/<use href="#i-(\w+)"/g)].map((m) => m[1]))].map((k) => `<symbol id="i-${k}" viewBox="0 0 24 24">${ICONS[k]}</symbol>`).join('')}</svg>`;

export const opens = (id) => (id ? ` popovertarget="${id}"` : '');
export const status = (s) => (s ? `<span class="status status-${s.state === 'tentative' ? 'maybe' : s.state} text-label">${esc(s.text)}</span>` : '');
export const notice = (icon, title, text) => `<div class="notice">${ico(icon)}<div><p class="text-strong">${esc(title)}</p><p class="text-body">${esc(text)}</p></div></div>`;
export const result = (text) => (text ? `<div class="notice notice-plain" role="status"><p class="text-label">${esc(text)}</p></div>` : '');
export const section = (title, body) => `<section class="section"><h2 class="text-heading section-head">${esc(title)}</h2>${body}</section>`;
export const rows = (list) => `<ul class="rows">${list.join('')}</ul>`;

export function row({ icon, title, sub = '', side = '', cls = '', drawer, href }) {
  const inner = `${icon ? ico(icon, icon === 'clash' ? 'icon-accent' : '') : ''}<span class="row-main"><span class="${icon ? 'agenda-title ' : ''}text-strong">${esc(title)}</span>${sub}</span><span class="row-side text-label${icon ? ' soft' : ''}">${esc(side)}</span>`;
  if (drawer) return `<li><button type="button" class="row ${cls}"${opens(drawer)}>${inner}${ico('open', 'icon-open')}</button></li>`;
  if (href) return `<li><a class="row ${cls}" href="${esc(href)}">${inner}${ico('open', 'icon-open')}</a></li>`;
  return `<li class="row ${cls}">${inner}</li>`;
}

export const drawer = (id, title, sub, body) => `<div class="drawer screen" role="dialog" aria-label="${esc(title)}" popover id="${id}"><header class="drawer-head"><div><h2 class="text-heading">${esc(title)}</h2><p class="text-label soft">${esc(sub)}</p></div><button type="button" class="drawer-close" aria-label="Close" popovertarget="${id}" popovertargetaction="hide"><span>${ico('close')}</span></button></header>${body}</div>`;

// On the Calendar page its tab opens a menu: views are [name, address, here]. They are links, so the back gesture works.
export function navbar(here, withAccounts, withMemory, views) {
  const places = [['/', 'today', 'Today'], ['/calendar', 'calendar', 'Calendar'], ...(withAccounts ? [['/accounts', 'account', 'Accounts']] : []), ...(withMemory ? [['/memory', 'free', 'Learned']] : [])];
  return `<nav class="navbar text-note" aria-label="Main">${places.map(([to, icon, name]) => (views && to === here
    ? `<button type="button" class="text-note" aria-current="page" aria-label="${name}, ${views.find((v) => v[2])[0]}. Change view" popovertarget="views">${ico(icon)}<span class="tab-name">${name}${ico('open', 'icon-up')}</span></button>`
    : `<a href="${to}"${to === here ? ' aria-current="page"' : ''}>${ico(icon)}${name}</a>`)).join('')}</nav>${views ? `<nav class="views text-body" aria-label="View" popover id="views">${views.map(([name, href, now]) => `<a href="${esc(href)}"${now ? ' aria-current="page"' : ''}>${name}</a>`).join('')}</nav>` : ''}`;
}

// steps: { time, icon, title, sub, state: 'past' | 'now', over, drawer }. Without an icon it is a free stretch.
export function dayLine(steps) {
  return `<ol class="dayline">${steps.map((s) => {
    const cls = `step${s.icon ? '' : ' step-free'}${s.state ? ` step-${s.state}` : ''}`;
    const inner = `<span class="step-time text-label">${s.time}</span><span class="step-mark">${s.icon ? ico(s.icon, s.icon === 'clash' ? 'icon-accent' : '') : '<span class="step-dot"></span>'}</span><span class="step-main"><span class="${s.icon ? 'text-strong' : 'text-label'}">${esc(s.title)}</span>${s.sub ? `<span class="text-label ${s.over ? 'over' : 'soft'}">${esc(s.sub)}</span>` : ''}</span>`;
    return s.drawer ? `<li><button type="button" class="${cls} step-open"${opens(s.drawer)}>${inner}${ico('open', 'icon-open')}</button></li>` : `<li class="${cls}">${inner}</li>`;
  }).join('')}</ol>`;
}

const clock = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const hour = (min) => (min % 60 ? clock(min) : String(min / 60));
// Minutes of the day -> quarter hours from the top. Every event stays at least one quarter high.
const place = (b, range) => {
  const at = Math.max(0, Math.floor((b.from - range.from) / 15));
  return [at, Math.max(at + 1, Math.min(Math.ceil((b.to - range.from) / 15), (range.to - range.from) / 15))];
};
// The hours at the side. A full hour too close to an edge of the overlap makes room for it.
function axis(range, step, edges) {
  const q = (min) => Math.round((min - range.from) / 15);
  const inside = edges.filter((m) => m >= range.from && m <= range.to);
  const hours = [];
  for (let m = Math.ceil(range.from / 60) * 60; m <= range.to; m += step) hours.push(m);
  return hours.map((m) => `<span class="at-${q(m)}${inside.some((x) => Math.abs(x - m) < 30) ? ' plain' : ''}">${m / 60}</span>`).join('')
    + inside.map((m) => `<span class="at-${q(m)} over${m % 60 ? ' part' : ''}">${hour(m)}</span>`).join('');
}
const STYLE = { strength: 'training', competition: 'training', place: 'training' }; // same block, own icon
// blocks: { from, to, kind, title, time } in minutes of the day.
function block(b, range) {
  if (b.to <= range.from || b.from >= range.to) return '';
  const [at, to] = place(b, range);
  return `<span class="block block-${STYLE[b.kind] || b.kind}${to - at < 4 ? ' block-short' : ''} text-note at-${at} to-${to}">${ico(b.kind)}<span class="block-text"><b>${esc(b.title)}</b><small>${esc(b.time)}</small></span></span>`;
}

// All days show the same hours: 8 to 18, longer if needed, 16 at most. `must` (the overlap) is always inside.
export function hoursOf(blocks, must, from = 8, to = 18) {
  const range = { from: Math.min(from * 60, ...blocks.map((b) => Math.floor(b.from / 60) * 60)), to: Math.max(to * 60, ...blocks.map((b) => Math.ceil(b.to / 60) * 60)) };
  if (range.to - range.from > 960) range.to = range.from + 960;
  if (must && must.to > range.to) { range.to = Math.ceil(must.to / 60) * 60; range.from = range.to - 960; }
  return range;
}

// days: { short, long, sub, subLong, clash, blocks }
export function board(id, days, { open, range, over, choose }) {
  const lines = [];
  for (let m = range.from; m <= range.to; m += 120) lines.push(`<i class="at-${(m - range.from) / 15}"></i>`);
  const band = over && place(over, range);
  return `<fieldset class="board ${choose ? 'board-choose' : 'board-week'}"><legend class="hide">Days</legend><div class="board-axis text-note" aria-hidden="true">${axis(range, 120, over ? [over.from, over.to] : [])}</div>
    <div class="board-lines" aria-hidden="true">${lines.join('')}</div>${band ? `<div class="board-band" aria-hidden="true"><i class="at-${band[0]} to-${band[1]}"></i></div>` : ''}
    ${days.map((d, i) => `<div class="day${d.clash ? ' day-clash' : ''}"><input class="pick-${i}" type="radio" form="" name="${id}" id="${id}-${i}"${i === open ? ' checked' : ''}><label for="${id}-${i}"><span class="text-strong"><span class="short">${esc(d.short)}</span><span class="long">${esc(d.long)}</span></span><span class="text-label${d.clash ? ' over' : ''}"><span class="short">${esc(d.sub)}</span><span class="long">${esc(d.subLong)}</span></span></label><label class="day-hours-label" for="${id}-${i}"><span class="day-hours">${d.blocks.map((b) => block(b, range)).join('')}<span class="at-${(range.to - range.from) / 15 - 1} to-${(range.to - range.from) / 15}"></span></span></label></div>`).join('')}</fieldset>`;
}

// The hours of the overlap, cut out of the board: four at most.
export function peek({ day, words, blocks, over, drawer: id }) {
  const range = { from: Math.floor(Math.min(...blocks.map((b) => b.from)) / 15) * 15, to: Math.ceil(Math.max(...blocks.map((b) => b.to)) / 15) * 15 };
  if (range.to - range.from > 240) { range.from = Math.max(range.from, Math.floor((over.from - 60) / 15) * 15); range.to = Math.min(range.to, range.from + 240); }
  const [at, to] = place(over, range);
  return `<button type="button" class="peek"${opens(id)}><span class="peek-head"><span class="text-strong">${esc(day)}</span><span class="text-label over">${esc(words)}</span>${ico('open', 'icon-open')}</span><span class="peek-hours"><span class="board-axis text-note" aria-hidden="true">${axis(range, 60, [over.from, over.to])}</span><span class="peek-band" aria-hidden="true"><i class="at-${at} to-${to}"></i></span><span class="day-hours">${blocks.map((b) => block(b, range)).join('')}</span></span></button>`;
}

// ---- Calendar: week, month and year. Each has its own address, so arrows, days and months are links. ----
const move = (href, name, cls) => (href ? `<a class="move" href="${esc(href)}" aria-label="${name}">${ico('open', cls)}</a>` : `<span class="move move-end">${ico('open', cls)}</span>`);
export const period = (title, arrows) => `<header class="period"><h1 class="text-large">${esc(title)}</h1>${arrows ? `<span class="period-move">${move(arrows[0], 'Earlier', 'icon-back')}${move(arrows[1], 'Later', '')}</span>` : ''}</header>`;

// days: { day, classes, icon, words, href }. The first one also says in which column the month starts.
const column = (day) => `col-${((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7) + 1}`;
const dayClass = (d, i, first = '') => [first, ...d.classes, i ? '' : column(d.day)].filter(Boolean).join(' ');
export const month = (days) => `<div class="month"><div class="month-names text-note" aria-hidden="true">${[...'MTWTFSS'].map((x) => `<span>${x}</span>`).join('')}</div><div class="month-days text-label">${days.map((d, i) => `<a class="${dayClass(d, i, 'cell')}" href="${esc(d.href)}" aria-label="${esc(d.words)}"><b>${Number(d.day.slice(8))}</b>${d.icon ? ico(d.icon) : ''}</a>`).join('')}</div></div>`;
export const mini = ({ name, words, href, days }) => `<a class="mini" href="${esc(href)}" aria-label="${esc(words)}"><span class="text-strong">${esc(name)}</span><span class="mini-days text-note" aria-hidden="true">${days.map((d, i) => `<span class="${dayClass(d, i)}">${Number(d.day.slice(8))}</span>`).join('')}</span></a>`;
