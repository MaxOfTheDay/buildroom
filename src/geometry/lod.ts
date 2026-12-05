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
