/// <reference lib="webworker" />
/**
 * Geometry worker: all heavy mesh work runs here, never on the main thread.
 * Exposed through comlink; meshes travel as transferable typed arrays.
 * The worker keeps the canonical copy of every mesh (keyed by meshId); the main
 * thread receives its own copies for the GPU, transferred, never structured-cloned.
 */
import { expose, transfer, proxy, wrap, type Remote } from 'comlink';
import { positionTexels, indexTexels, HEAT_MAX_TRIANGLES } from './heat-textures';
import { forgetMesh, newWorkerMeshId } from './mesh-resources';
import type { ThicknessWorkerApi } from './thickness-worker';

let workers: Remote<ThicknessWorkerApi>[] | undefined;
const pool = () => (workers ??= Array.from({ length: Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - 1)) },
  () => wrap<ThicknessWorkerApi>(new Worker(new URL('./thickness-worker.ts', import.meta.url), { type: 'module' }))));
import { analyzeMesh } from './analysis';
import { wallThickness } from './thickness';
import { packMesh, packedBuffers, packedBytes } from './bvh';
import { bounds, transformMesh, type Mesh } from './mesh';
import { importAny, summarize, ImportCancelled, type ImportStep } from '../io/import';
import type { ImportOptions } from '../io/formats';
import { inspectMesh } from './inspect';
import { repairMesh, type RepairReport } from './repair';
import { buildLods, quickLods } from './lod';
import { needsRefine, refine } from './lod-refine';
import { subdivide } from './subdivide';
import { checkPlacementAsync, crossSections, type CrossSections, type PlacementItem, type PlacementReport } from './placement';
import { bakeLinear, type AutoNestOptions, type AutoNestResult, type NestGroup } from '../nesting/auto-nest';
import type { NestWorkerApi } from '../nesting/nest-worker';
import { build3mfChunks, type Build3mfRequest } from '../io/adapters/threemf';
import { cutMesh, type Axis } from './cut';
import { AutosaveDb, type SavedBuild } from '../io/autosave-db';
let autosaveDb: AutosaveDb | undefined;
import { isProject, readProject, writeProject, type ProjectManifest } from '../io/project';
import { vertexNormals } from './normals';
import { sectionFaces, type FaceItem, type FacePlane, type PlaneFaces } from './section-faces';
import { extentOf, type Extent } from './extent';
import { contactRegion, type Contact } from './contact';
import { engraveAll, findLabelPoint, labelMesh, suggestLabelSpot, wallUnder, type LabelFace, type LabelSpec } from './label';

export interface AutoNestRequest {
  groups: { meshId: string; linear: number[]; instanceIds: string[]; volume: number }[];
  fixed: { meshId: string; matrix: number[] }[];
  options: AutoNestOptions;
}
let nesting: Worker | undefined;
import type { AnalysisSummary, MeshInspection, SourceFormat, Units, Vec3 } from '../core/model/types';

const store = new Map<string, Mesh>();
/** Imports asked to stop (`cancelImport`); each import checks between its steps. */
const cancelledImports = new Set<number>();

/**
 * Detail levels to send with a new mesh: level 0 copied (the canonical index buffer stays here). Large meshes get
 * one quick coarse level and are queued for their full levels (`refineLods`), so they appear without waiting.
 */
async function viewLods(meshId: string, mesh: Mesh): Promise<{ lods: Uint32Array[]; refine?: true }> {
  const q = await quickLods(mesh);
  if (q.refine) needsRefine(meshId);
  return { lods: q.lods.map((l, i) => (i === 0 ? l.slice() : l)), ...(q.refine ? { refine: true as const } : {}) };
}
/** The overlap check in progress; a new one aborts it. */
let placementRun = { aborted: false };
/** Bytes of mesh + BVH copies the wall-thickness pool may hold at once (each worker gets one). */
const POOL_COPY_BUDGET = 768 * 2 ** 20;

export interface WorkerPart {
  name: string;
  meshId: string;
  positions: Float32Array;
  lods: Uint32Array[];               // [0] = full detail
  /** Only a quick coarse level so far: the full levels come from `refineLods`. */
  refine?: true;
  bounds: { min: Vec3; max: Vec3 };
  analysis: AnalysisSummary;
  placements: number[][];
  /** The model file the part came from (inside an archive: "archive/entry"). */
  source?: { fileName: string; format: SourceFormat; units: Units };
}
export interface WorkerImport { fileName: string; format: SourceFormat; units: Units; parts: WorkerPart[]; warnings: string[]; ms: number }

