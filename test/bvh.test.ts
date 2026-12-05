import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStl } from '../src/io/importers/stl';
import { bvhOf, hasBvh, packMesh, packedBuffers, packedBytes, unpackMesh } from '../src/geometry/bvh';
import { wallThickness } from '../src/geometry/thickness';
import { findLabelPoint } from '../src/geometry/label';

const load = (f: string) => { const b = readFileSync(`test/fixtures/${f}`); return parseStl(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); };

describe('shared BVH', () => {
  it('is built once per mesh and reused by wall thickness and labels', () => {
    const m = load('Thin_cap.stl');
    expect(hasBvh(m)).toBe(false);
    wallThickness(m, 0.8);
    expect(hasBvh(m)).toBe(true);
    const b = bvhOf(m);
    findLabelPoint(m, '+z');
    expect(bvhOf(m)).toBe(b);
  });

  it('travels to another worker as a copy that measures exactly the same, without a rebuild', () => {
    const m = load('Housing_top.stl');
    const packed = packMesh(m);
    expect(packedBytes(packed)).toBeGreaterThan(m.positions.byteLength + m.indices.byteLength);
    // what comlink does with the transfer list: every buffer listed once, all detached afterwards
    const bufs = packedBuffers(packed);
    expect(new Set(bufs).size).toBe(bufs.length);
    const moved = structuredClone(packed, { transfer: bufs });
    expect(packed.positions.byteLength).toBe(0);
    const copy = unpackMesh(moved);
    expect(hasBvh(copy)).toBe(true);
    expect(Array.from(wallThickness(copy, 0.8).perTriangle)).toEqual(Array.from(wallThickness(m, 0.8).perTriangle));
  });
});
