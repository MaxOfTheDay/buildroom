import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { VP } from '../../src/viewport/colors';

const css = readFileSync(new URL('../../src/ui/tokens.css', import.meta.url), 'utf8');
const token = (name: string) => css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1]?.toLowerCase();

describe('viewport colours', () => {
  it('match the --vp-* tokens the legends read', () => {
    expect(token('vp-bg')).toBe(VP.bg);
    for (const k of ['selected', 'error', 'warning', 'problem', 'added'] as const) expect(token(`vp-${k}`), k).toBe(VP[k]);
  });
  it('keep part shades neutral (no hue: hue is for state)', () => {
    for (const c of VP.parts) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
      expect(Math.max(r, g, b) - Math.min(r, g, b), c).toBeLessThanOrEqual(24);
    }
  });
});
