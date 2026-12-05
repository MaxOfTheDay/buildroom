/**
 * X3D (XML encoding) and VRML97 (.wrl). Both read into the same small scene graph, then one walk:
 * Transform/Group/Switch/LOD nesting, DEF/USE reuse, and the mesh geometry nodes (IndexedFaceSet,
 * IndexedTriangleSet, TriangleSet, indexed strip/fan sets). One part per top-level node of the scene.
 * Both are Y-up in metres: turned to Z-up and millimetres (see `metresToMm`).
 * Primitives (Box, Sphere, …), Inline files and PROTOs are skipped with a warning.
 */
import { Soup, Y_UP_TO_Z_UP, axisAngle, baseName, checkIndex, child, decodeText, metresToMm, mul, numbers, parseXml, scale, translate, IDENTITY, type M4, type RawPart, type XmlNode } from './common';
import type { Units } from '../../core/model/types';

interface SgNode { type: string; def?: string; use?: string; fields: Record<string, string>; kids: SgNode[] }
type Result = { units: Units; parts: RawPart[]; warnings: string[] };

export function readX3d(buf: ArrayBuffer, fileName: string): Result {
  const root = parseXml(decodeText(buf));
  const x3d = child(root, 'X3D');
  const scene = x3d && child(x3d, 'Scene');
  if (!scene) throw new Error('Not an X3D file (no Scene)');
  const conv = (n: XmlNode): SgNode => {
    const { DEF, USE, ...fields } = n.attrs;
    return { type: n.name, def: DEF, use: USE, fields, kids: n.children.map(conv) };
  };
  return fromGraph(scene.children.map(conv), fileName);
}

export function readVrml(buf: ArrayBuffer, fileName: string): Result {
  const text = decodeText(buf);
  if (!/^#VRML V2\.0/.test(text)) throw new Error(/^#VRML V1/.test(text) ? 'VRML 1.0 is not supported; save as VRML 2.0 (VRML97)' : 'Not a VRML 2.0 file');
  const tokens = tokenize(text);
  let k = 0;
  const warnings: string[] = [];
  const peek = () => tokens[k], next = () => tokens[k++];
  const isNum = (t: string | undefined) => t !== undefined && /^[-+.\d]/.test(t);
  const skipBlock = () => { // skip a balanced [ ] or { } group
    let depth = 0;
    do { const t = next(); if (t === '[' || t === '{') depth++; else if (t === ']' || t === '}') depth--; } while (depth > 0 && k < tokens.length);
  };
  const startsNode = (i: number) => tokens[i] === 'DEF' || tokens[i] === 'USE' || tokens[i + 1] === '{';
  const parseNode = (): SgNode | undefined => {
    const t = next();
    if (t === 'DEF') { const name = next(); const n = parseNode(); if (n) n.def = name; return n; }
    if (t === 'USE') return { type: '', use: next(), fields: {}, kids: [] };
    if (t === 'NULL') return undefined;
    const node: SgNode = { type: t, fields: {}, kids: [] };
    if (next() !== '{') throw new Error(`VRML: expected { after ${t}`);
    while (k < tokens.length && peek() !== '}') {
      const field = next();
      if (field === 'ROUTE') { k += 3; continue; }
      if (peek() === 'IS') { k += 2; continue; }
      if (peek() === '[') {
        next();
        const vals: string[] = [];
        while (k < tokens.length && peek() !== ']') {
          if (startsNode(k)) { const c = parseNode(); if (c) node.kids.push(c); } else vals.push(next());
        }
        next();
        if (vals.length) node.fields[field] = vals.join(' ');
      } else if (startsNode(k) || peek() === 'NULL') {
        const c = parseNode(); if (c) node.kids.push(c);
      } else {
        const vals: string[] = [];
        // a value is numbers, a bool or one string
        if (isNum(peek())) while (isNum(peek())) vals.push(next());
        else vals.push(next());
        node.fields[field] = vals.join(' ');
      }
    }
    next();
    return node;
  };
  const top: SgNode[] = [];
  while (k < tokens.length) {
    const t = peek();
    if (t === 'PROTO' || t === 'EXTERNPROTO') { next(); next(); skipBlock(); if (t === 'PROTO') skipBlock(); else if (peek()?.startsWith('"')) next(); warnings.push('PROTO definitions are not supported; their instances were skipped.'); continue; }
    if (t === 'ROUTE') { k += 4; continue; }
    if (startsNode(k)) { const n = parseNode(); if (n) top.push(n); } else next();
  }
  const r = fromGraph(top, fileName);
  r.warnings.unshift(...new Set(warnings));
  return r;
}

function tokenize(text: string): string[] {
  const out: string[] = [];
  const re = /"(?:[^"\\]|\\.)*"|#[^\n]*|[{}[\]]|[^\s,{}[\]"#]+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) if (m[0][0] !== '#') out.push(m[0]);
  return out;
}

const GEOMETRY = new Set(['IndexedFaceSet', 'IndexedTriangleSet', 'TriangleSet', 'IndexedTriangleStripSet', 'IndexedTriangleFanSet', 'TriangleStripSet', 'TriangleFanSet']);
const PRIMITIVES = new Set(['Box', 'Sphere', 'Cylinder', 'Cone', 'Extrusion', 'ElevationGrid', 'Text']);

