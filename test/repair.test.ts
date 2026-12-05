import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStl } from '../src/io/importers/stl';
import { analyzeMesh } from '../src/geometry/analysis';
import { repairMesh, orientation } from '../src/geometry/repair';

const load = (f: string) => { const b = readFileSync(`test/fixtures/${f}`); return parseStl(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); };

describe('repair', () => {
  it('closes the holes in broken_Bracket_holes', () => {
    const m = load('broken_Bracket_holes.stl');
    expect(analyzeMesh(m).holes).toBe(2);
    const { mesh, report } = repairMesh(m);
    const a = analyzeMesh(mesh);
    expect(report.holesFilled).toBe(2);
    expect(a.watertight).toBe(true);
    expect(a.shells).toBe(1);
    const original = analyzeMesh(load('Bracket_L_v3.stl')).volume;
    expect(Math.abs(a.volume - original) / original).toBeLessThan(0.01);
  });
  it('re-orients the flipped triangles in broken_Housing_flipped', () => {
    const m = load('broken_Housing_flipped.stl');
    expect(orientation(m).count).toBe(10);
    const { mesh, report } = repairMesh(m);
    expect(report.flipped).toBe(10);
    const a = analyzeMesh(mesh);
    expect(a.watertight).toBe(true);
    expect(a.volume).toBeCloseTo(analyzeMesh(load('Housing_top.stl')).volume, 0);
  });
  it('leaves clean parts unchanged', () => {
    for (const f of ['Grip.stl', 'Duct_elbow.stl', 'Clip_A.stl']) {
      const m = load(f);
      const { mesh, report } = repairMesh(m);
      expect(report.flipped + report.holesFilled + report.removedDegenerate + report.removedDuplicate).toBe(0);
      expect(mesh.indices).toEqual(m.indices);
    }
  });
  it('turns an inside-out part outward', () => {
    const m = load('Knob.stl');
    const inv = m.indices.slice();
    for (let t = 0; t < inv.length; t += 3) { const x = inv[t + 1]; inv[t + 1] = inv[t + 2]; inv[t + 2] = x; }
    const { report } = repairMesh({ positions: m.positions, indices: inv });
    expect(report.flipped).toBe(inv.length / 3);
  });
});
