/**
 * Level-of-detail meshes for the viewport (SPIKES.md §1), built with meshoptimizer (MIT, WASM).
 * Levels share the vertex buffer of the full mesh; only the index buffer differs.
 */
import { MeshoptSimplifier } from 'meshoptimizer';
import type { Mesh } from './mesh';

export interface LodOptions {
  ratios: number[];      // target triangle fraction per extra level
  maxError: number[];    // max deviation per level, relative to the mesh extent
  minTriangles: number;  // below this, a part gets no extra levels
}
export const DEFAULT_LOD: LodOptions = { ratios: [0.25, 0.06], maxError: [0.005, 0.03], minTriangles: 2000 };

/** Returns index buffers: [0] is the original, then progressively coarser levels. */
export async function buildLods(mesh: Mesh, opt: LodOptions = DEFAULT_LOD): Promise<Uint32Array[]> {
  const levels = [mesh.indices];
  const tris = mesh.indices.length / 3;
  if (tris < opt.minTriangles) return levels;
  await MeshoptSimplifier.ready;
  let prev = mesh.indices;
  opt.ratios.forEach((ratio, i) => {
    const target = Math.max(36, Math.floor(tris * ratio) * 3);
    if (target >= prev.length) return;
    const [idx] = MeshoptSimplifier.simplify(prev, mesh.positions, 3, target, opt.maxError[i] ?? 0.03, ['Prune']);
    // keep a level only if it is a real saving over the previous one
    if (idx.length > 0 && idx.length <= prev.length * 0.7) { levels.push(idx); prev = idx; }
  });
  return levels;
}

/** From this size a part is shown first with one quick coarse level; the full levels follow (`lod-refine.ts`). */
export const QUICK_FROM_TRIANGLES = 200_000;
/** The quick level: share of the triangles and allowed deviation (relative to the extent), as the coarsest full level. */
const QUICK = { ratio: 0.06, maxError: 0.03 };

/**
 * Levels a part can be drawn with straight away. Small parts get their full levels (fast). Large ones get the
 * full mesh plus one coarse level from meshoptimizer's sloppy simplifier (~10× faster than `simplify`, which
 * was ~77% of a 4M-triangle import), and `refine` says the full levels are still to be built.
 */
export async function quickLods(mesh: Mesh): Promise<{ lods: Uint32Array[]; refine: boolean }> {
  const tris = mesh.indices.length / 3;
  if (tris < QUICK_FROM_TRIANGLES) return { lods: await buildLods(mesh), refine: false };
  await MeshoptSimplifier.ready;
  const target = Math.max(36, Math.floor(tris * QUICK.ratio) * 3);
  const [idx] = MeshoptSimplifier.simplifySloppy(mesh.indices, mesh.positions, 3, null, target, QUICK.maxError);
  const useful = idx.length > 0 && idx.length <= mesh.indices.length * 0.7;
  return { lods: useful ? [mesh.indices, idx] : [mesh.indices], refine: true };
}
