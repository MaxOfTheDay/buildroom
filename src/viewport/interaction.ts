/**
 * Selection (click, Shift+click, Shift+drag box) and the transform gizmo.
 * A gizmo drag is a live preview (viewport only); releasing commits one command.
 */
import * as THREE from 'three/webgpu';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import type { Id } from '../core/model/types';
import { scene, select, run } from '../core/model/store';
import { meshes } from '../geometry/client';
import { instanceBounds, unionBox } from '../core/model/bounds';
import type { Viewport } from './viewport';
import type { bindViewport } from './bind';
import { VP } from './colors';
import { isEditStage } from '../core/stages/stages';

/**
 * What a drag on the selection does: nothing (select only, no gizmo), move or rotate.
 * Scale is not a gizmo mode: scaling means the part (Scale part), per-copy scale is numeric only.
 */
export type GizmoMode = 'select' | 'translate' | 'rotate';
const COMMAND: Record<Exclude<GizmoMode, 'select'>, string> = { translate: 'instances.move', rotate: 'instances.rotate' };

export class Interaction {
  readonly gizmo: TransformControls;
  private pivot = new THREE.Object3D();
  private start?: { pivot: THREE.Matrix4; inst: Map<Id, THREE.Matrix4> };
  private down?: { x: number; y: number; shift: boolean; box: boolean };
  private boxEl: HTMLDivElement;
  private raycaster = new THREE.Raycaster();
  private unsub: () => void;
  mode: GizmoMode = 'select';
  private listeners = new Set<() => void>();

  constructor(private vp: Viewport, private binding: ReturnType<typeof bindViewport>) {
    const dom = vp.renderer.domElement;
    vp.scene.add(this.pivot);
    this.gizmo = new TransformControls(vp.camera, dom);
    this.gizmo.setSize(0.9);
    const helper = this.gizmo.getHelper();
    vp.overlay.add(helper);
    this.gizmo.addEventListener('change', () => vp.invalidate());
    this.gizmo.addEventListener('dragging-changed', (e) => { vp.controls.enabled = !(e as unknown as { value: boolean }).value; });
    this.gizmo.addEventListener('mouseDown', () => this.beginDrag());
    this.gizmo.addEventListener('objectChange', () => this.preview());
    this.gizmo.addEventListener('mouseUp', () => void this.commit());

    this.boxEl = document.createElement('div');
    Object.assign(this.boxEl.style, { position: 'absolute', border: `1px solid ${VP.selected}`, background: `${VP.selected}1f`, pointerEvents: 'none', display: 'none' });
    vp.container.append(this.boxEl);
    dom.addEventListener('pointerdown', this.onDown);
    dom.addEventListener('pointermove', this.onMove);
    dom.addEventListener('pointerup', this.onUp);
    dom.addEventListener('dblclick', this.onDoubleClick);

    let prevSel: Id[] | undefined, prevBuild: unknown, prevStage: unknown;
    this.unsub = scene.subscribe((s) => {
      if (s.selection === prevSel && s.build === prevBuild && s.stage === prevStage) return;
      prevSel = s.selection; prevBuild = s.build; prevStage = s.stage;
      if (!this.start) this.placePivot();
    });
    this.placePivot();
  }

  onChange(fn: () => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  setMode(m: GizmoMode) {
    this.mode = m;
    if (m !== 'select') this.gizmo.setMode(m);
    this.placePivot();
    for (const fn of this.listeners) fn();
  }

  dispose() {
    this.unsub();
    const dom = this.vp.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onDown);
    dom.removeEventListener('pointermove', this.onMove);
    dom.removeEventListener('pointerup', this.onUp);
    dom.removeEventListener('dblclick', this.onDoubleClick);
    this.gizmo.detach();
    this.gizmo.dispose();
    this.boxEl.remove();
  }

  /** World box of the current selection (for F = frame); every copy when nothing is selected. */
  selectionBox(): THREE.Box3 { return this.boxOf(scene.getState().selection); }
  /** World box of every copy in the build. */
  allBox(): THREE.Box3 { return this.boxOf([]); }

  private boxOf(sel: Id[]): THREE.Box3 {
    const s = scene.getState();
    const ids = sel.length ? sel : Object.keys(s.build.instances);
    const boxes = ids.map((id) => { const i = s.build.instances[id]; return i && instanceBounds(meshes.info(s.build.parts[i.partId]?.meshId), i.transform); }).filter((b) => !!b);
    const u = unionBox(boxes);
    return u ? new THREE.Box3(new THREE.Vector3(...u.min), new THREE.Vector3(...u.max)) : new THREE.Box3();
  }

  /** Pivot: the single instance's own origin (part bottom-centre), else the selection box's bottom-centre. */
  private placePivot() {
    const s = scene.getState();
    // review stages show the selection but offer no gizmo
    const ids = isEditStage(s.stage) && this.mode !== 'select' ? s.selection.filter((id) => s.build.instances[id] && !s.build.instances[id].locked) : [];
    if (!ids.length) { this.gizmo.detach(); this.vp.invalidate(); return; }
    if (ids.length === 1) {
      new THREE.Matrix4().fromArray(Array.from(s.build.instances[ids[0]].transform)).decompose(this.pivot.position, this.pivot.quaternion, this.pivot.scale);
    } else {
      const b = this.selectionBox();
      const c = b.getCenter(new THREE.Vector3());
      this.pivot.position.set(c.x, c.y, b.min.z);
      this.pivot.quaternion.identity();
      this.pivot.scale.set(1, 1, 1);
    }
    this.pivot.updateMatrixWorld(true);
    this.gizmo.attach(this.pivot);
    this.vp.invalidate();
  }

