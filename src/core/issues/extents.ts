/**
 * Exact copy extents (geometry/extent.ts) for the out-of-volume check, cached per mesh and orientation: moving a
 * copy reuses its extent, turning or scaling it asks once more. Small meshes are measured right here from the
 * main thread's vertex copy (a few ms at most); larger ones in the geometry worker, and `onExtent` listeners run
 * when one arrives (the issues are recomputed then). Until then the copy is "checking", never guessed.
 */
import type { Id } from '../model/types';
import { meshes, geometryWorker } from '../../geometry/client';
import { isWorkerMesh } from '../../geometry/mesh-resources';
import { extentOf, linearOf, type Extent } from '../../geometry/extent';

/** Meshes with at most this many vertices are measured on the main thread (≈ 1–3 ms). */
export const SYNC_VERTICES = 20_000;

const cache = new Map<Id, Map<string, Extent | 'pending'>>();
const listeners = new Set<() => void>();
let waiting = 0;

meshes.onRelease((id) => cache.delete(id));

/** Called when a worker extent arrives. */
export function onExtent(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
/** Extents being measured in the worker. */
export const pendingExtents = () => waiting;

const keyOf = (l: number[]) => l.map((x) => Math.round(x * 1e6)).join(',');

/** The copy's extent for this transform, or undefined while it is measured. */
export function extentFor(meshId: Id, transform: ArrayLike<number>): Extent | undefined {
  const l = linearOf(transform);
  const key = keyOf(l);
  let byMesh = cache.get(meshId);
  if (!byMesh) cache.set(meshId, (byMesh = new Map()));
  const hit = byMesh.get(key);
  if (hit) return hit === 'pending' ? undefined : hit;
  const gpu = meshes.buffers(meshId);
  if (gpu && (gpu.positions.length / 3 <= SYNC_VERTICES || !isWorkerMesh(meshId))) {
    const e = extentOf(gpu.positions, l);
    byMesh.set(key, e);
    return e;
  }
  if (!gpu && !isWorkerMesh(meshId)) return undefined;
  byMesh.set(key, 'pending');
  waiting++;
  void geometryWorker().extent(meshId, l).then((e) => {
    if (cache.get(meshId) !== byMesh) return; // released meanwhile
    if (e) byMesh.set(key, e); else byMesh.delete(key);
  }).catch(() => byMesh.delete(key)).finally(() => {
    waiting--;
    for (const fn of listeners) fn();
  });
  return undefined;
}
