import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { importBuffer, withOffset } from '../src/io/import';
import { shelfLayout } from '../src/core/model/arrange';

const load = (f: string) => { const b = readFileSync(`test/fixtures/${f}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

describe('import pipeline', () => {
  it('imports every STL fixture, re-centred on the plate', () => {
    for (const f of readdirSync('test/fixtures').filter((f) => f.endsWith('.stl'))) {
      const r = importBuffer(load(f), f);
      expect(r.format).toBe('stl');
      expect(r.parts).toHaveLength(1);
      const { bounds: b, analysis } = r.parts[0];
      expect(b.min[2]).toBeCloseTo(0, 5);
      expect(b.min[0] + b.max[0]).toBeCloseTo(0, 4);
      expect(b.min[1] + b.max[1]).toBeCloseTo(0, 4);
      if (!f.startsWith('broken_')) expect(analysis.watertight).toBe(true);
      if (f.startsWith('broken_Bracket')) expect(analysis.openEdges).toBeGreaterThan(0);
    }
  });
  it('rejects unknown formats with a plain message', () => {
    expect(() => importBuffer(new ArrayBuffer(8), 'part.obj')).toThrow(/unsupported file type/);
  });
  it('composes a placement with the re-centring offset', () => {
    // 90° about Z, then translate (10,0,0); offset (1,2,3) is rotated before being added
    const rotZ = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1];
    expect(withOffset(rotZ, [1, 2, 3]).slice(12, 15)).toEqual([8, 1, 3]);
  });
});

describe('shelf layout', () => {
  it('fills rows across X and starts behind existing parts', () => {
    const area = { min: [-100, -100, 0] as [number, number, number], max: [100, 100, 100] as [number, number, number] };
    const c = shelfLayout([{ x: 80, y: 20 }, { x: 80, y: 30 }, { x: 80, y: 10 }], area, [{ min: [-50, -100, 0], max: [50, -40, 10] }]);
    expect(c[0]).toEqual([-50, -25, 0]);
    expect(c[1]).toEqual([35, -20, 0]);
    expect(c[2][1]).toBeCloseTo(-35 + 30 + 5 + 5, 5);
  });
});
