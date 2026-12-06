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
import { isHidden } from '../core/model/visibility';
import type { Viewport } from './viewport';
import type { bindViewport } from './bind';
import { VP } from './colors';
import { quietGizmo } from './gizmo-style';
import { isEditStage } from '../core/stages/stages';
import { startDrag } from '../ui/pointer-drag';
import { IS_MAC } from '../ui/shortcut';

/**
 * What a drag on the selection does: nothing (select only, no gizmo), move or rotate.
 * Scale is not a gizmo mode: scaling means the part (Scale part), per-copy scale is numeric only.
 */
export type GizmoMode = 'select' | 'translate' | 'rotate';
const COMMAND: Record<Exclude<GizmoMode, 'select'>, string> = { translate: 'instances.move', rotate: 'instances.rotate' };

/**
 * Snapping while dragging (docs/design-system.md "Picking in the view", rule 4): Ctrl (⌘ on a Mac) takes the coarse
 * step, Shift the fine one, the same in every drag. Moves snap to whole millimetres, turns to whole degrees.
 */
export const SNAP = { move: { coarse: 10, fine: 1 }, turn: { coarse: 15, fine: 1 } } as const;
export type SnapStep = 'coarse' | 'fine' | undefined;
const snapOf = (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): SnapStep => (e.ctrlKey || e.metaKey ? 'coarse' : e.shiftKey ? 'fine' : undefined);

/** What a drag is doing now, for the readout next to the pointer (`x`, `y` in the viewport's pixels). */
export type DragInfo = { x: number; y: number; snap: SnapStep } & (
  | { kind: 'move'; axis: string; delta: [number, number, number] }
  | { kind: 'turn'; axis: string; degrees: number });

export class Interaction {
  readonly gizmo: TransformControls;
  private pivot = new THREE.Object3D();
  private start?: { pivot: THREE.Matrix4; inst: Map<Id, THREE.Matrix4> };
  private cancelled = false;
  private boxEl: HTMLDivElement;
  private raycaster = new THREE.Raycaster();
  private unsub: () => void;
  mode: GizmoMode = 'select';
  private listeners = new Set<() => void>();
  private dragListeners = new Set<(info: DragInfo | undefined) => void>();
  private pointer = { x: 0, y: 0, snap: undefined as SnapStep };

  constructor(private vp: Viewport, private binding: ReturnType<typeof bindViewport>) {
    const dom = vp.renderer.domElement;
    vp.scene.add(this.pivot);
    this.gizmo = new TransformControls(vp.camera, dom);
    quietGizmo(this.gizmo);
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
    dom.addEventListener('dblclick', this.onDoubleClick);
    // before the gizmo's own listener (capture on the same element): the snap the next move uses, and where the readout goes
    dom.addEventListener('pointermove', this.onAnyMove, { capture: true });
    dom.addEventListener('pointerdown', this.onAnyMove, { capture: true });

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
    dom.removeEventListener('dblclick', this.onDoubleClick);
    dom.removeEventListener('pointermove', this.onAnyMove, { capture: true });
    dom.removeEventListener('pointerdown', this.onAnyMove, { capture: true });
    this.gizmo.detach();
    this.gizmo.dispose();
    this.boxEl.remove();
  }

  /** World box of the current selection (for F = frame); every copy when nothing is selected. */
  selectionBox(): THREE.Box3 { return this.boxOf(scene.getState().selection); }
  /** World box of every copy in the build. */
  allBox(): THREE.Box3 { return this.boxOf([]); }

  /** World box of these copies; every visible copy when the list is empty. */
  boxOf(sel: Id[]): THREE.Box3 {
    const s = scene.getState();
    // nothing selected: every copy you can see (hidden copies don't count for framing)
    const ids = sel.length ? sel : Object.keys(s.build.instances).filter((id) => !isHidden(id));
    const boxes = ids.map((id) => { const i = s.build.instances[id]; return i && instanceBounds(meshes.info(s.build.parts[i.partId]?.meshId), i.transform); }).filter((b) => !!b);
    const u = unionBox(boxes);
    return u ? new THREE.Box3(new THREE.Vector3(...u.min), new THREE.Vector3(...u.max)) : new THREE.Box3();
  }

  /** Pivot: the single instance's own origin (part bottom-centre), else the selection box's bottom-centre. */
  private placePivot() {
    const s = scene.getState();
    // review stages show the selection but offer no gizmo
    const ids = isEditStage(s.stage) && this.mode !== 'select' ? this.movable() : [];
    if (!ids.length) { this.gizmo.detach(); this.vp.invalidate(); return; }
    this.setPivot(ids);
    this.gizmo.attach(this.pivot);
    this.vp.invalidate();
  }

