/**
 * Runs wall-thickness measurement for every part's mesh, one mesh at a time, each split
 * across the worker pool. Results arrive in chunks: the issue and the heatmap update as they come.
 * The measured distances do not depend on the minimum wall: changing it only re-thresholds
 * (`rethreshold`), it never measures again.
 */
import { proxy } from 'comlink';
import type { Id } from '../model/types';
import { geometryWorker, meshes } from '../../geometry/client';
import { isWorkerMesh } from '../../geometry/mesh-resources';
import { getInspection, setThickness, issuesStore, setCheckFailed, clearCheckFailed } from './store';

type ChunkListener = (meshId: Id, from: number, values: Float32Array, minWall: number) => void;
const listeners = new Set<ChunkListener>();
export const onThicknessChunk = (fn: ChunkListener) => { listeners.add(fn); return () => listeners.delete(fn); };

/** How long the run waits for chunks still in flight after the worker reported it is done. */
const LATE_CHUNKS_MS = 2000;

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
/** The run in progress: its values so far and its thin list, re-thresholded with the others. */
let active: { meshId: Id; perTriangle: Float32Array; thin: number[] } | undefined;

export function queueThickness(meshId: Id) {
  if (queued.has(meshId) || current === meshId || !isWorkerMesh(meshId)) return;
  const r = getInspection(meshId);
  if (r?.thickness && r.thickness.done >= 1) return;
  queued.add(meshId);
  queue.push(meshId);
  void pump();
}

/** Triangles thinner than `minWall` (NaN = not measured yet, Infinity = no opposite wall). */
export function thinTriangles(perTriangle: Float32Array, minWall: number): number[] {
  const thin: number[] = [];
  for (let i = 0; i < perTriangle.length; i++) if (perTriangle[i] < minWall) thin.push(i);
  return thin;
}

/**
 * Minimum wall changed: recount thin triangles from the values already measured (and the run in
 * progress), and let the heatmaps repaint every mesh. Nothing is measured again.
 */
export function rethreshold(meshIds: Iterable<Id>, minWall: number) {
  if (active) active.thin = thinTriangles(active.perTriangle, minWall);
  for (const meshId of meshIds) {
    const r = getInspection(meshId);
    const t = r?.thickness;
    if (!t) continue;
    const thin = active?.meshId === meshId ? active.thin : thinTriangles(t.perTriangle, minWall);
    setThickness(meshId, { ...t, minWall, thin: Uint32Array.from(thin) });
    for (const fn of listeners) fn(meshId, 0, t.perTriangle, minWall);
  }
}

async function pump() {
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      const meshId = queue.shift()!;
      queued.delete(meshId);
      if (!wanted(meshId)) continue; // left the build (undo, cancelled preview) while it waited

      const T = meshes.info(meshId)?.triangles ?? 0;
      if (!T) continue;
      current = meshId;
      const perTriangle = new Float32Array(T).fill(NaN);
      const run = { meshId, perTriangle, thin: [] as number[] };
      active = run;
      let measured = 0, lastPush = 0, min = Infinity;
      // Chunks come over their own message channels, so some can arrive after the worker's "done" reply:
      // the run ends when every triangle is in (or after a grace period), and the last chunk always pushes.
      let allIn = () => {};
      const complete = new Promise<void>((res) => { allIn = res; });
      const push = (force = false) => {
        const now = performance.now();
        if (!force && now - lastPush < 150) return;
        lastPush = now;
        setThickness(meshId, { minWall: issuesStore.getState().minWall, perTriangle, done: Math.min(1, measured / T), thin: Uint32Array.from(run.thin), min });
      };
      issuesStore.setState({ measuring: issuesStore.getState().measuring + 1 });
      try {
        await geometryWorker().thicknessPooled(meshId, issuesStore.getState().minWall, proxy((from: number, values: Float32Array) => {
          const minWall = issuesStore.getState().minWall;
          perTriangle.set(values, from);
          for (let i = 0; i < values.length; i++) { const v = values[i]; if (v < minWall) run.thin.push(from + i); if (v < min) min = v; }
          measured += values.length;
          for (const fn of listeners) fn(meshId, from, values, minWall);
          push(measured >= T);
          if (measured >= T) allIn();
        }));
        if (measured < T) await Promise.race([complete, new Promise((res) => setTimeout(res, LATE_CHUNKS_MS))]);
        push(true);
        clearCheckFailed(meshId, 'thickness');
      } catch (e) {
        // one mesh failing must not stop the queue; the partial result stays, and the next edit measures it again
        setCheckFailed(meshId, 'thickness', e);
      } finally {
        current = undefined;
        active = undefined;
        issuesStore.setState({ measuring: issuesStore.getState().measuring - 1 });
      }
    }
  } finally {
    running = false;
  }
}
