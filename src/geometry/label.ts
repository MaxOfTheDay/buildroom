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

import { strokeWidth, textStrokes, textWidth, LABEL_CHARS } from './label-font';
import { labelFrame, labelSurface, type LabelSurface, type SurfaceProbe } from './label-surface';
export { textStrokes, textWidth, LABEL_CHARS };

export type LabelFace = '+z' | '-z' | '+x' | '-x' | '+y' | '-y';
/**
 * A label in part coordinates: centre point on the surface, the normal it was placed with (a face normal or a side's
 * axis; the label averages it over its footprint), text height, engraving depth, turn about the normal in degrees,
 * and `flat` to lay it on the tangent plane instead of wrapping it onto the surface.
 */
export interface LabelSpec { text: string; point: Vec3; normal: Vec3; height: number; depth: number; rotation?: number; flat?: boolean; raised?: boolean }

/** The surface along a ray, from the part's BVH (worker). */
export function meshProbe(mesh: Mesh): SurfaceProbe {
  const bvh = bvhOf(mesh);
  const ray = new Ray();
  return (o, d) => {
    ray.origin.set(o[0], o[1], o[2]); ray.direction.set(d[0], d[1], d[2]);
    const hit = bvh.raycastFirst(ray, DoubleSide);
    return hit?.face ? { distance: hit.distance, normal: hit.face.normal.toArray() } : undefined;
  };
}

/** The surface under a label on a stored mesh, sampled finely enough to engrave from (≤ 0.5 mm). */
export function labelSurfaceOn(mesh: Mesh, spec: LabelSpec): LabelSurface {
  return labelSurface(meshProbe(mesh), spec.text, spec.height, spec.point, spec.normal, { spacing: Math.min(0.5, spec.height / 8), rotation: spec.rotation, flat: spec.flat });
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
  // rays from that side, nearest the middle first; the first that meets a face turned that way wins, else any hit
  // (a hook or a ring seen from above has a hole where the middle ray goes)
  const N = 9, rays: [number, number][] = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) rays.push([(i / (N - 1) - 0.5) * 0.9, (j / (N - 1) - 0.5) * 0.9]);
  rays.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
  let any: Vec3 | undefined;
  for (const [fa, fb] of rays) {
    const o = [...c] as Vec3;
    o[others[0]] += fa * size[others[0]]; o[others[1]] += fb * size[others[1]];
    o[axis] = (sign > 0 ? bb.max : bb.min).getComponent(axis) + sign * 1;
    const hit = bvh.raycastFirst(new Ray(new Vector3(...o), new Vector3(...n).multiplyScalar(-1)), DoubleSide);
    if (!hit) continue;
    if (hit.face && hit.face.normal.getComponent(axis) * sign > 0.7) return { point: hit.point.toArray() as Vec3, normal: n };
    any ??= hit.point.toArray() as Vec3;
  }
  return any && { point: any, normal: n };
}

/** How far a raised label reaches into the part, so it is one solid with it on curved surfaces too (mm). */
const RAISED_SINK = 0.2;

/**
 * The engraving tool body in part coordinates (or, `raised`, the text added on top): the strokes as bars from `depth` below the surface to `above` mm over
 * it, built flat in the label frame, refined and wrapped onto the surface (`labelSurfaceOn`), so the depth is the same
 * under every point of the text on curved parts too.
 */
export async function labelSolid(mesh: Mesh, spec: LabelSpec, above = 1, surface = labelSurfaceOn(mesh, spec)) {
  const { Manifold } = await manifold();
  const h = spec.height;
  const stroke = strokeWidth(h);
  const bars = textStrokes(spec.text).map(([x0, y0, x1, y1]) => {
    const len = Math.hypot(x1 - x0, y1 - y0) * h;
    const ang = Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI;
    // bar in the label frame: along u, centred on the segment, square-ended past the ends by half a stroke
    // raised: from just under the surface (so it bonds across the samples) to `depth` above it
    const lo = spec.raised ? RAISED_SINK : spec.depth, hi = spec.raised ? spec.depth : above;
    return Manifold.cube([len + stroke, stroke, lo + hi], true)
      .translate([0, 0, (hi - lo) / 2]).rotate([0, 0, ang])
      .translate([((x0 + x1) / 2) * h, ((y0 + y1) / 2) * h, 0]);
  });
  if (!bars.length) return undefined;
  const text = Manifold.union(bars);
  for (const b of bars) b.delete();
  // fine enough to follow the surface between its samples; flat labels need no extra vertices
  const fine = spec.flat ? text : text.refineToLength(Math.max(0.3, h / 10));
  const { n } = surface;
  const placed = fine.warp((p) => {
    const s = surface.at(p[0], p[1]);
    p[0] = s[0] + n[0] * p[2]; p[1] = s[1] + n[1] * p[2]; p[2] = s[2] + n[2] * p[2];
  });
  if (fine !== text) fine.delete();
  text.delete();
  return placed;
}

/**
 * Where a label of this text and height lies best on a mesh seen along `view` (part space, from the eye into the
 * part): rays across the part's outline as seen from there, each hit scored by how squarely it faces the eye, how
 * close it is to the middle, whether the label fits there (no edge, no tight bend) and whether there is room
 * around it (a broad face rather than a stub or a rim). Undefined if nothing is hit.
 */
