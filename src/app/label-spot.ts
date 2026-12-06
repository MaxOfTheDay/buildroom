import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { scene } from '../core/model/store';
import type { LabelSpot } from '../core/commands/ops/label';
import type { Interaction } from '../viewport/interaction';
import type { Viewport } from '../viewport/viewport';
import { labelFrame, labelGhost, labelProbes, textWidth } from '../geometry/label-font';
import { fmtLengths } from '../core/units';
import { drawerStore } from './drawer';
import { onAim, setPickChip } from './pick-chip';

/**
 * Label: click to place. While the Label tool is open, a click on a selected copy puts the label where it was
 * clicked (point and normal in part space, so every copy of that part gets it at the same spot); a click anywhere
 * else selects as usual. The spot is dropped when the tool closes or the selection changes.
 *
 * Before the click, the label follows the pointer over a selected copy (docs/design-system.md "Picking in the
 * view"): its strokes and the space it takes drawn on the surface, and the pointer chip says "Click to place"
 * with its size, or "Crosses an edge" when the surface under it is not one flat-enough face (probed at its
 * corners, centre and along its long edges). The crosshair shows only where a click places.
 */
export const labelSpotStore = createStore<{ spot?: LabelSpot; ghost?: { text: string; height: number; depth: number } }>()(() => ({}));
export const useLabelSpot = () => useStore(labelSpotStore, (s) => s.spot);
export const clearLabelSpot = () => { if (labelSpotStore.getState().spot) labelSpotStore.setState({ spot: undefined }); };
/** What the ghost under the pointer shows (the Label panel keeps it in step with its settings). */
export const setLabelGhost = (ghost?: { text: string; height: number; depth: number }) => {
  const cur = labelSpotStore.getState().ghost;
  if (cur?.text === ghost?.text && cur?.height === ghost?.height && cur?.depth === ghost?.depth) return;
  labelSpotStore.setState({ ghost });
};

/** How far off the surface the probes start, mm. */
const LIFT = 1;

/**
 * Whether a label of this text and height at `point`/`normal` lies on one face: every probe meets the same copy
 * within `tol` of the surface at the spot, on a face turned at most ~15° from it.
 */
export function labelFits(probe: (origin: number[], dir: number[]) => { distance: number; normal: readonly number[] } | undefined, text: string, height: number, point: readonly number[], normal: readonly number[], tol: number): boolean {
  const { u, v } = labelFrame(normal);
  const dir = normal.map((x) => -x);
  for (const [x, y] of labelProbes(text, height)) {
    const o = [0, 1, 2].map((k) => point[k] + u[k] * x + v[k] * y + normal[k] * LIFT);
    const hit = probe(o, dir);
    if (!hit || Math.abs(hit.distance - LIFT) > tol) return false;
    const nl = Math.hypot(hit.normal[0], hit.normal[1], hit.normal[2]) || 1;
    if ((hit.normal[0] * normal[0] + hit.normal[1] * normal[1] + hit.normal[2] * normal[2]) / nl < 0.96) return false;
  }
  return true;
}

export function bindLabelSpot(inter: Interaction, vp: Viewport): () => void {
  const el = vp.container;
  let remove: (() => void) | undefined;
  const clear = () => { el.removeAttribute('data-label-aim'); vp.pickMarks.showLines(undefined); setPickChip(undefined); };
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
      labelSpotStore.setState({ spot: { partId, point: hit.point, normal: hit.normal } });
      return true;
    });
    const offAim = onAim(el, (cx, cy, x, y) => {
      const hit = inter.pickFace(cx, cy);
      const s = scene.getState();
      const inst = hit && s.selection.includes(hit.id) ? s.build.instances[hit.id] : undefined;
      const ghost = labelSpotStore.getState().ghost;
      if (!hit || !inst || !ghost?.text.trim()) { clear(); return; }
      el.setAttribute('data-label-aim', '');
      vp.pickMarks.showLines(labelGhost(ghost.text, ghost.height, hit.point, hit.normal), inst.transform);
      const fits = labelFits((o, d) => inter.probeSurface(inst.id, inst.transform, o, d), ghost.text, ghost.height, hit.point, hit.normal, Math.max(0.3, ghost.depth));
      const size = fmtLengths([textWidth(ghost.text, ghost.height), ghost.height]);
      setPickChip(fits ? { x, y, text: 'Click to place', detail: size } : { x, y, text: 'Crosses an edge', detail: 'the text would break up', tone: 'warn' });
    }, clear);
    remove = () => { offClick(); offAim(); };
  };
  apply(drawerStore.getState().tool === 'label');
  const off = drawerStore.subscribe((s, p) => { if (s.tool !== p.tool) { apply(s.tool === 'label'); if (s.tool !== 'label') clearLabelSpot(); } });
  const offSel = scene.subscribe((s, p) => { if (s.selection !== p.selection) clearLabelSpot(); });
  return () => { off(); offSel(); apply(false); clearLabelSpot(); };
}
