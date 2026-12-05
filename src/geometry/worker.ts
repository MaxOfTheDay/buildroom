/// <reference lib="webworker" />
/**
 * Geometry worker: all heavy mesh work runs here, never on the main thread.
 * Exposed through comlink; meshes travel as transferable typed arrays.
 * The worker keeps the canonical copy of every mesh (keyed by meshId); the main
 * thread receives its own copies for the GPU, transferred, never structured-cloned.
 */
import { expose, transfer } from 'comlink';
import { analyzeMesh } from './analysis';
import { wallThickness } from './thickness';
import { bounds, transformMesh, type Mesh } from './mesh';
import { importBuffer, summarize } from '../io/import';
import { inspectMesh } from './inspect';
import { repairMesh, type RepairReport } from './repair';
import { buildLods } from './lod';
import { subdivide } from './subdivide';
import type { AnalysisSummary, MeshInspection, SourceFormat, Units, Vec3 } from '../core/model/types';

const store = new Map<string, Mesh>();
let seq = 0;

export interface WorkerPart {
  name: string;
  meshId: string;
  positions: Float32Array;
  lods: Uint32Array[];               // [0] = full detail
  bounds: { min: Vec3; max: Vec3 };
  analysis: AnalysisSummary;
  placements: number[][];
}
export interface WorkerImport { fileName: string; format: SourceFormat; units: Units; parts: WorkerPart[]; warnings: string[]; ms: number }

const api = {
  /** Parse a file (STL/3MF), keep the meshes, return GPU copies (transferred). */
  async importFile(buf: ArrayBuffer, fileName: string): Promise<WorkerImport> {
    const t0 = performance.now();
    const r = importBuffer(buf, fileName);
    const parts: WorkerPart[] = [];
    const buffers: ArrayBuffer[] = [];
    for (const p of r.parts) {
      const meshId = `mesh_w${(seq++).toString(36)}_${Date.now().toString(36)}`;
      store.set(meshId, p.mesh);
      const positions = p.mesh.positions.slice();
      const lods = (await buildLods(p.mesh)).map((l, i) => (i === 0 ? l.slice() : l)); // level 0 is the canonical index buffer: copy it
      buffers.push(positions.buffer, ...lods.map((l) => l.buffer as ArrayBuffer));
      parts.push({ name: p.name, meshId, positions, lods, bounds: p.bounds, analysis: p.analysis, placements: p.placements });
    }
    return transfer({ fileName: r.fileName, format: r.format, units: r.units, parts, warnings: r.warnings, ms: performance.now() - t0 }, buffers);
  },
  analyze(mesh: Mesh) {
    const r = analyzeMesh(mesh);
    return transfer(r, [r.problemTriangles.buffer]);
  },
  thickness(mesh: Mesh, minWall: number) {
    const r = wallThickness(mesh, minWall);
    return transfer(r, [r.perTriangle.buffer]);
  },
  /**
   * Benchmark scenes: subdivide a mesh `times` (×4 triangles each), keep it, build LODs.
   * Same shape as importFile's parts.
   */
  async addBenchMesh(name: string, positions: Float32Array, indices: Uint32Array, times: number): Promise<WorkerPart> {
    let mesh: Mesh = { positions, indices };
    for (let i = 0; i < times; i++) mesh = subdivide(mesh);
    const meshId = `mesh_w${(seq++).toString(36)}_${Date.now().toString(36)}`;
    store.set(meshId, mesh);
    const b = bounds(mesh);
    const lods = (await buildLods(mesh)).map((l, i) => (i === 0 ? l.slice() : l));
    const pos = mesh.positions.slice();
    const part: WorkerPart = { name, meshId, positions: pos, lods, bounds: { min: b.min, max: b.max }, analysis: { triangles: mesh.indices.length / 3, volume: 0, watertight: true, shells: 1, openEdges: 0, flippedTriangles: 0 }, placements: [] };
    return transfer(part, [pos.buffer as ArrayBuffer, ...lods.map((l) => l.buffer as ArrayBuffer)]);
  },
  /** Exact world-space bounds of a stored mesh under a column-major transform; undefined if unknown. */
  worldBounds(meshId: string, m: number[]): { min: Vec3; max: Vec3 } | undefined {
    const mesh = store.get(meshId);
    if (!mesh) return undefined;
    const b = bounds(transformMesh(mesh, m));
    return { min: b.min, max: b.max };
  },
  /** Located topology issues of a stored mesh. */
  inspect(meshId: string): MeshInspection | undefined {
    const mesh = store.get(meshId);
    if (!mesh) return undefined;
    const r = inspectMesh(meshId, mesh);
    return transfer(r, [r.edgeProblemTriangles.buffer as ArrayBuffer, r.flipped.buffer as ArrayBuffer]);
  },
  /** Repair a stored mesh into a new stored mesh; returns GPU copies, the report and the new inspection. */
  async repair(meshId: string): Promise<{ part: WorkerPart; report: RepairReport; inspection: MeshInspection } | undefined> {
    const mesh = store.get(meshId);
    if (!mesh) return undefined;
    const { mesh: fixed, report } = repairMesh(mesh);
    const newId = `mesh_w${(seq++).toString(36)}_${Date.now().toString(36)}`;
    store.set(newId, fixed);
    const b = bounds(fixed);
    const lods = (await buildLods(fixed)).map((l, i) => (i === 0 ? l.slice() : l));
    const positions = fixed.positions.slice();
    const inspection = inspectMesh(newId, fixed);
    const part: WorkerPart = { name: '', meshId: newId, positions, lods, bounds: { min: b.min, max: b.max }, analysis: summarize(fixed), placements: [] };
    return transfer({ part, report, inspection }, [positions.buffer as ArrayBuffer, ...lods.map((l) => l.buffer as ArrayBuffer), report.added.buffer as ArrayBuffer, inspection.edgeProblemTriangles.buffer as ArrayBuffer, inspection.flipped.buffer as ArrayBuffer]);
  },
  /** Forget a mesh (history entry dropped). */
  release(meshId: string) { store.delete(meshId); },
  meshCount: () => store.size,
};

export type GeometryApi = typeof api;
expose(api);
