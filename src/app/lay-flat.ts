import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Id, Vec3 } from '../core/model/types';
import { announce, run, scene, select } from '../core/model/store';
import type { Interaction } from '../viewport/interaction';
import type { Viewport } from '../viewport/viewport';
import { geometryWorker, meshes } from '../geometry/client';
import { isWorkerMesh } from '../geometry/mesh-resources';
import { contactRegion, type Contact } from '../geometry/contact';
import { worldNormal } from '../core/commands/ops/transform';
import { isHidden } from '../core/model/visibility';
import { fmtArea } from '../core/units';
import { onAim, setPickChip } from './pick-chip';

/** A face under the pointer: the copy, the face's normal in part space and, on the full mesh, its triangle. */
export interface FaceHit { id: Id; normal: Vec3; triangle?: number }

/**
 * Lay flat: put a face of the part down. Either pick a face (the next click on a part chooses it, Esc cancels) or
 * use the face that was right-clicked (the menu offers "Lay flat on this face"). The clicked face goes down on every
 * selected copy of that part, each turned about its own centre, its bottom kept where it was.
 *
 * While picking, the face under the pointer shows what will touch the plate (docs/design-system.md "Picking in the
 * view"): the flat area that goes down is filled in the selection blue, and the pointer chip says "Goes down" with
 * its area, "May tip over" when the part's centre of mass is not over it, "Rests on an edge" when only an edge or a
 * point would touch, "Already down" for the face on the plate. The right-click menu marks its face the same way.
 */
export const layFlatStore = createStore<{ picking: boolean; menuFace?: FaceHit }>()(() => ({ picking: false }));
export const useLayFlat = <T>(f: (s: { picking: boolean; menuFace?: FaceHit }) => T) => useStore(layFlatStore, f);

export const startFacePick = () => layFlatStore.setState({ picking: true });
export const stopFacePick = () => { if (layFlatStore.getState().picking) layFlatStore.setState({ picking: false }); };
/** The face under a right-click, for the menu it opens (undefined when the menu closes or opens elsewhere). */
export const setMenuFace = (menuFace?: FaceHit) => layFlatStore.setState({ menuFace });

/** A face pointing down within this (≈ 0.8°) is already on the plate. */
const DOWN = 0.9999;
const isDown = (transform: ArrayLike<number>, local: Vec3) => worldNormal(transform, local).z < -DOWN;

/** Lays the face down on the clicked copy and on every selected copy of the same part. */
export function layFlatOn(hit: FaceHit): Promise<boolean> {
  const s = scene.getState();
  const inst = s.build.instances[hit.id];
  const partId = inst?.partId;
  if (!partId) return Promise.resolve(false);
  const same = s.selection.filter((id) => s.build.instances[id]?.partId === partId);
  const ids = same.includes(hit.id) ? same : [hit.id];
  if (!s.selection.includes(hit.id)) select([hit.id]);
  // the command skips copies whose face is down already; with nothing to turn, say so instead of nothing
  if (ids.every((id) => isDown(s.build.instances[id].transform, hit.normal))) {
    announce(ids.length > 1 ? 'That face is already down on these copies' : 'That face is already down', { tone: 'info' });
    return Promise.resolve(false);
  }
  return run('instances.layFlat', { ids, localNormal: hit.normal });
}

// ---------------------------------------------------------------- what touches the plate (cached per mesh + face)

/** Meshes with at most this many vertices are measured on the main thread (one pass, ≈ 1–3 ms); larger in the worker. */
const SYNC_VERTICES = 20_000;
const contacts = new Map<Id, Map<string, Promise<Contact | undefined>>>();
meshes.onRelease((id) => contacts.delete(id));
const faceKey = (n: Vec3) => n.map((v) => Math.round(v * 2000)).join(',');

/** The contact of the face with this part-space normal (geometry/contact.ts). */
export function contactFor(meshId: Id, normal: Vec3, triangle?: number): Promise<Contact | undefined> {
  let byMesh = contacts.get(meshId);
  if (!byMesh) contacts.set(meshId, (byMesh = new Map()));
  const key = faceKey(normal);
  const hit = byMesh.get(key);
  if (hit) return hit.then((c) => c && triangle !== undefined ? { ...c, hitInContact: c.triangles.includes(triangle) } : c);
  const gpu = meshes.buffers(meshId);
  let p: Promise<Contact | undefined>;
  if (gpu && (gpu.positions.length / 3 <= SYNC_VERTICES || !isWorkerMesh(meshId))) p = Promise.resolve(contactRegion(gpu.positions, gpu.lods[0], normal, triangle));
  else if (isWorkerMesh(meshId)) p = geometryWorker().contact(meshId, normal, triangle).catch(() => undefined);
  else p = Promise.resolve(undefined);
  byMesh.set(key, p);
  if (byMesh.size > 64) byMesh.delete(byMesh.keys().next().value!); // a few faces per part are enough
  return p;
}