export function suggestLabelSpot(mesh: Mesh, view: Vec3, text: string, height: number, avoid: { point: Vec3; r: number }[] = []): { point: Vec3; normal: Vec3 } | undefined {
  const reach = Math.hypot(textWidth(text, height), height) / 2;
  const bvh = bvhOf(mesh);
  const probe = meshProbe(mesh);
  const bb = bvh.getBoundingBox(new Box3());
  const c = bb.getCenter(new Vector3());
  const r = bb.getSize(new Vector3()).length() / 2;
  const d = new Vector3(...view).normalize();
  const { u, v } = labelFrame(d.toArray().map((x) => -x));
  let best: { point: Vec3; normal: Vec3; score: number } | undefined;
  const N = 9;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const a = ((i / (N - 1)) * 2 - 1) * 0.8, b = ((j / (N - 1)) * 2 - 1) * 0.8;
    const o = c.clone().addScaledVector(new Vector3(...u), a * r).addScaledVector(new Vector3(...v), b * r).addScaledVector(d, -2 * r);
    const hit = bvh.raycastFirst(new Ray(o, d), DoubleSide);
    if (!hit?.face) continue;
    const normal = hit.face.normal.toArray() as Vec3;
    const facing = -d.dot(hit.face.normal);
    if (facing <= 0.2) continue;
    const point = hit.point.toArray() as Vec3;
    // the copy's other labels: a spot whose label would overlap one is the last resort
    // (on a part too small for both, the farthest from them)
    const gap = Math.min(Infinity, ...avoid.map((o) => Math.hypot(point[0] - o.point[0], point[1] - o.point[1], point[2] - o.point[2]) - o.r - reach));
    if (gap < 0) { const score = -6 + 0.5 * facing + gap / reach; if (!best || score > best.score) best = { point, normal, score }; continue; }
    const s = labelSurface(probe, text, height, point, normal, { spacing: height / 2, maxColumns: 24 });
    // a label that crosses an edge only wins where nothing fits (a thin hook, a wire): somewhere beats nothing
    if (s.fit === 'edge') { const score = -3 + 0.5 * facing - 0.3 * Math.hypot(a, b); if (!best || score > best.score) best = { point, normal, score }; continue; }
    // room around it: a spot where the label would also fit at twice the size is a broad face, not a stub or a rim
    const room = s.fit === 'ok' && labelSurface(probe, `${text}${text}`, height * 2, point, normal, { spacing: height, maxColumns: 24 }).fit === 'ok';
    const score = (s.fit === 'ok' ? 2 : 0) + (room ? 1 : 0) + 0.5 * facing - 0.3 * Math.hypot(a, b);
    if (!best || score > best.score) best = { point, normal, score };
  }
  return best && { point: best.point, normal: best.normal };
}

const toMesh = (g: { numProp: number; vertProperties: Float32Array; triVerts: Uint32Array }): Mesh => {
  const n = g.vertProperties.length / g.numProp;
  const positions = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) positions[i * 3 + k] = g.vertProperties[i * g.numProp + k];
  return { positions, indices: Uint32Array.from(g.triVerts) };
};

/** Mesh of the visible label (for the viewport): the engraving's shape on the surface, its top a hair above it. */
export async function labelMesh(mesh: Mesh, spec: LabelSpec): Promise<Mesh | undefined> {
  const s = await labelSolid(mesh, spec, 0.05);
  if (!s) return undefined;
  const m = toMesh(s.getMesh());
  s.delete();
  return m;
}

/** The part with the label engraved (or added, when raised). */
export const engrave = (mesh: Mesh, spec: LabelSpec): Promise<Mesh> => engraveAll(mesh, [spec]);

/** The part with every label engraved or added; each label lies on the part's own surface, as placed. */
export async function engraveAll(mesh: Mesh, specs: LabelSpec[]): Promise<Mesh> {
  const { Manifold, Mesh: MMesh } = await manifold();
  const input = new MMesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices });
  input.merge();
  let part = new Manifold(input);
  if (part.status() !== 'NoError') { part.delete(); throw new Error('The part is not a closed solid. Repair it before labelling.'); }
  for (const spec of specs) {
    const tool = await labelSolid(mesh, spec);
    if (!tool) continue;
    const next = spec.raised ? part.add(tool) : part.subtract(tool);
    part.delete(); tool.delete();
    part = next;
  }
  const out = toMesh(part.getMesh());
  part.delete();
  return out;
}

/**
 * Wall behind a label spot: how far it is from the surface point straight in (against the normal) to the next
 * surface, i.e. the part's thickness under the label's middle (mm). Infinity when nothing is behind it.
 */
export function wallUnder(mesh: Mesh, point: Vec3, normal: Vec3): number {
  const n = new Vector3(...normal).normalize();
  const o = new Vector3(...point).addScaledVector(n, -0.01);
  const hit = bvhOf(mesh).raycastFirst(new Ray(o, n.clone().negate()), DoubleSide);
  return hit ? hit.distance + 0.01 : Infinity;
}
