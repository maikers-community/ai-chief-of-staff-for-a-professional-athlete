// These two functions run inside the page, so they use nothing from outside.

// Returns what is wrong with the visible part: the open drawer, or else the page.
export function measure() {
  const out = [];
  const root = document.querySelector('.drawer:popover-open') || document.body;
  const label = (e) => `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className ? `.${e.className.trim().split(/\s+/).slice(0, 2).join('.')}` : ''} "${(e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30)}"`;
  const seen = (e) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !e.closest('.hide') && (root !== document.body || !e.closest('.drawer')) && e.getBoundingClientRect().width > 1;
  const all = [...root.querySelectorAll('*')].filter((e) => !e.closest('svg') && seen(e));

  // Nothing sticks out at the side.
  if (document.documentElement.scrollWidth > innerWidth) out.push(`The page is ${document.documentElement.scrollWidth - innerWidth}px too wide`);
  for (const e of all) {
    const r = e.getBoundingClientRect();
    if ((r.right > innerWidth + 1 || r.left < -1) && !e.closest('.block,.row-line')) out.push(`Outside the screen: ${label(e)}`);
  }
  // No text is cut off, except where the design cuts it on purpose.
  for (const e of all) if (e.matches('h1,h2,h3,.btn,.status,.row-side,.day-summary,.point,.draft-text') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') out.push(`Text is wider than its box: ${label(e)}`);

  // No empty boxes.
  for (const e of all) if (e.matches('.draft-text:not(textarea),blockquote,.notice,.row-main,.btn') && !e.textContent.trim()) out.push(`An empty box: ${label(e)}`);

  // Everything she can tap is 44px high. Words inside the sentence are the exception.
  for (const e of all) if (e.matches('a,button,summary,textarea,select,.switch-row,.field input,.day>label') && !e.matches('.fact')) {
    const { height } = e.getBoundingClientRect();
    if (height < 43.5) out.push(`Only ${Math.round(height)}px high to tap: ${label(e)}`);
  }
  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) out.push(`The id ${id} is used twice`);
  for (const e of all) if (e.hasAttribute('popovertarget') && !document.getElementById(e.getAttribute('popovertarget'))?.hasAttribute('popover')) out.push(`Opens nothing: ${label(e)}`);

  // Contrast of every text with the colour behind it.
  const rgb = (c) => { const n = c.match(/[\d.]+/g).map(Number); return { c: n.slice(0, 3), a: n[3] ?? 1 }; };
  const light = (c) => { const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const behind = (e) => { for (let x = e; x; x = x.parentElement) { const b = rgb(getComputedStyle(x).backgroundColor); if (b.a === 1) return b.c; } return [255, 255, 255]; };
  for (const e of all) {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const a = light(rgb(getComputedStyle(e).color).c), b = light(behind(e));
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 4.5) out.push(`Contrast ${ratio.toFixed(1)}: ${label(e)}`);
  }

  // An overlap is always orange, also in Month and Year.
  for (const e of all) if (e.matches('.over-day') && e.classList.contains('past')) out.push(`An overlap looks like a past day: ${label(e)}`);
  for (const e of all) if (e.matches('.period h1') && e.getBoundingClientRect().height > parseFloat(getComputedStyle(e).lineHeight) * 1.5) out.push(`The period needs two lines: ${label(e)}`);

  // The accent colour is only for overlaps.
  const probe = document.createElement('i');
  probe.style.color = 'var(--accent)';
  root.append(probe);
  const accent = getComputedStyle(probe).color;
  probe.remove();
  for (const e of all) {
    const s = getComputedStyle(e);
    if ((s.color === accent || s.backgroundColor === accent) && !e.closest('.over,.fact-clash,.block-clash,.icon-accent,.peek-band,.board-band,.over-day')) out.push(`Accent colour without an overlap: ${label(e)}`);
  }

  // The names of two days do not run into each other.
  const names = all.filter((e) => e.matches('.day>input+label>span'));
  for (const a of names) for (const b of names) {
    const r = a.getBoundingClientRect(), s = b.getBoundingClientRect(), text = document.createRange();
    text.selectNodeContents(a);
    const right = getComputedStyle(a).overflowX === 'hidden' ? Math.min(r.right, text.getBoundingClientRect().right) : text.getBoundingClientRect().right;
    if (a.closest('.board') === b.closest('.board') && Math.abs(r.top - s.top) < 2 && r.left < s.left && right > s.left - 2) out.push(`Runs into the next day: ${label(a)}`);
  }

  // The overlap sticks out over the edge of its open day, so nothing around it may cut it off.
  for (const b of all) if (b.matches('.day:has(>input:checked) .block-clash')) for (let x = b.parentElement; x && !x.matches('.board'); x = x.parentElement) {
    if (getComputedStyle(x).overflowX !== 'visible' && b.getBoundingClientRect().right > x.getBoundingClientRect().right + 1) out.push(`The overlap is cut off at the side: ${label(b)}`);
  }

  // Every event in a drawing sits at its own time.
  for (const grid of root.querySelectorAll('.board,.peek-hours')) {
    if (!seen(grid)) continue;
    const axis = grid.querySelector('.board-axis'), first = [...axis.querySelectorAll('span')].find((x) => /^\d+$/.test(x.textContent) && x.getBoundingClientRect().width);
    if (!first) { out.push('A drawing has no hours'); continue; }
    const quarter = parseFloat(getComputedStyle(grid).getPropertyValue('--quarter'));
    const zero = first.getBoundingClientRect().top - (Number(first.textContent) * 60 / 15) * quarter; // where 0:00 would be
    const bottom = grid.querySelector('.day-hours').getBoundingClientRect().bottom, top = axis.getBoundingClientRect().top;
    for (const b of grid.querySelectorAll('.block')) {
      const t = b.querySelector('small').textContent.match(/(\d\d):(\d\d)–(\d\d):(\d\d)/);
      if (!t) continue;
      const [, h1, m1, h2, m2] = t.map(Number);
      const from = Math.max(top, zero + Math.floor((h1 * 60 + m1) / 15) * quarter), to = Math.min(bottom, zero + Math.ceil(((h2 * 60 + m2) || 1440) / 15) * quarter);
      const r = b.getBoundingClientRect();
      for (const line of b.querySelectorAll('b,small')) if (line.getBoundingClientRect().height && line.getBoundingClientRect().bottom > r.bottom + 1) out.push(`Text is cut off at the bottom: ${label(b)}`);
      if (Math.abs(r.top - from) > 2.5 || Math.abs(r.bottom - to) > 2.5) out.push(`Drawn at the wrong time: ${label(b)} is at ${Math.round(r.top)}–${Math.round(r.bottom)}, should be ${Math.round(from)}–${Math.round(to)}`);
    }
  }
  return [...new Set(out)];
}

// How the parts of the design look, for comparing the app with the design's preview.
export function styles(scope) {
  const parts = ['.text-large', '.text-summary', '.fact', '.fact-clash', '.peek', '.peek-head', '.peek-hours', '.peek .block-training', '.peek .block-clash', '.section', '.section-head', '.rows', 'button.row', '.row-line', '.row-side', '.dayline', '.step-time', '.step-main', '.navbar', '.navbar a[aria-current]', '.navbar a:not([aria-current])', '.board', '.board-axis', '.day>label', '.agenda-title', '.period', '.count-head', '.count-main', '.text-count', '.count-what', '.head-action', '.navbar button', '.views', '.views a', '.screen'];
  const props = ['color', 'backgroundColor', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'borderTopWidth', 'borderTopColor', 'borderTopStyle', 'borderTopLeftRadius', 'paddingLeft', 'paddingTop', 'marginTop', 'display', 'gap'];
  const found = {};
  for (const p of parts) {
    const e = [...document.querySelectorAll(scope + p)].find((x) => !x.closest('.drawer') && x.checkVisibility());
    if (e) { const s = getComputedStyle(e); found[p] = Object.fromEntries(props.map((k) => [k, s[k]])); }
  }
  return found;
}
