/**
 * glTF 2.0: binary .glb or .gltf JSON with embedded (data:) buffers or, inside a zip, sibling .bin files.
 * Every node with a mesh becomes one part with the node's world transform baked in (all triangle primitives
 * merged). glTF is Y-up in metres: turned to Z-up and millimetres (see `metresToMm` for files written in mm).
 * Compressed meshes (Draco, meshopt) are refused with a plain message.
 */
import { Soup, Y_UP_TO_Z_UP, baseName, checkIndex, decodeText, metresToMm, mul, quat, scale, translate, IDENTITY, type M4, type RawPart } from './common';
import type { Units } from '../../core/model/types';

interface Accessor { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean; sparse?: unknown }
interface BufferView { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }
interface Primitive { attributes: Record<string, number>; indices?: number; mode?: number; extensions?: Record<string, unknown> }
interface GltfNode { name?: string; mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }
interface Gltf {
  asset?: { version?: string };
  buffers?: { uri?: string; byteLength: number }[];
  bufferViews?: BufferView[];
  accessors?: Accessor[];
  meshes?: { name?: string; primitives: Primitive[] }[];
  nodes?: GltfNode[];
  scenes?: { nodes?: number[] }[];
  scene?: number;
  extensionsRequired?: string[];
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const COMPONENT_SIZE: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

export function readGltf(buf: ArrayBuffer, fileName: string, resolve?: (uri: string) => Uint8Array | undefined): { units: Units; parts: RawPart[]; warnings: string[] } {
  const dv = new DataView(buf);
  let json: Gltf;
  let glbBin: Uint8Array | undefined;
  if (buf.byteLength >= 12 && dv.getUint32(0, true) === 0x46546c67) {
    if (dv.getUint32(4, true) !== 2) throw new Error('Only glTF 2.0 is supported');
    let o = 12;
    json = {} as Gltf;
    while (o + 8 <= buf.byteLength) {
      const len = dv.getUint32(o, true), type = dv.getUint32(o + 4, true);
      const data = new Uint8Array(buf, o + 8, Math.min(len, buf.byteLength - o - 8));
      if (type === 0x4e4f534a) json = JSON.parse(decodeText(data)) as Gltf;
      else if (type === 0x004e4942) glbBin = data;
      o += 8 + len;
    }
  } else json = JSON.parse(decodeText(buf)) as Gltf;
  if (json.asset?.version && !json.asset.version.startsWith('2')) throw new Error('Only glTF 2.0 is supported');
  const compressed = (json.extensionsRequired ?? []).find((e) => /draco|meshopt/i.test(e));
  if (compressed) throw new Error(`Compressed glTF (${compressed}) isn't supported yet. Export it without mesh compression.`);

  const buffers = (json.buffers ?? []).map((b, i): Uint8Array => {
    if (b.uri === undefined) { if (!glbBin) throw new Error(`Buffer ${i} is missing`); return glbBin; }
    const m = /^data:[^,]*?(;base64)?,(.*)$/s.exec(b.uri);
    if (m) {
      if (!m[1]) return new TextEncoder().encode(decodeURIComponent(m[2]));
      const bin = atob(m[2]);
      const out = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
      return out;
    }
    const ext = resolve?.(b.uri);
    if (!ext) throw new Error(`The glTF refers to "${b.uri}", which is not included. Drop a .glb, or zip the .gltf with its files.`);
    return ext;
  });

  const accessor = (index: number): { get(i: number, c: number): number; count: number; size: number } => {
    const a = json.accessors?.[index];
    if (!a) throw new Error(`Accessor ${index} is missing`);
    if (a.sparse) throw new Error('Sparse glTF accessors are not supported');
    const size = COMPONENTS[a.type], cs = COMPONENT_SIZE[a.componentType];
    if (!size || !cs) throw new Error(`Unsupported glTF accessor type ${a.type}/${a.componentType}`);
    if (a.bufferView === undefined) return { get: () => 0, count: a.count, size };
    const bv = json.bufferViews![a.bufferView];
    const data = buffers[bv.buffer];
    const base = data.byteOffset + (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const stride = bv.byteStride || size * cs;
    if ((bv.byteOffset ?? 0) + (a.byteOffset ?? 0) + stride * (a.count - 1) + size * cs > data.byteLength) throw new Error('A glTF accessor runs past its buffer');
    const d = new DataView(data.buffer);
    const norm = a.normalized;
    const get = (i: number, c: number) => {
      const o = base + i * stride + c * cs;
      switch (a.componentType) {
        case 5126: return d.getFloat32(o, true);
        case 5125: return d.getUint32(o, true);
        case 5123: { const v = d.getUint16(o, true); return norm ? v / 65535 : v; }
        case 5122: { const v = d.getInt16(o, true); return norm ? Math.max(v / 32767, -1) : v; }
        case 5121: { const v = d.getUint8(o); return norm ? v / 255 : v; }
        default: { const v = d.getInt8(o); return norm ? Math.max(v / 127, -1) : v; }
      }
    };
    return { get, count: a.count, size };
  };

  const warnings: string[] = [];
  const found: { name: string; soup: Soup }[] = [];
  const meshWorld = (node: GltfNode): M4 => {
    if (node.matrix) return node.matrix.slice();
    const t = node.translation ?? [0, 0, 0], r = node.rotation ?? [0, 0, 0, 1], s = node.scale ?? [1, 1, 1];
    return mul(translate(t[0], t[1], t[2]), mul(quat(r[0], r[1], r[2], r[3]), scale(s[0], s[1], s[2])));
  };
  const visit = (ni: number, parent: M4, depth: number) => {
    const node = json.nodes?.[ni];
    if (!node || depth > 64) return;
    const world = mul(parent, meshWorld(node));
    if (node.mesh !== undefined) {
      const mesh = json.meshes?.[node.mesh];
      if (mesh) {
        const soup = new Soup();
        for (const prim of mesh.primitives) {
          if (prim.extensions && Object.keys(prim.extensions).some((e) => /draco|meshopt/i.test(e))) throw new Error('Compressed glTF meshes are not supported yet. Export it without mesh compression.');
          const mode = prim.mode ?? 4;
          if (mode < 4) continue; // points and lines
          if (prim.attributes.POSITION === undefined) continue;
          const pa = accessor(prim.attributes.POSITION);
          const pos = new Float64Array(pa.count * 3);
          for (let i = 0; i < pa.count; i++) for (let c = 0; c < 3; c++) pos[i * 3 + c] = pa.get(i, c);
          const ia = prim.indices !== undefined ? accessor(prim.indices) : undefined;
          const n = ia ? ia.count : pa.count;
          const idx = (i: number) => { const v = ia ? ia.get(i, 0) : i; checkIndex(v, pa.count, fileName); return v; };
          const m = mul(Y_UP_TO_Z_UP, world);
          if (mode === 4) for (let i = 0; i + 2 < n; i += 3) soup.tri(pos, idx(i), idx(i + 1), idx(i + 2), m);
          else if (mode === 5) for (let i = 0; i + 2 < n; i++) i % 2 ? soup.tri(pos, idx(i + 1), idx(i), idx(i + 2), m) : soup.tri(pos, idx(i), idx(i + 1), idx(i + 2), m);
          else if (mode === 6) for (let i = 1; i + 1 < n; i++) soup.tri(pos, idx(0), idx(i), idx(i + 1), m);
        }
        if (soup.triangles) found.push({ name: node.name || mesh.name || baseName(fileName), soup });
      }
    }
    for (const c of node.children ?? []) visit(c, world, depth + 1);
  };
  const scene = json.scenes?.[json.scene ?? 0];
  const roots = scene?.nodes ?? (json.nodes ?? []).map((_, i) => i).filter((i) => !(json.nodes ?? []).some((n) => n.children?.includes(i)));
  for (const r of roots) visit(r, IDENTITY, 0);
  if (!found.length && json.meshes?.length) warnings.push('The scene uses none of its meshes.');
  if (found.length === 1) found[0].name = baseName(fileName);
  const s = metresToMm(found.map((f) => f.soup.raw()), warnings);
  const parts: RawPart[] = found.map((f) => ({ name: f.name, mesh: f.soup.mesh(s), items: [] }));
  return { units: s === 1000 ? 'mm' : 'unknown', parts, warnings };
}
