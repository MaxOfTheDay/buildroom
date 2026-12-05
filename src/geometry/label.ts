/**
 * Engraved labels (serials, job ids): a single-stroke segment font extruded into thin bars,
 * placed on a part face and subtracted with manifold-3d. Runs in the geometry worker.
 *
 * Coordinates: the label frame has u along the text, v up the text, w out of the face.
 */
import { BufferAttribute, BufferGeometry, DoubleSide, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { manifold } from './cut';
import type { Mesh } from './mesh';
import type { Vec3 } from '../core/model/types';

// ---------------------------------------------------------------- segment font (cell 0.6 × 1)
const P = { TL: [0, 1], TM: [0.3, 1], TR: [0.6, 1], ML: [0, 0.5], MM: [0.3, 0.5], MR: [0.6, 0.5], BL: [0, 0], BM: [0.3, 0], BR: [0.6, 0] } as const;
type Pt = keyof typeof P;
const S: Record<string, [Pt, Pt]> = {
  T1: ['TL', 'TM'], T2: ['TM', 'TR'], R1: ['TR', 'MR'], R2: ['MR', 'BR'], B1: ['BL', 'BM'], B2: ['BM', 'BR'], L1: ['TL', 'ML'], L2: ['ML', 'BL'],
  M1: ['ML', 'MM'], M2: ['MM', 'MR'], U: ['TM', 'MM'], D: ['MM', 'BM'], DUL: ['TL', 'MM'], DUR: ['TR', 'MM'], DLL: ['MM', 'BL'], DLR: ['MM', 'BR'], VL: ['ML', 'BM'], VR: ['MR', 'BM'],
};
const O = 'T1 T2 R1 R2 B1 B2 L1 L2';
const GLYPHS: Record<string, string> = {
  0: `${O} DLL DUR`, 1: 'R1 R2', 2: 'T1 T2 R1 M1 M2 L2 B1 B2', 3: 'T1 T2 R1 R2 B1 B2 M2', 4: 'L1 M1 M2 R1 R2', 5: 'T1 T2 L1 M1 M2 R2 B1 B2',
  6: 'T1 T2 L1 L2 B1 B2 R2 M1 M2', 7: 'T1 T2 R1 R2', 8: `${O} M1 M2`, 9: 'T1 T2 L1 R1 R2 M1 M2 B1 B2',
  A: 'T1 T2 L1 L2 R1 R2 M1 M2', B: 'T1 T2 R1 R2 B1 B2 U D M2', C: 'T1 T2 L1 L2 B1 B2', D: 'T1 T2 R1 R2 B1 B2 U D', E: 'T1 T2 L1 L2 B1 B2 M1',
  F: 'T1 T2 L1 L2 M1', G: 'T1 T2 L1 L2 B1 B2 R2 M2', H: 'L1 L2 R1 R2 M1 M2', I: 'T1 T2 U D B1 B2', J: 'R1 R2 B1 B2 L2', K: 'L1 L2 M1 DUR DLR',
  L: 'L1 L2 B1 B2', M: 'L1 L2 R1 R2 DUL DUR', N: 'L1 L2 R1 R2 DUL DLR', O, P: 'T1 T2 L1 L2 R1 M1 M2', Q: `${O} DLR`, R: 'T1 T2 L1 L2 R1 M1 M2 DLR',
  S: 'T1 T2 L1 M1 M2 R2 B1 B2', T: 'T1 T2 U D', U: 'L1 L2 R1 R2 B1 B2', V: 'L1 R1 VL VR', W: 'L1 L2 R1 R2 DLL DLR', X: 'DUL DUR DLL DLR',
  Y: 'DUL DUR D', Z: 'T1 T2 DUR DLL B1 B2', '-': 'M1 M2', _: 'B1 B2', '/': 'DUR DLL', '+': 'M1 M2 U D', '=': 'M1 M2 B1 B2',
};
/** Characters the label font can draw (others become spaces). */
export const LABEL_CHARS = Object.keys(GLYPHS).join('');
const ADVANCE = 0.85; // per character, × height

/** Stroke segments of `text` in label units (height = 1), centred on the origin. */
export function textStrokes(text: string): [number, number, number, number][] {
  const chars = [...text.toUpperCase()];
  const width = chars.length ? chars.length * ADVANCE - (ADVANCE - 0.6) : 0;
  const out: [number, number, number, number][] = [];
  chars.forEach((ch, k) => {
    const g = GLYPHS[ch];
    if (!g) return;
    for (const s of g.split(' ')) {
      const [a, b] = S[s];
      const x0 = k * ADVANCE - width / 2;
      out.push([x0 + P[a][0], P[a][1] - 0.5, x0 + P[b][0], P[b][1] - 0.5]);
    }
  });
  return out;
}
export const textWidth = (text: string, height: number) => Math.max(0, [...text].length * ADVANCE - (ADVANCE - 0.6)) * height;

export type LabelFace = '+z' | '-z' | '+x' | '-x' | '+y' | '-y';
export interface LabelSpec { text: string; point: Vec3; normal: Vec3; height: number; depth: number }

/** Text direction (u) and up (v) for a face normal: on top/bottom faces text runs along X, on side faces it stays horizontal. */
function frame(n: Vec3): { u: Vec3; v: Vec3 } {
  if (Math.abs(n[2]) > 0.9) return { u: [n[2] > 0 ? 1 : -1, 0, 0], v: [0, 1, 0] };
  const u: Vec3 = [-n[1], n[0], 0];
  const l = Math.hypot(u[0], u[1]);
  return { u: [u[0] / l, u[1] / l, 0], v: [0, 0, 1] };
}

/**
 * Where a label goes on a face of the part (part coordinates): a ray from outside the bounding box
 * towards the face's centre, then nearby points if the centre is a hole. Undefined if nothing is hit.
 */
export function findLabelPoint(mesh: Mesh, face: LabelFace): { point: Vec3; normal: Vec3 } | undefined {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  g.setIndex(new BufferAttribute(mesh.indices, 1));
  const bvh = new MeshBVH(g, { indirect: true });
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const axis = { x: 0, y: 1, z: 2 }[face[1] as 'x' | 'y' | 'z'], sign = face[0] === '+' ? 1 : -1;
  const n: Vec3 = [0, 0, 0]; n[axis] = sign;
  const c = bb.getCenter(new Vector3()).toArray() as Vec3, size = bb.getSize(new Vector3()).toArray() as Vec3;
  const others = [0, 1, 2].filter((k) => k !== axis);
  for (const [fa, fb] of [[0, 0], [0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2], [0.3, 0.3], [-0.3, -0.3]]) {
    const o = [...c] as Vec3;
    o[others[0]] += fa * size[others[0]]; o[others[1]] += fb * size[others[1]];
    o[axis] = (sign > 0 ? bb.max : bb.min).getComponent(axis) + sign * 1;
    const hit = bvh.raycastFirst(new Ray(new Vector3(...o), new Vector3(...n).multiplyScalar(-1)), DoubleSide);
    if (hit) return { point: hit.point.toArray() as Vec3, normal: n };
  }
  return undefined;
}

/** The engraving tool body in part coordinates: bars from `depth` below the surface to 1 mm above it. */
export async function labelSolid(spec: LabelSpec, above = 1) {
  const { Manifold } = await manifold();
  const { u, v } = frame(spec.normal);
  const w = spec.normal, h = spec.height;
  const stroke = Math.max(0.15 * h, 0.5);
  const bars = textStrokes(spec.text).map(([x0, y0, x1, y1]) => {
    const len = Math.hypot(x1 - x0, y1 - y0) * h;
    const ang = Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI;
    // bar in the label frame: along u, centred on the segment, square-ended past the ends by half a stroke
    return Manifold.cube([len + stroke, stroke, spec.depth + above], true)
      .translate([0, 0, (above - spec.depth) / 2]).rotate([0, 0, ang])
      .translate([((x0 + x1) / 2) * h, ((y0 + y1) / 2) * h, 0]);
  });
  if (!bars.length) return undefined;
  const text = Manifold.union(bars);
  for (const b of bars) b.delete();
  // label frame → part coordinates (column-major 4×4)
  const p = spec.point;
  const placed = text.transform([u[0], u[1], u[2], 0, v[0], v[1], v[2], 0, w[0], w[1], w[2], 0, p[0], p[1], p[2], 1]);
  text.delete();
  return placed;
}

const toMesh = (g: { numProp: number; vertProperties: Float32Array; triVerts: Uint32Array }): Mesh => {
  const n = g.vertProperties.length / g.numProp;
  const positions = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) positions[i * 3 + k] = g.vertProperties[i * g.numProp + k];
  return { positions, indices: Uint32Array.from(g.triVerts) };
};

/** Mesh of the visible label (for the viewport): the bars from the surface down to the engraving depth, lifted a hair. */
export async function labelMesh(spec: LabelSpec): Promise<Mesh | undefined> {
  const s = await labelSolid({ ...spec, point: [spec.point[0] + spec.normal[0] * 0.05, spec.point[1] + spec.normal[1] * 0.05, spec.point[2] + spec.normal[2] * 0.05] }, 0);
  if (!s) return undefined;
  const m = toMesh(s.getMesh());
  s.delete();
  return m;
}

/** The part with the label engraved. */
export async function engrave(mesh: Mesh, spec: LabelSpec): Promise<Mesh> {
  const { Manifold, Mesh: MMesh } = await manifold();
  const input = new MMesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices });
  input.merge();
  const part = new Manifold(input);
  if (part.status() !== 'NoError') { part.delete(); throw new Error('The part is not a closed solid. Repair it before labelling.'); }
  const tool = await labelSolid(spec);
  if (!tool) { const m = toMesh(part.getMesh()); part.delete(); return m; }
  const cut = part.subtract(tool);
  const out = toMesh(cut.getMesh());
  part.delete(); tool.delete(); cut.delete();
  return out;
}