  /** The selected copies a drag may move (not locked). */
  private movable(): Id[] {
    const s = scene.getState();
    return s.selection.filter((id) => s.build.instances[id] && !s.build.instances[id].locked);
  }

  private setPivot(ids: Id[]) {
    const s = scene.getState();
    if (ids.length === 1) {
      new THREE.Matrix4().fromArray(Array.from(s.build.instances[ids[0]].transform)).decompose(this.pivot.position, this.pivot.quaternion, this.pivot.scale);
    } else {
      const b = this.boxOf(ids);
      const c = b.getCenter(new THREE.Vector3());
      this.pivot.position.set(c.x, c.y, b.min.z);
      this.pivot.quaternion.identity();
      this.pivot.scale.set(1, 1, 1);
    }
    this.pivot.updateMatrixWorld(true);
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

  private preview() {
    if (!this.start) return;
    this.binding.setPreview(this.current());
    this.emitDrag();
  }

  /** The readout while a drag is on (distance or angle since the press); undefined when it ends. */
  onDrag(fn: (info: DragInfo | undefined) => void) { this.dragListeners.add(fn); return () => { this.dragListeners.delete(fn); }; }

  private onAnyMove = (e: PointerEvent) => {
    const r = this.vp.container.getBoundingClientRect();
    this.pointer = { x: e.clientX - r.left, y: e.clientY - r.top, snap: snapOf(e) };
    const s = this.pointer.snap;
    this.gizmo.setTranslationSnap(s ? SNAP.move[s] : null);
    this.gizmo.setRotationSnap(s ? THREE.MathUtils.degToRad(SNAP.turn[s]) : null);
  };

  private emitDrag(axisOverride?: string) {
    if (!this.start || !this.dragListeners.size) return;
    const { x, y, snap } = this.pointer;
    let info: DragInfo;
    if (this.mode === 'rotate' && !axisOverride) {
      const g = this.gizmo as unknown as { rotationAngle: number; axis: string | null };
      info = { x, y, snap, kind: 'turn', axis: g.axis ?? '', degrees: THREE.MathUtils.radToDeg(g.rotationAngle) };
    } else {
      const p0 = new THREE.Vector3().setFromMatrixPosition(this.start.pivot);
      const d = this.pivot.position.clone().sub(p0);
      info = { x, y, snap, kind: 'move', axis: axisOverride ?? (this.gizmo as unknown as { axis: string | null }).axis ?? 'XYZ', delta: [d.x, d.y, d.z] };
    }
    for (const fn of this.dragListeners) fn(info);
  }

  private async commit() {
    if (!this.start) return;
    const next = this.current();
    const moved = !this.cancelled && [...next].some(([id, m]) => !m.equals(this.start!.inst.get(id)!));
    this.start = undefined;
    this.cancelled = false;
    this.vp.endInteraction();
    if (moved) {
      const transforms: Record<Id, number[]> = {};
      for (const [id, m] of next) transforms[id] = m.elements.slice();
      await run(this.mode === 'select' ? COMMAND.translate : COMMAND[this.mode], { transforms }); // Select mode moves only by sliding
    }
    this.binding.setPreview(undefined);
    for (const fn of this.dragListeners) fn(undefined);
    this.placePivot();
  }

  // ---------------------------------------------------------------- picking
  /**
   * Every press on the canvas is followed with startDrag (src/ui/pointer-drag.ts): a press that travelled is an
   * orbit/pan or a box, never a click; a press that only closed a menu does not click; Esc, blur or a cancelled
   * pointer end it without effect.
   */
  private onDown = (e: PointerEvent) => {
    // The gizmo's listener is older, so a press on a handle is already its drag: follow it only to cancel it.
    if (this.gizmo.dragging) { startDrag(e, { end: (d) => { if (d.cancelled) this.cancelGizmo(); } }); return; }
    const { clientX: x0, clientY: y0, button } = e;
    const shift = e.shiftKey, alt = e.altKey, macCtrl = IS_MAC && e.ctrlKey && !e.metaKey;
    // Select and Move: a press on a selected, unlocked copy slides the selection on the plate (orbiting starts anywhere else)
    if (button === 0 && !shift && !alt && !macCtrl && !this.clickOverrides.length && this.slideOnPlate(e)) return; // a pick mode wants the click
    // Shift+drag draws a selection box that adds; with a CAD mouse preset a plain left drag draws one too
    const box = button === 0 && (shift || !this.vp.leftOrbits);
    if (box) this.vp.controls.enabled = false;
    startDrag(e, {
      move: box ? ({ dx, dy, dragged }) => {
        if (!dragged) return;
        const r = this.vp.container.getBoundingClientRect();
        Object.assign(this.boxEl.style, { display: 'block', left: `${Math.min(x0, x0 + dx) - r.left}px`, top: `${Math.min(y0, y0 + dy) - r.top}px`, width: `${Math.abs(dx)}px`, height: `${Math.abs(dy)}px` });
      } : undefined,
      end: ({ dx, dy, dragged, cancelled, dismissed }) => {
        this.boxEl.style.display = 'none';
        if (box) this.vp.controls.enabled = true;
        if (cancelled) return;
        if (box && dragged) { this.boxSelect(x0, y0, x0 + dx, y0 + dy, shift); return; }
        if (dragged) return; // that was an orbit or a pan
        if (button === 2) { for (const fn of this.contextListeners) fn(x0, y0); return; } // a right-click reopens a menu elsewhere
        if (button !== 0 || dismissed) return;
        if (macCtrl) return; // Ctrl+click on a Mac is a right-click: the part menu opens from its contextmenu event
        if (!shift && !alt && this.clickOverride(x0, y0)) return;
        const hits = this.pickAll(x0, y0);
        const sel = scene.getState().selection;
        // Alt+click picks the next copy behind the selected one under the pointer (and wraps), to reach parts
        // inside or behind others; a plain click takes the nearest
        const at = alt && sel.length === 1 ? hits.indexOf(sel[0]) : -1;
        const hit = at >= 0 ? hits[(at + 1) % hits.length] : hits[0];
        if (shift) select(hit ? (sel.includes(hit) ? sel.filter((s) => s !== hit) : [...sel, hit]) : sel);
        else select(hit ? [hit] : []);
      },
    });
  };

  /**
   * Move by dragging the part itself: in Select or Move mode (edit stages), a press on a selected, unlocked copy
   * drags the whole selection in XY on the horizontal plane through the grabbed point, so the part follows the
   * pointer; height stays. Ctrl snaps the offset to whole 10 mm steps, Shift to 1 mm (`SNAP`). Same preview and one command on release as a
   * gizmo drag; Esc, blur or a cancelled pointer put everything back.
   */
  private slideOnPlate(e: PointerEvent): boolean {
    const s = scene.getState();
    if (!isEditStage(s.stage) || (this.mode !== 'translate' && this.mode !== 'select')) return false;
    if (this.mode === 'translate' && !this.gizmo.object) return false;
    const hit = this.pickAll(e.clientX, e.clientY)[0];
    if (!hit || !s.selection.includes(hit) || s.build.instances[hit]?.locked) return false;
    if (this.mode === 'select') this.setPivot(this.movable()); // no gizmo in Select: place the pivot the gizmo would have
    const at = this.raycaster.intersectObjects(this.vp.parts.root.children, false)
      .find((h) => h.instanceId !== undefined && h.object.visible && this.vp.parts.idFor(h.object, h.instanceId) === hit)?.point;
    if (!at) return false;
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -at.z);
    const from = this.pivot.position.clone();
    const point = (x: number, y: number) => { this.pickAll(x, y); return this.raycaster.ray.intersectPlane(plane, new THREE.Vector3()); };
    this.vp.controls.enabled = false;                 // the orbit that started with this press stops here
    this.beginDrag();
    startDrag(e, {
      move: ({ event, dragged }) => {
        if (!dragged) return;
        const p = point(event.clientX, event.clientY);
        if (!p) return;
        let dx = p.x - at.x, dy = p.y - at.y;
        const snap = snapOf(event);
        if (snap) { const st = SNAP.move[snap]; dx = Math.round(dx / st) * st; dy = Math.round(dy / st) * st; }
        this.pivot.position.set(from.x + dx, from.y + dy, from.z);
        this.pivot.updateMatrixWorld(true);
        if (this.start) this.binding.setPreview(this.current());
        this.emitDrag('XY');
        this.vp.invalidate();
      },
      end: ({ cancelled, dragged, dismissed }) => {
        this.vp.controls.enabled = true;
        if (cancelled || !dragged) { this.cancelled = true; this.pivot.position.copy(from); }
        void this.commit();
        if (!cancelled && !dragged && !dismissed) select([hit]);   // a plain click still selects that copy
      },
    });
    return true;
  }

