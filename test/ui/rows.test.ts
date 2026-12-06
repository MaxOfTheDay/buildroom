/**
 * Guard: one row pattern (docs/design-system.md "Rows"). A hover fill means the whole row is the target, so every
 * clickable row is a ListRow (src/ui/components/list-row.tsx): no hand-made click handlers on list items, no hover
 * fills of their own, and the arrow cursor everywhere but links. The live check (no dead strip on any lit row, one
 * Tab stop per list, arrow keys) is scripts/smoke/rows.ts.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '../../src');
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(SRC).filter((f) => /\.(tsx?|css)$/.test(f)).map((p) => ({ f: relative(SRC, p), src: readFileSync(p, 'utf8') }));

/** Whole surfaces that are one target but are not rows; each keeps its own keyboard stop inside. */
const CLICKABLE_SURFACES: Record<string, string> = {
  'ui/components/list-row.tsx': 'the row primitive itself',
  'app/Pane.tsx': 'a folded pane rail opens the pane; its toggle is the keyboard stop',
  'app/IssuesTray.tsx': 'the folded Issues header opens the list; its toggle is the keyboard stop',
  'ui/components/icon-button.tsx': 'Toolbar: arrow keys between its buttons',
};

describe('rows', () => {
  it('a click on a whole row or surface goes through ListRow', () => {
    for (const { f, src } of files) {
      if (CLICKABLE_SURFACES[f] || !f.endsWith('.tsx')) continue;
      expect(src, `${f}: a click handler on a non-interactive element; use ListRow (docs/design-system.md "Rows")`)
        .not.toMatch(/no-(static|noninteractive)-element-interactions/);
      expect(src, `${f}: an <li> with its own click; use ListRow`).not.toMatch(/<li\b[^>]*\bonClick=/);
    }
  });

  it('rows draw no hover or selected fill of their own', () => {
    for (const { f, src } of files.filter((x) => x.f.endsWith('.css') && x.f !== 'ui/theme.css')) {
      const rules = src.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+\{[^}]*\}/g) ?? [];
      for (const r of rules) {
        const [sel, body] = r.split('{');
        if (/\b(li|tr)\b[^,]*:hover/.test(sel) && /background/.test(body)) expect.fail(`${f}: "${sel.trim()}" sets a row hover fill; rows get it from .list-row`);
        if (/\b(li|tr)\b[^,]*\.(picked|selected|some|hovered)\b/.test(sel) && /background/.test(body)) expect.fail(`${f}: "${sel.trim()}" sets a row state fill; use ListRow's selected/partly/hovered`);
      }
    }
  });

  it('the arrow cursor everywhere; only links show the hand', () => {
    for (const { f, src } of files) {
      const code = src.replace(/\/\*[\s\S]*?\*\//g, '');
      for (const m of code.matchAll(/([^{};]*)\{[^}]*cursor:\s*pointer/g)) expect(m[1].trim(), `${f}: cursor: pointer outside a link`).toMatch(/^a\[href\]$/);
      expect(code, `${f}: cursor-pointer`).not.toMatch(/\bcursor-pointer\b/);
    }
  });
});
