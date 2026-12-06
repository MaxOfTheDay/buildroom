import { describe, expect, it } from 'vitest';
import { cutReadout } from '../src/app/section';
import type { Build } from '../src/core/model/types';

const build = { parts: { a: { name: 'Tree' }, b: { name: 'Bauble' }, c: { name: 'Hook' } } } as unknown as Build;
const cs = {
  step: 1, build,
  areas: Float32Array.from([300, 200, 100, 0]),
  groups: { a: Float32Array.from([100, 100, 100, 0]), b: Float32Array.from([150, 100, 0, 0]), c: Float32Array.from([50, 0, 0, 0]) },
};

describe('section tag readout (cutReadout)', () => {
  it('names the layer the Z cut is in: % of the plate and the parts with material there, by name', () => {
    expect(cutReadout(cs, build, 10_000, 0.5)).toEqual({ area: '3.0 % of plate', parts: ['Bauble', 'Hook', 'Tree'] });
    expect(cutReadout(cs, build, 10_000, 1.2)).toEqual({ area: '2.0 % of plate', parts: ['Bauble', 'Tree'] });
    expect(cutReadout(cs, build, 10_000, 2)?.parts).toEqual(['Tree']); // a cut on a layer edge reads the layer above
  });
  it('says nothing above or below the parts, in an empty layer, or for an older build', () => {
    expect(cutReadout(cs, build, 10_000, -1)).toBeUndefined();
    expect(cutReadout(cs, build, 10_000, 3.5)).toBeUndefined();
    expect(cutReadout(cs, build, 10_000, 9)).toBeUndefined();
    expect(cutReadout({ ...cs, build: { ...build } }, build, 10_000, 0.5)).toBeUndefined();
  });
  it('gives an area without a known plate', () => {
    expect(cutReadout(cs, build, 0, 0.5)?.area).toMatch(/cm²|mm²|in²/);
  });
});
