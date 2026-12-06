/**
 * Section view: the real cut faces, from the worker's slicer (src/geometry/section-faces.ts).
 *
 * The back-face caps in parts.ts fill a cut instantly but only where there is material behind the plane to look into:
 * a slice (two planes, nothing behind) showed hollow rings, and open meshes or overlapping copies showed holes. These
 * faces are the exact outlines on each plane, filled flat with the same screen-space hatch as the caps, so where both
 * draw they look the same and the faces cover the caps' gaps.
 *
 * One group per plane, clipped by the other planes (only the part of the face that is still in view): in Cut away and
 * Slice where any other plane hides, in Corner cut-away where any other plane keeps. Faces are asked for again when the
 * planes or a drawn copy change; the newest request wins and older answers are dropped. While the planes move, the
 * old faces hide until the new ones arrive (the caps still fill the cut in Solid).
 */
import * as THREE from 'three/webgpu';
import { float, fract, mix, screenCoordinate, step, vec3 } from 'three/tsl';
import type { FaceItem, FacePlane, PlaneFaces } from '../geometry/section-faces';
import { VP } from './colors';

/** Section hatch, shared with the caps: the drafting convention for cut material, the same density at any zoom. */
export const CAP_HATCH = { period: 9, line: 0.25, fill: VP.capFill, ink: VP.capInk };
export function hatchColor() {
  const line = step(1 - CAP_HATCH.line, fract(screenCoordinate.x.add(screenCoordinate.y).div(CAP_HATCH.period)));
  return vec3(mix(float(CAP_HATCH.fill), float(CAP_HATCH.ink), line));
}

export interface SectionPlanesSpec { planes: THREE.Plane[]; intersect: boolean }
export type FaceCompute = (items: FaceItem[], planes: FacePlane[]) => Promise<PlaneFaces[]>;

let FACE_MATERIAL: THREE.MeshBasicNodeMaterial | undefined;
function faceMaterial() {
  if (FACE_MATERIAL) return FACE_MATERIAL;
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  m.colorNode = hatchColor();
  // a hair in front of the caps behind it and of the part's own rim, never in front of a surface that is really nearer
  m.polygonOffset = true;
  m.polygonOffsetFactor = -1;
  m.polygonOffsetUnits = -1;
  return (FACE_MATERIAL = m);
}

const planeKey = (p: THREE.Plane) => `${p.normal.x},${p.normal.y},${p.normal.z},${p.constant}`;

/** A cheap fingerprint of the drawn copies: mesh ids and matrices. */
export function itemsKey(items: FaceItem[]): string {
  let h = 2166136261 >>> 0;
  const f = new Float32Array(1), u = new Uint32Array(f.buffer);
  for (const it of items) {
    for (let i = 0; i < it.meshId.length; i++) h = Math.imul(h ^ it.meshId.charCodeAt(i), 16777619);
    for (let i = 0; i < 16; i++) { f[0] = it.matrix[i]; h = Math.imul(h ^ u[0], 16777619); }
  }
  return `${items.length}:${h >>> 0}`;
}

export class CutFaces {
  readonly root = new THREE.Group();
  private groups: { group: THREE.ClippingGroup; mesh: THREE.Mesh }[] = [];
  private planesKey = '';
  private wantKey = '';
  private shownKey = '';
  private running = false;
  private queued?: { key: string; items: FaceItem[]; planes: FacePlane[] };
  /** Triangles drawn now (benchmarks, smoke checks). */
  triangles = 0;

  constructor(private invalidate: () => void, private compute: FaceCompute) {
    this.root.name = 'cut-faces';
  }

  /**
   * Keep the faces in step with the section and the drawn copies. `visible` false hides them (no section, or a look
   * that shows the inside anyway).
   */
  update(clip: SectionPlanesSpec | undefined, items: () => FaceItem[], visible: boolean) {
    if (!clip || !clip.planes.length || !visible) {
      if (this.root.visible) { this.root.visible = false; this.invalidate(); }
      return;
    }
    if (!this.root.visible) { this.root.visible = true; this.invalidate(); }
    const list = items();
    const pk = clip.planes.map(planeKey).join('|') + (clip.intersect ? '∩' : '∪');
    const key = `${pk}#${itemsKey(list)}`;
    if (key === this.wantKey) return;
    this.wantKey = key;
    if (pk !== this.planesKey) {
      this.planesKey = pk;
      this.setClipping(clip);
      for (const g of this.groups) g.mesh.visible = false; // the old faces are on the old planes
      this.invalidate();
    }
    this.request({ key, items: list, planes: clip.planes.map((p) => ({ n: [p.normal.x, p.normal.y, p.normal.z], c: p.constant })) });
  }

  /** Whether the faces on screen answer the current section and copies (smoke checks). */
  get ready() { return this.shownKey === this.wantKey && this.root.visible; }

  private setClipping(clip: SectionPlanesSpec) {
    while (this.groups.length < clip.planes.length) {
      const group = new THREE.ClippingGroup();
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), faceMaterial());
      mesh.raycast = () => {};
      mesh.frustumCulled = false;
      mesh.visible = false;
      group.add(mesh);
      this.root.add(group);
      this.groups.push({ group, mesh });
    }
    while (this.groups.length > clip.planes.length) {
      const g = this.groups.pop()!;
      g.mesh.geometry.dispose();
      this.root.remove(g.group);
    }
    this.groups.forEach(({ group }, k) => {
      const others = clip.planes.filter((_, j) => j !== k);
      // Cut away / Slice: the face shows where no other plane hides. Corner: where every other plane hides, so it is
      // clipped where any of them keeps (its plane turned round).
      group.clippingPlanes = clip.intersect ? others.map((p) => p.clone().negate()) : others.map((p) => p.clone());
      group.clipIntersection = false;
      group.enabled = others.length > 0;
    });
  }

  private request(r: { key: string; items: FaceItem[]; planes: FacePlane[] }) {
    if (this.running) { this.queued = r; return; }
    this.running = true;
    this.compute(r.items, r.planes).then((faces) => {
      if (r.key === this.wantKey) this.show(faces, r.key);
    }, (err: unknown) => {
      console.warn('Section faces failed', err);
    }).finally(() => {
      this.running = false;
      const q = this.queued;
      this.queued = undefined;
      if (q && q.key === this.wantKey) this.request(q);
    });
  }

  private show(faces: PlaneFaces[], key: string) {
    let tris = 0;
    faces.forEach((f, k) => {
      const g = this.groups[k];
      if (!g) return;
      g.mesh.geometry.dispose();
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(f.triangles, 3));
      g.mesh.geometry = geo;
      g.mesh.visible = f.triangles.length > 0;
      tris += f.triangles.length / 9;
    });
    this.triangles = tris;
    this.shownKey = key;
    this.invalidate();
  }

  dispose() {
    for (const g of this.groups) g.mesh.geometry.dispose();
    this.groups = [];
    this.root.clear();
  }
}
