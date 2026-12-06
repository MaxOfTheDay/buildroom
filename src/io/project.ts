/**
 * Buildroom project file: a standard 3MF package that also carries the whole build.
 *
 * - `3D/3dmodel.model`: every part once and one build item per copy, so any 3MF reader opens the
 *   parts where they were placed (labels are not engraved: they stay editable).
 * - `Metadata/buildroom.json`: the build itself (name, machine, user-entered volume, parts with
 *   quantities, copies with transforms, locks and labels), see `ProjectManifest`.
 * - `Metadata/buildroom/mesh-<n>.bin`: each mesh exactly as Buildroom holds it (float32 positions,
 *   then uint32 indices, little-endian). Reopening needs no XML parsing and gets the same vertices
 *   and triangle order back, bit for bit.
 *
 * Pure and synchronous: written and read in the geometry worker, tested in Node.
 */
import { strToU8, strFromU8, unzipSync } from 'fflate';
import { modelXmlChunks, MODEL_PATH, ROOT_RELS } from './writers/3mf';
import { zipChunks } from './writers/zip';
import type { Mesh } from '../geometry/mesh';
import type { Build, BuildSettings, Id, Instance, InstanceLabel, Part } from '../core/model/types';
import { settingsFrom } from '../core/model/build';

export const PROJECT_JSON = 'Metadata/buildroom.json';
const MESH_DIR = 'Metadata/buildroom/';
export const PROJECT_FORMAT = 'buildroom-project';
/** 2: copies carry `labels` (a list) instead of one `label`; version 1 files are read as a list of one. */
export const PROJECT_VERSION = 2;

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="json" ContentType="application/json"/><Default Extension="bin" ContentType="application/octet-stream"/></Types>\n`;

export interface ProjectPart extends Omit<Part, 'meshId'> { mesh: number }
export interface ProjectInstance extends Omit<Instance, 'transform'> { transform: number[]; /** version 1: one label */ label?: InstanceLabel }
export interface ProjectManifest {
  format: typeof PROJECT_FORMAT;
  version: number;
  savedAt: string;
  build: Omit<Build, 'parts' | 'instances' | 'settings'> & { settings?: Partial<BuildSettings>; parts: ProjectPart[]; instances: ProjectInstance[] };
  /** Files saved before settings moved into the build kept them here; read for those, never written. */
  settings?: Partial<BuildSettings>;
  /** One entry per mesh file, in order: `mesh` in a part is an index into this list. */
  meshes: { file: string; vertices: number; triangles: number }[];
}

/** The build as a manifest, plus the mesh ids its `mesh` indices refer to (in order). */
export function toManifest(build: Readonly<Build>, savedAt = new Date().toISOString()): { manifest: Omit<ProjectManifest, 'meshes'>; meshIds: Id[] } {
  const meshIds: Id[] = [];
  const index = new Map<Id, number>();
  const parts = Object.values(build.parts).map((p): ProjectPart => {
    let k = index.get(p.meshId);
    if (k === undefined) { k = meshIds.length; index.set(p.meshId, k); meshIds.push(p.meshId); }
    const { meshId: _drop, ...rest } = p;
    return { ...rest, mesh: k };
  });
  const instances = Object.values(build.instances).map((i): ProjectInstance => ({ ...i, transform: Array.from(i.transform) }));
  const { parts: _p, instances: _i, ...head } = build;
  return { manifest: { format: PROJECT_FORMAT, version: PROJECT_VERSION, savedAt, build: { ...head, parts, instances } }, meshIds };
}

/** Rebuild the scene model from a manifest; `meshIds[k]` is the id the k-th mesh got when it was loaded. */
export function fromManifest(m: ProjectManifest, meshIds: Id[]): Build {
  const parts: Record<Id, Part> = {};
  for (const { mesh, ...p } of m.build.parts) {
    const meshId = meshIds[mesh];
    if (meshId === undefined) throw new Error(`Part ${p.name} refers to a missing mesh`);
    parts[p.id] = { ...p, meshId };
  }
  const instances: Record<Id, Instance> = {};
  for (const i of m.build.instances) {
    if (!parts[i.partId]) throw new Error('A copy refers to a missing part');
    if (i.transform.length !== 16 || i.transform.some((v) => !Number.isFinite(v))) throw new Error('A copy has an invalid transform');
    const { label, labels: list, ...rest } = i;
    const labels = list?.length ? list : label ? [label] : undefined;
    instances[i.id] = { ...rest, ...(labels ? { labels } : {}), transform: new Float32Array(i.transform) };
  }
  const { parts: _p, instances: _i, ...head } = m.build;
  // settings: in the build since they became build data; older files kept them beside it
  return { ...head, machineOverrides: head.machineOverrides ?? {}, settings: settingsFrom({ ...m.settings, ...head.settings }), supports: head.supports ?? {}, parts, instances };
}

const bytesOf = (a: Float32Array | Uint32Array) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

/** Write the package as chunks (a Blob takes them as they are). `meshes[k]` is the mesh for index k. */
export function writeProject(manifest: Omit<ProjectManifest, 'meshes'>, meshes: Mesh[], title = manifest.build.name): Uint8Array[] {
  const files = meshes.map((m, k) => ({ file: `${MESH_DIR}mesh-${k}.bin`, vertices: m.positions.length / 3, triangles: m.indices.length / 3 }));
  const full: ProjectManifest = { ...manifest, meshes: files };
  const byPart = new Map(manifest.build.parts.map((p, k) => [p.id, k + 1]));
  const objects = manifest.build.parts.map((p, k) => ({ id: k + 1, name: p.name, mesh: meshes[p.mesh] }));
  const items = manifest.build.instances.flatMap((i) => (byPart.has(i.partId) ? [{ objectId: byPart.get(i.partId)!, transform: i.transform }] : []));
  const enc = new TextEncoder();
  function* model() { for (const c of modelXmlChunks(objects, items, 'millimeter', { Title: title, Application: 'Buildroom' })) yield enc.encode(c); }
  return zipChunks([
    { name: '[Content_Types].xml', data: [strToU8(CONTENT_TYPES)], deflate: false },
    { name: '_rels/.rels', data: [strToU8(ROOT_RELS)], deflate: false },
    { name: MODEL_PATH, data: model(), level: 6 },
    { name: PROJECT_JSON, data: [strToU8(JSON.stringify(full))], level: 6 },
    // binary floats barely compress: level 1 keeps saving fast
    ...meshes.map((m, k) => ({ name: files[k].file, data: [bytesOf(m.positions), bytesOf(m.indices)], level: 1 as const })),
  ]);
}

/** True when the zip holds a Buildroom manifest (reads only the directory and that entry). */
export function isProject(buf: ArrayBuffer | Uint8Array): boolean {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u[0] !== 0x50 || u[1] !== 0x4b) return false;
  try { return !!unzipSync(u, { filter: (f) => f.name === PROJECT_JSON })[PROJECT_JSON]; } catch { return false; }
}

/** Read a project package: the manifest and every mesh. Undefined when the file is a plain 3MF. */
export function readProject(buf: ArrayBuffer | Uint8Array): { manifest: ProjectManifest; meshes: Mesh[] } | undefined {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const files = unzipSync(u, { filter: (f) => f.name === PROJECT_JSON || f.name.startsWith(MESH_DIR) }); // skip the model XML
  const json = files[PROJECT_JSON];
  if (!json) return undefined;
  const manifest = JSON.parse(strFromU8(json)) as ProjectManifest;
  if (manifest.format !== PROJECT_FORMAT || !manifest.build || !Array.isArray(manifest.meshes)) throw new Error('Not a Buildroom project file');
  if (manifest.version > PROJECT_VERSION) throw new Error('This build was saved by a newer version of Buildroom. Reload the page to update.');
  const meshes = manifest.meshes.map((f): Mesh => {
    const b = files[f.file];
    const pBytes = f.vertices * 12, iBytes = f.triangles * 12;
    if (!b || b.length !== pBytes + iBytes) throw new Error(`Mesh ${f.file} is missing or damaged`);
    // copy into fresh, aligned buffers (the unzipped bytes may sit at any offset)
    const positions = new Float32Array(b.slice(0, pBytes).buffer);
    const indices = new Uint32Array(b.slice(pBytes).buffer);
    const nV = f.vertices;
    for (let k = 0; k < indices.length; k++) if (indices[k] >= nV) throw new Error(`Mesh ${f.file} is damaged`);
    return { positions, indices };
  });
  return { manifest, meshes };
}

