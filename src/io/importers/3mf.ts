/**
 * 3MF reader (core spec + production-extension component paths). Runs in the geometry worker.
 * fflate for the zip; a small attribute scanner instead of DOMParser (not available in workers).
 * Each object referenced by a build item becomes one part; each item becomes one placed copy.
 */
import { unzipSync, strFromU8 } from 'fflate';
import type { Mesh } from '../../geometry/mesh';
import type { Units } from '../../core/model/types';

export interface ThreeMfObject { id: string; name?: string; mesh: Mesh }
export interface ThreeMfModel { unitScale: number; units: Units; objects: ThreeMfObject[]; items: { objectId: string; transform: number[] }[]; warnings: string[] }

const UNIT_MM: Record<string, number> = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
const UNIT_KIND: Record<string, Units> = { millimeter: 'mm', centimeter: 'cm', inch: 'in' };
const MODEL_REL = 'http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel';

const attrs = (tag: string): Record<string, string> => {
  const out: Record<string, string> = {};
  const re = /([\w:]+)\s*=\s*"([^"]*)"|([\w:]+)\s*=\s*'([^']*)'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tag))) out[m[1] ?? m[3]] = unescapeXml(m[2] ?? m[4]);
  return out;
};
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function unescapeXml(t: string) {
  return t.indexOf('&') < 0 ? t : t.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e] ?? m);
}
const local = (name: string) => name.replace(/^[\w]+:/, '');
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** 3MF "m00 m01 m02 m10 … m32" (row vectors) → column-major 4×4. */
export function parseTransform(s: string | undefined): number[] {
  if (!s) return IDENTITY.slice();
  const v = s.trim().split(/\s+/).map(Number);
  if (v.length !== 12 || v.some((x) => !Number.isFinite(x))) throw new Error(`Invalid transform "${s}"`);
  return [v[0], v[1], v[2], 0, v[3], v[4], v[5], 0, v[6], v[7], v[8], 0, v[9], v[10], v[11], 1];
}

const mul = (a: number[], b: number[]) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};

interface RawObject { id: string; name?: string; mesh?: Mesh; components: { objectId: string; path?: string; transform: number[] }[] }

