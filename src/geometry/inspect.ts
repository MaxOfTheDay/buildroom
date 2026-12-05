import type { Mesh } from './mesh';
import { analyzeMesh } from './analysis';
import { orientation } from './repair';
import type { MeshInspection } from '../core/model/types';

/** Topology checks with locations (worker side). */
export function inspectMesh(meshId: string, mesh: Mesh): MeshInspection {
  const r = analyzeMesh(mesh);
  const o = r.flippedEdges > 0 || r.volume < 0 ? orientation(mesh) : { flip: new Uint8Array(0), count: 0 };
  const flipped: number[] = [];
  for (let t = 0; t < o.flip.length; t++) if (o.flip[t]) flipped.push(t);
  return {
    meshId, triangles: r.triangles, openEdges: r.boundaryEdges, holes: r.holes, nonManifoldEdges: r.nonManifoldEdges,
    flippedTriangles: flipped.length, degenerateTriangles: r.degenerateTriangles, shells: r.shells, volume: r.volume,
    edgeProblemTriangles: r.problemTriangles, flipped: Uint32Array.from(flipped),
  };
}
