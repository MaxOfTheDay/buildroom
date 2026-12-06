import { describe, expect, it } from 'vitest';
import { changedTriangles, repairMessage, repairTargets } from '../src/core/commands/ops/repair';

const r = (o: Partial<{ holesFilled: number; addedTriangles: number; flipped: number; removedDegenerate: number; removedDuplicate: number }>) =>
  ({ holesFilled: 0, addedTriangles: 0, flipped: 0, removedDegenerate: 0, removedDuplicate: 0, ...o });

describe('repair preview words', () => {
  it('says green only when the preview draws green', () => {
    expect(repairMessage(['Cracked bauble'], [r({ holesFilled: 1, addedTriangles: 8 })])).toBe('Repair Cracked bauble: closes 1 hole. Green shows what is added.');
    expect(repairMessage(['Star'], [r({ flipped: 12 })])).toBe('Repair Star: turns 12 inside-out triangles outward. Green shows the turned triangles.');
    expect(repairMessage(['A', 'B'], [r({ holesFilled: 2, addedTriangles: 9 }), r({ flipped: 1 })])).toBe('Repair 2 parts: closes 2 holes, turns 1 inside-out triangle outward. Green shows the new and turned triangles.');
    // removed triangles are gone: nothing on screen to point at
    expect(repairMessage(['Hook'], [r({ removedDegenerate: 3, removedDuplicate: 1 })])).toBe('Repair Hook: removes 3 empty triangles, removes 1 duplicate triangle.');
    expect(repairMessage(['Bauble'], [r({})])).toBe('Bauble: nothing to repair.');
  });
  it('marks added and turned triangles', () => {
    expect([...changedTriangles({ added: Uint32Array.of(9, 10), turned: Uint32Array.of(2) })]).toEqual([2, 9, 10]);
    expect([...changedTriangles({ added: new Uint32Array(0), turned: Uint32Array.of(4) })]).toEqual([4]);
  });
  it('repairs the parts that need it, not a clean selection', () => {
    const issues = [{ fixCommandId: 'parts.repair', partId: 'cracked' }, { fixCommandId: 'parts.setUnits', partId: 'bell' }];
    expect(repairTargets(['star'], issues)).toEqual(['cracked']);
    expect(repairTargets(['star', 'cracked'], issues)).toEqual(['cracked']);
    expect(repairTargets([], issues)).toEqual(['cracked']);
    expect(repairTargets(['star'], [])).toEqual(['star']);
  });
});
