/**
 * What a pick tool is about to use, drawn on the part under the pointer (docs/design-system.md "Picking in the
 * view"): Lay flat fills the face that will go down, Label draws the label where a click would put it. One region
 * fill and one set of lines, both in the selection blue and placed with the copy's matrix; they sit in the parts'
 * clipping group, so the section view cuts them like the part, and they are never picked.
 */
import * as THREE from 'three/webgpu';
import { VP_SCENE, type VpScheme } from './colors';

/** Fill opacity: strong enough to read on any part shade, weak enough to keep the shading under it. */
const FILL = 0.55;

export class PickMarks {
  readonly root = new THREE.Group();
  private fill: THREE.Mesh;
  private lines: THREE.LineSegments;
  private fillMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: FILL, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  private lineMat = new THREE.LineBasicMaterial({ transparent: true, depthWrite: false });

  constructor(private invalidate: () => void) {
    this.root.name = 'pick-marks';
    this.fill = new THREE.Mesh(new THREE.BufferGeometry(), this.fillMat);
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), this.lineMat);
    for (const o of [this.fill, this.lines]) { o.matrixAutoUpdate = false; o.frustumCulled = false; o.visible = false; o.renderOrder = 9; o.raycast = () => {}; this.root.add(o); }
    this.setScheme('dark');
  }

  setScheme(s: VpScheme) {
    this.fillMat.color.set(VP_SCENE[s].selected);
    this.lineMat.color.set(VP_SCENE[s].selected);
    this.invalidate();
  }

  /** Fill these triangles of a mesh (its vertex buffer and full-detail index) at a copy's matrix; none hides it. */
  showRegion(mesh: { positions: Float32Array; index: Uint32Array } | undefined, triangles: Uint32Array | undefined, matrix?: ArrayLike<number>) {
    const g = this.fill.geometry;
    if (!mesh || !triangles?.length || !matrix) { if (this.fill.visible) { this.fill.visible = false; this.invalidate(); } return; }
    const idx = new Uint32Array(triangles.length * 3);
    for (let k = 0; k < triangles.length; k++) { const t = triangles[k] * 3; idx[k * 3] = mesh.index[t]; idx[k * 3 + 1] = mesh.index[t + 1]; idx[k * 3 + 2] = mesh.index[t + 2]; }
    // the part's own vertex buffer is shared, never copied (it can hold millions of vertices)
    const pos = g.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos || pos.array !== mesh.positions) g.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.fill.matrix.fromArray(Array.from(matrix));
    this.fill.matrixWorldNeedsUpdate = true;
    this.fill.visible = true;
    this.invalidate();
  }

  /** Line segments (pairs of points, part space) at a copy's matrix; none hides them. */
  showLines(segments: Float32Array | undefined, matrix?: ArrayLike<number>) {
    if (!segments?.length || !matrix) { if (this.lines.visible) { this.lines.visible = false; this.invalidate(); } return; }
    this.lines.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(segments, 3));
    this.lines.geometry = g;
    this.lines.matrix.fromArray(Array.from(matrix));
    this.lines.matrixWorldNeedsUpdate = true;
    this.lines.visible = true;
    this.invalidate();
  }

  clear() { this.showRegion(undefined, undefined); this.showLines(undefined); }

  /** Fill and lines currently shown (smoke tests). */
  shown() { return { region: this.fill.visible ? (this.fill.geometry.index?.count ?? 0) / 3 : 0, lines: this.lines.visible ? (this.lines.geometry.getAttribute('position')?.count ?? 0) / 2 : 0 }; }

  dispose() {
    this.fill.geometry.dispose();
    this.lines.geometry.dispose();
    this.fillMat.dispose();
    this.lineMat.dispose();
  }
}
