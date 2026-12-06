import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { scene } from '../core/model/store';
import type { Id, Vec3 } from '../core/model/types';
import type { LabelSpot } from '../core/commands/ops/label';
import type { Interaction } from '../viewport/interaction';
import type { Viewport } from '../viewport/viewport';
import { labelRibbons, labelSurface, type LabelFit, type SurfaceProbe } from '../geometry/label-surface';
import { textWidth } from '../geometry/label-font';
import { ensureInWorker, geometryWorker } from '../geometry/client';
import { fmtLengths } from '../core/units';
import { drawerStore } from './drawer';
import { onAim, setPickChip } from './pick-chip';

/**
 * Label: where it goes. While the Label tool is open, a click on a selected copy puts the label where it was clicked
 * (point and normal in part space, so every copy of that part gets it at the same spot); a click anywhere else
 * selects as usual. A new label starts at a suggested spot per part (`suggestSpots`: the best place facing the
 * camera, found in the geometry worker). Spots are dropped when the tool closes or the selection changes.
 *
 * Before the click, the label follows the pointer over a selected copy (docs/design-system.md "Picking in the
 * view"): its strokes, filled, wrapped onto the surface as they will be engraved (`labelSurface`, the same sampling
 * the worker engraves from, on a coarser grid), and the pointer chip says "Click to place" with its size, "Crosses
 * an edge" when part of it would fall off the part or over a step, or "Bends too much" on a tight curve. The
 * crosshair shows only where a click places.
 */
export interface LabelGhost { text: string; height: number; depth: number; rotation?: number; flat?: boolean }
export const labelSpotStore = createStore<{ spots: Record<Id, LabelSpot>; how?: 'clicked' | 'suggested'; ghost?: LabelGhost; suggesting?: boolean }>()(() => ({ spots: {} }));
const NONE: LabelSpot[] = [];
let spotList: { from?: Record<Id, LabelSpot>; list: LabelSpot[] } = { list: NONE };
/** The spots as a list (the same array while they don't change). */
export const useLabelSpots = () => useStore(labelSpotStore, (s) => {
  if (spotList.from !== s.spots) spotList = { from: s.spots, list: Object.values(s.spots) };
  return spotList.list;
});
export const useLabelSpotHow = () => useStore(labelSpotStore, (s) => s.how);
/** True while the first suggestion for a new label is being found. */
export const useLabelSuggesting = () => useStore(labelSpotStore, (s) => !!s.suggesting);
export const setLabelSpots = (spots: LabelSpot[], how: 'clicked' | 'suggested') => labelSpotStore.setState({ spots: Object.fromEntries(spots.map((s) => [s.partId, s])), how });
export const clearLabelSpot = () => { if (Object.keys(labelSpotStore.getState().spots).length) labelSpotStore.setState({ spots: {}, how: undefined }); };
/** What the ghost under the pointer shows (the Label panel keeps it in step with its settings). */
export const setLabelGhost = (ghost?: LabelGhost) => {
  const cur = labelSpotStore.getState().ghost;
  if (cur?.text === ghost?.text && cur?.height === ghost?.height && cur?.depth === ghost?.depth && cur?.rotation === ghost?.rotation && cur?.flat === ghost?.flat) return;
  labelSpotStore.setState({ ghost });
};

/** Pointer chip words for a fit. */
export const FIT_CHIP: Record<LabelFit, { text: string; detail?: string; tone?: 'warn' }> = {
  ok: { text: 'Click to place' },
  edge: { text: 'Crosses an edge', detail: 'the text would break up', tone: 'warn' },
  bend: { text: 'Bends too much', detail: 'the text would stretch', tone: 'warn' },
};

/** The label under the pointer: wrapped onto the copy's surface on a coarse grid (cheap enough for every move). */
export function hoverSurface(probe: SurfaceProbe, ghost: LabelGhost, point: readonly number[], normal: readonly number[]) {
  return labelSurface(probe, ghost.text, ghost.height, point, normal, { spacing: Math.max(0.5, ghost.height / 3), maxColumns: 40, rotation: ghost.rotation, flat: ghost.flat });
}

/** The camera's view direction (world), from the bound viewport. */
let viewDir: (() => Vec3) | undefined;

/** A world direction in a copy's part space (its transform's columns are orthogonal: rotation × scale). */
function toPartDir(t: ArrayLike<number>, d: readonly number[]): Vec3 {
  return [0, 1, 2].map((c) => {
    const col = [t[c * 4], t[c * 4 + 1], t[c * 4 + 2]];
    return (col[0] * d[0] + col[1] * d[1] + col[2] * d[2]) / (col[0] ** 2 + col[1] ** 2 + col[2] ** 2 || 1);
  }) as Vec3;
}

let suggestSeq = 0;
/**
 * Suggest a spot per part of these copies, facing the camera (each part seen as its first copy sits), for a label
 * of this text and height. Leaves any part without a good spot to the side; resolves to whether any was found.
 * A later call or a click supersedes it. `slot`: the label being placed; the copy's other labels are kept clear of.
 */