  private beginDrag() {
    const s = scene.getState();
    this.pivot.updateMatrixWorld(true);
    const inst = new Map<Id, THREE.Matrix4>();
    for (const id of s.selection) { const i = s.build.instances[id]; if (i && !i.locked) inst.set(id, new THREE.Matrix4().fromArray(Array.from(i.transform))); }
    this.start = { pivot: this.pivot.matrix.clone(), inst };
    this.vp.beginInteraction();
  }

  private current(): Map<Id, THREE.Matrix4> {
    const out = new Map<Id, THREE.Matrix4>();
    if (!this.start) return out;
    this.pivot.updateMatrix();
    const delta = this.pivot.matrix.clone().multiply(this.start.pivot.clone().invert());
    for (const [id, m] of this.start.inst) out.set(id, delta.clone().multiply(m));
    return out;
  }

  private preview() { if (this.start) this.binding.setPreview(this.current()); }

  private async commit() {
    if (!this.start) return;
    const next = this.current();
    const moved = [...next].some(([id, m]) => !m.equals(this.start!.inst.get(id)!));
    this.start = undefined;
    this.vp.endInteraction();
    if (moved) {
      const transforms: Record<Id, number[]> = {};
      for (const [id, m] of next) transforms[id] = m.elements.slice();
      if (this.mode !== 'select') await run(COMMAND[this.mode], { transforms });
    }
    this.binding.setPreview(undefined);
    this.placePivot();
  }

  // ---------------------------------------------------------------- picking
  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 || this.gizmo.dragging || (this.gizmo as unknown as { axis: string | null }).axis) return;
    // Shift+drag draws a selection box that adds; with a CAD mouse preset a plain left drag draws one too
    this.down = { x: e.clientX, y: e.clientY, shift: e.shiftKey, box: e.shiftKey || !this.vp.leftOrbits };
    if (this.down.box) this.vp.controls.enabled = false;
  };

  private onMove = (e: PointerEvent) => {
    if (!this.down?.box) return;
    const r = this.vp.container.getBoundingClientRect();
    const x0 = Math.min(this.down.x, e.clientX) - r.left, y0 = Math.min(this.down.y, e.clientY) - r.top;
    Object.assign(this.boxEl.style, { display: 'block', left: `${x0}px`, top: `${y0}px`, width: `${Math.abs(e.clientX - this.down.x)}px`, height: `${Math.abs(e.clientY - this.down.y)}px` });
  };

  private onUp = (e: PointerEvent) => {
    const d = this.down;
    this.down = undefined;
    this.boxEl.style.display = 'none';
    if (!d) return;
    if (d.box) this.vp.controls.enabled = true;
    const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y);
    if (d.box && moved > 4) { this.boxSelect(d.x, d.y, e.clientX, e.clientY, d.shift); return; }
    if (moved > 4) return; // that was an orbit
    const hit = this.pick(e.clientX, e.clientY);
    const sel = scene.getState().selection;
    if (d.shift) select(hit ? (sel.includes(hit) ? sel.filter((s) => s !== hit) : [...sel, hit]) : sel);
    else select(hit ? [hit] : []);
  };

  /** Double-click focuses: on a copy, select it and frame it; on empty space, frame every copy. */
  private onDoubleClick = (e: MouseEvent) => {
    if (e.button !== 0 || e.shiftKey || this.gizmo.dragging) return;
    const hit = this.pick(e.clientX, e.clientY);
    if (hit) { select([hit]); this.vp.frameBox(this.boxOf([hit])); }
    else this.vp.frameBox(this.allBox());
  };

  pick(clientX: number, clientY: number): Id | undefined {
    const r = this.vp.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.vp.camera);
    // what is drawn is what is picked: instances are tested against their current LOD level
    const hits = this.raycaster.intersectObjects(this.vp.parts.root.children, false);
    for (const h of hits) {
      if (h.instanceId === undefined || this.vp.parts.isClipped(h.point)) continue;
      const id = this.vp.parts.idFor(h.object, h.instanceId);
      if (id) return id;
    }
    return undefined;
  }

  private boxSelect(x0: number, y0: number, x1: number, y1: number, add: boolean) {
    const r = this.vp.renderer.domElement.getBoundingClientRect();
    const [ax, bx] = [Math.min(x0, x1) - r.left, Math.max(x0, x1) - r.left], [ay, by] = [Math.min(y0, y1) - r.top, Math.max(y0, y1) - r.top];
    const s = scene.getState();
    const v = new THREE.Vector3();
    const ids = Object.values(s.build.instances).filter((i) => {
      const b = instanceBounds(meshes.info(s.build.parts[i.partId]?.meshId), i.transform);
      if (!b) return false;
      v.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2).project(this.vp.camera);
      const sx = (v.x + 1) / 2 * r.width, sy = (1 - v.y) / 2 * r.height;
      return v.z < 1 && sx >= ax && sx <= bx && sy >= ay && sy <= by;
    }).map((i) => i.id);
    select(add ? [...new Set([...s.selection, ...ids])] : ids);
  }
}
