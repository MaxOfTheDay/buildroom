/**
 * File → meshes, run inside the geometry worker (pure functions, no DOM). The format list is `formats.ts`;
 * each reader is in `importers/` and returns raw parts in millimetres, Z up; this file re-centres and summarises.
 * Each imported part is re-centred: XY centre of its bounds at the origin, lowest point at Z = 0,
 * so gizmos pivot on the part. `placement` holds where the file put it (3MF build items), if anywhere.
 */
import { gunzipSync, unzipSync } from 'fflate';
import { parseStl } from './importers/stl';
import { read3mf } from './importers/3mf';
import { readObj } from './importers/obj';
import { readPly } from './importers/ply';
import { readOff } from './importers/off';
import { readAmf } from './importers/amf';
import { readGltf } from './importers/gltf';
import { readDae } from './importers/dae';
import { readX3d, readVrml } from './importers/x3d';
import { read3ds } from './importers/3ds';
import { readCad, cadReaderLoaded } from './importers/cad';
import { baseName, type RawPart } from './importers/common';
import { DEFAULT_IMPORT_OPTIONS, FORMAT_LIST, extensionOf, formatFromExtension, formatInfo, isSupportedName, type ImportOptions } from './formats';
import { bounds, dropCollapsed, dropInvalid, dropUnusedVertices, type Mesh } from '../geometry/mesh';
import { analyzeMesh } from '../geometry/analysis';
import type { AnalysisSummary, SourceFormat, Units, Vec3 } from '../core/model/types';

export interface ImportedPart {
  name: string;
  mesh: Mesh;                        // re-centred
  bounds: { min: Vec3; max: Vec3 };  // of the re-centred mesh
  analysis: AnalysisSummary;
  /** Column-major transforms of the copies the file placed (3MF build items), already including the re-centring. Empty = let the app place it. */
  placements: number[][];
}

export interface ImportResult { fileName: string; format: SourceFormat; units: Units; parts: ImportedPart[]; warnings: string[] }

/** Format from the extension, else from the content (a renamed or extension-less file). Plain zips are not a format. */
export function detectFormat(fileName: string, buf: ArrayBuffer): SourceFormat | undefined {
  const byExt = formatFromExtension(fileName);
  if (byExt) return byExt;
  return sniff(buf);
}

