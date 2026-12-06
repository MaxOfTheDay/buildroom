/**
 * Geometry-worker side of "coarse first": meshes shown with a quick level (`quickLods`) get their full detail
 * levels here, one mesh at a time, in a worker of their own. A mesh that is released while it waits is skipped;
 * one that is released while it is being built stops that worker (a new one starts for the next mesh).
 */
import { transfer, wrap, type Remote } from 'comlink';
import type { Mesh } from './mesh';
import { onForgetMesh } from './mesh-resources';
import type { LodWorkerApi } from './lod-worker';

const waiting = new Set<string>();
let worker: { w: Worker; api: Remote<LodWorkerApi> } | undefined;
let current: { meshId: string; stop: () => void } | undefined;
let chain: Promise<unknown> = Promise.resolve();

/** The mesh was shown with a quick level: its full levels are still to come. */
export const needsRefine = (meshId: string) => { waiting.add(meshId); };
export const isRefinePending = (meshId: string) => waiting.has(meshId);

onForgetMesh((meshId) => {
  waiting.delete(meshId);
  if (current?.meshId === meshId) current.stop();
});

/** Full levels 1… for a mesh marked with `needsRefine`; undefined when it was not marked or was released. */
export function refine(meshId: string, mesh: Mesh): Promise<Uint32Array[] | undefined> {
  if (!waiting.has(meshId)) return Promise.resolve(undefined);
  const job = chain.then(() => buildOne(meshId, mesh));
  chain = job.catch(() => undefined);
  return job;
}

function buildOne(meshId: string, mesh: Mesh): Promise<Uint32Array[] | undefined> {
  if (!waiting.has(meshId)) return Promise.resolve(undefined);
  const lw = (worker ??= (() => { const w = new Worker(new URL('./lod-worker.ts', import.meta.url), { type: 'module' }); return { w, api: wrap<LodWorkerApi>(w) }; })());
  // the canonical mesh stays here: the LOD worker gets its own copy
  const positions = mesh.positions.slice(), indices = mesh.indices.slice();
  return new Promise((resolve, reject) => {
    current = { meshId, stop: () => { lw.w.terminate(); if (worker === lw) worker = undefined; current = undefined; resolve(undefined); } };
    lw.api.build(transfer(positions, [positions.buffer as ArrayBuffer]), transfer(indices, [indices.buffer as ArrayBuffer])).then(
      (levels) => { if (current?.meshId === meshId) current = undefined; waiting.delete(meshId); resolve(levels); },
      (e) => { if (current?.meshId === meshId) current = undefined; waiting.delete(meshId); reject(e); });
  });
}
