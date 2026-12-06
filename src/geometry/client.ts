import type { GeometryClient, Id, MeshInfo, Vec3 } from '../core/model/types';
import type { Mesh } from './mesh';
import { bounds } from './mesh';
import { isWorkerMesh } from './mesh-resources';
import { wrap, transfer, proxy, type Remote } from 'comlink';
import type { GeometryApi, WorkerImport } from './worker';
import type { ImportOptions } from '../io/formats';
import type { ImportStep } from '../io/import';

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
  private releaseListeners = new Set<Listener>();
  private pinned = new Set<Id>();

  info(meshId: Id) { return this.infos.get(meshId); }
  /** Same vertices and triangles, bit for bit: compared as 32-bit words, only when the sizes match. */
  sameMesh(a: Id, b: Id): boolean {
    if (a === b) return true;
    const x = this.gpu.get(a), y = this.gpu.get(b);
    if (!x || !y || x.positions.length !== y.positions.length || x.lods[0].length !== y.lods[0].length) return false;
    const words = (f: Float32Array) => new Uint32Array(f.buffer, f.byteOffset, f.length);
    const px = words(x.positions), py = words(y.positions);
    for (let k = 0; k < px.length; k++) if (px[k] !== py[k]) return false;
    const ix = x.lods[0], iy = y.lods[0];
    for (let k = 0; k < ix.length; k++) if (ix[k] !== iy[k]) return false;
    return true;
  }
  buffers(meshId: Id) { return this.gpu.get(meshId); }
  onChange(fn: Listener) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  /** Called after a mesh is forgotten (see releaseMesh), so caches keyed by it can drop it. */
  onRelease(fn: Listener) { this.releaseListeners.add(fn); return () => this.releaseListeners.delete(fn); }
  ids(): Id[] { return [...this.infos.keys()]; }
  /** Pinned meshes are kept even when no build or history entry uses them (benchmark scenes). */
  pin(meshId: Id) { this.pinned.add(meshId); }
  isPinned(meshId: Id) { return this.pinned.has(meshId); }
  /** Forget a mesh on the main thread. Use releaseMesh() to free the worker copy too. */
  remove(meshId: Id) {
    if (!this.infos.delete(meshId)) return;
    this.gpu.delete(meshId);
    for (const fn of this.releaseListeners) fn(meshId);
  }

  /** Register a mesh received from the worker (buffers were transferred, not copied). */
  add(meshId: Id, positions: Float32Array, lods: Uint32Array[], b?: { min: Vec3; max: Vec3 }) {
    const bb = b ?? bounds({ positions, indices: lods[0] });
    this.infos.set(meshId, { id: meshId, triangles: lods[0].length / 3, bounds: { min: bb.min, max: bb.max }, lodTriangles: lods.map((l) => l.length / 3) });
    this.gpu.set(meshId, { positions, lods });
    for (const fn of this.listeners) fn(meshId);
  }
  addMesh(meshId: Id, mesh: Mesh) { this.add(meshId, mesh.positions, [mesh.indices]); }
  /** Replace a known mesh's detail levels (level 0 stays): the full levels after a quick coarse one. */
  setLods(meshId: Id, lods: Uint32Array[]) {
    const info = this.infos.get(meshId), gpu = this.gpu.get(meshId);
    if (!info || !gpu) return;
    this.infos.set(meshId, { ...info, lodTriangles: lods.map((l) => l.length / 3) });
    this.gpu.set(meshId, { positions: gpu.positions, lods });
    for (const fn of this.listeners) fn(meshId);
  }
}

export const meshes = new MeshRegistry();

/** Axis-aligned box mesh, XY-centred, resting on Z = 0 (12 triangles), like an imported part. */
export function boxMesh(x: number, y: number, z: number): Mesh {
  const a = -x / 2, b = x / 2, c = -y / 2, e = y / 2;
  const positions = new Float32Array([a, c, 0, b, c, 0, b, e, 0, a, e, 0, a, c, z, b, c, z, b, e, z, a, e, z]);
  const indices = new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
  return { positions, indices };
}

// ---------------------------------------------------------------- worker access

let worker: Remote<GeometryApi> | undefined;
export function geometryWorker(): Remote<GeometryApi> {
  worker ??= wrap<GeometryApi>(new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));
  return worker;
}

