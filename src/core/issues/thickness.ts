/**
 * Runs wall-thickness measurement for every part's mesh, one mesh at a time, each split
 * across the worker pool. Results arrive in chunks: the issue and the heatmap update as they come.
 */
import { proxy } from 'comlink';
import type { Id } from '../model/types';
import { geometryWorker, meshes } from '../../geometry/client';
import { getInspection, setThickness, issuesStore } from './store';

type ChunkListener = (meshId: Id, from: number, values: Float32Array, minWall: number) => void;
const listeners = new Set<ChunkListener>();
export const onThicknessChunk = (fn: ChunkListener) => { listeners.add(fn); return () => listeners.delete(fn); };

const queue: Id[] = [];
const queued = new Set<Id>();
let running = false;
let current: Id | undefined;
/** Only meshes this accepts are measured when their turn comes (the issues store: meshes in the build). */
let wanted: (meshId: Id) => boolean = () => true;
export const setThicknessFilter = (fn: (meshId: Id) => boolean) => { wanted = fn; };
/** A released mesh leaves the queue. */
export function dropThickness(meshId: Id) {
  if (!queued.delete(meshId)) return;
  queue.splice(queue.indexOf(meshId), 1);
}
let generation = 0;

export function queueThickness(meshId: Id) {
  if (queued.has(meshId) || current === meshId || !meshId.startsWith('mesh_w')) return;
  const r = getInspection(meshId);
  if (r?.thickness && r.thickness.minWall === issuesStore.getState().minWall && r.thickness.done >= 1) return;
  queued.add(meshId);
  queue.push(meshId);
  void pump();
}

/** Minimum wall changed: measure everything again. */
export function remeasureAll(meshIds: Id[]) {
  generation++;
  queue.length = 0; queued.clear();
  for (const id of meshIds) queueThickness(id);
}

async function pump() {
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      const meshId = queue.shift()!;
      queued.delete(meshId);
      if (!wanted(meshId)) continue; // left the build (undo, cancelled preview) while it waited
      const gen = generation;
      const minWall = issuesStore.getState().minWall;
      const T = meshes.info(meshId)?.triangles ?? 0;
      if (!T) continue;
      current = meshId;
      const perTriangle = new Float32Array(T).fill(NaN);
      const thin: number[] = [];
      let measured = 0, lastPush = 0;
      const push = (force = false) => {
        const now = performance.now();
        if (!force && now - lastPush < 150) return;
        lastPush = now;
        setThickness(meshId, { minWall, perTriangle, done: measured / T, thin: Uint32Array.from(thin) });
      };
      issuesStore.setState({ measuring: issuesStore.getState().measuring + 1 });
      try {
        await geometryWorker().thicknessPooled(meshId, minWall, proxy((from: number, values: Float32Array) => {
          if (gen !== generation) return;
          perTriangle.set(values, from);
          for (let i = 0; i < values.length; i++) if (values[i] < minWall) thin.push(from + i);
          measured += values.length;
          for (const fn of listeners) fn(meshId, from, values, minWall);
          push();
        }));
        if (gen === generation) push(true);
      } finally {
        current = undefined;
        issuesStore.setState({ measuring: issuesStore.getState().measuring - 1 });
      }
    }
  } finally {
    running = false;
  }
}
