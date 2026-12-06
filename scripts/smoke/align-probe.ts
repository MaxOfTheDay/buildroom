/**
 * Line alignment probe (docs/design-system.md, "Row anatomy"). For each one-line row it finds:
 * - `baseline`: two text runs in the row whose baselines differ (a title and its muted meta must share one);
 * - `centre`: a lead or trailing piece (icon, mark, chevron, button, count) whose middle is off the row's middle;
 * - `text`: the text's optical middle (baseline − half the cap height) off the row's middle.
 * Pure DOM, run in the page: `ALIGN_PROBE(selector, tolerance)` returns findings, each with the row's text.
 */
export const ALIGN_PROBE = `(selector, tol = 1) => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && +cs.opacity > 0; };
  const ownText = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const CONTROL = 'button:not([data-row-main]), [role=button]:not([data-row-main]), input, select, textarea, [role=switch], [role=checkbox]';
  // the first text node's baseline: wrapped for a moment in a span holding a zero-size inline marker (works in flex and grid parents too)
  const baseline = (e) => {
    const t = [...e.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    const w = document.createElement('x-probe'), m = document.createElement('x-probe'); // a tag no stylesheet names
    m.style.cssText = 'display:inline-block;width:0;height:0;padding:0;margin:0;border:0'; w.style.cssText = 'display:inline';
    e.insertBefore(w, t); w.append(m, t);
    const y = m.getBoundingClientRect().bottom;
    e.insertBefore(t, w); w.remove();
    return y;
  };
  // screen-reader-only text (clipped to 1 px) is not on screen
  const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  const name = (e) => (e.getAttribute('aria-label') || e.textContent || e.className?.baseVal || e.className || e.tagName).toString().trim().slice(0, 40);
  const out = [];
  const rows = selector === 'flex-lines'
    ? [...document.querySelectorAll('body *')].filter((e) => { const c = getComputedStyle(e); if (!/flex/.test(c.display) || c.flexDirection !== 'row' || !vis(e)) return false;
        const h = e.getBoundingClientRect().height; return h >= 14 && h <= 44 && [...e.children].filter(vis).length >= 2; })
    : [...document.querySelectorAll(selector)];
  for (const row of rows) {
    if (!vis(row)) continue;
    const rb = row.getBoundingClientRect();
    const cs = getComputedStyle(row);
    const pt = parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth), pb = parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth);
    const mid = rb.top + pt + (rb.height - pt - pb) / 2;
    const where = (row.closest('[data-slot], [class]')?.getAttribute('data-slot') || row.className?.baseVal || row.className || '').toString().split(' ')[0];
    const label = row.textContent.trim().replace(/\\s+/g, ' ').slice(0, 60);
    // text runs: elements with their own text, not inside a small control of the row (a button's label is the button's business)
    const runs = [...row.querySelectorAll('*')].concat(row).filter((e) => ownText(e) && vis(e) && shown(e) && !(e.closest(CONTROL) && row.contains(e.closest(CONTROL)) && e.closest(CONTROL) !== row));
    // a row that wraps (narrow panes) puts its lead and trailing pieces on its first line, not on the middle of the block
    const lh = runs.length ? parseFloat(getComputedStyle(runs[0]).lineHeight) || 20 : 20;
    const isPiece = (ch) => ch.matches('svg, img, ' + CONTROL) || (!ownText(ch) && !ch.querySelector('*:not(svg):not(path):not(circle):not(line):not(rect):not(polyline):not(g)') && ch.querySelector('svg'));
    const textBottom = runs.length ? Math.max(...runs.map((e) => e.getBoundingClientRect().bottom)) : 0;
    const wrapped = runs.length && (textBottom - Math.min(...runs.map((e) => e.getBoundingClientRect().top)) > 1.6 * lh
      || [...row.children].some((ch) => vis(ch) && ch.getBoundingClientRect().top >= textBottom - 1));
    if (wrapped) {
      const first = runs.reduce((a, e) => e.getBoundingClientRect().top < a.getBoundingClientRect().top ? e : a);
      const firstMid = baseline(first) - 0.36 * parseFloat(getComputedStyle(first).fontSize);
      for (const p of [...row.children].flatMap((ch) => isPiece(ch) ? [ch] : [...ch.children].filter((g) => isPiece(g) && !g.closest('[data-row-main]')))) {
        const pb2 = p.getBoundingClientRect();
        if (!vis(p) || pb2.top >= textBottom - 1) continue; // a piece that wrapped below the text has a line of its own
        const d = pb2.top + pb2.height / 2 - firstMid;
        if (Math.abs(d) > tol + 0.5) out.push({ kind: 'first-line', where, row: label, delta: +d.toFixed(1), detail: name(p) + ' h' + pb2.height.toFixed(0) });
      }
      continue;
    }
    const bases = runs.map((e) => ({ e, y: baseline(e), fs: parseFloat(getComputedStyle(e).fontSize) }));
    if (bases.length > 1) {
      const ys = bases.map((b) => b.y), d = Math.max(...ys) - Math.min(...ys);
      if (d > tol) out.push({ kind: 'baseline', where, row: label, delta: +d.toFixed(1), detail: bases.map((b) => name(b.e) + '@' + b.y.toFixed(1)).join(' | ') });
    }
    if (bases.length) {
      const b = bases[0], c = b.y - 0.36 * b.fs; // Inter cap height ≈ 0.727 em
      if (Math.abs(c - mid) > tol + 0.5) out.push({ kind: 'text', where, row: label, delta: +(c - mid).toFixed(1), detail: name(b.e) });
    }
    // pieces: direct children (and the row's own controls) that are icons or controls, centred on the row
    const pieces = [...row.children].flatMap((ch) => ch.matches('svg, img, ' + CONTROL) || (!ownText(ch) && !ch.querySelector('*:not(svg):not(path):not(circle):not(line):not(rect):not(polyline):not(g)') && ch.querySelector('svg')) ? [ch] : []);
    for (const p of pieces) {
      if (!vis(p)) continue;
      const pb2 = p.getBoundingClientRect(), d = pb2.top + pb2.height / 2 - mid;
      if (Math.abs(d) > tol) out.push({ kind: 'centre', where, row: label, delta: +d.toFixed(1), detail: name(p) + ' h' + pb2.height.toFixed(0) });
    }
  }
  return out;
}`;