/** What the chip says about a face going down. */
export function contactWords(c: Contact | undefined, down: boolean): { text: string; detail?: string; tone?: 'warn' } {
  if (down) return { text: 'Already down' };
  if (!c) return { text: 'Goes down' };
  if (c.footprint < 1 && !c.triangles.length) return { text: 'Rests on an edge', detail: 'may tip over', tone: 'warn' };
  if (!c.stable) return { text: 'May tip over', detail: 'its weight is not over this face', tone: 'warn' };
  return { text: 'Goes down', detail: fmtArea(c.area || c.footprint) };
}

/** Shows the face of `hit` that would go down (fill only), or clears it. */
function showFace(vp: Viewport, hit: FaceHit | undefined, done: (c: Contact | undefined, down: boolean) => void = () => {}, current: () => boolean = () => true): void {
  const s = scene.getState();
  const inst = hit && s.build.instances[hit.id];
  const part = inst && s.build.parts[inst.partId];
  if (!hit || !inst || !part || isHidden(inst.id)) { vp.pickMarks.showRegion(undefined, undefined); return; }
  const down = isDown(inst.transform, hit.normal);
  void contactFor(part.meshId, hit.normal, hit.triangle).then((c) => {
    if (!current()) return; // the pointer moved on while it was measured
    const gpu = meshes.buffers(part.meshId);
    vp.pickMarks.showRegion(gpu && { positions: gpu.positions, index: gpu.lods[0] }, c?.triangles, inst.transform);
    done(c, down);
  });
}

/** While picking, a click on a part lays that face down (a click on empty space keeps picking). */
export function bindFacePick(inter: Interaction, vp: Viewport): () => void {
  const el = vp.container;
  let remove: (() => void) | undefined;
  let aim = 0; // newest hover wins
  const clear = () => { aim++; vp.pickMarks.showRegion(undefined, undefined); setPickChip(undefined); };
  const apply = (picking: boolean) => {
    el.toggleAttribute('data-face-pick', picking);
    remove?.(); remove = undefined;
    clear();
    if (!picking) return;
    const offClick = inter.addClickOverride((x, y) => {
      const hit = inter.pickFace(x, y);
      if (!hit) return true;
      stopFacePick();
      void layFlatOn(hit);
      return true;
    });
    let last: { key: string; words?: ReturnType<typeof contactWords> } | undefined;
    const offAim = onAim(el, (cx, cy, x, y) => {
      const hit = inter.pickFace(cx, cy, true);
      if (!hit) { last = undefined; aim++; vp.pickMarks.showRegion(undefined, undefined); setPickChip(undefined); return; }
      const key = `${hit.id}|${faceKey(hit.normal)}`;
      // the same face: only the chip follows the pointer
      if (last?.key === key) { if (last.words) setPickChip({ x, y, ...last.words }); return; }
      const mine = ++aim;
      const cur: { key: string; words?: ReturnType<typeof contactWords> } = { key };
      last = cur;
      showFace(vp, hit, (c, down) => { cur.words = contactWords(c, down); setPickChip({ x, y, ...cur.words }); }, () => mine === aim);
    }, () => { last = undefined; clear(); });
    remove = () => { offClick(); offAim(); };
  };
  apply(layFlatStore.getState().picking);
  const off = layFlatStore.subscribe((s, p) => {
    if (s.picking !== p.picking) apply(s.picking);
    // the right-click menu's face shows while the menu is open
    if (s.menuFace !== p.menuFace && !s.picking) { const mine = ++aim; showFace(vp, s.menuFace, undefined, () => mine === aim); }
  });
  // picking belongs to a selection and a stage: it ends with either
  let prev = scene.getState();
  const offScene = scene.subscribe((s) => {
    if (s.stage !== prev.stage || (prev.selection.length && !s.selection.length)) stopFacePick();
    prev = s;
  });
  return () => { off(); offScene(); apply(false); stopFacePick(); };
}
