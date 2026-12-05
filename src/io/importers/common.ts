/**
 * Shared pieces for the importers: a triangle-soup builder, 4×4 helpers (column-major, like the scene model),
 * a small XML tree reader (workers have no DOMParser) and text helpers. Pure, worker-safe.
 */
import { weld, type Mesh } from '../../geometry/mesh';

/** A part as a reader returns it, before re-centring: mesh in millimetres, Z up. */
export interface RawPart {
  name: string;
  mesh: Mesh;
  /** Column-major transforms of copies the file placed on a plate (3MF items, AMF constellations). Empty = let the app place it. */
  items: number[][];
}

/** Collects triangles as a float soup, then welds into an indexed mesh. */
export class Soup {
  private buf = new Float32Array(1 << 12);
  private n = 0;
  get triangles() { return this.n / 9; }
  private grow(extra: number) {
    if (this.n + extra <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.n + extra) size *= 2;
    const b = new Float32Array(size);
    b.set(this.buf.subarray(0, this.n));
    this.buf = b;
  }
  /** Add triangle (a, b, c) from a flat xyz array, optionally transformed. */
  tri(p: ArrayLike<number>, a: number, b: number, c: number, m?: ArrayLike<number>) {
    this.grow(9);
    for (const v of [a, b, c]) {
      const x = p[v * 3], y = p[v * 3 + 1], z = p[v * 3 + 2];
      if (m) {
        this.buf[this.n++] = m[0] * x + m[4] * y + m[8] * z + m[12];
        this.buf[this.n++] = m[1] * x + m[5] * y + m[9] * z + m[13];
        this.buf[this.n++] = m[2] * x + m[6] * y + m[10] * z + m[14];
      } else { this.buf[this.n++] = x; this.buf[this.n++] = y; this.buf[this.n++] = z; }
    }
  }
  /** Fan-triangulate a polygon given as vertex indices. */
  polygon(p: ArrayLike<number>, idx: ArrayLike<number>, m?: ArrayLike<number>) {
    for (let k = 1; k + 1 < idx.length; k++) this.tri(p, idx[0], idx[k], idx[k + 1], m);
  }
  /** The triangle soup so far (a view, not a copy). */
  raw() { return this.buf.subarray(0, this.n); }
  /** Weld into an indexed mesh, scaled by `s` first (welding works at a fixed tolerance in mm). */
  mesh(s = 1): Mesh {
    const soup = this.buf.slice(0, this.n);
    for (let i = 0; i < soup.length; i++) { if (!Number.isFinite(soup[i])) throw new Error('The file has invalid vertex coordinates'); soup[i] *= s; }
    return weld(soup);
  }
}

/** Check vertex indices before using them, with a plain message. */
export function checkIndex(i: number, count: number, where: string) {
  if (!(i >= 0 && i < count) || !Number.isInteger(i)) throw new Error(`${where}: a face refers to a missing vertex`);
}

// ---------------------------------------------------------------- 4×4 (column-major)

export type M4 = number[];
export const IDENTITY: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export function mul(a: ArrayLike<number>, b: ArrayLike<number>): M4 {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
export const translate = (x: number, y: number, z: number): M4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
export const scale = (x: number, y = x, z = x): M4 => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
/** Rotation of `angle` radians about axis (x, y, z). */
export function axisAngle(x: number, y: number, z: number, angle: number): M4 {
  const l = Math.hypot(x, y, z) || 1;
  x /= l; y /= l; z /= l;
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  return [t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0, t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0, t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0, 0, 0, 0, 1];
}
/** Quaternion (x, y, z, w) → rotation. */
export function quat(x: number, y: number, z: number, w: number): M4 {
  return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1];
}
/** Y-up (glTF, Collada, VRML, X3D) → Z-up: (x, y, z) → (x, −z, y). */
export const Y_UP_TO_Z_UP: M4 = [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1];

/**
 * Formats whose unit is metres (glTF, X3D, VRML) are often written in millimetres by CAD tools.
 * Pick the scale that gives a plausible part: ×1000 unless that makes it bigger than 5 m.
 */
export function metresToMm(soups: Float32Array[], warnings: string[]): number {
  let ext = 0;
  for (const p of soups) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { const v = p[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    for (let k = 0; k < 3; k++) if (hi[k] - lo[k] > ext) ext = hi[k] - lo[k];
  }
  if (ext * 1000 > 5000) { warnings.push('The file says metres, but the part would be over 5 m, so its numbers were read as millimetres.'); return 1; }
  return 1000;
}

// ---------------------------------------------------------------- text + XML

export const decodeText = (buf: ArrayBuffer | Uint8Array) => new TextDecoder().decode(buf);
export const baseName = (f: string) => f.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');

/** Numbers in a whitespace/comma separated string, fast path for big arrays. */
export function numbers(s: string): Float64Array {
  const parts = s.split(/[\s,]+/);
  const out = new Float64Array(parts.length);
  let n = 0;
  for (const p of parts) if (p) out[n++] = +p;
  return out.subarray(0, n);
}

export interface XmlNode { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export function unescapeXml(t: string) {
  return t.indexOf('&') < 0 ? t : t.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e] ?? m);
}
function parseAttrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out[m[1]] = unescapeXml(m[2] ?? m[3]);
  return out;
}

/** A small, forgiving XML reader: elements, attributes and text (namespace prefixes dropped). */
export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<\/\s*([\w:.-]+)\s*>|<([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  const local = (n: string) => n.replace(/^[\w.-]+:/, '');
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2] !== undefined) {
      const name = local(m[2]);
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].name === name) { stack.length = i; break; }
    } else if (m[3] !== undefined) {
      const node: XmlNode = { name: local(m[3]), attrs: parseAttrs(m[4]), children: [], text: '' };
      top.children.push(node);
      if (!m[5]) stack.push(node);
    } else if (m[6] !== undefined && stack.length > 1) top.text += unescapeXml(m[6]);
  }
  return root;
}
export const child = (n: XmlNode, name: string) => n.children.find((c) => c.name === name);
export const childrenNamed = (n: XmlNode, name: string) => n.children.filter((c) => c.name === name);
export function* walk(n: XmlNode): Generator<XmlNode> { yield n; for (const c of n.children) yield* walk(c); }
export const findAll = (n: XmlNode, name: string) => [...walk(n)].filter((c) => c.name === name);