function fromGraph(top: SgNode[], fileName: string): Result {
  const warnings = new Set<string>();
  const defs = new Map<string, SgNode>();
  const collect = (n: SgNode) => { if (n.def) defs.set(n.def, n); n.kids.forEach(collect); };
  top.forEach(collect);
  const resolve = (n: SgNode) => (n.use ? defs.get(n.use) : n);
  const f = (n: SgNode, name: string) => numbers(n.fields[name] ?? '');

  const transformOf = (n: SgNode): M4 => {
    const t = f(n, 'translation'), r = f(n, 'rotation'), s = f(n, 'scale'), c = f(n, 'center');
    let m = IDENTITY;
    if (t.length >= 3) m = mul(m, translate(t[0], t[1], t[2]));
    if (c.length >= 3) m = mul(m, translate(c[0], c[1], c[2]));
    if (r.length >= 4 && r[3]) m = mul(m, axisAngle(r[0], r[1], r[2], r[3]));
    if (s.length >= 3) m = mul(m, scale(s[0], s[1], s[2]));
    if (c.length >= 3) m = mul(m, translate(-c[0], -c[1], -c[2]));
    return m;
  };

  const addGeometry = (g: SgNode, m: M4, soup: Soup) => {
    const coord = g.kids.map(resolve).find((k) => k?.type === 'Coordinate');
    if (!coord) return;
    const pos = f(coord, 'point');
    const nv = pos.length / 3;
    const ccw = (g.fields.ccw ?? 'TRUE').toLowerCase() !== 'false';
    const tri = (a: number, b: number, c: number) => {
      for (const v of [a, b, c]) checkIndex(v, nv, fileName);
      if (ccw) soup.tri(pos, a, b, c, m); else soup.tri(pos, a, c, b, m);
    };
    const runs = (idx: Float64Array) => { const out: number[][] = []; let cur: number[] = []; for (const v of idx) { if (v < 0) { if (cur.length) out.push(cur); cur = []; } else cur.push(v); } if (cur.length) out.push(cur); return out; };
    const strips = (list: number[][]) => { for (const s of list) for (let i = 0; i + 2 < s.length; i++) i % 2 ? tri(s[i + 1], s[i], s[i + 2]) : tri(s[i], s[i + 1], s[i + 2]); };
    const fans = (list: number[][]) => { for (const s of list) for (let i = 1; i + 1 < s.length; i++) tri(s[0], s[i], s[i + 1]); };
    const counts = (cs: Float64Array) => { const out: number[][] = []; let o = 0; for (const c of cs) { out.push(Array.from({ length: c }, (_, j) => o + j)); o += c; } return out; };
    switch (g.type) {
      case 'IndexedFaceSet': fans(runs(f(g, 'coordIndex'))); break;
      case 'IndexedTriangleSet': { const ix = f(g, 'index'); for (let i = 0; i + 2 < ix.length; i += 3) tri(ix[i], ix[i + 1], ix[i + 2]); break; }
      case 'TriangleSet': for (let i = 0; i + 2 < nv; i += 3) tri(i, i + 1, i + 2); break;
      case 'IndexedTriangleStripSet': strips(runs(f(g, 'index'))); break;
      case 'IndexedTriangleFanSet': fans(runs(f(g, 'index'))); break;
      case 'TriangleStripSet': strips(counts(f(g, 'stripCount'))); break;
      case 'TriangleFanSet': fans(counts(f(g, 'fanCount'))); break;
    }
  };

  const visit = (raw: SgNode, m: M4, soup: Soup, depth: number) => {
    const n = resolve(raw);
    if (!n || depth > 64) return;
    if (n.type === 'Inline') { warnings.add('Inline files are not loaded; zip them as separate models instead.'); return; }
    if (n.type === 'ProtoInstance') { warnings.add('PROTO instances were skipped.'); return; }
    if (PRIMITIVES.has(n.type)) { warnings.add(`${n.type} shapes were skipped (only mesh geometry is read).`); return; }
    if (GEOMETRY.has(n.type)) { addGeometry(n, m, soup); return; }
    const local = n.type === 'Transform' ? mul(m, transformOf(n)) : m;
    let kids = n.kids;
    if (n.type === 'Switch') { const w = +(n.fields.whichChoice ?? n.fields.whichChild ?? -1); kids = w >= 0 && kids[w] ? [kids[w]] : []; }
    if (n.type === 'LOD') kids = kids.slice(0, 1);
    if (n.type === 'Appearance' || n.type === 'Coordinate') return;
    for (const c of kids) visit(c, local, soup, depth + 1);
  };

  // one part per top-level node; a single top-level group is split by its children
  let roots = top.filter((n) => !['WorldInfo', 'NavigationInfo', 'Viewpoint', 'Background', 'DirectionalLight', 'PointLight', 'SpotLight', 'meta', 'head'].includes(n.type));
  let base = mul(Y_UP_TO_Z_UP, IDENTITY);
  if (roots.length === 1 && ['Transform', 'Group'].includes(roots[0].type) && roots[0].kids.length > 1) {
    if (roots[0].type === 'Transform') base = mul(base, transformOf(roots[0]));
    roots = roots[0].kids;
  }
  const found: { name: string; soup: Soup }[] = [];
  roots.forEach((r, i) => {
    const soup = new Soup();
    visit(r, base, soup, 0);
    if (soup.triangles) found.push({ name: resolve(r)?.def ?? r.def ?? `${baseName(fileName)} ${i + 1}`, soup });
  });
  if (found.length === 1) found[0].name = baseName(fileName);
  const w = [...warnings];
  const s = metresToMm(found.map((x) => x.soup.raw()), w);
  return { units: s === 1000 ? 'mm' : 'unknown', parts: found.map((x) => ({ name: x.name, mesh: x.soup.mesh(s), items: [] })), warnings: w };
}
