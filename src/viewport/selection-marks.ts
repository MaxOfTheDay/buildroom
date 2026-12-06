/**
 * Selection marks (docs/design-system.md, viewport rule "Selection is marked, not only tinted"): corner brackets on
 * each selected copy's own box (its mesh bounds under its transform, so they turn with the copy) and the
 * selection's footprint on the plate. Lines only, in the selection colour, independent of the colour mode: the
 * tint is lost when the colour carries data (wall thickness, height), the marks are not.
 * Two draws of one geometry: depth-tested at full strength, and on top of everything at low opacity, so a copy
 * hidden behind another still shows where it is. The primary (last picked) copy is drawn brighter.
 */
import * as THREE from 'three/webgpu';
import type { Box } from '../core/model/bounds';
import { VP_SCENE, VP_STATE, type VpScheme } from './colors';

export interface MarkedCopy { local: Box; matrix: THREE.Matrix4; primary: boolean }

/** Bracket arm as a fraction of the box edge, kept between these lengths in mm. */
const ARM = 0.22, ARM_MIN = 1.5, ARM_MAX = 25;

export class SelectionMarks {
  readonly root = new THREE.Group();
  private geom = new THREE.BufferGeometry();
  private front: THREE.LineSegments;
  private behind: THREE.LineSegments;
  private foot: THREE.LineSegments;
  private scheme: VpScheme = 'dark';

  constructor() {
    this.root.name = 'selection-marks';
    this.front = new THREE.LineSegments(this.geom, new THREE.LineBasicMaterial({ vertexColors: true }));
    this.behind = new THREE.LineSegments(this.geom, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: VP_STATE.occludedOpacity, depthTest: false, depthWrite: false }));
    this.behind.renderOrder = 20;
    this.foot = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ transparent: true, opacity: VP_STATE.footprintOpacity, depthWrite: false }));
    for (const o of [this.front, this.behind, this.foot]) { o.frustumCulled = false; o.raycast = () => {}; this.root.add(o); }
    this.setScheme('dark');
  }

  setScheme(s: VpScheme) {
    this.scheme = s;
    (this.foot.material as THREE.LineBasicMaterial).color.set(VP_SCENE[s].selected);
  }

  /** Redraw for these copies (empty hides everything). Cheap: 48 vertices per copy. */
  update(copies: MarkedCopy[]) {
    const n = copies.length;
    this.root.visible = n > 0;
    if (!n) return;
    const pos = new Float32Array(n * 48 * 3), col = new Float32Array(n * 48 * 3);
    const strong = new THREE.Color(VP_SCENE[this.scheme].selected);
    const soft = strong.clone().lerp(new THREE.Color(VP_SCENE[this.scheme].bg), VP_STATE.secondaryDim);
    const corner = new THREE.Vector3(), end = new THREE.Vector3();
    const wmin = new THREE.Vector3(Infinity, Infinity, Infinity), wmax = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    let o = 0;
    for (const c of copies) {
      const { min, max } = c.local;
      const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
      const scale = new THREE.Vector3().setFromMatrixScale(c.matrix);
      const colour = c.primary ? strong : soft;
      for (let k = 0; k < 8; k++) {
        const p = [k & 1 ? max[0] : min[0], k & 2 ? max[1] : min[1], k & 4 ? max[2] : min[2]];
        corner.set(p[0], p[1], p[2]).applyMatrix4(c.matrix);
        wmin.min(corner); wmax.max(corner);
        for (let a = 0; a < 3; a++) {
          // arm length in world mm along this edge, pointing into the box
          const world = size[a] * scale.getComponent(a);
          const arm = Math.min(world / 2, Math.max(ARM_MIN, Math.min(ARM_MAX, world * ARM))) / Math.max(1e-9, scale.getComponent(a));
          const q = p.slice();
          q[a] += (k >> a) & 1 ? -arm : arm;
          end.set(q[0], q[1], q[2]).applyMatrix4(c.matrix);
          pos.set([corner.x, corner.y, corner.z, end.x, end.y, end.z], o * 3);
          for (let v = 0; v < 2; v++) col.set([colour.r, colour.g, colour.b], (o + v) * 3);
          o += 2;
        }
      }
    }
    // a new geometry per change: the renderer caches a geometry's attributes once it has drawn it
    this.geom.dispose();
    this.geom = new THREE.BufferGeometry();
    this.geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.front.geometry = this.behind.geometry = this.geom;
    // footprint: the whole selection's outline on the plate, where it lands
    const z = 0.1;
    this.foot.geometry.dispose();
    this.foot.geometry = new THREE.BufferGeometry();
    this.foot.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([wmin.x, wmin.y, z, wmax.x, wmin.y, z, wmax.x, wmin.y, z, wmax.x, wmax.y, z, wmax.x, wmax.y, z, wmin.x, wmax.y, z, wmin.x, wmax.y, z, wmin.x, wmin.y, z]), 3));
  }

  dispose() {
    this.geom.dispose();
    this.foot.geometry.dispose();
    for (const o of [this.front, this.behind, this.foot]) (o.material as THREE.Material).dispose();
  }
}
