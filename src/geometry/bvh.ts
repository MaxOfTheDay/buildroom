/**
 * One BVH per mesh, built once and reused (architecture review item 4). Lives as long as the mesh
 * object (WeakMap), so releasing a mesh from the worker store frees its BVH too.
 * Other workers (the wall-thickness pool) get a serialised copy instead of building their own.
 */
import { BufferAttribute, BufferGeometry } from 'three';
import { MeshBVH, type SerializedBVH } from 'three-mesh-bvh';
import type { Mesh } from './mesh';

const bvhs = new WeakMap<Mesh, MeshBVH>();

/** The mesh's BVH, built `indirect` so the index buffer (and so triangle ids) never changes. */
export function bvhOf(mesh: Mesh): MeshBVH {
  let b = bvhs.get(mesh);
  if (!b) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(mesh.positions, 3));
    g.setIndex(new BufferAttribute(mesh.indices, 1));
    b = new MeshBVH(g, { indirect: true });
    bvhs.set(mesh, b);
  }
  return b;
}
export const hasBvh = (mesh: Mesh) => bvhs.has(mesh);

/** A mesh with its BVH, copied for another worker (transfer `packedBuffers`). */
export interface PackedMesh { positions: Float32Array; bvh: SerializedBVH }

export function packMesh(mesh: Mesh): PackedMesh {
  return { positions: mesh.positions.slice(), bvh: MeshBVH.serialize(bvhOf(mesh), { cloneBuffers: true }) };
}
export function packedBuffers(p: PackedMesh): ArrayBuffer[] {
  const out = [p.positions.buffer as ArrayBuffer, ...(p.bvh.roots as ArrayBuffer[])];
  if (p.bvh.index) out.push(p.bvh.index.buffer as ArrayBuffer);
  if (p.bvh.indirectBuffer) out.push(p.bvh.indirectBuffer.buffer as ArrayBuffer);
  return out;
}
export const packedBytes = (p: PackedMesh) => packedBuffers(p).reduce((n, b) => n + b.byteLength, 0);

/** The receiving side: a mesh whose BVH is already known, without building it again. */
export function unpackMesh(p: PackedMesh): Mesh {
  const mesh: Mesh = { positions: p.positions, indices: p.bvh.index as Uint32Array };
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  g.setIndex(new BufferAttribute(mesh.indices, 1));
  bvhs.set(mesh, MeshBVH.deserialize(p.bvh, g, { setIndex: false }));
  return mesh;
}