const api = {
  /** Parse a file (any format in io/formats.ts, or a zip/gzip of them), keep the meshes, return GPU copies (transferred). */
  async importFile(buf: ArrayBuffer, fileName: string, options?: ImportOptions, importId?: number, onStep?: (step: ImportStep) => void): Promise<WorkerImport> {
    const t0 = performance.now();
    // between steps: report, let a waiting cancelImport() message in, stop if it came
    const step = async (st: ImportStep) => {
      onStep?.(st);
      if (importId === undefined) return;
      await new Promise((res) => setTimeout(res, 0));
      if (cancelledImports.delete(importId)) throw new ImportCancelled();
    };
    const results = await importAny(buf, fileName, options, 0, step);
    const r = results[0];
    const parts: WorkerPart[] = [];
    const buffers: ArrayBuffer[] = [];
    const total = results.reduce((n, x) => n + x.parts.length, 0);
    const kept: string[] = [];
    try {
      for (const res of results) for (const p of res.parts) {
        await step({ kind: 'view', fraction: 0.85 + 0.15 * parts.length / total, entry: results.length > 1 ? res.fileName.slice(res.fileName.indexOf('/') + 1) : undefined });
        const meshId = newWorkerMeshId();
        kept.push(meshId);
        store.set(meshId, p.mesh);
        const positions = p.mesh.positions.slice();
        const { lods, refine } = await viewLods(meshId, p.mesh);
        buffers.push(positions.buffer, ...lods.map((l) => l.buffer as ArrayBuffer));
        parts.push({ name: p.name, meshId, positions, lods, refine, bounds: p.bounds, analysis: p.analysis, placements: p.placements, source: { fileName: res.fileName, format: res.format, units: res.units } });
      }
    } catch (e) {
      for (const id of kept) api.release(id); // cancelled part-way: nothing of this file stays
      throw e;
    } finally {
      if (importId !== undefined) cancelledImports.delete(importId);
    }
    return transfer({ fileName: results.length > 1 ? fileName : r.fileName, format: r.format, units: r.units, parts, warnings: results.flatMap((x) => x.warnings), ms: performance.now() - t0 }, buffers);
  },
  /** Stop import `importId` at its next step (between read, shape check and view levels); it rejects with ImportCancelled. */
  cancelImport(importId: number) { cancelledImports.add(importId); },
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
    const meshId = newWorkerMeshId();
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
    const newId = newWorkerMeshId();
    store.set(newId, fixed);
    const b = bounds(fixed);
    const { lods, refine } = await viewLods(newId, fixed);
    const positions = fixed.positions.slice();
    const inspection = inspectMesh(newId, fixed);
    const part: WorkerPart = { name: '', meshId: newId, positions, lods, refine, bounds: { min: b.min, max: b.max }, analysis: summarize(fixed), placements: [] };
    return transfer({ part, report, inspection }, [positions.buffer as ArrayBuffer, ...lods.map((l) => l.buffer as ArrayBuffer), report.added.buffer as ArrayBuffer, report.turned.buffer as ArrayBuffer, inspection.edgeProblemTriangles.buffer as ArrayBuffer, inspection.flipped.buffer as ArrayBuffer]);
  },
  /**
   * Wall thickness with a pool of sub-workers (one triangle range each); results stream
   * to `onChunk` as they are measured. Each pool worker receives its own transferred copy.
   */
  async thicknessPooled(meshId: string, minWall: number, onChunk: (from: number, values: Float32Array) => void): Promise<boolean> {
    const mesh = store.get(meshId);
    if (!mesh) return false;
    const T = mesh.indices.length / 3;
    // the BVH is built once here and copied to each pool worker; each copy holds the mesh and its BVH,
    // so big meshes get fewer workers to keep the copies within POOL_COPY_BUDGET
    const first = packMesh(mesh);
    const n = Math.max(1, Math.min(pool().length, Math.ceil(T / 20000), Math.floor(POOL_COPY_BUDGET / packedBytes(first))));
    const jobs = [];
    for (let k = 0; k < n; k++) {
      const range: [number, number] = [Math.floor((T * k) / n), Math.floor((T * (k + 1)) / n)];
      const packed = k === 0 ? first : packMesh(mesh);
      jobs.push(pool()[k].measure(transfer(packed, packedBuffers(packed)), minWall, range,
        proxy((from: number, values: Float32Array) => onChunk(from, transfer(values, [values.buffer as ArrayBuffer])))));
    }
    await Promise.all(jobs);
    return true;
  },
  /** Heatmap textures of a stored mesh (vertex positions and corner indices, padded to whole rows); see heat-textures.ts. */
  heatTextures(meshId: string): { positions: Float32Array; indices: Uint32Array } | undefined {
    const m = store.get(meshId);
    if (!m || m.indices.length / 3 > HEAT_MAX_TRIANGLES) return undefined;
    const r = { positions: positionTexels(m.positions), indices: indexTexels(m.indices) };
    return transfer(r, [r.positions.buffer as ArrayBuffer, r.indices.buffer as ArrayBuffer]);
  },
  /** Exact extent of a stored mesh under a turn/scale (extent.ts), for the out-of-volume check. */
  extent(meshId: string, linear: number[]): Extent | undefined {
    const m = store.get(meshId);
    return m ? extentOf(m.positions, linear) : undefined;
  },
  /** What touches the plate when the face with this part-space normal goes down (contact.ts), for Lay flat's hover. */
  contact(meshId: string, normal: Vec3, hitTriangle?: number): Contact | undefined {
    const m = store.get(meshId);
    if (!m) return undefined;
    const c = contactRegion(m.positions, m.indices, normal, hitTriangle);
    return transfer(c, [c.triangles.buffer as ArrayBuffer]);
  },
  /** Smooth vertex normals of a stored mesh, for the selection outline (normals.ts). */
  vertexNormals(meshId: string): Float32Array | undefined {
    const m = store.get(meshId);
    if (!m) return undefined;
    const n = vertexNormals(m);
    return transfer(n, [n.buffer as ArrayBuffer]);
  },
  /** Take a copy of a mesh made on the main thread (test boxes), so worker queries can use it. */
  adopt(meshId: string, positions: Float32Array, indices: Uint32Array) { if (!store.has(meshId)) store.set(meshId, { positions, indices }); },
  /** Overlaps and too-close pairs between placed copies (see placement.ts). */
  /**
   * Runs in slices, so commands are answered between them; a newer check stops the one before
   * (its result would be dropped anyway). `superseded` tells the caller its result is partial.
   */
  async checkPlacement(items: PlacementItem[], spacing: number): Promise<PlacementReport & { superseded?: boolean }> {
    placementRun.aborted = true;
    const run = (placementRun = { aborted: false });
    const r = await checkPlacementAsync(items, spacing, (id) => store.get(id), run);
    return run.aborted ? { ...r, superseded: true } : r;
  },
  /**
   * Auto-nest in its own worker (terminated to cancel). Meshes are baked with each group's
   * rotation/scale and transferred; improved results stream to `onImprove`.
   */
  async autoNest(req: AutoNestRequest, onImprove: (r: AutoNestResult) => void): Promise<AutoNestResult | undefined> {
    api.cancelNest();
    const groups: NestGroup[] = [];
    for (const g of req.groups) {
      const mesh = store.get(g.meshId);
      if (!mesh) throw new Error('A part mesh is missing in the geometry worker');
      const baked = bakeLinear(mesh, g.linear);
      groups.push({ key: g.meshId, mesh: { positions: baked.positions, indices: mesh.indices.slice() }, linear: g.linear, instanceIds: g.instanceIds, volume: g.volume });
    }
    const fixed = req.fixed.flatMap((f) => { const m = store.get(f.meshId); return m ? [{ positions: transformMesh(m, f.matrix).positions, indices: m.indices.slice() /* own copy: transferred */ }] : []; });
    const w = new Worker(new URL('../nesting/nest-worker.ts', import.meta.url), { type: 'module' });
    nesting = w;
    const remote = wrap<NestWorkerApi>(w);
    const buffers = [...groups, ...fixed.map((mesh) => ({ mesh }))].flatMap((g) => [g.mesh.positions.buffer as ArrayBuffer, g.mesh.indices.buffer as ArrayBuffer]);
    const cancelled = new Promise<undefined>((res) => w.addEventListener('nest-cancel', () => res(undefined)));
    try {
      return await Promise.race([remote.run(transfer(groups, buffers), fixed, req.options, proxy(onImprove)), cancelled]);
    } finally {
      if (nesting === w) { w.terminate(); nesting = undefined; }
    }
  },
  cancelNest() {
    if (!nesting) return;
    nesting.dispatchEvent(new Event('nest-cancel'));
    nesting.terminate();
    nesting = undefined;
  },
  /** Part cross-section area per height for the whole build (mm² per `step` mm slice). */
  crossSections(items: PlacementItem[], step: number): CrossSections {
    const r = crossSections(items, step, (id) => store.get(id));
    return transfer(r, [r.areas.buffer as ArrayBuffer, ...Object.values(r.groups ?? {}).map((a) => a.buffer as ArrayBuffer)]);
  },
  /** Section view: the cut faces of these copies on each plane, as world-space triangles (src/geometry/section-faces.ts). */
  sectionFaces(items: FaceItem[], planes: FacePlane[]): PlaneFaces[] {
    const r = sectionFaces(items, planes, (id) => store.get(id));
    return transfer(r, r.map((f) => f.triangles.buffer as ArrayBuffer));
  },
  /** A scaled copy of a stored mesh as a new stored mesh (about its own origin: bottom centre after import). */
  async scale(meshId: string, f: [number, number, number]): Promise<{ part: WorkerPart; inspection: MeshInspection } | undefined> {
    const mesh = store.get(meshId);
    if (!mesh) return undefined;
    const positions = mesh.positions.slice();
    for (let k = 0; k < positions.length; k += 3) { positions[k] *= f[0]; positions[k + 1] *= f[1]; positions[k + 2] *= f[2]; }
    return storeDerived({ positions, indices: mesh.indices.slice() });
  },
  /**
   * The same scale, stored, without detail levels or checks: a scaled mesh has its source's triangles, so the caller
   * reuses the source's levels and inspection (`scale` spent ~370 of 504 ms at 1M triangles rebuilding them).
   */
  async scaleOnly(meshId: string, f: [number, number, number]): Promise<{ meshId: string; positions: Float32Array; bounds: { min: Vec3; max: Vec3 } } | undefined> {
    const mesh = store.get(meshId);
    if (!mesh) return undefined;
    const positions = mesh.positions.slice();
    for (let k = 0; k < positions.length; k += 3) { positions[k] *= f[0]; positions[k + 1] *= f[1]; positions[k + 2] *= f[2]; }
    const newId = newWorkerMeshId();
    const indices = mesh.indices.slice(); // its own copy: stored meshes never share buffers
    store.set(newId, { positions, indices });
    const b = bounds({ positions, indices });
    const copy = positions.slice();
    return transfer({ meshId: newId, positions: copy, bounds: { min: b.min, max: b.max } }, [copy.buffer as ArrayBuffer]);
  },
  /**
   * Cut a stored mesh with an axis plane (mesh coordinates). Returns each piece as a new stored
   * mesh, plus a preview mesh holding both pieces with the `above` piece's triangles listed.
   */
  async cut(meshId: string, axis: Axis, offset: number): Promise<{ pieces: { side: 'above' | 'below'; part: WorkerPart; inspection: MeshInspection; offset: Vec3 }[]; preview: { part: WorkerPart; highlight: Uint32Array } } | undefined> {
    const mesh = store.get(meshId);
    if (!mesh) return undefined;
    const { above, below } = await cutMesh(mesh, axis, offset);
    const pieces = [];
    // each piece is re-centred like an import (XY centre at 0, lowest point at 0), so Position, Scale and Turn act on
    // the piece itself; `offset` is where that origin sat in the cut part's frame (the command keeps the piece in place)
    for (const [side, m] of [['below', below], ['above', above]] as const) if (m) { const r = recentred(m); pieces.push({ side, offset: r.offset, ...(await storeDerived(r.mesh)) }); }
    // preview: both pieces in one mesh; the `above` piece highlighted
    const lo = below ?? { positions: new Float32Array(0), indices: new Uint32Array(0) }, hi = above ?? lo;
    const both: Mesh = { positions: new Float32Array(lo.positions.length + (above ? hi.positions.length : 0)), indices: new Uint32Array(lo.indices.length + (above ? hi.indices.length : 0)) };
    both.positions.set(lo.positions); both.indices.set(lo.indices);
    if (above && below) { both.positions.set(hi.positions, lo.positions.length); for (let k = 0; k < hi.indices.length; k++) both.indices[lo.indices.length + k] = hi.indices[k] + lo.positions.length / 3; }
    const pv = await storeDerived(above && !below ? above : both);
    const first = below && above ? lo.indices.length / 3 : 0, count = above ? hi.indices.length / 3 : 0;
    const highlight = Uint32Array.from({ length: count }, (_, k) => first + k);
    return transfer({ pieces, preview: { part: pv.part, highlight } }, [highlight.buffer, ...pieces.flatMap((x) => derivedBuffers(x)), ...derivedBuffers(pv)]);
  },
  /** Where a label goes on a face of a stored mesh (part coordinates). */
  labelPoint(meshId: string, face: LabelFace) { const m = store.get(meshId); return m ? findLabelPoint(m, face) : undefined; },
  /** The part's thickness behind a label spot (part space, mm; Infinity when open behind). */
  labelWall(meshId: string, point: Vec3, normal: Vec3) { const m = store.get(meshId); return m ? wallUnder(m, point, normal) : undefined; },
  /** Where a label of this text reads best on a stored mesh seen along `view` (part space), if anywhere. */
  labelSuggest(meshId: string, view: [number, number, number], text: string, height: number, avoid?: { point: Vec3; r: number }[]) { const m = store.get(meshId); return m ? suggestLabelSpot(m, view, text, height, avoid) : undefined; },
  /** Display mesh of a label on a stored mesh (part coordinates, wrapped onto its surface), transferred. */
  async labelMesh(meshId: string, spec: LabelSpec): Promise<Mesh | undefined> {
    const part = store.get(meshId);
    if (!part) return undefined;
    const m = await labelMesh(part, spec);
    return m && transfer(m, [m.positions.buffer as ArrayBuffer, m.indices.buffer as ArrayBuffer]);
  },
  /** Zipped 3MF build package of stored meshes, as compressed chunks (transferred, never joined). */
  async export3mf(req: Build3mfRequest): Promise<Uint8Array[]> {
    const labelled = new Map<number, Mesh>();
    const engraved = new Map<string, Mesh>(); // same part + same labels → engrave once
    for (const [k, item] of req.items.entries()) {
      if (!item.labels?.length) continue;
      const meshId = req.parts[item.part].meshId, mesh = store.get(meshId);
      if (!mesh) continue;
      const key = `${meshId}|${JSON.stringify(item.labels)}`;
      let m = engraved.get(key);
      if (!m) { m = await engraveAll(mesh, item.labels); engraved.set(key, m); }
      labelled.set(k, m);
    }
    const chunks = build3mfChunks(req, (id) => store.get(id), labelled);
    // fflate may hand out several views of one buffer: transfer each buffer once
    return transfer(chunks, [...new Set(chunks.map((c) => c.buffer as ArrayBuffer))]);
  },
  /** Buildroom project file of the build (`io/project.ts`): meshes come from the store, by index. Chunks, transferred. */
  saveProject(manifest: Omit<ProjectManifest, 'meshes'>, meshIds: string[]): Uint8Array[] {
    const list = meshIds.map((id) => { const m = store.get(id); if (!m) throw new Error('A part\'s mesh is missing'); return m; });
    const chunks = writeProject(manifest, list);
    return transfer(chunks, [...new Set(chunks.map((c) => c.buffer as ArrayBuffer))]);
  },
  /** Read a project file: keep its meshes and return GPU copies, in the manifest's mesh order. Undefined for a plain 3MF. */
  async openProject(buf: ArrayBuffer): Promise<{ manifest: ProjectManifest; meshes: ProjectMesh[] } | undefined> {
    const r = readProject(buf);
    if (!r) return undefined;
    const out: ProjectMesh[] = [];
    const buffers: ArrayBuffer[] = [];
    for (const mesh of r.meshes) {
      const meshId = newWorkerMeshId();
      store.set(meshId, mesh);
      const positions = mesh.positions.slice();
      const { lods, refine } = await viewLods(meshId, mesh);
      buffers.push(positions.buffer, ...lods.map((l) => l.buffer as ArrayBuffer));
      const b = bounds(mesh);
      out.push({ meshId, positions, lods, refine, bounds: { min: b.min, max: b.max }, analysis: summarizeIf(r.manifest, out.length, mesh) });
    }
    return transfer({ manifest: r.manifest, meshes: out }, buffers);
  },
  /** Autosave the build to IndexedDB (`io/autosave-db.ts`): new meshes once, the manifest, stale meshes dropped. */
  async autosave(saved: SavedBuild): Promise<{ wroteMeshes: number }> {
    return (autosaveDb ??= new AutosaveDb()).save(saved, (id) => store.get(id));
  },
  /**
   * The autosaved build, its meshes kept under their saved ids (so later saves skip them) and returned as GPU
   * copies. `missing` lists mesh ids that were not stored. Undefined when nothing was saved.
   */
  async loadAutosave(): Promise<{ saved: SavedBuild; meshes: ProjectMesh[]; missing: string[] } | undefined> {
    const r = await (autosaveDb ??= new AutosaveDb()).load();
    if (!r) return undefined;
    const out: ProjectMesh[] = [], buffers: ArrayBuffer[] = [];
    for (const [meshId, mesh] of r.meshes) {
      store.set(meshId, mesh);
      const positions = mesh.positions.slice();
      const { lods, refine } = await viewLods(meshId, mesh);
      buffers.push(positions.buffer, ...lods.map((l) => l.buffer as ArrayBuffer));
      const b = bounds(mesh);
      out.push({ meshId, positions, lods, refine, bounds: { min: b.min, max: b.max } });
    }
    const missing = r.saved.meshIds.filter((id) => !r.meshes.has(id));
    return transfer({ saved: r.saved, meshes: out, missing }, buffers);
  },
  /** Forget the autosaved build. */
  async clearAutosave() { await (autosaveDb ??= new AutosaveDb()).clear(); },
  /** True when the bytes are a Buildroom project file (reads only its manifest). */
  isProject(buf: ArrayBuffer) { return isProject(buf); },
  /** The full detail levels (1…) of a mesh first sent with a quick level; undefined if it needs none or was released. Transferred. */
  async refineLods(meshId: string): Promise<Uint32Array[] | undefined> {
    const mesh = store.get(meshId);
    const levels = mesh && await refine(meshId, mesh);
    return levels && transfer(levels, levels.map((l) => l.buffer as ArrayBuffer));
  },
  /** Forget a mesh (history entry dropped). */
  release(meshId: string) { store.delete(meshId); forgetMesh(meshId); },
  meshCount: () => store.size,
};

