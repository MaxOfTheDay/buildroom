import { describe, expect, it } from 'vitest';
import { polymerPbf } from '../src/tech/polymer-pbf';
import { emptyBuild, translation } from '../src/core/model/build';
import { getMachine, effectiveVolume, extentOutside, VOLUME_TOL } from '../src/machines';
import { extentOf, extentBox, extentRadius, hull2d } from '../src/geometry/extent';
import { bounds } from '../src/geometry/mesh';
import type { MeshInfo, Mat4, MachineProfile } from '../src/core/model/types';

/** Points on a sphere (radius r, resting on Z = 0, XY-centred), like an imported round part. */
function sphere(r: number, n = 24): Float32Array {
  const p: number[] = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j < 2 * n; j++) {
    const th = (Math.PI * i) / n, ph = (Math.PI * j) / n;
    p.push(r * Math.sin(th) * Math.cos(ph), r * Math.sin(th) * Math.sin(ph), r + r * Math.cos(th));
  }
  return new Float32Array(p);
}
/** Vertical cylinder (radius r, height h), resting on Z = 0. */
function cylinder(r: number, h: number, n = 64): Float32Array {
  const p: number[] = [];
  for (let j = 0; j < n; j++) for (const z of [0, h]) p.push(r * Math.cos((2 * Math.PI * j) / n), r * Math.sin((2 * Math.PI * j) / n), z);
  return new Float32Array(p);
}
const turnZ = (deg: number, t: [number, number, number]): Mat4 => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1]);
};

function setup(positions: Float32Array, machine: MachineProfile, override?: { x: number; y: number; z: number }) {
  const b = emptyBuild(machine.id, 'polymer-pbf');
  if (override) b.machineOverrides.buildVolume = override;
  b.parts.p = { id: 'p', name: 'Round', source: { fileName: 'x', format: 'stl' }, unitsDetected: 'mm', meshId: 'm', quantity: 1 };
  const bb = bounds({ positions, indices: new Uint32Array(0) });
  const info: MeshInfo = { id: 'm', triangles: 0, bounds: { min: bb.min, max: bb.max }, lodTriangles: [0] };
  const ctx = { info: () => info, extent: (_: string, m: ArrayLike<number>) => extentOf(positions, [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]) };
  const check = (transform: Mat4) => {
    b.instances.a = { id: 'a', partId: 'p', transform, locked: false };
    return polymerPbf.validators.flatMap((v) => v(b, machine, ctx)).filter((i) => i.kind === 'out-of-volume').length > 0;
  };
  return { b, ctx, check };
}

describe('out of volume: exact geometry, one tolerance', () => {
  it('the extent is the turned vertices\' exact box and outline', () => {
    const pos = sphere(50);
    for (const deg of [0, 17, 45, 90]) {
      const m = turnZ(deg, [3, -4, 1]);
      const e = extentOf(pos, [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]);
      const box = extentBox(e, m);
      // brute force over the vertices
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let v = 0; v < pos.length; v += 3) {
        const w = [m[0] * pos[v] + m[4] * pos[v + 1] + m[8] * pos[v + 2] + m[12], m[1] * pos[v] + m[5] * pos[v + 1] + m[9] * pos[v + 2] + m[13], m[2] * pos[v] + m[6] * pos[v + 1] + m[10] * pos[v + 2] + m[14]];
        for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], w[k]); max[k] = Math.max(max[k], w[k]); }
      }
      for (let k = 0; k < 3; k++) { expect(box.min[k]).toBeCloseTo(min[k], 4); expect(box.max[k]).toBeCloseTo(max[k], 4); }
      expect(extentRadius(e, m, 3, -4)).toBeCloseTo(50, 3);
    }
  });

  it('2D hull keeps the rim, drops the inside', () => {
    const xs = new Float64Array([0, 10, 10, 0, 5, 3, 7, 0, 10]), ys = new Float64Array([0, 0, 10, 10, 5, 4, 6, 5, 5]);
    const h = hull2d(xs, ys);
    expect(h.length / 2).toBe(4); // the square's corners; points on edges and inside go
  });

  it('a turned round part near a wall is inside when its surface is (corner boxes said outside)', () => {
    const { check } = setup(sphere(100), getMachine('eos-p396')); // 340 × 340 × 600, walls at ±170
    expect(check(turnZ(45, [65, 0, 0]))).toBe(false); // sphere reaches 165; its turned box corners reached 206
    expect(check(turnZ(45, [75, 0, 0]))).toBe(true);  // reaches 175
    expect(check(turnZ(0, [65, 0, 0]))).toBe(false);
  });

  it('a cylinder volume checks the outline against the radius, not box corners', () => {
    const m: MachineProfile = { ...getMachine('eos-p396'), id: 'cyl', buildVolume: { x: 250, y: 250, z: 300 }, buildVolumeShape: 'cylinder' };
    const { check } = setup(cylinder(100, 50), m);
    expect(check(turnZ(0, [0, 0, 0]))).toBe(false);  // corner box reaches 141 > 125, the part only 100
    expect(check(turnZ(30, [20, 0, 0]))).toBe(false); // 120
    expect(check(turnZ(0, [30, 0, 0]))).toBe(true);   // 130
  });

  it('touching the plate or a wall is inside, past the tolerance is outside', () => {
    const m = getMachine('eos-p396');
    const box = new Float32Array([-10, -10, 0, 10, 10, 20, -10, 10, 0, 10, -10, 20]);
    const { check } = setup(box, m);
    expect(check(turnZ(0, [0, 0, -VOLUME_TOL / 2]))).toBe(false);
    expect(check(turnZ(0, [0, 0, -VOLUME_TOL * 2]))).toBe(true);
    expect(check(turnZ(0, [160, 0, 0]))).toBe(false); // face on the wall at 170
    expect(check(turnZ(0, [160 + VOLUME_TOL * 2, 0, 0]))).toBe(true);
    expect(check(turnZ(0, [0, 0, 580]))).toBe(false); // top at 600
    expect(check(turnZ(0, [0, 0, 581]))).toBe(true);
  });

  it('a copy whose extent is still being measured is left out, not guessed', () => {
    const { b, ctx } = setup(sphere(100), getMachine('eos-p396'));
    b.instances.a = { id: 'a', partId: 'p', transform: turnZ(45, [75, 0, 0]), locked: false };
    const issues = polymerPbf.validators.flatMap((v) => v(b, getMachine('eos-p396'), { ...ctx, extent: () => undefined }));
    expect(issues).toEqual([]);
  });

  it('the shader and the check share one tolerance', async () => {
    const src = (await import('node:fs')).readFileSync('src/viewport/parts.ts', 'utf8');
    expect(src).toMatch(/const EPS = VOLUME_TOL/);
    const v = effectiveVolume(getMachine('eos-p396'));
    expect(extentOutside({ zMin: 0, zMax: 10, hull: new Float64Array([-1, -1, 1, -1, 1, 1, -1, 1]) }, translation([0, 0, 0]), v)).toBe(false);
  });
});
