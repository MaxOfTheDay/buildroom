/**
 * AMF (ISO/ASTM 52915), plain XML or zipped. One part per `<object>` (all its volumes), in the file's unit.
 * A `<constellation>` places copies (deltax/y/z, rx/ry/rz in degrees); without one the app places the parts.
 */
import { unzipSync } from 'fflate';
import { Soup, baseName, checkIndex, child, childrenNamed, decodeText, findAll, mul, parseXml, translate, axisAngle, IDENTITY, type M4, type RawPart, type XmlNode } from './common';
import type { Units } from '../../core/model/types';

const UNIT_MM: Record<string, number> = { millimeter: 1, millimetre: 1, inch: 25.4, feet: 304.8, foot: 304.8, meter: 1000, metre: 1000, micron: 0.001, micrometer: 0.001 };
// any declared unit is converted to mm; only inch is reported as such (the scale tool offers to undo it)
const UNIT_KIND: Record<string, Units> = { millimeter: 'mm', millimetre: 'mm', inch: 'in' };

export function readAmf(buf: ArrayBuffer, fileName: string): { units: Units; parts: RawPart[]; warnings: string[] } {
  let bytes = new Uint8Array(buf);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const files = Object.values(unzipSync(bytes));
    if (!files.length) throw new Error('The zipped AMF is empty');
    bytes = files[0];
  }
  const root = parseXml(decodeText(bytes));
  const amf = child(root, 'amf');
  if (!amf) throw new Error('Not an AMF file');
  const unit = (amf.attrs.unit ?? 'millimeter').toLowerCase();
  const s = UNIT_MM[unit];
  if (!s) throw new Error(`Unknown unit "${unit}"`);
  const warnings: string[] = [];

  const objects = new Map<string, RawPart>();
  for (const obj of childrenNamed(amf, 'object')) {
    const mesh = child(obj, 'mesh');
    if (!mesh) continue;
    const verts = findAll(child(mesh, 'vertices') ?? mesh, 'vertex');
    const pos = new Float64Array(verts.length * 3);
    verts.forEach((v, i) => {
      const c = child(v, 'coordinates');
      if (!c) throw new Error(`Object ${obj.attrs.id}: vertex without coordinates`);
      pos[i * 3] = +text(c, 'x') * s; pos[i * 3 + 1] = +text(c, 'y') * s; pos[i * 3 + 2] = +text(c, 'z') * s;
    });
    const soup = new Soup();
    for (const vol of childrenNamed(mesh, 'volume')) {
      for (const t of childrenNamed(vol, 'triangle')) {
        const a = +text(t, 'v1'), b = +text(t, 'v2'), c = +text(t, 'v3');
        for (const v of [a, b, c]) checkIndex(v, verts.length, `Object ${obj.attrs.id}`);
        soup.tri(pos, a, b, c);
      }
    }
    if (findAll(mesh, 'edge').length) warnings.push('Curved triangles (AMF edges) were read as flat triangles.');
    const name = findAll(obj, 'metadata').find((m) => m.attrs.type === 'name')?.text.trim();
    objects.set(obj.attrs.id, { name: name || `${baseName(fileName)} ${obj.attrs.id}`, mesh: soup.mesh(), items: [] });
  }
  if (objects.size === 1) { const [only] = objects.values(); if (only.name.endsWith(` ${[...objects.keys()][0]}`)) only.name = baseName(fileName); }

  // constellations: copies placed on the plate; nested constellations compose
  const constellations = new Map(childrenNamed(amf, 'constellation').map((c) => [c.attrs.id, c]));
  const place = (c: XmlNode, m: M4, depth: number) => {
    if (depth > 16) throw new Error('Constellations nested too deeply');
    for (const inst of childrenNamed(c, 'instance')) {
      const num = (n: string) => { const e = child(inst, n); return e ? +e.text : 0; };
      const deg = Math.PI / 180;
      const local = mul(translate(num('deltax') * s, num('deltay') * s, num('deltaz') * s),
        mul(axisAngle(0, 0, 1, num('rz') * deg), mul(axisAngle(0, 1, 0, num('ry') * deg), axisAngle(1, 0, 0, num('rx') * deg))));
      const world = mul(m, local);
      const id = inst.attrs.objectid;
      if (objects.has(id)) objects.get(id)!.items.push(world);
      else if (constellations.has(id)) place(constellations.get(id)!, world, depth + 1);
      else warnings.push(`A constellation refers to missing object ${id}.`);
    }
  };
  const used = new Set(childrenNamed(amf, 'constellation').flatMap((c) => childrenNamed(c, 'instance').map((i) => i.attrs.objectid)));
  for (const c of constellations.values()) if (!used.has(c.attrs.id)) place(c, IDENTITY, 0);
  return { units: UNIT_KIND[unit] ?? 'mm', parts: [...objects.values()], warnings };
}

const text = (n: XmlNode, name: string) => { const c = child(n, name); if (!c) throw new Error(`AMF ${n.name} has no ${name}`); return c.text.trim(); };
