/**
 * What a part tool is defining, drawn in the view while its preview is on (docs/design-system.md "Picking in the
 * view", rule 3): Cut's plane (a faint sheet with an outline in the build axis's colour, brighter while its handle is
 * hovered or dragged) and the piece that goes as a faint ghost; Scale part's size before the change as thin boxes.
 * World space, outside the parts' clipping group (a section never hides what a tool is defining), never picked.
 */
import * as THREE from 'three/webgpu';
import { VP_SCENE, type VpScheme } from './colors';

/** Plane sheet opacity at rest and while its handle is hot; the ghost's fill. */
const SHEET = 0.1, SHEET_HOT = 0.22, GHOST = 0.16;

export class ToolMarks {
  readonly root = new THREE.Group();
  private sheetMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: SHEET, depthWrite: false, side: THREE.DoubleSide });
  private edgeMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false });
  private ghostMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: GHOST, depthWrite: false, side: THREE.DoubleSide });
  // over the part: a part that grows hides its old size inside itself
  private boxMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, depthTest: false });
  private sheet: THREE.Mesh;
  private edge: THREE.LineSegments;
  private boxLines: THREE.LineSegments;
  private ghostMesh?: THREE.InstancedMesh;
  private ghostKey?: { positions: Float32Array; index: Uint32Array; count: number };

  constructor(private invalidate: () => void) {
    this.root.name = 'tool-marks';
    const quad = new THREE.BufferGeometry();
    quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    this.sheet = new THREE.Mesh(quad, this.sheetMat);
    // the outline as 4 segments (WebGPU draws no LineLoop)
    const loop = new THREE.BufferGeometry();
    loop.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24), 3));
    this.edge = new THREE.LineSegments(loop, this.edgeMat);
    this.boxLines = new THREE.LineSegments(new THREE.BufferGeometry(), this.boxMat);
    for (const o of [this.sheet, this.edge, this.boxLines]) { o.frustumCulled = false; o.visible = false; o.renderOrder = 8; o.raycast = () => {}; this.root.add(o); }
    this.setScheme('dark');
  }

  setScheme(s: VpScheme) {
    this.ghostMat.color.set(VP_SCENE[s].edges);
    this.boxMat.color.set(VP_SCENE[s].plateEdge);
    this.invalidate();
  }

  /** A plane through four world corners (in order around it), in a colour; none hides it. */
  showPlane(corners: ArrayLike<number> | undefined, color?: string, hot = false) {
    if (!corners || corners.length < 12) { if (this.sheet.visible) { this.sheet.visible = this.edge.visible = false; this.invalidate(); } return; }
    const c = Array.from(corners).slice(0, 12);
    const seg = [0, 1, 1, 2, 2, 3, 3, 0].flatMap((k) => c.slice(k * 3, k * 3 + 3));
    for (const [o, v] of [[this.sheet, c], [this.edge, seg]] as const) {
      const a = o.geometry.getAttribute('position') as THREE.BufferAttribute;
      (a.array as Float32Array).set(v);
      a.needsUpdate = true;
      o.geometry.computeBoundingSphere();
      o.visible = true;
    }
    if (color) { this.sheetMat.color.set(color); this.edgeMat.color.set(color); }
    this.sheetMat.opacity = hot ? SHEET_HOT : SHEET;
    this.edgeMat.opacity = hot ? 1 : 0.9;
    this.invalidate();
  }

  /**
   * A faint ghost of a mesh (its vertex buffer and full-detail index, shared, never copied) at each matrix; none
   * hides it. Cut draws the piece that goes, so you see what you cut off.
   */
  showGhost(mesh: { positions: Float32Array; index: Uint32Array } | undefined, matrices: ArrayLike<number>[] = []) {
    if (!mesh || !matrices.length) { if (this.ghostMesh?.visible) { this.ghostMesh.visible = false; this.invalidate(); } return; }
    const k = this.ghostKey;
    if (!this.ghostMesh || !k || k.positions !== mesh.positions || k.index !== mesh.index || k.count < matrices.length) {
      this.dropGhost();
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
      g.setIndex(new THREE.BufferAttribute(mesh.index, 1));
      this.ghostMesh = new THREE.InstancedMesh(g, this.ghostMat, matrices.length);
      this.ghostMesh.frustumCulled = false;
      this.ghostMesh.renderOrder = 7;
      this.ghostMesh.raycast = () => {};
      this.root.add(this.ghostMesh);
      this.ghostKey = { positions: mesh.positions, index: mesh.index, count: matrices.length };
    }
    const m = new THREE.Matrix4();
    matrices.forEach((a, i) => this.ghostMesh!.setMatrixAt(i, m.fromArray(Array.from(a))));
    this.ghostMesh.count = matrices.length;
    this.ghostMesh.instanceMatrix.needsUpdate = true;
    this.ghostMesh.visible = true;
    this.invalidate();
  }

  /** Thin world-space boxes (Scale part: each copy's size before the change); none hides them. */
  showBoxes(boxes: { min: ArrayLike<number>; max: ArrayLike<number> }[] | undefined) {
    if (!boxes?.length) { if (this.boxLines.visible) { this.boxLines.visible = false; this.invalidate(); } return; }
    const out = new Float32Array(boxes.length * 24 * 3);
    let o = 0;
    for (const b of boxes) {
      const c = (i: number) => [i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]];
      for (const [p, q] of BOX_EDGES) { out.set(c(p), o); out.set(c(q), o + 3); o += 6; }
    }
    this.boxLines.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(out, 3));
    this.boxLines.geometry = g;
    this.boxLines.visible = true;
    this.invalidate();
  }

  clear() { this.showPlane(undefined); this.showGhost(undefined); this.showBoxes(undefined); }

  /** What is drawn now (smoke tests). */
  shown() { return { plane: this.sheet.visible, hot: this.sheet.visible && this.sheetMat.opacity === SHEET_HOT, ghost: this.ghostMesh?.visible ? this.ghostMesh.count : 0, boxes: this.boxLines.visible ? (this.boxLines.geometry.getAttribute('position')?.count ?? 0) / 24 : 0 }; }

  private dropGhost() {
    if (!this.ghostMesh) return;
    this.root.remove(this.ghostMesh);
    this.ghostMesh.geometry.dispose();
    this.ghostMesh.dispose();
    this.ghostMesh = undefined;
    this.ghostKey = undefined;
  }

  dispose() {
    this.dropGhost();
    for (const o of [this.sheet, this.edge, this.boxLines]) o.geometry.dispose();
    for (const m of [this.sheetMat, this.edgeMat, this.ghostMat, this.boxMat]) m.dispose();
  }
}

/** The 12 edges of a box, as corner pairs (bit 0 = x max, bit 1 = y max, bit 2 = z max). */
const BOX_EDGES: [number, number][] = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