  /** Right-click without dragging (right-drag pans), at client coordinates. */
  onContextClick(fn: (x: number, y: number) => void) { this.contextListeners.add(fn); return () => { this.contextListeners.delete(fn); }; }
  private contextListeners = new Set<(x: number, y: number) => void>();

  /** Esc, blur or a cancelled pointer during a gizmo drag: put everything back, commit nothing. */
  private cancelGizmo() {
    if (!this.gizmo.dragging) return;
    this.cancelled = true;
    (this.gizmo as unknown as { pointerUp(p: null): void }).pointerUp(null); // fires mouseUp → commit()
  }

  /**
   * A plain left click goes to these first, newest first (pick modes such as Lay flat, the Label tool's spot);
   * true = handled, no selection. Returns the remover.
   */
  addClickOverride(fn: (x: number, y: number) => boolean): () => void {
    this.clickOverrides.unshift(fn);
    return () => { const i = this.clickOverrides.indexOf(fn); if (i >= 0) this.clickOverrides.splice(i, 1); };
  }
  private clickOverrides: ((x: number, y: number) => boolean)[] = [];
  private clickOverride = (x: number, y: number) => this.clickOverrides.some((fn) => fn(x, y));

  /** The nearest face under a point: its copy, its normal and the hit point in part space. */
  pickFace(clientX: number, clientY: number) {
    const r = this.vp.renderer.domElement.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), this.vp.camera);
    return this.vp.parts.pickFace(this.raycaster);
  }

  /**
   * The surface of one copy along a ray given in its part space (origin, direction): the distance to the first
   * drawn face of that copy and the face's normal, or undefined when the ray meets nothing of it (Label's fit check).
   */
  probeSurface(id: Id, transform: ArrayLike<number>, origin: readonly number[], dir: readonly number[]): { distance: number; normal: [number, number, number] } | undefined {
    const m = new THREE.Matrix4().fromArray(Array.from(transform));
    const o = new THREE.Vector3(origin[0], origin[1], origin[2]);
    const tip = o.clone().add(new THREE.Vector3(dir[0], dir[1], dir[2])).applyMatrix4(m);
    o.applyMatrix4(m);
    this.raycaster.set(o, tip.sub(o).normalize());
    const hit = this.vp.parts.pickFace(this.raycaster);
    if (!hit || hit.id !== id) return undefined;
    const d = [0, 1, 2].map((k) => hit.point[k] - origin[k]);
    return { distance: d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2], normal: hit.normal };
  }

  /**
   * A probe of one copy's surface in its part space: its own mesh's BVH when built (fast, unaffected by other
   * copies), otherwise rays through the drawn scene (`probeSurface`).
   */
  surfaceProbe(id: Id, transform: ArrayLike<number>): (origin: readonly number[], dir: readonly number[]) => { distance: number; normal: readonly number[] } | undefined {
    return this.vp.parts.ownSurface(id) ?? ((o, d) => this.probeSurface(id, transform, o, d));
  }

  /** Double-click focuses: on a copy, select it and frame it; on empty space, frame every copy. */
  private onDoubleClick = (e: MouseEvent) => {
    if (e.button !== 0 || e.shiftKey || this.gizmo.dragging) return;
    const hit = this.pick(e.clientX, e.clientY);
    if (hit) { select([hit]); this.vp.frameBox(this.boxOf([hit])); }
    else this.vp.frameBox(this.allBox());
  };

  /** The nearest copy under a point (client coordinates). `fast` (hover): may test a coarser surface while a BVH builds. */
  pick(clientX: number, clientY: number, fast = false): Id | undefined { return this.pickAll(clientX, clientY, fast)[0]; }

  /** Every copy under a point, nearest first (what is drawn is what is picked: see PartLayer.pick). */
  pickAll(clientX: number, clientY: number, fast = false): Id[] {
    const r = this.vp.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.vp.camera);
    return this.vp.parts.pick(this.raycaster, fast);
  }

  private boxSelect(x0: number, y0: number, x1: number, y1: number, add: boolean) {
    const r = this.vp.renderer.domElement.getBoundingClientRect();
    const [ax, bx] = [Math.min(x0, x1) - r.left, Math.max(x0, x1) - r.left], [ay, by] = [Math.min(y0, y1) - r.top, Math.max(y0, y1) - r.top];
    const s = scene.getState();
    const v = new THREE.Vector3();
    const ids = Object.values(s.build.instances).filter((i) => {
      if (isHidden(i.id)) return false; // a box takes only what you can see
      const b = instanceBounds(meshes.info(s.build.parts[i.partId]?.meshId), i.transform);
      if (!b) return false;
      v.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2).project(this.vp.camera);
      const sx = (v.x + 1) / 2 * r.width, sy = (1 - v.y) / 2 * r.height;
      return v.z < 1 && sx >= ax && sx <= bx && sy >= ay && sy <= by;
    }).map((i) => i.id);
    select(add ? [...new Set([...s.selection, ...ids])] : ids);
  }
}
