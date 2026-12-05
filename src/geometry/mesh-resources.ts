/**
 * Worker side: one release path for everything derived from a mesh (placement BVHs and copies,
 * cross-section profiles). The worker's `release` calls forgetMesh; each cache registers here
 * instead of waiting for its next run to prune. The BVH itself (bvh.ts) is keyed by the mesh
 * object in a WeakMap and goes with it.
 */
type Forget = (meshId: string) => void;
const forgetters = new Set<Forget>();

/** Register a cache keyed by mesh id. Returns an unregister function. */
export function onForgetMesh(fn: Forget) { forgetters.add(fn); return () => { forgetters.delete(fn); }; }
/** Drop every derived resource of a mesh. */
export function forgetMesh(meshId: string) { for (const fn of forgetters) fn(meshId); }

/** Ids of meshes made in the worker. Main-thread meshes (bench, tests) are adopted under their own ids. */
export const WORKER_MESH_PREFIX = 'mesh_w';
export const isWorkerMesh = (meshId: string) => meshId.startsWith(WORKER_MESH_PREFIX);
let seq = 0;
export const newWorkerMeshId = () => `${WORKER_MESH_PREFIX}${(seq++).toString(36)}_${Date.now().toString(36)}`;
