import * as THREE from 'three/webgpu';
import type { SectionClip } from './parts';
import { VP } from './colors';

export type SectionAxis = 'x' | 'y' | 'z';
export const SECTION_AXES: SectionAxis[] = ['x', 'y', 'z'];
const K: Record<SectionAxis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };
export const AXIS_COLOR: Record<SectionAxis, string> = { x: VP.axisX, y: VP.axisY, z: VP.axisZ };

/** One plane per axis. `flip` hides the low side instead of the high side. */
export interface SectionPlane { on: boolean; pos: number; flip: boolean }
/** Cut away hides one side of each plane (several planes: a corner); slice keeps a band of `thickness` around each. */
export interface SectionSpec { axes: Record<SectionAxis, SectionPlane>; mode: 'cut' | 'slice'; thickness: number }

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
  // hide above pos (or below when flipped); with several planes only the corner where all of them hide is cut
  return { intersect: true, planes: on.map((a) => { const { pos, flip } = spec.axes[a]; return flip ? new THREE.Plane(unit(a, 1), -pos) : new THREE.Plane(unit(a, -1), pos); }) };
}

/** Translucent quads that show where each active plane is, sized to the parts plus a margin. Not clipped. */
export class SectionPlanes {
  readonly root = new THREE.Group();
  private quads = new Map<SectionAxis, THREE.Mesh>();

  update(spec: SectionSpec | undefined, box: THREE.Box3) {
    for (const a of SECTION_AXES) {
      const want = !!spec && spec.axes[a].on && !box.isEmpty();
      let q = this.quads.get(a);
      if (!want) { if (q) q.visible = false; continue; }
      if (!q) {
        const mat = new THREE.MeshBasicMaterial({ color: AXIS_COLOR[a], transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false });
        q = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
        const edge = new THREE.LineSegments(new THREE.EdgesGeometry(q.geometry), new THREE.LineBasicMaterial({ color: AXIS_COLOR[a], transparent: true, opacity: 0.6 }));
        q.add(edge);
        q.raycast = () => {};
        this.root.add(q);
        this.quads.set(a, q);
      }
      const size = box.getSize(new THREE.Vector3()).addScalar(20);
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

  dispose() {
    for (const q of this.quads.values()) { q.geometry.dispose(); (q.material as THREE.Material).dispose(); }
    this.quads.clear();
  }
}