function sniff(buf: ArrayBuffer): SourceFormat | undefined {
  const b = new Uint8Array(buf, 0, Math.min(1024, buf.byteLength));
  if (b[0] === 0x50 && b[1] === 0x4b) {
    // a zip is a 3MF when it holds a 3D model part
    try { return Object.keys(unzipSync(new Uint8Array(buf), { filter: (f) => /\.model$/i.test(f.name) })).length ? '3mf' : undefined; } catch { return undefined; }
  }
  if (b[0] === 0x67 && b[1] === 0x6c && b[2] === 0x54 && b[3] === 0x46) return 'gltf'; // "glTF"
  if (b[0] === 0x4d && b[1] === 0x4d && buf.byteLength > 16 && new DataView(buf).getUint32(2, true) <= buf.byteLength) return '3ds';
  if (buf.byteLength >= 84 && 84 + new DataView(buf).getUint32(80, true) * 50 === buf.byteLength) return 'stl';
  const head = new TextDecoder().decode(b).replace(/^\uFEFF/, '');
  const t = head.trimStart();
  if (/^ISO-10303-21/.test(t)) return 'step';
  if (/^ply\s/.test(t)) return 'ply';
  if (/^[A-Za-z4]*OFF\b/.test(t)) return 'off';
  if (/^#VRML/.test(t)) return 'wrl';
  if (/^solid\b/.test(t) && /facet/.test(head)) return 'stl';
  if (/<amf\b/.test(head)) return 'amf';
  if (/<COLLADA\b/.test(head)) return 'dae';
  if (/<X3D\b/.test(head)) return 'x3d';
  if (/^\{[\s\S]*"asset"/.test(t)) return 'gltf';
  if (/^(#.*\n|\s)*(v|o|g|mtllib)\s/m.test(t) && /^v\s+[-+\d.]/m.test(head)) return 'obj';
  if (/^.{72}S\s*\d+\s*$/m.test(head)) return 'iges';
  return undefined;
}

export function summarize(mesh: Mesh): AnalysisSummary {
  const r = analyzeMesh(mesh);
  return { triangles: r.triangles, volume: r.volume, watertight: r.watertight, shells: r.shells, openEdges: r.boundaryEdges, flippedTriangles: r.flippedEdges };
}

/** Move a mesh so its XY centre is at 0 and its lowest point at Z = 0. Returns the offset that was removed. */
export function recentre(mesh: Mesh): { mesh: Mesh; offset: Vec3; bounds: { min: Vec3; max: Vec3 } } {
  const b = bounds(mesh);
  const off: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.min[2]];
  const p = mesh.positions;
  for (let i = 0; i < p.length; i += 3) { p[i] -= off[0]; p[i + 1] -= off[1]; p[i + 2] -= off[2]; }
  return { mesh, offset: off, bounds: { min: [b.min[0] - off[0], b.min[1] - off[1], 0], max: [b.max[0] - off[0], b.max[1] - off[1], b.max[2] - off[2]] } };
}

/** Compose a placement with the re-centring offset: world = item · T(offset) · recentred. */
export function withOffset(item: ArrayLike<number>, off: Vec3): number[] {
  const m = Array.from(item);
  m[12] += m[0] * off[0] + m[4] * off[1] + m[8] * off[2];
  m[13] += m[1] * off[0] + m[5] * off[1] + m[9] * off[2];
  m[14] += m[2] * off[0] + m[6] * off[1] + m[10] * off[2];
  return m;
}

/**
 * Clean-up every reader applies before analysis: drop triangles with a corner that is not a number, then triangles whose
 * corners welded together, then vertices no triangle uses (they would shift the bounds and the re-centring).
 * Pushes one plain-language note per part that lost any triangles.
 */
export function prepareMesh(raw: Mesh, partName: string, warnings: string[]): Mesh {
  const tris = (n: number) => `${n.toLocaleString('en')} triangle${n === 1 ? '' : 's'}`;
  const valid = dropInvalid(raw);
  if (valid.dropped > 0) warnings.push(`${partName}: removed ${tris(valid.dropped)} with invalid coordinates.`);
  const { mesh, dropped } = dropCollapsed(valid.mesh);
  if (dropped > 0) warnings.push(`${partName}: removed ${dropped.toLocaleString('en')} zero-size triangle${dropped === 1 ? '' : 's'}.`);
  return dropUnusedVertices(mesh);
}

/**
 * Where an import is, for the job strip: `read` the file, open an `archive`, fetch the `cad-reader` (first CAD file
 * only), check the `shape` (analysis), prepare the `view` (detail levels). `entry` names the file inside an archive.
 */
export type ImportStepKind = 'read' | 'archive' | 'cad-reader' | 'shape' | 'view';
export interface ImportStep { kind: ImportStepKind; fraction: number; entry?: string }
/** Called between steps; may throw to stop the import (Cancel). */
export type StepHook = (step: ImportStep) => void | Promise<void>;
const noStep: StepHook = () => {};

/** What a reader gets besides the bytes. */
export interface ReadContext {
  options: ImportOptions;
  /** Sibling files (inside the same zip), for formats that reference others (glTF buffers). */
  resolve?(uri: string): Uint8Array | undefined;
}
export interface RawImport { units: Units; parts: RawPart[]; warnings: string[] }
export type Reader = (buf: ArrayBuffer, fileName: string, ctx: ReadContext) => RawImport | Promise<RawImport>;

const one = (fileName: string, mesh: RawPart['mesh']): RawPart[] => [{ name: baseName(fileName), mesh, items: [] }];
const readers: Record<SourceFormat, Reader> = {
  stl: (buf, f) => ({ units: 'unknown', warnings: [], parts: one(f, parseStl(buf)) }),
  '3mf'(buf, fileName) {
    const m = read3mf(buf);
    const base = baseName(fileName);
    const parts = m.objects.map((o, i) => ({ name: o.name?.trim() || (m.objects.length === 1 ? base : `${base} ${i + 1}`), mesh: o.mesh, items: m.items.filter((it) => it.objectId === o.id).map((it) => it.transform) }));
    return { units: m.units, parts, warnings: m.warnings };
  },
  obj: (buf, f) => readObj(buf, f),
  ply: (buf, f) => ({ units: 'unknown', warnings: [], parts: one(f, readPly(buf)) }),
  off: (buf, f) => ({ units: 'unknown', warnings: [], parts: one(f, readOff(buf)) }),
  amf: (buf, f) => readAmf(buf, f),
  gltf: (buf, f, ctx) => readGltf(buf, f, ctx.resolve),
  dae: (buf, f) => readDae(buf, f),
  x3d: (buf, f) => readX3d(buf, f),
  wrl: (buf, f) => readVrml(buf, f),
  '3ds': (buf, f) => read3ds(buf, f),
  step: (buf, f, ctx) => readCad('step', buf, f, ctx.options),
  iges: (buf, f, ctx) => readCad('iges', buf, f, ctx.options),
  brep: (buf, f, ctx) => readCad('brep', buf, f, ctx.options),
};
export const registerReader = (f: SourceFormat, r: Reader) => { readers[f] = r; };

/** Re-centre each part, compose file placements with the offset, summarise. */
function finish(fileName: string, format: SourceFormat, raw: RawImport): ImportResult {
  const warnings = [...raw.warnings];
  const parts = raw.parts.map((p) => ({ ...p, mesh: prepareMesh(p.mesh, p.name, warnings) })).filter((p) => p.mesh.indices.length > 0);
  if (!parts.length) throw new Error('No triangles found');
  return {
    fileName, format, units: raw.units, warnings,
    parts: parts.map((p) => {
      const { mesh, offset, bounds: b } = recentre(p.mesh);
      return { name: p.name, mesh, bounds: b, analysis: summarize(mesh), placements: p.items.map((t) => withOffset(t, offset)) };
    }),
  };
}

/** Thrown by a step hook when the import was cancelled. */
export class ImportCancelled extends Error { constructor() { super('Import cancelled'); } }

const unsupported = (fileName: string) => new Error(`${fileName}: unsupported file type. Use ${FORMAT_LIST}.`);

/** Synchronous import of one file of a format that needs no WASM (tests, samples). */
export function importBuffer(buf: ArrayBuffer, fileName: string, ctx: ReadContext = { options: DEFAULT_IMPORT_OPTIONS }): ImportResult {
  const format = detectFormat(fileName, buf);
  if (!format) throw unsupported(fileName);
  const raw = readers[format](buf, fileName, ctx);
  if (raw instanceof Promise) throw new Error(`${fileName}: ${formatInfo(format).label} needs the asynchronous import`);
  return finish(fileName, format, raw);
}

/**
 * Import any supported file: archives (zip, gzip) are opened and every supported file inside is read.
 * Returns one result per model file. A zip entry that fails is reported as a warning on the first result.
 */
export async function importAny(buf: ArrayBuffer, fileName: string, options: ImportOptions = DEFAULT_IMPORT_OPTIONS, depth = 0, step: StepHook = noStep): Promise<ImportResult[]> {
  if (depth > 3) throw new Error(`${fileName}: archives nested too deeply`);
  const bytes = new Uint8Array(buf);
  const ext = extensionOf(fileName);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    await step({ kind: 'archive', fraction: 0 });
    const inner = gunzipSync(bytes);
    return importAny(inner.buffer.slice(inner.byteOffset, inner.byteOffset + inner.byteLength) as ArrayBuffer, ext === 'gz' ? fileName.slice(0, -3) : fileName, options, depth + 1, (s) => step({ ...s, fraction: 0.1 + 0.9 * s.fraction }));
  }
  const format = detectFormat(fileName, buf);
  if (format) return [await readOne(buf, fileName, format, { options }, step)];
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return importZip(bytes, fileName, options, depth, step);
  throw unsupported(fileName);
}

/**
 * Read one model file, with a step before each stage. Weights come from measured costs (4M-triangle STL:
 * read + weld 1.8 s, analysis 0.7 s, quick view level 0.5 s; the view step is the caller's).
 */
async function readOne(buf: ArrayBuffer, fileName: string, format: SourceFormat, ctx: ReadContext, step: StepHook): Promise<ImportResult> {
  if (formatInfo(format).kind === 'cad' && !cadReaderLoaded()) await step({ kind: 'cad-reader', fraction: 0 });
  await step({ kind: 'read', fraction: 0.02 });
  const raw = await readers[format](buf, fileName, ctx);
  await step({ kind: 'shape', fraction: 0.6 });
  return finish(fileName, format, raw);
}

async function importZip(bytes: Uint8Array, fileName: string, options: ImportOptions, depth: number, step: StepHook = noStep): Promise<ImportResult[]> {
  await step({ kind: 'archive', fraction: 0 });
  const files = unzipSync(bytes, { filter: (f) => !/(^|\/)(__MACOSX|\.)/.test(f.name) && !f.name.endsWith('/') });
  const byName = new Map(Object.entries(files).map(([k, v]) => [k.toLowerCase(), v]));
  const results: ImportResult[] = [];
  const failed: string[] = [];
  const entries = Object.entries(files).filter(([name]) => isSupportedName(name));
  for (const [k, [name, data]] of entries.entries()) {
    // each entry gets its share of the bar; its steps name it
    const inner: StepHook = (st) => step({ ...st, entry: st.entry ?? name, fraction: 0.1 + 0.9 * (k + st.fraction) / entries.length });
    const dir = name.includes('/') ? name.slice(0, name.lastIndexOf('/') + 1) : '';
    const resolve = (uri: string) => byName.get((dir + decodeURIComponent(uri)).toLowerCase().replace(/(^|\/)\.\//g, '$1'));
    const buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    const label = `${baseName(fileName)}/${name}`;
    try {
      const format = detectFormat(name, buf);
      if (format) results.push(await readOne(buf, name, format, { options, resolve }, inner).then((r) => ({ ...r, fileName: label })));
      else results.push(...await importAny(buf, label, options, depth + 1, inner));
    } catch (e) {
      if (e instanceof ImportCancelled) throw e;
      failed.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (!results.length) throw new Error(failed.length ? failed.join('; ') : `${fileName}: no ${FORMAT_LIST.replace(/, or a zip of them$/, '')} file in the zip`);
  if (failed.length) results[0].warnings.push(`Skipped ${failed.join('; ')}.`);
  return results;
}
