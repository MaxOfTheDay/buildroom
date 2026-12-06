/// <reference lib="webworker" />
/** Builds a mesh's full detail levels off the geometry worker, so checks and commands are not held up (`lod-refine.ts`). */
import { expose, transfer } from 'comlink';
import { buildLods } from './lod';

const api = {
  /** The coarser levels only (level 0 is the mesh the caller already has). */
  async build(positions: Float32Array, indices: Uint32Array): Promise<Uint32Array[]> {
    const levels = (await buildLods({ positions, indices })).slice(1);
    return transfer(levels, levels.map((l) => l.buffer as ArrayBuffer));
  },
};
export type LodWorkerApi = typeof api;
expose(api);
