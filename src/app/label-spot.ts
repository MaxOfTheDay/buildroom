import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { scene } from '../core/model/store';
import type { LabelSpot } from '../core/commands/ops/label';
import type { Interaction } from '../viewport/interaction';
import { drawerStore } from './drawer';

/**
 * Label: click to place. While the Label tool is open, a click on a selected copy puts the label where it was
 * clicked (point and normal in part space, so every copy of that part gets it at the same spot); a click anywhere
 * else selects as usual. The spot is dropped when the tool closes or the selection changes.
 */
export const labelSpotStore = createStore<{ spot?: LabelSpot }>()(() => ({}));
export const useLabelSpot = () => useStore(labelSpotStore, (s) => s.spot);
export const clearLabelSpot = () => { if (labelSpotStore.getState().spot) labelSpotStore.setState({ spot: undefined }); };

export function bindLabelSpot(inter: Interaction, el: HTMLElement): () => void {
  let remove: (() => void) | undefined;
  const apply = (on: boolean) => {
    el.toggleAttribute('data-label-spot', on);
    remove?.(); remove = undefined;
    if (on) remove = inter.addClickOverride((x, y) => {
      const hit = inter.pickFace(x, y);
      const s = scene.getState();
      if (!hit || !s.selection.includes(hit.id)) return false; // not a selected copy: select as usual
      const partId = s.build.instances[hit.id]?.partId;
      if (!partId) return false;
      labelSpotStore.setState({ spot: { partId, point: hit.point, normal: hit.normal } });
      return true;
    });
  };
  apply(drawerStore.getState().tool === 'label');
  const off = drawerStore.subscribe((s, p) => { if (s.tool !== p.tool) { apply(s.tool === 'label'); if (s.tool !== 'label') clearLabelSpot(); } });
  const offSel = scene.subscribe((s, p) => { if (s.selection !== p.selection) clearLabelSpot(); });
  return () => { off(); offSel(); apply(false); clearLabelSpot(); };
}
