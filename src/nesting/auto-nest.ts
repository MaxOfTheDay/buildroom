/**
 * Auto-nest job: several heightmap-nest passes (different orders and grid strides), each
 * reported when it beats the best so far: the first result comes fast, then it improves.
 * Pure: meshes in, transforms out. Runs inside a nest worker (see nest-worker.ts).
 */
import { nest, type NestPart, type NestOptions } from './heightmap-nest';
import type { Mesh } from '../geometry/mesh';

export interface NestGroup { key: string; mesh: Mesh; linear: number[]; instanceIds: string[]; volume: number }
export interface AutoNestOptions {
  volume: { x: number; y: number; z: number };
  origin: [number, number];
  spacing: number;
  wallMargin: number;
  rotations: NestOptions['rotations'];
  voxel: number;
  timeBudgetMs: number;
}
export interface AutoNestResult {
  transforms: Record<string, number[]>; // instance id → column-major world transform
  unplaced: string[];                   // instance ids that did not fit
  buildHeight: number;
  density: number;
  pass: number;                         // which pass produced it (1-based)
  passes: number;
  ms: number;
}

const PASSES: Pick<NestOptions, 'order' | 'stride'>[] = [
  { order: 'volume', stride: 2 }, { order: 'height', stride: 2 }, { order: 'footprint', stride: 2 },
  { order: 'volume', stride: 1 }, { order: 'height', stride: 1 }, { order: 'footprint', stride: 1 },
];

/** a · b, both column-major 4×4 */
export function mul4(a: ArrayLike<number>, b: ArrayLike<number>): number[] {
  const r = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) for (let k = 0; k < 4; k++) r[c * 4 + rr] += a[k * 4 + rr] * b[c * 4 + k];
  return r;
}

/** Bake a linear (rotation/scale, no translation) transform into a mesh copy. */
export function bakeLinear(mesh: Mesh, m: ArrayLike<number>): Mesh {
  const p = mesh.positions, out = new Float32Array(p.length);
  for (let k = 0; k < p.length; k += 3) {
    const x = p[k], y = p[k + 1], z = p[k + 2];
    for (let r = 0; r < 3; r++) out[k + r] = m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r];
  }
  return { positions: out, indices: mesh.indices };
}

export async function autoNest(groups: NestGroup[], fixed: Mesh[], opt: AutoNestOptions, onImprove: (r: AutoNestResult) => void, shouldStop: () => boolean = () => false): Promise<AutoNestResult | undefined> {
  const t0 = performance.now();
  const parts: NestPart[] = groups.map((g, k) => ({ id: String(k), mesh: g.mesh, volume: g.volume, quantity: g.instanceIds.length }));
  let best: AutoNestResult | undefined;
  const passes = opt.rotations === 'none' ? PASSES.slice(0, 4) : PASSES;
  for (let p = 0; p < passes.length; p++) {
    if (shouldStop() || (best && performance.now() - t0 > opt.timeBudgetMs)) break;
    const r = nest(parts, { volume: opt.volume, origin: opt.origin, voxel: opt.voxel, spacing: opt.spacing, wallMargin: opt.wallMargin, rotations: opt.rotations, fixed, shouldStop, ...passes[p] });
    const cursor = groups.map(() => 0);
    const transforms: Record<string, number[]> = {};
    for (const pl of r.placements) {
      const g = groups[Number(pl.partId)];
      transforms[g.instanceIds[cursor[Number(pl.partId)]++]] = mul4(pl.matrix, g.linear);
    }
    const unplaced: string[] = [];
    groups.forEach((g, k) => unplaced.push(...g.instanceIds.slice(cursor[k])));
    const cand: AutoNestResult = { transforms, unplaced, buildHeight: r.buildHeight, density: r.density, pass: p + 1, passes: passes.length, ms: performance.now() - t0 };
    if (shouldStop() && best) break;
    const better = !best || unplaced.length < best.unplaced.length || (unplaced.length === best.unplaced.length && r.buildHeight < best.buildHeight - 1e-6);
    if (better) { best = cand; onImprove(cand); }
    // let a cancel message in between passes
    await new Promise((res) => setTimeout(res, 0));
  }
  return best;
}
