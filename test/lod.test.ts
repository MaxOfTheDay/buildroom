import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStl } from '../src/io/importers/stl';
import { buildLods } from '../src/geometry/lod';
import { bounds } from '../src/geometry/mesh';

const load = (f: string) => { const b = readFileSync(`test/fixtures/${f}`); return parseStl(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); };

describe('LOD', () => {
  it('keeps small meshes at one level', async () => {
    expect(await buildLods(load('Clip_A.stl'))).toHaveLength(1);
  });
  it('builds coarser levels that share the vertex buffer and keep the shape', async () => {
    const m = load('Grip.stl');
    const levels = await buildLods(m, { ratios: [0.25, 0.06], maxError: [0.01, 0.05], minTriangles: 500 });
    expect(levels.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < levels.length; i++) expect(levels[i].length).toBeLessThan(levels[i - 1].length);
    const vCount = m.positions.length / 3;
    for (const l of levels) for (const v of l) expect(v).toBeLessThan(vCount);
    // bounds of the used vertices barely change
    const full = bounds(m);
    const used = new Set(levels[levels.length - 1]);
    const pos = new Float32Array([...used].flatMap((v) => [m.positions[v * 3], m.positions[v * 3 + 1], m.positions[v * 3 + 2]]));
    const coarse = bounds({ positions: pos, indices: new Uint32Array() });
    const ext = Math.max(...full.max.map((x, k) => x - full.min[k]));
    for (let k = 0; k < 3; k++) expect(Math.abs(coarse.max[k] - full.max[k])).toBeLessThan(ext * 0.06);
  });
});
