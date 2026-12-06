import { describe, expect, it } from 'vitest';
import { labelGhost, labelProbes, textWidth } from '../src/geometry/label-font';
import { labelFits } from '../src/app/label-spot';

describe('label under the pointer', () => {
  it('draws the strokes and the outline of the space it takes, on the surface', () => {
    const g = labelGhost('01', 5, [0, -10, 5], [0, -1, 0]);
    expect(g.length % 6).toBe(0);
    // every point sits just off the face (y = -10 - lift)
    for (let i = 1; i < g.length; i += 3) expect(g[i]).toBeCloseTo(-10.05);
  });

  it('probes the corners, the centre and along long edges', () => {
    const p = labelProbes('ABCDEFGH', 5);
    const w = textWidth('ABCDEFGH', 5) / 2;
    expect(p).toContainEqual([0, 0]);
    expect(p.some(([x, y]) => Math.abs(x + w) < 1e-9 && y === -2.5)).toBe(true);
    expect(p.length).toBeGreaterThan(8);
  });

  it('fits on a flat face, not across a step', () => {
    // face y = 0 facing -y; a step 1 mm deep for x > 3
    const surface = (step: boolean) => (o: number[]) => ({ distance: Math.abs(o[1]) + (step && o[0] > 3 ? 1 : 0), normal: [0, -1, 0] });
    expect(labelFits(surface(false), '01', 5, [0, 0, 0], [0, -1, 0], 0.5)).toBe(true);
    expect(labelFits(surface(true), '01', 5, [0, 0, 0], [0, -1, 0], 0.5)).toBe(false);
    // off the part entirely at one corner
    expect(labelFits((o) => (o[0] > 3 ? undefined : { distance: 1, normal: [0, -1, 0] }), '01', 5, [0, 0, 0], [0, -1, 0], 0.5)).toBe(false);
  });
});