export async function suggestSpots(ids: Id[], text: string, height: number, slot?: number): Promise<boolean> {
  const seq = ++suggestSeq;
  const dir = viewDir?.();
  if (!dir) return false;
  labelSpotStore.setState({ suggesting: true });
  try { return await suggest(seq, dir, ids, text, height, slot); } finally { if (seq === suggestSeq) labelSpotStore.setState({ suggesting: false }); }
}

async function suggest(seq: number, dir: Vec3, ids: Id[], text: string, height: number, slot?: number): Promise<boolean> {
  const s = scene.getState();
  const first = new Map<Id, Id>();
  for (const id of ids) { const i = s.build.instances[id]; if (i && !first.has(i.partId)) first.set(i.partId, id); }
  const spots: LabelSpot[] = [];
  for (const [partId, id] of first) {
    const part = s.build.parts[partId];
    if (!part) continue;
    await ensureInWorker([part.meshId]);
    const others = (s.build.instances[id].labels ?? []).filter((_, k) => k !== slot)
      .map((l) => ({ point: l.placement.point, r: Math.hypot(textWidth(l.text, l.placement.height), l.placement.height) / 2 }));
    const at = await geometryWorker().labelSuggest(part.meshId, toPartDir(s.build.instances[id].transform, dir), text || '0', height, others);
    if (at) spots.push({ partId, point: at.point, normal: at.normal });
  }
  if (seq !== suggestSeq || labelSpotStore.getState().how === 'clicked') return false;
  if (spots.length) setLabelSpots(spots, 'suggested');
  return spots.length > 0;
}

export function bindLabelSpot(inter: Interaction, vp: Viewport): () => void {
  const el = vp.container;
  let remove: (() => void) | undefined;
  viewDir = () => { vp.camera.updateMatrixWorld(); const e = vp.camera.matrixWorld.elements; return [-e[8], -e[9], -e[10]]; };
  const clear = () => { el.removeAttribute('data-label-aim'); vp.pickMarks.showRegion(undefined, undefined); setPickChip(undefined); };
  const apply = (on: boolean) => {
    el.toggleAttribute('data-label-spot', on);
    remove?.(); remove = undefined;
    clear();
    if (!on) return;
    const offClick = inter.addClickOverride((x, y) => {
      const hit = inter.pickFace(x, y);
      const s = scene.getState();
      if (!hit || !s.selection.includes(hit.id)) return false; // not a selected copy: select as usual
      const partId = s.build.instances[hit.id]?.partId;
      if (!partId) return false;
      suggestSeq++; // a click wins over a suggestion still on its way
      const st = labelSpotStore.getState();
      labelSpotStore.setState({ spots: { ...st.spots, [partId]: { partId, point: hit.point, normal: hit.normal } }, how: 'clicked', suggesting: false });
      return true;
    });
    const offAim = onAim(el, (cx, cy, x, y) => {
      const hit = inter.pickFace(cx, cy, true);
      const s = scene.getState();
      const inst = hit && s.selection.includes(hit.id) ? s.build.instances[hit.id] : undefined;
      const ghost = labelSpotStore.getState().ghost;
      if (!hit || !inst || !ghost?.text.trim()) { clear(); return; }
      el.setAttribute('data-label-aim', '');
      const size = fmtLengths([textWidth(ghost.text, ghost.height), ghost.height]);
      // the ghost needs the copy's surface index (a big part's takes a few seconds after it is selected): until
      // then the chip alone says what a click does, and the next move after it is ready draws the ghost
      const probe = inter.surfaceProbe(inst.id);
      if (!probe) { vp.pickMarks.showRegion(undefined, undefined); setPickChip({ x, y, text: FIT_CHIP.ok.text, detail: size }); return; }
      const surf = hoverSurface(probe, ghost, hit.point, hit.normal);
      const ribbons = labelRibbons(ghost.text, ghost.height, surf, 0.05);
      vp.pickMarks.showRegion(ribbons, Uint32Array.from({ length: ribbons.index.length / 3 }, (_, k) => k), inst.transform);
      const chip = FIT_CHIP[surf.fit];
      setPickChip({ x, y, text: chip.text, detail: chip.detail ?? size, ...(chip.tone ? { tone: chip.tone } : {}) });
    }, clear);
    remove = () => { offClick(); offAim(); };
  };
  apply(drawerStore.getState().tool === 'label');
  const off = drawerStore.subscribe((s, p) => { if (s.tool !== p.tool) { apply(s.tool === 'label'); if (s.tool !== 'label') clearLabelSpot(); } });
  const offSel = scene.subscribe((s, p) => { if (s.selection !== p.selection) clearLabelSpot(); });
  return () => { off(); offSel(); apply(false); clearLabelSpot(); viewDir = undefined; };
}