export type GeometryApi = typeof api;
export interface ProjectMesh { meshId: string; positions: Float32Array; lods: Uint32Array[]; refine?: true; bounds: { min: Vec3; max: Vec3 }; analysis?: AnalysisSummary }
/** A part saved without an analysis summary gets one now (files from older versions, parts saved mid-import). */
function summarizeIf(m: ProjectManifest, k: number, mesh: Mesh): AnalysisSummary | undefined {
  return m.build.parts.some((p) => p.mesh === k && !p.analysis) ? summarize(mesh) : undefined;
}
/** A copy of `m` moved so its XY centre is at 0 and its lowest point at Z 0, and where that point was. */
function recentred(m: Mesh): { mesh: Mesh; offset: Vec3 } {
  const b = bounds(m);
  const offset: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.min[2]];
  const positions = new Float32Array(m.positions.length);
  for (let k = 0; k < positions.length; k += 3) { positions[k] = m.positions[k] - offset[0]; positions[k + 1] = m.positions[k + 1] - offset[1]; positions[k + 2] = m.positions[k + 2] - offset[2]; }
  return { mesh: { positions, indices: m.indices }, offset };
}
/** Keep a derived mesh (scale, cut, label) and return GPU copies plus its inspection, like repair does. */
async function storeDerived(mesh: Mesh): Promise<{ part: WorkerPart; inspection: MeshInspection }> {
  const newId = newWorkerMeshId();
  store.set(newId, mesh);
  const b = bounds(mesh);
  const { lods, refine } = await viewLods(newId, mesh);
  const positions = mesh.positions.slice();
  const inspection = inspectMesh(newId, mesh);
  const part: WorkerPart = { name: '', meshId: newId, positions, lods, refine, bounds: { min: b.min, max: b.max }, analysis: summarize(mesh), placements: [] };
  const r = { part, inspection };
  return transfer(r, derivedBuffers(r));
}
/** Buffers of a derived result, for comlink's transfer list (nested results must list them again). */
function derivedBuffers(r: { part: WorkerPart; inspection: MeshInspection }): ArrayBuffer[] {
  return [r.part.positions.buffer as ArrayBuffer, ...r.part.lods.map((l) => l.buffer as ArrayBuffer), r.inspection.edgeProblemTriangles.buffer as ArrayBuffer, r.inspection.flipped.buffer as ArrayBuffer];
}

expose(api);
