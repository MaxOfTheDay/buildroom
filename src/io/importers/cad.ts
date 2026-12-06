/**
 * STEP, IGES and BREP through occt-import-js (Open CASCADE compiled to WASM, LGPL-2.1, loaded as a
 * separate module). The ~7.6 MB WASM is fetched only when the first CAD file is read, then reused.
 * Open CASCADE tessellates the exact surfaces; the quality setting picks the chordal and angular deflection.
 * One part per body (occt mesh), in millimetres, Z up as modelled.
 */
import { Soup, baseName, type RawPart } from './common';
import type { Units } from '../../core/model/types';
import type { CadQuality } from '../formats';

interface OcctMesh { name?: string; attributes: { position: { array: ArrayLike<number> } }; index?: { array: ArrayLike<number> } }
interface OcctNode { name?: string; meshes?: number[]; children?: OcctNode[] }
interface OcctResult { success: boolean; meshes: OcctMesh[]; root?: OcctNode }
interface OcctParams { linearUnit: 'millimeter'; linearDeflectionType: 'bounding_box_ratio'; linearDeflection: number; angularDeflection: number }
interface Occt {
  ReadStepFile(content: Uint8Array, params: OcctParams | null): OcctResult;
  ReadIgesFile(content: Uint8Array, params: OcctParams | null): OcctResult;
  ReadBrepFile(content: Uint8Array, params: OcctParams | null): OcctResult;
}
type OcctFactory = (opts?: { locateFile?: (f: string) => string }) => Promise<Occt>;

/** Deflection as a fraction of the model's size, and the angle between facets, per quality. */
export const CAD_QUALITY: Record<CadQuality, { linear: number; angular: number }> = {
  coarse: { linear: 0.003, angular: 1.0 },
  normal: { linear: 0.001, angular: 0.5 },
  fine: { linear: 0.0002, angular: 0.2 },
};

const GENERIC = /^(SOLID|SHELL|FACE|COMPOUND|COMPSOLID|Open CASCADE.*|NONE|UNKNOWN)$/i;

let occt: Promise<Occt> | undefined;
async function load(): Promise<Occt> {
  const mod = await import('occt-import-js');
  const factory = ((mod as { default?: unknown }).default ?? mod) as OcctFactory;
  const inBrowser = typeof window !== 'undefined' || (typeof self !== 'undefined' && typeof (self as { importScripts?: unknown }).importScripts === 'function');
  if (!inBrowser) return factory();
  const { default: url } = await import('occt-import-js/dist/occt-import-js.wasm?url');
  return factory({ locateFile: () => url });
}
let occtReady = false;
export const loadOcct = () => (occt ??= load().then((o) => { occtReady = true; return o; }).catch((e) => { occt = undefined; throw e; }));
/** True once the CAD reader (~7.6 MB of WASM) has been fetched and compiled in this worker. */
export const cadReaderLoaded = () => occtReady;

export async function readCad(kind: 'step' | 'iges' | 'brep', buf: ArrayBuffer, fileName: string, options: { cadQuality: CadQuality }): Promise<{ units: Units; parts: RawPart[]; warnings: string[] }> {
  const o = await loadOcct();
  const q = CAD_QUALITY[options.cadQuality] ?? CAD_QUALITY.normal;
  const params: OcctParams = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: q.linear, angularDeflection: q.angular };
  const content = new Uint8Array(buf);
  const r = kind === 'step' ? o.ReadStepFile(content, params) : kind === 'iges' ? o.ReadIgesFile(content, params) : o.ReadBrepFile(content, params);
  if (!r.success) throw new Error(`Open CASCADE could not read this ${kind.toUpperCase()} file`);
  const parts: RawPart[] = [];
  const warnings: string[] = [];
  // Mesh names are often just the entity type ("SOLID"); the product name sits on the node that owns the mesh.
  const owner = new Map<number, { name: string; count: number; k: number }>();
  const walk = (n: OcctNode | undefined, depth: number) => {
    if (!n || depth > 64) return;
    const ms = n.meshes ?? [];
    const entry = { name: n.name?.trim() ?? '', count: ms.length, k: 0 };
    for (const i of ms) owner.set(i, entry);
    for (const c of n.children ?? []) walk(c, depth + 1);
  };
  walk(r.root, 0);
  const nameOf = (m: OcctMesh, i: number) => {
    const own = m.name?.trim();
    if (own && !GENERIC.test(own)) return own;
    const o = owner.get(i);
    if (o?.name) return o.count > 1 ? `${o.name} ${++o.k}` : o.name;
    return `${baseName(fileName)} ${i + 1}`;
  };
  r.meshes.forEach((m, i) => {
    const pos = m.attributes.position.array;
    const idx = m.index?.array;
    const soup = new Soup();
    if (idx) for (let t = 0; t + 2 < idx.length; t += 3) soup.tri(pos, idx[t], idx[t + 1], idx[t + 2]);
    else for (let t = 0; t + 2 < pos.length / 3; t += 3) soup.tri(pos, t, t + 1, t + 2);
    if (soup.triangles) parts.push({ name: nameOf(m, i), mesh: soup.mesh(), items: [] });
  });
  if (!parts.length) throw new Error('The file has no solid or surface geometry to tessellate');
  if (parts.length === 1 && /^\s*$|\s1$/.test(parts[0].name)) parts[0].name = baseName(fileName);
  return { units: 'mm', parts, warnings };
}
