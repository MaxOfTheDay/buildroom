/**
 * Guard: a press never draws a focus ring (docs/design-system.md "Keyboard"). Browsers draw an outline on any
 * focused SVG or [tabindex] element, also when the mouse focused it (Max: dragging on the cross-section graph
 * framed it in blue). One base rule in tokens.css takes it away unless the focus came from the keyboard; CSS that
 * draws an outline on plain `:focus` would bring it back. The live check is scripts/smoke/cross-section.ts
 * (noRingWhileDragging, keyboardRing).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '../../src');
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const css = walk(SRC).filter((f) => f.endsWith('.css')).map((p) => ({ f: relative(SRC, p), src: readFileSync(p, 'utf8') }));

/** Rings on plain :focus that are drawn only after a keyboard focus by their own logic. */
const KEYBOARD_ONLY: Record<string, string> = {
  '.viewport canvas[data-kbd-focus]:focus': 'StatusLine sets data-kbd-focus only when the canvas was reached by Tab',
};

describe('focus rings', () => {
  it('takes the ring away from a focus that did not come from the keyboard', () => {
    const tokens = css.find((c) => c.f === 'ui/tokens.css')!.src;
    expect(tokens).toMatch(/:focus:not\(:focus-visible\)\s*\{\s*outline:\s*none;?\s*\}/);
    expect(tokens).toMatch(/:focus-visible\s*\{\s*outline:\s*2px solid/);
  });

  it('draws no outline on plain :focus', () => {
    const bad: string[] = [];
    for (const { f, src } of css) {
      for (const m of src.matchAll(/([^{}]*:focus(?![-\w(])[^{}]*)\{([^}]*)\}/g)) {
        const sel = m[1].trim().replace(/^\/\*[\s\S]*?\*\/\s*/, '');
        if (/:focus:not\(:focus-visible\)/.test(sel) || KEYBOARD_ONLY[sel]) continue;
        if (/outline\s*:\s*(?!none)/.test(m[2]) || /box-shadow/.test(m[2])) bad.push(`${f}: ${sel}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
