import * as THREE from 'three/webgpu';
import type { SectionClip } from './parts';
import { VP } from './colors';

export type SectionAxis = 'x' | 'y' | 'z';
export const SECTION_AXES: SectionAxis[] = ['x', 'y', 'z'];
const K: Record<SectionAxis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };
export const AXIS_COLOR: Record<SectionAxis, string> = { x: VP.axisX, y: VP.axisY, z: VP.axisZ };

/** One plane per axis. `flip` hides the low side instead of the high side. */
export interface SectionPlane { on: boolean; pos: number; flip: boolean }
/**
 * How the active planes combine (docs/design-system.md, viewport rule 10):
 * - cut (default): every plane cuts, hiding its side; together they keep the box the planes enclose (section box);
 * - corner: only the corner where all planes' sides meet is removed (corner cut-away, 3 of 4 quadrants stay);
 * - slice: a band of `thickness` around one plane.
 */
export type SectionMode = 'cut' | 'corner' | 'slice';
export interface SectionSpec { axes: Record<SectionAxis, SectionPlane>; mode: SectionMode; thickness: number }

/** The probe outline is the Z plane's colour, faded: a pointer, not a cut. */
const PROBE_OPACITY = 0.5;

const unit = (a: SectionAxis, sign: number) => { const n = new THREE.Vector3(); n.setComponent(K[a], sign); return n; };

/** Clipping planes for a section (three.js keeps n·p + c ≥ 0). Undefined when no axis is on. */
export function sectionClip(spec: SectionSpec): SectionClip | undefined {
  const on = SECTION_AXES.filter((a) => spec.axes[a].on);
  if (!on.length) return undefined;
  if (spec.mode === 'slice') {
    const h = Math.max(0.05, spec.thickness / 2);
    // keep pos − h ≤ v ≤ pos + h on every axis: clipped where any plane clips
    return { intersect: false, planes: on.flatMap((a) => { const p = spec.axes[a].pos; return [new THREE.Plane(unit(a, 1), -(p - h)), new THREE.Plane(unit(a, -1), p + h)]; }) };
  }
  // each plane hides above pos (or below when flipped). Cut: a point is hidden when any plane hides it, so every
  // plane visibly cuts. Corner: hidden only where all of them hide it.
  return { intersect: spec.mode === 'corner', planes: on.map((a) => { const { pos, flip } = spec.axes[a]; return flip ? new THREE.Plane(unit(a, 1), -pos) : new THREE.Plane(unit(a, -1), pos); }) };
}

/** The box the planes are drawn in: the build volume, grown to hold every part (a copy may stick out). */
export function sectionFrame(volume: THREE.Box3, parts: THREE.Box3): THREE.Box3 {
  const f = volume.clone();
  if (!parts.isEmpty()) f.union(parts);
  return f;
}

/**
 * Where a plane's handle may sit, best first: on the frame's edges, so it stays on something the eye knows (the
 * volume outline) instead of floating past the parts. Z: the front-left upright first; X: the front bottom edge;
 * Y: the right bottom edge. Then the plane's other corners, points along its edges and its centre, so `reachableSpot` (handles.ts) can
 * move the handle to a corner that is on screen when the camera is close.
 */
const EDGE_STEPS = 24;
export function sectionHandleCandidates(a: SectionAxis, frame: THREE.Box3, pos: number): THREE.Vector3[] {
  const { min, max } = frame;
  const c = frame.getCenter(new THREE.Vector3());
  // the plane's 4 corners as (u, v) on the two other axes, preferred corner first
  const [u, v] = a === 'z' ? [0, 1] : a === 'x' ? [1, 2] : [0, 2];
  const lo = [min.getComponent(u), min.getComponent(v)], hi = [max.getComponent(u), max.getComponent(v)];
  const corners: [number, number][] = a === 'z' ? [[lo[0], lo[1]], [hi[0], lo[1]], [lo[0], hi[1]], [hi[0], hi[1]]]
    : a === 'x' ? [[lo[0], lo[1]], [hi[0], lo[1]], [lo[0], hi[1]], [hi[0], hi[1]]]
    : [[hi[0], lo[1]], [lo[0], lo[1]], [hi[0], hi[1]], [lo[0], hi[1]]];
  const at = (cu: number, cv: number) => { const p = c.clone(); p.setComponent(K[a], pos); p.setComponent(u, cu); p.setComponent(v, cv); return p; };
  const pts = corners.map(([cu, cv]) => at(cu, cv));
  // then along the outline's edges (preferred corner's edges first), so a close camera still finds the line
  const [c0, c1, c2, c3] = corners;
  for (const [p, q] of [[c0, c1], [c0, c2], [c1, c3], [c2, c3]]) {
    for (let k = 1; k < EDGE_STEPS; k++) { const t = k / EDGE_STEPS; pts.push(at(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t)); }
  }
  pts.push(at(c.getComponent(u), c.getComponent(v))); // last resort: the plane's centre
  return pts;
}

/**
 * Where each active plane is: a thin outline in the axis colour around the build volume's cross-section
 * (the volume grown to hold every part). An outline, not a filled sheet: a sheet in the axis colour covers the
 * build and reads as a selection (docs/design-system.md, viewport rules). Not clipped.
 */
export class SectionPlanes {
  readonly root = new THREE.Group();
  private quads = new Map<SectionAxis, THREE.LineSegments>();

  update(spec: SectionSpec | undefined, box: THREE.Box3) {
    for (const a of SECTION_AXES) {
      const want = !!spec && spec.axes[a].on && !box.isEmpty();
      let q = this.quads.get(a);
      if (!want) { if (q) q.visible = false; continue; }
      if (!q) {
        const g = new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1));
        q = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: AXIS_COLOR[a] }));
        q.raycast = () => {};
        this.root.add(q);
        this.quads.set(a, q);
      }
      const size = box.getSize(new THREE.Vector3());
      const c = box.getCenter(new THREE.Vector3());
      c.setComponent(K[a], spec!.axes[a].pos);
      q.position.copy(c);
      q.rotation.set(0, 0, 0);
      if (a === 'x') { q.rotation.y = Math.PI / 2; q.scale.set(size.z, size.y, 1); }
      else if (a === 'y') { q.rotation.x = Math.PI / 2; q.scale.set(size.x, size.z, 1); }
      else q.scale.set(size.x, size.y, 1);
      q.visible = true;
    }
  }

  private probe?: THREE.LineSegments;

  /** A faint Z outline at height `z` (a height pointed at elsewhere, such as the cross-section graph); undefined hides it. */
  updateProbe(z: number | undefined, box: THREE.Box3) {
    if (z === undefined || box.isEmpty()) { if (this.probe) this.probe.visible = false; return; }
    if (!this.probe) {
      const g = new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1));
      this.probe = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: AXIS_COLOR.z, transparent: true, opacity: PROBE_OPACITY }));
      this.probe.raycast = () => {};
      this.root.add(this.probe);
    }
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    this.probe.position.set(c.x, c.y, z);
    this.probe.scale.set(size.x, size.y, 1);
    this.probe.visible = true;
  }

  dispose() {
    for (const q of this.quads.values()) { q.geometry.dispose(); (q.material as THREE.Material).dispose(); }
    this.quads.clear();
    if (this.probe) { this.probe.geometry.dispose(); (this.probe.material as THREE.Material).dispose(); this.probe = undefined; }
  }
}