/** A mesh from the worker (import, open, restore, repair, scale, cut): register it, and fetch its full levels if it came with a quick one. */
export function addWorkerMesh(m: { meshId: Id; positions: Float32Array; lods: Uint32Array[]; bounds?: { min: Vec3; max: Vec3 }; refine?: boolean }) {
  meshes.add(m.meshId, m.positions, m.lods, m.bounds);
  if (m.refine) void refineLater(m.meshId);
}
/** Meshes shown with a quick level whose full levels are still being built. */
const refining = new Set<Id>();
export const levelsPending = (meshId: Id) => refining.has(meshId);
async function refineLater(meshId: Id) {
  refining.add(meshId);
  const levels = await geometryWorker().refineLods(meshId).catch((e: unknown) => { console.warn('detail levels failed; the part keeps its quick level', e); return undefined; }).finally(() => refining.delete(meshId));
  const gpu = meshes.buffers(meshId);
  if (!levels || !gpu) return; // released meanwhile
  meshes.setLods(meshId, [gpu.lods[0], ...levels]);
}

/** Read a file and hand its bytes to the worker (transferred, not copied). Registers the returned meshes. */
let importSeq = 0;
/**
 * Read a file in the worker and register its meshes. `onStep` follows its steps (read, shape, view…);
 * `signal` stops the worker at its next step, so Cancel frees it instead of leaving it busy.
 */
export async function importFile(file: File, options?: ImportOptions, { signal, onStep }: { signal?: AbortSignal; onStep?: (step: ImportStep) => void } = {}): Promise<WorkerImport> {
  const buf = await file.arrayBuffer();
  const id = ++importSeq;
  const stop = () => void geometryWorker().cancelImport(id);
  signal?.addEventListener('abort', stop, { once: true });
  let r: WorkerImport;
  try {
    r = await geometryWorker().importFile(transfer(buf, [buf]), file.name, options, id, onStep && proxy(onStep));
  } finally {
    signal?.removeEventListener('abort', stop);
  }
  for (const p of r.parts) addWorkerMesh(p);
  return r;
}

/** Exact world bounds of a mesh under a transform, computed in the worker from the canonical mesh. */
export async function exactWorldBounds(meshId: Id, m: ArrayLike<number>): Promise<{ min: Vec3; max: Vec3 }> {
  const r = isWorkerMesh(meshId) ? await geometryWorker().worldBounds(meshId, Array.from(m)) : undefined;
  if (r) return r;
  // meshes made on the main thread (test boxes) are not in the worker: use the local bounds
  const info = meshes.info(meshId);
  if (!info) throw new Error(`Unknown mesh ${meshId}`);
  const { worldBounds } = await import('../core/model/bounds');
  return worldBounds(info.bounds, m);
}

const adopted = new Set<Id>();

/** Free a mesh everywhere: main-thread registry (and the caches listening to it) and the worker's copy. */
export function releaseMesh(meshId: Id) {
  meshes.remove(meshId);
  adopted.delete(meshId);
  if (worker) void worker.release(meshId);
}
/** Make sure the worker holds every mesh in `meshIds` (main-thread meshes are sent once, as copies). */
export async function ensureInWorker(meshIds: Iterable<Id>) {
  for (const id of meshIds) {
    if (isWorkerMesh(id) || adopted.has(id)) continue;
    const b = meshes.buffers(id);
    if (!b) continue;
    adopted.add(id);
    const pos = b.positions.slice(), idx = b.lods[0].slice();
    await geometryWorker().adopt(id, transfer(pos, [pos.buffer]), transfer(idx, [idx.buffer]) as unknown as Uint32Array);
  }
}

/**
 * Read a Buildroom project file in the worker and register its meshes (transferred, in the manifest's
 * mesh order). Undefined for a plain 3MF.
 */
export async function openProjectFile(file: File): Promise<{ manifest: import('../io/project').ProjectManifest; meshIds: Id[]; analyses: (import('../core/model/types').AnalysisSummary | undefined)[] } | undefined> {
  const buf = await file.arrayBuffer();
  const r = await geometryWorker().openProject(transfer(buf, [buf]));
  if (!r) return undefined;
  for (const m of r.meshes) addWorkerMesh(m);
  return { manifest: r.manifest, meshIds: r.meshes.map((m) => m.meshId), analyses: r.meshes.map((m) => m.analysis) };
}
/** True when the file is a Buildroom project file (the worker reads only its manifest). */
export async function isProjectFile(file: File): Promise<boolean> {
  if (!/\.3mf$/i.test(file.name)) return false;
  const buf = await file.arrayBuffer();
  return geometryWorker().isProject(transfer(buf, [buf]));
}
