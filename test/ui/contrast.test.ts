import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** Reads `--name: #hex;` tokens from each `selector { … }` block of tokens.css. */
function themes(): Record<string, Record<string, string>> {
  const css = readFileSync(new URL('../../src/ui/tokens.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Record<string, Record<string, string>> = {};
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const vars = Object.fromEntries([...m[2].matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((v) => [v[1], v[2]]));
    if (Object.keys(vars).length) out[m[1].trim()] = { ...out[m[1].trim()], ...vars };
  }
  return out;
}

function luminance(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Text/background pairs the UI uses. 4.5:1 for text (WCAG AA), 3:1 for borders of inputs and focus rings. */
const TEXT: [string, string][] = [
  ['ink', 'bg'], ['ink', 'panel'], ['muted', 'panel'], ['muted', 'bg'], ['ink', 'hover'], ['ink', 'field'], ['ink', 'field-rest'], ['muted', 'field-rest'], ['muted', 'field'],
  ['on-accent', 'accent'], ['accent-ink', 'accent-soft'], ['accent-text', 'panel'], ['accent-text', 'accent-soft'], ['warn-ink', 'warn-bg'],
  ['warn', 'warn-bg'], ['info', 'info-bg'], ['info', 'panel'], ['ink', 'bad-soft'], ['ink', 'warn-bg'], ['ink', 'info-bg'],
  ['good', 'panel'], ['good', 'good-bg'], ['warn', 'panel'], ['bad', 'panel'], ['bad', 'bad-soft'],
  ['vp-ink', 'vp-bg'], ['vp-ink', 'vp-panel'], ['vp-muted', 'vp-bg'],
];
const NON_TEXT: [string, string][] = [['field-border', 'field'], ['field-border', 'panel'], ['field-border', 'field-rest'], ['accent', 'field'], ['bad', 'field-rest'], ['accent', 'panel'], ['accent-text', 'bg']];

describe('design tokens', () => {
  const raw = themes();
  const shared = raw[':root'] ?? {};
  const all = Object.fromEntries(Object.entries(raw).filter(([k]) => k !== ':root').map(([k, v]) => [k, { ...shared, ...v }]));
  it('defines a dark and a light theme', () => expect(Object.keys(all)).toEqual([":root, [data-theme='dark']", "[data-theme='light']"]));
  for (const [selector, t] of Object.entries(all)) {
    describe(selector, () => {
      for (const [fg, bg] of TEXT) {
        it(`text ${fg} on ${bg} ≥ 4.5:1`, () => {
          expect(t[fg], `--${fg} missing`).toBeDefined();
          expect(t[bg], `--${bg} missing`).toBeDefined();
          expect(contrast(t[fg], t[bg])).toBeGreaterThanOrEqual(4.5);
        });
      }
      for (const [fg, bg] of NON_TEXT) {
        it(`${fg} on ${bg} ≥ 3:1`, () => expect(contrast(t[fg], t[bg])).toBeGreaterThanOrEqual(3));
      }
      // Inputs rest without a border (theme.css .ui-control): the fill alone must set them apart from the panel,
      // while staying quiet (well below a border's 3:1).
      it('field-rest reads as a field on panel, quietly', () => {
        const c = contrast(t['field-rest'], t.panel);
        expect(c).toBeGreaterThanOrEqual(1.1);
        expect(c).toBeLessThan(1.5);
      });
    });
  }
});
