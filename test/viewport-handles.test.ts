import { describe, expect, it } from 'vitest';
import { reachableSpot, type SafeInset } from '../src/viewport/handles';

const none: SafeInset = { top: 0, right: 0, bottom: 0, left: 0 };

describe('reachableSpot: a handle never leaves the screen', () => {
  it('keeps the preferred spot when it is visible', () => {
    expect(reachableSpot([{ x: 50, y: 50 }, { x: 10, y: 10 }], 100, 100, none)).toEqual({ x: 50, y: 50, index: 0, pinned: false });
  });
  it('moves to the next visible candidate (another corner of the plane)', () => {
    expect(reachableSpot([{ x: -40, y: 50 }, { x: 80, y: 20 }], 100, 100, none)).toMatchObject({ x: 80, y: 20, index: 1, pinned: false });
  });
  it('skips candidates inside the toolbar margins', () => {
    const inset = { top: 20, right: 0, bottom: 0, left: 0 };
    expect(reachableSpot([{ x: 50, y: 5 }, { x: 50, y: 60 }], 100, 100, inset)).toMatchObject({ index: 1, pinned: false });
  });
  it('pins to the nearest edge when no candidate is visible', () => {
    expect(reachableSpot([{ x: 300, y: -50 }], 200, 100, none)).toEqual({ x: 200, y: 0, index: 0, pinned: true });
  });
  it('ignores points behind the camera', () => {
    expect(reachableSpot([{ x: 50, y: 50, behind: true }, { x: 500, y: 50 }], 100, 100, none)).toMatchObject({ x: 100, y: 50, index: 1, pinned: true });
    expect(reachableSpot([{ x: 50, y: 50, behind: true }], 100, 100, none)).toMatchObject({ pinned: true, y: 100 });
  });
  it('always lands inside the viewport, whatever the candidates', () => {
    for (let i = 0; i < 200; i++) {
      const cands = Array.from({ length: 1 + (i % 5) }, (_, k) => ({ x: Math.sin(i * 7 + k) * 900, y: Math.cos(i * 3 + k) * 900, behind: (i + k) % 7 === 0 }));
      const s = reachableSpot(cands, 640, 480)!;
      expect(s.x).toBeGreaterThanOrEqual(0); expect(s.x).toBeLessThanOrEqual(640);
      expect(s.y).toBeGreaterThanOrEqual(0); expect(s.y).toBeLessThanOrEqual(480);
    }
  });
});
