import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { importBuffer, withOffset } from '../src/io/import';
import { placeOnPlate } from '../src/core/model/arrange';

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
    expect(() => importBuffer(new ArrayBuffer(8), 'part.xyz')).toThrow(/unsupported file type/);
  });
  it('composes a placement with the re-centring offset', () => {
    // 90° about Z, then translate (10,0,0); offset (1,2,3) is rotated before being added
    const rotZ = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1];
    expect(withOffset(rotZ, [1, 2, 3]).slice(12, 15)).toEqual([8, 1, 3]);
  });
});

describe('first placement', () => {
  const area = { min: [-100, -100, 0] as [number, number, number], max: [100, 100, 100] as [number, number, number] };
  const overlap = (a: number[], b: number[]) => !(a[2] <= b[0] || a[0] >= b[2] || a[3] <= b[1] || a[1] >= b[3]);
  it('puts parts in free spots that do not overlap existing parts or each other', () => {
    const existing = [{ min: [-90, -90, 0] as [number, number, number], max: [0, 0, 10] as [number, number, number] }];
    const fp = [{ x: 40, y: 30 }, { x: 60, y: 20 }, { x: 20, y: 20 }];
    const c = placeOnPlate(fp, area, existing);
    const rects = c.map((p, i) => [p[0] - fp[i].x / 2, p[1] - fp[i].y / 2, p[0] + fp[i].x / 2, p[1] + fp[i].y / 2]);
    for (const r of rects) {
      expect(overlap(r, [-90, -90, 0, 0])).toBe(false);
      expect(r[0]).toBeGreaterThanOrEqual(-90); expect(r[2]).toBeLessThanOrEqual(90);
      expect(r[1]).toBeGreaterThanOrEqual(-90); expect(r[3]).toBeLessThanOrEqual(90);
    }
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(overlap(rects[i], rects[j])).toBe(false);
  });
  it('puts what does not fit in front of the plate', () => {
    const c = placeOnPlate([{ x: 500, y: 10 }], area, []);
    expect(c[0][1]).toBeLessThan(-100);
  });
});
