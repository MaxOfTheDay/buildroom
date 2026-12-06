/**
 * Engraved labels (serials, job ids): a single-stroke segment font extruded into thin bars,
 * placed on a part face and subtracted with manifold-3d. Runs in the geometry worker.
 *
 * Coordinates: the label frame has u along the text, v up the text, w out of the face.
 */
import { Box3, DoubleSide, Ray, Vector3 } from 'three';
import { bvhOf } from './bvh';
import { manifold } from './cut';
import type { Mesh } from './mesh';
import type { Vec3 } from '../core/model/types';

import { textStrokes, textWidth, LABEL_CHARS } from './label-font';
export { textStrokes, textWidth, LABEL_CHARS };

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
  const bvh = bvhOf(mesh); // shared with wall thickness: not rebuilt per label
  const bb = bvh.getBoundingBox(new Box3());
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
