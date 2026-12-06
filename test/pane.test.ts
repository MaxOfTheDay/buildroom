import { afterEach, describe, expect, it } from 'vitest';
import { loadPane, sizeForWindow, type PaneSpec } from '../src/app/Pane';

describe('pane sizes', () => {
  it('starts side panes from the window width, on the 8 px grid and within bounds', () => {
    expect(sizeForWindow(0.2, 264, 320, 1280)).toBe(264);
    expect(sizeForWindow(0.2, 264, 320, 1440)).toBe(288);
    expect(sizeForWindow(0.2, 264, 320, 1920)).toBe(320);
    expect(sizeForWindow(0.24, 320, 360, 1280)).toBe(320);
    expect(sizeForWindow(0.24, 320, 360, 1440)).toBe(344);
  });

  describe('remembered sizes', () => {
    const store = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
    const spec: PaneSpec = { id: 'test', min: 240, max: 420, initial: 288, oldDefaults: [240], label: 'test' };
    afterEach(() => localStorage.setItem('buildroom.pane.test', ''));
    const saved = (v: object) => localStorage.setItem('buildroom.pane.test', JSON.stringify(v));

    it('reads an old default as never dragged, and keeps the hidden state', () => {
      saved({ size: 240, hidden: true });
      expect(loadPane(spec)).toEqual({ size: 288, hidden: true });
    });
    it('keeps a dragged size, clamped to the new minimum', () => {
      saved({ size: 352, hidden: false });
      expect(loadPane(spec).size).toBe(352);
      saved({ size: 210, hidden: false });
      expect(loadPane(spec).size).toBe(240);
    });
  });
});
