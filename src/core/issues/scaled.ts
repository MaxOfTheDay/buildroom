import type { Id, MeshInspection } from '../model/types';
import { thinTriangles } from './thickness';

/**
 * The inspection of a mesh scaled by positive factors, from its source's: the triangles and their links are the same,
 * so open edges, holes, shells and flipped triangles are too; the volume scales by the product. Wall thickness
 * carries over only for a uniform scale, where every distance scales by the same factor; otherwise it is measured
 * again. (Degenerate triangles are counted by area, so a tiny scale could add some: the count carries over.)
 */
export function scaledInspection(src: MeshInspection, meshId: Id, f: [number, number, number], minWall: number): MeshInspection {
  const out: MeshInspection = { ...src, meshId, volume: src.volume * f[0] * f[1] * f[2], thickness: undefined };
  const t = src.thickness;
  if (t && t.done >= 1 && f[0] === f[1] && f[1] === f[2]) {
    const k = f[0];
    const perTriangle = t.perTriangle.map((v) => v * k);
    out.thickness = { minWall, perTriangle, done: 1, thin: Uint32Array.from(thinTriangles(perTriangle, minWall)), min: t.min === undefined ? undefined : t.min * k };
  }
  return out;
}
