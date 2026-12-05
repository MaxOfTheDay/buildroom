import type { GeometryClient, Id, MeshInfo, Vec3 } from '../core/model/types';
import type { Mesh } from './mesh';
import { bounds } from './mesh';

/**
 * Main-thread side of the geometry store. Holds MeshInfo (bounds, triangle counts)
 * for commands and the GPU-ready buffers handed to the viewport. The canonical
 * mesh lives in the geometry worker.
 */
type Listener = (meshId: Id) => void;

export class MeshRegistry implements GeometryClient {
  private infos = new Map<Id, MeshInfo>();
  private gpu = new Map<Id, { positions: Float32Array; lods: Uint32Array[] }>();
  private listeners = new Set<Listener>();

  info(meshId: Id) { return this.infos.get(meshId); }
  buffers(meshId: Id) { return this.gpu.get(meshId); }
  onChange(fn: Listener) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  /** Register a mesh received from the worker (buffers were transferred, not copied). */
  add(meshId: Id, positions: Float32Array, lods: Uint32Array[], b?: { min: Vec3; max: Vec3 }) {
    const bb = b ?? bounds({ positions, indices: lods[0] });
    this.infos.set(meshId, { id: meshId, triangles: lods[0].length / 3, bounds: { min: bb.min, max: bb.max }, lodTriangles: lods.map((l) => l.length / 3) });
    this.gpu.set(meshId, { positions, lods });
    for (const fn of this.listeners) fn(meshId);
  }
  addMesh(meshId: Id, mesh: Mesh) { this.add(meshId, mesh.positions, [mesh.indices]); }
}

export const meshes = new MeshRegistry();

/** Axis-aligned box mesh with its min corner at the origin (12 triangles). */
export function boxMesh(x: number, y: number, z: number): Mesh {
  const positions = new Float32Array([0, 0, 0, x, 0, 0, x, y, 0, 0, y, 0, 0, 0, z, x, 0, z, x, y, z, 0, y, z]);
  const indices = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
  return { positions, indices };
}
