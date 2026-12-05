import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeMesh } from '../src/geometry/analysis';
import { wallThickness } from '../src/geometry/thickness';
import { parseStl } from '../src/io/importers/stl';

const load = (name: string) => {
  const b = readFileSync(`test/fixtures/${name}`);
  return parseStl(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};

describe('mesh analysis', () => {
  it('accepts a clean part', () => {
    const r = analyzeMesh(load('Bracket_L_v3.stl'));
    expect(r.watertight).toBe(true);
    expect(r.shells).toBe(1);
    expect(r.volume / 1000).toBeCloseTo(17.81, 1);
  });

  it('finds holes', () => {
    const r = analyzeMesh(load('broken_Bracket_holes.stl'));
    expect(r.watertight).toBe(false);
    expect(r.holes).toBe(2);
    expect(r.problemTriangles.length).toBeGreaterThan(0);
  });

  it('finds flipped triangles', () => {
    const r = analyzeMesh(load('broken_Housing_flipped.stl'));
    expect(r.watertight).toBe(false);
    expect(r.flippedEdges).toBeGreaterThan(0);
    expect(r.holes).toBe(0);
  });
});

describe('wall thickness', () => {
  it('flags the 0.6 mm cap against a 0.8 mm minimum', () => {
    const r = wallThickness(load('Thin_cap.stl'), 0.8);
    expect(r.minThickness).toBeCloseTo(0.6, 1);
    expect(r.thinTriangles).toBeGreaterThan(0);
  });

  it('passes a 2 mm clip', () => {
    expect(wallThickness(load('Clip_A.stl'), 0.8).thinTriangles).toBe(0);
  });
});