function parseModelXml(xml: string): { unit: string; objects: Map<string, RawObject>; items: { objectId: string; path?: string; transform: number[] }[] } {
  const modelTag = /<(\w+:)?model\b[^>]*>/.exec(xml);
  const unit = (modelTag && attrs(modelTag[0]).unit) || 'millimeter';
  const objects = new Map<string, RawObject>();
  const objRe = /<(?:\w+:)?object\b([^>]*?)(\/>|>([\s\S]*?)<\/(?:\w+:)?object>)/g;
  let m: RegExpExecArray | null;
  while ((m = objRe.exec(xml))) {
    const a = attrs(m[1]);
    const body = m[3] ?? '';
    const obj: RawObject = { id: a.id, name: a.name, components: [] };
    if (/<(?:\w+:)?mesh\b/.test(body)) {
      const pos: number[] = [];
      const vRe = /<(?:\w+:)?vertex\b([^>]*)\/?>/g;
      let v: RegExpExecArray | null;
      while ((v = vRe.exec(body))) { const va = attrs(v[1]); pos.push(+va.x, +va.y, +va.z); }
      const idx: number[] = [];
      const tRe = /<(?:\w+:)?triangle\b([^>]*)\/?>/g;
      let t: RegExpExecArray | null;
      const nV = pos.length / 3;
      while ((t = tRe.exec(body))) {
        const ta = attrs(t[1]);
        const a1 = +ta.v1, a2 = +ta.v2, a3 = +ta.v3;
        if (!(a1 < nV && a2 < nV && a3 < nV && a1 >= 0 && a2 >= 0 && a3 >= 0)) throw new Error(`Object ${a.id}: triangle refers to a missing vertex`);
        idx.push(a1, a2, a3);
      }
      if (pos.some((x) => !Number.isFinite(x))) throw new Error(`Object ${a.id}: invalid vertex coordinates`);
      obj.mesh = { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
    }
    const cRe = /<(?:\w+:)?component\b([^>]*)\/?>/g;
    let c: RegExpExecArray | null;
    while ((c = cRe.exec(body))) {
      const ca = attrs(c[1]);
      const path = Object.entries(ca).find(([k]) => local(k) === 'path')?.[1];
      obj.components.push({ objectId: ca.objectid, path, transform: parseTransform(ca.transform) });
    }
    objects.set(a.id, obj);
  }
  const items: { objectId: string; path?: string; transform: number[] }[] = [];
  const build = /<(?:\w+:)?build\b[^>]*>([\s\S]*?)<\/(?:\w+:)?build>/.exec(xml);
  if (build) {
    const iRe = /<(?:\w+:)?item\b([^>]*)\/?>/g;
    let i: RegExpExecArray | null;
    while ((i = iRe.exec(build[1]))) {
      const ia = attrs(i[1]);
      const path = Object.entries(ia).find(([k]) => local(k) === 'path')?.[1];
      items.push({ objectId: ia.objectid, path, transform: parseTransform(ia.transform) });
    }
  }
  return { unit, objects, items };
}

export function read3mf(buf: ArrayBuffer): ThreeMfModel {
  const files = unzipSync(new Uint8Array(buf));
  const norm = (p: string) => p.replace(/^\//, '');
  const get = (p: string) => files[norm(p)] ?? Object.entries(files).find(([k]) => k.toLowerCase() === norm(p).toLowerCase())?.[1];
  let rootPath = '3D/3dmodel.model';
  const rels = get('_rels/.rels');
  if (rels) {
    const r = [...strFromU8(rels).matchAll(/<Relationship\b([^>]*)\/?>/g)].map((x) => attrs(x[1])).find((a) => a.Type === MODEL_REL);
    if (r?.Target) rootPath = r.Target;
  }
  const rootBytes = get(rootPath);
  if (!rootBytes) throw new Error('No 3D model found in the 3MF package');

  const models = new Map<string, ReturnType<typeof parseModelXml>>();
  const model = (path: string) => {
    let pm = models.get(norm(path));
    if (!pm) {
      const bytes = get(path);
      if (!bytes) throw new Error(`Missing model part ${path}`);
      pm = parseModelXml(strFromU8(bytes));
      models.set(norm(path), pm);
    }
    return pm;
  };
  const root = model(rootPath);
  const warnings: string[] = [];
  const unitScale = UNIT_MM[root.unit];
  if (!unitScale) throw new Error(`Unknown unit "${root.unit}"`);

  // Flatten an object (mesh + nested components) into one mesh in the object's own frame.
  const flatten = (path: string, id: string, depth: number): Mesh => {
    if (depth > 16) throw new Error('Components nested too deeply (cycle?)');
    const obj = model(path).objects.get(id);
    if (!obj) throw new Error(`Build refers to missing object ${id}`);
    const parts: Mesh[] = obj.mesh ? [obj.mesh] : [];
    for (const c of obj.components) {
      const sub = flatten(c.path ?? path, c.objectId, depth + 1);
      const p = new Float32Array(sub.positions.length);
      const t = c.transform;
      for (let i = 0; i < p.length; i += 3) {
        const x = sub.positions[i], y = sub.positions[i + 1], z = sub.positions[i + 2];
        p[i] = t[0] * x + t[4] * y + t[8] * z + t[12];
        p[i + 1] = t[1] * x + t[5] * y + t[9] * z + t[13];
        p[i + 2] = t[2] * x + t[6] * y + t[10] * z + t[14];
      }
      parts.push({ positions: p, indices: sub.indices });
    }
    const nP = parts.reduce((s, m) => s + m.positions.length, 0), nI = parts.reduce((s, m) => s + m.indices.length, 0);
    const positions = new Float32Array(nP), indices = new Uint32Array(nI);
    let po = 0, io = 0;
    for (const m of parts) {
      positions.set(m.positions, po);
      for (let i = 0; i < m.indices.length; i++) indices[io + i] = m.indices[i] + po / 3;
      po += m.positions.length; io += m.indices.length;
    }
    return { positions, indices };
  };

  const objects: ThreeMfObject[] = [];
  const seen = new Map<string, string>();
  const items: ThreeMfModel['items'] = [];
  for (const it of root.items) {
    const path = it.path ?? rootPath;
    const key = `${norm(path)}#${it.objectId}`;
    if (!seen.has(key)) {
      const mesh = flatten(path, it.objectId, 0);
      if (mesh.indices.length === 0) { warnings.push(`Object ${it.objectId} has no triangles and was skipped.`); continue; }
      if (unitScale !== 1) for (let i = 0; i < mesh.positions.length; i++) mesh.positions[i] *= unitScale;
      objects.push({ id: key, name: model(path).objects.get(it.objectId)?.name, mesh });
      seen.set(key, key);
    }
    const t = it.transform.slice();
    t[12] *= unitScale; t[13] *= unitScale; t[14] *= unitScale;
    items.push({ objectId: key, transform: t });
  }
  if (!items.length) throw new Error('The 3MF build has no items');
  return { unitScale, units: UNIT_KIND[root.unit] ?? 'unknown', objects, items, warnings };
}

/** Minimal 3MF writer for fixtures and tests (core spec only, millimetres unless `unit` given). */
const xmlEscape = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

export function write3mfXml(objects: { id: number; name: string; mesh?: Mesh; components?: { objectId: number; transform: number[] }[] }[], items: { objectId: number; transform?: number[] }[], unit = 'millimeter', metadata: Record<string, string> = {}): string {
  const tf = (m: number[]) => [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10], m[12], m[13], m[14]].map((v) => +v.toFixed(6)).join(' ');
  const out: string[] = [`<?xml version="1.0" encoding="UTF-8"?>\n<model unit="${unit}" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">`];
  for (const [k, v] of Object.entries(metadata)) out.push(`<metadata name="${xmlEscape(k)}">${xmlEscape(v)}</metadata>`);
  out.push('<resources>');
  for (const o of objects) {
    out.push(`<object id="${o.id}" name="${xmlEscape(o.name)}" type="model">`);
    if (o.mesh) {
      out.push('<mesh><vertices>');
      const p = o.mesh.positions;
      for (let i = 0; i < p.length; i += 3) out.push(`<vertex x="${+p[i].toFixed(5)}" y="${+p[i + 1].toFixed(5)}" z="${+p[i + 2].toFixed(5)}"/>`);
      out.push('</vertices><triangles>');
      const ix = o.mesh.indices;
      for (let i = 0; i < ix.length; i += 3) out.push(`<triangle v1="${ix[i]}" v2="${ix[i + 1]}" v3="${ix[i + 2]}"/>`);
      out.push('</triangles></mesh>');
    }
    if (o.components) { out.push('<components>'); for (const c of o.components) out.push(`<component objectid="${c.objectId}" transform="${tf(c.transform)}"/>`); out.push('</components>'); }
    out.push('</object>');
  }
  out.push('</resources>\n<build>');
  for (const it of items) out.push(`<item objectid="${it.objectId}"${it.transform ? ` transform="${tf(it.transform)}"` : ''}/>`);
  out.push('</build>\n</model>\n');
  return out.join('\n');
}

export const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>\n`;
export const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="${MODEL_REL}"/></Relationships>\n`;
