/**
 * Collada (.dae): geometries placed by the visual scene (matrix/translate/rotate/scale, nested nodes,
 * instance_node). One part per placed geometry, world transform baked in. The file's `<unit meter>` and
 * `<up_axis>` are applied, so parts arrive in millimetres, Z up.
 */
import { Soup, Y_UP_TO_Z_UP, axisAngle, baseName, checkIndex, child, childrenNamed, decodeText, findAll, mul, numbers, parseXml, scale, translate, walk, IDENTITY, type M4, type RawPart, type XmlNode } from './common';
import type { Units } from '../../core/model/types';

const X_UP_TO_Z_UP: M4 = [0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1]; // (x, y, z) → (y, z, x)

export function readDae(buf: ArrayBuffer, fileName: string): { units: Units; parts: RawPart[]; warnings: string[] } {
  const root = parseXml(decodeText(buf));
  const doc = child(root, 'COLLADA');
  if (!doc) throw new Error('Not a Collada file');
  const warnings: string[] = [];
  const asset = child(doc, 'asset');
  const metre = +(asset && child(asset, 'unit')?.attrs.meter || 1);
  const up = (asset && child(asset, 'up_axis')?.text.trim()) || 'Y_UP';
  const base = mul(up === 'Z_UP' ? IDENTITY : up === 'X_UP' ? X_UP_TO_Z_UP : Y_UP_TO_Z_UP, scale(metre * 1000));

  // ids by element kind: exporters reuse one id for a geometry and its effect, so a plain id map picks the wrong one
  const ids = new Map<string, Map<string, XmlNode>>();
  for (const n of walk(doc)) if (n.attrs.id) { let m = ids.get(n.name); if (!m) ids.set(n.name, (m = new Map())); if (!m.has(n.attrs.id)) m.set(n.attrs.id, n); }
  const ref = (url: string | undefined, kind: string) => (url ? ids.get(kind)?.get(url.replace(/^#/, '')) : undefined);

  const addGeometry = (g: XmlNode, m: M4, soup: Soup) => {
    const mesh = child(g, 'mesh');
    if (!mesh) return;
    const vertices = child(mesh, 'vertices');
    const posInput = vertices && childrenNamed(vertices, 'input').find((i) => i.attrs.semantic === 'POSITION');
    const src = ref(posInput?.attrs.source, 'source');
    const arr = src && child(src, 'float_array');
    if (!arr) throw new Error(`Geometry ${g.attrs.id}: no positions`);
    const acc = findAll(src, 'accessor')[0];
    const stride = +(acc?.attrs.stride ?? 3);
    const raw = numbers(arr.text);
    const count = Math.floor(raw.length / stride);
    const pos = new Float64Array(count * 3);
    for (let i = 0; i < count; i++) { pos[i * 3] = raw[i * stride]; pos[i * 3 + 1] = raw[i * stride + 1]; pos[i * 3 + 2] = raw[i * stride + 2]; }
    for (const prim of mesh.children) {
      if (!['triangles', 'polylist', 'polygons', 'trifans', 'tristrips'].includes(prim.name)) continue;
      const inputs = childrenNamed(prim, 'input');
      const vIn = inputs.find((i) => i.attrs.semantic === 'VERTEX');
      if (!vIn) continue;
      const offset = +(vIn.attrs.offset ?? 0);
      const width = Math.max(...inputs.map((i) => +(i.attrs.offset ?? 0))) + 1;
      const vi = (p: Float64Array, k: number) => { const v = p[k * width + offset]; checkIndex(v, count, fileName); return v; };
      const ps = childrenNamed(prim, 'p').map((p) => numbers(p.text));
      if (prim.name === 'triangles') for (const p of ps) for (let k = 0; k + 2 < p.length / width; k += 3) soup.tri(pos, vi(p, k), vi(p, k + 1), vi(p, k + 2), m);
      else if (prim.name === 'polylist') {
        const vc = numbers(child(prim, 'vcount')?.text ?? '');
        const p = ps[0] ?? new Float64Array();
        let k = 0;
        for (const n of vc) { soup.polygon(pos, Array.from({ length: n }, (_, j) => vi(p, k + j)), m); k += n; }
      } else if (prim.name === 'polygons' || prim.name === 'trifans') for (const p of ps) soup.polygon(pos, Array.from({ length: p.length / width }, (_, j) => vi(p, j)), m);
      else for (const p of ps) for (let k = 0; k + 2 < p.length / width; k++) k % 2 ? soup.tri(pos, vi(p, k + 1), vi(p, k), vi(p, k + 2), m) : soup.tri(pos, vi(p, k), vi(p, k + 1), vi(p, k + 2), m);
    }
  };

  const found: { name: string; soup: Soup }[] = [];
  const nodeMatrix = (n: XmlNode): M4 => {
    let m = IDENTITY;
    for (const c of n.children) {
      const v = numbers(c.text);
      if (c.name === 'matrix' && v.length === 16) m = mul(m, [v[0], v[4], v[8], v[12], v[1], v[5], v[9], v[13], v[2], v[6], v[10], v[14], v[3], v[7], v[11], v[15]]);
      else if (c.name === 'translate') m = mul(m, translate(v[0], v[1], v[2]));
      else if (c.name === 'rotate') m = mul(m, axisAngle(v[0], v[1], v[2], (v[3] * Math.PI) / 180));
      else if (c.name === 'scale') m = mul(m, scale(v[0], v[1], v[2]));
    }
    return m;
  };
  const visit = (n: XmlNode, parent: M4, depth: number) => {
    if (depth > 64) return;
    const m = mul(parent, nodeMatrix(n));
    for (const ig of childrenNamed(n, 'instance_geometry')) {
      const g = ref(ig.attrs.url, 'geometry');
      if (!g) { warnings.push(`Missing geometry ${ig.attrs.url}.`); continue; }
      const soup = new Soup();
      addGeometry(g, m, soup);
      if (soup.triangles) found.push({ name: n.attrs.name || g.attrs.name || g.attrs.id || baseName(fileName), soup });
    }
    for (const inode of childrenNamed(n, 'instance_node')) { const t = ref(inode.attrs.url, 'node'); if (t) visit(t, m, depth + 1); }
    for (const c of childrenNamed(n, 'node')) visit(c, m, depth + 1);
  };
  const sceneRef = child(doc, 'scene') && child(child(doc, 'scene')!, 'instance_visual_scene');
  const scene = ref(sceneRef?.attrs.url, 'visual_scene') ?? findAll(doc, 'visual_scene')[0];
  if (scene) for (const n of childrenNamed(scene, 'node')) visit(n, base, 0);
  else for (const g of findAll(doc, 'geometry')) { const soup = new Soup(); addGeometry(g, base, soup); if (soup.triangles) found.push({ name: g.attrs.name || g.attrs.id, soup }); }
  if (found.length === 1) found[0].name = baseName(fileName);
  return { units: 'mm', parts: found.map((f) => ({ name: f.name, mesh: f.soup.mesh(), items: [] })), warnings };
}
